import 'package:material_ui/material_ui.dart';

import '../../domain/currency.dart';
import '../../domain/exchange_rates.dart';
import '../../domain/menu_item.dart';
import '../../domain/price_range.dart';
import '../../l10n/gen/app_localizations.dart';
import '../format.dart';

/// Typical price for one dish: names, KRW range, converted range and the
/// source context required by constitution V (FR-007–FR-009, FR-013).
class PriceCard extends StatelessWidget {
  const PriceCard({
    super.key,
    required this.item,
    required this.range,
    required this.currency,
    required this.rates,
    required this.now,
  });

  final MenuItem item;
  final PriceRange range;
  final Currency currency;
  final ExchangeRates? rates;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final min = rates?.convert(range.minKrw, currency);
    final max = rates?.convert(range.maxKrw, currency);

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(item.nameEn, style: theme.textTheme.headlineSmall),
            Text(item.nameKo, style: theme.textTheme.titleMedium),
            const SizedBox(height: 16),
            Text(l10n.typicalPrice, style: theme.textTheme.labelLarge),
            Text(
              '${formatKrw(range.minKrw)} – ${formatKrw(range.maxKrw)}',
              style: theme.textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.bold),
            ),
            Text(l10n.perUnit(item.unitEn), style: theme.textTheme.bodyMedium),
            const SizedBox(height: 8),
            if (min != null && max != null) ...[
              Text(
                l10n.aboutAmount('${currency.format(min)} – ${currency.format(max)}'),
                style: theme.textTheme.titleLarge,
              ),
              Text(l10n.rateAsOf(formatDate(rates!.updatedAt)), style: theme.textTheme.bodySmall),
            ] else
              Text(l10n.noExchangeRate, style: theme.textTheme.bodySmall),
            const Divider(height: 24),
            Text(
              l10n.sourceLine(range.source, formatDate(range.collectedOn), range.region),
              style: theme.textTheme.bodySmall,
            ),
            if (range.isStale(now)) ...[
              const SizedBox(height: 8),
              Row(
                children: [
                  Icon(Icons.warning_amber, color: theme.colorScheme.error, semanticLabel: 'Warning'),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(l10n.staleWarning, style: TextStyle(color: theme.colorScheme.error)),
                  ),
                ],
              ),
            ],
            const SizedBox(height: 4),
            Text(l10n.referenceNote, style: theme.textTheme.bodySmall),
          ],
        ),
      ),
    );
  }
}
