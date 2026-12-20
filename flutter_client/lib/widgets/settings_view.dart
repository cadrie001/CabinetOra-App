import 'package:flutter/material.dart';

import '../state/app_state.dart';

class SettingsView extends StatefulWidget {
  final CabinetoraAppState appState;

  const SettingsView({super.key, required this.appState});

  @override
  State<SettingsView> createState() => _SettingsViewState();
}

class _SettingsViewState extends State<SettingsView> {
  late final TextEditingController _orgCtrl = TextEditingController(
    text: widget.appState.currentUser?.organisationName ?? '',
  );
  late final TextEditingController _sheetLCtrl = TextEditingController(
    text: widget.appState.activeProject!.sheetSettings.sheetLength.round().toString(),
  );
  late final TextEditingController _sheetWCtrl = TextEditingController(
    text: widget.appState.activeProject!.sheetSettings.sheetWidth.round().toString(),
  );
  late final TextEditingController _markupCtrl = TextEditingController(
    text: widget.appState.activeProject!.costing.markupPercent.round().toString(),
  );

  @override
  void dispose() {
    _orgCtrl.dispose();
    _sheetLCtrl.dispose();
    _sheetWCtrl.dispose();
    _markupCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final app = widget.appState;
    final proj = app.activeProject!;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Workspace Preferences', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                const SizedBox(height: 10),
                SwitchListTile.adaptive(
                  contentPadding: EdgeInsets.zero,
                  title: const Text('Dark Theme'),
                  value: app.themeMode == ThemeMode.dark,
                  onChanged: (_) => app.toggleTheme(),
                ),
                SwitchListTile.adaptive(
                  contentPadding: EdgeInsets.zero,
                  title: Text('Display Units (${app.displayUnit.name})'),
                  subtitle: const Text('Switch between millimetres (mm) and metres (m)'),
                  value: app.displayUnit.name == 'm',
                  onChanged: (_) => app.toggleDisplayUnit(),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text('Workshop & Board Defaults', style: TextStyle(fontSize: 15, fontWeight: FontWeight.w800)),
                const SizedBox(height: 12),
                TextField(
                  controller: _orgCtrl,
                  decoration: const InputDecoration(labelText: 'Workshop / Company Name'),
                ),
                const SizedBox(height: 10),
                Row(
                  children: [
                    Expanded(
                      child: TextField(
                        controller: _sheetLCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(labelText: 'Sheet Length (mm)'),
                      ),
                    ),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                        controller: _sheetWCtrl,
                        keyboardType: TextInputType.number,
                        decoration: const InputDecoration(labelText: 'Sheet Width (mm)'),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                TextField(
                  controller: _markupCtrl,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: 'Quote Markup (%)'),
                ),
                const SizedBox(height: 14),
                FilledButton(
                  onPressed: () async {
                    await app.updateWorkshopProfile(_orgCtrl.text, '');
                    app.updateSheetSettings(
                      proj.sheetSettings.copyWith(
                        sheetLength: double.tryParse(_sheetLCtrl.text) ?? 2750,
                        sheetWidth: double.tryParse(_sheetWCtrl.text) ?? 1830,
                      ),
                    );
                    app.updateCostingSettings(
                      proj.costing.copyWith(
                        businessName: _orgCtrl.text.trim(),
                        markupPercent: double.tryParse(_markupCtrl.text) ?? 25,
                      ),
                    );
                    if (context.mounted) {
                      ScaffoldMessenger.of(context).showSnackBar(
                        const SnackBar(content: Text('Settings saved and synced.')),
                      );
                    }
                  },
                  child: const Text('Save Settings'),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
