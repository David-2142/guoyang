import 'dart:typed_data';

import 'package:image_picker/image_picker.dart';
import 'package:material_ui/material_ui.dart';

import '../data/price_repository.dart';
import '../l10n/gen/app_localizations.dart';
import 'item_search_screen.dart';
import 'lookup_controller.dart';
import 'result_view.dart';
import 'settings_controller.dart';
import 'settings_screen.dart';

/// Picks a photo from the camera or gallery. Returns null when cancelled.
typedef PhotoPicker = Future<Uint8List?> Function(ImageSource source);

Future<Uint8List?> pickWithImagePicker(ImageSource source) async {
  // Resize on the platform side first (canvas on web) so the Dart-side
  // re-encode in ImagePreparer stays fast in the browser.
  final file = await ImagePicker().pickImage(source: source, maxWidth: 1280, maxHeight: 1280, imageQuality: 90);
  return file?.readAsBytes();
}

class HomeScreen extends StatefulWidget {
  const HomeScreen({
    super.key,
    required this.lookup,
    required this.settings,
    required this.repository,
    this.pickPhoto = pickWithImagePicker,
    this.clock = DateTime.now,
  });

  final LookupController lookup;
  final SettingsController settings;
  final PriceRepository repository;
  final PhotoPicker pickPhoto;
  final DateTime Function() clock;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  Future<void> _pick(ImageSource source) async {
    Uint8List? bytes;
    try {
      bytes = await widget.pickPhoto(source);
    } on Object {
      if (!mounted) return;
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(AppLocalizations.of(context).cameraUnavailable)),
      );
      return;
    }
    if (bytes != null) await widget.lookup.lookup(bytes);
  }

  Future<void> _openSearch() async {
    final id = await Navigator.of(context).push<String>(
      MaterialPageRoute(builder: (_) => ItemSearchScreen(repository: widget.repository)),
    );
    if (id != null) widget.lookup.selectItem(id);
  }

  void _openSettings() {
    Navigator.of(context).push(
      MaterialPageRoute<void>(builder: (_) => SettingsScreen(settings: widget.settings)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final l10n = AppLocalizations.of(context);
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: Text(l10n.appTitle),
        actions: [
          IconButton(
            tooltip: l10n.settingsTooltip,
            icon: const Icon(Icons.settings),
            onPressed: _openSettings,
          ),
        ],
      ),
      body: ListenableBuilder(
        listenable: Listenable.merge([widget.lookup, widget.settings]),
        builder: (context, _) {
          final lookup = widget.lookup;
          final busy = lookup.status == LookupStatus.processing;
          return ListView(
            padding: const EdgeInsets.all(16),
            children: [
              if (!widget.settings.hasApiKey)
                Card(
                  color: theme.colorScheme.errorContainer,
                  child: ListTile(
                    leading: const Icon(Icons.key),
                    title: Text(l10n.apiKeyMissingBanner),
                    trailing: TextButton(onPressed: _openSettings, child: Text(l10n.openSettings)),
                  ),
                ),
              Text(l10n.homeHeadline, style: theme.textTheme.headlineSmall),
              const SizedBox(height: 4),
              Text(l10n.homeSubtitle),
              const SizedBox(height: 16),
              FilledButton.icon(
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(56)),
                onPressed: busy ? null : () => _pick(ImageSource.camera),
                icon: const Icon(Icons.photo_camera),
                label: Text(l10n.takePhoto),
              ),
              const SizedBox(height: 8),
              OutlinedButton.icon(
                style: OutlinedButton.styleFrom(minimumSize: const Size.fromHeight(56)),
                onPressed: busy ? null : () => _pick(ImageSource.gallery),
                icon: const Icon(Icons.photo_library),
                label: Text(l10n.chooseFromGallery),
              ),
              const SizedBox(height: 4),
              Text(l10n.permissionPhotoPurpose, style: theme.textTheme.bodySmall),
              const SizedBox(height: 16),
              if (busy)
                Column(
                  children: [
                    const CircularProgressIndicator(),
                    const SizedBox(height: 8),
                    Text(l10n.processing),
                  ],
                )
              else
                ResultView(
                  result: lookup.result,
                  failure: lookup.failure,
                  repository: widget.repository,
                  currency: widget.settings.currency,
                  rates: lookup.rates,
                  now: widget.clock(),
                  onSelectItem: lookup.selectItem,
                  onSearch: _openSearch,
                  onRetry: lookup.retry,
                  onPickAgain: () => _pick(ImageSource.camera),
                  keyManagedByServer: widget.settings.keyManagedByServer,
                ),
            ],
          );
        },
      ),
    );
  }
}
