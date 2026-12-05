import 'package:material_ui/material_ui.dart';

import '../domain/currency.dart';
import '../l10n/gen/app_localizations.dart';
import 'settings_controller.dart';

/// API key entry and currency choice (FR-009, research R2).
class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key, required this.settings});

  final SettingsController settings;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _keyController = TextEditingController();
  bool _obscure = true;

  @override
  void dispose() {
    _keyController.dispose();
    super.dispose();
  }

  Future<void> _save(String? key, String message) async {
    await widget.settings.saveApiKey(key);
    if (!mounted) return;
    _keyController.clear();
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(message)));
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: Text(l10n.settingsTitle)),
      body: ListenableBuilder(
        listenable: widget.settings,
        builder: (context, _) => ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Text(l10n.apiKeyLabel, style: theme.textTheme.titleMedium),
            const SizedBox(height: 8),
            if (widget.settings.keyManagedByServer)
              Text(l10n.apiKeyManagedByServer)
            else ..._keyEditor(l10n, theme),
            const Divider(height: 32),
            Text(l10n.currencyLabel, style: theme.textTheme.titleMedium),
            const SizedBox(height: 8),
            SegmentedButton<Currency>(
              segments: [
                for (final c in Currency.values) ButtonSegment(value: c, label: Text(c.code)),
              ],
              selected: {widget.settings.currency},
              onSelectionChanged: (s) => widget.settings.setCurrency(s.first),
            ),
          ],
        ),
      ),
    );
  }

  List<Widget> _keyEditor(AppLocalizations l10n, ThemeData theme) => [
            TextField(
              controller: _keyController,
              obscureText: _obscure,
              autocorrect: false,
              enableSuggestions: false,
              decoration: InputDecoration(
                border: const OutlineInputBorder(),
                hintText: widget.settings.hasApiKey ? '••••••••' : 'sk-...',
                suffixIcon: IconButton(
                  tooltip: _obscure ? l10n.showKey : l10n.hideKey,
                  icon: Icon(_obscure ? Icons.visibility : Icons.visibility_off),
                  onPressed: () => setState(() => _obscure = !_obscure),
                ),
              ),
            ),
            const SizedBox(height: 8),
            Text(l10n.apiKeyHelp, style: theme.textTheme.bodySmall),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                FilledButton(
                  onPressed: () => _save(_keyController.text, l10n.apiKeySaved),
                  child: Text(l10n.apiKeySave),
                ),
                if (widget.settings.hasApiKey)
                  OutlinedButton(
                    onPressed: () => _save(null, l10n.apiKeyRemoved),
                    child: Text(l10n.apiKeyRemove),
                  ),
              ],
            ),
          ];
}
