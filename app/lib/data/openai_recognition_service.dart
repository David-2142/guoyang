import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import '../domain/menu_item.dart';
import '../domain/recognition.dart';
import 'recognition_parser.dart';
import 'recognition_service.dart';

/// Recognizes dishes with the OpenAI Chat Completions API (research R1,
/// contracts/openai-recognition.md).
class OpenAiRecognitionService implements RecognitionService {
  OpenAiRecognitionService({
    required this.items,
    required this.apiKeyProvider,
    Uri? endpoint,
    http.Client? client,
    this.model = 'gpt-4.1-mini',
    this.timeout = const Duration(seconds: 15),
  })  : endpoint = endpoint ?? openAiEndpoint,
        _client = client ?? http.Client(),
        _parser = RecognitionParser(items.map((i) => i.id));

  static final openAiEndpoint = Uri.parse('https://api.openai.com/v1/chat/completions');

  final List<MenuItem> items;

  /// Where requests go: OpenAI directly, or the local server's proxy, which
  /// adds the key from its environment (web build).
  final Uri endpoint;

  /// Reads the key from secure storage at request time. Null when the key is
  /// managed by the server proxy; then no Authorization header is sent.
  final Future<String?> Function()? apiKeyProvider;
  final String model;
  final Duration timeout;
  final http.Client _client;
  final RecognitionParser _parser;

  @override
  Future<RecognitionResult> recognize(Uint8List jpeg) async {
    final headers = {'Content-Type': 'application/json'};
    final provider = apiKeyProvider;
    if (provider != null) {
      final key = await provider();
      if (key == null || key.isEmpty) {
        throw const RecognitionException(RecognitionFailure.noApiKey);
      }
      headers['Authorization'] = 'Bearer $key';
    }

    final http.Response response;
    try {
      response = await _client
          .post(
            endpoint,
            headers: headers,
            body: jsonEncode(buildRequestBody(jpeg)),
          )
          .timeout(timeout);
    } on TimeoutException {
      throw const RecognitionException(RecognitionFailure.timeout);
    } on http.ClientException catch (e) {
      // http wraps socket errors (mobile) and fetch errors (web) in this.
      throw RecognitionException(RecognitionFailure.network, e.message);
    } on Exception catch (e) {
      throw RecognitionException(RecognitionFailure.network, '$e');
    }

    if (response.statusCode == 401) {
      throw const RecognitionException(RecognitionFailure.invalidApiKey);
    }
    if (response.statusCode != 200) {
      throw RecognitionException(RecognitionFailure.serviceError, 'HTTP ${response.statusCode}');
    }

    final String content;
    try {
      final json = jsonDecode(utf8.decode(response.bodyBytes)) as Map<String, dynamic>;
      final message = (json['choices'] as List<dynamic>).first['message'] as Map<String, dynamic>;
      content = message['content'] as String;
    } on Object catch (e) {
      throw RecognitionException(RecognitionFailure.badResponse, 'Unexpected response: $e');
    }
    return _parser.parse(content);
  }

  /// Request body for the Chat Completions call. Public for tests.
  Map<String, dynamic> buildRequestBody(Uint8List jpeg) => {
        'model': model,
        'temperature': 0,
        'messages': [
          {'role': 'system', 'content': systemPrompt()},
          {
            'role': 'user',
            'content': [
              {'type': 'text', 'text': 'Identify the food or read the menu in this photo.'},
              {
                'type': 'image_url',
                'image_url': {'url': 'data:image/jpeg;base64,${base64Encode(jpeg)}'},
              },
            ],
          },
        ],
        'response_format': {
          'type': 'json_schema',
          'json_schema': {'name': 'recognition', 'strict': true, 'schema': responseSchema},
        },
      };

  String systemPrompt() {
    final list = items.map((i) => '- ${i.id}: ${i.nameEn} / ${i.nameKo} (price unit: ${i.unitEn})').join('\n');
    return '''
You identify Korean food in photos for a price-check app used by visitors to Korea.
Supported items (use these ids only):
$list

Decide the kind:
- "single": the photo shows one main dish or drink. Put up to 3 likely supported items in "candidates" with confidence 0-1. If it is food but none of the supported items, use "unsupported_food" instead.
- "menu": the photo is a menu board or price list with several dishes. Fill "menuLines" with every dish you can read: "textKo" as written, "nameEn" an English name, "itemId" the matching supported id or null, "priceKrw" the price in won as an integer or null if unreadable, and "unitMatches" false when the listed portion clearly differs from the supported price unit (e.g. 2 servings, a set, half chicken), otherwise true.
- "unsupported_food": food that is not in the supported list. Put its English name in "dishNameEn".
- "not_food": the main subject is not food or drink.
- "unreadable": too dark, blurry, or nothing recognizable.
Use empty arrays and null for fields that do not apply. Never guess prices that are not visible.''';
  }

  static const Map<String, dynamic> responseSchema = {
    'type': 'object',
    'additionalProperties': false,
    'required': ['kind', 'candidates', 'dishNameEn', 'menuLines'],
    'properties': {
      'kind': {
        'type': 'string',
        'enum': ['single', 'menu', 'unsupported_food', 'not_food', 'unreadable'],
      },
      'candidates': {
        'type': 'array',
        'items': {
          'type': 'object',
          'additionalProperties': false,
          'required': ['itemId', 'confidence'],
          'properties': {
            'itemId': {'type': 'string'},
            'confidence': {'type': 'number'},
          },
        },
      },
      'dishNameEn': {
        'type': ['string', 'null'],
      },
      'menuLines': {
        'type': 'array',
        'items': {
          'type': 'object',
          'additionalProperties': false,
          'required': ['textKo', 'nameEn', 'itemId', 'priceKrw', 'unitMatches'],
          'properties': {
            'textKo': {'type': 'string'},
            'nameEn': {'type': 'string'},
            'itemId': {
              'type': ['string', 'null'],
            },
            'priceKrw': {
              'type': ['integer', 'null'],
            },
            'unitMatches': {'type': 'boolean'},
          },
        },
      },
    },
  };
}
