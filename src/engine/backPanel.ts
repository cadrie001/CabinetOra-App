import { BackMount, CabinetSpec, GrooveMachiningSpec } from '../types';

export interface ResolvedBackSettings {
  method: BackMount;
  masoniteThickness: number;
  carcassThickness: number;
  grooveWidth: number;
  grooveDepth: number;
  grooveSetback: number;
  nailedBackClearance: number;
  grooveAssemblyClearance: number;
}

export interface BackValidationResult {
  valid: boolean;
  errors: string[];
  warnings: string[];
  remainingWallThickness: number;
  engagementPerEdge: number;
  supplierNote: string | null;
}

export interface ResolvedBackConstruction {
  settings: ResolvedBackSettings;
  innerW: number;
  innerH: number;
  carcassDepth: number;
  carcassStartZOffset: number;
  interiorBackClearZ: number;
  usableInnerDepth: number;
  grooveChannelZStart: number;
  grooveChannelZEnd: number;
  masoniteZLocal: number;
  backWidth: number;
  backHeight: number;
  engagementPerEdge: number;
  grooveDescription: string;
}

export interface BackMethodComparison {
  carcassW: number;
  carcassH: number;
  carcassD: number;
  carcassT: number;
  nailed: {
    backW: number;
    backH: number;
    backT: number;
    clearancePerEdge: number;
    usableInnerDepth: number;
    shelfDepth: number;
    dividerDepth: number;
    drawerBoxDepth: number;
    grooveSpec: string;
  };
  grooved: {
    backW: number;
    backH: number;
    backT: number;
    assemblyClearance: number;
    engagementPerEdge: number;
    grooveWidth: number;
    grooveDepth: number;
    grooveSetback: number;
    interiorBackClearZ: number;
    usableInnerDepth: number;
    shelfDepth: number;
    dividerDepth: number;
    drawerBoxDepth: number;
    grooveSpec: string;
  };
}

export const GROOVE_SUPPORTED_PART_KEYS = new Set([
  'gable_left',
  'gable_right',
  'carcass_bottom',
  'carcass_top',
  'top_cleat_back',
  'sink_rail_back',
  'corner_bottom',
  'corner_top_rail_back',
  'grocery_bottom',
  'grocery_top',
  'desk_ped_bottom',
  'desk_ped_divider',
]);

export function getBackSettings(cab: CabinetSpec): ResolvedBackSettings {
  const mat = cab.materials;
  const method: BackMount = mat?.backMount === 'nailed' ? 'nailed' : 'grooved';
  const masoniteThickness = Math.max(1, Number(mat?.backThickness ?? 3));
  const carcassThickness = Math.max(8, Number(mat?.carcassThickness ?? 16));
  const grooveWidth = Math.max(1, Number(mat?.grooveWidth ?? 4));
  const grooveDepth = Math.max(0.5, Number(mat?.grooveDepth ?? 8));
  const grooveSetback = Math.max(0, Number(mat?.grooveSetback ?? 10));
  const nailedBackClearance = Math.max(0, Number(mat?.nailedBackClearance ?? 1));
  const grooveAssemblyClearance = Math.max(0, Number(mat?.grooveAssemblyClearance ?? 2));
  return {
    method,
    masoniteThickness,
    carcassThickness,
    grooveWidth,
    grooveDepth,
    grooveSetback,
    nailedBackClearance,
    grooveAssemblyClearance,
  };
}

export function formatGrooveMachiningNote(s: ResolvedBackSettings): string {
  return `GROOVE FOR ${s.masoniteThickness} mm MASONITE · ${s.grooveWidth} mm WIDE × ${s.grooveDepth} mm DEEP · ${s.grooveSetback} mm SETBACK FROM REAR EDGE`;
}

export function validateBackSettings(cab: CabinetSpec): BackValidationResult {
  const s = getBackSettings(cab);
  const errors: string[] = [];
  const warnings: string[] = [];
  const remainingWallThickness = s.carcassThickness - s.grooveDepth;
  const engagementPerEdge = s.grooveDepth - s.grooveAssemblyClearance / 2;

  if (s.masoniteThickness <= 0) {
    errors.push('Masonite thickness must be greater than 0 mm.');
  }

  if (s.method === 'grooved') {
    if (s.grooveWidth < s.masoniteThickness) {
      errors.push(
        `Groove width (${s.grooveWidth} mm) cannot be narrower than Masonite thickness (${s.masoniteThickness} mm).`,
      );
    } else if (s.grooveWidth - s.masoniteThickness < 0.5) {
      warnings.push(
        `Minimal groove clearance (${(s.grooveWidth - s.masoniteThickness).toFixed(1)} mm) — verify actual Masonite sheet thickness against cutter kerf.`,
      );
    }

    if (s.grooveDepth >= s.carcassThickness) {
      errors.push(
        `Groove depth (${s.grooveDepth} mm) cuts completely through the ${s.carcassThickness} mm board.`,
      );
    } else if (remainingWallThickness < 5) {
      warnings.push(
        `Remaining board wall (${remainingWallThickness.toFixed(1)} mm) is below 5 mm — risk of chipping or breakthrough on the opposite face.`,
      );
    }

    if (s.grooveSetback < 0) {
      errors.push('Groove setback cannot be negative.');
    } else if (s.grooveSetback < 5) {
      warnings.push(
        `Groove setback (${s.grooveSetback} mm) is under 5 mm from the rear edge — high risk of rear-edge blowout.`,
      );
    }

    if (s.grooveSetback + s.grooveWidth >= cab.depth) {
      errors.push(
        `Groove position (${s.grooveSetback + s.grooveWidth} mm) exceeds cabinet depth (${cab.depth} mm).`,
      );
    }

    if (engagementPerEdge <= 0) {
      errors.push(
        `Assembly clearance (${s.grooveAssemblyClearance} mm) exceeds double groove depth (${2 * s.grooveDepth} mm) — Masonite will fall out of grooves.`,
      );
    } else if (engagementPerEdge < 3) {
      warnings.push(
        `Net Masonite engagement (${engagementPerEdge.toFixed(1)} mm per edge) is under 3 mm.`,
      );
    }
  } else {
    if (s.nailedBackClearance > 15) {
      warnings.push(
        `Nailed clearance (${s.nailedBackClearance} mm per edge) leaves a wide unseated rear margin.`,
      );
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    remainingWallThickness,
    engagementPerEdge,
    supplierNote:
      s.method === 'grooved'
        ? 'Groove machining is added on back-supporting carcass boards. If your board supplier does not provide grooving, machine the grooves separately before assembly.'
        : null,
  };
}

export function resolveBackConstructionForMethod(
  cab: CabinetSpec,
  overrideMethod?: BackMount,
): ResolvedBackConstruction {
  const baseSettings = getBackSettings(cab);
  const settings: ResolvedBackSettings = overrideMethod
    ? { ...baseSettings, method: overrideMethod }
    : baseSettings;

  const tc = settings.carcassThickness;
  const innerW = Math.max(20, cab.width - 2 * tc);
  const innerH = Math.max(20, cab.height - 2 * tc);
  const carcassDepth = cab.depth;
  const carcassStartZOffset = 0;

  if (settings.method === 'nailed') {
    const clearance = settings.nailedBackClearance;
    const backWidth = Math.max(20, Math.round((cab.width - 2 * clearance) * 10) / 10);
    const backHeight = Math.max(20, Math.round((cab.height - 2 * clearance) * 10) / 10);
    return {
      settings,
      innerW,
      innerH,
      carcassDepth,
      carcassStartZOffset,
      interiorBackClearZ: 0,
      usableInnerDepth: carcassDepth,
      grooveChannelZStart: 0,
      grooveChannelZEnd: 0,
      masoniteZLocal: -settings.masoniteThickness,
      backWidth,
      backHeight,
      engagementPerEdge: 0,
      grooveDescription: 'NONE (NAILED TO REAR CARCASS FACE)',
    };
  }

  const grooveChannelZStart = settings.grooveSetback;
  const grooveChannelZEnd = settings.grooveSetback + settings.grooveWidth;
  const interiorBackClearZ =
    settings.grooveSetback + Math.max(settings.grooveWidth, settings.masoniteThickness);
  const usableInnerDepth = Math.max(60, carcassDepth - interiorBackClearZ);
  const engagementPerEdge = Math.max(0, settings.grooveDepth - settings.grooveAssemblyClearance / 2);
  const backWidth = Math.max(
    20,
    Math.round((innerW + 2 * settings.grooveDepth - settings.grooveAssemblyClearance) * 10) / 10,
  );
  const backHeight = Math.max(
    20,
    Math.round((innerH + 2 * settings.grooveDepth - settings.grooveAssemblyClearance) * 10) / 10,
  );

  return {
    settings,
    innerW,
    innerH,
    carcassDepth,
    carcassStartZOffset,
    interiorBackClearZ,
    usableInnerDepth,
    grooveChannelZStart,
    grooveChannelZEnd,
    masoniteZLocal: settings.grooveSetback,
    backWidth,
    backHeight,
    engagementPerEdge,
    grooveDescription: formatGrooveMachiningNote(settings),
  };
}

export function resolveBackConstruction(cab: CabinetSpec): ResolvedBackConstruction {
  return resolveBackConstructionForMethod(cab);
}

export function buildPanelGrooveSpec(
  cab: CabinetSpec,
  partKey: string,
): GrooveMachiningSpec | undefined {
  const s = getBackSettings(cab);
  if (s.method !== 'grooved') return undefined;
  if (!GROOVE_SUPPORTED_PART_KEYS.has(partKey)) return undefined;
  return {
    enabled: true,
    masoniteThickness: s.masoniteThickness,
    grooveWidth: s.grooveWidth,
    grooveDepth: s.grooveDepth,
    grooveSetback: s.grooveSetback,
    edge: 'back',
    description: formatGrooveMachiningNote(s),
  };
}

export function resolveDrawerBoxDepth(usableInnerDepth: number): number {
  return Math.max(150, usableInnerDepth - 45);
}

export function compareBackMethods(cab: CabinetSpec): BackMethodComparison {
  const nailed = resolveBackConstructionForMethod(cab, 'nailed');
  const grooved = resolveBackConstructionForMethod(cab, 'grooved');

  const requestedShelfD = cab.shelfDepth;
  const nailedShelfD =
    requestedShelfD && requestedShelfD > 0
      ? Math.min(nailed.usableInnerDepth, requestedShelfD)
      : nailed.usableInnerDepth;
  const groovedShelfD =
    requestedShelfD && requestedShelfD > 0
      ? Math.min(grooved.usableInnerDepth, requestedShelfD)
      : grooved.usableInnerDepth;

  const requestedDivD = cab.dividerDepth;
  const nailedDivD =
    requestedDivD && requestedDivD > 0
      ? Math.min(nailed.usableInnerDepth, requestedDivD)
      : nailed.usableInnerDepth;
  const groovedDivD =
    requestedDivD && requestedDivD > 0
      ? Math.min(grooved.usableInnerDepth, requestedDivD)
      : grooved.usableInnerDepth;

  return {
    carcassW: cab.width,
    carcassH: cab.height,
    carcassD: cab.depth,
    carcassT: nailed.settings.carcassThickness,
    nailed: {
      backW: nailed.backWidth,
      backH: nailed.backHeight,
      backT: nailed.settings.masoniteThickness,
      clearancePerEdge: nailed.settings.nailedBackClearance,
      usableInnerDepth: nailed.usableInnerDepth,
      shelfDepth: nailedShelfD,
      dividerDepth: nailedDivD,
      drawerBoxDepth: resolveDrawerBoxDepth(nailed.usableInnerDepth),
      grooveSpec: nailed.grooveDescription,
    },
    grooved: {
      backW: grooved.backWidth,
      backH: grooved.backHeight,
      backT: grooved.settings.masoniteThickness,
      assemblyClearance: grooved.settings.grooveAssemblyClearance,
      engagementPerEdge: grooved.engagementPerEdge,
      grooveWidth: grooved.settings.grooveWidth,
      grooveDepth: grooved.settings.grooveDepth,
      grooveSetback: grooved.settings.grooveSetback,
      interiorBackClearZ: grooved.interiorBackClearZ,
      usableInnerDepth: grooved.usableInnerDepth,
      shelfDepth: groovedShelfD,
      dividerDepth: groovedDivD,
      drawerBoxDepth: resolveDrawerBoxDepth(grooved.usableInnerDepth),
      grooveSpec: grooved.grooveDescription,
    },
  };
}
