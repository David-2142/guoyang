/// Category of a supported menu item.
enum MenuCategory {
  snack,
  korean,
  chicken,
  drink;

  static MenuCategory parse(String value) => MenuCategory.values.firstWhere(
        (c) => c.name == value,
        orElse: () => throw FormatException('Unknown category: $value'),
      );
}

/// A food or menu item the app can show prices for.
class MenuItem {
  MenuItem({
    required this.id,
    required this.nameEn,
    required this.nameKo,
    required this.category,
    required this.unitEn,
  }) {
    if (id.trim().isEmpty ||
        nameEn.trim().isEmpty ||
        nameKo.trim().isEmpty ||
        unitEn.trim().isEmpty) {
      throw ArgumentError('MenuItem fields must not be empty (id: "$id")');
    }
  }

  final String id;
  final String nameEn;
  final String nameKo;
  final MenuCategory category;

  /// Unit the price refers to, e.g. "1 roll", "1 serving".
  final String unitEn;
}
