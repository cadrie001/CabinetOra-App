import {
  CleatProfilePreset,
  HandleColor,
  HingeBrand,
  HingeHardwareType,
  MelamineColor,
  RunnerBrand,
  RunnerHardwareType,
} from '../types';

export interface ManufacturerHingeModel {
  id: string;
  brand: HingeBrand;
  name: string;
  series: string;
  hingeType: HingeHardwareType;
  openingAngleDeg: number;
  softClose: boolean;
  pushToOpen: boolean;
  cupDiameterMm: number; // 35 mm Euro standard
  cupDepthMm: number; // typically 13 mm
  cupSetbackKMinMm: number;
  cupSetbackKMaxMm: number;
  cupSetbackRecommendedMm: number;
  mountingPlateSpec: string;
  maxDoorWidthMm: number;
  maxDoorHeightMm: number;
  maxLoad2HingesKg: number;
  maxLoad3HingesKg: number;
  maxLoad4HingesKg: number;
  maxLoad5HingesKg: number;
  notes: string;
}

export interface ManufacturerRunnerModel {
  id: string;
  brand: RunnerBrand;
  name: string;
  series: string;
  runnerType: RunnerHardwareType;
  mountKind: 'side_mount' | 'undermount' | 'roller';
  extensionLabel: string;
  softClose: boolean;
  loadCapacityKg: number;
  standardLengthsMm: number[];
  /** Width clearance subtracted from internal opening for BOTH sides combined (mm) */
  totalBoxWidthClearanceMm: number;
  /** Per-side nominal gap (half of totalBoxWidthClearanceMm for side/roller, 5mm inside gable for undermount) */
  sideClearanceMm: number;
  /** Minimum clearance from drawer back to rear usable inner depth (mm) */
  rearClearanceMm: number;
  /** Required bottom recess for undermount runner channel (mm) */
  bottomRecessMm: number;
  maxDrawerSideThicknessMm: number;
  maxDrawerWidthMm: number;
  accessoriesPerPair: string;
  notes: string;
}

export interface HandleCtcOption {
  ctcMm: number;
  overallMm: number;
  label: string;
}

export interface CleatProfileOption {
  id: CleatProfilePreset;
  label: string;
  material: 'melamine' | 'timber';
  widthMm: number;
  thicknessMm: number;
  description: string;
}

export const MANUFACTURER_HINGES: ManufacturerHingeModel[] = [
  {
    id: 'blum-cliptop-110',
    brand: 'blum',
    name: 'Blum CLIP top BLUMOTION 110°',
    series: '71B3550 / 173L6100',
    hingeType: 'soft_close_110',
    openingAngleDeg: 110,
    softClose: true,
    pushToOpen: false,
    cupDiameterMm: 35,
    cupDepthMm: 13,
    cupSetbackKMinMm: 3,
    cupSetbackKMaxMm: 7,
    cupSetbackRecommendedMm: 4.5,
    mountingPlateSpec: '173L6100 Cruciform (0mm / H0)',
    maxDoorWidthMm: 650,
    maxDoorHeightMm: 2400,
    maxLoad2HingesKg: 9,
    maxLoad3HingesKg: 14,
    maxLoad4HingesKg: 19,
    maxLoad5HingesKg: 24,
    notes: 'Integrated adjustable BLUMOTION damper, cam depth/side adjustment.',
  },
  {
    id: 'hettich-sensys-110',
    brand: 'hettich',
    name: 'Hettich Sensys 8645i 110°',
    series: '9071205 / 9071625',
    hingeType: 'soft_close_110',
    openingAngleDeg: 110,
    softClose: true,
    pushToOpen: false,
    cupDiameterMm: 35,
    cupDepthMm: 12.8,
    cupSetbackKMinMm: 3,
    cupSetbackKMaxMm: 7,
    cupSetbackRecommendedMm: 4.5,
    mountingPlateSpec: '9071625 Cruciform D1.5mm',
    maxDoorWidthMm: 650,
    maxDoorHeightMm: 2400,
    maxLoad2HingesKg: 9,
    maxLoad3HingesKg: 14,
    maxLoad4HingesKg: 19,
    maxLoad5HingesKg: 24,
    notes: 'Wide 35° self-closing angle with concealed Silent System damper.',
  },
  {
    id: 'grass-tiomos-110',
    brand: 'grass',
    name: 'Grass Tiomos 110° Soft-Close',
    series: 'F028138518',
    hingeType: 'soft_close_110',
    openingAngleDeg: 110,
    softClose: true,
    pushToOpen: false,
    cupDiameterMm: 35,
    cupDepthMm: 12.6,
    cupSetbackKMinMm: 3,
    cupSetbackKMaxMm: 6.5,
    cupSetbackRecommendedMm: 4.5,
    mountingPlateSpec: 'Tiomos Impresso H0/H2',
    maxDoorWidthMm: 650,
    maxDoorHeightMm: 2400,
    maxLoad2HingesKg: 9,
    maxLoad3HingesKg: 14,
    maxLoad4HingesKg: 19,
    maxLoad5HingesKg: 24,
    notes: '3-stage damper adjustment inside hinge arm.',
  },
  {
    id: 'blum-cliptop-std-110',
    brand: 'blum',
    name: 'Blum CLIP top 110° Standard',
    series: '71T3550',
    hingeType: 'standard_110',
    openingAngleDeg: 110,
    softClose: false,
    pushToOpen: false,
    cupDiameterMm: 35,
    cupDepthMm: 13,
    cupSetbackKMinMm: 3,
    cupSetbackKMaxMm: 7,
    cupSetbackRecommendedMm: 4.5,
    mountingPlateSpec: '173L6100 Cruciform H0',
    maxDoorWidthMm: 650,
    maxDoorHeightMm: 2400,
    maxLoad2HingesKg: 8.5,
    maxLoad3HingesKg: 13.5,
    maxLoad4HingesKg: 18,
    maxLoad5HingesKg: 22,
    notes: 'Self-closing spring hinge without integrated damper.',
  },
  {
    id: 'blum-cliptop-155',
    brand: 'blum',
    name: 'Blum CLIP top BLUMOTION 155°',
    series: '71B7550 Zero-Protrusion',
    hingeType: 'corner_165',
    openingAngleDeg: 155,
    softClose: true,
    pushToOpen: false,
    cupDiameterMm: 35,
    cupDepthMm: 11.7,
    cupSetbackKMinMm: 3,
    cupSetbackKMaxMm: 8,
    cupSetbackRecommendedMm: 5,
    mountingPlateSpec: '173L6100 Cruciform H0',
    maxDoorWidthMm: 650,
    maxDoorHeightMm: 2400,
    maxLoad2HingesKg: 8,
    maxLoad3HingesKg: 13,
    maxLoad4HingesKg: 18,
    maxLoad5HingesKg: 23,
    notes: '0 mm inner protrusion at 90° — ideal for internal pullout drawers behind doors.',
  },
  {
    id: 'hettich-sensys-165',
    brand: 'hettich',
    name: 'Hettich Sensys 8657i 165° Corner',
    series: '9099540 / Wide Angle',
    hingeType: 'corner_165',
    openingAngleDeg: 165,
    softClose: true,
    pushToOpen: false,
    cupDiameterMm: 35,
    cupDepthMm: 11.6,
    cupSetbackKMinMm: 3,
    cupSetbackKMaxMm: 7,
    cupSetbackRecommendedMm: 5,
    mountingPlateSpec: '9071625 Cruciform H0',
    maxDoorWidthMm: 650,
    maxDoorHeightMm: 2400,
    maxLoad2HingesKg: 8,
    maxLoad3HingesKg: 13,
    maxLoad4HingesKg: 17,
    maxLoad5HingesKg: 22,
    notes: 'Zero-protrusion wide angle hinge for corner units and internal drawers.',
  },
  {
    id: 'blum-tip-on',
    brand: 'blum',
    name: 'Blum 110° Unsprung + TIP-ON',
    series: '70T3550.TL + 956A1004',
    hingeType: 'push_tip_on',
    openingAngleDeg: 110,
    softClose: false,
    pushToOpen: true,
    cupDiameterMm: 35,
    cupDepthMm: 13,
    cupSetbackKMinMm: 3,
    cupSetbackKMaxMm: 7,
    cupSetbackRecommendedMm: 4.5,
    mountingPlateSpec: '173L6100 + Magnetic Tip-On Adapter',
    maxDoorWidthMm: 600,
    maxDoorHeightMm: 2200,
    maxLoad2HingesKg: 8,
    maxLoad3HingesKg: 12,
    maxLoad4HingesKg: 16,
    maxLoad5HingesKg: 20,
    notes: 'Handleless push-to-open springless hinge paired with magnetic plunger latch.',
  },
  {
    id: 'blum-aventos-hkxs',
    brand: 'blum',
    name: 'Blum AVENTOS HK-XS Gas Lift Stay (105°)',
    series: '20K1101 + CLIP top 110°',
    hingeType: 'gas_lift_top',
    openingAngleDeg: 105,
    softClose: true,
    pushToOpen: false,
    cupDiameterMm: 35,
    cupDepthMm: 13,
    cupSetbackKMinMm: 3,
    cupSetbackKMaxMm: 7,
    cupSetbackRecommendedMm: 4.5,
    mountingPlateSpec: '173L6100 Top Plate + 20K4101 Lift Bracket Pair',
    maxDoorWidthMm: 1200,
    maxDoorHeightMm: 600,
    maxLoad2HingesKg: 7,
    maxLoad3HingesKg: 11,
    maxLoad4HingesKg: 14,
    maxLoad5HingesKg: 18,
    notes: 'Down-to-top upward flap door mechanism; includes dual gas lift stays + top-edge Euro hinges.',
  },
  {
    id: 'generic-gas-strut-100n',
    brand: 'generic',
    name: 'Pneumatic Gas Lifter Stay 100N (Pair)',
    series: '100N Soft-Open Stay',
    hingeType: 'gas_lift_top',
    openingAngleDeg: 100,
    softClose: true,
    pushToOpen: false,
    cupDiameterMm: 35,
    cupDepthMm: 13,
    cupSetbackKMinMm: 3,
    cupSetbackKMaxMm: 7,
    cupSetbackRecommendedMm: 4.5,
    mountingPlateSpec: '35mm Top-Edge Cup + Gable Gas Ball-Stud Bracket',
    maxDoorWidthMm: 1100,
    maxDoorHeightMm: 550,
    maxLoad2HingesKg: 6.5,
    maxLoad3HingesKg: 10,
    maxLoad4HingesKg: 13,
    maxLoad5HingesKg: 16,
    notes: 'Dual 100N gas compression struts fitted to left/right inner gables for overhead upward flap doors.',
  },
];

export const MANUFACTURER_RUNNERS: ManufacturerRunnerModel[] = [
  {
    id: 'accuride-3832',
    brand: 'accuride',
    name: 'Accuride DZ3832 Ball Bearing',
    series: '3832EC Full Extension',
    runnerType: 'ball_bearing_full',
    mountKind: 'side_mount',
    extensionLabel: 'Full Extension (100%)',
    softClose: false,
    loadCapacityKg: 45,
    standardLengthsMm: [250, 300, 350, 400, 450, 500, 550, 600],
    totalBoxWidthClearanceMm: 25.4,
    sideClearanceMm: 12.7,
    rearClearanceMm: 10,
    bottomRecessMm: 0,
    maxDrawerSideThicknessMm: 19,
    maxDrawerWidthMm: 900,
    accessoriesPerPair: 'Front disconnect lever + 12× M4×16mm pan-head mounting screws',
    notes: 'Industry standard 12.7mm side clearance per side (25.4mm total).',
  },
  {
    id: 'kingslide-sc',
    brand: 'kingslide',
    name: 'KingSlide 45mm Soft-Close BB',
    series: '3504SC Full Extension',
    runnerType: 'ball_bearing_full',
    mountKind: 'side_mount',
    extensionLabel: 'Full Extension Soft-Close',
    softClose: true,
    loadCapacityKg: 45,
    standardLengthsMm: [300, 350, 400, 450, 500, 550, 600],
    totalBoxWidthClearanceMm: 25.4,
    sideClearanceMm: 12.7,
    rearClearanceMm: 12,
    bottomRecessMm: 0,
    maxDrawerSideThicknessMm: 19,
    maxDrawerWidthMm: 900,
    accessoriesPerPair: 'Quick-release cam lever + 12× 3.5×16mm chipboard screws',
    notes: 'Concealed side-mount hydraulic damper; 12.7mm per side clearance.',
  },
  {
    id: 'accuride-hd-68',
    brand: 'accuride',
    name: 'Accuride DZ5321 Heavy-Duty',
    series: '5321-68kg Heavy Duty',
    runnerType: 'ball_bearing_full',
    mountKind: 'side_mount',
    extensionLabel: 'Full Extension Heavy Duty',
    softClose: false,
    loadCapacityKg: 68,
    standardLengthsMm: [300, 350, 400, 450, 500, 550, 600],
    totalBoxWidthClearanceMm: 38.2,
    sideClearanceMm: 19.1,
    rearClearanceMm: 15,
    bottomRecessMm: 0,
    maxDrawerSideThicknessMm: 22,
    maxDrawerWidthMm: 1200,
    accessoriesPerPair: 'Heavy-duty mounting bracket kit + 16× M5 euro screws',
    notes: 'Recommended for wide pan/tool drawers >750mm or heavy loads (19.1mm/side).',
  },
  {
    id: 'blum-tandem-560h',
    brand: 'blum',
    name: 'Blum TANDEM 560H BLUMOTION',
    series: '560H Concealed Undermount',
    runnerType: 'soft_close_undermount',
    mountKind: 'undermount',
    extensionLabel: 'Full Extension Undermount',
    softClose: true,
    loadCapacityKg: 30,
    standardLengthsMm: [270, 300, 350, 400, 450, 500, 550],
    totalBoxWidthClearanceMm: 10,
    sideClearanceMm: 5,
    rearClearanceMm: 15,
    bottomRecessMm: 13,
    maxDrawerSideThicknessMm: 16,
    maxDrawerWidthMm: 850,
    accessoriesPerPair: 'T51.1700 Locking Devices (1 pair) + Rear Alignment Brackets (1 pair)',
    notes: 'Box width = Opening - (2×sideThickness - 42mm) or Opening - 10mm for 16mm sides; 13mm bottom recess required.',
  },
  {
    id: 'blum-movento',
    brand: 'blum',
    name: 'Blum MOVENTO 760H BLUMOTION',
    series: '760H Heavy Undermount',
    runnerType: 'soft_close_undermount',
    mountKind: 'undermount',
    extensionLabel: 'Full Ext. Synchronized Undermount',
    softClose: true,
    loadCapacityKg: 40,
    standardLengthsMm: [300, 350, 400, 450, 500, 550, 600],
    totalBoxWidthClearanceMm: 10,
    sideClearanceMm: 5,
    rearClearanceMm: 15,
    bottomRecessMm: 13,
    maxDrawerSideThicknessMm: 16,
    maxDrawerWidthMm: 1050,
    accessoriesPerPair: 'MOVENTO T51.7601 Locking Clips + Synchronisation Linkage for >700mm',
    notes: '4D tool-free front tilt/height adjustment; ideal for wide drawers.',
  },
  {
    id: 'hettich-quadro-v6',
    brand: 'hettich',
    name: 'Hettich Quadro V6 Silent System',
    series: '9109695 Undermount',
    runnerType: 'soft_close_undermount',
    mountKind: 'undermount',
    extensionLabel: 'Full Extension Undermount',
    softClose: true,
    loadCapacityKg: 30,
    standardLengthsMm: [250, 300, 350, 400, 450, 500, 550],
    totalBoxWidthClearanceMm: 10,
    sideClearanceMm: 5,
    rearClearanceMm: 15,
    bottomRecessMm: 13,
    maxDrawerSideThicknessMm: 16,
    maxDrawerWidthMm: 850,
    accessoriesPerPair: 'Quadro Catch Clip Pair + Rear Drill Pin Jig',
    notes: '10mm total inner width clearance for 16mm drawer boxes.',
  },
  {
    id: 'euro-roller',
    brand: 'generic',
    name: 'Euro Epoxy Roller Runner',
    series: 'Standard Bottom-Lip 3/4 Ext',
    runnerType: 'standard_roller',
    mountKind: 'roller',
    extensionLabel: '3/4 Extension Self-Close Lip',
    softClose: false,
    loadCapacityKg: 25,
    standardLengthsMm: [250, 300, 350, 400, 450, 500, 550, 600],
    totalBoxWidthClearanceMm: 25,
    sideClearanceMm: 12.5,
    rearClearanceMm: 10,
    bottomRecessMm: 0,
    maxDrawerSideThicknessMm: 19,
    maxDrawerWidthMm: 750,
    accessoriesPerPair: '10× 3.5×16mm countersunk euro screws',
    notes: 'Economical epoxy-coated steel roller runner (12.5mm side clearance per side).',
  },
];

export const STANDARD_HANDLE_SIZES: HandleCtcOption[] = [
  { ctcMm: 96, overallMm: 116, label: '96 mm CTC (116 mm Overall)' },
  { ctcMm: 128, overallMm: 148, label: '128 mm CTC (148 mm Overall)' },
  { ctcMm: 160, overallMm: 188, label: '160 mm CTC (188 mm Overall)' },
  { ctcMm: 192, overallMm: 220, label: '192 mm CTC (220 mm Overall)' },
  { ctcMm: 224, overallMm: 252, label: '224 mm CTC (252 mm Overall)' },
  { ctcMm: 256, overallMm: 288, label: '256 mm CTC (288 mm Overall)' },
  { ctcMm: 320, overallMm: 352, label: '320 mm CTC (352 mm Overall)' },
  { ctcMm: 448, overallMm: 480, label: '448 mm CTC (480 mm Overall)' },
];

export const CLEAT_PROFILE_OPTIONS: CleatProfileOption[] = [
  {
    id: 'light_70x35',
    label: 'Light Duty PAR Pine (70 × 35 mm)',
    material: 'timber',
    widthMm: 70,
    thicknessMm: 35,
    description: 'Standard wall/cupboard & fixed-shelf timber batten',
  },
  {
    id: 'heavy_90x45',
    label: 'Heavy Duty Structural (90 × 45 mm)',
    material: 'timber',
    widthMm: 90,
    thicknessMm: 45,
    description: 'Heavy pantry, tall wardrobe anti-racking & high-load support',
  },
  {
    id: 'melamine_100',
    label: 'Matched Melamine Rail (100 × 16 mm)',
    material: 'melamine',
    widthMm: 100,
    thicknessMm: 16,
    description: 'Matches carcass melamine colour & thickness',
  },
  {
    id: 'custom',
    label: 'Custom Cleat Section',
    material: 'timber',
    widthMm: 70,
    thicknessMm: 35,
    description: 'Custom width × thickness & material',
  },
];

export function resolveHandleOverallLength(ctcMm: number): number {
  const exact = STANDARD_HANDLE_SIZES.find((o) => o.ctcMm === ctcMm);
  if (exact) return exact.overallMm;
  // Nearest CTC match + proportional ends (typical +24..32mm overhang)
  if (ctcMm <= 0) return 32;
  return Math.round(ctcMm + Math.min(34, Math.max(20, ctcMm * 0.14)));
}

export function snapToStandardHandleCtc(lengthMm: number): HandleCtcOption {
  let best = STANDARD_HANDLE_SIZES[2]; // default 160mm
  let bestDiff = Infinity;
  for (const opt of STANDARD_HANDLE_SIZES) {
    const diff = Math.abs(opt.ctcMm - lengthMm);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = opt;
    }
  }
  return best;
}

export function getHingeModelById(
  id: string | undefined,
  fallbackType: HingeHardwareType,
  preferredBrand?: HingeBrand,
): ManufacturerHingeModel {
  if (id) {
    const found = MANUFACTURER_HINGES.find((h) => h.id === id);
    if (found) return found;
  }
  if (preferredBrand && preferredBrand !== 'generic') {
    const byBrandAndType = MANUFACTURER_HINGES.find(
      (h) => h.brand === preferredBrand && h.hingeType === fallbackType,
    );
    if (byBrandAndType) return byBrandAndType;
  }
  return (
    MANUFACTURER_HINGES.find((h) => h.hingeType === fallbackType) ??
    MANUFACTURER_HINGES[0]
  );
}

export function getRunnerModelById(
  id: string | undefined,
  fallbackType: RunnerHardwareType,
  preferredBrand?: RunnerBrand,
  closingAction?: 'standard' | 'soft_close',
): ManufacturerRunnerModel {
  if (id) {
    const found = MANUFACTURER_RUNNERS.find((r) => r.id === id);
    if (found && (!closingAction || found.softClose === (closingAction === 'soft_close'))) {
      return found;
    }
  }
  if (closingAction) {
    const wantSoft = closingAction === 'soft_close';
    const byTypeAndAction = MANUFACTURER_RUNNERS.find(
      (r) =>
        r.runnerType === fallbackType &&
        r.softClose === wantSoft &&
        (!preferredBrand || preferredBrand === 'generic' || r.brand === preferredBrand),
    );
    if (byTypeAndAction) return byTypeAndAction;
    const anyByTypeAndAction = MANUFACTURER_RUNNERS.find(
      (r) => r.runnerType === fallbackType && r.softClose === wantSoft,
    );
    if (anyByTypeAndAction) return anyByTypeAndAction;
    const anyByAction = MANUFACTURER_RUNNERS.find((r) => r.softClose === wantSoft);
    if (anyByAction) return anyByAction;
  }
  if (preferredBrand && preferredBrand !== 'generic') {
    const byBrandAndType = MANUFACTURER_RUNNERS.find(
      (r) => r.brand === preferredBrand && r.runnerType === fallbackType,
    );
    if (byBrandAndType) return byBrandAndType;
  }
  return (
    MANUFACTURER_RUNNERS.find((r) => r.runnerType === fallbackType) ??
    MANUFACTURER_RUNNERS[0]
  );
}

export function recommendHandleFinishForBoard(
  doorColor: MelamineColor | undefined,
): { color: HandleColor; reason: string } {
  if (!doorColor) {
    return { color: 'brushed_nickel', reason: 'Neutral versatile satin finish' };
  }
  const hex = doorColor.hex.replace('#', '');
  const r = parseInt(hex.slice(0, 2) || 'cc', 16) / 255;
  const g = parseInt(hex.slice(2, 4) || 'cc', 16) / 255;
  const b = parseInt(hex.slice(4, 6) || 'cc', 16) / 255;
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;

  if (doorColor.isWoodgrain) {
    if (luminance < 0.28) {
      return {
        color: 'brass_gold',
        reason: `Warm brushed gold highlights dark woodgrain (${doorColor.name})`,
      };
    }
    return {
      color: 'matte_black',
      reason: `Matte black provides crisp architectural contrast on timber (${doorColor.name})`,
    };
  }

  if (luminance < 0.22) {
    return {
      color: 'brushed_nickel',
      reason: `Brushed nickel stands out cleanly against dark fronts (${doorColor.name})`,
    };
  }

  if (luminance > 0.76) {
    return {
      color: 'matte_black',
      reason: `Matte black adds clean definition to light/white fronts (${doorColor.name})`,
    };
  }

  if (r - b > 0.12) {
    return {
      color: 'bronze',
      reason: `Warm oil bronze complements warm-toned decor (${doorColor.name})`,
    };
  }

  return {
    color: 'chrome',
    reason: `Polished chrome pairs cleanly with mid-tone neutrals (${doorColor.name})`,
  };
}
