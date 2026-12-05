import 'dart:io';
import 'dart:typed_data';

import 'package:flutter_localizations/flutter_localizations.dart' show GlobalWidgetsLocalizations;
import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:price_lens/data/exchange_rate_service.dart';
import 'package:price_lens/data/price_repository.dart';
import 'package:price_lens/data/recognition_service.dart';
import 'package:price_lens/data/settings_store.dart';
import 'package:price_lens/domain/currency.dart';
import 'package:price_lens/domain/exchange_rates.dart';
import 'package:price_lens/domain/recognition.dart';
import 'package:price_lens/l10n/gen/app_localizations.dart';
import 'package:price_lens/ui/home_screen.dart';
import 'package:price_lens/ui/lookup_controller.dart';
import 'package:price_lens/ui/settings_controller.dart';

PriceRepository loadRepository() =>
    PriceRepository.fromJson(File(PriceRepository.assetPath).readAsStringSync());

/// Returns queued results or throws queued exceptions, in order.
class FakeRecognitionService implements RecognitionService {
  FakeRecognitionService([List<Object>? outcomes]) : outcomes = outcomes ?? [];

  final List<Object> outcomes;
  int calls = 0;

  @override
  Future<RecognitionResult> recognize(Uint8List jpeg) async {
    calls++;
    final next = outcomes.removeAt(0);
    if (next is RecognitionResult) return next;
    throw next;
  }
}

class FakeExchangeRateService implements ExchangeRateService {
  FakeExchangeRateService([this.rates]);

  ExchangeRates? rates;

  @override
  Future<ExchangeRates?> fetch() async => rates;
}

final testRates = ExchangeRates(
  ratesFromKrw: const {
    Currency.usd: 0.0007,
    Currency.cny: 0.005,
    Currency.jpy: 0.1,
    Currency.eur: 0.0006,
  },
  updatedAt: DateTime.utc(2026, 11, 30),
);

class MemorySettingsStore implements SettingsStore {
  MemorySettingsStore({this.apiKey, this.currency});

  String? apiKey;
  Currency? currency;

  @override
  Future<String?> readApiKey() async => apiKey;
  @override
  Future<void> writeApiKey(String? key) async => apiKey = (key == null || key.isEmpty) ? null : key;
  @override
  Future<Currency?> readCurrency() async => currency;
  @override
  Future<void> writeCurrency(Currency c) async => currency = c;
}

/// Scrolls [finder] into view, then taps it.
Future<void> tapVisible(WidgetTester tester, Finder finder) async {
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

/// Skips real image decoding in UI tests.
Future<Uint8List?> passThrough(Uint8List bytes) async => bytes;

final photoBytes = Uint8List.fromList([1, 2, 3]);

class TestHarness {
  TestHarness({List<Object>? outcomes, ExchangeRates? rates, String? apiKey = 'sk-test'})
      : recognition = FakeRecognitionService(outcomes),
        repository = loadRepository(),
        settings = SettingsController(MemorySettingsStore(apiKey: apiKey), deviceCountryCode: 'US') {
    lookup = LookupController(
      recognition: recognition,
      exchangeRates: FakeExchangeRateService(rates ?? testRates),
      prepareImage: passThrough,
    );
  }

  final FakeRecognitionService recognition;
  final PriceRepository repository;
  final SettingsController settings;
  late final LookupController lookup;

  Widget app() => MaterialApp(
        locale: const Locale('en'),
        supportedLocales: AppLocalizations.supportedLocales,
        localizationsDelegates: const [
          AppLocalizations.delegate,
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
        ],
        home: HomeScreen(
          lookup: lookup,
          settings: settings,
          repository: repository,
          pickPhoto: (_) async => photoBytes,
          clock: () => DateTime(2026, 12, 1),
        ),
      );
}
