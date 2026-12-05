// ignore: unused_import
import 'package:intl/intl.dart' as intl;

import 'app_localizations.dart';

// ignore_for_file: type=lint

/// The translations for English (`en`).
class AppLocalizationsEn extends AppLocalizations {
  AppLocalizationsEn([String locale = 'en']) : super(locale);

  @override
  String get appTitle => 'Price Lens';

  @override
  String get homeHeadline => 'Is this price fair?';

  @override
  String get homeSubtitle =>
      'Take a photo of Korean food or a menu to see what it usually costs in Korea.';

  @override
  String get takePhoto => 'Take a photo';

  @override
  String get chooseFromGallery => 'Choose from gallery';

  @override
  String get settingsTooltip => 'Settings';

  @override
  String get apiKeyMissingBanner =>
      'Add your OpenAI API key in Settings to start.';

  @override
  String get openSettings => 'Open settings';

  @override
  String get processing => 'Checking the photo…';

  @override
  String get cameraUnavailable =>
      'Can\'t use the camera. You can choose a photo from your gallery instead.';

  @override
  String get typicalPrice => 'Typical price';

  @override
  String perUnit(String unit) {
    return 'per $unit';
  }

  @override
  String aboutAmount(String amount) {
    return '≈ $amount';
  }

  @override
  String rateAsOf(String date) {
    return 'Exchange rate as of $date';
  }

  @override
  String get noExchangeRate =>
      'Exchange rate unavailable right now, so only Korean won is shown.';

  @override
  String sourceLine(String source, String date, String region) {
    return 'Source: $source · Collected $date · $region';
  }

  @override
  String get staleWarning =>
      'This price data is more than 6 months old and may be out of date.';

  @override
  String get referenceNote => 'For reference only. Actual prices vary by shop.';

  @override
  String get wrongItem => 'Wrong item?';

  @override
  String get notSure => 'Not sure what this is';

  @override
  String get notSureHint => 'Pick the closest match to see its price.';

  @override
  String get searchInstead => 'Search instead';

  @override
  String get noPriceDataTitle => 'No price data';

  @override
  String noPriceDataBody(String dish) {
    return 'We recognized $dish, but we don\'t have price data for it yet.';
  }

  @override
  String get noPriceDataGeneric =>
      'We don\'t have price data for this dish yet.';

  @override
  String get notSupportedTitle => 'Not supported yet';

  @override
  String get notSupportedBody =>
      'This version only checks Korean food and menus.';

  @override
  String get unreadableTitle => 'Couldn\'t read the photo';

  @override
  String get unreadableBody =>
      'The photo may be too dark or blurry, or there is no food in it. Please try again.';

  @override
  String get tryAnotherPhoto => 'Try another photo';

  @override
  String get retry => 'Retry';

  @override
  String get errorNoApiKey => 'No OpenAI API key yet. Add it in Settings.';

  @override
  String get errorInvalidApiKey =>
      'The OpenAI API key was rejected. Check it in Settings.';

  @override
  String get errorNetwork =>
      'No internet connection. Check your connection and try again.';

  @override
  String get errorTimeout =>
      'The recognition service took too long (over 15 seconds). Please try again.';

  @override
  String get errorService =>
      'The recognition service had a problem. Please try again in a moment.';

  @override
  String get errorBadResponse =>
      'We couldn\'t understand the recognition result. Please try again.';

  @override
  String get menuTitle => 'Menu prices';

  @override
  String get menuMostlyUnsupported =>
      'This mockup only knows about 10 popular dishes, so many items show no data.';

  @override
  String menuPriceOnBoard(String price) {
    return 'Menu: $price';
  }

  @override
  String get menuNoItems => 'No dishes were found on this menu.';

  @override
  String get compareBelow => 'Below typical range';

  @override
  String get compareWithin => 'Within typical range';

  @override
  String get compareAbove => 'Above typical range';

  @override
  String get compareUnitMismatch => 'Different unit, can\'t compare';

  @override
  String get compareNoPrice => 'Price not readable';

  @override
  String get compareNoData => 'No price data';

  @override
  String get searchTitle => 'Find the right dish';

  @override
  String get searchHint => 'Type a dish name, e.g. tteokbokki';

  @override
  String get searchNoResults => 'No matching dishes.';

  @override
  String get settingsTitle => 'Settings';

  @override
  String get apiKeyLabel => 'OpenAI API key';

  @override
  String get apiKeyHelp =>
      'Stored only on this device in secure storage. Photos are sent to OpenAI for recognition without location data.';

  @override
  String get apiKeySave => 'Save key';

  @override
  String get apiKeySaved => 'API key saved.';

  @override
  String get apiKeyRemove => 'Remove key';

  @override
  String get apiKeyRemoved => 'API key removed.';

  @override
  String get showKey => 'Show key';

  @override
  String get hideKey => 'Hide key';

  @override
  String get currencyLabel => 'Your currency';

  @override
  String get apiKeyManagedByServer =>
      'Managed by the server (OPENAI_API_KEY environment variable). Nothing to enter here. Photos are sent to OpenAI for recognition without location data.';

  @override
  String get errorServerKey =>
      'The server\'s OpenAI API key is missing or invalid. Check OPENAI_API_KEY on the PC running the server, then restart it.';

  @override
  String get permissionPhotoPurpose =>
      'Photos are used only to recognize the dish and are not stored.';
}
