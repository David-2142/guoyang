import 'dart:convert';

import '../domain/menu_item.dart';
import '../domain/price_range.dart';

/// Supported menu items and their typical prices, loaded from a bundled
/// JSON asset (contracts/price-data.md).
class PriceRepository {
  PriceRepository._(this.items, this._ranges);

  static const assetPath = 'assets/data/prices.json';
  static const minItems = 8;
  static const maxItems = 12;

  /// Parses and validates the asset JSON. Throws [FormatException] when the
  /// data breaks the contract.
  factory PriceRepository.fromJson(String source) {
    final Object? decoded;
    try {
      decoded = jsonDecode(source);
    } on FormatException catch (e) {
      throw FormatException('prices.json is not valid JSON: ${e.message}');
    }
    if (decoded is! Map<String, dynamic>) {
      throw const FormatException('prices.json must be an object');
    }
    try {
      final sourceLabel = decoded['source'] as String;
      final collectedOn = DateTime.parse(decoded['collectedOn'] as String);
      final region = decoded['region'] as String;
      final rawItems = decoded['items'] as List<dynamic>;

      if (rawItems.length < minItems || rawItems.length > maxItems) {
        throw FormatException(
          'prices.json must have $minItems–$maxItems items, found ${rawItems.length}',
        );
      }

      final items = <MenuItem>[];
      final ranges = <String, PriceRange>{};
      for (final raw in rawItems.cast<Map<String, dynamic>>()) {
        final item = MenuItem(
          id: raw['id'] as String,
          nameEn: raw['nameEn'] as String,
          nameKo: raw['nameKo'] as String,
          category: MenuCategory.parse(raw['category'] as String),
          unitEn: raw['unitEn'] as String,
        );
        if (ranges.containsKey(item.id)) {
          throw FormatException('Duplicate item id: ${item.id}');
        }
        items.add(item);
        ranges[item.id] = PriceRange(
          itemId: item.id,
          minKrw: raw['minKrw'] as int,
          maxKrw: raw['maxKrw'] as int,
          source: sourceLabel,
          collectedOn: collectedOn,
          region: region,
        );
      }
      return PriceRepository._(List.unmodifiable(items), ranges);
    } on FormatException {
      rethrow;
    } on Object catch (e) {
      // TypeError (missing/wrong-typed field) or ArgumentError (bad values).
      throw FormatException('prices.json breaks the data contract: $e');
    }
  }

  final List<MenuItem> items;
  final Map<String, PriceRange> _ranges;

  MenuItem? itemById(String? id) {
    if (id == null) return null;
    for (final item in items) {
      if (item.id == id) return item;
    }
    return null;
  }

  PriceRange? rangeFor(String? itemId) => itemId == null ? null : _ranges[itemId];

  /// Case-insensitive partial match on English or Korean names.
  /// An empty query returns every item.
  List<MenuItem> search(String query) {
    final q = query.trim().toLowerCase();
    if (q.isEmpty) return items;
    return items
        .where((i) => i.nameEn.toLowerCase().contains(q) || i.nameKo.contains(q))
        .toList();
  }
}
