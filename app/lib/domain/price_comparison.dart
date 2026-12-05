import 'price_range.dart';

/// How a price read from a photo compares with the typical range (FR-011).
enum PriceComparison { below, within, above, unitMismatch, noPrice, noData }

PriceComparison comparePrice({
  required PriceRange? range,
  required int? priceKrw,
  required bool unitMatches,
}) {
  if (range == null) return PriceComparison.noData;
  if (priceKrw == null) return PriceComparison.noPrice;
  if (!unitMatches) return PriceComparison.unitMismatch;
  if (priceKrw < range.minKrw) return PriceComparison.below;
  if (priceKrw > range.maxKrw) return PriceComparison.above;
  return PriceComparison.within;
}
