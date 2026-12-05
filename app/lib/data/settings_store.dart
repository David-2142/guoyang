import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';

import '../domain/currency.dart';

/// Stores the user's OpenAI API key and preferred currency.
abstract class SettingsStore {
  Future<String?> readApiKey();
  Future<void> writeApiKey(String? key);
  Future<Currency?> readCurrency();
  Future<void> writeCurrency(Currency currency);
}

/// API key in the platform secure store (Keystore/Keychain), never in the
/// app bundle (constitution VI). Currency in shared preferences.
class DeviceSettingsStore implements SettingsStore {
  DeviceSettingsStore({FlutterSecureStorage? secure})
      : _secure = secure ?? const FlutterSecureStorage();

  static const _apiKeyKey = 'openai_api_key';
  static const _currencyKey = 'currency';

  final FlutterSecureStorage _secure;

  @override
  Future<String?> readApiKey() async {
    final key = await _secure.read(key: _apiKeyKey);
    return (key == null || key.trim().isEmpty) ? null : key.trim();
  }

  @override
  Future<void> writeApiKey(String? key) async {
    final k = key?.trim();
    if (k == null || k.isEmpty) {
      await _secure.delete(key: _apiKeyKey);
    } else {
      await _secure.write(key: _apiKeyKey, value: k);
    }
  }

  @override
  Future<Currency?> readCurrency() async {
    final prefs = await SharedPreferences.getInstance();
    return Currency.tryParse(prefs.getString(_currencyKey));
  }

  @override
  Future<void> writeCurrency(Currency currency) async {
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_currencyKey, currency.code);
  }
}
