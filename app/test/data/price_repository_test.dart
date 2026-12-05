import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:price_lens/data/price_repository.dart';

Map<String, dynamic> item(String id, {int min = 1000, int max = 2000}) => {
      'id': id,
      'nameEn': 'Item $id',
      'nameKo': '품목$id',
      'category': 'snack',
      'unitEn': '1 serving',
      'minKrw': min,
      'maxKrw': max,
    };

String data(List<Map<String, dynamic>> items) => jsonEncode({
      'source': 'test',
      'collectedOn': '2026-11-30',
      'region': 'Nationwide',
      'items': items,
    });

void main() {
  test('bundled prices.json loads and follows the contract', () {
    final source = File(PriceRepository.assetPath).readAsStringSync();
    final repo = PriceRepository.fromJson(source);

    expect(repo.items.length, inInclusiveRange(8, 12));
    for (final item in repo.items) {
      final r = repo.rangeFor(item.id)!;
      expect(r.minKrw, greaterThan(0));
      expect(r.maxKrw, greaterThanOrEqualTo(r.minKrw));
      expect(r.source, 'Web search–based estimate');
      expect(r.region, 'Nationwide');
    }
  });

  test('rejects duplicate ids', () {
    final items = [for (var i = 0; i < 8; i++) item('a$i'), item('a0')];
    expect(() => PriceRepository.fromJson(data(items)), throwsFormatException);
  });

  test('rejects min > max', () {
    final items = [for (var i = 0; i < 7; i++) item('a$i'), item('bad', min: 3000, max: 2000)];
    expect(() => PriceRepository.fromJson(data(items)), throwsFormatException);
  });

  test('rejects too few items, bad JSON and missing fields', () {
    expect(() => PriceRepository.fromJson(data([item('a')])), throwsFormatException);
    expect(() => PriceRepository.fromJson('{nope'), throwsFormatException);
    final missing = [for (var i = 0; i < 8; i++) item('a$i')]..first.remove('nameKo');
    expect(() => PriceRepository.fromJson(data(missing)), throwsFormatException);
  });

  group('lookup and search', () {
    final repo = PriceRepository.fromJson(File(PriceRepository.assetPath).readAsStringSync());

    test('itemById / rangeFor', () {
      expect(repo.itemById('gimbap')?.nameKo, '김밥');
      expect(repo.itemById('pizza'), isNull);
      expect(repo.rangeFor(null), isNull);
    });

    test('search matches English case-insensitively and Korean', () {
      expect(repo.search('TTEOK').map((i) => i.id), contains('tteokbokki'));
      expect(repo.search('냉면').single.id, 'naengmyeon');
      expect(repo.search('').length, repo.items.length);
      expect(repo.search('zzz'), isEmpty);
    });
  });
}
