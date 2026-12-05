import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import '../domain/currency.dart';
import '../domain/exchange_rates.dart';

abstract class ExchangeRateService {
  /// Returns current rates, or null when they cannot be fetched.
  Future<ExchangeRates?> fetch();
}

/// Free, keyless rates from open.er-api.com (research R3). Cached in memory
/// for the app session after the first success.
class OpenErApiExchangeRateService implements ExchangeRateService {
  OpenErApiExchangeRateService({http.Client? client, this.timeout = const Duration(seconds: 10)})
      : _client = client ?? http.Client();

  static final endpoint = Uri.parse('https://open.er-api.com/v6/latest/KRW');

  final http.Client _client;
  final Duration timeout;
  ExchangeRates? _cached;

  @override
  Future<ExchangeRates?> fetch() async {
    if (_cached != null) return _cached;
    try {
      final response = await _client.get(endpoint).timeout(timeout);
      if (response.statusCode != 200) return null;
      final rates = parseRates(response.body);
      _cached = rates;
      return rates;
    } on Object {
      // Network, timeout or parse problems: show KRW only (spec edge case).
      return null;
    }
  }

  /// Parses an open.er-api response. Returns null when the result is not
  /// "success" or any supported currency is missing.
  static ExchangeRates? parseRates(String body) {
    try {
      final json = jsonDecode(body) as Map<String, dynamic>;
      if (json['result'] != 'success') return null;
      final rates = json['rates'] as Map<String, dynamic>;
      final map = <Currency, double>{};
      for (final c in Currency.values) {
        final value = rates[c.code];
        if (value is! num || value <= 0) return null;
        map[c] = value.toDouble();
      }
      final updated = _parseRfc1123(json['time_last_update_utc'] as String?) ?? DateTime.now().toUtc();
      return ExchangeRates(ratesFromKrw: map, updatedAt: updated);
    } on Object {
      return null;
    }
  }

  static const _months = {
    'Jan': 1, 'Feb': 2, 'Mar': 3, 'Apr': 4, 'May': 5, 'Jun': 6, //
    'Jul': 7, 'Aug': 8, 'Sep': 9, 'Oct': 10, 'Nov': 11, 'Dec': 12,
  };

  /// Parses e.g. "Sun, 30 Nov 2026 00:02:31 +0000".
  static DateTime? _parseRfc1123(String? value) {
    if (value == null) return null;
    final m = RegExp(r'(\d{1,2}) (\w{3}) (\d{4}) (\d{2}):(\d{2}):(\d{2})').firstMatch(value);
    if (m == null) return null;
    final month = _months[m.group(2)];
    if (month == null) return null;
    return DateTime.utc(
      int.parse(m.group(3)!),
      month,
      int.parse(m.group(1)!),
      int.parse(m.group(4)!),
      int.parse(m.group(5)!),
      int.parse(m.group(6)!),
    );
  }
}
