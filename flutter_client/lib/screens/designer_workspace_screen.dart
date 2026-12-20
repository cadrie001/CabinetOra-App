import 'package:flutter/material.dart';

import '../models/cabinet_models.dart';
import '../state/app_state.dart';
import '../theme/cabinetora_theme.dart';
import '../widgets/brand_logo.dart';
import '../widgets/canvas_2d_painter.dart';
import '../widgets/cutting_list_view.dart';
import '../widgets/inspector_sheet.dart';
import '../widgets/optimiser_view.dart';
import '../widgets/quote_view.dart';
import '../widgets/settings_view.dart';
import '../widgets/viewport_3d_preview.dart';

class DesignerWorkspaceScreen extends StatelessWidget {
  final CabinetoraAppState appState;

  const DesignerWorkspaceScreen({super.key, required this.appState});

  void _showCatalogPicker(BuildContext context) {
    showModalBottomSheet<void>(
      context: context,
      showDragHandle: true,
      builder: (ctx) => ListView(
        padding: const EdgeInsets.all(14),
        children: [
          const Padding(
            padding: EdgeInsets.only(bottom: 10),
            child: Text(
              'Add Cabinet to Active Wall Run',
              style: TextStyle(fontSize: 16, fontWeight: FontWeight.w800),
            ),
          ),
          ...CabinetType.values.map(
            (type) => ListTile(
              leading: const Icon(Icons.kitchen_outlined, color: CabinetoraColors.cobalt),
              title: Text(type.label, style: const TextStyle(fontWeight: FontWeight.w700)),
              subtitle: Text(type.description, style: const TextStyle(fontSize: 12)),
              onTap: () {
                appState.addCabinet(type);
                Navigator.pop(ctx);
              },
            ),
          ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final proj = appState.activeProject!;
    final wide = MediaQuery.of(context).size.width >= 900;

    return Scaffold(
      appBar: AppBar(
        leading: IconButton(
          tooltip: 'Projects Menu',
          icon: const Icon(Icons.folder_open_outlined),
          onPressed: appState.goToMenu,
        ),
        title: Row(
          children: [
            const BrandLogo(compact: true, lightOnDark: true),
            const SizedBox(width: 12),
            Expanded(
              child: Text(
                proj.name,
                overflow: TextOverflow.ellipsis,
                style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
              ),
            ),
          ],
        ),
        actions: [
          IconButton(
            tooltip: 'Undo',
            icon: const Icon(Icons.undo_rounded),
            onPressed: appState.canUndo ? appState.undo : null,
          ),
          IconButton(
            tooltip: 'Redo',
            icon: const Icon(Icons.redo_rounded),
            onPressed: appState.canRedo ? appState.redo : null,
          ),
          IconButton(
            tooltip: 'Sign Out',
            icon: const Icon(Icons.logout_rounded),
            onPressed: appState.signOut,
          ),
        ],
      ),
      body: Column(
        children: [
          // Active Run & Action Bar
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
            decoration: BoxDecoration(
              color: Theme.of(context).cardColor,
              border: Border(
                bottom: BorderSide(color: Theme.of(context).dividerColor),
              ),
            ),
            child: SingleChildScrollView(
              scrollDirection: Axis.horizontal,
              child: Row(
                children: [
                  ...proj.runs.map(
                    (run) => Padding(
                      padding: const EdgeInsets.only(right: 6),
                      child: ChoiceChip(
                        label: Text(run.name),
                        selected: run.id == proj.activeRunId,
                        onSelected: (_) => appState.switchRun(run.id),
                      ),
                    ),
                  ),
                  ActionChip(
                    avatar: const Icon(Icons.add, size: 16),
                    label: const Text('Add Wall'),
                    onPressed: () =>
                        appState.addWallRun('Wall ${proj.runs.length + 1}'),
                  ),
                  const SizedBox(width: 12),
                  if (appState.activeTab == DesignerTab.design) ...[
                    FilledButton.icon(
                      style: FilledButton.styleFrom(
                        backgroundColor: CabinetoraColors.orange,
                        foregroundColor: Colors.white,
                      ),
                      onPressed: () => _showCatalogPicker(context),
                      icon: const Icon(Icons.add_box_outlined, size: 18),
                      label: const Text('Add Cabinet'),
                    ),
                    const SizedBox(width: 10),
                    SegmentedButton<DesignViewportMode>(
                      segments: const [
                        ButtonSegment(value: DesignViewportMode.view3d, label: Text('3D')),
                        ButtonSegment(value: DesignViewportMode.view2d, label: Text('2D')),
                        ButtonSegment(value: DesignViewportMode.split, label: Text('Split')),
                      ],
                      selected: {appState.viewportMode},
                      onSelectionChanged: (s) => appState.setViewportMode(s.first),
                    ),
                  ],
                ],
              ),
            ),
          ),
          Expanded(
            child: _buildActiveTabBody(context, wide),
          ),
        ],
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: appState.activeTab.index,
        onDestinationSelected: (i) => appState.setTab(DesignerTab.values[i]),
        destinations: const [
          NavigationDestination(icon: Icon(Icons.view_in_ar_outlined), label: 'Design'),
          NavigationDestination(icon: Icon(Icons.table_chart_outlined), label: 'Cut List'),
          NavigationDestination(icon: Icon(Icons.grid_on_outlined), label: 'Optimiser'),
          NavigationDestination(icon: Icon(Icons.request_quote_outlined), label: 'Quote'),
          NavigationDestination(icon: Icon(Icons.settings_outlined), label: 'Settings'),
        ],
      ),
    );
  }

  Widget _buildActiveTabBody(BuildContext context, bool wide) {
    switch (appState.activeTab) {
      case DesignerTab.cutlist:
        return CuttingListView(appState: appState);
      case DesignerTab.optimiser:
        return OptimiserView(appState: appState);
      case DesignerTab.quote:
        return QuoteView(appState: appState);
      case DesignerTab.settings:
        return SettingsView(appState: appState);
      case DesignerTab.design:
        final run = appState.activeProject!.activeRun;
        final viewport = _buildDesignViewport(run);
        if (wide) {
          return Row(
            children: [
              Expanded(child: viewport),
              Container(
                width: 340,
                decoration: BoxDecoration(
                  color: Theme.of(context).cardColor,
                  border: Border(
                    left: BorderSide(color: Theme.of(context).dividerColor),
                  ),
                ),
                child: InspectorSheet(appState: appState),
              ),
            ],
          );
        }
        return Column(
          children: [
            Expanded(flex: 3, child: viewport),
            Expanded(
              flex: 2,
              child: Container(
                decoration: BoxDecoration(
                  color: Theme.of(context).cardColor,
                  border: Border(
                    top: BorderSide(color: Theme.of(context).dividerColor),
                  ),
                ),
                child: InspectorSheet(appState: appState),
              ),
            ),
          ],
        );
    }
  }

  Widget _buildDesignViewport(RoomRun run) {
    final view3d = Viewport3DPreview(
      run: run,
      selectedCabinetId: appState.selectedCabinetId,
      colorLibrary: appState.colorLibrary,
      onSelectCabinet: appState.selectCabinet,
    );
    final view2d = Column(
      children: [
        Padding(
          padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
          child: Row(
            children: [
              ChoiceChip(
                label: const Text('Elevation'),
                selected: appState.view2DMode == View2DMode.elevation,
                onSelected: (_) => appState.setView2DMode(View2DMode.elevation),
              ),
              const SizedBox(width: 6),
              ChoiceChip(
                label: const Text('Floor Plan'),
                selected: appState.view2DMode == View2DMode.plan,
                onSelected: (_) => appState.setView2DMode(View2DMode.plan),
              ),
            ],
          ),
        ),
        Expanded(
          child: Canvas2DPanel(
            run: run,
            mode: appState.view2DMode,
            selectedCabinetId: appState.selectedCabinetId,
            colorLibrary: appState.colorLibrary,
            formatDim: appState.formatDimension,
            onSelectCabinet: appState.selectCabinet,
          ),
        ),
      ],
    );

    switch (appState.viewportMode) {
      case DesignViewportMode.view3d:
        return view3d;
      case DesignViewportMode.view2d:
        return view2d;
      case DesignViewportMode.split:
        return Column(
          children: [
            Expanded(child: view3d),
            const Divider(height: 1),
            Expanded(child: view2d),
          ],
        );
    }
  }
}
