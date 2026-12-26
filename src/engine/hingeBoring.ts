import type { GeneratedPanel, HingeBoringSpec, HingeSpecEntry } from '../types';

const mm = (n: number): number => Math.round(n * 10) / 10;

/** Geometry stores cabinet/floor-relative hinge heights, not door-relative heights. */
export function getDoorLocalHingeYs(panel: Pick<GeneratedPanel, 'y' | 'hingeYs'>): number[] {
  return (panel.hingeYs ?? []).map(y => mm(y - panel.y)).sort((a, b) => a - b);
}

/**
 * Finished, upright door viewed from its rear (inside face). Front handing is
 * mirrored in rear view. K is the edge-to-cup-rim distance, not its centre.
 * No screw pattern or boring depth is inferred from cup diameter.
 */
export function buildHingeBoringSpec(params: {
  panel: GeneratedPanel;
  partId: string;
  runName: string;
  finishedWidthMm: number;
  finishedHeightMm: number;
  quantity: number;
  cupDiameterMm: number;
  cupSetbackMm: number;
  warnings: string[];
  manualReason?: string;
}): HingeBoringSpec {
  const { panel: p, partId, runName, quantity, cupDiameterMm: diameter,
    cupSetbackMm: k, warnings, manualReason } = params;
  const width = mm(params.finishedWidthMm);
  const height = mm(params.finishedHeightMm);
  const side = p.hingeSideDir ?? null;
  const centre = k + diameter / 2;
  const ys = getDoorLocalHingeYs(p);
  const base: HingeBoringSpec = {
    partId, partKey: p.partKey, runName,
    finishedWidthMm: width, finishedHeightMm: height,
    rawWidthW: p.widthW, rawLengthL: p.lengthL,
    frontHingeSide: side, edgeToCentreMm: null,
    status: 'manual', holes: [], notes: [],
  };
  let reason = manualReason;
  if (p.doorOpeningDirection === 'top_lift_gas' || p.animRole === 'door_top_lift') {
    reason = 'Top-lift/ gas-stay hardware requires its own mounting template.';
  } else if (p.isAluminium || p.isGlazingOnly || (p.doorStyle && p.doorStyle !== 'solid_wood')) {
    reason = 'Framed or glazed material: use the exact frame and hinge manufacturer template.';
  } else if (p.isDoubleBoard || p.lShape || p.polygonShape || (p.grooveSpec?.enabled)) {
    reason = 'Special panel construction: verify the machining and hinge template manually.';
  }
  if (!reason && side !== 'left' && side !== 'right') reason = 'Hinge handing could not be established.';
  if (!reason && (![width, height, diameter, k].every(Number.isFinite) ||
      width <= 0 || height <= 0 || diameter <= 0 || k < 0 || centre + diameter / 2 > width)) {
    reason = 'Cup size or setback is invalid for this finished door.';
  }
  if (!reason && (!Number.isInteger(quantity) || quantity < 1 || ys.length !== quantity ||
      ys.some((y, i) => !Number.isFinite(y) || y < diameter / 2 || height - y < diameter / 2 ||
        (i > 0 && y - ys[i - 1] < diameter)))) {
    reason = 'Hinge count or cup spacing does not fit this door. Check the design before drilling.';
  }
  if (reason) return { ...base, notes: [reason, ...warnings] };
  const x = mm(side === 'right' ? centre : width - centre);
  return {
    ...base, status: warnings.length ? 'review' : 'ready',
    edgeToCentreMm: mm(centre),
    holes: ys.map((y, i) => ({
      number: i + 1,
      xFromBackLeftMm: x,
      yFromBottomMm: y,
      yFromTopMm: mm(height - y),
    })),
    notes: [...warnings],
  };
}

export const BORING_DATUM = 'All dimensions in mm. Door upright, viewed from the back (inside face); X from finished left, Y from finished bottom. Measure after edging; verify actual door dimensions.';
export const BORING_CHECK = 'Check the exact hinge model, overlay/inset, depth, screw pattern and clearances against its manufacturer template before drilling. Not a full-size drill template.';

export function hingeBoringLines(h: HingeSpecEntry): string[] {
  const b = h.boring;
  if (!b) return ['No verified cup positions. Check the hardware template.'];
  const result = [
    'Finished W x H: ' + b.finishedWidthMm + ' x ' + b.finishedHeightMm +
      ' mm; raw cutting W x L: ' + b.rawWidthW + ' x ' + b.rawLengthL + ' mm',
    'Front hinge side: ' + (b.frontHingeSide ?? 'not established') + '; ' + h.qty + ' hinge(s)',
  ];
  if (b.status === 'manual') {
    result.push('MANUAL TEMPLATE REQUIRED - no cup coordinates supplied.');
  } else {
    result.push((b.status === 'review' ? 'REVIEW - proposed only. ' : 'Calculated centres. ') +
      'Cup dia. ' + h.cupDiameterMm + ' mm; K (edge to rim) ' + h.cupSetbackMm +
      ' mm; centre from hinged edge ' + b.edgeToCentreMm + ' mm.',
      b.holes.length + ' cup hole(s): X from rear left; Y from bottom; also distance from top.');
    for (const hole of b.holes) {
      result.push('Hole ' + hole.number + ': X ' + hole.xFromBackLeftMm +
        ', Y ' + hole.yFromBottomMm + ', top ' + hole.yFromTopMm + ' mm');
    }
  }
  result.push(...b.notes.map(note => 'CHECK: ' + note));
  return result;
}
