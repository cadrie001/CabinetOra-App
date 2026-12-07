import { resolveMelamineColor } from '../data/pgBisonColors';
import {
  CabinetSpec,
  ComponentOrientation,
  EdgeSpec,
  GeneratedPanel,
  GrainDirection,
  MelamineColor,
  RoomRun,
  SheetSettings,
  VerticalFaceAxis,
} from '../types';
import { inferComponentOrientation } from './edgeBanding';
import {
  buildPanelGrooveSpec,
  resolveBackConstruction,
  resolveBackConstructionForMethod,
} from './backPanel';
import {
  buildCarcassToPlinthFixingPoints,
  buildKickplateScrewPoints,
  evaluateDoorHingeCountAndWarnings,
  evaluateDrawerRunnerForOpening,
  isCabinetFloorStandingForPlinth,
  resolveCleatSpec,
  resolveKickplateInsetFromFront,
  resolvePlinthSpec,
} from './hardwareEngine';
import {
  getUsableSheetLengthMm,
  planContinuousComponentSplit,
  resolveSmartJoinSpec,
} from './smartJoiner';

function mergeEdge(
  base: EdgeSpec,
  override?: Partial<EdgeSpec>,
): EdgeSpec {
  if (!override) return base;
  const nextTop = override.top ?? override.front ?? base.top ?? base.front;
  const nextBottom = override.bottom ?? override.back ?? base.bottom ?? base.back;
  return {
    front: override.front ?? override.top ?? base.front,
    back: override.back ?? override.bottom ?? base.back,
    top: nextTop,
    bottom: nextBottom,
    left: override.left ?? base.left,
    right: override.right ?? base.right,
    thickness: override.thickness ?? base.thickness,
    colorId: override.colorId ?? base.colorId,
  };
}

export function getCabinetTotalFootprint(cab: CabinetSpec): {
  leftOffset: number;
  rightOffset: number;
  leftGableWidth: number;
  rightGableWidth: number;
  totalWidth: number;
  kickplateHeight: number;
  topY: number;
} {
  const tg = cab.materials.gableThickness ?? cab.materials.carcassThickness;
  const leftDouble = Boolean(cab.partOverrides?.['exposed_gable_left']?.doubleBoard);
  const rightDouble = Boolean(cab.partOverrides?.['exposed_gable_right']?.doubleBoard);
  const leftGableWidth = cab.leftExposedGable?.enabled ? tg * (leftDouble ? 2 : 1) : 0;
  const rightGableWidth = cab.rightExposedGable?.enabled ? tg * (rightDouble ? 2 : 1) : 0;
  const leftFillerW = cab.leftFiller.enabled ? cab.leftFiller.width : 0;
  const rightFillerW = cab.rightFiller.enabled ? cab.rightFiller.width : 0;
  const leftOffset = leftGableWidth + leftFillerW;
  const rightOffset = rightFillerW + rightGableWidth;
  const kickplateHeight = cab.kickplate.enabled ? cab.kickplate.height : 0;
  const topY = cab.elevation + kickplateHeight + cab.height;
  return {
    leftOffset,
    rightOffset,
    leftGableWidth,
    rightGableWidth,
    totalWidth: leftOffset + cab.width + rightOffset,
    kickplateHeight,
    topY,
  };
}

const BASE_KITCHEN_TYPES = new Set<CabinetSpec['type']>([
  'base',
  'drawer',
  'sink',
  'island',
  'oven_hob',
  'blind_corner',
  'spice_rack',
  'wine_wood',
  'wine_steel',
  'bin',
]);

function buildPlatformCrossLocalXs(
  chain: { c: CabinetSpec; fp: ReturnType<typeof getCabinetTotalFootprint> }[],
  maxCrossSpacingMm = 600,
  plinthThickness = 16,
  sideInset = 0,
): number[] {
  const first = chain[0];
  const pt = Math.max(12, plinthThickness);
  const spacing = Math.max(300, Math.min(900, maxCrossSpacingMm));
  const boxStartOf = (item: {
    c: CabinetSpec;
    fp: ReturnType<typeof getCabinetTotalFootprint>;
  }) =>
    item.c.x +
    item.fp.leftGableWidth +
    (item.c.leftFiller.enabled ? item.c.leftFiller.width : 0);

  const firstOuterLeftWorld = boxStartOf(first) + sideInset;
  const last = chain[chain.length - 1];
  const lastOuterRightWorld = boxStartOf(last) + last.c.width - sideInset;

  const rawInternalWorldXs: number[] = [];

  for (let i = 0; i < chain.length; i++) {
    const cur = chain[i];
    const curStart = boxStartOf(cur) + (i === 0 ? sideInset : 0);
    const curEnd = boxStartOf(cur) + cur.c.width - (i === chain.length - 1 ? sideInset : 0);
    const tc = cur.c.materials.carcassThickness;

    // Support under internal dividers & evenly spaced bays exceeding maxCrossSpacingMm (e.g. wide cabinets >= 1200mm)
    const anchors: number[] = [curStart];
    if (cur.c.dividers > 0) {
      const layout = computeCabinetBayLayout(cur.c);
      for (const divLocalX of layout.dividerLocalXs) {
        const divWorld = boxStartOf(cur) + tc + divLocalX;
        anchors.push(divWorld);
        rawInternalWorldXs.push(divWorld);
      }
    }
    anchors.push(curEnd - pt);
    anchors.sort((a, b) => a - b);

    for (let a = 0; a < anchors.length - 1; a++) {
      const spanGap = anchors[a + 1] - anchors[a];
      if (spanGap > spacing) {
        const segs = Math.ceil(spanGap / spacing);
        const step = spanGap / segs;
        for (let s = 1; s < segs; s++) {
          rawInternalWorldXs.push(Math.round(anchors[a] + step * s));
        }
      }
    }

    if (i < chain.length - 1) {
      const next = chain[i + 1];
      const nextStart = boxStartOf(next);
      if (nextStart - (boxStartOf(cur) + cur.c.width) > pt + 2) {
        // Separated by filler/gap: add intermediate end supports cleanly inside plinth bounds
        rawInternalWorldXs.push(curEnd - pt, nextStart);
      } else {
        // Magnetically joined carcasses share ONE central cross-support tie at the cabinet seam
        rawInternalWorldXs.push(Math.round((boxStartOf(cur) + cur.c.width + nextStart) / 2 - pt / 2));
      }
    }
  }

  // Keep only strictly internal supports (never duplicate left/right outer plinth box rails)
  const minAllowedLocal = firstOuterLeftWorld - first.c.x + pt + 24;
  const maxAllowedLocal = lastOuterRightWorld - first.c.x - 2 * pt - 24;

  const sorted = rawInternalWorldXs
    .map((wx) => Math.round(wx - first.c.x))
    .filter((lx) => lx >= minAllowedLocal && lx <= maxAllowedLocal)
    .sort((a, b) => a - b);

  const deduped: number[] = [];
  for (const lx of sorted) {
    if (deduped.length === 0 || lx - deduped[deduped.length - 1] >= pt + 24) {
      deduped.push(lx);
    }
  }
  return deduped;
}

function getContiguousKickplateSpan(
  cab: CabinetSpec,
  run: RoomRun,
): {
  emitFront: boolean;
  emitPlatform: boolean;
  chainHasBaseUnit: boolean;
  chainHasPlinth: boolean;
  includeLeftCleat: boolean;
  includeRightCleat: boolean;
  startLocalX: number;
  spanWidth: number;
  crossLocalXs: number[];
  junctionOffsetsMm: number[];
  unitCount: number;
} {
  const fpSelf = getCabinetTotalFootprint(cab);
  const selfBoxX = fpSelf.leftGableWidth + (cab.leftFiller.enabled ? cab.leftFiller.width : 0);
  const isSelfBase = BASE_KITCHEN_TYPES.has(cab.type);
  const isSelfPlinth = isCabinetFloorStandingForPlinth(cab);
  const selfPlinth = resolvePlinthSpec(cab);
  const selfKpInset = resolveKickplateInsetFromFront(cab);
  const selfSJ = resolveSmartJoinSpec(cab);

  const singleResult = {
    emitFront: true,
    emitPlatform: isSelfPlinth,
    chainHasBaseUnit: isSelfBase,
    chainHasPlinth: isSelfPlinth,
    includeLeftCleat: true,
    includeRightCleat: true,
    startLocalX: selfBoxX,
    spanWidth: cab.width,
    crossLocalXs: isSelfPlinth
      ? buildPlatformCrossLocalXs(
          [{ c: cab, fp: fpSelf }],
          selfPlinth.crossSupportSpacing,
          selfPlinth.boardThickness,
          selfPlinth.sideInset,
        )
      : [],
    junctionOffsetsMm: [] as number[],
    unitCount: 1,
  };

  if (
    cab.type === 'corner' ||
    cab.type === 'corner_wall' ||
    cab.type === 'grocery_corner' ||
    cab.type === 'desk' ||
    cab.type === 'washing_machine' ||
    cab.type === 'fridge_opening' ||
    cab.type === 'microwave' ||
    cab.type === 'extractor_top' ||
    !selfSJ.enabled ||
    (!selfSJ.combineKickplates && !selfSJ.combinePlinthRails)
  ) {
    return singleResult;
  }

  const cabZ = cab.z ?? cab.islandZ ?? 0;
  const cabRot = ((cab.rotationY ?? 0) % 360 + 360) % 360;
  if (Math.abs(cabRot) > 1) {
    return singleResult;
  }

  const selfIslandSpan = getIslandBoxZSpan(cab);
  const frontZ = cab.depth - selfKpInset;

  const compatible = run.cabinets
    .map((c, idx) => ({ c, idx, fp: getCabinetTotalFootprint(c) }))
    .filter(({ c }) => {
      if (
        c.type === 'corner' ||
        c.type === 'corner_wall' ||
        c.type === 'grocery_corner' ||
        c.type === 'desk' ||
        c.type === 'washing_machine' ||
        c.type === 'fridge_opening' ||
        c.type === 'microwave' ||
        c.type === 'extractor_top'
      ) {
        return false;
      }
      const sjC = resolveSmartJoinSpec(c);
      if (!sjC.enabled || (!sjC.combineKickplates && !sjC.combinePlinthRails)) return false;
      if ((c.type === 'island') !== (cab.type === 'island')) return false;
      if (!c.kickplate.enabled || c.kickplate.height <= 0) return false;
      if (Math.abs((c.z ?? c.islandZ ?? 0) - cabZ) > 5) return false;
      if (Math.abs((((c.rotationY ?? 0) % 360) + 360) % 360) > 1) return false;
      if (Math.abs(c.elevation - cab.elevation) > 2) return false;
      if (Math.abs(c.kickplate.height - cab.kickplate.height) > 2) return false;
      if (c.kickplate.material !== cab.kickplate.material) return false;
      if (Math.abs((c.depth - resolveKickplateInsetFromFront(c)) - frontZ) > 2) return false;

      if (cab.type === 'island') {
        const cIslandSpan = getIslandBoxZSpan(c);
        if (
          Math.abs(cIslandSpan.boxStartZ - selfIslandSpan.boxStartZ) > 2 ||
          Math.abs(cIslandSpan.boxDepth - selfIslandSpan.boxDepth) > 2
        ) {
          return false;
        }
      }

      // Plinth/platform-bearing chains align depth, plinth material/thickness/insets, back mount & carcass colour
      const cPlinth = resolvePlinthSpec(c);
      if (isSelfPlinth || isCabinetFloorStandingForPlinth(c)) {
        if (Math.abs(c.depth - cab.depth) > 2) return false;
        if (cPlinth.material !== selfPlinth.material) return false;
        if (cPlinth.boardThickness !== selfPlinth.boardThickness) return false;
        if (cPlinth.frontInset !== selfPlinth.frontInset) return false;
        if (cPlinth.rearInset !== selfPlinth.rearInset) return false;
        if (cPlinth.levellingFeet !== selfPlinth.levellingFeet) return false;
        if (c.materials.carcassThickness !== cab.materials.carcassThickness) return false;
        if (c.materials.backMount !== cab.materials.backMount) return false;
        if (c.materials.carcassColorId !== cab.materials.carcassColorId) return false;
      }

      if (cab.kickplate.material === 'aluminium') {
        return c.kickplate.aluminiumFinish === cab.kickplate.aluminiumFinish;
      }
      const getKpT = (x: CabinetSpec) =>
        x.materials.kickplateThickness ?? x.kickplate.woodThickness;
      const getKpEdge = (x: CabinetSpec) =>
        x.materials.kickplateEdgingThickness ?? x.materials.edgingThickness;
      return (
        getKpT(c) === getKpT(cab) &&
        getKpEdge(c) === getKpEdge(cab) &&
        c.materials.doorColorId === cab.materials.doorColorId
      );
    })
    .sort((a, b) => a.c.x - b.c.x || a.idx - b.idx);

  const chains: typeof compatible[] = [];
  for (const item of compatible) {
    const curChain = chains[chains.length - 1];
    if (!curChain) {
      chains.push([item]);
      continue;
    }
    const prev = curChain[curChain.length - 1];
    const prevRightEdge = prev.c.x + prev.fp.totalWidth;
    const touches = Math.abs(item.c.x - prevRightEdge) <= 5;
    const gableBetween =
      Boolean(prev.c.rightExposedGable?.enabled) || Boolean(item.c.leftExposedGable?.enabled);
    if (touches && !gableBetween) {
      curChain.push(item);
    } else {
      chains.push([item]);
    }
  }

  const myChain = chains.find((ch) => ch.some((item) => item.c.id === cab.id));
  if (!myChain || myChain.length <= 1) {
    return singleResult;
  }

  const first = myChain[0];
  const last = myChain[myChain.length - 1];
  const firstBoxX =
    first.fp.leftGableWidth + (first.c.leftFiller.enabled ? first.c.leftFiller.width : 0);
  const lastBoxX =
    last.fp.leftGableWidth + (last.c.leftFiller.enabled ? last.c.leftFiller.width : 0);
  const spanWidth = Math.max(
    cab.width,
    last.c.x + lastBoxX + last.c.width - (first.c.x + firstBoxX),
  );
  const chainHasBaseUnit = myChain.some((item) => BASE_KITCHEN_TYPES.has(item.c.type));
  const chainHasPlinth = myChain.some((item) => isCabinetFloorStandingForPlinth(item.c));
  const minSpacing = Math.min(
    ...myChain.map((item) => resolvePlinthSpec(item.c).crossSupportSpacing),
  );
  const firstStartWorld = first.c.x + firstBoxX;
  const junctionOffsetsMm: number[] = [];
  for (let i = 0; i < myChain.length - 1; i++) {
    const cur = myChain[i];
    const curBoxX = cur.fp.leftGableWidth + (cur.c.leftFiller.enabled ? cur.c.leftFiller.width : 0);
    junctionOffsetsMm.push(Math.round(cur.c.x + curBoxX + cur.c.width - firstStartWorld));
  }

  return {
    emitFront: first.c.id === cab.id,
    emitPlatform: chainHasPlinth && first.c.id === cab.id,
    chainHasBaseUnit,
    chainHasPlinth,
    includeLeftCleat: first.c.id === cab.id,
    includeRightCleat: last.c.id === cab.id,
    startLocalX: selfBoxX,
    spanWidth,
    crossLocalXs: chainHasPlinth
      ? buildPlatformCrossLocalXs(
          myChain,
          minSpacing,
          selfPlinth.boardThickness,
          selfPlinth.sideInset,
        )
      : [],
    junctionOffsetsMm,
    unitCount: myChain.length,
  };
}

function getContiguousTopInfillSpan(
  cab: CabinetSpec,
  run: RoomRun,
): {
  emit: boolean;
  startLocalX: number;
  spanWidth: number;
  unitCount: number;
} {
  const fpSelf = getCabinetTotalFootprint(cab);
  const rawGapOf = (c: CabinetSpec, fp: ReturnType<typeof getCabinetTotalFootprint>) =>
    c.topFiller.autoHeight ? Math.max(0, run.wallHeight - fp.topY) : c.topFiller.manualHeight;

  const selfGap = rawGapOf(cab, fpSelf);
  const selfSpan =
    (cab.leftFiller.enabled ? cab.leftFiller.width : 0) +
    cab.width +
    (cab.rightFiller.enabled ? cab.rightFiller.width : 0);

  if (
    cab.type === 'grocery_corner' ||
    cab.type === 'island' ||
    !cab.topFiller.enabled ||
    selfGap <= 5
  ) {
    return {
      emit: true,
      startLocalX: fpSelf.leftGableWidth,
      spanWidth: selfSpan,
      unitCount: 1,
    };
  }

  const cabZ = cab.z ?? cab.islandZ ?? 0;
  const cabRot = ((cab.rotationY ?? 0) % 360 + 360) % 360;
  if (Math.abs(cabRot) > 1) {
    return {
      emit: true,
      startLocalX: fpSelf.leftGableWidth,
      spanWidth: selfSpan,
      unitCount: 1,
    };
  }

  const tfFrontZ = cab.depth - cab.topFiller.setback;
  const selfColor =
    cab.topFiller.colorId ||
    (cab.topFiller.useDoorColor ? cab.materials.doorColorId : cab.materials.carcassColorId);

  const compatible = run.cabinets
    .map((c, idx) => ({ c, idx, fp: getCabinetTotalFootprint(c) }))
    .filter(({ c, fp }) => {
      if (c.type === 'grocery_corner' || c.type === 'island' || !c.topFiller.enabled) return false;
      if (Math.abs((c.z ?? c.islandZ ?? 0) - cabZ) > 5) return false;
      if (Math.abs((((c.rotationY ?? 0) % 360) + 360) % 360) > 1) return false;
      const g = rawGapOf(c, fp);
      if (g <= 5) return false;
      if (Math.abs(fp.topY - fpSelf.topY) > 2) return false;
      if (Math.abs(g - selfGap) > 2) return false;
      if (Math.abs((c.depth - c.topFiller.setback) - tfFrontZ) > 2) return false;
      if (
        (c.materials.topFillerThickness ?? c.materials.carcassThickness) !==
        (cab.materials.topFillerThickness ?? cab.materials.carcassThickness)
      ) {
        return false;
      }
      if (
        (c.materials.topFillerEdgingThickness ?? c.materials.edgingThickness) !==
        (cab.materials.topFillerEdgingThickness ?? cab.materials.edgingThickness)
      ) {
        return false;
      }
      const col =
        c.topFiller.colorId ||
        (c.topFiller.useDoorColor ? c.materials.doorColorId : c.materials.carcassColorId);
      return col === selfColor;
    })
    .sort((a, b) => a.c.x - b.c.x || a.idx - b.idx);

  const chains: typeof compatible[] = [];
  for (const item of compatible) {
    const curChain = chains[chains.length - 1];
    if (!curChain) {
      chains.push([item]);
      continue;
    }
    const prev = curChain[curChain.length - 1];
    const prevRightEdge = prev.c.x + prev.fp.totalWidth;
    const hasInternalGable =
      (Boolean(prev.c.rightExposedGable?.enabled) || Boolean(item.c.leftExposedGable?.enabled)) &&
      (prev.c.type === 'wardrobe' ||
        prev.c.type === 'wall' ||
        prev.c.type === 'corner_wall' ||
        prev.c.type === 'microwave' ||
        prev.c.type === 'extractor_top' ||
        prev.c.type === 'tall' ||
        prev.c.type === 'broom_closet' ||
        prev.c.type === 'fridge_opening' ||
        prev.c.elevation > 400 ||
        item.c.type === 'wardrobe' ||
        item.c.type === 'wall' ||
        item.c.type === 'corner_wall' ||
        item.c.type === 'microwave' ||
        item.c.type === 'extractor_top' ||
        item.c.type === 'tall' ||
        item.c.type === 'broom_closet' ||
        item.c.type === 'fridge_opening' ||
        item.c.elevation > 400);
    if (Math.abs(item.c.x - prevRightEdge) <= 5 && !hasInternalGable) {
      curChain.push(item);
    } else {
      chains.push([item]);
    }
  }

  const myChain = chains.find((ch) => ch.some((item) => item.c.id === cab.id));
  if (!myChain || myChain.length <= 1) {
    return {
      emit: true,
      startLocalX: fpSelf.leftGableWidth,
      spanWidth: selfSpan,
      unitCount: 1,
    };
  }

  const first = myChain[0];
  const last = myChain[myChain.length - 1];
  const startWorldX = first.c.x + first.fp.leftGableWidth;
  const endWorldX = last.c.x + last.fp.totalWidth - last.fp.rightGableWidth;

  return {
    emit: first.c.id === cab.id,
    startLocalX: fpSelf.leftGableWidth,
    spanWidth: Math.max(selfSpan, endWorldX - startWorldX),
    unitCount: myChain.length,
  };
}

export function getCabinetDoorWidths(cab: CabinetSpec, totalSpan: number): number[] {
  const count = Math.max(0, Math.min(6, cab.doorCount));
  if (count === 0) return [];
  const gap = Math.max(1, cab.doorGap ?? 2);
  const available = Math.max(60, totalSpan - (count - 1) * (2 * gap));

  if (cab.doorWidthMode === 'custom' && cab.customDoorWidths.length === count) {
    const sum = cab.customDoorWidths.reduce((a, b) => a + Math.max(50, b), 0);
    if (sum > 0) {
      return cab.customDoorWidths.map((w) =>
        Math.round((Math.max(50, w) / sum) * available * 10) / 10,
      );
    }
  }

  const eq = Math.round((available / count) * 10) / 10;
  return Array.from({ length: count }, () => eq);
}

export function getDoorHingeDirection(
  cab: CabinetSpec,
  index: number,
  total: number,
): 'left' | 'right' {
  if (total === 1) {
    return cab.hingeSide === 'right' ? 'right' : 'left';
  }
  if (cab.hingeSide === 'left') return 'left';
  if (cab.hingeSide === 'right') return 'right';
  // Paired hinges: 0=L, 1=R, 2=L, 3=R...
  return index % 2 === 0 ? 'left' : 'right';
}

export function getDoorHingeCount(
  cabType: CabinetSpec['type'],
  partKey: string,
  doorHeight: number,
  doorWidth = 500,
  cab?: CabinetSpec,
): number {
  if (cab) {
    return evaluateDoorHingeCountAndWarnings(cab, partKey, doorWidth, doorHeight, []).qty;
  }
  const estMassKg =
    (Math.max(100, doorWidth) / 1000) * (Math.max(100, doorHeight) / 1000) * 0.016 * 700;
  const byWeight =
    estMassKg > 19 ? 5 : estMassKg > 14 ? 4 : estMassKg > 9 ? 3 : 2;
  const byHeight =
    doorHeight > 2100 ? 5 : doorHeight > 1500 ? 4 : doorHeight > 900 ? 3 : 2;
  if (partKey.startsWith('suitcase_door_')) {
    return Math.max(2, byHeight, byWeight);
  }
  if (cabType === 'wardrobe') {
    return Math.max(3, byHeight, byWeight);
  }
  if (cabType === 'tall' || cabType === 'grocery_corner') {
    return Math.max(4, byHeight, byWeight);
  }
  return Math.max(2, byHeight, byWeight);
}

export function computeCabinetBayLayout(cab: CabinetSpec): {
  innerW: number;
  divCount: number;
  bayCount: number;
  bayWidths: number[];
  bayLocalOffsets: number[]; // from inner left gable (0 .. innerW)
  dividerLocalXs: number[]; // from inner left gable
} {
  const tc = cab.materials.carcassThickness;
  const innerW = Math.max(40, cab.width - 2 * tc);
  const divCount = Math.max(0, Math.min(3, cab.dividers));
  const bayCount = divCount + 1;

  if (divCount === 0) {
    return {
      innerW,
      divCount: 0,
      bayCount: 1,
      bayWidths: [innerW],
      bayLocalOffsets: [0],
      dividerLocalXs: [],
    };
  }

  const usableSpan = Math.max(120, innerW - divCount * tc);
  let bayWidths: number[];
  if (cab.dividerOffsetMm !== undefined && Number.isFinite(cab.dividerOffsetMm)) {
    const minBay = 110;
    const maxFirst = Math.max(minBay, usableSpan - divCount * minBay);
    const firstW = Math.min(maxFirst, Math.max(minBay, cab.dividerOffsetMm));
    const restEach = (usableSpan - firstW) / divCount;
    bayWidths = [firstW, ...Array.from({ length: divCount }, () => restEach)];
  } else {
    const eq = usableSpan / bayCount;
    bayWidths = Array.from({ length: bayCount }, () => eq);
  }

  const bayLocalOffsets: number[] = [];
  const dividerLocalXs: number[] = [];
  let cursor = 0;
  for (let b = 0; b < bayCount; b++) {
    bayLocalOffsets.push(cursor);
    cursor += bayWidths[b];
    if (b < divCount) {
      dividerLocalXs.push(cursor);
      cursor += tc;
    }
  }

  return {
    innerW,
    divCount,
    bayCount,
    bayWidths,
    bayLocalOffsets,
    dividerLocalXs,
  };
}

function getIdealHingeYs(
  doorBaseY: number,
  doorH: number,
  hingeCount: number,
  minAllowedY?: number,
): number[] {
  const edgeMargin = Math.min(100, Math.max(55, doorH * 0.14));
  const minBound = Math.max(doorBaseY + edgeMargin, minAllowedY ?? doorBaseY + edgeMargin);
  const maxBound = doorBaseY + doorH - edgeMargin;
  const lo = maxBound - minBound >= 120 ? minBound : doorBaseY + Math.min(70, doorH * 0.16);
  const hi = Math.max(lo + 60, maxBound);
  if (hingeCount <= 1) return [(lo + hi) / 2];
  return Array.from({ length: hingeCount }, (_, idx) =>
    Math.round(lo + (idx / (hingeCount - 1)) * (hi - lo)),
  );
}

export function computeSafeDoorHingeYs(
  doorBaseY: number,
  doorH: number,
  hingeCount: number,
  obstacles: [number, number][],
  minAllowedY?: number,
): number[] {
  const idealYs = getIdealHingeYs(doorBaseY, doorH, hingeCount, minAllowedY);
  const safeMinY = doorBaseY + Math.min(54, doorH * 0.12);
  const safeMaxY = doorBaseY + doorH - Math.min(54, doorH * 0.12);

  const isFree = (y: number, placed: number[]): boolean => {
    if (y < safeMinY || y > safeMaxY) return false;
    for (const [bMin, bMax] of obstacles) {
      if (y >= bMin && y <= bMax) return false;
    }
    for (const py of placed) {
      if (Math.abs(y - py) < 52) return false;
    }
    return true;
  };

  const clearanceScore = (y: number, placed: number[]): number => {
    let bestDist = Infinity;
    for (const [bMin, bMax] of obstacles) {
      if (y >= bMin && y <= bMax) {
        bestDist = Math.min(bestDist, -Math.min(y - bMin, bMax - y));
      } else {
        const d = y < bMin ? bMin - y : y - bMax;
        bestDist = Math.min(bestDist, d);
      }
    }
    for (const py of placed) {
      if (Math.abs(y - py) < 48) bestDist = Math.min(bestDist, Math.abs(y - py) - 48);
    }
    return bestDist;
  };

  const placed: number[] = [];
  for (const targetY of idealYs) {
    let chosen: number | null = null;
    for (let delta = 0; delta <= 280; delta += 6) {
      const cands = delta === 0 ? [targetY] : [targetY + delta, targetY - delta];
      for (const c of cands) {
        if (isFree(c, placed)) {
          chosen = Math.round(c);
          break;
        }
      }
      if (chosen !== null) break;
    }
    if (chosen === null) {
      let bestY = Math.min(safeMaxY, Math.max(safeMinY, targetY));
      let bestScore = -Infinity;
      for (let c = safeMinY; c <= safeMaxY; c += 8) {
        const sc = clearanceScore(c, placed);
        if (sc > bestScore) {
          bestScore = sc;
          bestY = c;
        }
      }
      chosen = Math.round(bestY);
    }
    placed.push(chosen);
  }
  return placed.sort((a, b) => a - b);
}

function resolveShelfYPositions(
  shelfCount: number,
  startY: number,
  endY: number,
  shelfThick: number,
  avoidHingeYs: number[],
  extraBlockedYs: number[] = [],
): number[] {
  if (shelfCount <= 0) return [];
  const totalSpan = endY - startY;
  const minOuterClear = 12;
  if (totalSpan < shelfThick + minOuterClear * 2) return [];
  const minStep = shelfThick + 14;
  const fittableCount = Math.min(
    shelfCount,
    Math.max(1, Math.floor((totalSpan - minOuterClear) / minStep)),
  );
  const totalClear = Math.max(0, totalSpan - fittableCount * shelfThick);
  const equalGap = totalClear / (fittableCount + 1);

  const blockedZones: [number, number][] = [
    ...avoidHingeYs.map((hy): [number, number] => [hy - 28, hy + 28]),
    ...extraBlockedYs.map((ey): [number, number] => [
      ey - 22,
      ey + Math.max(24, shelfThick + 18),
    ]),
  ];

  const minMargin = Math.min(40, Math.max(minOuterClear, Math.floor(equalGap * 0.45)));
  const minGapBetween = Math.min(60, Math.max(14, Math.floor(equalGap * 0.55)));
  const minShelf = startY + minMargin;
  const maxShelf = Math.max(minShelf, endY - shelfThick - minMargin);

  const isShelfClear = (y: number) => {
    const sTop = y + shelfThick;
    for (const [bMin, bMax] of blockedZones) {
      if (sTop >= bMin && y <= bMax) return false;
    }
    return true;
  };

  const result: number[] = [];
  for (let s = 0; s < fittableCount; s++) {
    const idealY = Math.round(startY + (s + 1) * equalGap + s * shelfThick);
    const prevY = result[result.length - 1];
    const loBound =
      prevY !== undefined ? Math.max(minShelf, prevY + shelfThick + minGapBetween) : minShelf;
    if (loBound > endY - shelfThick - minOuterClear) break;
    const rawHi = maxShelf - (fittableCount - 1 - s) * (shelfThick + minGapBetween);
    const hiBound = Math.min(maxShelf, Math.max(loBound, rawHi));

    let chosen = Math.min(Math.max(idealY, loBound), hiBound);
    if (!isShelfClear(chosen)) {
      let found: number | null = null;
      const maxSearch = Math.max(96, Math.round(equalGap * 0.8));
      for (let delta = 4; delta <= maxSearch; delta += 4) {
        const cands = [chosen + delta, chosen - delta];
        for (const c of cands) {
          if (c >= loBound && c <= hiBound && isShelfClear(c)) {
            found = c;
            break;
          }
        }
        if (found !== null) break;
      }
      if (found !== null) {
        chosen = Math.round(found);
      } else {
        let bestY = chosen;
        let bestClear = -Infinity;
        for (let c = loBound; c <= hiBound; c += 4) {
          const cTop = c + shelfThick;
          let minD = Infinity;
          for (const [bMin, bMax] of blockedZones) {
            if (cTop >= bMin && c <= bMax) {
              minD = Math.min(minD, -Math.min(cTop - bMin, bMax - c));
            } else {
              minD = Math.min(minD, cTop < bMin ? bMin - cTop : c - bMax);
            }
          }
          if (minD > bestClear) {
            bestClear = minD;
            bestY = c;
          }
        }
        chosen = Math.round(bestY);
      }
    }
    result.push(chosen);
  }
  return result;
}

const WORKTOP_CHAIN_TYPES = new Set<CabinetSpec['type']>([
  'base',
  'drawer',
  'sink',
  'oven_hob',
  'blind_corner',
  'spice_rack',
  'wine_wood',
  'wine_steel',
  'bin',
  'washing_machine',
]);

function getContiguousWorktopSpan(
  cab: CabinetSpec,
  run: RoomRun,
): {
  emit: boolean;
  startWorldX: number;
  spanWidth: number;
  hasSinkCutout: boolean;
  hasHobCutout: boolean;
  overhangLeft: number;
  overhangRight: number;
} {
  const wt = cab.worktop;
  const fpSelf = getCabinetTotalFootprint(cab);
  const selfSpan = fpSelf.totalWidth;
  if (!wt?.enabled || !WORKTOP_CHAIN_TYPES.has(cab.type)) {
    return {
      emit: Boolean(wt?.enabled),
      startWorldX: cab.x,
      spanWidth: selfSpan,
      hasSinkCutout: cab.type === 'sink',
      hasHobCutout: cab.type === 'oven_hob',
      overhangLeft: wt?.overhangLeft ?? 0,
      overhangRight: wt?.overhangRight ?? 0,
    };
  }

  const cabZ = cab.z ?? cab.islandZ ?? 0;
  const cabRot = ((cab.rotationY ?? 0) % 360 + 360) % 360;
  if (Math.abs(cabRot) > 1) {
    return {
      emit: true,
      startWorldX: cab.x,
      spanWidth: selfSpan,
      hasSinkCutout: cab.type === 'sink',
      hasHobCutout: cab.type === 'oven_hob',
      overhangLeft: wt.overhangLeft,
      overhangRight: wt.overhangRight,
    };
  }

  const compatible = run.cabinets
    .map((c, idx) => ({ c, idx, fp: getCabinetTotalFootprint(c) }))
    .filter(({ c, fp }) => {
      if (!WORKTOP_CHAIN_TYPES.has(c.type)) {
        return false;
      }
      if (Math.abs((c.z ?? c.islandZ ?? 0) - cabZ) > 5) return false;
      if (Math.abs((((c.rotationY ?? 0) % 360) + 360) % 360) > 1) return false;
      const cwt = c.worktop;
      if (!cwt?.enabled) return false;
      if (Math.abs(fp.topY - fpSelf.topY) > 2) return false;
      if (Math.abs(c.depth - cab.depth) > 2) return false;
      return (
        cwt.material === wt.material &&
        cwt.profile === wt.profile &&
        cwt.patternId === wt.patternId &&
        Math.abs(cwt.thickness - wt.thickness) <= 0.5 &&
        Math.abs(cwt.overhangFront - wt.overhangFront) <= 1 &&
        (cwt.slabWidthMm ?? 600) === (wt.slabWidthMm ?? 600)
      );
    })
    .sort((a, b) => a.c.x - b.c.x || a.idx - b.idx);

  const chains: typeof compatible[] = [];
  for (const item of compatible) {
    const cur = chains[chains.length - 1];
    if (!cur) {
      chains.push([item]);
      continue;
    }
    const prev = cur[cur.length - 1];
    if (Math.abs(item.c.x - (prev.c.x + prev.fp.totalWidth)) <= 5) {
      cur.push(item);
    } else {
      chains.push([item]);
    }
  }

  const myChain = chains.find((ch) => ch.some((item) => item.c.id === cab.id));
  if (!myChain || myChain.length <= 1) {
    return {
      emit: true,
      startWorldX: cab.x,
      spanWidth: selfSpan,
      hasSinkCutout: cab.type === 'sink',
      hasHobCutout: cab.type === 'oven_hob',
      overhangLeft: wt.overhangLeft,
      overhangRight: wt.overhangRight,
    };
  }

  const first = myChain[0];
  const last = myChain[myChain.length - 1];
  const startWorldX = first.c.x;
  const endWorldX = last.c.x + last.fp.totalWidth;
  return {
    emit: first.c.id === cab.id,
    startWorldX,
    spanWidth: Math.max(selfSpan, endWorldX - startWorldX),
    hasSinkCutout: myChain.some((item) => item.c.type === 'sink'),
    hasHobCutout: myChain.some((item) => item.c.type === 'oven_hob'),
    overhangLeft: first.c.worktop?.overhangLeft ?? 0,
    overhangRight: last.c.worktop?.overhangRight ?? 0,
  };
}

export function getIslandBoxZSpan(cab: CabinetSpec): {
  boxStartZ: number;
  boxDepth: number;
  wtFront: number;
  wtBack: number;
} {
  if (cab.type !== 'island') {
    return { boxStartZ: 0, boxDepth: cab.depth, wtFront: 0, wtBack: 0 };
  }
  const td = cab.materials.doorThickness;
  const tbReserve = cab.materials.backMount === 'nailed' ? Math.max(1, cab.materials.backThickness ?? 3) : 0;
  const wtFront = Math.max(0, cab.worktop?.overhangFront ?? 20);
  const wtBack = Math.max(0, cab.worktop?.overhangBack ?? 0);
  // Reserve td + nailed Masonite (if any) behind carcass so cladding & nailed back sit cleanly behind carcass
  const boxStartZ = Math.max(td + tbReserve, wtBack);
  const boxDepth = Math.max(280, cab.depth - wtFront - boxStartZ);
  return { boxStartZ, boxDepth, wtFront, wtBack };
}

export function getEffectiveHangingRailWorldY(cab: CabinetSpec): number {
  const tc = cab.materials.carcassThickness;
  const kickH = cab.kickplate.enabled ? cab.kickplate.height : 0;
  const boxY = cab.elevation + kickH;
  const hasSuitcase =
    cab.type === 'wardrobe' && cab.suitcaseBox.enabled && cab.suitcaseBox.height > 120;
  const suitcaseH = hasSuitcase ? Math.min(cab.height - 400, cab.suitcaseBox.height) : 0;
  const mainBoxH = cab.height - suitcaseH;
  const maxLocalH = Math.max(tc + 120, mainBoxH - tc - 40);
  const localRailY = Math.max(tc + 80, Math.min(maxLocalH, cab.hangingRailHeight));
  return boxY + localRailY;
}

export function generateCabinetPanels(
  cab: CabinetSpec,
  run: RoomRun,
  colors: MelamineColor[],
  sheetSettings?: SheetSettings,
): GeneratedPanel[] {
  const panels: GeneratedPanel[] = [];
  const mat = cab.materials;
  const backCfg = resolveBackConstruction(cab);
  const backMethod = backCfg.settings.method;
  const plinthSpec = resolvePlinthSpec(cab);
  const cleatSpec = resolveCleatSpec(cab);
  const smartJoinSpec = resolveSmartJoinSpec(cab);
  const usableSheetLength = getUsableSheetLengthMm(sheetSettings);
  const tc = mat.carcassThickness;
  const ts = mat.shelfThickness;
  const td = mat.doorThickness;
  const tg = mat.gableThickness ?? mat.carcassThickness;
  const tfT = mat.topFillerThickness ?? mat.carcassThickness;
  const kpWoodT = mat.kickplateThickness ?? cab.kickplate.woodThickness;
  const tb = backCfg.settings.masoniteThickness;
  const edgT = mat.edgingThickness;
  const doorEdgT = mat.doorEdgingThickness ?? 1;
  const gableEdgT = mat.gableEdgingThickness ?? edgT;
  const topFillerEdgT = mat.topFillerEdgingThickness ?? edgT;
  const kickplateEdgT = mat.kickplateEdgingThickness ?? edgT;
  const edgColorId = mat.edgingColorId || mat.doorColorId;

  const carcassColor = resolveMelamineColor(colors, mat.carcassColorId);
  const doorColor = resolveMelamineColor(colors, mat.doorColorId);
  const interiorColor = resolveMelamineColor(colors, mat.interiorColorId);

  const defaultGrainCarcass: GrainDirection = carcassColor.isWoodgrain ? 'lengthwise' : 'none';
  const defaultGrainDoor: GrainDirection = doorColor.isWoodgrain ? 'lengthwise' : 'none';
  const defaultGrainInterior: GrainDirection = interiorColor.isWoodgrain ? 'lengthwise' : 'none';

  const makePanel = (
    partKey: string,
    name: string,
    category: GeneratedPanel['category'],
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    cutLength: number,
    cutWidth: number,
    thickness: number,
    colorId: string,
    defaultEdging: EdgeSpec,
    defaultGrain: GrainDirection,
    extra: Partial<GeneratedPanel> = {},
  ) => {
    const ov = cab.partOverrides?.[partKey];
    const inferred = inferComponentOrientation(partKey);
    const orientation: ComponentOrientation =
      ov?.orientationOverride ?? inferred.orientation;
    const verticalFaceAxis: VerticalFaceAxis = inferred.verticalFaceAxis;
    const swapWL = Boolean(ov?.swapWL);
    const isDouble = Boolean(ov?.doubleBoard);
    const effThick = isDouble ? thickness * 2 : thickness;
    const mergedEdgingBase = mergeEdge(defaultEdging, ov?.edging);
    const mergedEdging: EdgeSpec = isDouble
      ? { ...mergedEdgingBase, wideThickness: effThick }
      : mergedEdgingBase;
    const doorStyleVal = category === 'door' ? (cab.doorStyle ?? 'solid_wood') : undefined;
    const isAluDoor = category === 'door' && doorStyleVal === 'alu_tinted_glass';
    const doorEdgeT = mergedEdging.thickness ?? 0;
    let deductRawL = 0;
    let deductRawW = 0;
    if (category === 'door' && !isAluDoor && doorEdgeT > 0) {
      const eTop = Boolean(mergedEdging.top ?? mergedEdging.front);
      const eBot = Boolean(mergedEdging.bottom ?? mergedEdging.back);
      const eLeft = Boolean(mergedEdging.left);
      const eRight = Boolean(mergedEdging.right);
      if (orientation === 'vertical') {
        deductRawL = (eTop ? doorEdgeT : 0) + (eBot ? doorEdgeT : 0);
        deductRawW = (eLeft ? doorEdgeT : 0) + (eRight ? doorEdgeT : 0);
      } else {
        deductRawL = (eLeft ? doorEdgeT : 0) + (eRight ? doorEdgeT : 0);
        deductRawW =
          (Boolean(mergedEdging.front) ? doorEdgeT : 0) +
          (Boolean(mergedEdging.back) ? doorEdgeT : 0);
      }
    }
    const rawL = Math.max(10, Math.round(cutLength - deductRawL));
    const rawW = Math.max(10, Math.round(cutWidth - deductRawW));
    const widthW = swapWL ? rawL : rawW;
    const lengthL = swapWL ? rawW : rawL;
    const renderW = isDouble && Math.abs(w - thickness) < 0.5 ? effThick : w;
    const renderH = isDouble && Math.abs(h - thickness) < 0.5 ? effThick : h;
    const renderD = isDouble && Math.abs(d - thickness) < 0.5 ? effThick : d;
    const renderY =
      isDouble &&
      Math.abs(h - thickness) < 0.5 &&
      (partKey === 'carcass_top' || partKey === 'desk_top')
        ? y - thickness
        : y;

    const autoGrooveSpec =
      'grooveSpec' in extra ? extra.grooveSpec : buildPanelGrooveSpec(cab, partKey);
    panels.push({
      partKey,
      cabinetId: cab.id,
      cabinetName: cab.name,
      runId: run.id,
      runName: run.name,
      name: isDouble ? `${name} (2-Board ${effThick}mm)` : name,
      category,
      x,
      y: renderY,
      z,
      w: Math.max(1, renderW),
      h: Math.max(1, renderH),
      d: Math.max(1, renderD),
      cutLength: lengthL,
      cutWidth: widthW,
      widthW,
      lengthL,
      orientation,
      verticalFaceAxis,
      swapWL,
      thickness,
      colorId,
      edging: mergedEdging,
      grain: ov?.grain ?? defaultGrain,
      backMethod,
      ...(isDouble ? { isDoubleBoard: true, doubleBoardQty: 2 } : {}),
      ...(autoGrooveSpec ? { grooveSpec: autoGrooveSpec } : {}),
      ...(category === 'door'
        ? {
            doorStyle: doorStyleVal,
            isGlazingOnly: doorStyleVal === 'alu_tinted_glass',
          }
        : {}),
      ...extra,
    });
  };

  // Horizontal front edge only (e.g. shelves, carcass tops/bottoms -> 0W 1L)
  const frontOnlyEdge: EdgeSpec = {
    front: true,
    back: false,
    left: false,
    right: false,
    thickness: edgT,
    colorId: edgColorId,
  };
  // Vertical front edge only (e.g. interior gables, dividers, drawer sides -> 0W 1L)
  const verticalFrontOnlyEdge: EdgeSpec = {
    front: false,
    back: false,
    top: false,
    bottom: false,
    left: true,
    right: false,
    thickness: edgT,
    colorId: edgColorId,
  };
  // Vertical top edge only (e.g. drawer backs -> 1W 0L)
  const verticalTopOnlyEdge: EdgeSpec = {
    front: true,
    back: false,
    top: true,
    bottom: false,
    left: false,
    right: false,
    thickness: edgT,
    colorId: edgColorId,
  };
  const allFourEdge: EdgeSpec = {
    front: true,
    back: true,
    top: true,
    bottom: true,
    left: true,
    right: true,
    thickness: edgT,
    colorId: edgColorId,
  };
  const doorAllFourEdge: EdgeSpec = {
    front: true,
    back: true,
    top: true,
    bottom: true,
    left: true,
    right: true,
    thickness: doorEdgT,
    colorId: edgColorId,
  };
  const topFillerEdge: EdgeSpec = {
    front: false,
    back: true,
    top: false,
    bottom: true,
    left: true,
    right: true,
    thickness: topFillerEdgT,
    colorId: edgColorId,
  };
  const noEdge: EdgeSpec = {
    front: false,
    back: false,
    top: false,
    bottom: false,
    left: false,
    right: false,
    thickness: edgT,
    colorId: edgColorId,
  };
  // Kickplates & plinth support boxes do not receive edging
  const kickplateEdge: EdgeSpec = noEdge;

  const leftGableDouble = Boolean(cab.partOverrides?.['exposed_gable_left']?.doubleBoard);
  const rightGableDouble = Boolean(cab.partOverrides?.['exposed_gable_right']?.doubleBoard);
  const leftGableW = cab.leftExposedGable?.enabled ? tg * (leftGableDouble ? 2 : 1) : 0;
  const rightGableW = cab.rightExposedGable?.enabled ? tg * (rightGableDouble ? 2 : 1) : 0;
  const leftFillerW = cab.leftFiller.enabled ? cab.leftFiller.width : 0;
  const rightFillerW = cab.rightFiller.enabled ? cab.rightFiller.width : 0;
  const kickH = cab.kickplate.enabled ? cab.kickplate.height : 0;
  const boxX = leftGableW + leftFillerW; // Carcass starts after exposed gable + left filler
  const boxY = cab.elevation + kickH;
  const backOffsetZ = 0; // Carcass stays full cab.depth; Nailed Masonite mounts behind at -tb, Grooved sits at grooveSetback

  const matchDoorGable = cab.exposedGableMatchDoor !== false;
  const gableColorId = matchDoorGable
    ? mat.doorColorId
    : mat.gableColorId || mat.doorColorId;
  const gableColor = resolveMelamineColor(colors, gableColorId);
  const gableGrain: GrainDirection = gableColor.isWoodgrain ? 'lengthwise' : 'none';
  const defaultGrainDoorHoriz: GrainDirection = doorColor.isWoodgrain ? 'cross' : 'none';
  const defaultGrainInteriorHoriz: GrainDirection = interiorColor.isWoodgrain ? 'cross' : 'none';
  const defaultGrainCarcassHoriz: GrainDirection = carcassColor.isWoodgrain ? 'cross' : 'none';
  const gableEdgingColorId =
    mat.gableEdgingColorId ||
    (matchDoorGable ? mat.edgingColorId || mat.doorColorId : gableColorId);
  const leftCarcassGableEdge: EdgeSpec = {
    ...verticalFrontOnlyEdge,
    colorId:
      !cab.leftExposedGable?.enabled && mat.gableEdgingColorId
        ? mat.gableEdgingColorId
        : edgColorId,
  };
  const rightCarcassGableEdge: EdgeSpec = {
    ...verticalFrontOnlyEdge,
    colorId:
      !cab.rightExposedGable?.enabled && mat.gableEdgingColorId
        ? mat.gableEdgingColorId
        : edgColorId,
  };

  const isWardrobe = cab.type === 'wardrobe' || cab.type === 'broom_closet';
  const isTopCupboard =
    cab.type === 'wall' ||
    cab.type === 'corner_wall' ||
    cab.type === 'microwave' ||
    cab.type === 'extractor_top' ||
    cab.elevation > 400;

  const appendExposedEndGables = (leftDepth: number, rightDepth: number) => {
    const baseHeight = cab.height + (cab.kickplate.enabled ? kickH : 0);
    const gableY = cab.elevation;
    const gableZ = backMethod === 'nailed' ? -tb : 0;
    let gableH = baseHeight;

    if (isWardrobe) {
      // Wardrobes: gable reaches all the way from base to ceiling
      gableH = Math.max(baseHeight, run.wallHeight - cab.elevation);
    } else if (isTopCupboard) {
      // Top cupboards: gable starts at cupboard bottom and ends at cupboard top + top infill only
      const topInfillH = cab.topFiller.enabled
        ? cab.topFiller.autoHeight
          ? Math.max(0, run.wallHeight - (boxY + cab.height))
          : Math.max(0, cab.topFiller.manualHeight)
        : 0;
      gableH = baseHeight + topInfillH;
    }

    // Wall-backed gables: ONLY 1 side exposed (Front L -> 0W 1L).
    // Kitchen exposed gables (front & back exposed): 2 sides exposed (Front L + Back L -> 0W 2L).
    const makeExposedGableEdge = (exposedFrontBack?: boolean): EdgeSpec => ({
      front: false,
      back: false,
      top: false,
      bottom: false,
      left: true,
      right: Boolean(exposedFrontBack),
      thickness: gableEdgT,
      colorId: gableEdgingColorId,
    });

    if (cab.leftExposedGable?.enabled) {
      const exp2L = Boolean(cab.leftExposedGable.exposedFrontBack);
      makePanel(
        'exposed_gable_left',
        matchDoorGable
          ? exp2L
            ? 'Added End Gable L (2L Exposed)'
            : 'Added End Gable L (Door Match)'
          : 'Added End Gable L',
        'filler',
        0,
        gableY,
        gableZ,
        tg,
        gableH,
        leftDepth,
        gableH,
        leftDepth,
        tg,
        gableColorId,
        makeExposedGableEdge(exp2L),
        gableGrain,
      );
    }
    if (cab.rightExposedGable?.enabled) {
      const exp2L = Boolean(cab.rightExposedGable.exposedFrontBack);
      makePanel(
        'exposed_gable_right',
        matchDoorGable
          ? exp2L
            ? 'Added End Gable R (2L Exposed)'
            : 'Added End Gable R (Door Match)'
          : 'Added End Gable R',
        'filler',
        boxX + cab.width + rightFillerW,
        gableY,
        gableZ,
        tg,
        gableH,
        rightDepth,
        gableH,
        rightDepth,
        tg,
        gableColorId,
        makeExposedGableEdge(exp2L),
        gableGrain,
      );
    }
  };

  // Dedicated 900x900 L-Shaped Kitchen Corner Base Cabinet OR Corner Top Cupboard
  if (cab.type === 'corner' || cab.type === 'corner_wall') {
    const isCornerWall = cab.type === 'corner_wall';
    const W = Math.max(isCornerWall ? 500 : 700, cab.width);
    const L = Math.max(isCornerWall ? 500 : 700, cab.cornerReturnLength ?? (isCornerWall ? 600 : 900));
    const D = Math.min(W - 140, L - 140, Math.max(isCornerWall ? 260 : 400, cab.depth));
    const interiorBackClearZ = backCfg.interiorBackClearZ;

    // 1. Pre-Built Base Platform & L-Shaped Kickplate (same height kickH so carcass rests on top)
    if (cab.kickplate.enabled && kickH > 0) {
      const kpThick = cab.kickplate.material === 'wood' ? kpWoodT : 14;
      const sb = Math.min(120, Math.max(0, cab.kickplate.setback));
      const kx = boxX + D - sb - kpThick;
      const kz = D - sb - kpThick;
      const cornerKpEdge: EdgeSpec = kickplateEdge;
      makePanel(
        'corner_kickplate_z',
        cab.kickplate.material === 'aluminium'
          ? `Alu Kickplate L (${cab.kickplate.aluminiumFinish})`
          : 'Corner Kickplate L',
        'kickplate',
        kx,
        cab.elevation,
        kz,
        kpThick,
        kickH,
        L - kz,
        kickH,
        L - kz,
        kpThick,
        mat.doorColorId,
        cornerKpEdge,
        defaultGrainDoorHoriz,
        {
          isAluminium: cab.kickplate.material === 'aluminium',
          aluminiumFinish: cab.kickplate.aluminiumFinish,
        },
      );
      makePanel(
        'corner_kickplate_x',
        cab.kickplate.material === 'aluminium'
          ? `Alu Kickplate R (${cab.kickplate.aluminiumFinish})`
          : 'Corner Kickplate R',
        'kickplate',
        kx + kpThick,
        cab.elevation,
        kz,
        W - (D - sb),
        kickH,
        kpThick,
        kickH,
        W - (D - sb),
        kpThick,
        mat.doorColorId,
        cornerKpEdge,
        defaultGrainDoorHoriz,
        {
          isAluminium: cab.kickplate.material === 'aluminium',
          aluminiumFinish: cab.kickplate.aluminiumFinish,
        },
      );

      // Structural wooden plinth frame behind alu extrusions
      const isAlu = cab.kickplate.material === 'aluminium';
      const frontBoundX = isAlu ? kx - tc : kx;
      const frontBoundZ = isAlu ? kz - tc : kz;
      if (isAlu) {
        makePanel(
          'corner_platform_front_z',
          'Corner Platform Front Rail L',
          'kickplate',
          frontBoundX,
          cab.elevation,
          frontBoundZ,
          tc,
          kickH,
          L - frontBoundZ,
          kickH,
          L - frontBoundZ,
          tc,
          mat.carcassColorId,
          noEdge,
          'none',
        );
        makePanel(
          'corner_platform_front_x',
          'Corner Platform Front Rail R',
          'kickplate',
          kx,
          cab.elevation,
          frontBoundZ,
          boxX + W - kx,
          kickH,
          tc,
          kickH,
          boxX + W - kx,
          tc,
          mat.carcassColorId,
          noEdge,
          'none',
        );
      }

      // Rear & cross structural platform members under corner carcass
      makePanel(
        'corner_platform_back_x',
        'Corner Platform Rear Rail X',
        'kickplate',
        boxX,
        cab.elevation,
        backOffsetZ,
        W,
        kickH,
        tc,
        kickH,
        W,
        tc,
        mat.carcassColorId,
        noEdge,
        'none',
      );
      const backZD = Math.max(40, L - backOffsetZ - tc);
      makePanel(
        'corner_platform_back_z',
        'Corner Platform Rear Rail Z',
        'kickplate',
        boxX,
        cab.elevation,
        backOffsetZ + tc,
        tc,
        kickH,
        backZD,
        kickH,
        backZD,
        tc,
        mat.carcassColorId,
        noEdge,
        'none',
      );
      const crossLW = Math.max(40, frontBoundX - (boxX + tc));
      makePanel(
        'corner_platform_cross_l',
        'Corner Platform Cross Tie L',
        'kickplate',
        boxX + tc,
        cab.elevation,
        L - tc,
        crossLW,
        kickH,
        tc,
        kickH,
        crossLW,
        tc,
        mat.carcassColorId,
        noEdge,
        'none',
      );
      const crossRD = Math.max(40, frontBoundZ - (backOffsetZ + tc));
      makePanel(
        'corner_platform_cross_r',
        'Corner Platform Cross Tie R',
        'kickplate',
        boxX + W - tc,
        cab.elevation,
        backOffsetZ + tc,
        tc,
        kickH,
        crossRD,
        kickH,
        crossRD,
        tc,
        mat.carcassColorId,
        noEdge,
        'none',
      );
      makePanel(
        'corner_platform_cross_mid',
        'Corner Platform Center Support',
        'kickplate',
        frontBoundX,
        cab.elevation,
        backOffsetZ + tc,
        tc,
        kickH,
        crossRD,
        kickH,
        crossRD,
        tc,
        mat.carcassColorId,
        noEdge,
        'none',
      );
    }

    // 2. Outer Side Gables (Left full 900mm leg, Left-Wing front end 580mm, Right-Wing end 580mm)
    makePanel(
      'gable_left',
      'Corner Left Outer Gable',
      'carcass',
      boxX,
      boxY,
      backOffsetZ,
      tc,
      cab.height,
      L - backOffsetZ,
      cab.height,
      L - backOffsetZ,
      tc,
      mat.carcassColorId,
      leftCarcassGableEdge,
      defaultGrainCarcass,
    );
    makePanel(
      'gable_left_front',
      'Corner Left Wing End',
      'carcass',
      boxX + tc,
      boxY,
      L - tc,
      D - tc,
      cab.height,
      tc,
      cab.height,
      D - tc,
      tc,
      mat.carcassColorId,
      {
        front: false,
        back: false,
        top: false,
        bottom: false,
        left: false,
        right: true,
        thickness: edgT,
        colorId: leftCarcassGableEdge.colorId,
      },
      defaultGrainCarcass,
    );
    makePanel(
      'gable_right',
      'Corner Right Wing End',
      'carcass',
      boxX + W - tc,
      boxY,
      backOffsetZ,
      tc,
      cab.height,
      D - backOffsetZ,
      cab.height,
      D - backOffsetZ,
      tc,
      mat.carcassColorId,
      rightCarcassGableEdge,
      defaultGrainCarcass,
    );

    // 3. Rear Masonite
    const cornerBackCfg = resolveBackConstructionForMethod({ ...cab, width: W });
    makePanel(
      'back_panel',
      `Corner Masonite (${tb}mm ${backMethod === 'grooved' ? 'Grooved' : 'Nailed'})`,
      'back',
      backMethod === 'grooved'
        ? boxX + tc - cornerBackCfg.engagementPerEdge
        : boxX + cornerBackCfg.settings.nailedBackClearance,
      backMethod === 'grooved'
        ? boxY + tc - cornerBackCfg.engagementPerEdge
        : boxY + cornerBackCfg.settings.nailedBackClearance,
      cornerBackCfg.masoniteZLocal,
      cornerBackCfg.backWidth,
      cornerBackCfg.backHeight,
      tb,
      cornerBackCfg.backHeight,
      cornerBackCfg.backWidth,
      tb,
      mat.interiorColorId,
      noEdge,
      'none',
    );

    // 4. L-Shaped Bottom Panel
    makePanel(
      'corner_bottom',
      `L-Corner Bottom (Notched ${W - D}×${L - D})`,
      'carcass',
      boxX + tc,
      boxY,
      backOffsetZ,
      W - 2 * tc,
      tc,
      L - tc - backOffsetZ,
      W - 2 * tc,
      L - tc - backOffsetZ,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
      {
        lShape: {
          totalW: W - 2 * tc,
          totalD: L - tc - backOffsetZ,
          wingDepth: D - tc,
        },
      },
    );

    // 5. Solid Top (Corner Wall) OR Top 100mm Cleat Stretcher Rails (Base Corner)
    if (cab.type === 'corner_wall') {
      makePanel(
        'corner_top',
        `L-Corner Wall Top (${W}×${L})`,
        'carcass',
        boxX + tc,
        boxY + cab.height - tc,
        backOffsetZ,
        W - 2 * tc,
        tc,
        L - tc - backOffsetZ,
        W - 2 * tc,
        L - tc - backOffsetZ,
        tc,
        mat.carcassColorId,
        frontOnlyEdge,
        defaultGrainCarcass,
        {
          lShape: {
            totalW: W - 2 * tc,
            totalD: L - tc - backOffsetZ,
            wingDepth: D - tc,
          },
        },
      );
    } else {
      const cornerCleatW = Math.min(100, Math.max(40, D - tc));
      makePanel(
        'corner_top_rail_back',
        'Corner Top Rear Cleat (100mm)',
        'carcass',
        boxX + tc,
        boxY + cab.height - tc,
        backOffsetZ,
        W - 2 * tc,
        tc,
        cornerCleatW,
        W - 2 * tc,
        cornerCleatW,
        tc,
        mat.carcassColorId,
        frontOnlyEdge,
        defaultGrainCarcass,
      );
      makePanel(
        'corner_top_rail_x',
        'Corner Top Front Cleat X (100mm)',
        'carcass',
        boxX + D - cornerCleatW,
        boxY + cab.height - tc,
        D - cornerCleatW,
        W - D + cornerCleatW - tc,
        tc,
        cornerCleatW,
        W - D + cornerCleatW - tc,
        cornerCleatW,
        tc,
        mat.carcassColorId,
        frontOnlyEdge,
        defaultGrainCarcass,
      );
      makePanel(
        'corner_top_rail_z',
        'Corner Top Front Cleat Z (100mm)',
        'carcass',
        boxX + D - cornerCleatW,
        boxY + cab.height - tc,
        D,
        cornerCleatW,
        tc,
        L - D - tc,
        L - D - tc,
        cornerCleatW,
        tc,
        mat.carcassColorId,
        frontOnlyEdge,
        defaultGrainCarcass,
      );
    }

    // 6. L-Shaped Shelves (avoid planned 2-hinge positions)
    const cornerDoorBaseY = boxY;
    const cornerDoorH = Math.max(120, cab.height);
    const plannedCornerHingeYs = getIdealHingeYs(cornerDoorBaseY, cornerDoorH, 2);
    const shelfCount = Math.max(0, Math.min(6, cab.shelfCount));
    const cornerShelfYs = resolveShelfYPositions(
      shelfCount,
      boxY + tc,
      boxY + cab.height - tc,
      ts,
      plannedCornerHingeYs,
    );
    const cornerObstacles: [number, number][] = cornerShelfYs.map((sy) => [
      sy - 26,
      sy + ts + 26,
    ]);

    for (let s = 0; s < cornerShelfYs.length; s++) {
      const sy = cornerShelfYs[s];
      makePanel(
        `corner_shelf_${s}`,
        `L-Corner Shelf ${s + 1} (Notched)`,
        'shelf',
        boxX + tc + 1,
        sy,
        interiorBackClearZ,
        W - 2 * tc - 2,
        ts,
        L - tc - interiorBackClearZ - 2,
        W - 2 * tc - 2,
        L - tc - interiorBackClearZ - 2,
        ts,
        mat.interiorColorId,
        frontOnlyEdge,
        defaultGrainInterior,
        {
          lShape: {
            totalW: W - 2 * tc - 2,
            totalD: L - tc - interiorBackClearZ - 2,
            wingDepth: D - tc - interiorBackClearZ - 8,
          },
        },
      );
    }

    // 7. Two Perpendicular Corner Doors (~300mm unequal sizes: one opens before the other)
    if (cab.doorCount > 0) {
      const gap = Math.max(1, cab.doorGap ?? 2);
      const doorBaseY = boxY;
      const doorH = Math.max(120, cab.height);
      const openZ = Math.max(150, L - D);
      const openX = Math.max(150, W - D);
      const lead = cab.cornerLeadDoor ?? 'left';

      let doorW1 = lead === 'left' ? openZ - 2 * gap : Math.max(140, openZ - td - 2 * gap);
      let doorW2 = lead === 'right' ? openX - 2 * gap : Math.max(140, openX - td - 2 * gap);

      if (cab.doorWidthMode === 'custom' && cab.customDoorWidths.length >= 2) {
        doorW1 = Math.max(120, cab.customDoorWidths[0]);
        doorW2 = Math.max(120, cab.customDoorWidths[1]);
      }

      const leftHasHandle = cab.doorCount === 1 || lead === 'left';
      const rightHasHandle = cab.doorCount >= 2 && lead === 'right';
      const cornerHingeCountL = getDoorHingeCount(cab.type, 'corner_door_left', doorH, doorW1, cab);
      const cornerHingeCountR = getDoorHingeCount(cab.type, 'corner_door_right', doorH, doorW2, cab);
      const safeCornerHingeYsL = computeSafeDoorHingeYs(
        doorBaseY,
        doorH,
        cornerHingeCountL,
        cornerObstacles,
      );
      const safeCornerHingeYsR = computeSafeDoorHingeYs(
        doorBaseY,
        doorH,
        cornerHingeCountR,
        cornerObstacles,
      );

      // Door 1 on Left Wing (faces +X, hinged at outer left-wing corner z = L - gap, opens outwards +X)
      makePanel(
        'corner_door_left',
        cab.doorCount === 1
          ? 'Corner Door L (Handle)'
          : `Corner Door L (${leftHasHandle ? 'Handle · Opens 1st' : 'No Handle · Opens 2nd'})`,
        'door',
        boxX + D,
        doorBaseY,
        L - gap - doorW1,
        td,
        doorH,
        doorW1,
        doorH,
        doorW1,
        td,
        mat.doorColorId,
        doorAllFourEdge,
        defaultGrainDoor,
        {
          animRole: 'corner_door_z',
          animId: 'corner_door_0',
          hasHandle: leftHasHandle,
          hingeCount: cornerHingeCountL,
          hingeYs: safeCornerHingeYsL,
          hingeSideDir: 'left',
          cornerDoorOrder: leftHasHandle ? 'lead' : 'second',
          pivotX: boxX + D + td / 2,
          pivotY: doorBaseY + doorH / 2,
          pivotZ: L - gap,
        },
      );

      if (cab.doorCount >= 2) {
        // Door 2 on Right Wing (faces +Z, hinged at right end gable x = W - gap, opens outwards +Z)
        makePanel(
          'corner_door_right',
          `Corner Door R (${rightHasHandle ? 'Handle · Opens 1st' : 'No Handle · Opens 2nd'})`,
          'door',
          boxX + W - gap - doorW2,
          doorBaseY,
          D,
          doorW2,
          doorH,
          td,
          doorH,
          doorW2,
          td,
          mat.doorColorId,
          doorAllFourEdge,
          defaultGrainDoor,
          {
            animRole: 'corner_door_x',
            animId: 'corner_door_1',
            hasHandle: rightHasHandle,
            hingeCount: cornerHingeCountR,
            hingeYs: safeCornerHingeYsR,
            hingeSideDir: 'right',
            cornerDoorOrder: rightHasHandle ? 'lead' : 'second',
            pivotX: boxX + W - gap,
            pivotY: doorBaseY + doorH / 2,
            pivotZ: D + td / 2,
          },
        );
      }
    }

    // Optional L-Shaped Countertop / Worktop
    if (cab.worktop?.enabled) {
      const wt = cab.worktop;
      const wtFront = Math.max(0, wt.overhangFront);
      const wtL = Math.max(0, wt.overhangLeft);
      const wtR = Math.max(0, wt.overhangRight);
      const wtW = W + wtL + wtR;
      const wtD = L + wtFront;
      makePanel(
        'worktop_main',
        `L-Corner Worktop (${wt.material})`,
        'worktop',
        boxX - wtL,
        boxY + cab.height,
        0,
        wtW,
        wt.thickness,
        wtD,
        wtW,
        wtD,
        wt.thickness,
        wt.patternId,
        noEdge,
        'none',
        {
          worktopMaterial: wt.material,
          worktopProfile: wt.profile,
          worktopPatternId: wt.patternId,
          lShape: {
            totalW: wtW,
            totalD: wtD,
            wingDepth: D + wtFront,
            wingWidth: D + wtL + wtFront,
          },
        },
      );
    }

    if (cab.topFiller.enabled) {
      const cabTopY = boxY + cab.height;
      const rawGap = cab.topFiller.autoHeight
        ? Math.max(0, run.wallHeight - cabTopY)
        : cab.topFiller.manualHeight;
      if (rawGap > 5) {
        const tfThickness = tfT;
        const cutWithScribe = rawGap + (cab.topFiller.scribeAllowance || 0);
        const tfColorId =
          cab.topFiller.colorId ||
          (cab.topFiller.useDoorColor ? mat.doorColorId : mat.carcassColorId);
        const tfColorObj = resolveMelamineColor(colors, tfColorId);
        const tfGrain: GrainDirection = tfColorObj.isWoodgrain ? 'cross' : 'none';
        makePanel(
          'corner_top_filler_x',
          `Corner Top Filler R`,
          'filler',
          boxX + D,
          cabTopY,
          Math.max(0, D - cab.topFiller.setback - tfThickness),
          Math.max(60, W - D),
          rawGap,
          tfThickness,
          cutWithScribe,
          Math.max(60, W - D),
          tfThickness,
          tfColorId,
          topFillerEdge,
          tfGrain,
        );
      }
    }

    const cornerLeftGableD = tb + (L - backOffsetZ) + gableEdgT + td + 5.6;
    const cornerRightGableD = tb + (D - backOffsetZ) + gableEdgT + td + 5.6;
    appendExposedEndGables(cornerLeftGableD, cornerRightGableD);
    return panels;
  }

  // Dedicated 900x900 5-sided Chamfered Grocery Corner Pantry (1 Door + Interior Shelves)
  if (cab.type === 'grocery_corner') {
    const W = Math.max(700, cab.width);
    const L = Math.max(700, cab.cornerReturnLength ?? 900);
    const D = Math.min(W - 180, L - 180, Math.max(400, cab.depth));
    const groceryBackCfg = resolveBackConstructionForMethod({ ...cab, width: W });
    const diagLen = Math.hypot(W - D, L - D);
    const diagAngle = Math.atan2(L - D, W - D); // +45deg when symmetric

    // 1. Angled Front Kickplate under diagonal opening
    if (cab.kickplate.enabled && kickH > 0) {
      const kpThick = cab.kickplate.material === 'wood' ? kpWoodT : 14;
      const sb = Math.min(80, Math.max(0, cab.kickplate.setback));
      const nx = Math.sin(diagAngle);
      const nz = Math.cos(diagAngle);
      const ax = boxX + D - nx * sb;
      const az = L - nz * sb;
      makePanel(
        'grocery_kickplate_diag',
        cab.kickplate.material === 'aluminium'
          ? `Alu Kickplate Diag (${cab.kickplate.aluminiumFinish})`
          : 'Grocery Corner Kickplate',
        'kickplate',
        boxX + D,
        cab.elevation,
        L,
        diagLen,
        kickH,
        kpThick,
        kickH,
        diagLen,
        kpThick,
        mat.doorColorId,
        kickplateEdge,
        defaultGrainDoorHoriz,
        {
          isAluminium: cab.kickplate.material === 'aluminium',
          aluminiumFinish: cab.kickplate.aluminiumFinish,
          doorAngleY: diagAngle,
          pivotX: ax,
          pivotY: cab.elevation + kickH / 2,
          pivotZ: az,
        },
      );
    }

    // 2. Outer Side Gables & Rear Masonite
    makePanel(
      'gable_left',
      'Grocery Left Outer Gable',
      'carcass',
      boxX,
      boxY,
      0,
      tc,
      cab.height,
      L,
      cab.height,
      L,
      tc,
      mat.carcassColorId,
      leftCarcassGableEdge,
      defaultGrainCarcass,
    );
    makePanel(
      'gable_left_front',
      'Grocery Left Wing End',
      'carcass',
      boxX + tc,
      boxY,
      L - tc,
      D - tc,
      cab.height,
      tc,
      cab.height,
      D - tc,
      tc,
      mat.carcassColorId,
      {
        front: false,
        back: false,
        top: false,
        bottom: false,
        left: false,
        right: true,
        thickness: edgT,
        colorId: leftCarcassGableEdge.colorId,
      },
      defaultGrainCarcass,
    );
    makePanel(
      'gable_right',
      'Grocery Right Wing End',
      'carcass',
      boxX + W - tc,
      boxY,
      0,
      tc,
      cab.height,
      D,
      cab.height,
      D,
      tc,
      mat.carcassColorId,
      rightCarcassGableEdge,
      defaultGrainCarcass,
    );

    makePanel(
      'back_panel',
      `Grocery Masonite (${tb}mm ${backMethod === 'grooved' ? 'Grooved' : 'Nailed'})`,
      'back',
      backMethod === 'grooved'
        ? boxX + tc - groceryBackCfg.engagementPerEdge
        : boxX + groceryBackCfg.settings.nailedBackClearance,
      backMethod === 'grooved'
        ? boxY + tc - groceryBackCfg.engagementPerEdge
        : boxY + groceryBackCfg.settings.nailedBackClearance,
      groceryBackCfg.masoniteZLocal,
      groceryBackCfg.backWidth,
      groceryBackCfg.backHeight,
      tb,
      groceryBackCfg.backHeight,
      groceryBackCfg.backWidth,
      tb,
      mat.interiorColorId,
      noEdge,
      'none',
    );

    // 3. 5-Sided Pentagon Bottom & Top Panels
    const polyW = W - 2 * tc;
    const polyD = L - tc - backOffsetZ;
    const polyPts: [number, number][] = [
      [0, 0],
      [polyW, 0],
      [polyW, D - tc - backOffsetZ],
      [D - tc, polyD],
      [0, polyD],
    ];
    makePanel(
      'grocery_bottom',
      `Grocery Corner Bottom (${W}×${L})`,
      'carcass',
      boxX + tc,
      boxY,
      backOffsetZ,
      polyW,
      tc,
      polyD,
      polyW,
      polyD,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
      { polygonShape: polyPts },
    );
    makePanel(
      'grocery_top',
      `Grocery Corner Top (${W}×${L})`,
      'carcass',
      boxX + tc,
      boxY + cab.height - tc,
      backOffsetZ,
      polyW,
      tc,
      polyD,
      polyW,
      polyD,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
      { polygonShape: polyPts },
    );

    // 4. 5-Sided Shelves inside Grocery Corner Unit (avoid 4-hinge vertical zones)
    const gDoorBaseY = boxY;
    const gDoorH = Math.max(120, cab.height);
    const plannedGroceryHingeYs = getIdealHingeYs(gDoorBaseY, gDoorH, 4);
    const shelfCount = Math.max(0, Math.min(8, cab.shelfCount));
    const groceryShelfYs = resolveShelfYPositions(
      shelfCount,
      boxY + tc,
      boxY + cab.height - tc,
      ts,
      plannedGroceryHingeYs,
    );
    const groceryObstacles: [number, number][] = groceryShelfYs.map((sy) => [
      sy - 26,
      sy + ts + 26,
    ]);

    const shOffZ = groceryBackCfg.interiorBackClearZ;
    const shPolyW = W - 2 * tc - 2;
    const shPolyD = L - tc - shOffZ - 2;
    const shPts: [number, number][] = [
      [0, 0],
      [shPolyW, 0],
      [shPolyW, Math.max(120, D - tc - shOffZ - 12)],
      [Math.max(120, D - tc - 12), shPolyD],
      [0, shPolyD],
    ];
    for (let s = 0; s < groceryShelfYs.length; s++) {
      const sy = groceryShelfYs[s];
      makePanel(
        `grocery_shelf_${s}`,
        `Grocery Corner Shelf ${s + 1}`,
        'shelf',
        boxX + tc + 1,
        sy,
        shOffZ,
        shPolyW,
        ts,
        shPolyD,
        shPolyW,
        shPolyD,
        ts,
        mat.interiorColorId,
        frontOnlyEdge,
        defaultGrainInterior,
        { polygonShape: shPts },
      );
    }

    // 5. Single Diagonal Front Door (4 hinges on Grocery Corner Pantry)
    if (cab.doorCount > 0) {
      const gap = Math.max(1, cab.doorGap ?? 2);
      const doorBaseY = boxY;
      const doorH = Math.max(120, cab.height);
      const doorW = Math.max(160, diagLen - 2 * gap);
      const hingeRight = cab.hingeSide === 'right';
      const pivotX = hingeRight ? boxX + W : boxX + D;
      const pivotZ = hingeRight ? D : L;
      const gHingeCount = getDoorHingeCount(cab.type, 'door_0', doorH, doorW, cab);
      const safeGroceryHingeYs = computeSafeDoorHingeYs(
        doorBaseY,
        doorH,
        gHingeCount,
        groceryObstacles,
      );

      makePanel(
        'door_0',
        'Grocery Corner Door',
        'door',
        pivotX,
        doorBaseY,
        pivotZ,
        doorW,
        doorH,
        td,
        doorH,
        doorW,
        td,
        mat.doorColorId,
        doorAllFourEdge,
        defaultGrainDoor,
        {
          animRole: hingeRight ? 'door_right' : 'door_left',
          animId: 'door_0',
          hasHandle: true,
          hingeCount: gHingeCount,
          hingeYs: safeGroceryHingeYs,
          hingeSideDir: hingeRight ? 'right' : 'left',
          doorAngleY: diagAngle,
          pivotX,
          pivotY: doorBaseY + doorH / 2,
          pivotZ,
        },
      );
    }

    // Top Ceiling Filler if enabled
    if (cab.topFiller.enabled) {
      const cabTopY = boxY + cab.height;
      const rawGap = cab.topFiller.autoHeight
        ? Math.max(0, run.wallHeight - cabTopY)
        : cab.topFiller.manualHeight;
      if (rawGap > 5) {
        const tfThickness = tfT;
        const cutWithScribe = rawGap + (cab.topFiller.scribeAllowance || 0);
        const tfColorId =
          cab.topFiller.colorId ||
          (cab.topFiller.useDoorColor ? mat.doorColorId : mat.carcassColorId);
        const tfGrainColor = resolveMelamineColor(colors, tfColorId);
        const tfGrain: GrainDirection = tfGrainColor.isWoodgrain ? 'cross' : 'none';
        makePanel(
          'top_filler',
          `Grocery Top Filler (+${cab.topFiller.scribeAllowance}mm scribe)`,
          'filler',
          boxX + D,
          cabTopY,
          L,
          diagLen,
          rawGap,
          tfThickness,
          cutWithScribe,
          diagLen,
          tfThickness,
          tfColorId,
          topFillerEdge,
          tfGrain,
          {
            doorAngleY: diagAngle,
            pivotX: boxX + D,
            pivotY: cabTopY + rawGap / 2,
            pivotZ: L,
          },
        );
      }
    }

    const gcLeftGableD = tb + (L - backOffsetZ) + gableEdgT + td + 5.6;
    const gcRightGableD = tb + (D - backOffsetZ) + gableEdgT + td + 5.6;
    appendExposedEndGables(gcLeftGableD, gcRightGableD);
    return panels;
  }

  // Dedicated Study Desk with Optional Side Pedestal Drawers
  if (cab.type === 'desk') {
    const W = Math.max(800, cab.width);
    const H = Math.max(600, cab.height);
    const D = Math.max(400, cab.depth);
    const pedSide = cab.deskPedestalSide ?? 'right';
    const hasPedestal = pedSide !== 'none' && cab.drawerCount > 0;
    const pedW = hasPedestal ? Math.min(480, Math.max(340, Math.round(W * 0.34))) : 0;
    const gap = Math.max(1, cab.doorGap ?? 2);

    const deskTopDouble = Boolean(cab.partOverrides?.['desk_top']?.doubleBoard);
    const deskTopRenderT = deskTopDouble ? tc * 2 : tc;

    // 1. Desk Top Worksurface (pass base tc; makePanel doubles visually when doubleBoard is on)
    makePanel(
      'desk_top',
      'Desk Top',
      'carcass',
      boxX,
      boxY + H - tc,
      0,
      W,
      tc,
      D,
      W,
      D,
      tc,
      mat.doorColorId,
      allFourEdge,
      defaultGrainDoor,
    );

    // 2. Outer Side Panels (Freestanding -> 2L Front+Back edging; shorten by extra tc when doubleBoard desk_top)
    const leftLegOnPlinth = hasPedestal && pedSide === 'left' && cab.kickplate.enabled && kickH > 0;
    const rightLegOnPlinth = hasPedestal && pedSide === 'right' && cab.kickplate.enabled && kickH > 0;
    const leftLegY = leftLegOnPlinth ? boxY : cab.elevation;
    const leftLegH = leftLegOnPlinth ? H - deskTopRenderT : H + kickH - deskTopRenderT;
    const rightLegY = rightLegOnPlinth ? boxY : cab.elevation;
    const rightLegH = rightLegOnPlinth ? H - deskTopRenderT : H + kickH - deskTopRenderT;
    const deskLegEdgeLeft: EdgeSpec = {
      front: false,
      back: false,
      top: false,
      bottom: false,
      left: true,
      right: true,
      thickness: edgT,
      colorId: leftCarcassGableEdge.colorId,
    };
    const deskLegEdgeRight: EdgeSpec = {
      front: false,
      back: false,
      top: false,
      bottom: false,
      left: true,
      right: true,
      thickness: edgT,
      colorId: rightCarcassGableEdge.colorId,
    };

    makePanel(
      'gable_left',
      'Desk Left Side Panel',
      'carcass',
      boxX,
      leftLegY,
      0,
      tc,
      leftLegH,
      D,
      leftLegH,
      D,
      tc,
      mat.carcassColorId,
      deskLegEdgeLeft,
      defaultGrainCarcass,
      { grooveSpec: hasPedestal && pedSide === 'left' ? buildPanelGrooveSpec(cab, 'gable_left') : undefined },
    );
    makePanel(
      'gable_right',
      'Desk Right Side Panel',
      'carcass',
      boxX + W - tc,
      rightLegY,
      0,
      tc,
      rightLegH,
      D,
      rightLegH,
      D,
      tc,
      mat.carcassColorId,
      deskLegEdgeRight,
      defaultGrainCarcass,
      { grooveSpec: hasPedestal && pedSide === 'right' ? buildPanelGrooveSpec(cab, 'gable_right') : undefined },
    );

    // 3. Modesty Back Panel under knee opening
    const kneeW = hasPedestal ? W - pedW - tc : W - 2 * tc;
    const kneeX = pedSide === 'left' && hasPedestal ? boxX + pedW : boxX + tc;
    const modestyH = Math.round((H - tc) * 0.6);
    makePanel(
      'desk_modesty_back',
      'Desk Modesty Back Panel',
      'back',
      kneeX,
      boxY + H - tc - modestyH,
      20,
      kneeW,
      modestyH,
      tc,
      modestyH,
      kneeW,
      tc,
      mat.carcassColorId,
      { front: true, back: true, top: true, bottom: true, left: false, right: false, thickness: edgT, colorId: edgColorId },
      defaultGrainCarcassHoriz,
    );

    // 4. Optional Pedestal Carcass + Sliding Drawers
    if (hasPedestal) {
      const pedX = pedSide === 'left' ? boxX : boxX + W - pedW;
      const innerPedX = pedX + tc;
      const innerPedW = pedW - 2 * tc;
      const dividerX = pedSide === 'left' ? boxX + pedW - tc : boxX + W - pedW;
      const pedBackCfg = resolveBackConstructionForMethod({ ...cab, width: pedW, height: H, depth: D });

      makePanel(
        'desk_ped_divider',
        'Pedestal Inner Gable',
        'carcass',
        dividerX,
        boxY,
        0,
        tc,
        H - tc,
        D,
        H - tc,
        D,
        tc,
        mat.carcassColorId,
        verticalFrontOnlyEdge,
        defaultGrainCarcass,
      );
      makePanel(
        'desk_ped_bottom',
        'Pedestal Bottom',
        'carcass',
        innerPedX,
        boxY,
        0,
        innerPedW,
        tc,
        D,
        innerPedW,
        D,
        tc,
        mat.carcassColorId,
        frontOnlyEdge,
        defaultGrainCarcass,
      );
      const pedBackW =
        backMethod === 'grooved'
          ? pedBackCfg.backWidth
          : Math.max(40, pedW - 2 * pedBackCfg.settings.nailedBackClearance);
      const pedBackH =
        backMethod === 'grooved'
          ? Math.max(40, H - 2 * tc + pedBackCfg.engagementPerEdge)
          : Math.max(40, H - tc - 2 * pedBackCfg.settings.nailedBackClearance);
      makePanel(
        'back_panel',
        `Pedestal Masonite (${tb}mm ${backMethod === 'grooved' ? 'Grooved' : 'Nailed'})`,
        'back',
        backMethod === 'grooved'
          ? innerPedX - pedBackCfg.engagementPerEdge
          : pedX + pedBackCfg.settings.nailedBackClearance,
        backMethod === 'grooved'
          ? boxY + tc - pedBackCfg.engagementPerEdge
          : boxY + pedBackCfg.settings.nailedBackClearance,
        pedBackCfg.masoniteZLocal,
        pedBackW,
        pedBackH,
        tb,
        pedBackH,
        pedBackW,
        tb,
        mat.interiorColorId,
        noEdge,
        'none',
      );

      if (cab.kickplate.enabled && kickH > 0) {
        const kpThick = cab.kickplate.material === 'wood' ? kpWoodT : 14;
        const kpZ = Math.max(0, D - cab.kickplate.setback - kpThick);
        makePanel(
          'kickplate_front',
          cab.kickplate.material === 'aluminium'
            ? `Alu Kickplate (${cab.kickplate.aluminiumFinish})`
            : 'Desk Pedestal Kickplate',
          'kickplate',
          pedX,
          cab.elevation,
          kpZ,
          pedW,
          kickH,
          kpThick,
          kickH,
          pedW,
          kpThick,
          mat.doorColorId,
          kickplateEdge,
          defaultGrainDoorHoriz,
          {
            isAluminium: cab.kickplate.material === 'aluminium',
            aluminiumFinish: cab.kickplate.aluminiumFinish,
          },
        );
      }

      // Drawers inside desk pedestal (manufacturer runner clearances)
      const drwCount = Math.max(1, Math.min(5, cab.drawerCount));
      const isInsetPed = cab.doorMount === 'inset';
      const drwAvailH = isInsetPed ? Math.max(100, H - 2 * tc - gap) : H - tc;
      const frontW = !isInsetPed ? pedW - gap : innerPedW - 2 * gap;
      const frontX = !isInsetPed ? pedX + gap / 2 : innerPedX + gap;
      const frontZ = !isInsetPed ? D : D - td;
      const pedRunnerEval = evaluateDrawerRunnerForOpening(
        cab,
        innerPedW,
        pedBackCfg.usableInnerDepth,
        false,
      );
      const drwBoxW = pedRunnerEval.boxWidthMm;
      const drwBoxD = Math.max(
        100,
        Math.min(pedBackCfg.usableInnerDepth - (isInsetPed ? td + 15 : 15), pedRunnerEval.boxDepthMm),
      );
      const rawSum = Array.from({ length: drwCount }, (_, i) => cab.drawerHeights[i] ?? 180).reduce((a, b) => a + b, 0);
      let curY = boxY + (isInsetPed ? tc + gap / 2 : 0);

      for (let i = 0; i < drwCount; i++) {
        const rawH = cab.drawerHeights[drwCount - 1 - i] ?? 180;
        const slotH = (rawH / Math.max(100, rawSum)) * drwAvailH;
        const dfH = Math.max(60, slotH - gap);
        const animId = `drawer_${i}`;
        makePanel(
          `drawer_front_${i}`,
          `Desk Drawer Front ${drwCount - i}`,
          'drawer',
          frontX,
          curY + gap / 2,
          frontZ,
          frontW,
          dfH,
          td,
          dfH,
          frontW,
          td,
          mat.doorColorId,
          doorAllFourEdge,
          defaultGrainDoorHoriz,
          { animRole: 'drawer', animId },
        );

        const boxSideH = Math.max(40, dfH - 34);
        const drwBoxY = curY + gap / 2 + 14;
        const drwBoxX = innerPedX + pedRunnerEval.sideClearanceMm;
        const drwBoxZ = isInsetPed ? frontZ - drwBoxD - 1 : D - drwBoxD - 15;

        makePanel(
          `drawer_side_l_${i}`,
          `Desk Drawer ${drwCount - i} Side L`,
          'drawer',
          drwBoxX,
          drwBoxY,
          drwBoxZ,
          tc,
          boxSideH,
          drwBoxD,
          boxSideH,
          drwBoxD,
          tc,
          mat.interiorColorId,
          verticalFrontOnlyEdge,
          'none',
          { animRole: 'drawer', animId },
        );
        makePanel(
          `drawer_side_r_${i}`,
          `Desk Drawer ${drwCount - i} Side R`,
          'drawer',
          drwBoxX + drwBoxW - tc,
          drwBoxY,
          drwBoxZ,
          tc,
          boxSideH,
          drwBoxD,
          boxSideH,
          drwBoxD,
          tc,
          mat.interiorColorId,
          verticalFrontOnlyEdge,
          'none',
          { animRole: 'drawer', animId },
        );
        makePanel(
          `drawer_back_${i}`,
          `Desk Drawer ${drwCount - i} Back`,
          'drawer',
          drwBoxX + tc,
          drwBoxY + tc,
          drwBoxZ,
          drwBoxW - 2 * tc,
          Math.max(40, boxSideH - tc),
          tc,
          Math.max(40, boxSideH - tc),
          drwBoxW - 2 * tc,
          tc,
          mat.interiorColorId,
          verticalTopOnlyEdge,
          'none',
          { animRole: 'drawer', animId },
        );
        makePanel(
          `drawer_bottom_${i}`,
          `Desk Drawer ${drwCount - i} Bottom (Melamine)`,
          'drawer',
          drwBoxX + tc,
          drwBoxY,
          drwBoxZ,
          drwBoxW - 2 * tc,
          tc,
          drwBoxD,
          drwBoxW - 2 * tc,
          drwBoxD,
          tc,
          mat.interiorColorId,
          noEdge,
          defaultGrainInterior,
          { animRole: 'drawer', animId },
        );
        curY += slotH;
      }
    }

    const deskGableD = tb + D + gableEdgT + td + 5.6;
    appendExposedEndGables(deskGableD, deskGableD);
    return panels;
  }

  // Dedicated Washing Machine Open Bay (sides + top cleats + optional worktop; floor-standing open front & rear)
  if (cab.type === 'washing_machine') {
    const innerBayW = Math.max(400, cab.width - 2 * tc);
    makePanel(
      'gable_left',
      'Washer Bay Side L',
      'carcass',
      boxX,
      cab.elevation,
      0,
      tc,
      cab.height,
      cab.depth,
      cab.height,
      cab.depth,
      tc,
      mat.carcassColorId,
      leftCarcassGableEdge,
      defaultGrainCarcass,
    );
    makePanel(
      'gable_right',
      'Washer Bay Side R',
      'carcass',
      boxX + cab.width - tc,
      cab.elevation,
      0,
      tc,
      cab.height,
      cab.depth,
      cab.height,
      cab.depth,
      tc,
      mat.carcassColorId,
      rightCarcassGableEdge,
      defaultGrainCarcass,
    );
    makePanel(
      'top_cleat_front',
      'Washer Bay Front Stretcher',
      'cleat',
      boxX + tc,
      cab.elevation + cab.height - tc,
      cab.depth - 90,
      innerBayW,
      tc,
      90,
      innerBayW,
      90,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
    );
    makePanel(
      'top_cleat_back',
      'Washer Bay Rear Stretcher',
      'cleat',
      boxX + tc,
      cab.elevation + cab.height - tc,
      0,
      innerBayW,
      tc,
      90,
      innerBayW,
      90,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
    );
    if (cab.worktop?.enabled) {
      const wt = cab.worktop;
      const span = getContiguousWorktopSpan(cab, run);
      if (span.emit) {
        const wtWidth = span.spanWidth + span.overhangLeft + span.overhangRight;
        const wtDepth = Math.max(cab.depth + Math.max(0, wt.overhangFront), wt.slabWidthMm ?? 0);
        const startLocalX = span.startWorldX - cab.x - span.overhangLeft;
        makePanel(
          'worktop_main',
          `Kitchen Worktop (${wt.material})`,
          'worktop',
          startLocalX,
          cab.elevation + cab.height,
          0,
          wtWidth,
          wt.thickness,
          wtDepth,
          wtWidth,
          wtDepth,
          wt.thickness,
          wt.patternId,
          noEdge,
          'none',
          {
            worktopMaterial: wt.material,
            worktopProfile: wt.profile,
            worktopPatternId: wt.patternId,
            hasSinkCutout: span.hasSinkCutout,
            hasHobCutout: span.hasHobCutout,
          },
        );
      }
    }
    appendExposedEndGables(cab.depth + gableEdgT + td + 4, cab.depth + gableEdgT + td + 4);
    return panels;
  }

  // Dedicated Fridge Opening (Single or Double Door Alcove + Optional Over-Fridge Top Cupboard)
  if (cab.type === 'fridge_opening') {
    const innerBayW = Math.max(500, cab.width - 2 * tc);
    const gap = Math.max(1, cab.doorGap ?? 2);
    const hasTopCupboard = cab.fridgeTopBox !== false && cab.height >= 2000;
    const alcoveH = hasTopCupboard ? Math.min(cab.height - 240, 1840) : cab.height;
    const topBoxY = cab.elevation + alcoveH;
    const topBoxH = Math.max(0, cab.height - alcoveH);

    makePanel(
      'gable_left',
      `Fridge Surround Gable L (${cab.fridgeMode === 'double' ? 'Double' : 'Single'})`,
      'carcass',
      boxX,
      cab.elevation,
      0,
      tc,
      cab.height,
      cab.depth,
      cab.height,
      cab.depth,
      tc,
      gableColorId,
      leftCarcassGableEdge,
      gableGrain,
    );
    makePanel(
      'gable_right',
      `Fridge Surround Gable R (${cab.fridgeMode === 'double' ? 'Double' : 'Single'})`,
      'carcass',
      boxX + cab.width - tc,
      cab.elevation,
      0,
      tc,
      cab.height,
      cab.depth,
      cab.height,
      cab.depth,
      tc,
      gableColorId,
      rightCarcassGableEdge,
      gableGrain,
    );

    if (hasTopCupboard && topBoxH >= 200) {
      makePanel(
        'fridge_top_bottom',
        'Over-Fridge Cupboard Bottom',
        'carcass',
        boxX + tc,
        topBoxY,
        0,
        innerBayW,
        tc,
        cab.depth,
        innerBayW,
        cab.depth,
        tc,
        mat.carcassColorId,
        frontOnlyEdge,
        defaultGrainCarcass,
      );
      makePanel(
        'carcass_top',
        'Over-Fridge Cupboard Top',
        'carcass',
        boxX + tc,
        cab.elevation + cab.height - tc,
        0,
        innerBayW,
        tc,
        cab.depth,
        innerBayW,
        cab.depth,
        tc,
        mat.carcassColorId,
        frontOnlyEdge,
        defaultGrainCarcass,
      );
      makePanel(
        'rear_top_cleat',
        'Over-Fridge Rear Fixing Cleat (90×16)',
        'cleat',
        boxX + tc,
        cab.elevation + cab.height - tc - 90,
        backCfg.interiorBackClearZ,
        innerBayW,
        90,
        tc,
        90,
        innerBayW,
        tc,
        mat.carcassColorId,
        noEdge,
        'none',
        {
          cleatRole: 'rear_top',
          fixingInstructions:
            cleatSpec.wallSubstrate === 'timber_frame'
              ? 'Secure rear top cleat into timber frame/studs using 4.0×60mm screws above fridge alcove'
              : 'Secure rear top cleat into brick wall using 8mm Fischer plugs + wall screws above fridge alcove',
        },
      );
      const topDoorCount = Math.max(0, Math.min(2, cab.doorCount || 2));
      if (topDoorCount > 0) {
        const dH = Math.max(120, topBoxH);
        const totalSpan = cab.width - 2 * gap;
        const avail = Math.max(80, totalSpan - (topDoorCount - 1) * (2 * gap));
        const dW = Math.round((avail / topDoorCount) * 10) / 10;
        const isTopLift = cab.doorOpeningDirection === 'top_lift_gas';
        let curX = boxX + gap;
        for (let i = 0; i < topDoorCount; i++) {
          const hingeDir = getDoorHingeDirection(cab, i, topDoorCount);
          const hCount = getDoorHingeCount(cab.type, `door_${i}`, dH, dW, cab);
          const safeYs = computeSafeDoorHingeYs(topBoxY, dH, hCount, []);
          makePanel(
            `door_${i}`,
            `Over-Fridge Door ${i + 1}`,
            'door',
            curX,
            topBoxY,
            cab.depth,
            dW,
            dH,
            td,
            dH,
            dW,
            td,
            mat.doorColorId,
            doorAllFourEdge,
            defaultGrainDoor,
            {
              animRole: isTopLift ? 'door_top_lift' : hingeDir === 'left' ? 'door_left' : 'door_right',
              animId: `door_${i}`,
              hasHandle: true,
              doorOpeningDirection: isTopLift ? 'top_lift_gas' : 'hinged',
              hingeCount: hCount,
              hingeYs: safeYs,
              hingeSideDir: hingeDir,
              pivotX: isTopLift ? curX + dW / 2 : hingeDir === 'left' ? curX : curX + dW,
              pivotY: isTopLift ? topBoxY + dH : topBoxY + dH / 2,
              pivotZ: cab.depth + td / 2,
            },
          );
          curX += dW + 2 * gap;
        }
      }
    }

    if (cab.topFiller.enabled) {
      const cabTopY = cab.elevation + cab.height;
      const rawGap = cab.topFiller.autoHeight
        ? Math.max(0, run.wallHeight - cabTopY)
        : cab.topFiller.manualHeight;
      if (rawGap > 5) {
        const tfColorId = cab.topFiller.colorId || (cab.topFiller.useDoorColor ? mat.doorColorId : mat.carcassColorId);
        makePanel(
          'top_filler',
          `Fridge Top Infill`,
          'filler',
          boxX,
          cabTopY,
          Math.max(0, cab.depth - cab.topFiller.setback - tfT),
          cab.width,
          rawGap,
          tfT,
          rawGap + (cab.topFiller.scribeAllowance || 0),
          cab.width,
          tfT,
          tfColorId,
          topFillerEdge,
          defaultGrainDoorHoriz,
        );
      }
    }
    appendExposedEndGables(cab.depth + gableEdgT + td + 4, cab.depth + gableEdgT + td + 4);
    return panels;
  }

  const isIsland = cab.type === 'island';
  const { boxStartZ, boxDepth } = getIslandBoxZSpan(cab);
  const effectiveBackCfg = resolveBackConstructionForMethod({ ...cab, depth: boxDepth });

  const carcassDepth = effectiveBackCfg.carcassDepth;
  const innerW = effectiveBackCfg.innerW;
  const innerH = effectiveBackCfg.innerH;
  const interiorBackClearZ = effectiveBackCfg.interiorBackClearZ;
  const usableInnerDepth = effectiveBackCfg.usableInnerDepth;

  // 1. Kickplate & 4-Sided Structural Plinth Box (continuous across magnetically connected units & smart sheet splitting)
  if (cab.kickplate.enabled && kickH > 0) {
    const kpThick = cab.kickplate.material === 'wood' ? kpWoodT : 14;
    const kpInset = resolveKickplateInsetFromFront(cab);
    const kpZ = boxStartZ + Math.max(0, boxDepth - kpInset - kpThick);
    const kpSpan = getContiguousKickplateSpan(cab, run);

    if (kpSpan.emitFront) {
      const kpPlan = planContinuousComponentSplit({
        assemblyId: `asm_kp_${cab.id}`,
        role: 'kickplate_front',
        totalLengthMm: kpSpan.spanWidth,
        maxPieceLengthMm: cab.kickplate.material === 'aluminium' ? 3000 : usableSheetLength,
        material: cab.kickplate.material === 'aluminium' ? 'aluminium' : 'melamine',
        thicknessMm: kpThick,
        cabinetJunctionXs: kpSpan.junctionOffsetsMm,
        manualJointOffsetsMm: smartJoinSpec.manualJointOffsetsMm,
        baseName:
          cab.kickplate.material === 'aluminium'
            ? `Alu Kickplate (${cab.kickplate.aluminiumFinish})`
            : kpSpan.unitCount > 1
              ? `Continuous Kickplate (${kpSpan.unitCount} units)`
              : 'Kickplate Front',
      });

      const kpFixPts = buildKickplateScrewPoints(
        kpSpan.startLocalX,
        kpSpan.spanWidth,
        cab.elevation,
        kickH,
        kpZ,
      );

      for (const sec of kpPlan.sections) {
        const secKey = sec.partKeySuffix ? `kickplate_front${sec.partKeySuffix}` : 'kickplate_front';
        const secName =
          sec.sectionTotal > 1
            ? `${
                cab.kickplate.material === 'aluminium'
                  ? `Alu Kickplate (${cab.kickplate.aluminiumFinish})`
                  : 'Continuous Kickplate'
              } [${sec.sectionIndex}/${sec.sectionTotal}]`
            : cab.kickplate.material === 'aluminium'
              ? kpSpan.unitCount > 1
                ? `Alu Kickplate (${cab.kickplate.aluminiumFinish} · ${kpSpan.unitCount} units)`
                : `Alu Kickplate (${cab.kickplate.aluminiumFinish})`
              : kpSpan.unitCount > 1
                ? `Continuous Kickplate (${kpSpan.unitCount} units)`
                : 'Kickplate Front';

        makePanel(
          secKey,
          secName,
          'kickplate',
          kpSpan.startLocalX + sec.xOffsetMm,
          cab.elevation,
          kpZ,
          sec.lengthMm,
          kickH,
          kpThick,
          kickH,
          sec.lengthMm,
          kpThick,
          mat.doorColorId,
          kickplateEdge,
          defaultGrainDoorHoriz,
          {
            isAluminium: cab.kickplate.material === 'aluminium',
            aluminiumFinish: cab.kickplate.aluminiumFinish,
            assemblyId: kpPlan.detail.assemblyId,
            sectionIndex: sec.sectionIndex,
            sectionTotal: sec.sectionTotal,
            jointMethod: kpPlan.jointMethod,
            fixingInstructions: `Mount front kickplate to plinth front rail (${kpPlan.instructions})`,
            fixingPoints: kpFixPts,
          },
        );
      }
    }

    // 4-sided structural Plinth Box under all floor-standing cabinets (Base, Sink, Drawer, Tall, Wardrobe, Chest, Island)
    if (kpSpan.chainHasPlinth && kpSpan.emitPlatform) {
      const pT = plinthSpec.boardThickness;
      const isTimberPlinth = plinthSpec.material === 'timber';
      const footDeduct = plinthSpec.levellingFeet ? Math.min(kickH - 40, plinthSpec.levellingFootHeight) : 0;
      const plinthRailH = Math.max(40, kickH - footDeduct);
      const plinthY = cab.elevation + footDeduct;
      const plinthLeftX = kpSpan.startLocalX + plinthSpec.sideInset;
      const plinthSpanW = Math.max(120, kpSpan.spanWidth - 2 * plinthSpec.sideInset);
      const plinthBackZ = boxStartZ + backOffsetZ + plinthSpec.rearInset;
      const plinthFrontRailZ = Math.max(
        plinthBackZ + pT + 40,
        Math.min(kpZ - pT, boxStartZ + boxDepth - plinthSpec.frontInset - pT),
      );
      const sideRailDepth = Math.max(40, plinthFrontRailZ - (plinthBackZ + pT));
      const plinthStockLimit = isTimberPlinth ? Math.max(3000, usableSheetLength) : usableSheetLength;
      const carcassFixPts = buildCarcassToPlinthFixingPoints(cab, plinthSpec, boxX, boxY);
      const fixMethodLabel =
        plinthSpec.fixingMethod === 'l_brackets'
          ? 'Screw down with L-brackets into plinth box rails'
          : plinthSpec.fixingMethod === 'corner_brackets'
            ? 'Secure with corner blocks inside plinth box'
            : 'Screw carcass floor directly into plinth box rails (clear of hinges/runners)';

      // Plinth Front Rail (split cleanly if exceeding sheet/stock length)
      const frontRailPlan = planContinuousComponentSplit({
        assemblyId: `asm_pf_${cab.id}`,
        role: 'plinth_front_rail',
        totalLengthMm: plinthSpanW,
        maxPieceLengthMm: plinthStockLimit,
        material: isTimberPlinth ? 'timber' : 'melamine',
        thicknessMm: pT,
        cabinetJunctionXs: kpSpan.junctionOffsetsMm,
        manualJointOffsetsMm: smartJoinSpec.manualJointOffsetsMm,
        baseName: kpSpan.unitCount > 1 ? `Continuous Plinth Front Rail (${kpSpan.unitCount} units)` : 'Plinth Front Rail',
      });

      for (const sec of frontRailPlan.sections) {
        const sKey = sec.partKeySuffix ? `plinth_front_rail${sec.partKeySuffix}` : 'plinth_front_rail';
        makePanel(
          sKey,
          sec.sectionTotal > 1
            ? `Plinth Front Rail [${sec.sectionIndex}/${sec.sectionTotal}]`
            : kpSpan.unitCount > 1
              ? `Continuous Plinth Front Rail (${kpSpan.unitCount} units)`
              : 'Plinth Front Rail',
          'plinth',
          plinthLeftX + sec.xOffsetMm,
          plinthY,
          plinthFrontRailZ,
          sec.lengthMm,
          plinthRailH,
          pT,
          plinthRailH,
          sec.lengthMm,
          pT,
          mat.carcassColorId,
          noEdge,
          'none',
          {
            boardMaterialKind: isTimberPlinth ? 'timber' : 'melamine',
            isTimber: isTimberPlinth,
            plinthRole: 'front_rail',
            assemblyId: frontRailPlan.detail.assemblyId,
            sectionIndex: sec.sectionIndex,
            sectionTotal: sec.sectionTotal,
            jointMethod: frontRailPlan.jointMethod,
            fixingInstructions: `${fixMethodLabel}. ${frontRailPlan.instructions}`,
            fixingPoints: carcassFixPts,
          },
        );
      }

      // Plinth Rear Rail (split cleanly if exceeding sheet/stock length)
      const backRailPlan = planContinuousComponentSplit({
        assemblyId: `asm_pb_${cab.id}`,
        role: 'plinth_back_rail',
        totalLengthMm: plinthSpanW,
        maxPieceLengthMm: plinthStockLimit,
        material: isTimberPlinth ? 'timber' : 'melamine',
        thicknessMm: pT,
        cabinetJunctionXs: kpSpan.junctionOffsetsMm,
        manualJointOffsetsMm: smartJoinSpec.manualJointOffsetsMm,
        baseName: kpSpan.unitCount > 1 ? `Continuous Plinth Rear Rail (${kpSpan.unitCount} units)` : 'Plinth Rear Rail',
      });

      for (const sec of backRailPlan.sections) {
        const sKey = sec.partKeySuffix ? `plinth_back_rail${sec.partKeySuffix}` : 'plinth_back_rail';
        makePanel(
          sKey,
          sec.sectionTotal > 1
            ? `Plinth Rear Rail [${sec.sectionIndex}/${sec.sectionTotal}]`
            : kpSpan.unitCount > 1
              ? `Continuous Plinth Rear Rail (${kpSpan.unitCount} units)`
              : 'Plinth Rear Rail',
          'plinth',
          plinthLeftX + sec.xOffsetMm,
          plinthY,
          plinthBackZ,
          sec.lengthMm,
          plinthRailH,
          pT,
          plinthRailH,
          sec.lengthMm,
          pT,
          mat.carcassColorId,
          noEdge,
          'none',
          {
            boardMaterialKind: isTimberPlinth ? 'timber' : 'melamine',
            isTimber: isTimberPlinth,
            plinthRole: 'rear_rail',
            assemblyId: backRailPlan.detail.assemblyId,
            sectionIndex: sec.sectionIndex,
            sectionTotal: sec.sectionTotal,
            jointMethod: backRailPlan.jointMethod,
            fixingInstructions: fixMethodLabel,
            fixingPoints: carcassFixPts,
          },
        );
      }

      // Left & Right Outer Plinth Box Side Rails (completes rigid 4-sided rectangular frame)
      makePanel(
        'plinth_left_rail',
        'Plinth Left Side Rail',
        'plinth',
        plinthLeftX,
        plinthY,
        plinthBackZ + pT,
        pT,
        plinthRailH,
        sideRailDepth,
        plinthRailH,
        sideRailDepth,
        pT,
        mat.carcassColorId,
        noEdge,
        'none',
        {
          boardMaterialKind: isTimberPlinth ? 'timber' : 'melamine',
          isTimber: isTimberPlinth,
          plinthRole: 'left_rail',
          fixingInstructions: `Pocket/butt-screw between front & rear plinth rails (${pT}mm ${plinthSpec.material})`,
        },
      );
      makePanel(
        'plinth_right_rail',
        'Plinth Right Side Rail',
        'plinth',
        plinthLeftX + plinthSpanW - pT,
        plinthY,
        plinthBackZ + pT,
        pT,
        plinthRailH,
        sideRailDepth,
        plinthRailH,
        sideRailDepth,
        pT,
        mat.carcassColorId,
        noEdge,
        'none',
        {
          boardMaterialKind: isTimberPlinth ? 'timber' : 'melamine',
          isTimber: isTimberPlinth,
          plinthRole: 'right_rail',
          fixingInstructions: `Pocket/butt-screw between front & rear plinth rails (${pT}mm ${plinthSpec.material})`,
        },
      );

      // Internal Cross-Support Rails (auto-spaced under wide spans & cabinet junctions; zero duplicate rails)
      kpSpan.crossLocalXs.forEach((lx, cIdx) => {
        makePanel(
          `plinth_cross_${cIdx}`,
          kpSpan.unitCount > 1
            ? `Plinth Cross Support ${cIdx + 1}`
            : `Plinth Cross Support ${cIdx + 1}`,
          'plinth',
          lx,
          plinthY,
          plinthBackZ + pT,
          pT,
          plinthRailH,
          sideRailDepth,
          plinthRailH,
          sideRailDepth,
          pT,
          mat.carcassColorId,
          noEdge,
          'none',
          {
            boardMaterialKind: isTimberPlinth ? 'timber' : 'melamine',
            isTimber: isTimberPlinth,
            plinthRole: 'cross_support',
            fixingInstructions: `Fix at ${Math.round(lx)}mm (<= ${plinthSpec.crossSupportSpacing}mm max span)`,
          },
        );
      });
    }

    // Left & Right Kickplate Returns when exposed or explicitly selected
    const returnMode = cab.kickplate.includeReturns ?? 'auto';
    const wantLeftReturn =
      returnMode === 'both' ||
      returnMode === 'left' ||
      (returnMode === 'auto' &&
        kpSpan.includeLeftCleat &&
        !cab.leftExposedGable?.enabled &&
        kpInset >= 12);
    const wantRightReturn =
      returnMode === 'both' ||
      returnMode === 'right' ||
      (returnMode === 'auto' &&
        kpSpan.includeRightCleat &&
        !cab.rightExposedGable?.enabled &&
        kpInset >= 12);

    const returnDepth = Math.max(50, kpInset);
    if (wantLeftReturn && kpSpan.includeLeftCleat) {
      makePanel(
        'kickplate_return_l',
        'Kickplate Left Return',
        'kickplate',
        boxX,
        cab.elevation,
        boxStartZ + Math.max(0, boxDepth - kpInset),
        kpThick,
        kickH,
        returnDepth,
        kickH,
        returnDepth,
        kpThick,
        mat.doorColorId,
        kickplateEdge,
        defaultGrainDoorHoriz,
        {
          isAluminium: cab.kickplate.material === 'aluminium',
          aluminiumFinish: cab.kickplate.aluminiumFinish,
          fixingInstructions: 'Screw/clip removable return flush with carcass side at front plinth corner',
        },
      );
    }
    if (wantRightReturn && kpSpan.includeRightCleat) {
      makePanel(
        'kickplate_return_r',
        'Kickplate Right Return',
        'kickplate',
        boxX + cab.width - kpThick,
        cab.elevation,
        boxStartZ + Math.max(0, boxDepth - kpInset),
        kpThick,
        kickH,
        returnDepth,
        kickH,
        returnDepth,
        kpThick,
        mat.doorColorId,
        kickplateEdge,
        defaultGrainDoorHoriz,
        {
          isAluminium: cab.kickplate.material === 'aluminium',
          aluminiumFinish: cab.kickplate.aluminiumFinish,
          fixingInstructions: 'Screw/clip removable return flush with carcass side at front plinth corner',
        },
      );
    }
  }

  // 2. Carcass Sides (Left & Right Gables -> 0W 1L front edge only)
  makePanel(
    'gable_left',
    'Left Side Gable',
    'carcass',
    boxX,
    boxY,
    boxStartZ + backOffsetZ,
    tc,
    cab.height,
    carcassDepth,
    cab.height,
    carcassDepth,
    tc,
    mat.carcassColorId,
    leftCarcassGableEdge,
    defaultGrainCarcass,
  );
  makePanel(
    'gable_right',
    'Right Side Gable',
    'carcass',
    boxX + cab.width - tc,
    boxY,
    boxStartZ + backOffsetZ,
    tc,
    cab.height,
    carcassDepth,
    cab.height,
    carcassDepth,
    tc,
    mat.carcassColorId,
    rightCarcassGableEdge,
    defaultGrainCarcass,
  );

  // 3. Bottom Panel (Extractor top replaces solid bottom with front/rear aperture rails)
  if (cab.type === 'extractor_top') {
    const railD = Math.min(80, Math.max(40, Math.floor(carcassDepth / 4)));
    makePanel(
      'extractor_bottom_front',
      'Extractor Bottom Front Rail (80mm)',
      'carcass',
      boxX + tc,
      boxY,
      boxStartZ + backOffsetZ + carcassDepth - railD,
      innerW,
      tc,
      railD,
      innerW,
      railD,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
    );
    makePanel(
      'extractor_bottom_rear',
      'Extractor Bottom Rear Rail (80mm)',
      'carcass',
      boxX + tc,
      boxY,
      boxStartZ + backOffsetZ,
      innerW,
      tc,
      railD,
      innerW,
      railD,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
    );
  } else {
    makePanel(
      'carcass_bottom',
      'Carcass Bottom',
      'carcass',
      boxX + tc,
      boxY,
      boxStartZ + backOffsetZ,
      innerW,
      tc,
      carcassDepth,
      innerW,
      carcassDepth,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
    );
  }

  // 4. Top Panel (Solid for Wall/Tall/Wardrobe/Chest/Microwave/Extractor) or Cleats (70mm Sink, 100mm Base/Drawer/Island/Hob/BlindCorner)
  const sinkCleatW = Math.min(
    cleatSpec.sinkTopCleatWidth ?? 70,
    Math.max(40, Math.floor(carcassDepth / 2) - 5),
  );
  const baseCleatW = Math.min(
    cleatSpec.baseTopCleatWidth ?? 100,
    Math.max(40, Math.floor(carcassDepth / 2) - 5),
  );
  if (cab.type === 'sink') {
    makePanel(
      'sink_rail_front',
      `Sink Top Front Cleat (${sinkCleatW}mm)`,
      'carcass',
      boxX + tc,
      boxY + cab.height - tc,
      boxStartZ + backOffsetZ + carcassDepth - sinkCleatW,
      innerW,
      tc,
      sinkCleatW,
      innerW,
      sinkCleatW,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
    );
    makePanel(
      'sink_rail_back',
      `Sink Top Rear Cleat (${sinkCleatW}mm)`,
      'carcass',
      boxX + tc,
      boxY + cab.height - tc,
      boxStartZ + backOffsetZ,
      innerW,
      tc,
      sinkCleatW,
      innerW,
      sinkCleatW,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
    );
  } else if (BASE_KITCHEN_TYPES.has(cab.type)) {
    makePanel(
      'top_cleat_front',
      `Top Front Cleat (${baseCleatW}mm)`,
      'carcass',
      boxX + tc,
      boxY + cab.height - tc,
      boxStartZ + backOffsetZ + carcassDepth - baseCleatW,
      innerW,
      tc,
      baseCleatW,
      innerW,
      baseCleatW,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
    );
    makePanel(
      'top_cleat_back',
      `Top Rear Cleat (${baseCleatW}mm)`,
      'carcass',
      boxX + tc,
      boxY + cab.height - tc,
      boxStartZ + backOffsetZ,
      innerW,
      tc,
      baseCleatW,
      innerW,
      baseCleatW,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
    );
  } else {
    makePanel(
      'carcass_top',
      'Carcass Top',
      'carcass',
      boxX + tc,
      boxY + cab.height - tc,
      boxStartZ + backOffsetZ,
      innerW,
      tc,
      carcassDepth,
      innerW,
      carcassDepth,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
    );
  }

  // 5. Masonite (Grooved vs Nailed) + Decorative Island Back Cladding
  if (isIsland) {
    const nailedRearReserve = backMethod === 'nailed' ? tb : 0;
    makePanel(
      'island_back_cladding',
      'Island Back Decorative Panel',
      'carcass',
      boxX,
      cab.elevation,
      boxStartZ - nailedRearReserve - td,
      cab.width,
      cab.height + (cab.kickplate.enabled ? kickH : 0),
      td,
      cab.height + (cab.kickplate.enabled ? kickH : 0),
      cab.width,
      td,
      mat.doorColorId,
      allFourEdge,
      defaultGrainDoor,
    );
  }
  if (backMethod === 'grooved') {
    makePanel(
      'back_panel',
      `Masonite (${tb}mm Grooved)`,
      'back',
      boxX + tc - effectiveBackCfg.engagementPerEdge,
      boxY + tc - effectiveBackCfg.engagementPerEdge,
      boxStartZ + effectiveBackCfg.masoniteZLocal,
      effectiveBackCfg.backWidth,
      effectiveBackCfg.backHeight,
      tb,
      effectiveBackCfg.backHeight,
      effectiveBackCfg.backWidth,
      tb,
      mat.interiorColorId,
      noEdge,
      'none',
    );
  } else {
    makePanel(
      'back_panel',
      `Masonite (${tb}mm Nailed)`,
      'back',
      boxX + effectiveBackCfg.settings.nailedBackClearance,
      boxY + effectiveBackCfg.settings.nailedBackClearance,
      boxStartZ + effectiveBackCfg.masoniteZLocal,
      effectiveBackCfg.backWidth,
      effectiveBackCfg.backHeight,
      tb,
      effectiveBackCfg.backHeight,
      effectiveBackCfg.backWidth,
      tb,
      mat.interiorColorId,
      noEdge,
      'none',
    );
  }

  // 6. Suitcase Box Fixed Divider Shelf & Interior Front-Closure Clearance
  const drawerCount = Math.max(0, Math.min(6, cab.drawerCount));
  const doorCount = Math.max(0, Math.min(6, cab.doorCount));
  const gap = Math.max(1, cab.doorGap ?? 2);
  const isInsetMount = cab.doorMount === 'inset';
  const hasSuitcase = cab.type === 'wardrobe' && cab.suitcaseBox.enabled && cab.suitcaseBox.height > 120;
  const hasSuitcaseDoors = hasSuitcase && cab.suitcaseBox.doorCount > 0;
  const suitcaseH = hasSuitcase ? Math.min(cab.height - 400, cab.suitcaseBox.height) : 0;
  const mainBoxH = cab.height - suitcaseH;
  const hasFrontInsetClosure =
    isInsetMount && (doorCount > 0 || (drawerCount > 0 && cab.drawersExternal));
  const maxInternalFrontDepth = Math.max(
    80,
    usableInnerDepth - (hasFrontInsetClosure ? td + 2 : 0),
  );

  if (hasSuitcase) {
    const divY = boxY + mainBoxH - tc / 2;
    const suitcaseShelfDepth =
      isInsetMount && !hasSuitcaseDoors && doorCount > 0
        ? maxInternalFrontDepth
        : usableInnerDepth;
    makePanel(
      'suitcase_divider_shelf',
      'Suitcase Box Shelf',
      'carcass',
      boxX + tc,
      divY,
      boxStartZ + interiorBackClearZ,
      innerW,
      tc,
      suitcaseShelfDepth,
      innerW,
      suitcaseShelfDepth,
      tc,
      mat.interiorColorId,
      frontOnlyEdge,
      defaultGrainInterior,
    );
  }

  // Pre-compute external drawer stack height so vertical dividers sit cleanly above external drawers
  const drawerHeightsList: number[] = [];
  for (let i = 0; i < drawerCount; i++) {
    drawerHeightsList.push(cab.drawerHeights[i] ?? 180);
  }
  const rawDrawerSum = drawerHeightsList.reduce((a, b) => a + b, 0);
  const maxExtDrawerBudget =
    doorCount === 0
      ? isInsetMount
        ? Math.max(100, innerH - gap)
        : cab.height
      : Math.max(
          100,
          (hasSuitcase
            ? mainBoxH - (isInsetMount ? tc * 1.5 : 0)
            : isInsetMount
              ? innerH - gap
              : cab.height) - 180,
        );
  const extDrawerScale =
    drawerCount > 0 && cab.drawersExternal && (doorCount === 0 || rawDrawerSum > maxExtDrawerBudget)
      ? maxExtDrawerBudget / Math.max(100, rawDrawerSum)
      : 1;
  const extDrawerStartY = boxY + (isInsetMount ? tc + gap / 2 : 0);
  const externalDrawerScaledTotal =
    drawerCount > 0 && cab.drawersExternal
      ? drawerHeightsList.reduce((acc, h) => acc + h * extDrawerScale, 0)
      : 0;
  const extDrawerClearTopY = extDrawerStartY + externalDrawerScaledTotal;
  const innerMinAboveExtY =
    drawerCount > 0 && cab.drawersExternal
      ? Math.max(boxY + tc, extDrawerClearTopY + (isInsetMount ? gap / 2 : tc))
      : boxY + tc;
  const externalDrawerReserveH = Math.max(0, innerMinAboveExtY - (boxY + tc));

  // 7. Vertical Dividers (Adjustable Height, Depth & Bay Split)
  const bayLayout = computeCabinetBayLayout(cab);
  const { divCount, bayCount, bayWidths, bayLocalOffsets, dividerLocalXs } = bayLayout;
  const bayWidth = bayWidths[0] ?? innerW;
  const divTopLimitY = boxY + (hasSuitcase ? mainBoxH - tc / 2 : cab.height - tc);
  const maxDividerHeight = Math.max(0, divTopLimitY - innerMinAboveExtY);

  // Cap vertical divider beneath lowest full-width custom shelf so it never pierces a full shelf
  const fullCustomShelves = (cab.customShelves ?? []).filter((s) => s.bay === 'full');
  const lowestFullShelfLocalY =
    fullCustomShelves.length > 0
      ? Math.min(...fullCustomShelves.map((s) => boxY + tc + s.y)) - innerMinAboveExtY
      : Infinity;

  let dividerHeight =
    cab.dividerHeightMode === 'custom' && cab.dividerHeight !== undefined
      ? Math.max(80, Math.min(maxDividerHeight, cab.dividerHeight))
      : maxDividerHeight;
  if (lowestFullShelfLocalY < dividerHeight && lowestFullShelfLocalY >= 80) {
    dividerHeight = Math.max(80, lowestFullShelfLocalY);
  }
  const dividerDepth =
    cab.dividerDepth !== undefined
      ? Math.max(80, Math.min(maxInternalFrontDepth, cab.dividerDepth))
      : maxInternalFrontDepth;

  if (maxDividerHeight >= 80) {
    for (let dIdx = 0; dIdx < divCount; dIdx++) {
      const divX = boxX + tc + dividerLocalXs[dIdx];
      makePanel(
        `divider_${dIdx}`,
        `Vertical Divider ${dIdx + 1}`,
        'carcass',
        divX,
        innerMinAboveExtY,
        boxStartZ + interiorBackClearZ,
        tc,
        dividerHeight,
        dividerDepth,
        dividerHeight,
        dividerDepth,
        tc,
        mat.interiorColorId,
        verticalFrontOnlyEdge,
        defaultGrainInterior,
      );
    }
  }

  // 7b. Specialized Structural Interiors (Oven/Hob, Microwave Recess, Wine Pigeon-Hole Grid, Pull-Out Spice/Bin Caddy)
  let specialDoorBaseOverrideY: number | null = null;
  if (cab.type === 'microwave') {
    const recessH = Math.min(cab.height - 200, cab.microwaveRecessHeight ?? 380);
    const mwShelfY = boxY + tc + recessH;
    specialDoorBaseOverrideY = mwShelfY + tc + gap / 2;
    makePanel(
      'microwave_shelf',
      'Microwave Support Shelf',
      'shelf',
      boxX + tc,
      mwShelfY,
      boxStartZ + interiorBackClearZ,
      innerW,
      tc,
      usableInnerDepth,
      innerW,
      usableInnerDepth,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
    );
  }

  if (cab.type === 'oven_hob') {
    const potDrawerSlotH = 160;
    const potFrontH = Math.max(100, potDrawerSlotH - gap);
    const potFrontW = cab.width - gap;
    const potAnimId = 'drawer_0';
    const ovenRunnerEval = evaluateDrawerRunnerForOpening(cab, innerW, usableInnerDepth, false);
    const ovenBoxD = Math.max(150, Math.min(usableInnerDepth - 15, ovenRunnerEval.boxDepthMm));
    const potBoxSideH = Math.max(60, potFrontH - 42);
    const potBoxY = boxY + gap / 2 + 16;
    const potBoxX = boxX + tc + ovenRunnerEval.sideClearanceMm;
    const potBoxZ = boxStartZ + boxDepth - ovenBoxD - 15;
    makePanel(
      'drawer_front_0',
      'Oven Pot Drawer Front',
      'drawer',
      boxX + gap / 2,
      boxY + gap / 2,
      boxStartZ + boxDepth,
      potFrontW,
      potFrontH,
      td,
      potFrontH,
      potFrontW,
      td,
      mat.doorColorId,
      doorAllFourEdge,
      defaultGrainDoorHoriz,
      { animRole: 'drawer', animId: potAnimId },
    );
    makePanel(
      'drawer_side_l_0',
      'Oven Pot Drawer Side L',
      'drawer',
      potBoxX,
      potBoxY,
      potBoxZ,
      tc,
      potBoxSideH,
      ovenBoxD,
      potBoxSideH,
      ovenBoxD,
      tc,
      mat.interiorColorId,
      verticalFrontOnlyEdge,
      'none',
      { animRole: 'drawer', animId: potAnimId },
    );
    makePanel(
      'drawer_side_r_0',
      'Oven Pot Drawer Side R',
      'drawer',
      potBoxX + ovenRunnerEval.boxWidthMm - tc,
      potBoxY,
      potBoxZ,
      tc,
      potBoxSideH,
      ovenBoxD,
      potBoxSideH,
      ovenBoxD,
      tc,
      mat.interiorColorId,
      verticalFrontOnlyEdge,
      'none',
      { animRole: 'drawer', animId: potAnimId },
    );
    makePanel(
      'drawer_back_0',
      'Oven Pot Drawer Back',
      'drawer',
      potBoxX + tc,
      potBoxY + tc,
      potBoxZ,
      ovenRunnerEval.boxWidthMm - 2 * tc,
      Math.max(40, potBoxSideH - tc),
      tc,
      Math.max(40, potBoxSideH - tc),
      ovenRunnerEval.boxWidthMm - 2 * tc,
      tc,
      mat.interiorColorId,
      verticalTopOnlyEdge,
      'none',
      { animRole: 'drawer', animId: potAnimId },
    );
    makePanel(
      'drawer_bottom_0',
      'Oven Pot Drawer Bottom (Melamine)',
      'drawer',
      potBoxX + tc,
      potBoxY,
      potBoxZ,
      ovenRunnerEval.boxWidthMm - 2 * tc,
      tc,
      ovenBoxD,
      ovenRunnerEval.boxWidthMm - 2 * tc,
      ovenBoxD,
      tc,
      mat.interiorColorId,
      noEdge,
      defaultGrainInterior,
      { animRole: 'drawer', animId: potAnimId },
    );
    makePanel(
      'oven_shelf',
      'Built-In Oven Base Shelf (Fixed)',
      'shelf',
      boxX + tc,
      boxY + potDrawerSlotH,
      boxStartZ + interiorBackClearZ,
      innerW,
      tc,
      usableInnerDepth,
      innerW,
      usableInnerDepth,
      tc,
      mat.carcassColorId,
      frontOnlyEdge,
      defaultGrainCarcass,
    );
  }

  if (cab.type === 'wine_wood') {
    const rows = Math.max(2, Math.min(7, cab.wineRackRows ?? 4));
    const cols = Math.max(2, Math.min(8, cab.wineRackCols ?? 3));
    const cellTotalH = Math.max(120, innerH - (cab.type === 'wine_wood' ? tc : 0));
    const cellClearH = (cellTotalH - (rows - 1) * ts) / rows;
    for (let r = 1; r < rows; r++) {
      const sy = Math.round(boxY + tc + r * cellClearH + (r - 1) * ts);
      makePanel(
        `wine_shelf_${r}`,
        `Wine Grid Horizontal ${r}`,
        'shelf',
        boxX + tc + 1,
        sy,
        boxStartZ + interiorBackClearZ,
        innerW - 2,
        ts,
        usableInnerDepth - 10,
        innerW - 2,
        usableInnerDepth - 10,
        ts,
        mat.doorColorId,
        frontOnlyEdge,
        defaultGrainDoorHoriz,
      );
    }
    const cellClearW = (innerW - (cols - 1) * tc) / cols;
    for (let cIdx = 1; cIdx < cols; cIdx++) {
      const dx = Math.round(boxX + tc + cIdx * cellClearW + (cIdx - 1) * tc);
      makePanel(
        `wine_div_${cIdx}`,
        `Wine Grid Vertical ${cIdx}`,
        'carcass',
        dx,
        boxY + tc,
        boxStartZ + interiorBackClearZ,
        tc,
        innerH - tc,
        usableInnerDepth - 10,
        innerH - tc,
        usableInnerDepth - 10,
        tc,
        mat.doorColorId,
        verticalFrontOnlyEdge,
        defaultGrainDoor,
      );
    }
  }

  if (cab.type === 'spice_rack' || cab.type === 'bin') {
    const pullAnimId = 'drawer_0';
    const pullFrontW = cab.width - gap;
    const pullFrontH = Math.max(120, cab.height - gap);
    const pullRunner = evaluateDrawerRunnerForOpening(cab, innerW, usableInnerDepth, false);
    const pullBoxW = pullRunner.boxWidthMm;
    const pullBoxD = Math.max(150, Math.min(usableInnerDepth - 15, pullRunner.boxDepthMm));
    const pullBoxX = boxX + tc + pullRunner.sideClearanceMm;
    const pullBoxZ = boxStartZ + boxDepth - pullBoxD - 15;
    makePanel(
      'drawer_front_0',
      cab.type === 'spice_rack' ? 'Spice Pull-Out Front' : 'Bin Pull-Out Door Front',
      'drawer',
      boxX + gap / 2,
      boxY + gap / 2,
      boxStartZ + boxDepth,
      pullFrontW,
      pullFrontH,
      td,
      pullFrontH,
      pullFrontW,
      td,
      mat.doorColorId,
      doorAllFourEdge,
      defaultGrainDoor,
      { animRole: 'drawer', animId: pullAnimId, hasHandle: true },
    );
    makePanel(
      'pullout_tray_bottom',
      cab.type === 'spice_rack' ? 'Spice Caddy Runner Base' : 'Waste Bin Runner Carrier Base',
      'drawer',
      pullBoxX,
      boxY + tc + 16,
      pullBoxZ,
      pullBoxW,
      tc,
      pullBoxD,
      pullBoxW,
      pullBoxD,
      tc,
      mat.interiorColorId,
      frontOnlyEdge,
      defaultGrainInterior,
      { animRole: 'drawer', animId: pullAnimId },
    );
    makePanel(
      'pullout_tray_back',
      cab.type === 'spice_rack' ? 'Spice Frame Rear Brace' : 'Waste Bin Rear Brace',
      'drawer',
      pullBoxX,
      boxY + tc * 2 + 16,
      pullBoxZ,
      pullBoxW,
      120,
      tc,
      120,
      pullBoxW,
      tc,
      mat.interiorColorId,
      verticalTopOnlyEdge,
      'none',
      { animRole: 'drawer', animId: pullAnimId },
    );
  }

  // 8. Drawers (External or Internal) — All-melamine drawer boxes (no masonite)
  let externalDrawerStackH = 0;
  let internalDrawerTopY = boxY + tc;
  let internalDrawerBayIndex = -1;
  let internalTouchesLeftOuterWall = false;
  let internalTouchesRightOuterWall = false;
  let internalDrawerStackStartY = boxY + tc;
  let estMinHingeAllowedY: number | undefined;

  if (drawerCount > 0 && cab.type !== 'oven_hob' && cab.type !== 'spice_rack' && cab.type !== 'bin') {
    const heights = drawerHeightsList;

    if (cab.drawersExternal) {
      let curY = extDrawerStartY;
      const frontW = !isInsetMount ? cab.width - gap : innerW - 2 * gap;
      const frontX = !isInsetMount ? boxX + gap / 2 : boxX + tc + gap;
      const frontZ = boxStartZ + (!isInsetMount ? boxDepth : boxDepth - td);
      const extRunnerEval = evaluateDrawerRunnerForOpening(
        cab,
        innerW,
        usableInnerDepth,
        false,
      );
      const drawerBoxW = extRunnerEval.boxWidthMm;
      const drawerBoxD = Math.max(
        100,
        Math.min(usableInnerDepth - (isInsetMount ? td + 15 : 15), extRunnerEval.boxDepthMm),
      );

      for (let i = 0; i < drawerCount; i++) {
        const dh = heights[drawerCount - 1 - i] * extDrawerScale;
        const dfH = Math.max(56, dh - gap);
        const animId = `drawer_${i}`;
        makePanel(
          `drawer_front_${i}`,
          `Drawer Front ${drawerCount - i}`,
          'drawer',
          frontX,
          curY + gap / 2,
          frontZ,
          frontW,
          dfH,
          td,
          dfH,
          frontW,
          td,
          mat.doorColorId,
          doorAllFourEdge,
          defaultGrainDoorHoriz,
          { animRole: 'drawer', animId },
        );

        const boxSideH = Math.max(36, dfH - 36);
        const drwBoxY = curY + gap / 2 + 16;
        const drwBoxX = boxX + tc + extRunnerEval.sideClearanceMm;
        const drwBoxZ = isInsetMount
          ? frontZ - drawerBoxD - 1
          : boxStartZ + boxDepth - drawerBoxD - 15;

        makePanel(
          `drawer_side_l_${i}`,
          `Drawer ${drawerCount - i} Side L`,
          'drawer',
          drwBoxX,
          drwBoxY,
          drwBoxZ,
          tc,
          boxSideH,
          drawerBoxD,
          boxSideH,
          drawerBoxD,
          tc,
          mat.interiorColorId,
          verticalFrontOnlyEdge,
          'none',
          { animRole: 'drawer', animId },
        );
        makePanel(
          `drawer_side_r_${i}`,
          `Drawer ${drawerCount - i} Side R`,
          'drawer',
          drwBoxX + drawerBoxW - tc,
          drwBoxY,
          drwBoxZ,
          tc,
          boxSideH,
          drawerBoxD,
          boxSideH,
          drawerBoxD,
          tc,
          mat.interiorColorId,
          verticalFrontOnlyEdge,
          'none',
          { animRole: 'drawer', animId },
        );
        makePanel(
          `drawer_back_${i}`,
          `Drawer ${drawerCount - i} Back`,
          'drawer',
          drwBoxX + tc,
          drwBoxY + tc,
          drwBoxZ,
          drawerBoxW - 2 * tc,
          Math.max(24, boxSideH - tc),
          tc,
          Math.max(24, boxSideH - tc),
          drawerBoxW - 2 * tc,
          tc,
          mat.interiorColorId,
          verticalTopOnlyEdge,
          'none',
          { animRole: 'drawer', animId },
        );
        makePanel(
          `drawer_bottom_${i}`,
          `Drawer ${drawerCount - i} Bottom (Melamine)`,
          'drawer',
          drwBoxX + tc,
          drwBoxY,
          drwBoxZ,
          drawerBoxW - 2 * tc,
          tc,
          drawerBoxD,
          drawerBoxW - 2 * tc,
          drawerBoxD,
          tc,
          mat.interiorColorId,
          noEdge,
          defaultGrainInterior,
          { animRole: 'drawer', animId },
        );

        curY += dh;
        externalDrawerStackH += dh;
      }
    } else {
      // Internal drawers inside bay behind hinged doors
      const targetBayIndex = bayCount > 1 ? bayCount - 1 : 0;
      internalDrawerBayIndex = targetBayIndex;
      const targetBayW = bayWidths[targetBayIndex] ?? bayWidth;
      const bayStartX = boxX + tc + (bayLocalOffsets[targetBayIndex] ?? 0);
      const isPartialWidth =
        cab.internalDrawerWidthMode === 'partial' && targetBayW >= 360;
      const rawBankW = isPartialWidth
        ? Math.min(
            targetBayW - 120,
            Math.max(220, cab.internalDrawerWidth ?? Math.round((targetBayW - tc) / 2)),
          )
        : targetBayW;
      const bankSide = cab.internalDrawerSide ?? 'left';

      // Check if an outer hinged door shares the outer gable wall with this internal drawer bank
      const doorBaseYCheck = boxY + (!isInsetMount ? gap / 2 : tc + gap);
      const doorTopYCheck = hasSuitcaseDoors
        ? boxY + mainBoxH - (isInsetMount ? tc / 2 + gap : gap / 2)
        : !isInsetMount
          ? boxY + cab.height - gap / 2
          : boxY + cab.height - tc - gap;
      const doorHCheck = Math.max(120, doorTopYCheck - doorBaseYCheck);

      const hasLeftOuterHinge =
        doorCount > 0 && getDoorHingeDirection(cab, 0, doorCount) === 'left';
      const hasRightOuterHinge =
        doorCount > 0 && getDoorHingeDirection(cab, doorCount - 1, doorCount) === 'right';

      internalTouchesLeftOuterWall =
        targetBayIndex === 0 && (!isPartialWidth || bankSide === 'left');
      internalTouchesRightOuterWall =
        targetBayIndex === bayCount - 1 && (!isPartialWidth || bankSide === 'right');

      // Estimate stack top height first to know if hinges can cleanly clear above drawers or need a hinge packer
      const estStackH = heights.reduce((acc, h) => acc + Math.min(220, h), 0) + 15 + Math.max(tc, ts);
      const roomAboveDrawers = doorTopYCheck - (boxY + tc + estStackH);
      const hingesCanSitAbove = roomAboveDrawers >= 520;

      // Add automatic 36mm hinge-clearance packer only when a hinge must sit at the same height as internal drawers
      const leftHingeClearance =
        !hingesCanSitAbove && internalTouchesLeftOuterWall && hasLeftOuterHinge ? 36 : 0;
      const rightHingeClearance =
        !hingesCanSitAbove && internalTouchesRightOuterWall && hasRightOuterHinge ? 36 : 0;

      const bankW = Math.max(160, rawBankW - leftHingeClearance - rightHingeClearance);
      const bankX = !isPartialWidth
        ? bayStartX + leftHingeClearance
        : bankSide === 'right'
          ? bayStartX + targetBayW - rightHingeClearance - bankW
          : bayStartX + leftHingeClearance;

      const intRunnerEval = evaluateDrawerRunnerForOpening(
        cab,
        bankW,
        usableInnerDepth,
        true,
      );
      const drawerBoxW = intRunnerEval.boxWidthMm;
      const intFrontClearFromCarcassFront = Math.max(35, (isInsetMount ? td : 0) + tc + 12);
      const drawerBoxD = Math.max(
        100,
        Math.min(usableInnerDepth - intFrontClearFromCarcassFront - 12, intRunnerEval.boxDepthMm),
      );
      const stackStartY = boxY + tc;
      internalDrawerStackStartY = stackStartY;
      let curY = stackStartY + 15;

      for (let i = 0; i < drawerCount; i++) {
        const dh = Math.min(220, heights[i]);
        const drwBoxX = bankX + intRunnerEval.sideClearanceMm;
        const drwBoxZ = boxStartZ + boxDepth - drawerBoxD - intFrontClearFromCarcassFront;
        const animId = `int_drawer_${i}`;
        const sideH = Math.max(60, dh - 28);

        makePanel(
          `int_drawer_front_${i}`,
          `Internal Drawer Front ${i + 1} (Groove Pull)`,
          'drawer',
          drwBoxX,
          curY,
          drwBoxZ + drawerBoxD,
          drawerBoxW,
          dh - 8,
          tc,
          dh - 8,
          drawerBoxW,
          tc,
          mat.interiorColorId,
          allFourEdge,
          defaultGrainInteriorHoriz,
          { animRole: 'drawer', animId },
        );
        makePanel(
          `int_drawer_l_${i}`,
          `Internal Drawer ${i + 1} Side L`,
          'drawer',
          drwBoxX,
          curY,
          drwBoxZ,
          tc,
          sideH,
          drawerBoxD,
          sideH,
          drawerBoxD,
          tc,
          mat.interiorColorId,
          verticalFrontOnlyEdge,
          'none',
          { animRole: 'drawer', animId },
        );
        makePanel(
          `int_drawer_r_${i}`,
          `Internal Drawer ${i + 1} Side R`,
          'drawer',
          drwBoxX + drawerBoxW - tc,
          curY,
          drwBoxZ,
          tc,
          sideH,
          drawerBoxD,
          sideH,
          drawerBoxD,
          tc,
          mat.interiorColorId,
          verticalFrontOnlyEdge,
          'none',
          { animRole: 'drawer', animId },
        );
        makePanel(
          `int_drawer_back_${i}`,
          `Internal Drawer ${i + 1} Back`,
          'drawer',
          drwBoxX + tc,
          curY + tc,
          drwBoxZ,
          drawerBoxW - 2 * tc,
          Math.max(40, sideH - tc),
          tc,
          Math.max(40, sideH - tc),
          drawerBoxW - 2 * tc,
          tc,
          mat.interiorColorId,
          verticalTopOnlyEdge,
          'none',
          { animRole: 'drawer', animId },
        );
        makePanel(
          `int_drawer_bottom_${i}`,
          `Internal Drawer ${i + 1} Bottom (Melamine)`,
          'drawer',
          drwBoxX + tc,
          curY,
          drwBoxZ,
          drawerBoxW - 2 * tc,
          tc,
          drawerBoxD,
          drawerBoxW - 2 * tc,
          drawerBoxD,
          tc,
          mat.interiorColorId,
          noEdge,
          defaultGrainInterior,
          { animRole: 'drawer', animId },
        );
        curY += dh;
      }

      const stackTopY = curY;
      const stackH = Math.max(80, stackTopY - stackStartY);
      internalDrawerTopY = stackTopY + tc;

      if (leftHingeClearance > 0) {
        makePanel(
          'int_drawer_hinge_spacer_l',
          'Internal Drawer Hinge-Clearance Spacer L',
          'carcass',
          bayStartX,
          stackStartY,
          boxStartZ + interiorBackClearZ,
          leftHingeClearance,
          stackH + tc,
          maxInternalFrontDepth,
          stackH + tc,
          maxInternalFrontDepth,
          leftHingeClearance,
          mat.interiorColorId,
          verticalFrontOnlyEdge,
          defaultGrainInterior,
        );
      }
      if (rightHingeClearance > 0) {
        makePanel(
          'int_drawer_hinge_spacer_r',
          'Internal Drawer Hinge-Clearance Spacer R',
          'carcass',
          bayStartX + targetBayW - rightHingeClearance,
          stackStartY,
          boxStartZ + interiorBackClearZ,
          rightHingeClearance,
          stackH + tc,
          maxInternalFrontDepth,
          stackH + tc,
          maxInternalFrontDepth,
          rightHingeClearance,
          mat.interiorColorId,
          verticalFrontOnlyEdge,
          defaultGrainInterior,
        );
      }

      if (isPartialWidth) {
        const sidePanelX = bankSide === 'right' ? bankX - tc : bankX + bankW;
        const topDividerX = bankSide === 'right' ? bankX - tc : bankX;
        const topDividerW = bankW + tc;
        makePanel(
          'int_drawer_side_panel',
          'Internal Drawers Side Panel',
          'carcass',
          sidePanelX,
          stackStartY,
          boxStartZ + interiorBackClearZ,
          tc,
          stackH,
          maxInternalFrontDepth,
          stackH,
          maxInternalFrontDepth,
          tc,
          mat.interiorColorId,
          verticalFrontOnlyEdge,
          defaultGrainInterior,
        );
        makePanel(
          'int_drawer_top_divider',
          'Internal Drawers Top Divider',
          'carcass',
          topDividerX,
          stackTopY,
          boxStartZ + interiorBackClearZ,
          topDividerW,
          tc,
          maxInternalFrontDepth,
          topDividerW,
          maxInternalFrontDepth,
          tc,
          mat.interiorColorId,
          frontOnlyEdge,
          defaultGrainInterior,
        );
      } else {
        internalDrawerTopY = stackTopY + ts;
        makePanel(
          'int_drawer_top_shelf',
          'Internal Drawers Top Shelf',
          'shelf',
          bayStartX,
          stackTopY,
          boxStartZ + interiorBackClearZ,
          targetBayW,
          ts,
          maxInternalFrontDepth,
          targetBayW,
          maxInternalFrontDepth,
          ts,
          mat.interiorColorId,
          frontOnlyEdge,
          defaultGrainInterior,
        );
      }
      if (hingesCanSitAbove && (internalTouchesLeftOuterWall || internalTouchesRightOuterWall)) {
        estMinHingeAllowedY = internalDrawerTopY + 42;
      }
      void doorHCheck;
    }
  }

  // 9. Shelves (Evenly-spaced + Custom Full/Left/Right-of-Divider Shelves) with Hinge Clearance
  const doorBaseYEst =
    drawerCount > 0 && cab.drawersExternal
      ? extDrawerClearTopY + gap
      : boxY + (!isInsetMount ? 0 : tc);
  const doorTopYEst = hasSuitcaseDoors
    ? boxY + mainBoxH - (isInsetMount ? tc / 2 + gap / 2 : gap / 2)
    : !isInsetMount
      ? boxY + cab.height
      : boxY + cab.height - tc;
  const doorHEst = Math.max(120, doorTopYEst - doorBaseYEst);
  const estDoorW = doorCount > 0 ? Math.max(150, cab.width / doorCount - 2 * gap) : 500;
  const mainHingeCountEst = getDoorHingeCount(cab.type, 'door_0', doorHEst, estDoorW, cab);
  const railBlockedYs = cab.hangingRail ? [getEffectiveHangingRailWorldY(cab)] : [];
  const plannedMainHingeYs = getIdealHingeYs(
    doorBaseYEst,
    doorHEst,
    mainHingeCountEst,
    estMinHingeAllowedY,
  );

  const generatedShelvesByBay = new Map<number, number[]>();
  const generatedFullShelfYs: number[] = [];
  const defaultShelfDepth =
    cab.shelfDepth !== undefined
      ? Math.max(80, Math.min(maxInternalFrontDepth, cab.shelfDepth))
      : Math.max(80, Math.min(maxInternalFrontDepth, usableInnerDepth - 18));
  const fullInnerShelfW = Math.max(80, innerW - 2);
  const singleBayShelfW =
    divCount === 0 && cab.shelfWidth !== undefined
      ? Math.max(80, Math.min(fullInnerShelfW, cab.shelfWidth))
      : fullInnerShelfW;
  const shelfCount = Math.max(0, Math.min(20, cab.shelfCount));

  // Generate custom positioned shelves first so automatic under-suitcase shelves avoid any custom shelf Y
  const customShelves = cab.customShelves ?? [];
  const shelfMinWorldY = innerMinAboveExtY + 16;
  const shelfMaxWorldY = boxY + (hasSuitcase ? mainBoxH - tc / 2 : cab.height - tc) - ts - 12;
  customShelves.forEach((cs, idx) => {
    const sDepth =
      cs.depth !== undefined
        ? Math.max(80, Math.min(maxInternalFrontDepth, cs.depth))
        : defaultShelfDepth;

    if (cs.bay === 'full') {
      const minForFull =
        !cab.drawersExternal && drawerCount > 0
          ? Math.max(shelfMinWorldY, internalDrawerTopY + 16)
          : shelfMinWorldY;
      if (shelfMaxWorldY < minForFull) return;
      let sy = Math.max(minForFull, Math.min(shelfMaxWorldY, boxY + tc + cs.y));
      // Avoid vertical overlap with any prior full or bay custom shelves
      const allExisting = [
        ...generatedFullShelfYs,
        ...Array.from(generatedShelvesByBay.values()).flat(),
      ];
      if (allExisting.some((ey) => sy < ey + ts + 10 && sy + ts + 10 > ey)) {
        return;
      }
      const sWidth =
        cs.width !== undefined
          ? Math.max(80, Math.min(fullInnerShelfW, cs.width))
          : fullInnerShelfW;
      generatedFullShelfYs.push(sy);
      makePanel(
        `custom_shelf_full_${idx}`,
        `Full Shelf ${idx + 1}`,
        'shelf',
        boxX + tc + 1,
        sy,
        boxStartZ + interiorBackClearZ,
        sWidth,
        ts,
        sDepth,
        sWidth,
        sDepth,
        ts,
        mat.interiorColorId,
        frontOnlyEdge,
        defaultGrainInterior,
      );
    } else {
      const targetB =
        cs.bay === 'left'
          ? 0
          : cs.bay === 'right'
            ? bayCount - 1
            : Math.max(0, Math.min(bayCount - 1, Number(cs.bay) || 0));
      const minForBay =
        !cab.drawersExternal && drawerCount > 0 && targetB === internalDrawerBayIndex
          ? Math.max(shelfMinWorldY, internalDrawerTopY + 16)
          : shelfMinWorldY;
      if (shelfMaxWorldY < minForBay) return;
      const sy = Math.max(minForBay, Math.min(shelfMaxWorldY, boxY + tc + cs.y));
      const existingInBay = [
        ...generatedFullShelfYs,
        ...(generatedShelvesByBay.get(targetB) ?? []),
      ];
      if (existingInBay.some((ey) => sy < ey + ts + 10 && sy + ts + 10 > ey)) {
        return;
      }
      const bayX = boxX + tc + (bayLocalOffsets[targetB] ?? 0);
      const thisBayW = bayWidths[targetB] ?? bayWidth;
      const sWidth =
        divCount === 0
          ? cs.width !== undefined
            ? Math.max(80, Math.min(fullInnerShelfW, cs.width))
            : singleBayShelfW
          : Math.max(60, thisBayW - 2);
      const prev = generatedShelvesByBay.get(targetB) ?? [];
      generatedShelvesByBay.set(targetB, [...prev, sy]);
      const sideLabel =
        divCount === 0
          ? 'Shelf'
          : targetB === 0
            ? 'Left Shelf'
            : targetB === bayCount - 1
              ? 'Right Shelf'
              : `Bay ${targetB + 1} Shelf`;
      makePanel(
        `custom_shelf_b${targetB}_${idx}`,
        `${sideLabel} (${Math.round(cs.y)}mm)`,
        'shelf',
        bayX + 1,
        sy,
        boxStartZ + interiorBackClearZ,
        sWidth,
        ts,
        sDepth,
        sWidth,
        sDepth,
        ts,
        mat.interiorColorId,
        frontOnlyEdge,
        defaultGrainInterior,
      );
    }
  });

  if (shelfCount > 0) {
    const shelfStartY = cab.drawersExternal
      ? innerMinAboveExtY
      : drawerCount > 0
        ? internalDrawerTopY
        : boxY + tc;
    // Exact bottom face of suitcase divider shelf is mainBoxH - tc/2
    const shelfEndY = boxY + (hasSuitcase ? mainBoxH - tc / 2 : cab.height - tc);

    if (cab.type === 'wardrobe' && bayCount > 1) {
      const shelfBayIdx = 1;
      const bayX = boxX + tc + (bayLocalOffsets[shelfBayIdx] ?? 0);
      const thisBayW = bayWidths[shelfBayIdx] ?? bayWidth;
      const shelfW = Math.max(60, thisBayW - 2);
      const customBayYs = generatedShelvesByBay.get(shelfBayIdx) ?? [];
      const bayStartY =
        !cab.drawersExternal && drawerCount > 0 && shelfBayIdx === internalDrawerBayIndex
          ? internalDrawerTopY
          : cab.drawersExternal
            ? innerMinAboveExtY
            : boxY + tc;
      const shelfYs = resolveShelfYPositions(
        shelfCount,
        bayStartY,
        shelfEndY,
        ts,
        plannedMainHingeYs,
        [...generatedFullShelfYs, ...customBayYs],
      );
      generatedShelvesByBay.set(shelfBayIdx, [...customBayYs, ...shelfYs]);
      for (let s = 0; s < shelfYs.length; s++) {
        makePanel(
          `shelf_${s}`,
          `Shelf ${s + 1}`,
          'shelf',
          bayX + 1,
          shelfYs[s],
          boxStartZ + interiorBackClearZ,
          shelfW,
          ts,
          defaultShelfDepth,
          shelfW,
          defaultShelfDepth,
          ts,
          mat.interiorColorId,
          frontOnlyEdge,
          defaultGrainInterior,
        );
      }
    } else {
      for (let b = 0; b < bayCount; b++) {
        // Broom closet left bay (bay 0) stays full-height unobstructed for mops & vacuums
        if (cab.type === 'broom_closet' && b === 0) continue;
        const bayX = boxX + tc + (bayLocalOffsets[b] ?? 0);
        const thisBayW = bayWidths[b] ?? bayWidth;
        const shelfW = divCount === 0 ? singleBayShelfW : Math.max(60, thisBayW - 2);
        const bayStartY =
          !cab.drawersExternal && drawerCount > 0 && b === internalDrawerBayIndex
            ? internalDrawerTopY
            : cab.drawersExternal
              ? innerMinAboveExtY
              : shelfStartY;
        const customBayYs = generatedShelvesByBay.get(b) ?? [];
        const shelfYs = resolveShelfYPositions(
          shelfCount,
          bayStartY,
          shelfEndY,
          ts,
          plannedMainHingeYs,
          [...(b === 0 ? railBlockedYs : []), ...generatedFullShelfYs, ...customBayYs],
        );
        generatedShelvesByBay.set(b, [...customBayYs, ...shelfYs]);
        for (let s = 0; s < shelfYs.length; s++) {
          makePanel(
            `shelf_b${b}_${s}`,
            bayCount > 1 ? `Shelf B${b + 1}-${s + 1}` : `Shelf ${s + 1}`,
            'shelf',
            bayX + 1,
            shelfYs[s],
            boxStartZ + interiorBackClearZ,
            shelfW,
            ts,
            defaultShelfDepth,
            shelfW,
            defaultShelfDepth,
            ts,
            mat.interiorColorId,
            frontOnlyEdge,
            defaultGrainInterior,
          );
        }
      }
    }
  }

  // 9b. Structural Cleats across Cupboards & Wardrobes (Rear Top, Rear Bottom, Wardrobe Anti-Rack, Fixed-Shelf Supports ONLY)
  if (cleatSpec.enabled) {
    const isTimberCleat = cleatSpec.material === 'timber';
    const cW = Math.min(cleatSpec.width, Math.max(40, innerH - 80));
    const cT = Math.min(cleatSpec.thickness, Math.max(12, usableInnerDepth - 40));
    const cleatZ = boxStartZ + interiorBackClearZ;
    const isSolidTop = !BASE_KITCHEN_TYPES.has(cab.type) && cab.type !== 'sink';
    const topLimY = boxY + (hasSuitcase ? mainBoxH - tc / 2 : cab.height - tc);
    const screwStep = cleatSpec.screwSpacingMm ?? 300;
    const isTimberWall = cleatSpec.wallSubstrate === 'timber_frame';
    const mkWallScrewInstr = (spanLen: number, faceNote: string) =>
      isTimberWall
        ? `${Math.max(2, Math.ceil(spanLen / screwStep) + 1)}× 4.0×60mm screws into timber frame at <=${screwStep}mm centres (${faceNote})`
        : `${Math.max(2, Math.ceil(spanLen / screwStep) + 1)}× 8mm Fischer wall plugs + screws into brick wall at <=${screwStep}mm centres (${faceNote})`;
    const mkShelfScrewInstr = (spanLen: number, faceNote: string) =>
      `${Math.max(2, Math.ceil(spanLen / screwStep) + 1)}× 3.5×50mm screws at <=${screwStep}mm centres (${faceNote})`;

    // Rear Top Fixing Cleat (under carcass top / suitcase floor on solid-top cabinets)
    if (cleatSpec.rearTopCleat && isSolidTop && cW >= 30 && topLimY - innerMinAboveExtY > cW + 60) {
      for (let b = 0; b < bayCount; b++) {
        const bayX = boxX + tc + (bayLocalOffsets[b] ?? 0);
        const bayW = Math.max(40, bayWidths[b] ?? innerW);
        makePanel(
          bayCount > 1 ? `rear_top_cleat_b${b}` : 'rear_top_cleat',
          bayCount > 1
            ? `Rear Top Fixing Cleat B${b + 1} (${cW}×${cT})`
            : `Rear Top Fixing Cleat (${cW}×${cT})`,
          'cleat',
          bayX,
          topLimY - cW,
          cleatZ,
          bayW,
          cW,
          cT,
          cW,
          bayW,
          cT,
          mat.carcassColorId,
          noEdge,
          'none',
          {
            boardMaterialKind: isTimberCleat ? 'timber' : 'melamine',
            isTimber: isTimberCleat,
            cleatRole: 'rear_top',
            fixingInstructions: mkWallScrewInstr(
              bayW,
              isTimberWall ? 'timber frame / studs' : 'brick wall 8mm Fischer plugs',
            ),
          },
        );
      }
    }

    // Rear Bottom Fixing Cleat (when drawers don't reach rear bottom zone)
    if (
      cleatSpec.rearBottomCleat &&
      !(cab.drawersExternal && drawerCount > 0) &&
      cW >= 30 &&
      topLimY - (boxY + tc) > cW * 2 + 80
    ) {
      for (let b = 0; b < bayCount; b++) {
        const isBlockedByIntDrw = !cab.drawersExternal && drawerCount > 0 && b === internalDrawerBayIndex;
        const startY = isBlockedByIntDrw ? internalDrawerTopY : boxY + tc;
        if (topLimY - startY < cW + 80) continue;
        const bayX = boxX + tc + (bayLocalOffsets[b] ?? 0);
        const bayW = Math.max(40, bayWidths[b] ?? innerW);
        makePanel(
          bayCount > 1 ? `rear_bottom_cleat_b${b}` : 'rear_bottom_cleat',
          bayCount > 1
            ? `Rear Bottom Cleat B${b + 1} (${cW}×${cT})`
            : `Rear Bottom Fixing Cleat (${cW}×${cT})`,
          'cleat',
          bayX,
          startY,
          cleatZ,
          bayW,
          cW,
          cT,
          cW,
          bayW,
          cT,
          mat.carcassColorId,
          noEdge,
          'none',
          {
            boardMaterialKind: isTimberCleat ? 'timber' : 'melamine',
            isTimber: isTimberCleat,
            cleatRole: 'rear_bottom',
            fixingInstructions: mkWallScrewInstr(
              bayW,
              isTimberWall ? 'timber frame / studs & plinth' : 'brick wall 8mm Fischer plugs & plinth',
            ),
          },
        );
      }
    }

    // Wardrobe / Tall Anti-Racking & Heavy Hanging-Load Cleat
    if (
      cleatSpec.wardrobeAntiRackCleat &&
      (cab.type === 'wardrobe' || cab.type === 'tall') &&
      topLimY - innerMinAboveExtY > 600
    ) {
      const targetRailY = cab.hangingRail
        ? Math.max(boxY + tc + 120, Math.min(topLimY - cW - 10, getEffectiveHangingRailWorldY(cab) - cW / 2))
        : Math.round((boxY + tc + topLimY) / 2 - cW / 2);
      // Place behind hanging bay (bay 0) without colliding with rear_top_cleat
      if (targetRailY + cW <= topLimY - cW - 20) {
        const bayX = boxX + tc + (bayLocalOffsets[0] ?? 0);
        const bayW = Math.max(40, bayWidths[0] ?? innerW);
        makePanel(
          'wardrobe_anti_rack_cleat',
          `Anti-Racking Hanging Cleat (${cW}×${cT})`,
          'cleat',
          bayX,
          targetRailY,
          cleatZ,
          bayW,
          cW,
          cT,
          cW,
          bayW,
          cT,
          mat.carcassColorId,
          noEdge,
          'none',
          {
            boardMaterialKind: isTimberCleat ? 'timber' : 'melamine',
            isTimber: isTimberCleat,
            cleatRole: 'anti_rack',
            fixingInstructions: mkWallScrewInstr(
              bayW,
              isTimberWall ? 'timber studs behind hanging zone' : 'brick wall 8mm Fischer plugs behind hanging zone',
            ),
          },
        );
      }
    }

    // Fixed Shelf Support Cleats ONLY (strictly skipped when cab.shelvesAdjustable === true)
    if (!cab.shelvesAdjustable && cleatSpec.fixedShelfCleats) {
      const shelfCleatH = Math.min(cW, 45);
      const shelfCleatD = Math.min(cT, 35);
      const createdShelves = panels.filter(
        (pp) => pp.category === 'shelf' && !pp.partKey.startsWith('int_drawer_top_'),
      );
      createdShelves.forEach((sp, sIdx) => {
        if (sp.y - shelfCleatH <= boxY + tc + 10) return;
        makePanel(
          `fixed_shelf_cleat_${sIdx}`,
          `Fixed Shelf Cleat ${sIdx + 1} (${shelfCleatH}×${shelfCleatD})`,
          'cleat',
          sp.x,
          sp.y - shelfCleatH,
          cleatZ,
          sp.w,
          shelfCleatH,
          shelfCleatD,
          shelfCleatH,
          sp.w,
          shelfCleatD,
          mat.carcassColorId,
          noEdge,
          'none',
          {
            boardMaterialKind: isTimberCleat ? 'timber' : 'melamine',
            isTimber: isTimberCleat,
            cleatRole: 'fixed_shelf_support',
            fixingInstructions: mkShelfScrewInstr(sp.w, `mount flush underneath fixed ${sp.name}`),
          },
        );
      });
    }
  }

  // 10. Doors (Main Compartment, Blind Corner Straight Mullion+Door, or Down-to-Top Gas Lifter Flap)
  if (cab.type === 'blind_corner') {
    const blindSide = cab.blindSide ?? 'left';
    const blindW = Math.max(220, Math.min(cab.width - 240, cab.blindPanelWidth ?? 450));
    const doorZ = boxStartZ + (!isInsetMount ? boxDepth : boxDepth - td);
    const doorBaseY = boxY + (!isInsetMount ? 0 : tc);
    const doorAreaTopY = !isInsetMount ? boxY + cab.height : boxY + cab.height - tc;
    const doorH = Math.max(120, doorAreaTopY - doorBaseY);
    const blindPanelW = Math.max(120, blindW - 2 * gap);
    const blindX = blindSide === 'left' ? boxX + gap : boxX + cab.width - blindPanelW - gap;
    const openW = Math.max(180, cab.width - blindW - 2 * gap);
    const openDoorX = blindSide === 'left' ? boxX + blindW + gap : boxX + gap;
    const mullionX = blindSide === 'left' ? boxX + blindW - tc : boxX + cab.width - blindW;
    const hingeDir = blindSide === 'left' ? 'left' : 'right';
    const hingeX = hingeDir === 'left' ? openDoorX : openDoorX + openW;
    const hCount = getDoorHingeCount(cab.type, 'door_0', doorH, openW, cab);
    const safeHingeYs = computeSafeDoorHingeYs(doorBaseY, doorH, hCount, []);

    makePanel(
      'blind_panel',
      `Blind Corner Panel (${blindSide === 'left' ? 'Left' : 'Right'})`,
      'door',
      blindX,
      doorBaseY,
      doorZ,
      blindPanelW,
      doorH,
      td,
      doorH,
      blindPanelW,
      td,
      mat.doorColorId,
      doorAllFourEdge,
      defaultGrainDoor,
      { hasHandle: false },
    );
    makePanel(
      'blind_mullion',
      'Blind Corner Hinge Mullion',
      'carcass',
      mullionX,
      boxY + tc,
      boxStartZ + Math.max(0, boxDepth - 90),
      tc,
      innerH,
      90,
      innerH,
      90,
      tc,
      mat.carcassColorId,
      verticalFrontOnlyEdge,
      defaultGrainCarcass,
    );
    makePanel(
      'door_0',
      'Blind Corner Access Door',
      'door',
      openDoorX,
      doorBaseY,
      doorZ,
      openW,
      doorH,
      td,
      doorH,
      openW,
      td,
      mat.doorColorId,
      doorAllFourEdge,
      defaultGrainDoor,
      {
        animRole: hingeDir === 'left' ? 'door_left' : 'door_right',
        animId: 'door_0',
        hasHandle: true,
        hingeCount: hCount,
        hingeYs: safeHingeYs,
        hingeSideDir: hingeDir,
        pivotX: hingeX,
        pivotY: doorBaseY + doorH / 2,
        pivotZ: doorZ + td / 2,
      },
    );
  } else if (
    doorCount > 0 &&
    cab.type !== 'oven_hob' &&
    cab.type !== 'wine_steel' &&
    cab.type !== 'wine_wood' &&
    cab.type !== 'spice_rack' &&
    cab.type !== 'bin'
  ) {
    const doorBaseY =
      specialDoorBaseOverrideY !== null
        ? specialDoorBaseOverrideY
        : drawerCount > 0 && cab.drawersExternal
          ? extDrawerClearTopY + gap
          : boxY + (!isInsetMount ? 0 : tc);
    const doorAreaTopY = hasSuitcaseDoors
      ? boxY + mainBoxH - (isInsetMount ? tc / 2 + gap / 2 : gap / 2)
      : !isInsetMount
        ? boxY + cab.height
        : boxY + cab.height - tc;
    const doorH = Math.max(120, doorAreaTopY - doorBaseY);
    const totalDoorSpan =
      !isInsetMount ? cab.width - 2 * gap : innerW - 2 * gap;
    const widths = getCabinetDoorWidths(cab, totalDoorSpan);
    let curDoorX = !isInsetMount ? boxX + gap : boxX + tc + gap;
    const doorZ = boxStartZ + (!isInsetMount ? boxDepth : boxDepth - td);
    const isTopLift = cab.doorOpeningDirection === 'top_lift_gas';

    for (let i = 0; i < doorCount; i++) {
      const dw = widths[i];
      const hingeDir = getDoorHingeDirection(cab, i, doorCount);
      const hingeX = hingeDir === 'left' ? curDoorX : curDoorX + dw;
      // Find nearest bay whose shelves/rail/internal-drawer interact with hingeX
      const relX = hingeX - (boxX + tc);
      let nearestBay = 0;
      for (let b = 0; b < bayCount; b++) {
        if (relX >= (bayLocalOffsets[b] ?? 0) - tc / 2) nearestBay = b;
      }

      const obstacles: [number, number][] = [];
      for (const sy of generatedFullShelfYs) {
        obstacles.push([sy - 26, sy + ts + 26]);
      }
      for (const sy of generatedShelvesByBay.get(nearestBay) ?? []) {
        obstacles.push([sy - 26, sy + ts + 26]);
      }
      if (hasSuitcase) {
        const sDivY = boxY + mainBoxH - tc / 2;
        obstacles.push([sDivY - 26, sDivY + tc + 26]);
      }
      if (cab.hangingRail && nearestBay === 0) {
        const railY = getEffectiveHangingRailWorldY(cab);
        obstacles.push([railY - 24, railY + 24]);
      }

      let minHingeAllowedY: number | undefined;
      if (!cab.drawersExternal && drawerCount > 0 && nearestBay === internalDrawerBayIndex) {
        const touchesThisSide =
          (hingeDir === 'left' && i === 0 && internalTouchesLeftOuterWall) ||
          (hingeDir === 'right' && i === doorCount - 1 && internalTouchesRightOuterWall);
        if (touchesThisSide) {
          obstacles.push([internalDrawerStackStartY - 12, internalDrawerTopY + 18]);
          if (doorAreaTopY - internalDrawerTopY >= 520) {
            minHingeAllowedY = internalDrawerTopY + 42;
          }
        } else {
          obstacles.push([internalDrawerTopY - ts - 22, internalDrawerTopY + 22]);
        }
      }

      const hCount = getDoorHingeCount(cab.type, `door_${i}`, doorH, dw, cab);
      const safeHingeYs = computeSafeDoorHingeYs(
        doorBaseY,
        doorH,
        hCount,
        obstacles,
        minHingeAllowedY,
      );

      makePanel(
        `door_${i}`,
        isTopLift ? `Top-Lift Flap Door ${i + 1} (Gas Stay)` : `Door ${i + 1}`,
        'door',
        curDoorX,
        doorBaseY,
        doorZ,
        dw,
        doorH,
        td,
        doorH,
        dw,
        td,
        mat.doorColorId,
        doorAllFourEdge,
        defaultGrainDoor,
        {
          animRole: isTopLift ? 'door_top_lift' : hingeDir === 'left' ? 'door_left' : 'door_right',
          animId: `door_${i}`,
          hasHandle: true,
          doorOpeningDirection: isTopLift ? 'top_lift_gas' : 'hinged',
          hingeCount: hCount,
          hingeYs: safeHingeYs,
          hingeSideDir: hingeDir,
          pivotX: isTopLift ? curDoorX + dw / 2 : hingeX,
          pivotY: isTopLift ? doorBaseY + doorH : doorBaseY + doorH / 2,
          pivotZ: doorZ + td / 2,
        },
      );
      curDoorX += dw + 2 * gap;
    }
  }

  // 11. Suitcase Box Upper Doors
  if (hasSuitcase && cab.suitcaseBox.doorCount > 0) {
    const sbDoors = Math.max(1, Math.min(2, cab.suitcaseBox.doorCount));
    const sbDoorY = boxY + mainBoxH + (isInsetMount ? tc / 2 + gap / 2 : doorCount > 0 ? gap / 2 : 0);
    const sbDoorTopY = isInsetMount
      ? boxY + cab.height - tc
      : boxY + cab.height;
    const sbDoorH = Math.max(80, sbDoorTopY - sbDoorY);
    const totalSpan = !isInsetMount ? cab.width - 2 * gap : innerW - 2 * gap;
    const avail = Math.max(60, totalSpan - (sbDoors - 1) * (2 * gap));
    const dw = Math.round((avail / sbDoors) * 10) / 10;
    let curX = !isInsetMount ? boxX + gap : boxX + tc + gap;
    const doorZ = boxStartZ + (!isInsetMount ? boxDepth : boxDepth - td);

    for (let i = 0; i < sbDoors; i++) {
      const hingeDir = getDoorHingeDirection(cab, i, sbDoors);
      const sbHCount = getDoorHingeCount(cab.type, `suitcase_door_${i}`, sbDoorH, dw, cab);
      const sbHingeYs = computeSafeDoorHingeYs(sbDoorY, sbDoorH, sbHCount, []);
      makePanel(
        `suitcase_door_${i}`,
        `Suitcase Door ${i + 1}`,
        'door',
        curX,
        sbDoorY,
        doorZ,
        dw,
        sbDoorH,
        td,
        sbDoorH,
        dw,
        td,
        mat.doorColorId,
        doorAllFourEdge,
        defaultGrainDoor,
        {
          animRole: hingeDir === 'left' ? 'top_door_left' : 'top_door_right',
          animId: `suitcase_door_${i}`,
          hingeCount: sbHCount,
          hingeYs: sbHingeYs,
          hingeSideDir: hingeDir,
          pivotX: hingeDir === 'left' ? curX : curX + dw,
          pivotY: sbDoorY + sbDoorH / 2,
          pivotZ: doorZ + td / 2,
        },
      );
      curX += dw + 2 * gap;
    }
  }

  // 12. Wall-Side Fillers (ONLY 1L on cabinet side) & Exposed End Gables (Wall: 1L, Exposed Front&Back / Island: 2L)
  const fillerHeight = cab.height + (cab.kickplate.enabled ? kickH : 0);
  const fillerBaseY = cab.elevation;
  const fillerZ = boxStartZ + boxDepth - td;
  const fillerEdgeLeft: EdgeSpec = {
    front: false,
    back: false,
    top: false,
    bottom: false,
    left: false,
    right: true,
    thickness: edgT,
    colorId: edgColorId,
  };
  const fillerEdgeRight: EdgeSpec = {
    front: false,
    back: false,
    top: false,
    bottom: false,
    left: true,
    right: false,
    thickness: edgT,
    colorId: edgColorId,
  };

  if (cab.leftFiller.enabled && cab.leftFiller.width > 0) {
    makePanel(
      'filler_left',
      'Wall Filler Left (1L Cabinet Side)',
      'filler',
      leftGableW,
      fillerBaseY,
      fillerZ,
      cab.leftFiller.width,
      fillerHeight,
      td,
      fillerHeight,
      cab.leftFiller.width,
      td,
      mat.doorColorId,
      fillerEdgeLeft,
      defaultGrainDoor,
    );
  }
  if (cab.rightFiller.enabled && cab.rightFiller.width > 0) {
    makePanel(
      'filler_right',
      'Wall Filler Right (1L Cabinet Side)',
      'filler',
      boxX + cab.width,
      fillerBaseY,
      fillerZ,
      cab.rightFiller.width,
      fillerHeight,
      td,
      fillerHeight,
      cab.rightFiller.width,
      td,
      mat.doorColorId,
      fillerEdgeRight,
      defaultGrainDoor,
    );
  }

  const hasOverlayFront =
    cab.doorMount === 'overlay' && (cab.doorCount > 0 || cab.drawersExternal);
  const exposedGableDepth = isIsland
    ? boxDepth + (hasOverlayFront ? td : 0)
    : tb + carcassDepth + gableEdgT + td + 5.6;
  // Shift exposed end gables to boxStartZ if island (exposed front & back -> 0W 2L), otherwise wall-backed/toggleable
  if (isIsland) {
    const baseHeight = cab.height + (cab.kickplate.enabled ? kickH : 0);
    const islandGableEdge: EdgeSpec = {
      front: false,
      back: false,
      top: false,
      bottom: false,
      left: true,
      right: true,
      thickness: gableEdgT,
      colorId: gableEdgingColorId,
    };
    if (cab.leftExposedGable?.enabled) {
      makePanel(
        'exposed_gable_left',
        matchDoorGable ? 'Island End Gable L (2L Exposed)' : 'Added End Gable L',
        'filler',
        0,
        cab.elevation,
        boxStartZ - td,
        tg,
        baseHeight,
        exposedGableDepth + td,
        baseHeight,
        exposedGableDepth + td,
        tg,
        gableColorId,
        islandGableEdge,
        gableGrain,
      );
    }
    if (cab.rightExposedGable?.enabled) {
      makePanel(
        'exposed_gable_right',
        matchDoorGable ? 'Island End Gable R (2L Exposed)' : 'Added End Gable R',
        'filler',
        boxX + cab.width + rightFillerW,
        cab.elevation,
        boxStartZ - td,
        tg,
        baseHeight,
        exposedGableDepth + td,
        baseHeight,
        exposedGableDepth + td,
        tg,
        gableColorId,
        islandGableEdge,
        gableGrain,
      );
    }
  } else {
    appendExposedEndGables(exposedGableDepth, exposedGableDepth);
  }

  // 13. Top Filler (Ceiling Bulkhead / Scribe Strip) — merges into 1 piece or splits cleanly over sheet limit
  if (cab.topFiller.enabled && !isIsland) {
    const cabTopY = boxY + cab.height;
    const rawGap = cab.topFiller.autoHeight
      ? Math.max(0, run.wallHeight - cabTopY)
      : cab.topFiller.manualHeight;
    if (rawGap > 5) {
      const tfSpan = getContiguousTopInfillSpan(cab, run);
      if (tfSpan.emit) {
        const tfWidth = tfSpan.spanWidth;
        const tfThickness = tfT;
        const tfZ = Math.max(0, boxDepth - cab.topFiller.setback - tfThickness);
        const cutWithScribe = rawGap + (cab.topFiller.scribeAllowance || 0);
        const tfColorId =
          cab.topFiller.colorId ||
          (cab.topFiller.useDoorColor ? mat.doorColorId : mat.carcassColorId);
        const tfColorObj = resolveMelamineColor(colors, tfColorId);
        const tfGrain: GrainDirection = tfColorObj.isWoodgrain ? 'cross' : 'none';

        const tfPlan = planContinuousComponentSplit({
          assemblyId: `asm_tf_${cab.id}`,
          role: 'top_filler',
          totalLengthMm: tfWidth,
          maxPieceLengthMm: usableSheetLength,
          material: 'melamine',
          thicknessMm: tfThickness,
          manualJointOffsetsMm: smartJoinSpec.manualJointOffsetsMm,
          baseName:
            tfSpan.unitCount > 1
              ? `Continuous Top Infill (${tfSpan.unitCount} units · +${cab.topFiller.scribeAllowance}mm scribe)`
              : `Top Filler (+${cab.topFiller.scribeAllowance}mm scribe)`,
        });

        for (const sec of tfPlan.sections) {
          const sKey = sec.partKeySuffix ? `top_filler${sec.partKeySuffix}` : 'top_filler';
          makePanel(
            sKey,
            sec.sectionTotal > 1
              ? `Continuous Top Infill [${sec.sectionIndex}/${sec.sectionTotal}]`
              : tfSpan.unitCount > 1
                ? `Continuous Top Infill (${tfSpan.unitCount} units · +${cab.topFiller.scribeAllowance}mm scribe)`
                : `Top Filler (+${cab.topFiller.scribeAllowance}mm scribe)`,
            'filler',
            tfSpan.startLocalX + sec.xOffsetMm,
            cabTopY,
            tfZ,
            sec.lengthMm,
            rawGap,
            tfThickness,
            cutWithScribe,
            sec.lengthMm,
            tfThickness,
            tfColorId,
            topFillerEdge,
            tfGrain,
            {
              assemblyId: tfPlan.detail.assemblyId,
              sectionIndex: sec.sectionIndex,
              sectionTotal: sec.sectionTotal,
              jointMethod: tfPlan.jointMethod,
              fixingInstructions: tfPlan.instructions,
            },
          );
        }
      }
    }
  }

  // 14. Countertop / Worktop (PG Bison Formica LifeSeal 600–900×3600mm, Granite, or Quartz; Islands strictly Granite/Quartz)
  if (cab.worktop?.enabled && (isIsland || WORKTOP_CHAIN_TYPES.has(cab.type))) {
    const wt = cab.worktop;
    const effMat = isIsland && wt.material === 'formica' ? 'quartz' : wt.material;
    const span = getContiguousWorktopSpan(cab, run);
    if (span.emit) {
      const wtWidth = span.spanWidth + span.overhangLeft + span.overhangRight;
      const baseDepth = boxDepth + Math.max(0, wt.overhangFront);
      const wtDepth = isIsland
        ? Math.max(400, cab.depth)
        : Math.max(baseDepth, wt.slabWidthMm ?? baseDepth);
      const startLocalX = isIsland
        ? -(wt.overhangLeft ?? 0)
        : span.startWorldX - cab.x - span.overhangLeft;
      const topSurfaceY = boxY + cab.height;

      const cutoutTag =
        span.hasSinkCutout && span.hasHobCutout
          ? ' w/ Sink & Hob Cutouts'
          : span.hasSinkCutout
            ? ' w/ Sink Cutout'
            : span.hasHobCutout
              ? ' w/ Hob Cutout'
              : '';

      makePanel(
        'worktop_main',
        isIsland ? `Island Worktop (${effMat})` : `Kitchen Worktop${cutoutTag} (${effMat})`,
        'worktop',
        startLocalX,
        topSurfaceY,
        0,
        wtWidth,
        wt.thickness,
        wtDepth,
        wtWidth,
        wtDepth,
        wt.thickness,
        wt.patternId,
        noEdge,
        'none',
        {
          worktopMaterial: effMat,
          worktopProfile: wt.profile,
          worktopPatternId: wt.patternId,
          hasSinkCutout: cab.type === 'sink' || span.hasSinkCutout,
          hasHobCutout: cab.type === 'oven_hob' || span.hasHobCutout,
        },
      );

      if (!isIsland && (wt.backsplashHeight ?? 0) > 10) {
        const upH = Math.min(300, wt.backsplashHeight ?? 0);
        makePanel(
          'worktop_upstand',
          `Worktop Upstand (${effMat})`,
          'worktop',
          startLocalX,
          topSurfaceY + wt.thickness,
          0,
          wtWidth,
          upH,
          Math.min(20, wt.thickness),
          wtWidth,
          upH,
          Math.min(20, wt.thickness),
          wt.patternId,
          noEdge,
          'none',
          {
            worktopMaterial: effMat,
            worktopProfile: wt.profile,
            worktopPatternId: wt.patternId,
          },
        );
      }
    }
  }

  return panels;
}
