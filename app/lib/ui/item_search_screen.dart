import 'package:material_ui/material_ui.dart';

import '../data/price_repository.dart';
import '../l10n/gen/app_localizations.dart';

/// Lets the user pick the right dish by name (FR-005). Pops with the item id.
class ItemSearchScreen extends StatefulWidget {
  const ItemSearchScreen({super.key, required this.repository});

  final PriceRepository repository;

  @override
  State<ItemSearchScreen> createState() => _ItemSearchScreenState();
}

class _ItemSearchScreenState extends State<ItemSearchScreen> {
  String _query = '';

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final results = widget.repository.search(_query);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.searchTitle)),
      body: Column(
        children: [
          Padding(
            padding: const EdgeInsets.all(16),
            child: TextField(
              autofocus: true,
              decoration: InputDecoration(
                prefixIcon: const Icon(Icons.search),
                hintText: l10n.searchHint,
                border: const OutlineInputBorder(),
              ),
              onChanged: (v) => setState(() => _query = v),
            ),
          ),
          Expanded(
            child: results.isEmpty
                ? Center(child: Text(l10n.searchNoResults))
                : ListView.builder(
                    itemCount: results.length,
                    itemBuilder: (context, i) {
                      final item = results[i];
                      return ListTile(
                        minTileHeight: 56,
                        title: Text(item.nameEn),
                        subtitle: Text(item.nameKo),
                        onTap: () => Navigator.of(context).pop(item.id),
                      );
                    },
                  ),
          ),
        ],
      ),
    );
  }
}
