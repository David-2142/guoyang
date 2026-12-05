import 'package:flutter/foundation.dart';

import '../data/settings_store.dart';
import '../domain/currency.dart';

/// App settings shown in the UI: whether an API key exists and the chosen
/// home currency.
class SettingsController extends ChangeNotifier {
  SettingsController(this._store, {String? deviceCountryCode, this.keyManagedByServer = false})
      : _currency = Currency.defaultFor(deviceCountryCode);

  final SettingsStore _store;

  /// True for the web build: the local server adds the key from its
  /// OPENAI_API_KEY environment variable, so users never enter one.
  final bool keyManagedByServer;

  bool _hasApiKey = false;
  Currency _currency;

  bool get hasApiKey => keyManagedByServer || _hasApiKey;
  Currency get currency => _currency;

  Future<void> load() async {
    if (!keyManagedByServer) _hasApiKey = (await _store.readApiKey()) != null;
    _currency = await _store.readCurrency() ?? _currency;
    notifyListeners();
  }

  Future<String?> readApiKey() => _store.readApiKey();

  Future<void> saveApiKey(String? key) async {
    await _store.writeApiKey(key);
    _hasApiKey = (await _store.readApiKey()) != null;
    notifyListeners();
  }

  Future<void> setCurrency(Currency currency) async {
    _currency = currency;
    notifyListeners();
    await _store.writeCurrency(currency);
  }
}
