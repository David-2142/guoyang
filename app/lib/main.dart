import 'package:flutter/foundation.dart' show kIsWeb;
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'app.dart';
import 'data/exchange_rate_service.dart';
import 'data/openai_recognition_service.dart';
import 'data/price_repository.dart';
import 'data/settings_store.dart';
import 'ui/home_screen.dart';
import 'ui/lookup_controller.dart';
import 'ui/settings_controller.dart';

/// Web build: requests go to the serving PC's proxy (tool/dev_server.dart),
/// which adds the key from OPENAI_API_KEY. Mobile builds use the key the user
/// enters in Settings.
const bool useServerProxy = kIsWeb;

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();

  final repository = PriceRepository.fromJson(await rootBundle.loadString(PriceRepository.assetPath));
  final settings = SettingsController(
    DeviceSettingsStore(),
    deviceCountryCode: WidgetsBinding.instance.platformDispatcher.locale.countryCode,
    keyManagedByServer: useServerProxy,
  );
  await settings.load();

  final recognition = useServerProxy
      ? OpenAiRecognitionService(
          items: repository.items,
          apiKeyProvider: null,
          endpoint: Uri.base.resolve('api/openai/chat/completions'),
        )
      : OpenAiRecognitionService(items: repository.items, apiKeyProvider: settings.readApiKey);

  final lookup = LookupController(
    recognition: recognition,
    exchangeRates: OpenErApiExchangeRateService(),
  );

  runApp(
    PriceLensApp(
      home: HomeScreen(lookup: lookup, settings: settings, repository: repository),
    ),
  );
}
