import 'dart:math';

import '../models/cabinet_models.dart';

class _FreeRect {
  double x;
  double y;
  double w;
  double h;
  _FreeRect(this.x, this.y, this.w, this.h);
}

class _PackItem {
  final CuttingPart part;
  final double w;
  final double h;
  final bool baseRotated;
  final bool canRotate;
  _PackItem(this.part, this.w, this.h, this.baseRotated, this.canRotate);
}

List<MaterialSheetGroup> optimiseBoardCutting(
  List<CuttingPart> parts,
  SheetSettings settings,
) {
  final Map<String, List<CuttingPart>> grouped = {};
  for (final p in parts) {
    final key = '${p.thickness}_${p.colorId}';
    grouped.putIfAbsent(key, () => []).add(p);
  }

  final List<MaterialSheetGroup> groups = [];
  for (final entry in grouped.entries) {
    final first = entry.value.first;
    final sheets = _packGroup(entry.value, settings);
    final totalParts = entry.value.fold<int>(0, (sum, p) => sum + p.qty);
    final sheetArea = settings.sheetLength * settings.sheetWidth * sheets.length;
    final usedArea = sheets.fold<double>(0, (sum, s) => sum + s.usedArea);
    final totalWaste = sheetArea > 0
        ? max(0.0, (1.0 - usedArea / sheetArea) * 100.0)
        : 0.0;

    groups.add(
      MaterialSheetGroup(
        groupKey: entry.key,
        thickness: first.thickness,
        colorName: first.colorName,
        colorHex: first.colorHex,
        totalParts: totalParts,
        sheets: sheets,
        totalWastePercent: (totalWaste * 10).round() / 10.0,
      ),
    );
  }

  return groups;
}

List<OptimisedSheet> _packGroup(
  List<CuttingPart> parts,
  SheetSettings settings,
) {
  final sheetL = max(600.0, settings.sheetLength);
  final sheetW = max(400.0, settings.sheetWidth);
  final trim = max(0.0, settings.trimMargin);
  final kerf = max(0.0, settings.sawKerf);
  final usableL = max(100.0, sheetL - 2 * trim);
  final usableW = max(100.0, sheetW - 2 * trim);

  final List<_PackItem> items = [];
  for (final p in parts) {
    for (int q = 0; q < p.qty; q++) {
      if (p.grain == GrainDirection.cross) {
        items.add(_PackItem(p, p.widthW, p.lengthL, true, false));
      } else {
        items.add(
          _PackItem(p, p.lengthL, p.widthW, false, p.grain == GrainDirection.none),
        );
      }
    }
  }

  items.sort((a, b) {
    final maxCmp = max(b.w, b.h).compareTo(max(a.w, a.h));
    if (maxCmp != 0) return maxCmp;
    return (b.w * b.h).compareTo(a.w * a.h);
  });

  final List<List<_FreeRect>> sheetRects = [];
  final List<List<PlacedPart>> sheetPlaced = [];
  final List<double> sheetUsedArea = [];

  void openNewSheet() {
    sheetRects.add([_FreeRect(trim, trim, usableL, usableW)]);
    sheetPlaced.add([]);
    sheetUsedArea.add(0);
  }

  for (final item in items) {
    bool placed = false;

    for (int sIdx = 0; sIdx < sheetRects.length && !placed; sIdx++) {
      final rects = sheetRects[sIdx];
      int bestIdx = -1;
      double bestScore = double.infinity;
      double bestW = item.w;
      double bestH = item.h;
      bool bestRot = item.baseRotated;

      for (int i = 0; i < rects.length; i++) {
        final r = rects[i];
        if (item.w <= r.w + 0.01 && item.h <= r.h + 0.01) {
          final score = min(r.w - item.w, r.h - item.h);
          if (score < bestScore) {
            bestScore = score;
            bestIdx = i;
            bestW = item.w;
            bestH = item.h;
            bestRot = item.baseRotated;
          }
        }
        if (item.canRotate && item.h <= r.w + 0.01 && item.w <= r.h + 0.01) {
          final score = min(r.w - item.h, r.h - item.w);
          if (score < bestScore) {
            bestScore = score;
            bestIdx = i;
            bestW = item.h;
            bestH = item.w;
            bestRot = !item.baseRotated;
          }
        }
      }

      if (bestIdx >= 0) {
        final chosen = rects.removeAt(bestIdx);
        sheetPlaced[sIdx].add(
          PlacedPart(
            partId: item.part.id,
            label: item.part.name,
            cabinetName: item.part.cabinetName,
            x: chosen.x,
            y: chosen.y,
            w: bestW,
            h: bestH,
            rotated: bestRot,
            oversized: false,
            colorHex: item.part.colorHex,
            wlNotation: item.part.wlNotation,
          ),
        );
        sheetUsedArea[sIdx] += bestW * bestH;

        final remRight = chosen.w - bestW - kerf;
        final remTop = chosen.h - bestH - kerf;
        if (remRight > 0 && remTop > 0) {
          if (chosen.w * remTop >= remRight * chosen.h) {
            rects.add(_FreeRect(chosen.x + bestW + kerf, chosen.y, remRight, bestH));
            rects.add(_FreeRect(chosen.x, chosen.y + bestH + kerf, chosen.w, remTop));
          } else {
            rects.add(_FreeRect(chosen.x + bestW + kerf, chosen.y, remRight, chosen.h));
            rects.add(_FreeRect(chosen.x, chosen.y + bestH + kerf, bestW, remTop));
          }
        } else if (remRight > 0) {
          rects.add(_FreeRect(chosen.x + bestW + kerf, chosen.y, remRight, chosen.h));
        } else if (remTop > 0) {
          rects.add(_FreeRect(chosen.x, chosen.y + bestH + kerf, chosen.w, remTop));
        }
        placed = true;
      }
    }

    if (!placed) {
      openNewSheet();
      final sIdx = sheetRects.length - 1;
      final rects = sheetRects[sIdx];
      final chosen = rects.removeAt(0);
      final fits = item.w <= usableL + 0.01 && item.h <= usableW + 0.01;
      final pw = min(item.w, usableL);
      final ph = min(item.h, usableW);

      sheetPlaced[sIdx].add(
        PlacedPart(
          partId: item.part.id,
          label: item.part.name,
          cabinetName: item.part.cabinetName,
          x: chosen.x,
          y: chosen.y,
          w: pw,
          h: ph,
          rotated: item.baseRotated,
          oversized: !fits,
          colorHex: item.part.colorHex,
          wlNotation: item.part.wlNotation,
        ),
      );
      sheetUsedArea[sIdx] += pw * ph;

      final remRight = chosen.w - pw - kerf;
      final remTop = chosen.h - ph - kerf;
      if (remRight > 0) {
        rects.add(_FreeRect(chosen.x + pw + kerf, chosen.y, remRight, ph));
      }
      if (remTop > 0) {
        rects.add(_FreeRect(chosen.x, chosen.y + ph + kerf, chosen.w, remTop));
      }
    }
  }

  final totalSheetArea = sheetL * sheetW;
  return List.generate(sheetRects.length, (i) {
    final waste = totalSheetArea > 0
        ? max(0.0, (1.0 - sheetUsedArea[i] / totalSheetArea) * 100.0)
        : 0.0;
    return OptimisedSheet(
      index: i + 1,
      sheetLength: sheetL,
      sheetWidth: sheetW,
      usedArea: sheetUsedArea[i],
      wastePercent: (waste * 10).round() / 10.0,
      parts: sheetPlaced[i],
    );
  });
}
