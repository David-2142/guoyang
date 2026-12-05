import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/intl.dart' as intl;

import 'app_localizations_en.dart';

// ignore_for_file: type=lint

/// Callers can lookup localized strings with an instance of AppLocalizations
/// returned by `AppLocalizations.of(context)`.
///
/// Applications need to include `AppLocalizations.delegate()` in their app's
/// `localizationDelegates` list, and the locales they support in the app's
/// `supportedLocales` list. For example:
///
/// ```dart
/// import 'gen/app_localizations.dart';
///
/// return MaterialApp(
///   localizationsDelegates: AppLocalizations.localizationsDelegates,
///   supportedLocales: AppLocalizations.supportedLocales,
///   home: MyApplicationHome(),
/// );
/// ```
///
/// ## Update pubspec.yaml
///
/// Please make sure to update your pubspec.yaml to include the following
/// packages:
///
/// ```yaml
/// dependencies:
///   # Internationalization support.
///   flutter_localizations:
///     sdk: flutter
///   intl: any # Use the pinned version from flutter_localizations
///
///   # Rest of dependencies
/// ```
///
/// ## iOS Applications
///
/// iOS applications define key application metadata, including supported
/// locales, in an Info.plist file that is built into the application bundle.
/// To configure the locales supported by your app, you’ll need to edit this
/// file.
///
/// First, open your project’s ios/Runner.xcworkspace Xcode workspace file.
/// Then, in the Project Navigator, open the Info.plist file under the Runner
/// project’s Runner folder.
///
/// Next, select the Information Property List item, select Add Item from the
/// Editor menu, then select Localizations from the pop-up menu.
///
/// Select and expand the newly-created Localizations item then, for each
/// locale your application supports, add a new item and select the locale
/// you wish to add from the pop-up menu in the Value field. This list should
/// be consistent with the languages listed in the AppLocalizations.supportedLocales
/// property.
abstract class AppLocalizations {
  AppLocalizations(String locale)
    : localeName = intl.Intl.canonicalizedLocale(locale.toString());

  final String localeName;

  static AppLocalizations of(BuildContext context) {
    return Localizations.of<AppLocalizations>(context, AppLocalizations)!;
  }

  static const LocalizationsDelegate<AppLocalizations> delegate =
      _AppLocalizationsDelegate();

  /// A list of this localizations delegate along with the default localizations
  /// delegates.
  ///
  /// Returns a list of localizations delegates containing this delegate along with
  /// GlobalMaterialLocalizations.delegate, GlobalCupertinoLocalizations.delegate,
  /// and GlobalWidgetsLocalizations.delegate.
  ///
  /// Additional delegates can be added by appending to this list in
  /// MaterialApp. This list does not have to be used at all if a custom list
  /// of delegates is preferred or required.
  static const List<LocalizationsDelegate<dynamic>> localizationsDelegates =
      <LocalizationsDelegate<dynamic>>[
        delegate,
        GlobalMaterialLocalizations.delegate,
        GlobalCupertinoLocalizations.delegate,
        GlobalWidgetsLocalizations.delegate,
      ];

  /// A list of this localizations delegate's supported locales.
  static const List<Locale> supportedLocales = <Locale>[Locale('en')];

  /// No description provided for @appTitle.
  ///
  /// In en, this message translates to:
  /// **'Price Lens'**
  String get appTitle;

  /// No description provided for @homeHeadline.
  ///
  /// In en, this message translates to:
  /// **'Is this price fair?'**
  String get homeHeadline;

  /// No description provided for @homeSubtitle.
  ///
  /// In en, this message translates to:
  /// **'Take a photo of Korean food or a menu to see what it usually costs in Korea.'**
  String get homeSubtitle;

  /// No description provided for @takePhoto.
  ///
  /// In en, this message translates to:
  /// **'Take a photo'**
  String get takePhoto;

  /// No description provided for @chooseFromGallery.
  ///
  /// In en, this message translates to:
  /// **'Choose from gallery'**
  String get chooseFromGallery;

  /// No description provided for @settingsTooltip.
  ///
  /// In en, this message translates to:
  /// **'Settings'**
  String get settingsTooltip;

  /// No description provided for @apiKeyMissingBanner.
  ///
  /// In en, this message translates to:
  /// **'Add your OpenAI API key in Settings to start.'**
  String get apiKeyMissingBanner;

  /// No description provided for @openSettings.
  ///
  /// In en, this message translates to:
  /// **'Open settings'**
  String get openSettings;

  /// No description provided for @processing.
  ///
  /// In en, this message translates to:
  /// **'Checking the photo…'**
  String get processing;

  /// No description provided for @cameraUnavailable.
  ///
  /// In en, this message translates to:
  /// **'Can\'t use the camera. You can choose a photo from your gallery instead.'**
  String get cameraUnavailable;

  /// No description provided for @typicalPrice.
  ///
  /// In en, this message translates to:
  /// **'Typical price'**
  String get typicalPrice;

  /// No description provided for @perUnit.
  ///
  /// In en, this message translates to:
  /// **'per {unit}'**
  String perUnit(String unit);

  /// No description provided for @aboutAmount.
  ///
  /// In en, this message translates to:
  /// **'≈ {amount}'**
  String aboutAmount(String amount);

  /// No description provided for @rateAsOf.
  ///
  /// In en, this message translates to:
  /// **'Exchange rate as of {date}'**
  String rateAsOf(String date);

  /// No description provided for @noExchangeRate.
  ///
  /// In en, this message translates to:
  /// **'Exchange rate unavailable right now, so only Korean won is shown.'**
  String get noExchangeRate;

  /// No description provided for @sourceLine.
  ///
  /// In en, this message translates to:
  /// **'Source: {source} · Collected {date} · {region}'**
  String sourceLine(String source, String date, String region);

  /// No description provided for @staleWarning.
  ///
  /// In en, this message translates to:
  /// **'This price data is more than 6 months old and may be out of date.'**
  String get staleWarning;

  /// No description provided for @referenceNote.
  ///
  /// In en, this message translates to:
  /// **'For reference only. Actual prices vary by shop.'**
  String get referenceNote;

  /// No description provided for @wrongItem.
  ///
  /// In en, this message translates to:
  /// **'Wrong item?'**
  String get wrongItem;

  /// No description provided for @notSure.
  ///
  /// In en, this message translates to:
  /// **'Not sure what this is'**
  String get notSure;

  /// No description provided for @notSureHint.
  ///
  /// In en, this message translates to:
  /// **'Pick the closest match to see its price.'**
  String get notSureHint;

  /// No description provided for @searchInstead.
  ///
  /// In en, this message translates to:
  /// **'Search instead'**
  String get searchInstead;

  /// No description provided for @noPriceDataTitle.
  ///
  /// In en, this message translates to:
  /// **'No price data'**
  String get noPriceDataTitle;

  /// No description provided for @noPriceDataBody.
  ///
  /// In en, this message translates to:
  /// **'We recognized {dish}, but we don\'t have price data for it yet.'**
  String noPriceDataBody(String dish);

  /// No description provided for @noPriceDataGeneric.
  ///
  /// In en, this message translates to:
  /// **'We don\'t have price data for this dish yet.'**
  String get noPriceDataGeneric;

  /// No description provided for @notSupportedTitle.
  ///
  /// In en, this message translates to:
  /// **'Not supported yet'**
  String get notSupportedTitle;

  /// No description provided for @notSupportedBody.
  ///
  /// In en, this message translates to:
  /// **'This version only checks Korean food and menus.'**
  String get notSupportedBody;

  /// No description provided for @unreadableTitle.
  ///
  /// In en, this message translates to:
  /// **'Couldn\'t read the photo'**
  String get unreadableTitle;

  /// No description provided for @unreadableBody.
  ///
  /// In en, this message translates to:
  /// **'The photo may be too dark or blurry, or there is no food in it. Please try again.'**
  String get unreadableBody;

  /// No description provided for @tryAnotherPhoto.
  ///
  /// In en, this message translates to:
  /// **'Try another photo'**
  String get tryAnotherPhoto;

  /// No description provided for @retry.
  ///
  /// In en, this message translates to:
  /// **'Retry'**
  String get retry;

  /// No description provided for @errorNoApiKey.
  ///
  /// In en, this message translates to:
  /// **'No OpenAI API key yet. Add it in Settings.'**
  String get errorNoApiKey;

  /// No description provided for @errorInvalidApiKey.
  ///
  /// In en, this message translates to:
  /// **'The OpenAI API key was rejected. Check it in Settings.'**
  String get errorInvalidApiKey;

  /// No description provided for @errorNetwork.
  ///
  /// In en, this message translates to:
  /// **'No internet connection. Check your connection and try again.'**
  String get errorNetwork;

  /// No description provided for @errorTimeout.
  ///
  /// In en, this message translates to:
  /// **'The recognition service took too long (over 15 seconds). Please try again.'**
  String get errorTimeout;

  /// No description provided for @errorService.
  ///
  /// In en, this message translates to:
  /// **'The recognition service had a problem. Please try again in a moment.'**
  String get errorService;

  /// No description provided for @errorBadResponse.
  ///
  /// In en, this message translates to:
  /// **'We couldn\'t understand the recognition result. Please try again.'**
  String get errorBadResponse;

  /// No description provided for @menuTitle.
  ///
  /// In en, this message translates to:
  /// **'Menu prices'**
  String get menuTitle;

  /// No description provided for @menuMostlyUnsupported.
  ///
  /// In en, this message translates to:
  /// **'This mockup only knows about 10 popular dishes, so many items show no data.'**
  String get menuMostlyUnsupported;

  /// No description provided for @menuPriceOnBoard.
  ///
  /// In en, this message translates to:
  /// **'Menu: {price}'**
  String menuPriceOnBoard(String price);

  /// No description provided for @menuNoItems.
  ///
  /// In en, this message translates to:
  /// **'No dishes were found on this menu.'**
  String get menuNoItems;

  /// No description provided for @compareBelow.
  ///
  /// In en, this message translates to:
  /// **'Below typical range'**
  String get compareBelow;

  /// No description provided for @compareWithin.
  ///
  /// In en, this message translates to:
  /// **'Within typical range'**
  String get compareWithin;

  /// No description provided for @compareAbove.
  ///
  /// In en, this message translates to:
  /// **'Above typical range'**
  String get compareAbove;

  /// No description provided for @compareUnitMismatch.
  ///
  /// In en, this message translates to:
  /// **'Different unit, can\'t compare'**
  String get compareUnitMismatch;

  /// No description provided for @compareNoPrice.
  ///
  /// In en, this message translates to:
  /// **'Price not readable'**
  String get compareNoPrice;

  /// No description provided for @compareNoData.
  ///
  /// In en, this message translates to:
  /// **'No price data'**
  String get compareNoData;

  /// No description provided for @searchTitle.
  ///
  /// In en, this message translates to:
  /// **'Find the right dish'**
  String get searchTitle;

  /// No description provided for @searchHint.
  ///
  /// In en, this message translates to:
  /// **'Type a dish name, e.g. tteokbokki'**
  String get searchHint;

  /// No description provided for @searchNoResults.
  ///
  /// In en, this message translates to:
  /// **'No matching dishes.'**
  String get searchNoResults;

  /// No description provided for @settingsTitle.
  ///
  /// In en, this message translates to:
  /// **'Settings'**
  String get settingsTitle;

  /// No description provided for @apiKeyLabel.
  ///
  /// In en, this message translates to:
  /// **'OpenAI API key'**
  String get apiKeyLabel;

  /// No description provided for @apiKeyHelp.
  ///
  /// In en, this message translates to:
  /// **'Stored only on this device in secure storage. Photos are sent to OpenAI for recognition without location data.'**
  String get apiKeyHelp;

  /// No description provided for @apiKeySave.
  ///
  /// In en, this message translates to:
  /// **'Save key'**
  String get apiKeySave;

  /// No description provided for @apiKeySaved.
  ///
  /// In en, this message translates to:
  /// **'API key saved.'**
  String get apiKeySaved;

  /// No description provided for @apiKeyRemove.
  ///
  /// In en, this message translates to:
  /// **'Remove key'**
  String get apiKeyRemove;

  /// No description provided for @apiKeyRemoved.
  ///
  /// In en, this message translates to:
  /// **'API key removed.'**
  String get apiKeyRemoved;

  /// No description provided for @showKey.
  ///
  /// In en, this message translates to:
  /// **'Show key'**
  String get showKey;

  /// No description provided for @hideKey.
  ///
  /// In en, this message translates to:
  /// **'Hide key'**
  String get hideKey;

  /// No description provided for @currencyLabel.
  ///
  /// In en, this message translates to:
  /// **'Your currency'**
  String get currencyLabel;

  /// No description provided for @apiKeyManagedByServer.
  ///
  /// In en, this message translates to:
  /// **'Managed by the server (OPENAI_API_KEY environment variable). Nothing to enter here. Photos are sent to OpenAI for recognition without location data.'**
  String get apiKeyManagedByServer;

  /// No description provided for @errorServerKey.
  ///
  /// In en, this message translates to:
  /// **'The server\'s OpenAI API key is missing or invalid. Check OPENAI_API_KEY on the PC running the server, then restart it.'**
  String get errorServerKey;

  /// No description provided for @permissionPhotoPurpose.
  ///
  /// In en, this message translates to:
  /// **'Photos are used only to recognize the dish and are not stored.'**
  String get permissionPhotoPurpose;
}

class _AppLocalizationsDelegate
    extends LocalizationsDelegate<AppLocalizations> {
  const _AppLocalizationsDelegate();

  @override
  Future<AppLocalizations> load(Locale locale) {
    return SynchronousFuture<AppLocalizations>(lookupAppLocalizations(locale));
  }

  @override
  bool isSupported(Locale locale) =>
      <String>['en'].contains(locale.languageCode);

  @override
  bool shouldReload(_AppLocalizationsDelegate old) => false;
}

AppLocalizations lookupAppLocalizations(Locale locale) {
  // Lookup logic when only language code is specified.
  switch (locale.languageCode) {
    case 'en':
      return AppLocalizationsEn();
  }

  throw FlutterError(
    'AppLocalizations.delegate failed to load unsupported locale "$locale". This is likely '
    'an issue with the localizations generation tool. Please file an issue '
    'on GitHub with a reproducible sample app and the gen-l10n configuration '
    'that was used.',
  );
}
