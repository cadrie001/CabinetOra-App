import {
  CabinetSpec,
  JointDetail,
  MelamineColor,
  RoomRun,
  SafetyWarning,
  SheetSettings,
  SmartJoinSpec,
} from '../types';

export const DEFAULT_SMART_JOIN: SmartJoinSpec = {
  enabled: true,
  combineKickplates: true,
  combinePlinthRails: true,
  combineTopFillers: true,
  combineCleats: true,
};

export function resolveSmartJoinSpec(cab: CabinetSpec): SmartJoinSpec {
  return {
    ...DEFAULT_SMART_JOIN,
    ...(cab.smartJoin ?? {}),
  };
}

export function getUsableSheetLengthMm(sheetSettings?: SheetSettings): number {
  const sl = sheetSettings?.sheetLength ?? 2750;
  const trim = sheetSettings?.trimMargin ?? 10;
  return Math.max(600, sl - 2 * trim);
}

export interface CoplanarSpanGroup {
  assemblyId: string;
  role: 'kickplate_front' | 'plinth_front_rail' | 'plinth_back_rail' | 'top_filler' | 'rear_cleat';
  ownerCabinetId: string;
  memberCabinetIds: string[];
  startX: number; // world X mm
  totalLengthMm: number;
  y: number;
  z: number;
  heightMm: number;
  thicknessMm: number;
  material: 'melamine' | 'timber' | 'aluminium';
  colorId: string;
  maxPieceLengthMm: number;
  cabinetJunctionXs: number[]; // relative to startX (good seam locations above cabinet joins)
  manualJointOffsetsMm?: number[];
}

export interface SplitSection {
  sectionIndex: number;
  sectionTotal: number;
  xOffsetMm: number;
  lengthMm: number;
  partKeySuffix: string;
}

export interface SplitPlan {
  isSinglePiece: boolean;
  isManualJoint: boolean;
  sections: SplitSection[];
  jointPositionsMm: number[];
  jointMethod: string;
  hardwareRequired: string;
  instructions: string;
  detail: JointDetail;
}

/**
 * Checks whether two adjacent cabinets sit flush in alignment along X with matching plane/material
 * so coplanar longitudinal rails/kickplates/fillers can become ONE continuous manufacturing piece.
 * Never combines orthogonal corners or discontinuous cabinets with air gaps (> 4mm).
 */
export function areCabinetsCoplanarConnectedX(
  leftRightEdgeX: number,
  rightStartX: number,
  toleranceMm = 4,
): boolean {
  return Math.abs(rightStartX - leftRightEdgeX) <= toleranceMm;
}

/**
 * Computes optimal split sections for a continuous longitudinal component whose length may
 * exceed the sheet or stock limit.
 * Prefers cabinet-junction seams when a valid seam sits inside [400, maxPieceLengthMm] and avoids
 * leaving short (< 350mm) end stubs. Uses balanced minimal splits otherwise, or honours user manual joints.
 */
export function planContinuousComponentSplit(group: {
  assemblyId: string;
  role: string;
  totalLengthMm: number;
  maxPieceLengthMm: number;
  material: 'melamine' | 'timber' | 'aluminium';
  thicknessMm: number;
  cabinetJunctionXs?: number[];
  manualJointOffsetsMm?: number[];
  baseName: string;
}): SplitPlan {
  const total = Math.max(50, Math.round(group.totalLengthMm));
  const maxLen = Math.max(400, Math.round(group.maxPieceLengthMm));

  // If total <= max piece limit and no manual joint requested -> single continuous piece!
  const cleanManual = (group.manualJointOffsetsMm ?? [])
    .map((v) => Math.round(v))
    .filter((v) => v > 150 && v < total - 150)
    .sort((a, b) => a - b);

  if (total <= maxLen && cleanManual.length === 0) {
    const detail: JointDetail = {
      assemblyId: group.assemblyId,
      role: group.role,
      totalSpanMm: total,
      sections: [
        {
          partKey: group.assemblyId,
          name: `${group.baseName} (1-Piece Continuous)`,
          lengthMm: total,
          xOffsetMm: 0,
        },
      ],
      jointPositionsMm: [],
      jointMethod: 'None (1-Piece Continuous)',
      hardwareRequired: 'None — single continuous board/rail',
      instructions: `Cut single ${total} mm continuous piece spanning connected cabinets.`,
      isSinglePiece: true,
      isManualJoint: false,
    };
    return {
      isSinglePiece: true,
      isManualJoint: false,
      sections: [
        {
          sectionIndex: 1,
          sectionTotal: 1,
          xOffsetMm: 0,
          lengthMm: total,
          partKeySuffix: '',
        },
      ],
      jointPositionsMm: [],
      jointMethod: detail.jointMethod,
      hardwareRequired: detail.hardwareRequired,
      instructions: detail.instructions,
      detail,
    };
  }

  let cutPoints: number[] = [];
  let isManualJoint = false;

  if (cleanManual.length > 0) {
    cutPoints = cleanManual;
    isManualJoint = true;
  } else {
    // Greedy minimum-piece seam selection preferring cabinet junctions when feasible
    const junctions = [...(group.cabinetJunctionXs ?? [])]
      .map((x) => Math.round(x))
      .filter((x) => x > 300 && x < total - 300)
      .sort((a, b) => a - b);

    const minSections = Math.ceil(total / maxLen);
    let cursor = 0;

    for (let s = 0; s < minSections - 1; s++) {
      const remaining = total - cursor;
      const sectionsLeftAfterThis = minSections - 1 - s;
      const idealNext = cursor + Math.round(remaining / (sectionsLeftAfterThis + 1));
      const minAllowed = Math.max(cursor + 350, total - sectionsLeftAfterThis * maxLen);
      const maxAllowed = Math.min(cursor + maxLen, total - sectionsLeftAfterThis * 350);

      // Find a cabinet junction close to idealNext within [minAllowed, maxAllowed]
      const candidate = junctions
        .filter((j) => j >= minAllowed && j <= maxAllowed)
        .sort((a, b) => Math.abs(a - idealNext) - Math.abs(b - idealNext))[0];

      const cutX = candidate ?? Math.min(maxAllowed, Math.max(minAllowed, idealNext));
      cutPoints.push(cutX);
      cursor = cutX;
    }
  }

  const boundaries = [0, ...cutPoints, total];
  const sectionTotal = boundaries.length - 1;
  const sections: SplitSection[] = [];

  for (let i = 0; i < sectionTotal; i++) {
    const start = boundaries[i];
    const end = boundaries[i + 1];
    sections.push({
      sectionIndex: i + 1,
      sectionTotal,
      xOffsetMm: start,
      lengthMm: Math.max(50, end - start),
      partKeySuffix: `_sec_${i + 1}`,
    });
  }

  const jointMethod =
    group.material === 'aluminium'
      ? 'Internal aluminium spline joiner'
      : group.material === 'timber'
        ? 'Scarfed butt joint + 200mm timber splice cleat + 4× 3.5×50mm wood screws'
        : group.role === 'top_filler' || group.role === 'kickplate_front'
          ? '2× No.20 Biscuits / Domino + rear 200mm splice plate & PVA/D3 glue'
          : 'Butt joint over plinth cross-rail + rear 200mm melamine splice plate & 4× 3.5×25mm screws';

  const hardwareRequired =
    group.material === 'aluminium'
      ? `${cutPoints.length}× Alu inline splice connector(s)`
      : group.material === 'timber'
        ? `${cutPoints.length}× 200mm splice cleat + ${cutPoints.length * 4}× 3.5×50mm screws`
        : `${cutPoints.length * 2}× No.20 biscuits + ${cutPoints.length}× 200mm splice strip + ${cutPoints.length * 4}× 3.5×25mm screws`;

  const jointPosStr = cutPoints.map((p) => `${p} mm`).join(', ');
  const instructions = `Total span ${total} mm exceeds ${maxLen} mm board/stock limit — split into ${sectionTotal} sections (${sections
    .map((s) => `${s.lengthMm}mm`)
    .join(' + ')}). Join at ${jointPosStr} using ${jointMethod}.`;

  const detail: JointDetail = {
    assemblyId: group.assemblyId,
    role: group.role,
    totalSpanMm: total,
    sections: sections.map((s) => ({
      partKey: `${group.assemblyId}${s.partKeySuffix}`,
      name: `${group.baseName} (Sec ${s.sectionIndex}/${s.sectionTotal})`,
      lengthMm: s.lengthMm,
      xOffsetMm: s.xOffsetMm,
    })),
    jointPositionsMm: cutPoints,
    jointMethod,
    hardwareRequired,
    instructions,
    isSinglePiece: false,
    isManualJoint,
  };

  return {
    isSinglePiece: false,
    isManualJoint,
    sections,
    jointPositionsMm: cutPoints,
    jointMethod,
    hardwareRequired,
    instructions,
    detail,
  };
}

/**
 * Computes magnetically connected contiguous runs for top fillers (when flush at top)
 * and long continuous cleats across aligned cabinets in a room run.
 */
export function findAlignedContiguousSpan(
  cab: CabinetSpec,
  run: RoomRun,
  kind: 'top_filler' | 'cleat' | 'kickplate' | 'plinth',
  getWidth: (c: CabinetSpec) => number,
): {
  isOwner: boolean;
  memberCabs: CabinetSpec[];
  startX: number;
  endX: number;
  totalWidthMm: number;
  junctionOffsetsMm: number[];
} {
  const canJoin = (c: CabinetSpec): boolean => {
    const sj = resolveSmartJoinSpec(c);
    if (!sj.enabled) return false;
    if (kind === 'kickplate') return sj.combineKickplates && c.kickplate.enabled;
    if (kind === 'plinth') return sj.combinePlinthRails && (c.plinth?.enabled ?? c.kickplate.enabled);
    if (kind === 'top_filler') return sj.combineTopFillers && c.topFiller.enabled;
    if (kind === 'cleat') return sj.combineCleats && (c.cleatConfig?.enabled ?? true);
    return false;
  };

  if (!canJoin(cab) || cab.type === 'corner' || cab.type === 'grocery_corner' || cab.type === 'island' || cab.type === 'desk') {
    const w = getWidth(cab);
    return {
      isOwner: true,
      memberCabs: [cab],
      startX: cab.x,
      endX: cab.x + w,
      totalWidthMm: w,
      junctionOffsetsMm: [],
    };
  }

  const cabEndZ = (cab.z ?? 0) + cab.depth;
  const peers = run.cabinets
    .filter((c) => {
      if (!canJoin(c)) return false;
      if (c.type === 'corner' || c.type === 'grocery_corner' || c.type === 'island' || c.type === 'desk') {
        return false;
      }
      if (Math.abs((c.rotationY ?? 0) - (cab.rotationY ?? 0)) > 1) return false;
      if (Math.abs((c.z ?? 0) - (cab.z ?? 0)) > 2) return false;

      if (kind === 'kickplate') {
        return (
          c.elevation === cab.elevation &&
          c.kickplate.height === cab.kickplate.height &&
          c.kickplate.setback === cab.kickplate.setback &&
          c.kickplate.material === cab.kickplate.material &&
          (c.kickplate.material === 'aluminium'
            ? c.kickplate.aluminiumFinish === cab.kickplate.aluminiumFinish
            : c.materials.doorColorId === cab.materials.doorColorId &&
              c.kickplate.woodThickness === cab.kickplate.woodThickness) &&
          c.depth === cab.depth
        );
      }

      if (kind === 'plinth') {
        const pC = c.plinth;
        const pA = cab.plinth;
        return (
          c.elevation === cab.elevation &&
          (pC?.height ?? c.kickplate.height) === (pA?.height ?? cab.kickplate.height) &&
          (pC?.material ?? 'melamine') === (pA?.material ?? 'melamine') &&
          (pC?.frontInset ?? c.kickplate.setback) === (pA?.frontInset ?? cab.kickplate.setback) &&
          Math.abs(c.depth - cab.depth) <= 2 &&
          c.materials.carcassColorId === cab.materials.carcassColorId
        );
      }

      if (kind === 'top_filler') {
        const topC = c.elevation + (c.kickplate.enabled ? c.kickplate.height : 0) + c.height;
        const topA = cab.elevation + (cab.kickplate.enabled ? cab.kickplate.height : 0) + cab.height;
        return (
          Math.abs(topC - topA) <= 2 &&
          Math.abs((c.z ?? 0) + c.depth - cabEndZ) <= 2 &&
          c.topFiller.setback === cab.topFiller.setback &&
          (c.topFiller.colorId || (c.topFiller.useDoorColor ? c.materials.doorColorId : c.materials.carcassColorId)) ===
            (cab.topFiller.colorId || (cab.topFiller.useDoorColor ? cab.materials.doorColorId : cab.materials.carcassColorId))
        );
      }

      // 'cleat'
      return (
        Math.abs(c.elevation + (c.kickplate.enabled ? c.kickplate.height : 0) + c.height -
          (cab.elevation + (cab.kickplate.enabled ? cab.kickplate.height : 0) + cab.height)) <= 2 &&
        (c.cleatConfig?.material ?? 'timber') === (cab.cleatConfig?.material ?? 'timber') &&
        (c.cleatConfig?.width ?? 70) === (cab.cleatConfig?.width ?? 70) &&
        (c.cleatConfig?.thickness ?? 35) === (cab.cleatConfig?.thickness ?? 35)
      );
    })
    .sort((a, b) => a.x - b.x);

  const chains: CabinetSpec[][] = [];
  for (const p of peers) {
    const lastChain = chains[chains.length - 1];
    if (!lastChain) {
      chains.push([p]);
      continue;
    }
    const prev = lastChain[lastChain.length - 1];
    const prevEnd = prev.x + getWidth(prev);
    if (areCabinetsCoplanarConnectedX(prevEnd, p.x, 4)) {
      lastChain.push(p);
    } else {
      chains.push([p]);
    }
  }

  const myChain = chains.find((ch) => ch.some((c) => c.id === cab.id)) ?? [cab];
  const startX = myChain[0].x;
  const last = myChain[myChain.length - 1];
  const endX = last.x + getWidth(last);
  const junctionOffsetsMm: number[] = [];
  for (let i = 0; i < myChain.length - 1; i++) {
    const jEnd = myChain[i].x + getWidth(myChain[i]);
    junctionOffsetsMm.push(Math.round(jEnd - startX));
  }

  return {
    isOwner: myChain[0].id === cab.id,
    memberCabs: myChain,
    startX,
    endX,
    totalWidthMm: Math.max(getWidth(cab), Math.round(endX - startX)),
    junctionOffsetsMm,
  };
}

export function validateColorMatchForJoining(
  cabs: CabinetSpec[],
  colors: MelamineColor[],
): SafetyWarning[] {
  const warnings: SafetyWarning[] = [];
  void colors;
  const sorted = [...cabs].sort((a, b) => a.x - b.x);
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (
      a.type !== 'corner' &&
      b.type !== 'corner' &&
      Math.abs(b.x - (a.x + a.width + (a.rightFiller.enabled ? a.rightFiller.width : 0))) <= 5 &&
      a.kickplate.enabled &&
      b.kickplate.enabled &&
      a.elevation === b.elevation &&
      a.kickplate.height === b.kickplate.height &&
      a.materials.doorColorId !== b.materials.doorColorId &&
      resolveSmartJoinSpec(a).combineKickplates
    ) {
      warnings.push({
        id: `join_color_${a.id}_${b.id}`,
        cabinetId: a.id,
        cabinetName: a.name,
        severity: 'info',
        category: 'joining',
        message: `${a.name} & ${b.name} touch horizontally with different door colours — kickplate kept split at joint.`,
        recommendation: 'Match kickplate/door colour if a single continuous kickplate is required.',
      });
    }
  }
  return warnings;
}
