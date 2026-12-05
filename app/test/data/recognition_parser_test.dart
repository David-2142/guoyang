import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:price_lens/data/recognition_parser.dart';
import 'package:price_lens/domain/recognition.dart';

String content({
  String kind = 'single',
  List<Map<String, Object?>> candidates = const [],
  String? dishNameEn,
  List<Map<String, Object?>> menuLines = const [],
}) =>
    jsonEncode({'kind': kind, 'candidates': candidates, 'dishNameEn': dishNameEn, 'menuLines': menuLines});

Matcher failsWith(RecognitionFailure f) =>
    throwsA(isA<RecognitionException>().having((e) => e.failure, 'failure', f));

void main() {
  final parser = RecognitionParser(['gimbap', 'tteokbokki', 'bibimbap', 'americano']);

  group('single', () {
    test('drops unknown ids, sorts, clamps and keeps at most 3', () {
      final r = parser.parse(content(candidates: [
        {'itemId': 'pizza', 'confidence': 0.99},
        {'itemId': 'tteokbokki', 'confidence': 0.2},
        {'itemId': 'gimbap', 'confidence': 1.4},
        {'itemId': 'bibimbap', 'confidence': 0.5},
        {'itemId': 'americano', 'confidence': -1},
      ])) as SingleItem;

      expect(r.candidates.map((c) => c.itemId), ['gimbap', 'bibimbap', 'tteokbokki']);
      expect(r.candidates.first.confidence, 1.0);
      expect(r.isConfident, isTrue);
    });

    test('keeps the best confidence for duplicate ids', () {
      final r = parser.parse(content(candidates: [
        {'itemId': 'gimbap', 'confidence': 0.3},
        {'itemId': 'gimbap', 'confidence': 0.6},
      ])) as SingleItem;
      expect(r.candidates.single.confidence, 0.6);
      expect(r.isConfident, isFalse);
    });

    test('becomes UnsupportedFood when no candidate is supported', () {
      final r = parser.parse(content(candidates: [{'itemId': 'pizza', 'confidence': 0.9}], dishNameEn: 'Pizza'));
      expect(r, isA<UnsupportedFood>().having((u) => u.dishNameEn, 'name', 'Pizza'));
    });
  });

  test('menu lines: unknown id → null, non-positive price → null', () {
    final r = parser.parse(content(kind: 'menu', menuLines: [
      {'textKo': '김밥', 'nameEn': 'Gimbap', 'itemId': 'gimbap', 'priceKrw': 4000, 'unitMatches': true},
      {'textKo': '라면', 'nameEn': 'Ramyeon', 'itemId': 'ramyeon', 'priceKrw': 0, 'unitMatches': true},
      {'textKo': '떡볶이 2인분', 'nameEn': 'Tteokbokki x2', 'itemId': 'tteokbokki', 'priceKrw': null, 'unitMatches': false},
    ])) as MenuBoard;

    expect(r.lines[0].itemId, 'gimbap');
    expect(r.lines[0].priceKrw, 4000);
    expect(r.lines[1].itemId, isNull);
    expect(r.lines[1].priceKrw, isNull);
    expect(r.lines[2].unitMatches, isFalse);
  });

  test('other kinds', () {
    expect(parser.parse(content(kind: 'unsupported_food', dishNameEn: ' ')),
        isA<UnsupportedFood>().having((u) => u.dishNameEn, 'name', isNull));
    expect(parser.parse(content(kind: 'not_food')), isA<NotFood>());
    expect(parser.parse(content(kind: 'unreadable')), isA<Unreadable>());
  });

  test('bad content → badResponse', () {
    expect(() => parser.parse('not json'), failsWith(RecognitionFailure.badResponse));
    expect(() => parser.parse(content(kind: 'mystery')), failsWith(RecognitionFailure.badResponse));
    expect(() => parser.parse('{"kind":"single"}'), failsWith(RecognitionFailure.badResponse));
    expect(
      () => parser.parse(content(kind: 'menu', menuLines: [{'textKo': 'x'}])),
      failsWith(RecognitionFailure.badResponse),
    );
  });
}
