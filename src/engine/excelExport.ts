import { BORING_DATUM, BORING_CHECK } from './hingeBoring';
import * as XLSX from 'xlsx';
import { CompanyProfile, DisplayUnit, Project } from '../types';
import { formatDimValue } from '../utils/units';
import { CuttingReport } from './cuttingList';
import {
  WL_LEGEND_LINES,
  buildCommercialCuttingRows,
  formatEdgeThicknessLabel,
  formatGrainLabel,
  resolvePhysicalEdges,
} from './edgeBanding';

export function buildCuttingListWorkbook(
  project: Project,
  report: CuttingReport,
  unit: DisplayUnit = 'mm',
  extraProjects: Project[] = [],
  company?: CompanyProfile,
): XLSX.WorkBook {
  const wb = XLSX.utils.book_new();
  const projectNames = [
    project.name,
    ...extraProjects.filter((p) => p.id !== project.id).map((p) => p.name),
  ].join(' + ');

  const orgName =
    company?.organisationName?.trim() || project.costing.businessName || 'CABINETORA';

  // 1. Commercial Cutting List Sheet
  const commercialRows = buildCommercialCuttingRows(report.parts);
  const cuttingSheetData: (string | number)[][] = [
    [`${orgName} — Commercial Cutting & Edge Banding List`],
    ...(company && (company.phone || company.email || company.details)
      ? [[
          'Company Contact',
          [company.phone, company.email].filter(Boolean).join(' · '),
          'Company Details',
          company.details || '',
        ]]
      : []),
    [
      'Project',
      projectNames,
      'Client',
      project.clientName || 'N/A',
      'Client Phone / Email',
      [project.clientPhone, project.clientEmail].filter(Boolean).join(' · ') || 'N/A',
    ],
    [
      'Project Location',
      project.projectLocation || 'N/A',
      'Board Sheet Size',
      `${project.sheetSettings.sheetLength} × ${project.sheetSettings.sheetWidth} mm`,
      'Generated',
      new Date().toLocaleDateString('en-ZA'),
    ],
    [],
    [
      'Part name',
      'Quantity',
      'W (mm)',
      'L (mm)',
      'Board thickness (mm)',
      'Board material / type',
      'Board colour / finish',
      'Edge banding',
      'Edge-banding thickness',
      'Grain direction',
      'Physical banded edges',
      'Back method',
      'Groove / Joint / Fixing note',
    ],
  ];

  for (const row of commercialRows) {
    const backMethodLbl =
      row.backMethod === 'nailed'
        ? 'Nailed'
        : row.backMethod === 'grooved'
          ? 'Grooved'
          : '—';
    const noteParts: string[] = [];
    if (row.grooveSpec?.enabled) {
      noteParts.push(row.grooveSpec.description);
    } else if (row.representative.partKey === 'back_panel') {
      noteParts.push(
        row.backMethod === 'nailed'
          ? 'NAIL / STAPLE TO REAR OF CARCASS'
          : 'FITTED INTO REAR CARCASS GROOVES',
      );
    }
    if (row.representative.assemblyId) {
      noteParts.push(`Assembly: ${row.representative.assemblyId}`);
    }
    if (row.representative.jointMethod) {
      noteParts.push(`Joint: ${row.representative.jointMethod}`);
    }
    cuttingSheetData.push([
      row.partName,
      row.qty,
      Math.round(row.widthW * 10) / 10,
      Math.round(row.lengthL * 10) / 10,
      row.thickness,
      row.boardMaterialLabel,
      `${row.colorName} (${row.colorCode}) · ${row.colorFinish}`,
      row.wlNotation,
      row.edgeThicknessLabel,
      row.grainLabel,
      row.physicalEdgeLabels.length > 0
        ? row.physicalEdgeLabels.join(', ')
        : 'None',
      backMethodLbl,
      noteParts.length > 0 ? noteParts.join(' | ') : 'None',
    ]);
  }

  cuttingSheetData.push([]);
  cuttingSheetData.push(['Edge-Banding Notation Legend']);
  for (const line of WL_LEGEND_LINES) {
    cuttingSheetData.push([line]);
  }
  cuttingSheetData.push([
    'Vertical components: W = horizontal face width, L = vertical height.',
  ]);
  cuttingSheetData.push([
    'Horizontal components: W = front-to-back depth, L = left-to-right width.',
  ]);

  const wsCommercial = XLSX.utils.aoa_to_sheet(cuttingSheetData);
  wsCommercial['!cols'] = [
    { wch: 30 },
    { wch: 10 },
    { wch: 11 },
    { wch: 11 },
    { wch: 18 },
    { wch: 22 },
    { wch: 28 },
    { wch: 14 },
    { wch: 20 },
    { wch: 15 },
    { wch: 24 },
    { wch: 12 },
    { wch: 52 },
  ];
  XLSX.utils.book_append_sheet(wb, wsCommercial, 'Cutting List');

  // 2. Detailed Per-Unit Sheet
  const detailedData: (string | number)[][] = [
    [
      'Unit / Cabinet',
      'Run',
      'Part name',
      'Quantity',
      `W (${unit})`,
      `L (${unit})`,
      'Board thickness (mm)',
      'Board material / type',
      'Board colour / finish',
      'Edge banding',
      'Edge-banding thickness',
      'Edging colour',
      'Grain direction',
      'Orientation',
      'Physical banded edges',
      'Back method',
      'Assembly / Joint / Groove note',
    ],
  ];

  for (const p of report.parts) {
    const resolved = resolvePhysicalEdges(
      p.edging,
      p.orientation,
      p.verticalFaceAxis,
      p.swapWL,
    );
    const backMethodLbl =
      p.backMethod === 'nailed' ? 'Nailed' : p.backMethod === 'grooved' ? 'Grooved' : '—';
    const noteParts: string[] = [];
    if (p.grooveSpec?.enabled) {
      noteParts.push(p.grooveSpec.description);
    } else if (p.partKey === 'back_panel') {
      noteParts.push(
        p.backMethod === 'nailed'
          ? 'NAIL / STAPLE TO REAR OF CARCASS'
          : 'FITTED INTO REAR CARCASS GROOVES',
      );
    }
    if (p.assemblyId) noteParts.push(`Assembly ${p.assemblyId}`);
    if (p.jointMethod) noteParts.push(p.jointMethod);
    if (p.fixingInstructions) noteParts.push(p.fixingInstructions);

    detailedData.push([
      p.cabinetName,
      p.runName,
      p.name,
      p.qty,
      unit === 'mm' ? Math.round(p.widthW * 10) / 10 : formatDimValue(p.widthW, unit),
      unit === 'mm' ? Math.round(p.lengthL * 10) / 10 : formatDimValue(p.lengthL, unit),
      p.thickness,
      p.boardMaterialLabel,
      `${p.colorName} (${p.colorCode}) · ${p.colorFinish}`,
      resolved.wlNotation,
      formatEdgeThicknessLabel(
        p.edging.wideThickness ?? resolved.thickness,
        resolved.isUnbanded,
        Boolean(p.edging.wideThickness),
      ),
      resolved.isUnbanded ? 'None' : p.edgingColorName,
      formatGrainLabel(p.grain),
      p.orientation === 'vertical' ? 'Vertical' : 'Horizontal',
      resolved.bandedEdgeLabels.length > 0
        ? resolved.bandedEdgeLabels.join(', ')
        : 'None',
      backMethodLbl,
      noteParts.length > 0 ? noteParts.join(' | ') : 'None',
    ]);
  }

  const wsDetailed = XLSX.utils.aoa_to_sheet(detailedData);
  wsDetailed['!cols'] = [
    { wch: 22 },
    { wch: 18 },
    { wch: 28 },
    { wch: 10 },
    { wch: 11 },
    { wch: 11 },
    { wch: 18 },
    { wch: 22 },
    { wch: 26 },
    { wch: 14 },
    { wch: 20 },
    { wch: 18 },
    { wch: 14 },
    { wch: 12 },
    { wch: 24 },
    { wch: 12 },
    { wch: 56 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDetailed, 'Detailed Parts');

  // 3. Plinth & Cleats Sheet
  const plinthCleatData: (string | number)[][] = [
    ['Plinth Box Cutting List'],
    [
      'Cabinet',
      'Part Name',
      'Role',
      'Qty',
      'Length (mm)',
      'Width (mm)',
      'Thickness (mm)',
      'Material',
      'Edge Banding',
      'Assembly ID',
      'Fixing Instructions',
    ],
    ...report.plinthSchedule.map((r) => [
      r.cabinetName,
      r.partName,
      r.role,
      r.qty,
      Math.round(r.length * 10) / 10,
      Math.round(r.width * 10) / 10,
      r.thickness,
      r.material,
      r.edging,
      r.assemblyId ?? '—',
      r.fixingInstructions,
    ]),
    [],
    ['Structural Cleat Cutting List'],
    [
      'Cabinet',
      'Part Name',
      'Role',
      'Profile',
      'Qty',
      'Length (mm)',
      'Width (mm)',
      'Thickness (mm)',
      'Material',
      'Screws Req',
      'Fixing Instructions',
    ],
    ...report.cleatSchedule.map((r) => [
      r.cabinetName,
      r.partName,
      r.role,
      r.profileLabel,
      r.qty,
      Math.round(r.length * 10) / 10,
      Math.round(r.width * 10) / 10,
      r.thickness,
      r.material,
      r.screwCount,
      r.fixingInstructions,
    ]),
  ];

  if (report.timberSummary.length > 0) {
    plinthCleatData.push([]);
    plinthCleatData.push(['Timber Summary (Separate Material Category)']);
    plinthCleatData.push([
      'Category',
      'Section',
      'Total Linear Metres (m)',
      '3.0m Stock Lengths Needed',
    ]);
    for (const t of report.timberSummary) {
      plinthCleatData.push([
        t.category,
        t.sectionLabel,
        t.linearMetres,
        t.stockLengthsNeeded3m,
      ]);
    }
  }

  const wsPlinthCleats = XLSX.utils.aoa_to_sheet(plinthCleatData);
  wsPlinthCleats['!cols'] = [
    { wch: 24 },
    { wch: 28 },
    { wch: 18 },
    { wch: 16 },
    { wch: 13 },
    { wch: 13 },
    { wch: 14 },
    { wch: 22 },
    { wch: 16 },
    { wch: 18 },
    { wch: 52 },
  ];
  XLSX.utils.book_append_sheet(wb, wsPlinthCleats, 'Plinth & Cleats');

  // 4. HARDWARE REQUIRED Sheet (Calculated vs Overridden)
  const hwRows = report.hardware.detailedSchedule ?? [];
  const hwData: (string | number)[][] = [
    ['HARDWARE REQUIRED SCHEDULE'],
    [
      'Category',
      'Hardware Item',
      'Specification',
      'Calculated Qty',
      'Override Qty',
      'Effective Qty',
      'Status',
      'Unit',
      'Unit Price (ZAR)',
      'Total Cost (ZAR)',
      'Cabinets / Breakdown',
      'User Note',
    ],
    ...hwRows.map((h) => [
      h.category.toUpperCase(),
      h.name,
      h.specification,
      h.calculatedQty,
      h.isOverridden && h.overrideQty !== undefined ? h.overrideQty : '',
      h.effectiveQty,
      h.isOverridden ? 'OVERRIDDEN' : 'Recommended',
      h.unit,
      Math.round(h.unitPrice * 100) / 100,
      Math.round(h.totalCost * 100) / 100,
      h.cabinetBreakdown.join(', '),
      h.note ?? '',
    ]),
  ];
  const wsHardware = XLSX.utils.aoa_to_sheet(hwData);
  wsHardware['!cols'] = [
    { wch: 12 },
    { wch: 36 },
    { wch: 42 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 8 },
    { wch: 16 },
    { wch: 16 },
    { wch: 32 },
    { wch: 28 },
  ];
  XLSX.utils.book_append_sheet(wb, wsHardware, 'Hardware Required');

  // 5. Hinges & Runners Engineering Specs
  const hingeRunnerData: (string | number)[][] = [
    ['Manufacturer Hinge Specifications & Positions'],
    [
      'Cabinet',
      'Door',
      'Width (mm)',
      'Height (mm)',
      'Est. Weight (kg)',
      'Brand',
      'Model',
      'Opening (°)',
      'Qty / Door',
      'Cup (mm)',
      'Setback K (mm)',
      'Mounting Plate',
      'Hinge Y From Finished Bottom (mm)',
      'Warnings',
    ],
    ...report.hingeSchedule.map((h) => [
      h.cabinetName,
      h.doorLabel,
      h.doorWidthMm,
      h.doorHeightMm,
      h.estimatedWeightKg,
      h.brand.toUpperCase(),
      h.modelName,
      h.openingAngleDeg,
      h.qty,
      h.cupDiameterMm,
      h.cupSetbackMm,
      h.mountingPlateSpec,
      h.hingePositionsFromBottomMm.join(', '),
      h.boring ? [h.boring.status.toUpperCase(), ...h.boring.notes].join(' | ') : h.warnings.join(' | '),
    ]),
    [],
    ['Drawer Runner Specifications & Exact Clearances'],
    [
      'Cabinet',
      'Drawer',
      'Brand',
      'Model',
      'Closing Action',
      'Mount Kind',
      'Recommended Size (mm)',
      'Selected Length (mm)',
      'Usable Inner Depth (mm)',
      'Box Width (mm)',
      'Box Depth (mm)',
      'Total Width Clearance (mm)',
      'Side Clearance (mm/side)',
      'Rear Clearance (mm)',
      'Pairs',
      'Accessories',
      'Warnings',
    ],
    ...report.runnerSchedule.map((r) => [
      r.cabinetName,
      r.drawerLabel,
      r.brand.toUpperCase(),
      r.modelName,
      r.softClose ? 'Soft-Close' : 'Standard',
      r.mountKind,
      r.recommendedLengthMm,
      r.runnerLengthMm,
      r.usableInnerDepthMm,
      r.boxWidthMm,
      r.boxDepthMm,
      r.widthClearanceMm,
      r.sideClearanceMm,
      r.rearClearanceMm,
      r.qtyPairs,
      r.accessories,
      r.warnings.length > 0 ? r.warnings.join(' | ') : 'OK',
    ]),
    [],
    ['Required Screws (Size & Quantity)'],
    ['Screw Name', 'Size / Gauge', 'Quantity', 'Purpose'],
    ...(report.hardware.screwsBreakdown ?? []).map((sc) => [
      sc.name,
      sc.size,
      sc.qty,
      sc.purpose,
    ]),
    [],
    ['Required Drill & Driver Bits'],
    ['Bit Name', 'Bit Type', 'Quantity', 'Purpose'],
    ...(report.hardware.bitsBreakdown ?? []).map((bit) => [
      bit.name,
      bit.bitType,
      bit.qty,
      bit.purpose,
    ]),
    [],
    ['Colour-Matched 14mm Sticker Screw Covers'],
    ['Board Colour', 'Diameter (mm)', 'Caps Qty', '54-Cap Sheets Needed', 'Purpose'],
    ...(report.hardware.stickerCoversBreakdown ?? []).map((cov) => [
      cov.colorName,
      cov.diameterMm,
      cov.qty,
      cov.sheetsNeeded,
      cov.purpose,
    ]),
  ];
  const wsHingeRunner = XLSX.utils.aoa_to_sheet(hingeRunnerData);
  wsHingeRunner['!cols'] = [
    { wch: 22 },
    { wch: 24 },
    { wch: 13 },
    { wch: 24 },
    { wch: 14 },
    { wch: 14 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 16 },
    { wch: 16 },
    { wch: 18 },
    { wch: 18 },
    { wch: 18 },
    { wch: 10 },
    { wch: 36 },
    { wch: 32 },
  ];
  XLSX.utils.book_append_sheet(wb, wsHingeRunner, 'Hinges & Runners');

  const boringData: (string | number)[][] = [
    ['Hinge Boring Schedule - dimensions in mm'],
    [BORING_DATUM],
    [BORING_CHECK],
    ['Run', 'Cabinet', 'Door', 'Part ID', 'Model', 'Status',
      'Finished W', 'Finished H', 'Raw cut W', 'Raw cut L', 'Hinges per door',
      'Cup holes per door', 'Front hinge side', 'Hole number', 'Cup diameter',
      'K: edge to rim', 'Hinged edge to centre', 'X from rear left',
      'Y from bottom', 'From top', 'Checks'],
  ];
  for (const h of report.hingeSchedule) {
    const b = h.boring;
    const prefix: (string | number)[] = [
      b?.runName ?? '', h.cabinetName, h.doorLabel, b?.partId ?? '', h.modelName,
      b?.status === 'ready' ? 'CALCULATED' : b?.status === 'review' ? 'REVIEW' : 'MANUAL TEMPLATE',
      b?.finishedWidthMm ?? h.doorWidthMm, b?.finishedHeightMm ?? h.doorHeightMm,
      b?.rawWidthW ?? '', b?.rawLengthL ?? '', h.qty,
      b && b.status !== 'manual' ? b.holes.length : 'Not established',
      b?.frontHingeSide ?? '',
    ];
    if (b && b.status !== 'manual') {
      for (const hole of b.holes) {
        boringData.push([...prefix, hole.number, h.cupDiameterMm, h.cupSetbackMm,
          b.edgeToCentreMm ?? '', hole.xFromBackLeftMm, hole.yFromBottomMm,
          hole.yFromTopMm, b.notes.join(' | ')]);
      }
    } else {
      boringData.push([...prefix, '', '', '', '', '', '', '', b?.notes.join(' | ') ?? 'Verify template.']);
    }
  }
  const wsBoring = XLSX.utils.aoa_to_sheet(boringData);
  wsBoring['!cols'] = [24, 28, 27, 38, 30, 24, 14, 14, 13, 13, 16, 20, 17,
    14, 14, 16, 20, 18, 18, 15, 68].map(wch => ({ wch }));
  if (report.hingeSchedule.length) wsBoring['!autofilter'] = { ref: `A4:U${boringData.length}` };
  XLSX.utils.book_append_sheet(wb, wsBoring, 'Hinge Boring');

  // 6. Handle Drilling Coordinates & Finish Sheet
  const drillingData: (string | number)[][] = [
    ['Handle Schedule, Finish & Drilling Coordinates'],
    [
      'Cabinet',
      'Front',
      'Front W×H (mm)',
      'Handle Type',
      'Qty Handles',
      'CTC Hole Spacing (mm)',
      'Overall Length (mm)',
      'Finish',
      'Auto Recommended?',
      'Hole Coordinates (X from left, Y from bottom mm)',
      'Notes',
    ],
    ...report.handleDrillingSchedule.map((d) => [
      d.cabinetName,
      d.frontLabel,
      `${d.frontWidthMm} × ${d.frontHeightMm}`,
      d.handleType,
      d.handleCount,
      d.ctcMm,
      d.overallLengthMm,
      d.finishLabel,
      d.isAutoRecommendedFinish ? 'Yes (Auto matched)' : 'Custom finish',
      d.holes.length > 0
        ? d.holes.map((pt) => `(${pt.xFromLeftMm}, ${pt.yFromBottomMm})`).join('; ')
        : 'No handle holes',
      d.notes,
    ]),
  ];
  const wsDrilling = XLSX.utils.aoa_to_sheet(drillingData);
  wsDrilling['!cols'] = [
    { wch: 22 },
    { wch: 22 },
    { wch: 16 },
    { wch: 16 },
    { wch: 12 },
    { wch: 18 },
    { wch: 18 },
    { wch: 20 },
    { wch: 18 },
    { wch: 38 },
    { wch: 42 },
  ];
  XLSX.utils.book_append_sheet(wb, wsDrilling, 'Handle Drilling');

  // 7. Edging & Worktops Sheet
  const summaryData: (string | number)[][] = [
    ['Edging Summary (incl. waste)'],
    ['Edging Colour', 'Thickness (mm)', 'Net (m)', 'With Waste (m)'],
    ...report.edgingSummary.map((e) => [
      e.colorName,
      e.thickness,
      e.netMetres,
      e.withWasteMetres,
    ]),
  ];

  if (report.worktops.length > 0) {
    summaryData.push([]);
    summaryData.push(['Worktops & Stone Slabs']);
    summaryData.push(['Cabinet', 'Pattern', 'Profile', 'Dimensions (mm)', 'Measure']);
    for (const wt of report.worktops) {
      summaryData.push([
        wt.cabinetName,
        wt.patternName,
        wt.profileLabel,
        `${wt.length} × ${wt.width} × ${wt.thickness}`,
        wt.material === 'formica'
          ? `${wt.linearMetres.toFixed(2)} m`
          : `${wt.areaSqm.toFixed(2)} m²`,
      ]);
    }
  }

  if (report.worktopCutPlans && report.worktopCutPlans.length > 0) {
    summaryData.push([]);
    summaryData.push(['Kitchen Worktop Cut & Join Optimizer (3600 × 600–900 mm Stock Slabs)']);
    summaryData.push([
      'Run',
      'Pattern',
      'Total Span (mm)',
      'Stock Slab Size (mm)',
      'Slabs Req',
      'Waste %',
      'Piece Breakdown',
      'Join Offsets (mm)',
      'Offcuts (mm)',
    ]);
    for (const plan of report.worktopCutPlans) {
      summaryData.push([
        plan.runName,
        plan.patternName,
        plan.totalRunLengthMm,
        `${plan.stockSlabLengthMm} × ${plan.stockSlabWidthMm}`,
        plan.stockSlabsRequired,
        `${plan.wastePercent}%`,
        plan.pieces
          .map(
            (pc) =>
              `${pc.pieceLabel}: ${pc.lengthMm}×${pc.widthMm}mm${pc.cutoutNotes.length > 0 ? ` [${pc.cutoutNotes.join(', ')}]` : ''}`,
          )
          .join(' | '),
        plan.joinOffsetsMm.length > 0 ? plan.joinOffsetsMm.join(', ') : 'Single slab (no join)',
        plan.offcutsMm.length > 0 ? plan.offcutsMm.map((o) => `${o}mm`).join(', ') : 'None',
      ]);
    }
  }

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
  wsSummary['!cols'] = [
    { wch: 34 },
    { wch: 24 },
    { wch: 16 },
    { wch: 22 },
    { wch: 16 },
    { wch: 14 },
    { wch: 46 },
    { wch: 22 },
    { wch: 22 },
  ];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Edging & Worktops');

  // 8. Jointing, Assembly Instructions & Warnings Sheet
  const assemblyData: (string | number)[][] = [
    ['Smart Joining & Sheet-Split Manufacturing Details'],
    [
      'Assembly ID',
      'Component Role',
      'Total Span (mm)',
      'Piece Count',
      'Joint Offsets (mm)',
      'Jointing Method',
      'Hardware Required',
      'Jointing Instructions',
    ],
    ...report.jointSchedule.map((j) => [
      j.assemblyId,
      j.role,
      j.totalSpanMm,
      j.sections.length,
      j.jointPositionsMm.length > 0 ? j.jointPositionsMm.join(', ') : 'Single 1-piece',
      j.jointMethod,
      j.hardwareRequired,
      j.instructions,
    ]),
    [],
    ['Workshop & Site Assembly Sequence'],
    ...report.assemblyInstructions.map((step) => [step]),
  ];

  if (report.warnings.length > 0) {
    assemblyData.push([]);
    assemblyData.push(['Engineering & Hardware Safety Warnings']);
    assemblyData.push(['Severity', 'Cabinet', 'Category', 'Message', 'Recommendation']);
    for (const w of report.warnings) {
      assemblyData.push([
        w.severity.toUpperCase(),
        w.cabinetName,
        w.category.toUpperCase(),
        w.message,
        w.recommendation,
      ]);
    }
  }

  const wsAssembly = XLSX.utils.aoa_to_sheet(assemblyData);
  wsAssembly['!cols'] = [
    { wch: 26 },
    { wch: 20 },
    { wch: 16 },
    { wch: 14 },
    { wch: 20 },
    { wch: 32 },
    { wch: 34 },
    { wch: 52 },
  ];
  XLSX.utils.book_append_sheet(wb, wsAssembly, 'Assembly & Joints');

  return wb;
}

export function exportCuttingListExcel(
  project: Project,
  report: CuttingReport,
  unit: DisplayUnit = 'mm',
  extraProjects: Project[] = [],
  company?: CompanyProfile,
): void {
  const wb = buildCuttingListWorkbook(project, report, unit, extraProjects, company);
  const safeName = project.name.replace(/\s+/g, '_');
  XLSX.writeFile(wb, `${safeName}_Cutting_List.xlsx`);
}
