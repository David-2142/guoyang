// Local server for the web build: serves build/web and forwards recognition
// requests to OpenAI with the key from the OPENAI_API_KEY environment
// variable, so the key never reaches the browser (constitution VI).
//
// Usage (from app/):
//   dart run tool/dev_server.dart [webRoot]      # default webRoot: build/web
// Env: OPENAI_API_KEY (required for recognition), PORT (default 8090).
// Binds to 127.0.0.1 only; expose it with `tailscale serve`.

import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data' show BytesBuilder;

const proxyPath = '/api/openai/chat/completions';
final openAiChatUrl = Uri.parse('https://api.openai.com/v1/chat/completions');

Future<void> main(List<String> args) async {
  final port = int.parse(Platform.environment['PORT'] ?? '8090');
  final key = Platform.environment['OPENAI_API_KEY'];
  final root = Directory(args.isNotEmpty ? args.first : 'build/web');
  if (!root.existsSync()) {
    stderr.writeln('Web root not found: ${root.path}. Run `flutter build web --release` first.');
    exit(1);
  }
  final handler = PriceLensServer(root: root, apiKey: key, upstream: openAiChatUrl);
  final server = await HttpServer.bind(InternetAddress.loopbackIPv4, port);
  stdout.writeln('Serving ${root.absolute.path} at http://127.0.0.1:$port');
  stdout.writeln('OPENAI_API_KEY: ${handler.hasKey ? 'set' : 'MISSING (recognition will fail)'}');
  await for (final request in server) {
    unawaited(handler.handle(request));
  }
}

class PriceLensServer {
  PriceLensServer({
    required this.root,
    required String? apiKey,
    required this.upstream,
    HttpClient? client,
    this.upstreamTimeout = const Duration(seconds: 30),
  })  : _apiKey = (apiKey == null || apiKey.trim().isEmpty) ? null : apiKey.trim(),
        _client = client ?? HttpClient();

  static const maxBodyBytes = 10 * 1024 * 1024;

  final Directory root;
  final Uri upstream;
  final Duration upstreamTimeout;
  final String? _apiKey;
  final HttpClient _client;

  bool get hasKey => _apiKey != null;

  Future<void> handle(HttpRequest request) async {
    try {
      if (request.uri.path == proxyPath) {
        await _proxy(request);
      } else if (request.method == 'GET' || request.method == 'HEAD') {
        await _serveStatic(request);
      } else {
        await _sendJson(request, HttpStatus.methodNotAllowed, 'Method not allowed');
      }
    } on Object catch (e) {
      try {
        await _sendJson(request, HttpStatus.badGateway, 'Server error: $e');
      } on Object {
        // Response already started; nothing more to do.
      }
    }
  }

  Future<void> _proxy(HttpRequest request) async {
    if (request.method != 'POST') {
      return _sendJson(request, HttpStatus.methodNotAllowed, 'Use POST');
    }
    final key = _apiKey;
    if (key == null) {
      return _sendJson(request, HttpStatus.unauthorized, 'OPENAI_API_KEY is not set on the server');
    }

    final body = BytesBuilder(copy: false);
    await for (final chunk in request) {
      body.add(chunk);
      if (body.length > maxBodyBytes) {
        return _sendJson(request, HttpStatus.requestEntityTooLarge, 'Request too large');
      }
    }

    final upstreamRequest = await _client.postUrl(upstream);
    upstreamRequest.headers
      ..contentType = ContentType.json
      ..set(HttpHeaders.authorizationHeader, 'Bearer $key');
    upstreamRequest.add(body.takeBytes());
    final upstreamResponse = await upstreamRequest.close().timeout(upstreamTimeout);

    request.response.statusCode = upstreamResponse.statusCode;
    request.response.headers.contentType = upstreamResponse.headers.contentType ?? ContentType.json;
    await request.response.addStream(upstreamResponse);
    await request.response.close();
  }

  Future<void> _serveStatic(HttpRequest request) async {
    final segments = request.uri.pathSegments.where((s) => s.isNotEmpty).toList();
    if (segments.any((s) => s == '..' || s.contains('\\'))) {
      return _sendJson(request, HttpStatus.forbidden, 'Forbidden');
    }

    final sep = Platform.pathSeparator;
    // "/" shows the student-helper prototype (with the photo price check);
    // "/price-lens" shows the Flutter app. Its <base href="/"> keeps asset
    // URLs at the root, so serving index.html under another path works.
    final prototype = File('${root.path}${sep}prototype.html');
    final flutterIndex = File('${root.path}${sep}index.html');
    final home = prototype.existsSync() ? prototype : flutterIndex;

    File file;
    if (segments.isEmpty) {
      file = home;
    } else if (segments.length == 1 && segments.first == 'price-lens') {
      file = flutterIndex;
    } else {
      file = File([root.path, ...segments].join(sep));
      if (!file.existsSync() || !file.absolute.path.startsWith(root.absolute.path)) {
        file = home;
      }
    }

    final response = request.response;
    response.headers.contentType = _contentType(file.path);
    final name = file.uri.pathSegments.last;
    response.headers.set(
      HttpHeaders.cacheControlHeader,
      name.endsWith('.html') || name == 'flutter_service_worker.js' || name == 'flutter_bootstrap.js'
          ? 'no-cache'
          : 'public, max-age=3600',
    );
    if (request.method == 'HEAD') {
      response.contentLength = await file.length();
      return response.close();
    }
    await response.addStream(file.openRead());
    await response.close();
  }

  static Future<void> _sendJson(HttpRequest request, int status, String message) async {
    request.response
      ..statusCode = status
      ..headers.contentType = ContentType.json
      ..write(jsonEncode({
        'error': {'message': message},
      }));
    await request.response.close();
  }

  static const _types = {
    'html': 'text/html; charset=utf-8',
    'js': 'text/javascript; charset=utf-8',
    'mjs': 'text/javascript; charset=utf-8',
    'json': 'application/json; charset=utf-8',
    'css': 'text/css; charset=utf-8',
    'wasm': 'application/wasm',
    'png': 'image/png',
    'jpg': 'image/jpeg',
    'ico': 'image/x-icon',
    'svg': 'image/svg+xml',
    'otf': 'font/otf',
    'ttf': 'font/ttf',
    'woff2': 'font/woff2',
    'frag': 'application/octet-stream',
    'bin': 'application/octet-stream',
  };

  static ContentType _contentType(String path) {
    final ext = path.split('.').last.toLowerCase();
    return ContentType.parse(_types[ext] ?? 'application/octet-stream');
  }
}
