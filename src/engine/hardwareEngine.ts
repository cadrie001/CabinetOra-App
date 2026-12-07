import {
  CabinetSpec,
  CleatSpec,
  DoorStyle,
  HandleColor,
  HandleDrillingEntry,
  HingeSpecEntry,
  MelamineColor,
  PlinthSpec,
  RunnerSpecEntry,
  SafetyWarning,
  ScrewFixingPoint,
} from '../types';
import {
  getHingeModelById,
  getRunnerModelById,
  ManufacturerHingeModel,
  ManufacturerRunnerModel,
  recommendHandleFinishForBoard,
  resolveHandleOverallLength,
  snapToStandardHandleCtc,
} from '../data/hardwareCatalog';
import { getHandleColorOption } from '../data/wallPaintColors';

const FLOOR_CABINET_TYPES = new Set([
  'base',
  'drawer',
  'pedestal',
  'sink',
  'oven_hob',
  'spice_rack',
  'wine_wood',
  'wine_steel',
  'bin',
  'blind_corner',
  'tall',
  'broom_closet',
  'wardrobe',
  'chest',
  'corner',
  'grocery_corner',
  'island',
  'desk',
]);

export function resolvePlinthSpec(cab: CabinetSpec): PlinthSpec {
  const isWallOrAppliance =
    cab.type === 'wall' ||
    cab.type === 'corner_wall' ||
    cab.type === 'microwave' ||
    cab.type === 'extractor_top' ||
    cab.type === 'washing_machine' ||
    cab.type === 'fridge_opening' ||
    cab.elevation >= 650;
  const kpHeight = Math.max(50, cab.kickplate?.height ?? 100);
  const kpSetback = Math.max(0, cab.kickplate?.setback ?? 50);
  const material = cab.plinth?.material ?? 'melamine';
  const defaultThickness =
    material === 'timber' ? 22 : Math.max(12, cab.materials.carcassThickness || 16);

  return {
    enabled:
      cab.plinth?.enabled !== undefined
        ? cab.plinth.enabled
        : !isWallOrAppliance && Boolean(cab.kickplate?.enabled),
    height: Math.max(40, cab.plinth?.height ?? kpHeight),
    material,
    boardThickness: Math.max(12, cab.plinth?.boardThickness ?? defaultThickness),
    railDepth: Math.max(16, cab.plinth?.railDepth ?? (material === 'timber' ? 45 : cab.materials.carcassThickness || 16)),
    frontInset: Math.max(0, cab.plinth?.frontInset ?? kpSetback),
    sideInset: Math.max(0, cab.plinth?.sideInset ?? 0),
    rearInset: Math.max(0, cab.plinth?.rearInset ?? 0),
    crossSupportSpacing: Math.max(300, Math.min(900, cab.plinth?.crossSupportSpacing ?? 600)),
    fixingMethod: cab.plinth?.fixingMethod ?? 'screwed_down_pocket',
    levellingFeet: Boolean(cab.plinth?.levellingFeet),
    levellingFootHeight: Math.max(10, Math.min(80, cab.plinth?.levellingFootHeight ?? 20)),
  };
}

export function isCabinetFloorStandingForPlinth(cab: CabinetSpec): boolean {
  if (
    cab.type === 'wall' ||
    cab.type === 'corner_wall' ||
    cab.type === 'microwave' ||
    cab.type === 'extractor_top' ||
    cab.type === 'washing_machine' ||
    cab.type === 'fridge_opening' ||
    cab.elevation >= 650
  ) {
    return false;
  }
  if (cab.plinth?.enabled === true) return true;
  if (cab.plinth?.enabled === false) return false;
  return FLOOR_CABINET_TYPES.has(cab.type) && cab.kickplate.enabled;
}

export function resolveCleatSpec(cab: CabinetSpec): CleatSpec {
  const raw = cab.cleatConfig;
  const profile = raw?.profile ?? 'light_70x35';
  const material =
    raw?.material ?? (profile === 'melamine_100' ? 'melamine' : 'timber');
  const defaultW =
    profile === 'heavy_90x45' ? 90 : profile === 'melamine_100' ? 100 : 70;
  const defaultT =
    profile === 'heavy_90x45'
      ? 45
      : profile === 'melamine_100'
        ? cab.materials.carcassThickness || 16
        : 35;

  const isWardrobeOrTall =
    cab.type === 'wardrobe' || cab.type === 'tall' || cab.type === 'broom_closet';
  const isBaseOrSink =
    cab.type === 'base' ||
    cab.type === 'sink' ||
    cab.type === 'drawer' ||
    cab.type === 'oven_hob' ||
    cab.type === 'bin' ||
    cab.type === 'spice_rack' ||
    cab.type === 'blind_corner';

  return {
    enabled: raw?.enabled ?? true,
    profile,
    material,
    width: Math.max(35, Math.min(200, raw?.width ?? defaultW)),
    thickness: Math.max(12, Math.min(75, raw?.thickness ?? defaultT)),
    rearTopCleat: raw?.rearTopCleat ?? true,
    rearBottomCleat:
      raw?.rearBottomCleat ??
      (isWardrobeOrTall ||
        isBaseOrSink ||
        cab.type === 'chest' ||
        cab.type === 'wall' ||
        cab.type === 'corner_wall' ||
        cab.type === 'microwave' ||
        cab.type === 'extractor_top'),
    fixedShelfCleats: raw?.fixedShelfCleats ?? (!cab.shelvesAdjustable && cab.shelfCount > 0),
    wardrobeAntiRackCleat: raw?.wardrobeAntiRackCleat ?? isWardrobeOrTall,
    sinkTopCleatWidth: Math.max(40, Math.min(180, raw?.sinkTopCleatWidth ?? 70)),
    baseTopCleatWidth: Math.max(50, Math.min(200, raw?.baseTopCleatWidth ?? 100)),
    screwSpacingMm: Math.max(150, Math.min(600, raw?.screwSpacingMm ?? 300)),
    wallSubstrate: raw?.wallSubstrate ?? 'brick_masonry',
    visible: raw?.visible ?? true,
  };
}

export function resolveKickplateInsetFromFront(cab: CabinetSpec): number {
  const kp = cab.kickplate;
  if (kp.mountMode === 'flush') return 0;
  if (kp.mountMode === 'custom') return Math.max(0, kp.customInset ?? kp.setback);
  return Math.max(0, kp.setback);
}

/**
 * Estimates single door leaf mass (kg) from board area, thickness, and door style.
 * Melamine / PB / MDF density ~ 700 kg/m³; glass insert adds 4mm glass density 2500 kg/m³.
 */
export function estimateDoorWeightKg(
  doorWidthMm: number,
  doorHeightMm: number,
  doorThicknessMm: number,
  doorStyle: DoorStyle = 'solid_wood',
): number {
  const areaSqm = (Math.max(50, doorWidthMm) / 1000) * (Math.max(50, doorHeightMm) / 1000);
  if (doorStyle === 'alu_tinted_glass') {
    const perimeterM = 2 * ((doorWidthMm + doorHeightMm) / 1000);
    const frameMass = perimeterM * 0.72; // ~0.72 kg/m alu stile extrusion
    const glassMass = areaSqm * 0.004 * 2500;
    return Math.round((frameMass + glassMass) * 100) / 100;
  }
  if (doorStyle === 'wood_clear_glass' || doorStyle === 'wood_tinted_glass') {
    const boardMass = areaSqm * 0.42 * (doorThicknessMm / 1000) * 700;
    const glassMass = areaSqm * 0.58 * 0.004 * 2500;
    return Math.round((boardMass + glassMass) * 100) / 100;
  }
  const solidMass = areaSqm * (doorThicknessMm / 1000) * 700;
  return Math.round(solidMass * 100) / 100;
}

export function resolveCabinetHingeModel(cab: CabinetSpec): ManufacturerHingeModel {
  return getHingeModelById(
    cab.hardwareConfig?.hingeModelId,
    cab.hingeType ?? 'soft_close_110',
    cab.hardwareConfig?.hingeBrand,
  );
}

export function resolveCabinetRunnerModel(cab: CabinetSpec): ManufacturerRunnerModel {
  return getRunnerModelById(
    cab.hardwareConfig?.runnerModelId,
    cab.runnerType ?? 'ball_bearing_full',
    cab.hardwareConfig?.runnerBrand,
    cab.hardwareConfig?.runnerClosingAction,
  );
}

export function evaluateDoorHingeCountAndWarnings(
  cab: CabinetSpec,
  doorLabel: string,
  doorWidthMm: number,
  doorHeightMm: number,
  hingeYsFromBottomMm: number[],
): {
  qty: number;
  estimatedWeightKg: number;
  model: ManufacturerHingeModel;
  warnings: string[];
  entry: HingeSpecEntry;
} {
  const model = resolveCabinetHingeModel(cab);
  const td = cab.materials.doorThickness || 16;
  const doorStyle = cab.doorStyle ?? 'solid_wood';
  const weightKg = estimateDoorWeightKg(doorWidthMm, doorHeightMm, td, doorStyle);

  // Height-based baseline
  const countByHeight =
    doorHeightMm > 2100 ? 5 : doorHeightMm > 1500 ? 4 : doorHeightMm > 900 ? 3 : 2;

  // Manufacturer load rating chart
  const countByWeight =
    weightKg <= model.maxLoad2HingesKg
      ? 2
      : weightKg <= model.maxLoad3HingesKg
        ? 3
        : weightKg <= model.maxLoad4HingesKg
          ? 4
          : weightKg <= model.maxLoad5HingesKg
            ? 5
            : Math.ceil(weightKg / 4.2);

  // Leverage boost if door is very wide for tall heights
  const wideLeverageBoost = doorWidthMm > 600 && doorHeightMm > 1200 ? 1 : 0;

  const recommendedQty = Math.max(2, countByHeight, countByWeight + wideLeverageBoost);
  const manualOverride =
    typeof cab.hingeCountOverride === 'number' && Number.isFinite(cab.hingeCountOverride)
      ? Math.max(2, Math.min(8, Math.round(cab.hingeCountOverride)))
      : null;
  const qty = manualOverride ?? recommendedQty;
  const warnings: string[] = [];

  if (manualOverride !== null && manualOverride < recommendedQty) {
    warnings.push(
      `Manual hinge count (${manualOverride}) on ${doorLabel} is below recommended ${recommendedQty} hinges for ${doorHeightMm}mm height & ${weightKg.toFixed(1)}kg weight.`,
    );
  }

  if (doorWidthMm > model.maxDoorWidthMm) {
    warnings.push(
      `${doorLabel} width (${Math.round(doorWidthMm)}mm) exceeds ${model.name} max (${model.maxDoorWidthMm}mm) — risk of hinge sag; consider splitting into pair of doors.`,
    );
  }
  if (doorHeightMm > model.maxDoorHeightMm) {
    warnings.push(
      `${doorLabel} height (${Math.round(doorHeightMm)}mm) exceeds ${model.maxDoorHeightMm}mm rating.`,
    );
  }
  if (weightKg > model.maxLoad5HingesKg) {
    warnings.push(
      `${doorLabel} estimated weight (${weightKg.toFixed(1)} kg) exceeds 5-hinge max (${model.maxLoad5HingesKg} kg).`,
    );
  }

  const entry: HingeSpecEntry = {
    cabinetId: cab.id,
    cabinetName: cab.name,
    doorLabel,
    doorWidthMm: Math.round(doorWidthMm),
    doorHeightMm: Math.round(doorHeightMm),
    estimatedWeightKg: weightKg,
    brand: model.brand,
    modelName: model.name,
    openingAngleDeg: model.openingAngleDeg,
    qty,
    cupDiameterMm: model.cupDiameterMm,
    cupSetbackMm: model.cupSetbackRecommendedMm,
    mountingPlateSpec: model.mountingPlateSpec,
    hingePositionsFromBottomMm: hingeYsFromBottomMm.map((y) => Math.round(y)),
    warnings,
  };

  return { qty, estimatedWeightKg: weightKg, model, warnings, entry };
}

export interface DrawerRunnerEvaluation {
  model: ManufacturerRunnerModel;
  softClose: boolean;
  recommendedLengthMm: number;
  runnerLengthMm: number;
  widthClearanceMm: number;
  sideClearanceMm: number;
  rearClearanceMm: number;
  boxWidthMm: number;
  boxDepthMm: number;
  usableInnerDepthMm: number;
  warnings: string[];
}

export function evaluateDrawerRunnerForOpening(
  cab: CabinetSpec,
  openingWidthMm: number,
  usableInnerDepthMm: number,
  isInternalDrawer: boolean,
): DrawerRunnerEvaluation {
  const model = resolveCabinetRunnerModel(cab);
  const frontSetback =
    isInternalDrawer
      ? 26 // clearance behind hinge/door
      : cab.doorMount === 'inset'
        ? (cab.materials.doorThickness || 16) + 2
        : 2;

  const availableDepthForRunner = usableInnerDepthMm - frontSetback - model.rearClearanceMm;
  const fittingLengths = model.standardLengthsMm.filter((len) => len <= availableDepthForRunner + 0.5);
  const warnings: string[] = [];

  let recommendedLengthMm: number;
  if (fittingLengths.length > 0) {
    recommendedLengthMm = fittingLengths[fittingLengths.length - 1];
  } else {
    recommendedLengthMm = model.standardLengthsMm[0];
    warnings.push(
      `Usable inner depth (${Math.round(usableInnerDepthMm)}mm) is shallower than minimum ${recommendedLengthMm}mm ${model.name} runner (${Math.round(availableDepthForRunner)}mm available).`,
    );
  }

  const overrideLen = cab.hardwareConfig?.runnerLengthOverrideMm;
  const runnerLengthMm =
    typeof overrideLen === 'number' && Number.isFinite(overrideLen) && overrideLen >= 200
      ? overrideLen
      : recommendedLengthMm;

  if (runnerLengthMm > availableDepthForRunner + 0.5) {
    warnings.push(
      `Selected ${runnerLengthMm}mm runner exceeds available inner depth (${Math.round(availableDepthForRunner)}mm) — recommended size is ${recommendedLengthMm}mm.`,
    );
  }

  // Exact clearance calculation (critical: NEVER apply 12.7mm/side to undermount!)
  const widthClearanceMm = model.totalBoxWidthClearanceMm;
  const boxWidthMm = Math.max(80, Math.round(openingWidthMm - widthClearanceMm));
  const boxDepthMm =
    model.mountKind === 'undermount'
      ? Math.max(150, runnerLengthMm - 10)
      : Math.max(150, runnerLengthMm - 5);

  if (openingWidthMm > model.maxDrawerWidthMm) {
    warnings.push(
      `Drawer opening (${Math.round(openingWidthMm)}mm) exceeds ${model.name} width limit (${model.maxDrawerWidthMm}mm) — upgrade to Blum MOVENTO or Heavy-Duty 68kg BB.`,
    );
  }

  return {
    model,
    softClose: model.softClose,
    recommendedLengthMm,
    runnerLengthMm,
    widthClearanceMm,
    sideClearanceMm: model.sideClearanceMm,
    rearClearanceMm: model.rearClearanceMm,
    boxWidthMm,
    boxDepthMm,
    usableInnerDepthMm: Math.round(usableInnerDepthMm),
    warnings,
  };
}

export function resolveEffectiveHandleSpecs(
  cab: CabinetSpec,
  colors: MelamineColor[],
  frontWidthMm: number,
): {
  handleCountPerFront: number;
  ctcMm: number;
  overallLengthMm: number;
  finish: HandleColor;
  finishLabel: string;
  finishReason: string;
  isAutoFinish: boolean;
} {
  if (cab.handleType === 'push_to_open' || cab.handleType === 'groove') {
    const finish = cab.handleColor ?? 'chrome';
    const opt = getHandleColorOption(finish);
    return {
      handleCountPerFront: 0,
      ctcMm: 0,
      overallLengthMm: 0,
      finish,
      finishLabel: opt.label,
      finishReason: cab.handleType === 'push_to_open' ? 'Push-to-open magnetic latch' : 'Integrated routed finger groove',
      isAutoFinish: false,
    };
  }

  const threshold = cab.hardwareConfig?.wideHandleThresholdMm ?? 800;
  const dualEnabled = cab.hardwareConfig?.dualHandlesOnWide ?? true;
  const handleCountPerFront =
    cab.handleType !== 'finger_pull' && dualEnabled && frontWidthMm >= threshold
      ? 2
      : 1;

  const ctcOpt =
    cab.hardwareConfig?.handleCtcMm !== undefined
      ? {
          ctcMm: cab.hardwareConfig.handleCtcMm,
          overallMm: resolveHandleOverallLength(cab.hardwareConfig.handleCtcMm),
        }
      : snapToStandardHandleCtc(cab.handleLength || 160);

  const overallLengthMm =
    cab.handleType === 'knob'
      ? 32
      : cab.handleType === 'finger_pull'
        ? Math.round(frontWidthMm * 0.88)
        : ctcOpt.overallMm;

  const doorCol = colors.find((c) => c.id === cab.materials.doorColorId);
  const autoRec = recommendHandleFinishForBoard(doorCol);
  const useAuto = cab.hardwareConfig?.handleFinishAuto === true || !cab.handleColor;
  const finish = useAuto ? autoRec.color : (cab.handleColor ?? autoRec.color);
  const finishOpt = getHandleColorOption(finish);

  return {
    handleCountPerFront,
    ctcMm: cab.handleType === 'knob' || cab.handleType === 'finger_pull' ? 0 : ctcOpt.ctcMm,
    overallLengthMm,
    finish,
    finishLabel: finishOpt.label,
    finishReason: autoRec.reason,
    isAutoFinish: useAuto,
  };
}

export function buildHandleDrillingEntry(
  cab: CabinetSpec,
  colors: MelamineColor[],
  frontLabel: string,
  frontWidthMm: number,
  frontHeightMm: number,
  role: 'door_left' | 'door_right' | 'top_door_left' | 'top_door_right' | 'corner_door_z' | 'corner_door_x' | 'drawer',
  frontWorldBottomMm = cab.elevation + (cab.kickplate.enabled ? cab.kickplate.height : 0),
): HandleDrillingEntry {
  const eff = resolveEffectiveHandleSpecs(cab, colors, frontWidthMm);
  const holes: { xFromLeftMm: number; yFromBottomMm: number }[] = [];
  let notes = eff.finishReason;

  if (eff.handleCountPerFront > 0) {
    if (role === 'drawer') {
      const yFromBot = Math.round(frontHeightMm / 2);
      if (eff.handleCountPerFront === 2) {
        const centers = [frontWidthMm * 0.25, frontWidthMm * 0.75];
        for (const cx of centers) {
          if (eff.ctcMm > 0) {
            holes.push(
              { xFromLeftMm: Math.round(cx - eff.ctcMm / 2), yFromBottomMm: yFromBot },
              { xFromLeftMm: Math.round(cx + eff.ctcMm / 2), yFromBottomMm: yFromBot },
            );
          } else {
            holes.push({ xFromLeftMm: Math.round(cx), yFromBottomMm: yFromBot });
          }
        }
        notes = `Dual symmetrical handles on wide drawer (${Math.round(frontWidthMm)}mm >= ${cab.hardwareConfig?.wideHandleThresholdMm ?? 800}mm).`;
      } else {
        const cx = frontWidthMm / 2;
        if (eff.ctcMm > 0) {
          holes.push(
            { xFromLeftMm: Math.round(cx - eff.ctcMm / 2), yFromBottomMm: yFromBot },
            { xFromLeftMm: Math.round(cx + eff.ctcMm / 2), yFromBottomMm: yFromBot },
          );
        } else {
          holes.push({ xFromLeftMm: Math.round(cx), yFromBottomMm: yFromBot });
        }
      }
    } else {
      // Door handle placement: opposite hinge edge (35mm edge inset)
      const isLeftHinged = role === 'door_left' || role === 'top_door_left' || role === 'corner_door_z';
      const xInset = 35;
      const hx = Math.round(isLeftHinged ? Math.max(20, frontWidthMm - xInset) : Math.min(frontWidthMm - 20, xInset));
      const clampedLen = Math.min(frontHeightMm * 0.75, eff.ctcMm);

      let cy: number;
      if (cab.handlePosition === 'top') {
        cy = frontHeightMm - Math.max(45, clampedLen / 2 + 32);
      } else if (cab.handlePosition === 'bottom') {
        cy = Math.max(45, clampedLen / 2 + 32);
      } else if (frontHeightMm >= 1400) {
        // Ergonomic wardrobe/tall height (~1050mm from floor)
        const targetFloorY = cab.hardwareConfig?.ergonomicHandleHeightMm ?? 1050;
        cy = Math.max(120, Math.min(frontHeightMm - 120, targetFloorY - frontWorldBottomMm));
        notes = `Ergonomic handle center at ${Math.round(targetFloorY)}mm from floor.`;
      } else {
        cy = frontHeightMm / 2;
      }

      if (eff.ctcMm > 0) {
        holes.push(
          { xFromLeftMm: hx, yFromBottomMm: Math.round(cy - eff.ctcMm / 2) },
          { xFromLeftMm: hx, yFromBottomMm: Math.round(cy + eff.ctcMm / 2) },
        );
      } else {
        holes.push({ xFromLeftMm: hx, yFromBottomMm: Math.round(cy) });
      }
    }
  }

  return {
    cabinetId: cab.id,
    cabinetName: cab.name,
    frontLabel,
    frontWidthMm: Math.round(frontWidthMm),
    frontHeightMm: Math.round(frontHeightMm),
    handleType: cab.handleType,
    handleCount: eff.handleCountPerFront,
    ctcMm: eff.ctcMm,
    overallLengthMm: eff.overallLengthMm,
    finish: eff.finish,
    finishLabel: eff.finishLabel,
    isAutoRecommendedFinish: eff.isAutoFinish,
    holes,
    notes,
  };
}

/**
 * Generates screw fixing positions from inside the carcass down into the plinth rails,
 * avoiding drawer runner tracks & hinge mounting zones near side gables.
 */
export function buildCarcassToPlinthFixingPoints(
  cab: CabinetSpec,
  plinth: PlinthSpec,
  localOriginX: number,
  carcassBottomY: number,
): ScrewFixingPoint[] {
  const pts: ScrewFixingPoint[] = [];
  const tc = cab.materials.carcassThickness || 16;
  const frontZ = cab.depth - plinth.frontInset - tc / 2;
  const rearZ = plinth.rearInset + tc / 2;

  // Keep screws at least 75mm clear inside gables to avoid hinge mounting plates / drawer side runners
  const safeMinX = localOriginX + tc + 75;
  const safeMaxX = localOriginX + cab.width - tc - 75;

  const xs =
    safeMaxX > safeMinX + 80
      ? cab.width >= 900
        ? [safeMinX, localOriginX + cab.width / 2, safeMaxX]
        : [safeMinX, safeMaxX]
      : [localOriginX + cab.width / 2];

  const screwSpec =
    plinth.fixingMethod === 'l_brackets'
      ? 'L-bracket + 4× 3.5×16mm screws'
      : plinth.fixingMethod === 'corner_brackets'
        ? 'Corner block + 2× 3.5×25mm screws'
        : '3.5×50mm carcass assembly screw through carcass floor';

  for (const x of xs) {
    pts.push({
      x: Math.round(x),
      y: Math.round(carcassBottomY),
      z: Math.round(Math.max(40, frontZ)),
      face: 'Carcass Floor → Front Plinth Rail',
      screwSpec,
      avoidHardwareNote: 'Clear of front hinge plates & drawer runner channels (>=75mm from gables)',
    });
    pts.push({
      x: Math.round(x),
      y: Math.round(carcassBottomY),
      z: Math.round(Math.max(20, rearZ)),
      face: 'Carcass Floor → Rear Plinth Rail',
      screwSpec,
      avoidHardwareNote: 'Clear of Masonite rear groove/back plane',
    });
  }
  return pts;
}

export function buildKickplateScrewPoints(
  spanStartX: number,
  spanLengthMm: number,
  kickplateY: number,
  kickplateHeight: number,
  kickplateZ: number,
): ScrewFixingPoint[] {
  const pts: ScrewFixingPoint[] = [];
  const count = Math.max(2, Math.ceil(spanLengthMm / 550) + 1);
  const edgeMargin = Math.min(80, spanLengthMm * 0.12);
  const usable = Math.max(20, spanLengthMm - 2 * edgeMargin);
  for (let i = 0; i < count; i++) {
    const x =
      count === 1
        ? spanStartX + spanLengthMm / 2
        : spanStartX + edgeMargin + (usable * i) / (count - 1);
    pts.push({
      x: Math.round(x),
      y: Math.round(kickplateY + kickplateHeight / 2),
      z: Math.round(kickplateZ),
      face: 'Front Plinth Rail (Concealed/Removable)',
      screwSpec: '3.5×30mm black/cap screw or snap-off plinth clip',
      avoidHardwareNote: 'Removable for plumbing & levelling maintenance',
    });
  }
  return pts;
}

export function collectCabinetSafetyWarnings(
  cab: CabinetSpec,
  hingeEntries: HingeSpecEntry[],
  runnerEntries: RunnerSpecEntry[],
): SafetyWarning[] {
  const warnings: SafetyWarning[] = [];

  for (const h of hingeEntries) {
    for (const msg of h.warnings) {
      warnings.push({
        id: `hinge_${cab.id}_${h.doorLabel}_${warnings.length}`,
        cabinetId: cab.id,
        cabinetName: cab.name,
        severity: 'warning',
        category: 'hinge',
        message: msg,
        recommendation: 'Add extra hinges, narrow door width, or select a higher-capacity hinge series.',
      });
    }
  }

  for (const r of runnerEntries) {
    for (const msg of r.warnings) {
      warnings.push({
        id: `runner_${cab.id}_${r.drawerLabel}_${warnings.length}`,
        cabinetId: cab.id,
        cabinetName: cab.name,
        severity: 'warning',
        category: 'runner',
        message: msg,
        recommendation: 'Increase cabinet depth, switch runner length, or upgrade runner capacity.',
      });
    }
  }

  const plinth = resolvePlinthSpec(cab);
  if (plinth.enabled && plinth.crossSupportSpacing > 750 && cab.width >= 900) {
    warnings.push({
      id: `plinth_span_${cab.id}`,
      cabinetId: cab.id,
      cabinetName: cab.name,
      severity: 'warning',
      category: 'plinth',
      message: `Plinth cross-support spacing (${plinth.crossSupportSpacing}mm) on ${cab.width}mm wide unit may cause sagging.`,
      recommendation: 'Keep internal plinth cross-supports at <= 600 mm centres.',
    });
  }

  if (cab.type === 'sink' && resolveCleatSpec(cab).sinkTopCleatWidth! > 110) {
    warnings.push({
      id: `sink_cleat_${cab.id}`,
      cabinetId: cab.id,
      cabinetName: cab.name,
      severity: 'info',
      category: 'cleat',
      message: `Sink top cleat width (${resolveCleatSpec(cab).sinkTopCleatWidth}mm) may encroach on drop-in basin flange.`,
      recommendation: 'Keep sink top front/rear rails at 70mm for basin clearance.',
    });
  }

  return warnings;
}
