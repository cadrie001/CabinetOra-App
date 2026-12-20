import 'dart:math';

import 'package:flutter/material.dart';

import '../models/cabinet_models.dart';
import '../state/app_state.dart';
import '../theme/cabinetora_theme.dart';

class OptimiserView extends StatelessWidget {
  final CabinetoraAppState appState;

  const OptimiserView({super.key, required this.appState});

  @override
  Widget build(BuildContext context) {
    final groups = appState.sheetGroups;
    final settings = appState.activeProject!.sheetSettings;

    return ListView(
      padding: const EdgeInsets.all(16),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(14),
            child: Wrap(
              spacing: 16,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                Text(
                  'Stock Board: ${settings.sheetLength.round()} × ${settings.sheetWidth.round()} mm · Kerf ${settings.sawKerf.round()} mm · Trim ${settings.trimMargin.round()} mm',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                Chip(
                  label: Text(
                    'Total Sheets: ${groups.fold<int>(0, (s, g) => s + g.sheets.length)}',
                  ),
                ),
              ],
            ),
          ),
        ),
        const SizedBox(height: 14),
        for (final group in groups) ...[
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(
              children: [
                Container(
                  width: 16,
                  height: 16,
                  decoration: BoxDecoration(
                    color: Color(
                      int.parse(
                        'FF${group.colorHex.replaceAll('#', '')}',
                        radix: 16,
                      ),
                    ),
                    borderRadius: BorderRadius.circular(4),
                    border: Border.all(color: Colors.black26),
                  ),
                ),
                const SizedBox(width: 8),
                Text(
                  '${group.colorName} · ${group.thickness.round()}mm (${group.sheets.length} sheets, ${group.totalWastePercent}% waste)',
                  style: const TextStyle(fontSize: 14, fontWeight: FontWeight.w800),
                ),
              ],
            ),
          ),
          for (final sheet in group.sheets)
            Card(
              margin: const EdgeInsets.only(bottom: 14),
              child: Padding(
                padding: const EdgeInsets.all(12),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      'Sheet #${sheet.index} — ${sheet.parts.length} parts · ${sheet.wastePercent}% waste',
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 8),
                    AspectRatio(
                      aspectRatio: sheet.sheetLength / sheet.sheetWidth,
                      child: CustomPaint(
                        painter: _SheetDiagramPainter(sheet: sheet),
                      ),
                    ),
                  ],
                ),
              ),
            ),
        ],
      ],
    );
  }
}

class _SheetDiagramPainter extends CustomPainter {
  final OptimisedSheet sheet;
  _SheetDiagramPainter({required this.sheet});

  @override
  void paint(Canvas canvas, Size size) {
    final sx = size.width / sheet.sheetLength;
    final sy = size.height / sheet.sheetWidth;
    final scale = min(sx, sy);

    canvas.drawRect(
      Rect.fromLTWH(0, 0, sheet.sheetLength * scale, sheet.sheetWidth * scale),
      Paint()..color = const Color(0xFFF1F5F9),
    );
    canvas.drawRect(
      Rect.fromLTWH(0, 0, sheet.sheetLength * scale, sheet.sheetWidth * scale),
      Paint()
        ..color = CabinetoraColors.navy
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.5,
    );

    for (final p in sheet.parts) {
      final rect = Rect.fromLTWH(
        p.x * scale,
        p.y * scale,
        p.w * scale,
        p.h * scale,
      );
      final fill = Color(
        int.parse('FF${p.colorHex.replaceAll('#', '')}', radix: 16),
      ).withValues(alpha: 0.78);
      canvas.drawRect(rect, Paint()..color = fill);
      canvas.drawRect(
        rect,
        Paint()
          ..color = p.oversized ? Colors.red : Colors.black87
          ..style = PaintingStyle.stroke
          ..strokeWidth = 1,
      );
      if (rect.width > 38 && rect.height > 20) {
        final tp = TextPainter(
          text: TextSpan(
            text: '${p.label}\n${p.w.round()}×${p.h.round()}',
            style: const TextStyle(
              fontSize: 9,
              fontWeight: FontWeight.w700,
              color: Colors.black87,
            ),
          ),
          textDirection: TextDirection.ltr,
          textAlign: TextAlign.center,
          maxLines: 2,
        )..layout(maxWidth: rect.width - 4);
        tp.paint(
          canvas,
          Offset(
            rect.center.dx - tp.width / 2,
            rect.center.dy - tp.height / 2,
          ),
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _SheetDiagramPainter oldDelegate) =>
      oldDelegate.sheet != sheet;
}
