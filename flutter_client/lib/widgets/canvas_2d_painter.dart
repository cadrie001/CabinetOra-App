import 'dart:math';

import 'package:flutter/material.dart';

import '../data/pg_bison_catalog.dart';
import '../models/cabinet_models.dart';
import '../theme/cabinetora_theme.dart';

class Canvas2DPanel extends StatelessWidget {
  final RoomRun run;
  final View2DMode mode;
  final String? selectedCabinetId;
  final List<MelamineColor> colorLibrary;
  final String Function(double mm) formatDim;
  final ValueChanged<String> onSelectCabinet;

  const Canvas2DPanel({
    super.key,
    required this.run,
    required this.mode,
    required this.selectedCabinetId,
    required this.colorLibrary,
    required this.formatDim,
    required this.onSelectCabinet,
  });

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (context, constraints) {
        return GestureDetector(
          onTapDown: (details) {
            final tappedId = _hitTest(
              details.localPosition,
              Size(constraints.maxWidth, constraints.maxHeight),
            );
            if (tappedId != null) {
              onSelectCabinet(tappedId);
            }
          },
          child: CustomPaint(
            size: Size(constraints.maxWidth, constraints.maxHeight),
            painter: _Canvas2DPainter(
              run: run,
              mode: mode,
              selectedCabinetId: selectedCabinetId,
              colorLibrary: colorLibrary,
              formatDim: formatDim,
              isDark: Theme.of(context).brightness == Brightness.dark,
            ),
          ),
        );
      },
    );
  }

  String? _hitTest(Offset tap, Size size) {
    const pad = 42.0;
    final drawW = max(100.0, size.width - pad * 2);
    final drawH = max(100.0, size.height - pad * 2);

    if (mode == View2DMode.plan) {
      final scale = min(drawW / run.wallWidth, drawH / run.roomDepth);
      final originX = (size.width - run.wallWidth * scale) / 2;
      final originY = (size.height - run.roomDepth * scale) / 2;
      for (final cab in run.cabinets.reversed) {
        final rect = Rect.fromLTWH(
          originX + cab.x * scale,
          originY + cab.z * scale,
          cab.width * scale,
          cab.depth * scale,
        );
        if (rect.contains(tap)) return cab.id;
      }
      return null;
    }

    final scale = min(drawW / run.wallWidth, drawH / run.wallHeight);
    final originX = (size.width - run.wallWidth * scale) / 2;
    final floorY = size.height - pad;
    for (final cab in run.cabinets.reversed) {
      final totalH = cab.totalHeight;
      final topY = floorY - (cab.elevation + totalH) * scale;
      final rect = Rect.fromLTWH(
        originX + cab.x * scale,
        topY,
        cab.width * scale,
        totalH * scale,
      );
      if (rect.contains(tap)) return cab.id;
    }
    return null;
  }
}

class _Canvas2DPainter extends CustomPainter {
  final RoomRun run;
  final View2DMode mode;
  final String? selectedCabinetId;
  final List<MelamineColor> colorLibrary;
  final String Function(double mm) formatDim;
  final bool isDark;

  _Canvas2DPainter({
    required this.run,
    required this.mode,
    required this.selectedCabinetId,
    required this.colorLibrary,
    required this.formatDim,
    required this.isDark,
  });

  @override
  void paint(Canvas canvas, Size size) {
    const pad = 42.0;
    final bg = isDark ? CabinetoraColors.canvasDark : const Color(0xFFF8FAFC);
    canvas.drawRect(Offset.zero & size, Paint()..color = bg);

    final drawW = max(100.0, size.width - pad * 2);
    final drawH = max(100.0, size.height - pad * 2);

    if (mode == View2DMode.plan) {
      _paintPlan(canvas, size, pad, drawW, drawH);
    } else {
      _paintElevation(canvas, size, pad, drawW, drawH);
    }
  }

  void _paintPlan(Canvas canvas, Size size, double pad, double drawW, double drawH) {
    final scale = min(drawW / run.wallWidth, drawH / run.roomDepth);
    final ox = (size.width - run.wallWidth * scale) / 2;
    final oy = (size.height - run.roomDepth * scale) / 2;

    final roomRect = Rect.fromLTWH(
      ox,
      oy,
      run.wallWidth * scale,
      run.roomDepth * scale,
    );
    canvas.drawRect(
      roomRect,
      Paint()..color = isDark ? const Color(0xFF152236) : Colors.white,
    );
    canvas.drawRect(
      roomRect,
      Paint()
        ..color = CabinetoraColors.navy
        ..style = PaintingStyle.stroke
        ..strokeWidth = 2,
    );

    for (final cab in run.cabinets) {
      final col = resolveColorById(cab.materials.doorColorId, colorLibrary);
      final rect = Rect.fromLTWH(
        ox + cab.x * scale,
        oy + cab.z * scale,
        cab.width * scale,
        cab.depth * scale,
      );
      canvas.drawRect(rect, Paint()..color = Color(col.argb).withValues(alpha: 0.85));
      final selected = cab.id == selectedCabinetId;
      canvas.drawRect(
        rect,
        Paint()
          ..color = selected ? CabinetoraColors.orange : Colors.black54
          ..style = PaintingStyle.stroke
          ..strokeWidth = selected ? 2.5 : 1,
      );
      _drawLabel(canvas, '${cab.name}\n${formatDim(cab.width)}×${formatDim(cab.depth)}', rect.center, selected);
    }
  }

  void _paintElevation(Canvas canvas, Size size, double pad, double drawW, double drawH) {
    final scale = min(drawW / run.wallWidth, drawH / run.wallHeight);
    final ox = (size.width - run.wallWidth * scale) / 2;
    final floorY = size.height - pad;
    final wallRect = Rect.fromLTWH(
      ox,
      floorY - run.wallHeight * scale,
      run.wallWidth * scale,
      run.wallHeight * scale,
    );

    canvas.drawRect(
      wallRect,
      Paint()..color = isDark ? const Color(0xFF152236) : const Color(0xFFF1EFEA),
    );
    canvas.drawRect(
      wallRect,
      Paint()
        ..color = isDark ? Colors.white24 : Colors.black26
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1.5,
    );

    for (final cab in run.cabinets) {
      final doorCol = resolveColorById(cab.materials.doorColorId, colorLibrary);
      final left = ox + cab.x * scale;
      final w = cab.width * scale;
      final kickH = cab.kickplate.enabled ? cab.kickplate.height * scale : 0.0;
      final boxH = cab.height * scale;
      final wtH = cab.worktop.enabled ? cab.worktop.thickness * scale : 0.0;
      final tfH = cab.topFiller.enabled ? cab.topFiller.manualHeight * scale : 0.0;

      final bottomY = floorY - cab.elevation * scale;
      final carcassBottomY = bottomY - kickH;
      final carcassTopY = carcassBottomY - boxH;
      final selected = cab.id == selectedCabinetId;

      if (kickH > 0) {
        final kRect = Rect.fromLTWH(left, carcassBottomY, w, kickH);
        canvas.drawRect(kRect, Paint()..color = Colors.black54);
      }

      final boxRect = Rect.fromLTWH(left, carcassTopY, w, boxH);
      canvas.drawRect(boxRect, Paint()..color = Color(doorCol.argb));

      // Draw doors or drawer splits
      final strokePaint = Paint()
        ..color = Colors.black45
        ..style = PaintingStyle.stroke
        ..strokeWidth = 1;
      if (cab.drawerCount > 0 && cab.doorCount == 0) {
        final dh = boxH / cab.drawerCount;
        for (int i = 0; i < cab.drawerCount; i++) {
          final r = Rect.fromLTWH(left + 1.5, carcassTopY + i * dh + 1, w - 3, dh - 2);
          canvas.drawRect(r, strokePaint);
          // Handle bar
          canvas.drawLine(
            Offset(r.center.dx - min(14, r.width * 0.25), r.top + 8),
            Offset(r.center.dx + min(14, r.width * 0.25), r.top + 8),
            Paint()
              ..color = Color(cab.handleColor.argb)
              ..strokeWidth = 2.5,
          );
        }
      } else if (cab.doorCount > 0) {
        final dw = w / cab.doorCount;
        for (int i = 0; i < cab.doorCount; i++) {
          final r = Rect.fromLTWH(left + i * dw + 1, carcassTopY + 1, dw - 2, boxH - 2);
          canvas.drawRect(r, strokePaint);
        }
      }

      if (wtH > 0) {
        final wtRect = Rect.fromLTWH(left - 2, carcassTopY - wtH, w + 4, wtH);
        canvas.drawRect(wtRect, Paint()..color = const Color(0xFFDCD8D0));
        canvas.drawRect(wtRect, strokePaint);
      }

      if (tfH > 0) {
        final tfRect = Rect.fromLTWH(left, carcassTopY - wtH - tfH, w, tfH);
        canvas.drawRect(tfRect, Paint()..color = Color(doorCol.argb).withValues(alpha: 0.9));
        canvas.drawRect(tfRect, strokePaint);
      }

      final fullRect = Rect.fromLTWH(left, carcassTopY - wtH - tfH, w, kickH + boxH + wtH + tfH);
      canvas.drawRect(
        fullRect,
        Paint()
          ..color = selected ? CabinetoraColors.orange : CabinetoraColors.navy.withValues(alpha: 0.5)
          ..style = PaintingStyle.stroke
          ..strokeWidth = selected ? 2.8 : 1,
      );

      _drawLabel(
        canvas,
        '${cab.name}\n${formatDim(cab.width)}',
        Offset(left + w / 2, bottomY + 16),
        selected,
      );
    }

    _drawLabel(
      canvas,
      'Wall: ${formatDim(run.wallWidth)} × ${formatDim(run.wallHeight)}',
      Offset(size.width / 2, 18),
      false,
    );
  }

  void _drawLabel(Canvas canvas, String text, Offset center, bool highlight) {
    final tp = TextPainter(
      text: TextSpan(
        text: text,
        style: TextStyle(
          fontSize: 10.5,
          fontWeight: highlight ? FontWeight.w800 : FontWeight.w600,
          color: highlight
              ? CabinetoraColors.orange
              : (isDark ? Colors.white70 : CabinetoraColors.textPrimaryLight),
        ),
      ),
      textAlign: TextAlign.center,
      textDirection: TextDirection.ltr,
    )..layout();
    tp.paint(canvas, Offset(center.dx - tp.width / 2, center.dy - tp.height / 2));
  }

  @override
  bool shouldRepaint(covariant _Canvas2DPainter oldDelegate) =>
      oldDelegate.run != run ||
      oldDelegate.mode != mode ||
      oldDelegate.selectedCabinetId != selectedCabinetId ||
      oldDelegate.isDark != isDark;
}
