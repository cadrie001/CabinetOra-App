import 'dart:math';

import 'package:flutter/material.dart';

import '../data/pg_bison_catalog.dart';
import '../models/cabinet_models.dart';
import '../theme/cabinetora_theme.dart';

/// Interactive 3D Isometric/Perspective room & cabinet viewport rendered
/// natively via Flutter CustomPainter with pan-to-orbit rotation and zoom.
class Viewport3DPreview extends StatefulWidget {
  final RoomRun run;
  final String? selectedCabinetId;
  final List<MelamineColor> colorLibrary;
  final ValueChanged<String> onSelectCabinet;

  const Viewport3DPreview({
    super.key,
    required this.run,
    required this.selectedCabinetId,
    required this.colorLibrary,
    required this.onSelectCabinet,
  });

  @override
  State<Viewport3DPreview> createState() => _Viewport3DPreviewState();
}

class _Viewport3DPreviewState extends State<Viewport3DPreview> {
  double _yaw = -0.45; // radians around Y
  double _pitch = 0.34; // radians tilt
  double _zoom = 1.0;

  @override
  Widget build(BuildContext context) {
    final isDark = Theme.of(context).brightness == Brightness.dark;
    return Stack(
      children: [
        GestureDetector(
          onScaleUpdate: (details) {
            setState(() {
              _yaw = (_yaw + details.focalPointDelta.dx * 0.008).clamp(-1.35, 1.35);
              _pitch = (_pitch + details.focalPointDelta.dy * 0.006).clamp(0.08, 1.1);
              if (details.scale != 1.0) {
                _zoom = (_zoom * (1 + (details.scale - 1) * 0.12)).clamp(0.6, 2.2);
              }
            });
          },
          child: CustomPaint(
            size: Size.infinite,
            painter: _Room3DPainter(
              run: widget.run,
              yaw: _yaw,
              pitch: _pitch,
              zoom: _zoom,
              selectedCabinetId: widget.selectedCabinetId,
              colorLibrary: widget.colorLibrary,
              isDark: isDark,
            ),
          ),
        ),
        Positioned(
          right: 12,
          bottom: 12,
          child: Card(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              child: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  IconButton(
                    icon: const Icon(Icons.zoom_out_rounded, size: 18),
                    onPressed: () =>
                        setState(() => _zoom = (_zoom - 0.15).clamp(0.6, 2.2)),
                  ),
                  IconButton(
                    icon: const Icon(Icons.refresh_rounded, size: 18),
                    tooltip: 'Reset 3D Orbit',
                    onPressed: () => setState(() {
                      _yaw = -0.45;
                      _pitch = 0.34;
                      _zoom = 1.0;
                    }),
                  ),
                  IconButton(
                    icon: const Icon(Icons.zoom_in_rounded, size: 18),
                    onPressed: () =>
                        setState(() => _zoom = (_zoom + 0.15).clamp(0.6, 2.2)),
                  ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _Room3DPainter extends CustomPainter {
  final RoomRun run;
  final double yaw;
  final double pitch;
  final double zoom;
  final String? selectedCabinetId;
  final List<MelamineColor> colorLibrary;
  final bool isDark;

  _Room3DPainter({
    required this.run,
    required this.yaw,
    required this.pitch,
    required this.zoom,
    required this.selectedCabinetId,
    required this.colorLibrary,
    required this.isDark,
  });

  Offset _project(double x, double y, double z, Size size, double scale) {
    final cx = x - run.wallWidth / 2;
    final cy = y - run.wallHeight / 2.5;
    final cz = z - run.roomDepth / 4;

    final cosY = cos(yaw);
    final sinY = sin(yaw);
    final rx = cx * cosY - cz * sinY;
    final rz = cx * sinY + cz * cosY;

    final cosP = cos(pitch);
    final sinP = sin(pitch);
    final ry = cy * cosP - rz * sinP;

    return Offset(
      size.width / 2 + rx * scale,
      size.height / 2 - ry * scale,
    );
  }

  void _drawBox(
    Canvas canvas,
    Size size,
    double scale, {
    required double x,
    required double y,
    required double z,
    required double w,
    required double h,
    required double d,
    required Color baseColor,
    required Color strokeColor,
    double strokeWidth = 1.0,
  }) {
    final p000 = _project(x, y, z, size, scale);
    final p100 = _project(x + w, y, z, size, scale);
    final p110 = _project(x + w, y + h, z, size, scale);
    final p010 = _project(x, y + h, z, size, scale);

    final p001 = _project(x, y, z + d, size, scale);
    final p101 = _project(x + w, y, z + d, size, scale);
    final p111 = _project(x + w, y + h, z + d, size, scale);
    final p011 = _project(x, y + h, z + d, size, scale);

    final topColor = Color.lerp(baseColor, Colors.white, 0.16)!;
    final sideColor = Color.lerp(baseColor, Colors.black, 0.18)!;

    void fillFace(List<Offset> pts, Color color) {
      final path = Path()..addPolygon(pts, true);
      canvas.drawPath(path, Paint()..color = color);
      canvas.drawPath(
        path,
        Paint()
          ..color = strokeColor
          ..style = PaintingStyle.stroke
          ..strokeWidth = strokeWidth,
      );
    }

    // Back / Left / Right / Top / Front order for intuitive depth
    if (yaw >= 0) {
      fillFace([p000, p001, p011, p010], sideColor);
    } else {
      fillFace([p100, p101, p111, p110], sideColor);
    }
    fillFace([p010, p110, p111, p011], topColor);
    fillFace([p001, p101, p111, p011], baseColor);
  }

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(
      Offset.zero & size,
      Paint()
        ..color =
            isDark ? const Color(0xFF0A1220) : const Color(0xFFEFF3F8),
    );

    final scale = (min(size.width, size.height) / max(run.wallWidth, 2600)) *
        0.78 *
        zoom;

    // Floor & Back Wall planes
    final f0 = _project(0, 0, 0, size, scale);
    final f1 = _project(run.wallWidth, 0, 0, size, scale);
    final f2 = _project(run.wallWidth, 0, run.roomDepth * 0.65, size, scale);
    final f3 = _project(0, 0, run.roomDepth * 0.65, size, scale);
    canvas.drawPath(
      Path()..addPolygon([f0, f1, f2, f3], true),
      Paint()..color = isDark ? const Color(0xFF152033) : const Color(0xFFDCD8CE),
    );

    final w2 = _project(run.wallWidth, run.wallHeight, 0, size, scale);
    final w3 = _project(0, run.wallHeight, 0, size, scale);
    canvas.drawPath(
      Path()..addPolygon([f0, f1, w2, w3], true),
      Paint()..color = isDark ? const Color(0xFF1B2B44) : const Color(0xFFF6F4EE),
    );

    final sortedCabs = List<CabinetSpec>.from(run.cabinets)
      ..sort((a, b) => a.z.compareTo(b.z));

    for (final cab in sortedCabs) {
      final col = resolveColorById(cab.materials.doorColorId, colorLibrary);
      final selected = cab.id == selectedCabinetId;
      final stroke = selected ? CabinetoraColors.orange : Colors.black38;
      final strokeW = selected ? 2.0 : 0.9;
      final kickH = cab.kickplate.enabled ? cab.kickplate.height : 0.0;

      if (kickH > 0) {
        _drawBox(
          canvas,
          size,
          scale,
          x: cab.x,
          y: cab.elevation,
          z: cab.z,
          w: cab.width,
          h: kickH,
          d: max(80.0, cab.depth - cab.kickplate.setback),
          baseColor: const Color(0xFF2B3442),
          strokeColor: stroke,
          strokeWidth: strokeW,
        );
      }

      _drawBox(
        canvas,
        size,
        scale,
        x: cab.x,
        y: cab.elevation + kickH,
        z: cab.z,
        w: cab.width,
        h: cab.height,
        d: cab.depth,
        baseColor: Color(col.argb),
        strokeColor: stroke,
        strokeWidth: strokeW,
      );

      if (cab.worktop.enabled) {
        _drawBox(
          canvas,
          size,
          scale,
          x: cab.x - 4,
          y: cab.elevation + kickH + cab.height,
          z: cab.z,
          w: cab.width + 8,
          h: cab.worktop.thickness,
          d: cab.depth + cab.worktop.overhangFront,
          baseColor: const Color(0xFFE5E4E0),
          strokeColor: stroke,
          strokeWidth: strokeW,
        );
      }

      if (cab.topFiller.enabled) {
        _drawBox(
          canvas,
          size,
          scale,
          x: cab.x,
          y: cab.elevation +
              kickH +
              cab.height +
              (cab.worktop.enabled ? cab.worktop.thickness : 0),
          z: cab.z,
          w: cab.width,
          h: cab.topFiller.manualHeight,
          d: max(120.0, cab.depth - cab.topFiller.setback),
          baseColor: Color(col.argb),
          strokeColor: stroke,
          strokeWidth: strokeW,
        );
      }
    }
  }

  @override
  bool shouldRepaint(covariant _Room3DPainter oldDelegate) =>
      oldDelegate.run != run ||
      oldDelegate.yaw != yaw ||
      oldDelegate.pitch != pitch ||
      oldDelegate.zoom != zoom ||
      oldDelegate.selectedCabinetId != selectedCabinetId ||
      oldDelegate.isDark != isDark;
}
