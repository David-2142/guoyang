import 'package:flutter_test/flutter_test.dart';
import 'package:price_lens/domain/currency.dart';
import 'package:price_lens/domain/exchange_rates.dart';
import 'package:price_lens/domain/menu_item.dart';
import 'package:price_lens/domain/price_comparison.dart';
import 'package:price_lens/domain/price_range.dart';
import 'package:price_lens/domain/recognition.dart';

PriceRange range({int min = 3000, int max = 5000, DateTime? collectedOn}) => PriceRange(
      itemId: 'gimbap',
      minKrw: min,
      maxKrw: max,
      source: 'test',
      collectedOn: collectedOn ?? DateTime(2026, 11, 30),
      region: 'Nationwide',
    );

void main() {
  group('MenuItem', () {
    test('rejects empty names', () {
      expect(
        () => MenuItem(id: 'x', nameEn: ' ', nameKo: '김밥', category: MenuCategory.snack, unitEn: '1 roll'),
        throwsArgumentError,
      );
    });

    test('parses categories and rejects unknown ones', () {
      expect(MenuCategory.parse('drink'), MenuCategory.drink);
      expect(() => MenuCategory.parse('souvenir'), throwsFormatException);
    });
  });

  group('PriceRange', () {
    test('requires 0 < min <= max', () {
      expect(() => range(min: 0), throwsArgumentError);
      expect(() => range(min: 6000, max: 5000), throwsArgumentError);
      expect(range(min: 5000, max: 5000).maxKrw, 5000);
    });

    test('is stale after about six months', () {
      final r = range(collectedOn: DateTime(2026, 1, 1));
      expect(r.isStale(DateTime(2026, 6, 1)), isFalse);
      expect(r.isStale(DateTime(2026, 7, 10)), isTrue);
    });
  });

  group('comparePrice', () {
    final r = range();

    test('noData when there is no range', () {
      expect(comparePrice(range: null, priceKrw: 4000, unitMatches: true), PriceComparison.noData);
    });

    test('noPrice when no price was read', () {
      expect(comparePrice(range: r, priceKrw: null, unitMatches: true), PriceComparison.noPrice);
    });

    test('unitMismatch when units differ', () {
      expect(comparePrice(range: r, priceKrw: 4000, unitMatches: false), PriceComparison.unitMismatch);
    });

    test('below, within (inclusive bounds) and above', () {
      expect(comparePrice(range: r, priceKrw: 2999, unitMatches: true), PriceComparison.below);
      expect(comparePrice(range: r, priceKrw: 3000, unitMatches: true), PriceComparison.within);
      expect(comparePrice(range: r, priceKrw: 5000, unitMatches: true), PriceComparison.within);
      expect(comparePrice(range: r, priceKrw: 5001, unitMatches: true), PriceComparison.above);
    });
  });

  group('Currency', () {
    test('defaults by country, falling back to USD', () {
      expect(Currency.defaultFor('JP'), Currency.jpy);
      expect(Currency.defaultFor('cn'), Currency.cny);
      expect(Currency.defaultFor('DE'), Currency.eur);
      expect(Currency.defaultFor('US'), Currency.usd);
      expect(Currency.defaultFor('KR'), Currency.usd);
      expect(Currency.defaultFor(null), Currency.usd);
    });

    test('formats with the right decimals', () {
      expect(Currency.usd.format(2.705), r'$2.71');
      expect(Currency.jpy.format(1234.4), '¥1,234');
      expect(Currency.eur.format(1234.5), '€1,234.50');
      expect(formatKrw(12000), '₩12,000');
      expect(formatKrw(500), '₩500');
    });

    test('tryParse', () {
      expect(Currency.tryParse('EUR'), Currency.eur);
      expect(Currency.tryParse('KRW'), isNull);
    });
  });

  test('ExchangeRates converts and handles missing rates', () {
    final rates = ExchangeRates(ratesFromKrw: {Currency.usd: 0.0007}, updatedAt: DateTime(2026));
    expect(rates.convert(10000, Currency.usd), closeTo(7.0, 1e-9));
    expect(rates.convert(10000, Currency.jpy), isNull);
  });

  test('SingleItem confidence threshold', () {
    expect(SingleItem(const [Candidate(itemId: 'a', confidence: 0.7)]).isConfident, isTrue);
    expect(SingleItem(const [Candidate(itemId: 'a', confidence: 0.69)]).isConfident, isFalse);
    expect(() => SingleItem(const []), throwsArgumentError);
  });
}
