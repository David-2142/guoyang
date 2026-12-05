import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:price_lens/data/openai_recognition_service.dart';
import 'package:price_lens/domain/recognition.dart';

import '../fakes.dart';

http.Response chatResponse(Map<String, Object?> content) => http.Response.bytes(
      utf8.encode(jsonEncode({
        'choices': [
          {
            'message': {'role': 'assistant', 'content': jsonEncode(content)},
          },
        ],
      })),
      200,
      headers: {'content-type': 'application/json'},
    );

Matcher failsWith(RecognitionFailure f) =>
    throwsA(isA<RecognitionException>().having((e) => e.failure, 'failure', f));

void main() {
  final items = loadRepository().items;
  final jpeg = Uint8List.fromList([0xFF, 0xD8, 0xFF, 0xD9]);

  OpenAiRecognitionService service(MockClientHandler handler, {String? key = 'sk-test', Duration? timeout}) =>
      OpenAiRecognitionService(
        items: items,
        apiKeyProvider: () async => key,
        client: MockClient(handler),
        timeout: timeout ?? const Duration(seconds: 15),
      );

  test('sends the key, image and strict schema, and parses the result', () async {
    late http.Request sent;
    final s = service((req) async {
      sent = req;
      return chatResponse({
        'kind': 'single',
        'candidates': [{'itemId': 'gimbap', 'confidence': 0.92}],
        'dishNameEn': 'Gimbap',
        'menuLines': [],
      });
    });

    final result = await s.recognize(jpeg);

    expect(result, isA<SingleItem>());
    expect(sent.url, OpenAiRecognitionService.openAiEndpoint);
    expect(sent.headers['Authorization'], 'Bearer sk-test');
    final body = jsonDecode(sent.body) as Map<String, dynamic>;
    expect(body['model'], 'gpt-4.1-mini');
    expect(body['response_format']['json_schema']['strict'], isTrue);
    final system = body['messages'][0]['content'] as String;
    for (final item in items) {
      expect(system, contains(item.id));
    }
    final image = body['messages'][1]['content'][1]['image_url']['url'] as String;
    expect(image, 'data:image/jpeg;base64,${base64Encode(jpeg)}');
  });

  test('server-proxy mode: custom endpoint and no Authorization header', () async {
    late http.Request sent;
    final s = OpenAiRecognitionService(
      items: items,
      apiKeyProvider: null,
      endpoint: Uri.parse('https://solo.example/api/openai/chat/completions'),
      client: MockClient((req) async {
        sent = req;
        return chatResponse({'kind': 'not_food', 'candidates': [], 'dishNameEn': null, 'menuLines': []});
      }),
    );

    expect(await s.recognize(jpeg), isA<NotFood>());
    expect(sent.url.path, '/api/openai/chat/completions');
    expect(sent.headers.containsKey('Authorization'), isFalse);
  });

  test('no API key → noApiKey without calling the network', () async {
    var called = false;
    final s = service((_) async {
      called = true;
      return http.Response('', 200);
    }, key: null);
    await expectLater(s.recognize(jpeg), failsWith(RecognitionFailure.noApiKey));
    expect(called, isFalse);
  });

  test('maps HTTP errors', () async {
    await expectLater(service((_) async => http.Response('', 401)).recognize(jpeg),
        failsWith(RecognitionFailure.invalidApiKey));
    await expectLater(service((_) async => http.Response('', 429)).recognize(jpeg),
        failsWith(RecognitionFailure.serviceError));
    await expectLater(service((_) async => http.Response('', 500)).recognize(jpeg),
        failsWith(RecognitionFailure.serviceError));
  });

  test('maps network errors and timeouts', () async {
    await expectLater(service((_) async => throw const FormatException('weird')).recognize(jpeg),
        failsWith(RecognitionFailure.network));
    await expectLater(service((_) async => throw http.ClientException('down')).recognize(jpeg),
        failsWith(RecognitionFailure.network));
    await expectLater(
      service((_) => Completer<http.Response>().future, timeout: const Duration(milliseconds: 10)).recognize(jpeg),
      failsWith(RecognitionFailure.timeout),
    );
  });

  test('unexpected response shape → badResponse', () async {
    await expectLater(service((_) async => http.Response('{"choices": []}', 200)).recognize(jpeg),
        failsWith(RecognitionFailure.badResponse));
  });
}
