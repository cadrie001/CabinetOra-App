import 'package:flutter/material.dart';

import '../models/cabinet_models.dart';
import '../state/app_state.dart';
import '../theme/cabinetora_theme.dart';

class InspectorSheet extends StatelessWidget {
  final CabinetoraAppState appState;

  const InspectorSheet({super.key, required this.appState});

  @override
  Widget build(BuildContext context) {
    final cab = appState.selectedCabinet;
    if (cab == null) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(20),
          child: Text(
            'Tap any cabinet in the 2D/3D viewport or add one from the catalog to edit dimensions, doors, drawers, and PG Bison finishes.',
            textAlign: TextAlign.center,
          ),
        ),
      );
    }

    return ListView(
      padding: const EdgeInsets.all(14),
      children: [
        Row(
          children: [
            Expanded(
              child: Text(
                cab.name,
                style: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w800,
                ),
              ),
            ),
            IconButton(
              tooltip: 'Delete Cabinet',
              icon: const Icon(Icons.delete_outline, color: Colors.redAccent),
              onPressed: appState.deleteSelectedCabinet,
            ),
          ],
        ),
        const Divider(),
        const _SectionLabel('Dimensions & Position (mm)'),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: [
            _NumBox(
              label: 'Width',
              value: cab.width,
              onApply: (v) => appState.updateCabinet(cab.copyWith(width: v.clamp(150, 3200))),
            ),
            _NumBox(
              label: 'Height',
              value: cab.height,
              onApply: (v) => appState.updateCabinet(cab.copyWith(height: v.clamp(180, 2600))),
            ),
            _NumBox(
              label: 'Depth',
              value: cab.depth,
              onApply: (v) => appState.updateCabinet(cab.copyWith(depth: v.clamp(180, 1200))),
            ),
            _NumBox(
              label: 'X Pos',
              value: cab.x,
              onApply: (v) => appState.updateCabinet(cab.copyWith(x: v.clamp(0, 6000))),
            ),
            _NumBox(
              label: 'Elevation',
              value: cab.elevation,
              onApply: (v) => appState.updateCabinet(cab.copyWith(elevation: v.clamp(0, 2200))),
            ),
          ],
        ),
        const SizedBox(height: 16),
        const _SectionLabel('Doors, Drawers & Interior'),
        const SizedBox(height: 8),
        _StepperRow(
          label: 'Doors',
          value: cab.doorCount,
          min: 0,
          max: 6,
          onChanged: (v) => appState.updateCabinet(cab.copyWith(doorCount: v)),
        ),
        _StepperRow(
          label: 'Drawers',
          value: cab.drawerCount,
          min: 0,
          max: 6,
          onChanged: (v) => appState.updateCabinet(cab.copyWith(drawerCount: v)),
        ),
        _StepperRow(
          label: 'Shelves',
          value: cab.shelfCount,
          min: 0,
          max: 10,
          onChanged: (v) => appState.updateCabinet(cab.copyWith(shelfCount: v)),
        ),
        _StepperRow(
          label: 'Dividers',
          value: cab.dividers,
          min: 0,
          max: 3,
          onChanged: (v) => appState.updateCabinet(cab.copyWith(dividers: v)),
        ),
        SwitchListTile.adaptive(
          contentPadding: EdgeInsets.zero,
          title: const Text('Hanging Rail', style: TextStyle(fontSize: 13)),
          value: cab.hangingRail,
          onChanged: (v) => appState.updateCabinet(cab.copyWith(hangingRail: v)),
        ),
        SwitchListTile.adaptive(
          contentPadding: EdgeInsets.zero,
          title: const Text('Kickplate', style: TextStyle(fontSize: 13)),
          value: cab.kickplate.enabled,
          onChanged: (v) => appState.updateCabinet(
            cab.copyWith(kickplate: cab.kickplate.copyWith(enabled: v)),
          ),
        ),
        SwitchListTile.adaptive(
          contentPadding: EdgeInsets.zero,
          title: const Text('Worktop Countertop', style: TextStyle(fontSize: 13)),
          value: cab.worktop.enabled,
          onChanged: (v) => appState.updateCabinet(
            cab.copyWith(worktop: cab.worktop.copyWith(enabled: v)),
          ),
        ),
        SwitchListTile.adaptive(
          contentPadding: EdgeInsets.zero,
          title: const Text('Top Scribe Filler', style: TextStyle(fontSize: 13)),
          value: cab.topFiller.enabled,
          onChanged: (v) => appState.updateCabinet(
            cab.copyWith(topFiller: cab.topFiller.copyWith(enabled: v)),
          ),
        ),
        const SizedBox(height: 12),
        const _SectionLabel('Door Colour (PG Bison)'),
        const SizedBox(height: 8),
        Wrap(
          spacing: 8,
          runSpacing: 8,
          children: appState.colorLibrary.map((c) {
            final selected = c.id == cab.materials.doorColorId;
            return GestureDetector(
              onTap: () => appState.updateCabinet(
                cab.copyWith(
                  materials: cab.materials.copyWith(
                    doorColorId: c.id,
                    edgingColorId: c.id,
                  ),
                ),
              ),
              child: Tooltip(
                message: '${c.name} (${c.finish})',
                child: Container(
                  width: 30,
                  height: 30,
                  decoration: BoxDecoration(
                    color: Color(c.argb),
                    borderRadius: BorderRadius.circular(8),
                    border: Border.all(
                      color: selected ? CabinetoraColors.orange : Colors.black26,
                      width: selected ? 2.5 : 1,
                    ),
                  ),
                ),
              ),
            );
          }).toList(),
        ),
      ],
    );
  }
}

class _SectionLabel extends StatelessWidget {
  final String text;
  const _SectionLabel(this.text);

  @override
  Widget build(BuildContext context) {
    return Text(
      text.toUpperCase(),
      style: const TextStyle(
        fontSize: 10.5,
        fontWeight: FontWeight.w800,
        letterSpacing: 0.9,
        color: CabinetoraColors.cobalt,
      ),
    );
  }
}

class _NumBox extends StatefulWidget {
  final String label;
  final double value;
  final ValueChanged<double> onApply;

  const _NumBox({
    required this.label,
    required this.value,
    required this.onApply,
  });

  @override
  State<_NumBox> createState() => _NumBoxState();
}

class _NumBoxState extends State<_NumBox> {
  late final TextEditingController _ctrl = TextEditingController(
    text: widget.value.round().toString(),
  );

  @override
  void didUpdateWidget(covariant _NumBox oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.value != widget.value) {
      _ctrl.text = widget.value.round().toString();
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 105,
      child: TextField(
        controller: _ctrl,
        keyboardType: TextInputType.number,
        decoration: InputDecoration(
          labelText: widget.label,
          isDense: true,
        ),
        onSubmitted: (raw) {
          final parsed = double.tryParse(raw);
          if (parsed != null) widget.onApply(parsed);
        },
      ),
    );
  }
}

class _StepperRow extends StatelessWidget {
  final String label;
  final int value;
  final int min;
  final int max;
  final ValueChanged<int> onChanged;

  const _StepperRow({
    required this.label,
    required this.value,
    required this.min,
    required this.max,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(label, style: const TextStyle(fontSize: 13)),
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            IconButton(
              icon: const Icon(Icons.remove_circle_outline, size: 19),
              onPressed: value > min ? () => onChanged(value - 1) : null,
            ),
            Text(
              '$value',
              style: const TextStyle(fontWeight: FontWeight.w700),
            ),
            IconButton(
              icon: const Icon(Icons.add_circle_outline, size: 19),
              onPressed: value < max ? () => onChanged(value + 1) : null,
            ),
          ],
        ),
      ],
    );
  }
}
