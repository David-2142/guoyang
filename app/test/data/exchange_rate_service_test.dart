import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:price_lens/data/exchange_rate_service.dart';
import 'package:price_lens/domain/currency.dart';

String body({String result = 'success', Map<String, num>? rates}) => jsonEncode({
      'result': result,
      'time_last_update_utc': 'Sun, 30 Nov 2026 00:02:31 +0000',
      'rates': rates ?? {'USD': 0.00068, 'CNY': 0.0049, 'JPY': 0.105, 'EUR': 0.00064, 'KRW': 1},
    });

void main() {
  test('parses rates and update time, and caches the result', () async {
    var calls = 0;
    final service = OpenErApiExchangeRateService(
      client: MockClient((req) async {
        calls++;
        expect(req.url, OpenErApiExchangeRateService.endpoint);
        return http.Response(body(), 200);
      }),
    );

    final rates = await service.fetch();
    expect(rates!.ratesFromKrw[Currency.jpy], 0.105);
    expect(rates.updatedAt, DateTime.utc(2026, 11, 30, 0, 2, 31));

    await service.fetch();
    expect(calls, 1);
  });

  test('returns null on HTTP error, failure result or missing currency', () async {
    Future<Object?> fetchWith(http.Response r) =>
        OpenErApiExchangeRateService(client: MockClient((_) async => r)).fetch();

    expect(await fetchWith(http.Response('oops', 500)), isNull);
    expect(await fetchWith(http.Response(body(result: 'error'), 200)), isNull);
    expect(await fetchWith(http.Response(body(rates: {'USD': 0.0007}), 200)), isNull);
  });

  test('returns null when the network fails', () async {
    final service = OpenErApiExchangeRateService(
      client: MockClient((_) async => throw http.ClientException('offline')),
    );
    expect(await service.fetch(), isNull);
  });
}
