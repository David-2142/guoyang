import 'dart:convert';

import '../domain/recognition.dart';

/// Turns the model's JSON into a [RecognitionResult], enforcing the app-side
/// rules in contracts/openai-recognition.md.
class RecognitionParser {
  RecognitionParser(Iterable<String> supportedIds) : _supported = supportedIds.toSet();

  static const maxCandidates = 3;

  final Set<String> _supported;

  /// Throws [RecognitionException] with [RecognitionFailure.badResponse] when
  /// the content is not valid JSON or required fields are missing.
  RecognitionResult parse(String content) {
    final Map<String, dynamic> json;
    try {
      json = jsonDecode(content) as Map<String, dynamic>;
    } on Object catch (e) {
      throw RecognitionException(RecognitionFailure.badResponse, 'Invalid JSON: $e');
    }

    try {
      final kind = json['kind'] as String;
      final dishNameEn = _nonEmpty(json['dishNameEn'] as String?);
      switch (kind) {
        case 'single':
          final candidates = _candidates(json['candidates'] as List<dynamic>);
          if (candidates.isEmpty) return UnsupportedFood(dishNameEn);
          return SingleItem(candidates);
        case 'menu':
          return MenuBoard(_menuLines(json['menuLines'] as List<dynamic>));
        case 'unsupported_food':
          return UnsupportedFood(dishNameEn);
        case 'not_food':
          return const NotFood();
        case 'unreadable':
          return const Unreadable();
        default:
          throw RecognitionException(RecognitionFailure.badResponse, 'Unknown kind: $kind');
      }
    } on RecognitionException {
      rethrow;
    } on Object catch (e) {
      throw RecognitionException(RecognitionFailure.badResponse, 'Missing or invalid field: $e');
    }
  }

  List<Candidate> _candidates(List<dynamic> raw) {
    final best = <String, double>{};
    for (final c in raw.cast<Map<String, dynamic>>()) {
      final id = c['itemId'] as String;
      if (!_supported.contains(id)) continue;
      final confidence = (c['confidence'] as num).toDouble().clamp(0.0, 1.0);
      if (confidence > (best[id] ?? -1)) best[id] = confidence;
    }
    final list = [
      for (final e in best.entries) Candidate(itemId: e.key, confidence: e.value),
    ]..sort((a, b) => b.confidence.compareTo(a.confidence));
    return list.take(maxCandidates).toList();
  }

  List<MenuLine> _menuLines(List<dynamic> raw) => [
        for (final l in raw.cast<Map<String, dynamic>>())
          MenuLine(
            textKo: l['textKo'] as String,
            nameEn: l['nameEn'] as String,
            itemId: _supported.contains(l['itemId']) ? l['itemId'] as String : null,
            priceKrw: _positive(l['priceKrw'] as num?),
            unitMatches: l['unitMatches'] as bool,
          ),
      ];

  static int? _positive(num? value) => (value == null || value <= 0) ? null : value.round();

  static String? _nonEmpty(String? value) =>
      (value == null || value.trim().isEmpty) ? null : value.trim();
}
