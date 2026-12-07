import {
  BackMount,
  ComponentOrientation,
  CuttingPart,
  EdgeSpec,
  GrainDirection,
  GrooveMachiningSpec,
  PlacedPart,
  VerticalFaceAxis,
  WLNotation,
} from '../types';

export type { WLNotation };

export interface ResolvedPhysicalEdges {
  orientation: ComponentOrientation;
  verticalFaceAxis: VerticalFaceAxis;
  // Canonical 4 edges:
  // Vertical: top, bottom, left (or Front on side gables), right (or Back on side gables)
  // Horizontal: front, back, left, right
  top: boolean; // only meaningful for vertical (mirrors edging.top ?? edging.front)
  bottom: boolean; // only meaningful for vertical (mirrors edging.bottom ?? edging.back)
  front: boolean; // only meaningful for horizontal
  back: boolean; // only meaningful for horizontal
  left: boolean;
  right: boolean;
  wCount: 0 | 1 | 2;
  lCount: 0 | 1 | 2;
  wlNotation: WLNotation;
  isUnbanded: boolean;
  thickness: number;
  thicknessLabel: string;
  isWideDouble?: boolean;
  colorId: string;
  bandedEdgeLabels: string[];
}

export interface PlacedEdgeRect {
  top: boolean;
  bottom: boolean;
  left: boolean;
  right: boolean;
  topLabel?: string;
  bottomLabel?: string;
  leftLabel?: string;
  rightLabel?: string;
}

export interface NestedOrientationTransform {
  origWidthW: number;
  origLengthL: number;
  origWLNotation: WLNotation;
  sheetWidthW: number;
  sheetLengthL: number;
  sheetWLNotation: WLNotation;
  edgeRect: PlacedEdgeRect;
  bandedPhysicalLabels: string[];
}

export const ALL_WL_MEANINGS: Record<WLNotation, string> = {
  '0W 0L': 'No edge banding',
  '1W 0L': 'One width edge',
  '2W 0L': 'Both width edges',
  '0W 1L': 'One length edge',
  '0W 2L': 'Both length edges',
  '1W 1L': 'One width and one length edge',
  '1W 2L': 'One width and both length edges',
  '2W 1L': 'Both width and one length edge',
  '2W 2L': 'All four edges',
};

export const WL_LEGEND_LINES = [
  'W = Width edges',
  'L = Length edges',
  '0 = No edges',
  '1 = One edge',
  '2 = Both edges',
] as const;

export function formatWLNotation(wCount: number, lCount: number): WLNotation {
  const wc = Math.max(0, Math.min(2, Math.round(wCount)));
  const lc = Math.max(0, Math.min(2, Math.round(lCount)));
  return `${wc}W ${lc}L` as WLNotation;
}

export function formatEdgeThicknessLabel(
  thickness: number,
  isUnbanded: boolean,
  isWideDouble = false,
): string {
  if (isUnbanded || thickness <= 0) return 'None';
  const rounded = Math.round(thickness * 10) / 10;
  return isWideDouble ? `${rounded} mm (2-Board Wide)` : `${rounded} mm`;
}

export function formatGrainLabel(grain: GrainDirection): string {
  if (grain === 'lengthwise') return 'Length (L)';
  if (grain === 'cross') return 'Width (W)';
  return 'None';
}

export function inferComponentOrientation(partKey: string): {
  orientation: ComponentOrientation;
  verticalFaceAxis: VerticalFaceAxis;
} {
  if (
    partKey === 'carcass_bottom' ||
    partKey === 'carcass_top' ||
    partKey === 'corner_bottom' ||
    partKey === 'grocery_bottom' ||
    partKey === 'grocery_top' ||
    partKey === 'desk_top' ||
    partKey === 'desk_ped_bottom' ||
    partKey === 'suitcase_divider_shelf' ||
    partKey === 'int_drawer_top_shelf' ||
    partKey === 'int_drawer_top_divider' ||
    partKey === 'microwave_shelf' ||
    partKey === 'fridge_top_bottom' ||
    partKey === 'fridge_top_top' ||
    partKey.startsWith('wine_shelf_') ||
    partKey.startsWith('sink_rail_') ||
    partKey.startsWith('top_cleat_') ||
    partKey.startsWith('fixed_shelf_cleat_') ||
    partKey.startsWith('corner_top_rail_') ||
    partKey.startsWith('shelf_') ||
    partKey.startsWith('corner_shelf_') ||
    partKey.startsWith('grocery_shelf_') ||
    partKey.startsWith('custom_shelf_') ||
    partKey.startsWith('drawer_bottom_') ||
    partKey.startsWith('int_drawer_bottom_')
  ) {
    return { orientation: 'horizontal', verticalFaceAxis: 'front' };
  }

  if (
    partKey === 'gable_left' ||
    partKey === 'gable_right' ||
    partKey === 'exposed_gable_left' ||
    partKey === 'exposed_gable_right' ||
    partKey === 'desk_ped_divider' ||
    partKey === 'int_drawer_side_panel' ||
    partKey === 'corner_kickplate_z' ||
    partKey === 'corner_platform_back_z' ||
    partKey === 'corner_platform_front_z' ||
    partKey === 'kickplate_return_l' ||
    partKey === 'kickplate_return_r' ||
    partKey === 'plinth_left_rail' ||
    partKey === 'plinth_right_rail' ||
    partKey === 'corner_door_left' ||
    partKey.startsWith('base_platform_cross_') ||
    partKey.startsWith('plinth_cross_') ||
    partKey.startsWith('corner_platform_cross_') ||
    partKey.startsWith('divider_') ||
    partKey.startsWith('int_drawer_hinge_spacer_') ||
    partKey.startsWith('drawer_side_') ||
    partKey.startsWith('int_drawer_l_') ||
    partKey.startsWith('int_drawer_r_')
  ) {
    return { orientation: 'vertical', verticalFaceAxis: 'side' };
  }

  return { orientation: 'vertical', verticalFaceAxis: 'front' };
}

export function resolvePhysicalEdges(
  edging: EdgeSpec,
  orientation: ComponentOrientation,
  verticalFaceAxis: VerticalFaceAxis = 'front',
  swapWL = false,
): ResolvedPhysicalEdges {
  const topVal = Boolean(edging.top ?? edging.front);
  const bottomVal = Boolean(edging.bottom ?? edging.back);
  const frontVal = Boolean(edging.front);
  const backVal = Boolean(edging.back);
  const leftVal = Boolean(edging.left);
  const rightVal = Boolean(edging.right);

  let wCount: 0 | 1 | 2;
  let lCount: 0 | 1 | 2;
  const labels: string[] = [];

  if (orientation === 'vertical') {
    const rawW = (topVal ? 1 : 0) + (bottomVal ? 1 : 0);
    const rawL = (leftVal ? 1 : 0) + (rightVal ? 1 : 0);
    wCount = (swapWL ? rawL : rawW) as 0 | 1 | 2;
    lCount = (swapWL ? rawW : rawL) as 0 | 1 | 2;
    if (topVal) labels.push('Top');
    if (bottomVal) labels.push('Bottom');
    if (leftVal) labels.push(verticalFaceAxis === 'side' ? 'Front' : 'Left');
    if (rightVal) labels.push(verticalFaceAxis === 'side' ? 'Back' : 'Right');
  } else {
    const rawW = (leftVal ? 1 : 0) + (rightVal ? 1 : 0);
    const rawL = (frontVal ? 1 : 0) + (backVal ? 1 : 0);
    wCount = (swapWL ? rawL : rawW) as 0 | 1 | 2;
    lCount = (swapWL ? rawW : rawL) as 0 | 1 | 2;
    if (frontVal) labels.push('Front');
    if (backVal) labels.push('Back');
    if (leftVal) labels.push('Left');
    if (rightVal) labels.push('Right');
  }

  const wlNotation = formatWLNotation(wCount, lCount);
  const isUnbanded = wCount === 0 && lCount === 0;
  const isWide = Boolean(edging.wideThickness && edging.wideThickness > 0);
  const thickness = isWide ? edging.wideThickness! : (edging.thickness ?? 0.4);

  return {
    orientation,
    verticalFaceAxis,
    top: orientation === 'vertical' ? topVal : false,
    bottom: orientation === 'vertical' ? bottomVal : false,
    front: orientation === 'horizontal' ? frontVal : false,
    back: orientation === 'horizontal' ? backVal : false,
    left: leftVal,
    right: rightVal,
    wCount,
    lCount,
    wlNotation,
    isUnbanded,
    thickness,
    thicknessLabel: formatEdgeThicknessLabel(thickness, isUnbanded, isWide),
    isWideDouble: isWide,
    colorId: edging.colorId,
    bandedEdgeLabels: labels,
  };
}

export function computeEdgingMm(
  widthW: number,
  lengthL: number,
  resolved: ResolvedPhysicalEdges,
): number {
  return resolved.wCount * widthW + resolved.lCount * lengthL;
}

/**
 * Computes exact sheet-space W/L notation, rotated dimensions, and exact physical edge positions
 * on the 2D sheet rectangle `(x, y, w, h)`.
 *
 * Sheet horizontal axis = X (board length / grain direction, 2750mm).
 * Sheet vertical axis   = Y (board width, 1830mm).
 *
 * When `rotated === false`: rect `w` = `origLengthL`, rect `h` = `origWidthW`.
 *   - Top & Bottom edges of rect run along `L` (`origLengthL`):
 *       Horizontal component -> Back (top), Front (bottom)
 *       Vertical component   -> Right/Back (top), Left/Front (bottom)
 *   - Left & Right edges of rect run along `W` (`origWidthW`):
 *       Horizontal component -> Left (left), Right (right)
 *       Vertical component   -> Top (left), Bottom (right)
 *
 * When `rotated === true` (90 deg clockwise rotation on sheet):
 *   rect `w` = `origWidthW`, rect `h` = `origLengthL`.
 *   Clockwise 90 deg mapping preserves the physical side lengths identically:
 *       old Top    -> new Right  (length = origLengthL = rect h)
 *       old Right  -> new Bottom (length = origWidthW  = rect w)
 *       old Bottom -> new Left   (length = origLengthL = rect h)
 *       old Left   -> new Top    (length = origWidthW  = rect w)
 */
export function transformNestedOrientation(
  origWidthW: number,
  origLengthL: number,
  resolved: ResolvedPhysicalEdges,
  rotated: boolean,
): NestedOrientationTransform {
  const unrotTop = resolved.orientation === 'horizontal' ? resolved.back : resolved.right;
  const unrotBottom = resolved.orientation === 'horizontal' ? resolved.front : resolved.left;
  const unrotLeft = resolved.orientation === 'horizontal' ? resolved.left : resolved.top;
  const unrotRight = resolved.orientation === 'horizontal' ? resolved.right : resolved.bottom;

  const topLbl =
    resolved.orientation === 'horizontal'
      ? 'Back'
      : resolved.verticalFaceAxis === 'side'
        ? 'Back'
        : 'Right';
  const bottomLbl =
    resolved.orientation === 'horizontal'
      ? 'Front'
      : resolved.verticalFaceAxis === 'side'
        ? 'Front'
        : 'Left';
  const leftLbl = resolved.orientation === 'horizontal' ? 'Left' : 'Top';
  const rightLbl = resolved.orientation === 'horizontal' ? 'Right' : 'Bottom';

  const origWLNotation = resolved.wlNotation;

  if (!rotated) {
    return {
      origWidthW,
      origLengthL,
      origWLNotation,
      sheetWidthW: origWidthW,
      sheetLengthL: origLengthL,
      sheetWLNotation: origWLNotation,
      edgeRect: {
        top: unrotTop,
        bottom: unrotBottom,
        left: unrotLeft,
        right: unrotRight,
        topLabel: unrotTop ? topLbl : undefined,
        bottomLabel: unrotBottom ? bottomLbl : undefined,
        leftLabel: unrotLeft ? leftLbl : undefined,
        rightLabel: unrotRight ? rightLbl : undefined,
      },
      bandedPhysicalLabels: resolved.bandedEdgeLabels,
    };
  }

  return {
    origWidthW,
    origLengthL,
    origWLNotation,
    sheetWidthW: origLengthL,
    sheetLengthL: origWidthW,
    sheetWLNotation: formatWLNotation(resolved.lCount, resolved.wCount),
    edgeRect: {
      top: unrotLeft,
      right: unrotTop,
      bottom: unrotRight,
      left: unrotBottom,
      topLabel: unrotLeft ? leftLbl : undefined,
      rightLabel: unrotTop ? topLbl : undefined,
      bottomLabel: unrotRight ? rightLbl : undefined,
      leftLabel: unrotBottom ? bottomLbl : undefined,
    },
    bandedPhysicalLabels: resolved.bandedEdgeLabels,
  };
}

export function resolveNestedGrooveRect(
  grooveSpec: GrooveMachiningSpec | undefined,
  rotated: boolean,
): PlacedPart['grooveRect'] | undefined {
  if (!grooveSpec?.enabled) return undefined;
  return {
    side: rotated ? 'right' : 'top',
    setback: grooveSpec.grooveSetback,
    width: grooveSpec.grooveWidth,
    depth: grooveSpec.grooveDepth,
    description: grooveSpec.description,
  };
}

export interface CommercialCuttingRow {
  groupId: string;
  partName: string;
  qty: number;
  widthW: number;
  lengthL: number;
  thickness: number;
  boardMaterialLabel: string;
  colorName: string;
  colorCode: string;
  colorFinish: string;
  colorHex: string;
  wlNotation: WLNotation;
  edgeThicknessLabel: string;
  edgeThickness: number;
  edgingColorName: string;
  edgingColorHex: string;
  grain: GrainDirection;
  grainLabel: string;
  physicalEdgeLabels: string[];
  orientation: ComponentOrientation;
  verticalFaceAxis: VerticalFaceAxis;
  backMethod?: BackMount;
  grooveSpec?: GrooveMachiningSpec;
  representative: CuttingPart;
  memberParts: CuttingPart[];
}

export function normalizeCommercialPartName(name: string): string {
  // Collapse numbered sequences while preserving meaningful qualifiers (e.g. "Door 1" -> "Door", "Shelf B1-2" -> "Shelf")
  return name
    .replace(/\s+B\d+-\d+$/i, '')
    .replace(/\s+\d+(?=\s*(\(|$))/, '')
    .replace(/^Left Side Gable$/, 'Side Gable')
    .replace(/^Right Side Gable$/, 'Side Gable')
    .replace(/^Added End Gable [LR]/, 'Added End Gable')
    .replace(/^Wall Filler (Left|Right)$/, 'Wall Filler')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function buildCommercialCuttingRows(parts: CuttingPart[]): CommercialCuttingRow[] {
  const groups = new Map<string, CommercialCuttingRow>();

  for (const p of parts) {
    const baseName = normalizeCommercialPartName(p.name);
    const isWide = Boolean(p.isDoubleBoard || (p.edging.wideThickness && p.edging.wideThickness > 0));
    const effectiveEdgeT = isWide
      ? (p.wideEdgeThickness ?? p.edging.wideThickness ?? p.thickness * 2)
      : p.edging.thickness;
    const sig = [
      baseName,
      p.widthW,
      p.lengthL,
      p.thickness,
      isWide ? 'double' : 'single',
      p.boardMaterialLabel,
      p.colorId,
      p.wlNotation,
      p.wlNotation === '0W 0L' ? 0 : effectiveEdgeT,
      p.edging.colorId,
      p.grain,
      p.orientation,
      p.physicalEdgeLabels.join(','),
      p.backMethod ?? '',
      p.grooveSpec?.enabled ? p.grooveSpec.description : 'no_groove',
    ].join('__');

    const existing = groups.get(sig);
    if (existing) {
      existing.qty += p.qty;
      existing.memberParts.push(p);
    } else {
      const isUnbanded = p.wlNotation === '0W 0L';
      groups.set(sig, {
        groupId: sig,
        partName: baseName,
        qty: p.qty,
        widthW: p.widthW,
        lengthL: p.lengthL,
        thickness: p.thickness,
        boardMaterialLabel: p.boardMaterialLabel,
        colorName: p.colorName,
        colorCode: p.colorCode,
        colorFinish: p.colorFinish,
        colorHex: p.colorHex,
        wlNotation: p.wlNotation,
        edgeThicknessLabel: formatEdgeThicknessLabel(effectiveEdgeT, isUnbanded, isWide),
        edgeThickness: isUnbanded ? 0 : effectiveEdgeT,
        edgingColorName: p.edgingColorName,
        edgingColorHex: p.edgingColorHex,
        grain: p.grain,
        grainLabel: formatGrainLabel(p.grain),
        physicalEdgeLabels: p.physicalEdgeLabels,
        orientation: p.orientation,
        verticalFaceAxis: p.verticalFaceAxis,
        backMethod: p.backMethod,
        grooveSpec: p.grooveSpec,
        representative: p,
        memberParts: [p],
      });
    }
  }

  return Array.from(groups.values());
}
