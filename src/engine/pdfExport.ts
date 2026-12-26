import { BORING_DATUM, BORING_CHECK, hingeBoringLines } from './hingeBoring';
import { jsPDF } from 'jspdf';
import {
  CompanyProfile,
  DisplayUnit,
  MaterialSheetGroup,
  Project,
  RoomRun,
} from '../types';
import { formatDim, formatDimValue, formatDimsPair } from '../utils/units';
import { CuttingReport } from './cuttingList';
import {
  WL_LEGEND_LINES,
  buildCommercialCuttingRows,
  formatGrainLabel,
} from './edgeBanding';

export function formatZAR(amount: number): string {
  return `R ${amount.toLocaleString('en-ZA', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function drawCompanyLogo(
  doc: jsPDF,
  logoDataUrl: string | null | undefined,
  x: number,
  y: number,
  w: number,
  h: number,
): boolean {
  if (!logoDataUrl || typeof logoDataUrl !== 'string') return false;
  const match = logoDataUrl.match(/^data:image\/(png|jpeg|jpg|webp);base64,/i);
  if (!match) return false;
  const ext = match[1].toUpperCase();
  const fmt = ext === 'JPG' ? 'JPEG' : ext === 'WEBP' ? 'WEBP' : 'PNG';
  try {
    doc.addImage(logoDataUrl, fmt, x, y, w, h);
    return true;
  } catch {
    return false;
  }
}

function formatCompanyContactLine(company?: CompanyProfile): string {
  if (!company) return '';
  return [company.phone, company.email, company.details]
    .map((s) => (s || '').trim())
    .filter(Boolean)
    .join('  ·  ');
}

export function export2DCanvasToPDF(
  canvas: HTMLCanvasElement,
  project: Project,
  run: RoomRun,
  viewLabel: string,
  unit: DisplayUnit = 'mm',
  company?: CompanyProfile,
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();

  const headerH = company ? 24 : 20;
  doc.setFillColor(8, 45, 91);
  doc.rect(0, 0, pageW, headerH, 'F');
  doc.setFillColor(243, 108, 11);
  doc.rect(0, headerH - 1.2, pageW, 1.2, 'F');
  const hasLogo = drawCompanyLogo(doc, company?.logoDataUrl, 10, 3, 18, 18);
  const textX = hasLogo ? 32 : 10;

  const brandName = company?.organisationName?.trim() || project.costing.businessName || 'CABINETORA';
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13);
  doc.text(`${brandName} · ${project.name}`, textX, 9);
  doc.setFontSize(8.5);
  doc.setTextColor(212, 212, 216);
  const clientInfo = [
    `Client: ${project.clientName || 'N/A'}${project.clientPhone ? ` (${project.clientPhone})` : ''}`,
    project.projectLocation ? `Site: ${project.projectLocation}` : '',
    `Run: ${run.name} (${formatDimsPair(run.wallWidth, run.wallHeight, unit)})`,
    `View: ${viewLabel}`,
  ]
    .filter(Boolean)
    .join('  |  ');
  doc.text(clientInfo, textX, 15);
  const contactLine = formatCompanyContactLine(company);
  if (contactLine) {
    doc.setFontSize(7.5);
    doc.setTextColor(245, 158, 11);
    doc.text(contactLine.slice(0, 120), textX, 20.5);
  }

  const imgData = canvas.toDataURL('image/png');
  const maxW = pageW - 20;
  const maxH = pageH - (headerH + 16);
  const ratio = Math.min(maxW / canvas.width, maxH / canvas.height);
  const drawW = canvas.width * ratio;
  const drawH = canvas.height * ratio;
  const offsetX = (pageW - drawW) / 2;
  doc.addImage(imgData, 'PNG', offsetX, headerH + 4, drawW, drawH);

  doc.setFontSize(8);
  doc.setTextColor(113, 113, 122);
  doc.text(
    `Generated on ${new Date().toLocaleDateString('en-ZA')} · Dimensions in ${unit}${company?.organisationName ? ` · ${company.organisationName}` : ''}`,
    10,
    pageH - 6,
  );

  doc.save(`${project.name.replace(/\s+/g, '_')}_${viewLabel.replace(/\s+/g, '_')}.pdf`);
}

export function buildCuttingAndOptimiserPDFDoc(
  project: Project,
  report: CuttingReport,
  sheetGroups: MaterialSheetGroup[],
  unit: DisplayUnit = 'mm',
  extraProjects: Project[] = [],
  company?: CompanyProfile,
): jsPDF {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  let y = 14;

  const projectNamesLabel =
    extraProjects.length > 0
      ? `${project.name} + ${extraProjects.map((p) => p.name).join(' + ')}`
      : project.name;

  const checkPage = (needed: number) => {
    if (y + needed > pageH - 14) {
      doc.addPage();
      y = 14;
    }
  };

  // Title & Company Branding Bar
  const headerH = company ? 29 : 22;
  doc.setFillColor(8, 45, 91);
  doc.rect(0, 0, pageW, headerH, 'F');
  doc.setFillColor(243, 108, 11);
  doc.rect(0, headerH - 1.2, pageW, 1.2, 'F');
  const hasLogo = drawCompanyLogo(doc, company?.logoDataUrl, 12, 4, 20, 20);
  const titleX = hasLogo ? 36 : 12;

  const orgName = company?.organisationName?.trim() || project.costing.businessName || 'CABINETORA';
  doc.setTextColor(243, 108, 11);
  doc.setFontSize(8.5);
  doc.text(orgName, titleX, 7.5);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13);
  doc.text('Commercial Cutting List & Sheet Nesting Report', titleX, 13.5);
  doc.setFontSize(8);
  doc.setTextColor(212, 212, 216);
  const metaLine = [
    projectNamesLabel,
    `Client: ${project.clientName || 'N/A'}${project.clientPhone ? ` (${project.clientPhone})` : ''}`,
    project.projectLocation ? `Site: ${project.projectLocation}` : '',
    `Sheet: ${formatDimsPair(project.sheetSettings.sheetLength, project.sheetSettings.sheetWidth, unit)} (Kerf ${formatDim(project.sheetSettings.sawKerf, unit)})`,
  ]
    .filter(Boolean)
    .join(' · ');
  doc.text(metaLine.slice(0, 110), titleX, 19.5);
  const contactLine = formatCompanyContactLine(company);
  if (contactLine) {
    doc.setFontSize(7.5);
    doc.setTextColor(161, 161, 170);
    doc.text(contactLine.slice(0, 115), titleX, 25);
  }
  y = headerH + 7;

  // Material groups cutting list (Commercial W/L format)
  for (const group of report.groupedByMaterial) {
    const finishLabel = group.parts[0]?.colorFinish ?? 'Peen';
    const commercialRows = buildCommercialCuttingRows(group.parts);

    checkPage(24);
    doc.setFillColor(244, 244, 245);
    doc.rect(12, y, pageW - 24, 8, 'F');
    doc.setTextColor(24, 24, 27);
    doc.setFontSize(9.5);
    doc.text(
      `${group.thickness}mm ${group.boardMaterialLabel} · ${group.colorName} (${group.colorCode}, ${finishLabel}) — ${group.parts.reduce((acc, p) => acc + p.qty, 0)} parts`,
      14,
      y + 5.5,
    );
    y += 11;

    // Commercial Column headers
    doc.setFontSize(7.5);
    doc.setTextColor(95, 95, 105);
    doc.text('Part name', 14, y);
    doc.text('Qty', 64, y);
    doc.text(`W (${unit})`, 74, y);
    doc.text(`L (${unit})`, 91, y);
    doc.text('Edge', 109, y);
    doc.text('Thickness', 129, y);
    doc.text('Grain', 150, y);
    doc.text('Back Method', 173, y);
    y += 2;
    doc.setDrawColor(220, 220, 225);
    doc.line(12, y, pageW - 12, y);
    y += 4;

    for (const row of commercialRows) {
      checkPage(row.grooveSpec?.enabled ? 10 : 6);
      doc.setFontSize(8);
      doc.setTextColor(30, 30, 35);
      doc.text(row.partName.slice(0, 26), 14, y);
      doc.text(String(row.qty), 64, y);
      doc.text(formatDimValue(row.widthW, unit), 74, y);
      doc.text(formatDimValue(row.lengthL, unit), 91, y);
      doc.text(row.wlNotation, 109, y);
      doc.text(row.edgeThicknessLabel, 129, y);
      doc.text(row.grainLabel, 150, y);
      doc.text(
        row.backMethod === 'nailed' ? 'Nailed' : row.backMethod === 'grooved' ? 'Grooved' : '—',
        173,
        y,
      );
      y += 4.6;
      if (row.grooveSpec?.enabled) {
        doc.setFontSize(6.8);
        doc.setTextColor(13, 148, 136);
        doc.text(`   ↳ ${row.grooveSpec.description}`, 14, y);
        y += 4.2;
      }
    }
    y += 4;
  }

  // W/L Edge-Banding Legend
  checkPage(26);
  doc.setFillColor(250, 250, 249);
  doc.setDrawColor(220, 220, 225);
  doc.rect(12, y, pageW - 24, 19, 'FD');
  doc.setFontSize(8.5);
  doc.setTextColor(24, 24, 27);
  doc.text('W/L Edge-Banding Legend', 15, y + 5);
  doc.setFontSize(7.5);
  doc.setTextColor(82, 82, 91);
  doc.text(WL_LEGEND_LINES.join('   ·   '), 15, y + 10.5);
  doc.text(
    'Vertical parts: W = horizontal face width, L = vertical height  |  Horizontal parts: W = front-to-back, L = left-to-right',
    15,
    y + 15.5,
  );
  y += 24;

  // Edging summary
  if (report.edgingSummary.length > 0) {
    checkPage(24);
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Edging Summary', 12, y);
    y += 5.5;
    doc.setFontSize(8.5);
    for (const e of report.edgingSummary) {
      checkPage(5.5);
      doc.text(
        `• ${e.colorName} (${e.thickness} mm): ${e.netMetres.toFixed(2)} m net / ${e.withWasteMetres.toFixed(1)} m incl. waste`,
        14,
        y,
      );
      y += 5;
    }
    y += 4;
  }

  // Worktops & Stone Tops summary
  if (report.worktops.length > 0) {
    checkPage(24);
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Countertops, Formica & Stone Worktops', 12, y);
    y += 5.5;
    doc.setFontSize(8.5);
    for (const wt of report.worktops) {
      checkPage(5.5);
      const qtyStr =
        wt.material === 'formica'
          ? `${wt.linearMetres.toFixed(2)} m`
          : `${wt.areaSqm.toFixed(2)} m²`;
      doc.text(
        `• ${wt.cabinetName}: ${wt.patternName} (${wt.profileLabel}) — ${formatDimValue(wt.length, unit)} × ${formatDimValue(wt.width, unit)} × ${wt.thickness}mm (${qtyStr})`,
        14,
        y,
      );
      y += 5;
    }
    y += 4;
  }

  // Kitchen Worktop Cut & Join Optimizer (3600 x 600..900 mm)
  if (report.worktopCutPlans && report.worktopCutPlans.length > 0) {
    checkPage(26);
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Kitchen Worktop Cut & Join Optimizer (3600 × 600–900 mm Stock Slabs)', 12, y);
    y += 5.5;
    for (const plan of report.worktopCutPlans) {
      checkPage(16);
      doc.setFontSize(8.5);
      doc.setTextColor(30, 30, 35);
      doc.text(
        `• ${plan.runName} (${plan.patternName}): Span ${formatDimValue(plan.totalRunLengthMm, unit)} on ${plan.stockSlabsRequired}× ${plan.stockSlabLengthMm}×${plan.stockSlabWidthMm}mm slab(s) · Waste ${plan.wastePercent}%`,
        14,
        y,
      );
      y += 4.6;
      doc.setFontSize(7.4);
      doc.setTextColor(82, 82, 91);
      const piecesLine = plan.pieces
        .map(
          (pc) =>
            `${pc.pieceLabel} (${pc.lengthMm}×${pc.widthMm}mm${pc.cutoutNotes.length > 0 ? ` [${pc.cutoutNotes.join(', ')}]` : ''})`,
        )
        .join(' | ');
      const pieceLines = doc.splitTextToSize(`  Cuts: ${piecesLine}`, pageW - 28);
      doc.text(pieceLines, 16, y);
      y += pieceLines.length * 3.8 + 0.8;
      doc.text(
        `  Joins: ${plan.joinOffsetsMm.length > 0 ? `${plan.joinOffsetsMm.map((j) => `${j}mm`).join(', ')}` : 'Single piece (no join)'} · Offcuts: ${plan.offcutsMm.length > 0 ? plan.offcutsMm.map((o) => `${o}mm`).join(', ') : 'None'}`,
        16,
        y,
      );
      y += 4.6;
    }
    y += 3;
  }

  // Timber Summary (Plinth Timber / Structural Cleat Timber)
  if (report.timberSummary.length > 0) {
    checkPage(20);
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Timber Stock Summary (Plinth & Structural Cleats)', 12, y);
    y += 5.5;
    doc.setFontSize(8.5);
    for (const t of report.timberSummary) {
      checkPage(5.5);
      doc.text(
        `• ${t.category} (${t.sectionLabel}): ${t.linearMetres.toFixed(2)} m net (${t.stockLengthsNeeded3m} × 3.0m lengths)`,
        14,
        y,
      );
      y += 5;
    }
    y += 4;
  }

  // Plinth Box Cutting List
  if (report.plinthSchedule.length > 0) {
    checkPage(22);
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Plinth Box Schedule', 12, y);
    y += 5.5;
    doc.setFontSize(7.5);
    for (const row of report.plinthSchedule) {
      checkPage(9);
      doc.setTextColor(30, 30, 35);
      doc.text(
        `• ${row.cabinetName} — ${row.partName}: ${row.qty}× (${formatDimValue(row.length, unit)}L × ${formatDimValue(row.width, unit)}W × ${row.thickness}mm, ${row.material}, Edging: ${row.edging}${row.assemblyId ? `, ${row.assemblyId}` : ''})`,
        14,
        y,
      );
      y += 4.2;
      doc.setFontSize(6.8);
      doc.setTextColor(95, 95, 105);
      doc.text(`  ↳ ${row.fixingInstructions.slice(0, 108)}`, 16, y);
      y += 4;
      doc.setFontSize(7.5);
    }
    y += 3;
  }

  // Cleat Cutting List
  if (report.cleatSchedule.length > 0) {
    checkPage(22);
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Structural Cleats Schedule', 12, y);
    y += 5.5;
    doc.setFontSize(7.5);
    for (const row of report.cleatSchedule) {
      checkPage(8.5);
      doc.setTextColor(30, 30, 35);
      doc.text(
        `• ${row.cabinetName} — ${row.partName} [${row.profileLabel}]: ${row.qty}× (${formatDimValue(row.length, unit)}L × ${formatDimValue(row.width, unit)}W × ${row.thickness}mm, ${row.material}, Screws: ${row.screwCount})`,
        14,
        y,
      );
      y += 4.2;
      doc.setFontSize(6.8);
      doc.setTextColor(95, 95, 105);
      doc.text(`  ↳ ${row.fixingInstructions.slice(0, 108)}`, 16, y);
      y += 4;
      doc.setFontSize(7.5);
    }
    y += 3;
  }

  // HARDWARE REQUIRED Schedule
  const hwRows = report.hardware.detailedSchedule ?? [];
  if (hwRows.length > 0) {
    checkPage(24);
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text('HARDWARE REQUIRED Schedule', 12, y);
    y += 5.5;
    doc.setFontSize(7.5);
    doc.setTextColor(95, 95, 105);
    doc.text('Hardware Item & Specification', 14, y);
    doc.text('Calc', 132, y);
    doc.text('Eff Qty', 148, y);
    doc.text('Unit', 165, y);
    doc.text('Line Total', 178, y);
    y += 2;
    doc.setDrawColor(220, 220, 225);
    doc.line(12, y, pageW - 12, y);
    y += 4;

    for (const h of hwRows) {
      checkPage(6);
      doc.setFontSize(7.6);
      doc.setTextColor(30, 30, 35);
      const label = `${h.name.slice(0, 34)} (${h.specification.slice(0, 32)})${h.isOverridden ? ' *OVR' : ''}`;
      doc.text(label, 14, y);
      doc.text(String(h.calculatedQty), 132, y);
      doc.text(String(h.effectiveQty), 148, y);
      doc.text(h.unit, 165, y);
      doc.text(formatZAR(h.totalCost), 178, y);
      y += 4.6;
    }
    y += 4;
  }

  // Handle Drilling Coordinates & Finish
  if (report.handleDrillingSchedule.length > 0) {
    checkPage(20);
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Handle Schedule, Finish & Drilling Coordinates', 12, y);
    y += 5.5;
    doc.setFontSize(7.4);
    for (const d of report.handleDrillingSchedule) {
      checkPage(6);
      doc.setTextColor(30, 30, 35);
      const pts = d.holes.length > 0
        ? d.holes.map((pt) => `(${pt.xFromLeftMm},${pt.yFromBottomMm})`).join(' ')
        : 'none';
      doc.text(
        `• ${d.cabinetName} · ${d.frontLabel}: ${d.handleCount}× ${d.handleType} [${d.ctcMm} CTC / ${d.overallLengthMm}mm OA] · ${d.finishLabel}${d.isAutoRecommendedFinish ? ' (Auto)' : ''} · Holes(L,B): ${pts}`,
        14,
        y,
      );
      y += 4.6;
    }
    y += 3;
  }

  // Hinge Specifications & Cup Positions
  if (report.hingeSchedule.length > 0) {
    checkPage(24);
    doc.setFontSize(11);
    doc.setTextColor(24, 24, 27);
    doc.text('Door Hinge Boring Schedule', 12, y);
    y += 6;
    const boringParagraph = (text: string, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.setFontSize(8);
      doc.setTextColor(30, 30, 35);
      for (const line of doc.splitTextToSize(text, pageW - 28) as string[]) {
        checkPage(5);
        doc.text(line, 14, y);
        y += 4.2;
      }
    };
    boringParagraph(BORING_DATUM);
    boringParagraph(BORING_CHECK);
    for (const h of report.hingeSchedule) {
      checkPage(20);
      y += 2;
      boringParagraph(`${h.boring?.runName ?? ''} / ${h.cabinetName} / ${h.doorLabel}`, true);
      boringParagraph(`${h.qty} x ${h.modelName}; plate: ${h.mountingPlateSpec}`);
      for (const line of hingeBoringLines(h)) boringParagraph(line);
      y += 2;
    }
    doc.setFont('helvetica', 'normal');
    y += 3;
  }

  // Drawer Runner Specifications & Exact Clearances
  if (report.runnerSchedule.length > 0) {
    checkPage(20);
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Drawer Runner Specifications, Sizes & Clearances', 12, y);
    y += 5.5;
    doc.setFontSize(7.4);
    for (const r of report.runnerSchedule) {
      checkPage(6);
      doc.setTextColor(30, 30, 35);
      doc.text(
        `• ${r.cabinetName} · ${r.drawerLabel}: ${r.qtyPairs} pair(s) ${r.modelName} [${r.softClose ? 'Soft-Close' : 'Standard'}] (${r.runnerLengthMm}mm; Rec ${r.recommendedLengthMm}mm in ${r.usableInnerDepthMm}mm depth) · Box ${r.boxWidthMm}×${r.boxDepthMm}mm · ${r.sideClearanceMm}mm/side`,
        14,
        y,
      );
      y += 4.6;
    }
    y += 3;
  }

  // Screws, Drill/Driver Bits & Sticker Screw Covers
  if (
    (report.hardware.screwsBreakdown?.length ?? 0) > 0 ||
    (report.hardware.bitsBreakdown?.length ?? 0) > 0 ||
    (report.hardware.stickerCoversBreakdown?.length ?? 0) > 0
  ) {
    checkPage(24);
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Fasteners: Required Screws, Drill/Driver Bits & Sticker Screw Covers', 12, y);
    y += 5.5;
    doc.setFontSize(7.4);
    for (const sc of report.hardware.screwsBreakdown ?? []) {
      checkPage(5);
      doc.setTextColor(30, 30, 35);
      doc.text(`• Screw: ${sc.name} (${sc.size}) — ${sc.qty} pcs · ${sc.purpose}`, 14, y);
      y += 4.4;
    }
    for (const bit of report.hardware.bitsBreakdown ?? []) {
      checkPage(5);
      doc.setTextColor(30, 30, 35);
      doc.text(`• Bit: ${bit.name} [${bit.bitType}] — ${bit.qty} pcs · ${bit.purpose}`, 14, y);
      y += 4.4;
    }
    for (const cov of report.hardware.stickerCoversBreakdown ?? []) {
      checkPage(5);
      doc.setTextColor(30, 30, 35);
      doc.text(
        `• Sticker Cover (${cov.diameterMm}mm): ${cov.colorName} — ${cov.qty} caps (${cov.sheetsNeeded} sheets) · ${cov.purpose}`,
        14,
        y,
      );
      y += 4.4;
    }
    y += 3;
  }

  // Smart Joining Details
  if (report.jointSchedule.length > 0) {
    checkPage(20);
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Smart Component Joining & Split Seams', 12, y);
    y += 5.5;
    doc.setFontSize(7.4);
    for (const j of report.jointSchedule) {
      checkPage(9);
      doc.setTextColor(30, 30, 35);
      doc.text(
        `• ${j.assemblyId} (${j.role}, ${j.totalSpanMm}mm span, ${j.sections.length} pc${j.sections.length === 1 ? '' : 's'}): ${j.jointMethod} · ${j.hardwareRequired}`,
        14,
        y,
      );
      y += 4.2;
      doc.setTextColor(95, 95, 105);
      doc.text(`  ↳ ${j.instructions.slice(0, 108)}`, 16, y);
      y += 4.2;
    }
    y += 3;
  }

  // Assembly Instructions & Safety Warnings
  if (report.assemblyInstructions.length > 0 || report.warnings.length > 0) {
    checkPage(22);
    doc.setFontSize(10.5);
    doc.setTextColor(24, 24, 27);
    doc.text('Assembly Sequence & Engineering Warnings', 12, y);
    y += 5.5;
    doc.setFontSize(7.4);
    for (const step of report.assemblyInstructions) {
      checkPage(6);
      doc.setTextColor(39, 39, 42);
      const lines = doc.splitTextToSize(step, pageW - 28);
      doc.text(lines, 14, y);
      y += lines.length * 3.9 + 1;
    }
    for (const w of report.warnings) {
      checkPage(8);
      doc.setTextColor(w.severity === 'error' ? 185 : 180, w.severity === 'error' ? 28 : 83, 9);
      const lines = doc.splitTextToSize(
        `[${w.severity.toUpperCase()} · ${w.cabinetName}] ${w.message} — ${w.recommendation}`,
        pageW - 28,
      );
      doc.text(lines, 14, y);
      y += lines.length * 3.9 + 1.5;
    }
    y += 3;
  }

  // Sheet diagrams with preserved physical edge highlights + rear groove channels
  if (sheetGroups.length > 0) {
    checkPage(16);
    doc.setFontSize(8.5);
    doc.setTextColor(180, 83, 9);
    doc.text(
      'Nested Sheets: Amber border = PVC edge banding (preserved under 90° rotation) · Dashed teal = Masonite rear groove · ↻ = rotated 90°',
      12,
      y,
    );
    y += 6;
  }

  for (const sg of sheetGroups) {
    for (const sheet of sg.sheets) {
      checkPage(95);
      doc.setFontSize(9.5);
      doc.setTextColor(24, 24, 27);
      doc.text(
        `${sg.thickness}mm ${sg.boardMaterialLabel} · ${sg.colorName} — Sheet ${sheet.index} of ${sg.sheets.length} (Waste: ${sheet.wastePercent}%${(sheet.oversizedCount ?? 0) > 0 ? ` · ${sheet.oversizedCount} oversized` : ''})`,
        12,
        y,
      );
      y += 4;

      const drawW = pageW - 24;
      const scale = drawW / sheet.sheetLength;
      const drawH = sheet.sheetWidth * scale;

      doc.setFillColor(248, 248, 246);
      doc.setDrawColor(80, 80, 90);
      doc.setLineWidth(0.25);
      doc.rect(12, y, drawW, drawH, 'FD');

      for (const part of sheet.parts) {
        const px = 12 + part.x * scale;
        const py = y + part.y * scale;
        const pw = part.w * scale;
        const ph = part.h * scale;
        doc.setFillColor(235, 224, 200);
        doc.setDrawColor(120, 95, 60);
        doc.setLineWidth(0.2);
        doc.rect(px, py, pw, ph, 'FD');

        // Draw banded physical sides cleanly in amber
        const er = part.edgeRect;
        if (er && (er.top || er.bottom || er.left || er.right)) {
          doc.setDrawColor(217, 119, 6);
          doc.setLineWidth(0.85);
          if (er.top) doc.line(px, py + 0.35, px + pw, py + 0.35);
          if (er.bottom) doc.line(px, py + ph - 0.35, px + pw, py + ph - 0.35);
          if (er.left) doc.line(px + 0.35, py, px + 0.35, py + ph);
          if (er.right) doc.line(px + pw - 0.35, py, px + pw - 0.35, py + ph);
          doc.setLineWidth(0.2);
        }

        // Draw rear Masonite groove channel clearly in dashed teal
        const gr = part.grooveRect;
        if (gr) {
          const insetMm = gr.setback * scale;
          const chanMm = Math.max(0.45, gr.width * scale);
          doc.setDrawColor(13, 148, 136);
          doc.setFillColor(204, 251, 241);
          doc.setLineWidth(0.35);
          doc.setLineDashPattern([1.4, 0.9], 0);
          if (gr.side === 'top') {
            doc.rect(px, py + insetMm, pw, chanMm, 'F');
            doc.line(px, py + insetMm + chanMm / 2, px + pw, py + insetMm + chanMm / 2);
          } else if (gr.side === 'bottom') {
            doc.rect(px, py + ph - insetMm - chanMm, pw, chanMm, 'F');
            doc.line(px, py + ph - insetMm - chanMm / 2, px + pw, py + ph - insetMm - chanMm / 2);
          } else if (gr.side === 'left') {
            doc.rect(px + insetMm, py, chanMm, ph, 'F');
            doc.line(px + insetMm + chanMm / 2, py, px + insetMm + chanMm / 2, py + ph);
          } else {
            doc.rect(px + pw - insetMm - chanMm, py, chanMm, ph, 'F');
            doc.line(px + pw - insetMm - chanMm / 2, py, px + pw - insetMm - chanMm / 2, py + ph);
          }
          doc.setLineDashPattern([], 0);
          doc.setLineWidth(0.2);
        }

        if (pw > 18 && ph > 8) {
          doc.setFontSize(5.5);
          doc.setTextColor(30, 30, 30);
          const sw = part.sheetWidthW ?? part.h;
          const sl = part.sheetLengthL ?? part.w;
          doc.text(
            `${part.label.slice(0, 14)}${part.rotated ? ' ↻' : ''}`,
            px + 1.5,
            py + 3.6,
          );
          if (ph > 12) {
            doc.text(
              `${formatDimValue(sw, unit)}W×${formatDimValue(sl, unit)}L · ${part.sheetWLNotation ?? ''}`,
              px + 1.5,
              py + 6.8,
            );
          }
          if (ph > 16) {
            doc.setTextColor(95, 95, 105);
            doc.text(
              `Grain: ${formatGrainLabel(part.grain ?? 'none')}`,
              px + 1.5,
              py + 9.8,
            );
          }
        }
      }
      y += drawH + 9;
    }
  }

  return doc;
}

export function exportCuttingAndOptimiserPDF(
  project: Project,
  report: CuttingReport,
  sheetGroups: MaterialSheetGroup[],
  unit: DisplayUnit = 'mm',
  extraProjects: Project[] = [],
  company?: CompanyProfile,
) {
  const doc = buildCuttingAndOptimiserPDFDoc(
    project,
    report,
    sheetGroups,
    unit,
    extraProjects,
    company,
  );
  doc.save(`${project.name.replace(/\s+/g, '_')}_Cutting_Sheet_Layout.pdf`);
}

export interface QuoteTotals {
  sheetCount: number;
  boardCost: number;
  edgingCost: number;
  worktopCost?: number;
  hardwareCost: number;
  labourAndDelivery: number;
  subtotalCost: number;
  markupAmount: number;
  beforeVat: number;
  vatAmount: number;
  grandTotal: number;
}

export function exportQuotePDF(
  project: Project,
  report: CuttingReport,
  sheetGroups: MaterialSheetGroup[],
  totals: QuoteTotals,
  unit: DisplayUnit = 'mm',
  extraProjects: Project[] = [],
  company?: CompanyProfile,
) {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  let y = 16;

  const includedProjects = [project, ...extraProjects.filter((ep) => ep.id !== project.id)];
  const projectLabel = includedProjects.map((p) => p.name).join(' + ');

  const headerH = company ? 34 : 28;
  doc.setFillColor(8, 45, 91);
  doc.rect(0, 0, pageW, headerH, 'F');
  doc.setFillColor(243, 108, 11);
  doc.rect(0, headerH - 1.2, pageW, 1.2, 'F');
  const hasLogo = drawCompanyLogo(doc, company?.logoDataUrl, 14, 5, 22, 22);
  const textX = hasLogo ? 40 : 14;
  const orgName =
    company?.organisationName?.trim() || project.costing.businessName || 'CABINETORA';

  doc.setTextColor(243, 108, 11);
  doc.setFontSize(10);
  doc.text(orgName, textX, 10);
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(16);
  doc.text('INTERNAL COSTING', textX, 19);
  const contactLine = formatCompanyContactLine(company);
  if (contactLine) {
    doc.setFontSize(7.8);
    doc.setTextColor(212, 212, 216);
    doc.text(contactLine.slice(0, 95), textX, 26.5);
  }
  doc.setFontSize(9);
  doc.setTextColor(212, 212, 216);
  doc.text(`Date: ${new Date().toLocaleDateString('en-ZA')}`, pageW - 55, 12);
  doc.text(`Valid: ${project.costing.quoteValidityDays} days`, pageW - 55, 18);

  y = headerH + 10;
  doc.setTextColor(24, 24, 27);
  doc.setFontSize(11);
  doc.text(`Project: ${projectLabel}`, 14, y);
  y += 6;
  doc.setFontSize(9.5);
  doc.setTextColor(82, 82, 91);
  const clientLine = [
    `Client: ${project.clientName || 'Valued Client'}`,
    project.clientPhone ? `Tel: ${project.clientPhone}` : '',
    project.clientEmail ? `Email: ${project.clientEmail}` : '',
  ]
    .filter(Boolean)
    .join('  ·  ');
  doc.text(clientLine, 14, y);
  y += 5;
  if (project.projectLocation) {
    doc.text(`Location / Site: ${project.projectLocation}`, 14, y);
    y += 5;
  }
  if (project.notes) {
    const lines = doc.splitTextToSize(`Notes: ${project.notes}`, pageW - 28);
    doc.text(lines, 14, y);
    y += lines.length * 4.5 + 3;
  } else {
    y += 4;
  }

  // Scope of units across included project(s)
  doc.setFontSize(10.5);
  doc.setTextColor(24, 24, 27);
  doc.text('Included Units & Rooms', 14, y);
  y += 6;
  doc.setFontSize(9);
  for (const p of includedProjects) {
    for (const run of p.runs) {
      const prefix = includedProjects.length > 1 ? `[${p.name}] ` : '';
      doc.text(
        `• ${prefix}${run.name}: ${run.cabinets.length} unit(s) along ${formatDimsPair(run.wallWidth, run.wallHeight, unit)} wall`,
        16,
        y,
      );
      y += 5;
    }
  }
  if (report.worktopCutPlans && report.worktopCutPlans.length > 0) {
    const slabsTotal = report.worktopCutPlans.reduce((a, b) => a + b.stockSlabsRequired, 0);
    doc.setFontSize(8.2);
    doc.setTextColor(82, 82, 91);
    doc.text(
      `• Worktop Cut Optimization: ${slabsTotal} stock slab(s) (${report.worktopCutPlans.map((p) => `${p.stockSlabLengthMm}×${p.stockSlabWidthMm}mm`).join(', ')})`,
      16,
      y,
    );
    y += 5;
  }
  y += 5;

  // Cost Breakdown Table
  doc.setFillColor(244, 244, 245);
  doc.rect(14, y, pageW - 28, 8, 'F');
  doc.setFontSize(9.5);
  doc.setTextColor(24, 24, 27);
  doc.text('Description', 16, y + 5.5);
  doc.text('Amount (ZAR)', pageW - 52, y + 5.5);
  y += 12;

  const rows: [string, string][] = [
    [
      `Boards & Melamine Sheets (${totals.sheetCount} sheets across ${sheetGroups.length} finishes)`,
      formatZAR(totals.boardCost),
    ],
    [
      `ABS / PVC Edge Banding (${report.edgingSummary.reduce((a, e) => a + e.withWasteMetres, 0).toFixed(1)} m incl. waste)`,
      formatZAR(totals.edgingCost),
    ],
    ...(report.worktops.length > 0 || (totals.worktopCost ?? 0) > 0
      ? [
          [
            `Countertops & Stone Worktops (${report.worktops.length} slab${report.worktops.length === 1 ? '' : 's'})`,
            formatZAR(totals.worktopCost ?? 0),
          ] as [string, string],
        ]
      : []),
    [
      `Hardware (Hinges, Runners, Handles${report.hardware.pushLatches > 0 ? ', Push Latches' : ''} & Rails)`,
      formatZAR(totals.hardwareCost),
    ],
    ['Fabrication Labour & Site Delivery / Installation', formatZAR(totals.labourAndDelivery)],
    [`Studio Margin (${project.costing.markupPercent}%)`, formatZAR(totals.markupAmount)],
  ];

  doc.setFontSize(9.5);
  for (const [label, val] of rows) {
    doc.setTextColor(39, 39, 42);
    doc.text(label, 16, y);
    doc.text(val, pageW - 52, y);
    doc.setDrawColor(228, 228, 231);
    doc.line(14, y + 2, pageW - 14, y + 2);
    y += 8;
  }

  y += 4;
  doc.setFontSize(10);
  doc.text('Subtotal (Excl. VAT)', 16, y);
  doc.text(formatZAR(totals.beforeVat), pageW - 52, y);
  y += 7;

  if (project.costing.includeVat) {
    doc.text(`VAT (${project.costing.vatPercent}%)`, 16, y);
    doc.text(formatZAR(totals.vatAmount), pageW - 52, y);
    y += 8;
  }

  doc.setFillColor(24, 24, 27);
  doc.rect(14, y, pageW - 28, 11, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(12);
  doc.text('TOTAL QUOTED (ZAR)', 18, y + 7.5);
  doc.text(formatZAR(totals.grandTotal), pageW - 52, y + 7.5);

  doc.setFontSize(8);
  doc.setTextColor(113, 113, 122);
  doc.text(
    'Note: Melamine hex previews are approximate. Final board selection must be confirmed against physical PG Bison samples.',
    14,
    284,
  );

  doc.save(`${project.name.replace(/\s+/g, '_')}_Internal_Costing_ZAR.pdf`);
}
