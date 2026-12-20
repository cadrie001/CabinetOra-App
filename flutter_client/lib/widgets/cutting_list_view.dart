import 'package:flutter/material.dart';

import '../state/app_state.dart';
import '../theme/cabinetora_theme.dart';

class CuttingListView extends StatelessWidget {
  final CabinetoraAppState appState;

  const CuttingListView({super.key, required this.appState});

  @override
  Widget build(BuildContext context) {
    final report = appState.cuttingReport;
    final hw = appState.hardwareSummary;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Wrap(
          spacing: 12,
          runSpacing: 12,
          children: [
            _StatCard('Unique Part Rows', '${report.parts.length}'),
            _StatCard(
              'Net Board Area',
              '${report.totalNetBoardAreaSqm.toStringAsFixed(2)} m²',
            ),
            _StatCard(
              'Edging (incl. waste)',
              '${hw.edgingWithWasteMetres} m',
            ),
            _StatCard('Hinges', '${hw.hinges} pcs'),
            _StatCard('Drawer Runners', '${hw.drawerRunnerPairs} pairs'),
            _StatCard('Handles', '${hw.handles} pcs'),
          ],
        ),
        const SizedBox(height: 16),
        Card(
          child: SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: DataTable(
              headingRowHeight: 42,
              columns: const [
                DataColumn(label: Text('Cabinet')),
                DataColumn(label: Text('Part')),
                DataColumn(label: Text('Qty'), numeric: true),
                DataColumn(label: Text('Length (L)'), numeric: true),
                DataColumn(label: Text('Width (W)'), numeric: true),
                DataColumn(label: Text('Thk'), numeric: true),
                DataColumn(label: Text('Material / Colour')),
                DataColumn(label: Text('Edging (W/L)')),
                DataColumn(label: Text('Grain')),
              ],
              rows: report.parts.map((p) {
                return DataRow(
                  cells: [
                    DataCell(Text(p.cabinetName)),
                    DataCell(Text(p.name)),
                    DataCell(Text('${p.qty}')),
                    DataCell(Text(appState.formatDimension(p.lengthL))),
                    DataCell(Text(appState.formatDimension(p.widthW))),
                    DataCell(Text('${p.thickness.round()} mm')),
                    DataCell(
                      Row(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Container(
                            width: 12,
                            height: 12,
                            decoration: BoxDecoration(
                              color: Color(
                                int.parse(
                                  'FF${p.colorHex.replaceAll('#', '')}',
                                  radix: 16,
                                ),
                              ),
                              borderRadius: BorderRadius.circular(3),
                              border: Border.all(color: Colors.black26),
                            ),
                          ),
                          const SizedBox(width: 6),
                          Text(p.colorName),
                        ],
                      ),
                    ),
                    DataCell(
                      Text(
                        p.edgeThickness > 0
                            ? '${p.wlNotation} · ${p.edgeThickness}mm'
                            : '0W 0L',
                        style: const TextStyle(fontFamily: 'monospace'),
                      ),
                    ),
                    DataCell(Text(p.grain.name)),
                  ],
                );
              }).toList(),
            ),
          ),
        ),
      ],
    );
  }
}

class _StatCard extends StatelessWidget {
  final String label;
  final String value;
  const _StatCard(this.label, this.value);

  @override
  Widget build(BuildContext context) {
    return SizedBox(
      width: 170,
      child: Card(
        child: Padding(
          padding: const EdgeInsets.all(12),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                label,
                style: const TextStyle(fontSize: 11, fontWeight: FontWeight.w600),
              ),
              const SizedBox(height: 4),
              Text(
                value,
                style: const TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w800,
                  color: CabinetoraColors.cobalt,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
