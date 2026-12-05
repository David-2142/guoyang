import 'package:flutter/foundation.dart';

import '../data/exchange_rate_service.dart';
import '../data/image_preparer.dart';
import '../data/recognition_service.dart';
import '../domain/exchange_rates.dart';
import '../domain/recognition.dart';

enum LookupStatus { idle, processing, success, failure }

/// Drives one photo lookup: prepare image → recognize → show result.
class LookupController extends ChangeNotifier {
  LookupController({
    required this.recognition,
    required this.exchangeRates,
    Future<Uint8List?> Function(Uint8List bytes)? prepareImage,
  }) : _prepareImage = prepareImage ?? _prepareInBackground;

  final RecognitionService recognition;
  final ExchangeRateService exchangeRates;
  final Future<Uint8List?> Function(Uint8List bytes) _prepareImage;

  LookupStatus _status = LookupStatus.idle;
  RecognitionResult? _result;
  RecognitionFailure? _failure;
  ExchangeRates? _rates;
  Uint8List? _lastPhoto;

  LookupStatus get status => _status;
  RecognitionResult? get result => _result;
  RecognitionFailure? get failure => _failure;

  /// Null when rates could not be fetched; the UI then shows KRW only.
  ExchangeRates? get rates => _rates;

  /// Starts a lookup for a freshly picked photo.
  Future<void> lookup(Uint8List photo) {
    _lastPhoto = photo;
    return _run(photo);
  }

  /// Re-runs the last lookup after a failure (FR-018).
  Future<void> retry() async {
    final photo = _lastPhoto;
    if (photo != null) await _run(photo);
  }

  /// The user confirmed or corrected the dish (FR-004, FR-005). The original
  /// recognition result is replaced.
  void selectItem(String itemId) {
    _result = SingleItem([Candidate(itemId: itemId, confidence: 1.0)]);
    _failure = null;
    _status = LookupStatus.success;
    notifyListeners();
  }

  void reset() {
    _status = LookupStatus.idle;
    _result = null;
    _failure = null;
    notifyListeners();
  }

  Future<void> _run(Uint8List photo) async {
    _status = LookupStatus.processing;
    _result = null;
    _failure = null;
    notifyListeners();

    final ratesFuture = _loadRates();
    try {
      final prepared = await _prepareImage(photo);
      _result = prepared == null ? const Unreadable() : await recognition.recognize(prepared);
      _status = LookupStatus.success;
    } on RecognitionException catch (e) {
      _failure = e.failure;
      _status = LookupStatus.failure;
    } on Object {
      _failure = RecognitionFailure.serviceError;
      _status = LookupStatus.failure;
    }
    await ratesFuture;
    notifyListeners();
  }

  Future<void> _loadRates() async {
    _rates ??= await exchangeRates.fetch();
  }
}

Future<Uint8List?> _prepareInBackground(Uint8List bytes) => compute(_prepare, bytes);

Uint8List? _prepare(Uint8List bytes) => const ImagePreparer().prepare(bytes);
