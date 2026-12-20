import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:pdf/widgets.dart' as pw;
import 'package:printing/printing.dart';

import '../state/app_state.dart';
import '../theme/cabinetora_theme.dart';

class QuoteView extends StatelessWidget {
  final CabinetoraAppState appState;

  const QuoteView({super.key, required this.appState});

  Future<void> _exportPdf() async {
    final proj = appState.activeProject!;
    final q = appState.quoteBreakdown;
    final hw = appState.hardwareSummary;
    final report = appState.cuttingReport;
    final fmt = NumberFormat.currency(symbol: 'R ', decimalDigits: 2);

    final doc = pw.Document();
    doc.addPage(
      pw.MultiPage(
        build: (context) => [
          pw.Header(
            level: 0,
            child: pw.Text('CABINETORA — Manufacturing & Client Quote'),
          ),
          pw.Text('Project: ${proj.name}'),
          if (proj.clientName.isNotEmpty) pw.Text('Client: ${proj.clientName}'),
          pw.Text('Workshop: ${proj.costing.businessName}'),
          pw.SizedBox(height: 12),
          pw.TableHelper.fromTextArray(
            headers: ['Category', 'Detail', 'Amount'],
            data: [
              [
                'Boards',
                '${q.melamineSheets} Melamine + ${q.masoniteSheets} Masonite sheets',
                fmt.format(q.boardCost),
              ],
              [
                'Edge Banding',
                '${hw.edgingWithWasteMetres} m incl. waste',
                fmt.format(q.edgingCost),
              ],
              [
                'Hardware',
                '${hw.hinges} hinges, ${hw.drawerRunnerPairs} runners, ${hw.handles} handles',
                fmt.format(q.hardwareCost),
              ],
              ['Labour & Delivery', 'Workshop + site', fmt.format(q.labourAndDelivery)],
              ['Markup (${proj.costing.markupPercent.round()}%)', '', fmt.format(q.markupAmount)],
              ['Total Excl. VAT', '', fmt.format(q.totalExclVat)],
              if (proj.costing.includeVat)
                ['VAT (${proj.costing.vatPercent.round()}%)', '', fmt.format(q.vatAmount)],
              ['GRAND TOTAL', '', fmt.format(q.totalInclVat)],
            ],
          ),
          pw.SizedBox(height: 16),
          pw.Text('Cutting Schedule (${report.parts.length} line items)'),
          pw.TableHelper.fromTextArray(
            headers: ['Cabinet', 'Part', 'Qty', 'L×W (mm)', 'Edging'],
            data: report.parts
                .map(
                  (p) => [
                    p.cabinetName,
                    p.name,
                    '${p.qty}',
                    '${p.lengthL.round()}×${p.widthW.round()}',
                    p.wlNotation,
                  ],
                )
                .toList(),
          ),
        ],
      ),
    );

    await Printing.layoutPdf(onLayout: (_) async => doc.save());
  }

  @override
  Widget build(BuildContext context) {
    final proj = appState.activeProject!;
    final q = appState.quoteBreakdown;
    final hw = appState.hardwareSummary;
    final fmt = NumberFormat.currency(symbol: 'R ', decimalDigits: 2);

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          color: CabinetoraColors.navy,
          child: Padding(
            padding: const EdgeInsets.all(18),
            child: Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              runSpacing: 12,
              children: [
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      proj.costing.businessName,
                      style: const TextStyle(color: Colors.white70, fontSize: 12),
                    ),
                    Text(
                      fmt.format(q.totalInclVat),
                      style: const TextStyle(
                        fontSize: 26,
                        fontWeight: FontWeight.w800,
                        color: Colors.white,
                      ),
                    ),
                    Text(
                      proj.costing.includeVat
                          ? 'Total Incl. ${proj.costing.vatPercent.round()}% VAT'
                          : 'Total Excl. VAT',
                      style: const TextStyle(color: Colors.white70, fontSize: 12),
                    ),
                  ],
                ),
                FilledButton.icon(
                  style: FilledButton.styleFrom(
                    backgroundColor: CabinetoraColors.orange,
                    foregroundColor: Colors.white,
                  ),
                  onPressed: _exportPdf,
                  icon: const Icon(Icons.picture_as_pdf_outlined),
                  label: const Text('Export Quote & Cutlist PDF'),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        Card(
          child: Column(
            children: [
              _row('Melamine & Masonite Boards (${q.melamineSheets + q.masoniteSheets} sheets)', fmt.format(q.boardCost)),
              const Divider(height: 1),
              _row('Edge Banding (${hw.edgingWithWasteMetres} m incl. waste)', fmt.format(q.edgingCost)),
              const Divider(height: 1),
              _row('Hardware (${hw.hinges} hinges, ${hw.drawerRunnerPairs} runners, ${hw.handles} handles)', fmt.format(q.hardwareCost)),
              const Divider(height: 1),
              _row('Labour & Delivery', fmt.format(q.labourAndDelivery)),
              const Divider(height: 1),
              _row('Markup (${proj.costing.markupPercent.round()}%)', fmt.format(q.markupAmount)),
              const Divider(height: 1),
              _row('Total Excl. VAT', fmt.format(q.totalExclVat), bold: true),
              if (proj.costing.includeVat) ...[
                const Divider(height: 1),
                _row('VAT (${proj.costing.vatPercent.round()}%)', fmt.format(q.vatAmount)),
              ],
              const Divider(height: 1),
              _row('Total Incl. VAT', fmt.format(q.totalInclVat), bold: true),
            ],
          ),
        ),
      ],
    );
  }

  Widget _row(String label, String amount, {bool bold = false}) {
    return ListTile(
      title: Text(
        label,
        style: TextStyle(
          fontSize: 13.5,
          fontWeight: bold ? FontWeight.w800 : FontWeight.w500,
        ),
      ),
      trailing: Text(
        amount,
        style: TextStyle(
          fontSize: 14,
          fontWeight: bold ? FontWeight.w800 : FontWeight.w600,
        ),
      ),
    );
  }
}
