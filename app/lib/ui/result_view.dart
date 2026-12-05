import 'package:material_ui/material_ui.dart';

import '../data/price_repository.dart';
import '../domain/currency.dart';
import '../domain/exchange_rates.dart';
import '../domain/menu_item.dart';
import '../domain/price_comparison.dart';
import '../domain/recognition.dart';
import '../l10n/gen/app_localizations.dart';
import 'format.dart';
import 'widgets/comparison_badge.dart';
import 'widgets/price_card.dart';

/// Shows a recognition result or failure.
class ResultView extends StatelessWidget {
  const ResultView({
    super.key,
    required this.result,
    required this.failure,
    required this.repository,
    required this.currency,
    required this.rates,
    required this.now,
    required this.onSelectItem,
    required this.onSearch,
    required this.onRetry,
    required this.onPickAgain,
    this.keyManagedByServer = false,
  });

  final RecognitionResult? result;
  final RecognitionFailure? failure;
  final PriceRepository repository;
  final Currency currency;
  final ExchangeRates? rates;
  final DateTime now;
  final ValueChanged<String> onSelectItem;
  final VoidCallback onSearch;
  final VoidCallback onRetry;
  final VoidCallback onPickAgain;
  final bool keyManagedByServer;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final f = failure;
    if (f != null) {
      return _Message(
        icon: Icons.cloud_off,
        title: _failureText(l10n, f, keyManagedByServer),
        actionLabel: l10n.retry,
        onAction: onRetry,
      );
    }

    return switch (result) {
      null => const SizedBox.shrink(),
      final SingleItem r when r.isConfident => _confirmed(context, r.candidates.first.itemId),
      final SingleItem r => _uncertain(context, r),
      final MenuBoard r => _MenuList(
          board: r,
          repository: repository,
          currency: currency,
          rates: rates,
        ),
      UnsupportedFood(:final dishNameEn) => _Message(
          icon: Icons.info_outline,
          title: l10n.noPriceDataTitle,
          body: dishNameEn == null ? l10n.noPriceDataGeneric : l10n.noPriceDataBody(dishNameEn),
          actionLabel: l10n.searchInstead,
          onAction: onSearch,
          secondaryLabel: l10n.tryAnotherPhoto,
          onSecondary: onPickAgain,
        ),
      NotFood() => _Message(
          icon: Icons.block,
          title: l10n.notSupportedTitle,
          body: l10n.notSupportedBody,
          actionLabel: l10n.tryAnotherPhoto,
          onAction: onPickAgain,
        ),
      Unreadable() => _Message(
          icon: Icons.photo_camera_outlined,
          title: l10n.unreadableTitle,
          body: l10n.unreadableBody,
          actionLabel: l10n.tryAnotherPhoto,
          onAction: onPickAgain,
        ),
    };
  }

  Widget _confirmed(BuildContext context, String itemId) {
    final l10n = AppLocalizations.of(context);
    final item = repository.itemById(itemId);
    final range = repository.rangeFor(itemId);
    if (item == null || range == null) {
      return _Message(icon: Icons.info_outline, title: l10n.noPriceDataTitle, body: l10n.noPriceDataGeneric);
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        PriceCard(item: item, range: range, currency: currency, rates: rates, now: now),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: onSearch,
          icon: const Icon(Icons.edit),
          label: Text(l10n.wrongItem),
        ),
      ],
    );
  }

  Widget _uncertain(BuildContext context, SingleItem r) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final candidates = [
      for (final c in r.candidates)
        if (repository.itemById(c.itemId) case final MenuItem item) item,
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          children: [
            const Icon(Icons.help_outline),
            const SizedBox(width: 8),
            Expanded(child: Text(l10n.notSure, style: theme.textTheme.titleLarge)),
          ],
        ),
        const SizedBox(height: 4),
        Text(l10n.notSureHint),
        const SizedBox(height: 12),
        for (final item in candidates)
          Card(
            child: ListTile(
              minTileHeight: 56,
              title: Text(item.nameEn),
              subtitle: Text(item.nameKo),
              trailing: const Icon(Icons.chevron_right),
              onTap: () => onSelectItem(item.id),
            ),
          ),
        const SizedBox(height: 8),
        OutlinedButton.icon(
          onPressed: onSearch,
          icon: const Icon(Icons.search),
          label: Text(l10n.searchInstead),
        ),
      ],
    );
  }

  static String _failureText(AppLocalizations l10n, RecognitionFailure f, bool serverKey) => switch (f) {
        RecognitionFailure.noApiKey || RecognitionFailure.invalidApiKey when serverKey => l10n.errorServerKey,
        RecognitionFailure.noApiKey => l10n.errorNoApiKey,
        RecognitionFailure.invalidApiKey => l10n.errorInvalidApiKey,
        RecognitionFailure.network => l10n.errorNetwork,
        RecognitionFailure.timeout => l10n.errorTimeout,
        RecognitionFailure.serviceError => l10n.errorService,
        RecognitionFailure.badResponse => l10n.errorBadResponse,
      };
}

class _MenuList extends StatelessWidget {
  const _MenuList({
    required this.board,
    required this.repository,
    required this.currency,
    required this.rates,
  });

  final MenuBoard board;
  final PriceRepository repository;
  final Currency currency;
  final ExchangeRates? rates;

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    if (board.lines.isEmpty) {
      return _Message(icon: Icons.menu_book, title: l10n.menuNoItems);
    }
    final known = board.lines.where((l) => repository.rangeFor(l.itemId) != null).length;
    final mostlyUnknown = known * 2 < board.lines.length;

    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(l10n.menuTitle, style: theme.textTheme.titleLarge),
        if (mostlyUnknown) ...[
          const SizedBox(height: 8),
          Text(l10n.menuMostlyUnsupported, style: theme.textTheme.bodyMedium),
        ],
        const SizedBox(height: 8),
        for (final line in board.lines) _row(context, line),
        const SizedBox(height: 8),
        Text(_sourceNote(context), style: theme.textTheme.bodySmall),
      ],
    );
  }

  /// Source, collection date and region for the menu prices (FR-008).
  String _sourceNote(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final range = repository.items.isEmpty ? null : repository.rangeFor(repository.items.first.id);
    if (range == null) return l10n.referenceNote;
    return '${l10n.sourceLine(range.source, formatDate(range.collectedOn), range.region)}\n'
        '${l10n.referenceNote}';
  }

  Widget _row(BuildContext context, MenuLine line) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    final range = repository.rangeFor(line.itemId);
    final comparison = comparePrice(range: range, priceKrw: line.priceKrw, unitMatches: line.unitMatches);
    final converted = range == null ? null : rates?.convert(range.minKrw, currency);
    final convertedMax = range == null ? null : rates?.convert(range.maxKrw, currency);

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(line.nameEn, style: theme.textTheme.titleMedium),
            Text(line.textKo, style: theme.textTheme.bodyMedium),
            if (line.priceKrw != null) Text(l10n.menuPriceOnBoard(formatKrw(line.priceKrw!))),
            if (range != null) ...[
              Text(
                '${l10n.typicalPrice}: ${formatKrw(range.minKrw)} – ${formatKrw(range.maxKrw)}',
                style: theme.textTheme.bodyLarge?.copyWith(fontWeight: FontWeight.bold),
              ),
              if (converted != null && convertedMax != null)
                Text(l10n.aboutAmount('${currency.format(converted)} – ${currency.format(convertedMax)}')),
            ],
            const SizedBox(height: 8),
            ComparisonBadge(comparison),
          ],
        ),
      ),
    );
  }
}

class _Message extends StatelessWidget {
  const _Message({
    required this.icon,
    required this.title,
    this.body,
    this.actionLabel,
    this.onAction,
    this.secondaryLabel,
    this.onSecondary,
  });

  final IconData icon;
  final String title;
  final String? body;
  final String? actionLabel;
  final VoidCallback? onAction;
  final String? secondaryLabel;
  final VoidCallback? onSecondary;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Icon(icon, size: 40),
            const SizedBox(height: 8),
            Text(title, style: theme.textTheme.titleLarge, textAlign: TextAlign.center),
            if (body != null) ...[
              const SizedBox(height: 8),
              Text(body!, textAlign: TextAlign.center),
            ],
            if (actionLabel != null && onAction != null) ...[
              const SizedBox(height: 16),
              FilledButton(onPressed: onAction, child: Text(actionLabel!)),
            ],
            if (secondaryLabel != null && onSecondary != null) ...[
              const SizedBox(height: 8),
              OutlinedButton(onPressed: onSecondary, child: Text(secondaryLabel!)),
            ],
          ],
        ),
      ),
    );
  }
}
