import 'dart:math';

import '../data/pg_bison_catalog.dart';
import '../models/cabinet_models.dart';

class CuttingReport {
  final List<CuttingPart> parts;
  final double totalNetBoardAreaSqm;

  const CuttingReport({
    required this.parts,
    required this.totalNetBoardAreaSqm,
  });
}

CuttingReport buildCuttingReport(
  Project project,
  List<MelamineColor> colorLibrary,
) {
  final List<CuttingPart> parts = [];
  double areaSqm = 0;

  for (final run in project.runs) {
    for (final cab in run.cabinets) {
      final tc = cab.materials.carcassThickness;
      final ts = cab.materials.shelfThickness;
      final td = cab.materials.doorThickness;
      final tb = cab.materials.backThickness;

      final carcassCol = resolveColorById(
        cab.materials.carcassColorId,
        colorLibrary,
      );
      final doorCol = resolveColorById(
        cab.materials.doorColorId,
        colorLibrary,
      );
      final interiorCol = resolveColorById(
        cab.materials.interiorColorId,
        colorLibrary,
      );

      final innerWidth = max(60.0, cab.width - 2 * tc);
      final innerDepth = max(
        60.0,
        cab.depth - (cab.materials.backMount == BackMount.grooved ? 22 : 12),
      );
      final gableGrain =
          carcassCol.isWoodgrain ? GrainDirection.lengthwise : GrainDirection.none;
      final horizGrain =
          carcassCol.isWoodgrain ? GrainDirection.lengthwise : GrainDirection.none;
      final doorGrain =
          doorCol.isWoodgrain ? GrainDirection.lengthwise : GrainDirection.none;

      void addPart({
        required String key,
        required String name,
        required String category,
        required int qty,
        required double lengthL,
        required double widthW,
        required double thickness,
        required MelamineColor color,
        required GrainDirection grain,
        required int wEdges,
        required int lEdges,
        required double edgeThickness,
        String notes = '',
      }) {
        if (lengthL <= 0 || widthW <= 0 || qty <= 0) return;
        areaSqm += (lengthL * widthW * qty) / 1_000_000.0;
        parts.add(
          CuttingPart(
            id: '${cab.id}_$key',
            cabinetId: cab.id,
            cabinetName: cab.name,
            runName: run.name,
            name: name,
            category: category,
            qty: qty,
            lengthL: lengthL.roundToDouble(),
            widthW: widthW.roundToDouble(),
            thickness: thickness,
            colorId: color.id,
            colorName: color.name,
            colorHex: color.hex,
            grain: grain,
            wEdges: wEdges,
            lEdges: lEdges,
            edgeThickness: edgeThickness,
            notes: notes,
          ),
        );
      }

      // 1. Left & Right Gables
      addPart(
        key: 'gables',
        name: 'Side Gables (L & R)',
        category: 'carcass',
        qty: 2,
        lengthL: cab.height,
        widthW: cab.depth,
        thickness: tc,
        color: carcassCol,
        grain: gableGrain,
        wEdges: 0,
        lEdges: 1,
        edgeThickness: cab.materials.edgingThickness,
        notes: cab.materials.backMount == BackMount.grooved
            ? 'Groove 4x8mm at 10mm setback'
            : 'Rebate/Nailed back',
      );

      // 2. Bottom Board
      addPart(
        key: 'bottom',
        name: 'Carcass Bottom',
        category: 'carcass',
        qty: 1,
        lengthL: innerWidth,
        widthW: cab.depth,
        thickness: tc,
        color: carcassCol,
        grain: horizGrain,
        wEdges: 0,
        lEdges: 1,
        edgeThickness: cab.materials.edgingThickness,
      );

      // 3. Top Board or Sink/Hob Stretcher Rails
      if (cab.type == CabinetType.sink || cab.type == CabinetType.ovenHob) {
        addPart(
          key: 'top_rails',
          name: 'Top Stretcher Rails',
          category: 'carcass',
          qty: 2,
          lengthL: innerWidth,
          widthW: 100,
          thickness: tc,
          color: carcassCol,
          grain: horizGrain,
          wEdges: 0,
          lEdges: 1,
          edgeThickness: cab.materials.edgingThickness,
        );
      } else {
        addPart(
          key: 'top',
          name: 'Carcass Top',
          category: 'carcass',
          qty: 1,
          lengthL: innerWidth,
          widthW: cab.depth,
          thickness: tc,
          color: carcassCol,
          grain: horizGrain,
          wEdges: 0,
          lEdges: 1,
          edgeThickness: cab.materials.edgingThickness,
        );
      }

      // 4. Vertical Dividers
      if (cab.dividers > 0) {
        final dividerH = max(80.0, cab.height - 2 * tc);
        addPart(
          key: 'dividers',
          name: 'Vertical Dividers',
          category: 'carcass',
          qty: cab.dividers,
          lengthL: dividerH,
          widthW: innerDepth,
          thickness: tc,
          color: interiorCol,
          grain: gableGrain,
          wEdges: 0,
          lEdges: 1,
          edgeThickness: cab.materials.edgingThickness,
        );
      }

      // 5. Interior Shelves
      if (cab.shelfCount > 0) {
        final bays = cab.dividers + 1;
        final shelfW =
            max(80.0, (innerWidth - cab.dividers * tc) / bays - 2);
        addPart(
          key: 'shelves',
          name: 'Interior Shelves',
          category: 'shelf',
          qty: cab.shelfCount,
          lengthL: shelfW,
          widthW: max(120.0, innerDepth - 20),
          thickness: ts,
          color: interiorCol,
          grain: horizGrain,
          wEdges: 0,
          lEdges: 1,
          edgeThickness: cab.materials.edgingThickness,
        );
      }

      // 6. Back Panel (3mm Masonite)
      final backW = cab.materials.backMount == BackMount.grooved
          ? max(60.0, cab.width - 2 * tc + 14)
          : max(60.0, cab.width - 4);
      final backH = cab.materials.backMount == BackMount.grooved
          ? max(60.0, cab.height - 2 * tc + 14)
          : max(60.0, cab.height - 4);
      addPart(
        key: 'back',
        name: 'Masonite Back Panel',
        category: 'back',
        qty: 1,
        lengthL: max(backW, backH),
        widthW: min(backW, backH),
        thickness: tb,
        color: const MelamineColor(
          id: 'masonite',
          name: 'Masonite Hardboard',
          code: 'MAS-NAT',
          hex: '#7E5233',
          finish: 'Natural',
          category: 'Solid',
          isWoodgrain: false,
        ),
        grain: GrainDirection.none,
        wEdges: 0,
        lEdges: 0,
        edgeThickness: 0,
      );

      // 7. Doors
      if (cab.doorCount > 0) {
        final gap = cab.doorGap;
        final totalDoorsW = cab.doorMount == DoorMount.overlay
            ? cab.width - (cab.doorCount * gap * 2)
            : innerWidth - (cab.doorCount * gap * 2);
        final doorW = max(80.0, totalDoorsW / cab.doorCount);
        final doorH = cab.doorMount == DoorMount.overlay
            ? max(100.0, cab.height - gap * 2)
            : max(100.0, cab.height - 2 * tc - gap * 2);

        addPart(
          key: 'doors',
          name: 'Doors (${cab.doorMount.name})',
          category: 'door',
          qty: cab.doorCount,
          lengthL: doorH,
          widthW: doorW,
          thickness: td,
          color: doorCol,
          grain: doorGrain,
          wEdges: 2,
          lEdges: 2,
          edgeThickness: cab.materials.doorEdgingThickness,
        );
      }

      // 8. External Drawer Fronts + Drawer Boxes
      if (cab.drawerCount > 0) {
        final totalFrontH = cab.drawerHeights.isNotEmpty
            ? cab.drawerHeights
            : List<double>.filled(
                cab.drawerCount,
                (cab.height - cab.drawerCount * 4) / cab.drawerCount,
              );
        for (int i = 0; i < cab.drawerCount; i++) {
          final fh = i < totalFrontH.length ? totalFrontH[i] : 160.0;
          addPart(
            key: 'drawer_front_$i',
            name: 'Drawer Front #${i + 1}',
            category: 'drawer',
            qty: 1,
            lengthL: max(120.0, cab.width - 4),
            widthW: max(80.0, fh),
            thickness: td,
            color: doorCol,
            grain: doorGrain,
            wEdges: 2,
            lEdges: 2,
            edgeThickness: cab.materials.doorEdgingThickness,
          );
        }

        final boxH = max(80.0, min(140.0, cab.height / max(1, cab.drawerCount) - 35));
        final boxD = max(250.0, min(500.0, innerDepth - 30));
        final boxBackW = max(100.0, innerWidth - 26 - 2 * tc);

        addPart(
          key: 'drawer_sides',
          name: 'Drawer Box Sides (L & R)',
          category: 'drawer',
          qty: cab.drawerCount * 2,
          lengthL: boxD,
          widthW: boxH,
          thickness: tc,
          color: interiorCol,
          grain: horizGrain,
          wEdges: 0,
          lEdges: 1,
          edgeThickness: cab.materials.edgingThickness,
        );
        addPart(
          key: 'drawer_back_front',
          name: 'Drawer Inner Front & Back',
          category: 'drawer',
          qty: cab.drawerCount * 2,
          lengthL: boxBackW,
          widthW: boxH,
          thickness: tc,
          color: interiorCol,
          grain: horizGrain,
          wEdges: 0,
          lEdges: 1,
          edgeThickness: cab.materials.edgingThickness,
        );
      }

      // 9. Kickplate & Top Filler
      if (cab.kickplate.enabled && cab.kickplate.material == 'wood') {
        addPart(
          key: 'kickplate',
          name: 'Front Kickplate',
          category: 'kickplate',
          qty: 1,
          lengthL: cab.width,
          widthW: cab.kickplate.height,
          thickness: cab.kickplate.woodThickness,
          color: doorCol,
          grain: doorGrain,
          wEdges: 0,
          lEdges: 1,
          edgeThickness: cab.materials.edgingThickness,
        );
      }
      if (cab.topFiller.enabled) {
        addPart(
          key: 'top_filler',
          name: 'Top Scribe Filler',
          category: 'filler',
          qty: 1,
          lengthL: cab.width,
          widthW: cab.topFiller.manualHeight,
          thickness: td,
          color: cab.topFiller.useDoorColor ? doorCol : carcassCol,
          grain: doorGrain,
          wEdges: 0,
          lEdges: 1,
          edgeThickness: cab.materials.edgingThickness,
        );
      }
    }
  }

  return CuttingReport(parts: parts, totalNetBoardAreaSqm: areaSqm);
}
