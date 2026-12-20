import 'dart:math';

import '../models/cabinet_models.dart';
import 'cutting_engine.dart';

HardwareSummary calculateHardwareSummary(
  Project project,
  CuttingReport cuttingReport,
) {
  int hinges = 0;
  int runnerPairs = 0;
  int handles = 0;
  int shelfPins = 0;
  int fasteners = 0;
  double railMetres = 0;

  for (final run in project.runs) {
    for (final cab in run.cabinets) {
      if (cab.doorCount > 0) {
        final hingesPerDoor = cab.height >= 1900
            ? 4
            : cab.height >= 1300
                ? 3
                : 2;
        hinges += cab.doorCount * hingesPerDoor;
        if (cab.handleType != HandleType.pushToOpen &&
            cab.handleType != HandleType.groove) {
          handles += cab.doorCount;
        }
      }
      if (cab.drawerCount > 0) {
        runnerPairs += cab.drawerCount;
        if (cab.handleType != HandleType.pushToOpen &&
            cab.handleType != HandleType.groove) {
          handles += cab.drawerCount;
        }
        fasteners += cab.drawerCount * 4;
      }
      shelfPins += cab.shelfCount * 4;
      fasteners += 12 + cab.dividers * 4;
      if (cab.hangingRail) {
        railMetres += max(0.3, (cab.width - 32) / 1000.0);
      }
    }
  }

  double netEdgingM = 0;
  for (final part in cuttingReport.parts) {
    netEdgingM += part.singleEdgeMetres * part.qty;
  }
  final wasteFactor = 1.0 + project.sheetSettings.edgingWastePercent / 100.0;
  final withWasteM = (netEdgingM * wasteFactor * 10).ceil() / 10.0;

  return HardwareSummary(
    hinges: hinges,
    drawerRunnerPairs: runnerPairs,
    handles: handles,
    shelfPins: shelfPins,
    assemblyFasteners: fasteners,
    hangingRailMetres: (railMetres * 100).round() / 100.0,
    edgingNetMetres: (netEdgingM * 10).round() / 10.0,
    edgingWithWasteMetres: withWasteM,
  );
}

QuoteBreakdown calculateQuoteBreakdown(
  Project project,
  List<MaterialSheetGroup> sheetGroups,
  HardwareSummary hardware,
) {
  final c = project.costing;
  int melamineSheets = 0;
  int masoniteSheets = 0;

  for (final g in sheetGroups) {
    if (g.thickness <= 6) {
      masoniteSheets += g.sheets.length;
    } else {
      melamineSheets += g.sheets.length;
    }
  }

  final boardCost =
      melamineSheets * c.sheetPrice16mm + masoniteSheets * c.masonitePrice3mm;
  final edgingCost = hardware.edgingWithWasteMetres * c.edgingPricePerMetre;
  final hardwareCost = (hardware.hinges * c.hingePrice) +
      (hardware.drawerRunnerPairs * c.runnerPricePerPair) +
      (hardware.handles * c.handlePrice) +
      (hardware.shelfPins * c.shelfPinPrice) +
      (hardware.assemblyFasteners * c.screwCamSetPrice / 4.0) +
      (hardware.hangingRailMetres * c.hangingRailPricePerMetre);

  final labourAndDelivery = c.labourAmount + c.deliveryAmount;
  final subtotal = boardCost + edgingCost + hardwareCost + labourAndDelivery;
  final markupAmount = subtotal * (c.markupPercent / 100.0);
  final totalExclVat = subtotal + markupAmount;
  final vatAmount = c.includeVat ? totalExclVat * (c.vatPercent / 100.0) : 0.0;
  final totalInclVat = totalExclVat + vatAmount;

  return QuoteBreakdown(
    melamineSheets: melamineSheets,
    masoniteSheets: masoniteSheets,
    boardCost: boardCost,
    edgingCost: edgingCost,
    hardwareCost: hardwareCost,
    labourAndDelivery: labourAndDelivery,
    subtotalCost: subtotal,
    markupAmount: markupAmount,
    totalExclVat: totalExclVat,
    vatAmount: vatAmount,
    totalInclVat: totalInclVat,
  );
}
