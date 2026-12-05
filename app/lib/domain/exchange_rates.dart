import 'currency.dart';

/// Exchange rates from KRW to supported currencies.
class ExchangeRates {
  const ExchangeRates({required this.ratesFromKrw, required this.updatedAt});

  /// Units of foreign currency per 1 KRW.
  final Map<Currency, double> ratesFromKrw;
  final DateTime updatedAt;

  /// Converts won to [currency], or null when the rate is missing.
  double? convert(int krw, Currency currency) {
    final rate = ratesFromKrw[currency];
    return rate == null ? null : krw * rate;
  }
}
