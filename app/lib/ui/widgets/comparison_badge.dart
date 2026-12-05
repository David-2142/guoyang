import 'package:material_ui/material_ui.dart';

import '../../domain/price_comparison.dart';
import '../../l10n/gen/app_localizations.dart';

/// Neutral label for a menu price vs the typical range (FR-011). Uses text
/// and an icon, not color alone.
class ComparisonBadge extends StatelessWidget {
  const ComparisonBadge(this.comparison, {super.key});

  final PriceComparison comparison;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final scheme = Theme.of(context).colorScheme;
    final (String label, IconData icon, Color bg, Color fg) = switch (comparison) {
      PriceComparison.below => (l10n.compareBelow, Icons.south, scheme.secondaryContainer, scheme.onSecondaryContainer),
      PriceComparison.within => (l10n.compareWithin, Icons.check, scheme.primaryContainer, scheme.onPrimaryContainer),
      PriceComparison.above => (l10n.compareAbove, Icons.north, scheme.tertiaryContainer, scheme.onTertiaryContainer),
      PriceComparison.unitMismatch => (l10n.compareUnitMismatch, Icons.swap_horiz, scheme.surfaceContainerHighest, scheme.onSurfaceVariant),
      PriceComparison.noPrice => (l10n.compareNoPrice, Icons.help_outline, scheme.surfaceContainerHighest, scheme.onSurfaceVariant),
      PriceComparison.noData => (l10n.compareNoData, Icons.remove, scheme.surfaceContainerHighest, scheme.onSurfaceVariant),
    };

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(color: bg, borderRadius: BorderRadius.circular(16)),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icon, size: 16, color: fg),
          const SizedBox(width: 4),
          Flexible(child: Text(label, style: TextStyle(color: fg))),
        ],
      ),
    );
  }
}
