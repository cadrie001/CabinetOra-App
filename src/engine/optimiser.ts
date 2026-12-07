import {
  CuttingPart,
  MaterialSheetGroup,
  OptimisedSheet,
  PlacedPart,
  SheetSettings,
} from '../types';
import { CuttingReport } from './cuttingList';
import {
  resolveNestedGrooveRect,
  resolvePhysicalEdges,
  transformNestedOrientation,
} from './edgeBanding';

interface FreeRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function buildPlacedPart(
  part: CuttingPart,
  x: number,
  y: number,
  w: number,
  h: number,
  rotated: boolean,
  oversized: boolean,
): PlacedPart {
  const resolved = resolvePhysicalEdges(
    part.edging,
    part.orientation,
    part.verticalFaceAxis,
    part.swapWL,
  );
  const transform = transformNestedOrientation(
    part.widthW,
    part.lengthL,
    resolved,
    rotated,
  );
  const edgingSummary = resolved.isUnbanded
    ? '0W 0L · None'
    : `${transform.sheetWLNotation} · ${resolved.thicknessLabel}`;
  const grooveRect = resolveNestedGrooveRect(part.grooveSpec, rotated);

  return {
    partId: part.id,
    label: part.name,
    cabinetName: part.cabinetName,
    x,
    y,
    w,
    h,
    rotated,
    oversized,
    colorHex: part.colorHex,
    edgingSummary,
    origWidthW: transform.origWidthW,
    origLengthL: transform.origLengthL,
    origWLNotation: transform.origWLNotation,
    sheetWidthW: transform.sheetWidthW,
    sheetLengthL: transform.sheetLengthL,
    sheetWLNotation: transform.sheetWLNotation,
    grain: part.grain,
    physicalEdgeLabels: transform.bandedPhysicalLabels,
    edgeRect: transform.edgeRect,
    backMethod: part.backMethod,
    ...(grooveRect ? { grooveRect } : {}),
  };
}

function packMaterialGroup(
  parts: CuttingPart[],
  settings: SheetSettings,
): OptimisedSheet[] {
  const sheetL = Math.max(600, settings.sheetLength);
  const sheetW = Math.max(400, settings.sheetWidth);
  const trim = Math.max(0, settings.trimMargin);
  const kerf = Math.max(0, settings.sawKerf);

  const usableL = Math.max(100, sheetL - 2 * trim);
  const usableW = Math.max(100, sheetW - 2 * trim);

  // Expand quantities and orient parts to sheet grain (grain on stock board runs along sheetLength)
  const items: {
    part: CuttingPart;
    w: number;
    h: number;
    baseRotated: boolean;
    canRotate: boolean;
  }[] = [];
  for (const p of parts) {
    for (let q = 0; q < p.qty; q++) {
      if (p.grain === 'cross') {
        // Cross / Width (W) grain: grain runs along p.widthW -> rotate 90 deg so p.widthW aligns with sheetLength
        items.push({
          part: p,
          w: p.widthW,
          h: p.lengthL,
          baseRotated: true,
          canRotate: false,
        });
      } else {
        // Lengthwise (L) grain or No grain: default rect horizontal axis w = lengthL, vertical axis h = widthW
        items.push({
          part: p,
          w: p.lengthL,
          h: p.widthW,
          baseRotated: false,
          canRotate: p.grain === 'none',
        });
      }
    }
  }

  items.sort((a, b) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h);

  const sheets: {
    freeRects: FreeRect[];
    placed: PlacedPart[];
    usedArea: number;
    oversizedCount: number;
  }[] = [];

  const openNewSheet = () => {
    sheets.push({
      freeRects: [{ x: trim, y: trim, w: usableL, h: usableW }],
      placed: [],
      usedArea: 0,
      oversizedCount: 0,
    });
    return sheets[sheets.length - 1];
  };

  const splitFreeRect = (
    rects: FreeRect[],
    rectIdx: number,
    pw: number,
    ph: number,
  ) => {
    const r = rects[rectIdx];
    rects.splice(rectIdx, 1);

    const remRight = r.w - pw - kerf;
    const remTop = r.h - ph - kerf;

    // Guillotine split choosing longer leftover strip for better yield
    if (remRight > 0 && remTop > 0) {
      if (r.w * remTop >= remRight * r.h) {
        // Horizontal guillotine cut
        rects.push({ x: r.x + pw + kerf, y: r.y, w: remRight, h: ph });
        rects.push({ x: r.x, y: r.y + ph + kerf, w: r.w, h: remTop });
      } else {
        // Vertical guillotine cut
        rects.push({ x: r.x + pw + kerf, y: r.y, w: remRight, h: r.h });
        rects.push({ x: r.x, y: r.y + ph + kerf, w: pw, h: remTop });
      }
    } else if (remRight > 0) {
      rects.push({ x: r.x + pw + kerf, y: r.y, w: remRight, h: r.h });
    } else if (remTop > 0) {
      rects.push({ x: r.x, y: r.y + ph + kerf, w: r.w, h: remTop });
    }
  };

  for (const item of items) {
    let placed = false;

    for (const sheet of sheets) {
      let bestIdx = -1;
      let bestScore = Infinity;
      let bestRotated = item.baseRotated;
      let bestW = item.w;
      let bestH = item.h;

      for (let i = 0; i < sheet.freeRects.length; i++) {
        const r = sheet.freeRects[i];
        // Normal orientation
        if (item.w <= r.w && item.h <= r.h) {
          const score = Math.min(r.w - item.w, r.h - item.h);
          if (score < bestScore) {
            bestScore = score;
            bestIdx = i;
            bestRotated = item.baseRotated;
            bestW = item.w;
            bestH = item.h;
          }
        }
        // Rotated 90 deg (only if grain is unlocked / 'none')
        if (item.canRotate && item.h <= r.w && item.w <= r.h) {
          const score = Math.min(r.w - item.h, r.h - item.w);
          if (score < bestScore) {
            bestScore = score;
            bestIdx = i;
            bestRotated = !item.baseRotated;
            bestW = item.h;
            bestH = item.w;
          }
        }
      }

      if (bestIdx >= 0) {
        const rect = sheet.freeRects[bestIdx];
        sheet.placed.push(
          buildPlacedPart(item.part, rect.x, rect.y, bestW, bestH, bestRotated, false),
        );
        sheet.usedArea += bestW * bestH;
        splitFreeRect(sheet.freeRects, bestIdx, bestW, bestH);
        placed = true;
        break;
      }
    }

    if (!placed) {
      const sheet = openNewSheet();
      const r = sheet.freeRects[0];
      let useW = item.w;
      let useH = item.h;
      let rotated = item.baseRotated;
      if ((useW > r.w || useH > r.h) && item.canRotate && item.h <= r.w && item.w <= r.h) {
        useW = item.h;
        useH = item.w;
        rotated = !item.baseRotated;
      }
      const isOversized = useW > r.w || useH > r.h;
      const drawW = Math.min(r.w, useW);
      const drawH = Math.min(r.h, useH);
      if (isOversized) sheet.oversizedCount += 1;
      sheet.placed.push(
        buildPlacedPart(item.part, r.x, r.y, drawW, drawH, rotated, isOversized),
      );
      sheet.usedArea += drawW * drawH;
      splitFreeRect(sheet.freeRects, 0, drawW, drawH);
    }
  }

  const sheetArea = sheetL * sheetW;
  return sheets.map((s, idx) => {
    const wastePercent = Math.max(
      0,
      Math.round(((sheetArea - s.usedArea) / sheetArea) * 1000) / 10,
    );
    return {
      index: idx + 1,
      sheetLength: sheetL,
      sheetWidth: sheetW,
      usedArea: s.usedArea,
      wastePercent,
      oversizedCount: s.oversizedCount,
      parts: s.placed,
    };
  });
}

export function optimiseSheets(
  report: CuttingReport,
  settings: SheetSettings,
): MaterialSheetGroup[] {
  return report.groupedByMaterial
    .filter(
      (group) =>
        group.boardMaterialLabel !== 'Plinth Timber' &&
        group.boardMaterialLabel !== 'Structural Cleat Timber',
    )
    .map((group) => {
      const sheets = packMaterialGroup(group.parts, settings);
      const totalSheetArea = sheets.reduce((acc, s) => acc + s.sheetLength * s.sheetWidth, 0);
      const totalUsed = sheets.reduce((acc, s) => acc + s.usedArea, 0);
      const oversizedCount = sheets.reduce((acc, s) => acc + (s.oversizedCount ?? 0), 0);
      const totalWastePercent =
        totalSheetArea > 0
          ? Math.max(0, Math.round(((totalSheetArea - totalUsed) / totalSheetArea) * 1000) / 10)
          : 0;

      return {
        groupKey: group.groupKey,
        thickness: group.thickness,
        boardMaterialLabel: group.boardMaterialLabel,
        colorId: group.colorId,
        colorName: group.colorName,
        colorCode: group.colorCode,
        colorHex: group.colorHex,
        totalParts: group.parts.reduce((acc, p) => acc + p.qty, 0),
        oversizedCount,
        sheets,
        totalWastePercent,
      };
    });
}
