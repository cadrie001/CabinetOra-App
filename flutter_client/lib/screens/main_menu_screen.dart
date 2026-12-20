import 'package:flutter/material.dart';

import '../data/pg_bison_catalog.dart';
import '../models/cabinet_models.dart';
import '../state/app_state.dart';
import '../theme/cabinetora_theme.dart';
import '../widgets/brand_logo.dart';

class MainMenuScreen extends StatelessWidget {
  final CabinetoraAppState appState;

  const MainMenuScreen({super.key, required this.appState});

  Future<void> _showNewProjectDialog(
    BuildContext context, {
    String initialTemplate = 'kitchen',
  }) async {
    final nameCtrl = TextEditingController(
      text: initialTemplate == 'wardrobe'
          ? 'Master Bedroom Wardrobe'
          : (initialTemplate == 'blank' ? 'Custom Room Run' : 'Modern Kitchen Run'),
    );
    final clientCtrl = TextEditingController();
    String template = initialTemplate;
    String colorId = kDefaultPgBisonColors[5].id; // Saxon Oak

    final created = await showDialog<bool>(
      context: context,
      builder: (ctx) {
        return StatefulBuilder(
          builder: (ctx, setModalState) {
            return AlertDialog(
              title: const Text('New Cabinet Project'),
              content: SingleChildScrollView(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    TextField(
                      controller: nameCtrl,
                      decoration: const InputDecoration(labelText: 'Project Name'),
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: clientCtrl,
                      decoration: const InputDecoration(labelText: 'Client Name (optional)'),
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      value: template,
                      decoration: const InputDecoration(labelText: 'Starting Layout'),
                      items: const [
                        DropdownMenuItem(value: 'kitchen', child: Text('Kitchen L/Wall Run')),
                        DropdownMenuItem(value: 'wardrobe', child: Text('Built-in Wardrobe Run')),
                        DropdownMenuItem(value: 'blank', child: Text('Blank Room Wall')),
                      ],
                      onChanged: (v) {
                        if (v != null) setModalState(() => template = v);
                      },
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      value: colorId,
                      decoration: const InputDecoration(labelText: 'Primary Door Board Colour'),
                      items: kDefaultPgBisonColors
                          .map(
                            (c) => DropdownMenuItem(
                              value: c.id,
                              child: Row(
                                children: [
                                  Container(
                                    width: 14,
                                    height: 14,
                                    decoration: BoxDecoration(
                                      color: Color(c.argb),
                                      borderRadius: BorderRadius.circular(3),
                                      border: Border.all(color: Colors.black26),
                                    ),
                                  ),
                                  const SizedBox(width: 8),
                                  Text('${c.name} (${c.finish})'),
                                ],
                              ),
                            ),
                          )
                          .toList(),
                      onChanged: (v) {
                        if (v != null) setModalState(() => colorId = v);
                      },
                    ),
                  ],
                ),
              ),
              actions: [
                TextButton(
                  onPressed: () => Navigator.pop(ctx, false),
                  child: const Text('Cancel'),
                ),
                FilledButton(
                  onPressed: () => Navigator.pop(ctx, true),
                  child: const Text('Create & Design'),
                ),
              ],
            );
          },
        );
      },
    );

    if (created == true) {
      await appState.createProject(
        name: nameCtrl.text,
        clientName: clientCtrl.text,
        template: template,
        preferredColorId: colorId,
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final user = appState.currentUser!;
    return Scaffold(
      appBar: AppBar(
        title: const BrandLogo(compact: true, lightOnDark: true),
        actions: [
          IconButton(
            tooltip: 'Toggle Light/Dark',
            icon: Icon(
              appState.themeMode == ThemeMode.dark
                  ? Icons.light_mode_outlined
                  : Icons.dark_mode_outlined,
            ),
            onPressed: appState.toggleTheme,
          ),
          IconButton(
            tooltip: 'Sign Out',
            icon: const Icon(Icons.logout_rounded),
            onPressed: appState.signOut,
          ),
        ],
      ),
      body: Center(
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 1080),
          child: ListView(
            padding: const EdgeInsets.all(20),
            children: [
              Card(
                color: CabinetoraColors.navy,
                child: Padding(
                  padding: const EdgeInsets.all(22),
                  child: Wrap(
                    alignment: WrapAlignment.spaceBetween,
                    runSpacing: 14,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: [
                      Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            'Welcome, ${user.fullName}',
                            style: const TextStyle(
                              fontSize: 20,
                              fontWeight: FontWeight.w800,
                              color: Colors.white,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            '${user.organisationName} · ${user.subscriptionPlan.toUpperCase()} PLAN · Firebase Cloud Sync',
                            style: const TextStyle(
                              fontSize: 12.5,
                              color: Colors.white70,
                            ),
                          ),
                        ],
                      ),
                      FilledButton.icon(
                        onPressed: () => _showNewProjectDialog(context),
                        style: FilledButton.styleFrom(
                          backgroundColor: CabinetoraColors.orange,
                          foregroundColor: Colors.white,
                        ),
                        icon: const Icon(Icons.add_rounded),
                        label: const Text('New Project'),
                      ),
                    ],
                  ),
                ),
              ),
              const SizedBox(height: 18),
              const Text(
                'Quick Start Templates',
                style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 10),
              Wrap(
                spacing: 12,
                runSpacing: 12,
                children: [
                  _TemplateTile(
                    icon: Icons.kitchen_outlined,
                    title: 'Kitchen Design',
                    subtitle: 'Base, sink, drawers & upper units',
                    onTap: () => _showNewProjectDialog(context, initialTemplate: 'kitchen'),
                  ),
                  _TemplateTile(
                    icon: Icons.door_sliding_outlined,
                    title: 'Built-In Wardrobe',
                    subtitle: '2200mm tall robes & drawer bay',
                    onTap: () => _showNewProjectDialog(context, initialTemplate: 'wardrobe'),
                  ),
                  _TemplateTile(
                    icon: Icons.grid_view_outlined,
                    title: 'Blank Room Run',
                    subtitle: 'Start with empty custom wall dimensions',
                    onTap: () => _showNewProjectDialog(context, initialTemplate: 'blank'),
                  ),
                ],
              ),
              const SizedBox(height: 22),
              Text(
                'Saved Projects (${appState.projects.length})',
                style: const TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
              ),
              const SizedBox(height: 10),
              ...appState.projects.map((proj) => _buildProjectCard(context, proj)),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildProjectCard(BuildContext context, Project project) {
    final cabCount = project.runs.fold<int>(0, (sum, r) => sum + r.cabinets.length);
    return Card(
      margin: const EdgeInsets.only(bottom: 10),
      child: ListTile(
        contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
        leading: Container(
          width: 42,
          height: 42,
          decoration: BoxDecoration(
            color: CabinetoraColors.navy.withValues(alpha: 0.1),
            borderRadius: BorderRadius.circular(10),
          ),
          child: const Icon(Icons.view_in_ar_rounded, color: CabinetoraColors.navy),
        ),
        title: Text(
          project.name,
          style: const TextStyle(fontWeight: FontWeight.w700),
        ),
        subtitle: Text(
          '${project.clientName.isNotEmpty ? "${project.clientName} · " : ""}$cabCount cabinets · ${project.runs.length} wall run(s)',
          style: const TextStyle(fontSize: 12),
        ),
        trailing: Wrap(
          spacing: 6,
          children: [
            IconButton(
              tooltip: 'Delete Project',
              icon: const Icon(Icons.delete_outline, color: Colors.redAccent),
              onPressed: () => appState.deleteProject(project.id),
            ),
            FilledButton(
              onPressed: () => appState.openProject(project),
              child: const Text('Open'),
            ),
          ],
        ),
        onTap: () => appState.openProject(project),
      ),
    );
  }
}

class _TemplateTile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final VoidCallback onTap;

  const _TemplateTile({
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 280,
      child: Card(
        child: InkWell(
          borderRadius: BorderRadius.circular(14),
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Row(
              children: [
                CircleAvatar(
                  backgroundColor: CabinetoraColors.orange.withValues(alpha: 0.14),
                  foregroundColor: CabinetoraColors.orange,
                  child: Icon(icon),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(title, style: const TextStyle(fontWeight: FontWeight.w700)),
                      Text(subtitle, style: const TextStyle(fontSize: 11.5)),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
