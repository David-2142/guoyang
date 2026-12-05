/// Candidates at or above this confidence are shown as confirmed (FR-004).
const double kConfidenceThreshold = 0.7;

/// One possible match for a supported item.
class Candidate {
  const Candidate({required this.itemId, required this.confidence});

  final String itemId;

  /// 0.0–1.0
  final double confidence;
}

/// One line read from a menu board.
class MenuLine {
  const MenuLine({
    required this.textKo,
    required this.nameEn,
    required this.itemId,
    required this.priceKrw,
    required this.unitMatches,
  });

  final String textKo;
  final String nameEn;

  /// Supported item id, or null when the dish is not in the list.
  final String? itemId;
  final int? priceKrw;
  final bool unitMatches;
}

/// What the recognition service found in a photo.
sealed class RecognitionResult {
  const RecognitionResult();
}

class SingleItem extends RecognitionResult {
  SingleItem(this.candidates) {
    if (candidates.isEmpty) throw ArgumentError('SingleItem needs a candidate');
  }

  /// 1–3 candidates sorted by confidence, highest first.
  final List<Candidate> candidates;

  bool get isConfident => candidates.first.confidence >= kConfidenceThreshold;
}

class MenuBoard extends RecognitionResult {
  const MenuBoard(this.lines);

  final List<MenuLine> lines;
}

/// Food that is not in the supported list.
class UnsupportedFood extends RecognitionResult {
  const UnsupportedFood(this.dishNameEn);

  final String? dishNameEn;
}

class NotFood extends RecognitionResult {
  const NotFood();
}

class Unreadable extends RecognitionResult {
  const Unreadable();
}

/// Why a lookup failed (FR-018). Never replaced with a fake result.
enum RecognitionFailure {
  noApiKey,
  invalidApiKey,
  network,
  timeout,
  serviceError,
  badResponse,
}

class RecognitionException implements Exception {
  const RecognitionException(this.failure, [this.detail]);

  final RecognitionFailure failure;
  final String? detail;

  @override
  String toString() => 'RecognitionException($failure${detail == null ? '' : ': $detail'})';
}
