import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

import '../../tool/dev_server.dart';

void main() {
  late Directory root;
  late HttpServer upstream;
  late HttpServer server;
  late Uri base;
  String? seenAuth;
  String? seenBody;

  Future<void> start({String? key}) async {
    final handler = PriceLensServer(
      root: root,
      apiKey: key,
      upstream: Uri.parse('http://127.0.0.1:${upstream.port}/v1/chat/completions'),
    );
    server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    server.listen(handler.handle);
    base = Uri.parse('http://127.0.0.1:${server.port}');
  }

  setUp(() async {
    root = await Directory.systemTemp.createTemp('price_lens_web');
    File('${root.path}/index.html').writeAsStringSync('<title>Price Lens</title>');
    File('${root.path}/main.dart.js').writeAsStringSync('console.log(1)');
    seenAuth = null;
    seenBody = null;
    upstream = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    upstream.listen((req) async {
      seenAuth = req.headers.value(HttpHeaders.authorizationHeader);
      seenBody = await utf8.decodeStream(req);
      req.response
        ..statusCode = 200
        ..headers.contentType = ContentType.json
        ..write('{"ok":true}');
      await req.response.close();
    });
  });

  tearDown(() async {
    await server.close(force: true);
    await upstream.close(force: true);
    await root.delete(recursive: true);
  });

  Future<(int, String)> send(String method, String path, [String? body]) async {
    final client = HttpClient();
    final req = await client.openUrl(method, base.resolve(path));
    if (body != null) req.write(body);
    final res = await req.close();
    final text = await utf8.decodeStream(res);
    client.close();
    return (res.statusCode, text);
  }

  test('serves files; without a prototype, / and unknown paths get index.html', () async {
    await start(key: 'sk-env');
    expect(await send('GET', '/'), (200, '<title>Price Lens</title>'));
    expect(await send('GET', '/main.dart.js'), (200, 'console.log(1)'));
    expect(await send('GET', '/some/route'), (200, '<title>Price Lens</title>'));
  });

  test('with a prototype: / shows it and /price-lens shows the Flutter app', () async {
    File('${root.path}/prototype.html').writeAsStringSync('<title>Prototype</title>');
    await start(key: 'sk-env');
    expect(await send('GET', '/'), (200, '<title>Prototype</title>'));
    expect(await send('GET', '/prototype.html'), (200, '<title>Prototype</title>'));
    expect(await send('GET', '/price-lens'), (200, '<title>Price Lens</title>'));
    expect(await send('GET', '/nope'), (200, '<title>Prototype</title>'));
    expect(await send('GET', '/main.dart.js'), (200, 'console.log(1)'));
  });

  test('does not serve files outside the web root', () async {
    File('${root.parent.path}/secret.txt').writeAsStringSync('secret');
    addTearDown(() => File('${root.parent.path}/secret.txt').deleteSync());
    await start(key: 'sk-env');
    final (_, body) = await send('GET', '/%2E%2E/secret.txt');
    expect(body, isNot(contains('secret')));
  });

  test('proxies to OpenAI with the server-side key', () async {
    await start(key: 'sk-env');
    final (status, body) = await send('POST', proxyPath, '{"model":"x"}');
    expect(status, 200);
    expect(body, '{"ok":true}');
    expect(seenAuth, 'Bearer sk-env');
    expect(seenBody, '{"model":"x"}');
  });

  test('returns 401 without calling OpenAI when the key is missing', () async {
    await start(key: '  ');
    final (status, _) = await send('POST', proxyPath, '{}');
    expect(status, 401);
    expect(seenAuth, isNull);
  });

  test('rejects non-POST proxy calls and other methods', () async {
    await start(key: 'sk-env');
    expect((await send('GET', proxyPath)).$1, 405);
    expect((await send('DELETE', '/index.html')).$1, 405);
  });
}
