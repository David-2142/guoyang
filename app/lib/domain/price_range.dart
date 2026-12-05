/// Typical price range for one item, in Korean won.
class PriceRange {
  PriceRange({
    required this.itemId,
    required this.minKrw,
    required this.maxKrw,
    required this.source,
    required this.collectedOn,
    required this.region,
  }) {
    if (minKrw <= 0 || maxKrw < minKrw) {
      throw ArgumentError(
        'Invalid price range for $itemId: $minKrw–$maxKrw (need 0 < min <= max)',
      );
    }
  }

  /// Data older than this is flagged as stale (FR-013, ~6 months).
  static const staleAfter = Duration(days: 183);

  final String itemId;
  final int minKrw;
  final int maxKrw;
  final String source;
  final DateTime collectedOn;
  final String region;

  bool isStale(DateTime now) => now.difference(collectedOn) > staleAfter;
}
