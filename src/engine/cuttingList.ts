import {
  CleatScheduleRow,
  CuttingPart,
  DrillBitScheduleItem,
  EdgingSummaryItem,
  GeneratedPanel,
  HandleColor,
  HandleDrillingEntry,
  HandleType,
  HardwareScheduleRow,
  HardwareSummary,
  HingeHardwareType,
  HingeSpecEntry,
  JointDetail,
  MelamineColor,
  PlinthScheduleRow,
  Project,
  RoomRun,
  RunnerHardwareType,
  RunnerSpecEntry,
  SafetyWarning,
  ScrewScheduleItem,
  StickerCoverScheduleItem,
  WorktopCutPlan,
  WorktopSummaryItem,
} from '../types';
import {
  MASONITE_STANDARD_COLOR_CODE,
  MASONITE_STANDARD_COLOR_HEX,
  MASONITE_STANDARD_COLOR_NAME,
  MASONITE_WHITE_FACE_COLOR_CODE,
  MASONITE_WHITE_FACE_COLOR_NAME,
  MASONITE_WHITE_FACE_HEX,
  buildColorLookupMap,
} from '../data/pgBisonColors';
import { getHandleColorOption } from '../data/wallPaintColors';
import { getWorktopPattern, getWorktopProfileLabel } from '../data/worktopColors';
import { resolveBackConstruction } from './backPanel';
import { buildHingeBoringSpec, getDoorLocalHingeYs } from './hingeBoring';
import { computeEdgingMm, resolvePhysicalEdges } from './edgeBanding';
import { computeCabinetBayLayout, generateCabinetPanels, getDoorHingeCount } from './geometry';
import {
  buildHandleDrillingEntry,
  collectCabinetSafetyWarnings,
  evaluateDoorHingeCountAndWarnings,
  evaluateDrawerRunnerForOpening,
  isCabinetFloorStandingForPlinth,
  resolveCleatSpec,
  resolveEffectiveHandleSpecs,
  resolvePlinthSpec,
} from './hardwareEngine';
import {
  getUsableSheetLengthMm,
  planContinuousComponentSplit,
  validateColorMatchForJoining,
} from './smartJoiner';
import { optimizeRunWorktops } from './worktopOptimizer';

const HINGE_LABELS: Record<HingeHardwareType, string> = {
  soft_close_110: 'Soft-Close 110° Concealed Hinge',
  standard_110: 'Standard 110° Concealed Hinge',
  corner_165: 'Corner 165° / Pie-Cut Hinge',
  push_tip_on: 'Push-to-Open Tip-On Hinge Kit',
  gas_lift_top: 'Gas Lifter Stay + Top-Edge Hinge',
};

const RUNNER_LABELS: Record<RunnerHardwareType, string> = {
  ball_bearing_full: 'Ball-Bearing Full Extension Runner',
  soft_close_undermount: 'Soft-Close Undermount Runner',
  standard_roller: 'Standard White Roller Runner',
};

export const HANDLE_LABELS: Record<HandleType, string> = {
  bar: 'Bar Pull Handle',
  knob: 'Round Knob',
  finger_pull: 'Aluminium Finger-Pull Profile',
  groove: 'Routed Finger Groove (No Handle)',
  push_to_open: 'Push-to-Open Catch (No Handle/Groove)',
};

export interface TimberSummaryItem {
  category: 'Plinth Timber' | 'Structural Cleat Timber';
  sectionLabel: string;
  linearMetres: number;
  stockLengthsNeeded3m: number;
}

export interface CuttingReport {
  parts: CuttingPart[];
  groupedByMaterial: {
    groupKey: string;
    thickness: number;
    boardMaterialLabel: string;
    colorId: string;
    colorName: string;
    colorCode: string;
    colorHex: string;
    parts: CuttingPart[];
  }[];
  edgingSummary: EdgingSummaryItem[];
  worktops: WorktopSummaryItem[];
  worktopCutPlans: WorktopCutPlan[];
  hardware: HardwareSummary;
  plinthSchedule: PlinthScheduleRow[];
  cleatSchedule: CleatScheduleRow[];
  jointSchedule: JointDetail[];
  handleDrillingSchedule: HandleDrillingEntry[];
  hingeSchedule: HingeSpecEntry[];
  runnerSchedule: RunnerSpecEntry[];
  timberSummary: TimberSummaryItem[];
  assemblyInstructions: string[];
  warnings: SafetyWarning[];
}

export function buildCuttingReport(
  project: Project,
  colors: MelamineColor[],
  filterRunId?: string,
): CuttingReport {
  return buildCuttingReportForProjects(project, [], colors, filterRunId);
}

export function buildCuttingReportForProjects(
  project: Project,
  extraProjects: Project[],
  colors: MelamineColor[],
  filterRunId?: string,
): CuttingReport {
  const colorMap = buildColorLookupMap(colors);
  const fallbackColor: MelamineColor = colors[0] ?? {
    id: 'pgb-nata',
    name: 'Nata',
    code: 'PGB-NAT',
    hex: '#E6E2D6',
    finish: 'Peen',
    category: 'Neutral',
    isWoodgrain: false,
  };

  const primaryRuns =
    filterRunId && project.runs.some((r) => r.id === filterRunId)
      ? project.runs.filter((r) => r.id === filterRunId)
      : project.runs;

  const seenProjectIds = new Set<string>([project.id]);
  const dedupedExtras: Project[] = [];
  for (const ep of extraProjects) {
    if (!seenProjectIds.has(ep.id)) {
      seenProjectIds.add(ep.id);
      dedupedExtras.push(ep);
    }
  }

  const scopedEntries: { proj: Project; run: RoomRun }[] = [
    ...primaryRuns.map((run) => ({ proj: project, run })),
    ...dedupedExtras.flatMap((ep) => ep.runs.map((run) => ({ proj: ep, run }))),
  ];
  const isCombined = dedupedExtras.length > 0;

  const rawParts: CuttingPart[] = [];
  const worktops: WorktopSummaryItem[] = [];
  const plinthSchedule: PlinthScheduleRow[] = [];
  const cleatSchedule: CleatScheduleRow[] = [];
  const jointScheduleMap = new Map<string, JointDetail>();
  const handleDrillingSchedule: HandleDrillingEntry[] = [];
  const hingeSchedule: HingeSpecEntry[] = [];
  const runnerSchedule: RunnerSpecEntry[] = [];
  const warnings: SafetyWarning[] = [];
  const assemblyInstructionsSet = new Set<string>();
  const timberBuckets = new Map<string, TimberSummaryItem>();

  const edgingTotals = new Map<
    string,
    { colorId: string; thickness: number; isWideDouble: boolean; mm: number }
  >();
  const worktopCutPlans: WorktopCutPlan[] = [];
  let gasStayCount = 0;
  const gasStayCabs = new Set<string>();
  let wineSteelQty = 0;
  const wineSteelCabs = new Set<string>();
  let spiceRackQty = 0;
  const spiceRackCabs = new Set<string>();
  let binKitQty = 0;
  const binKitCabs = new Set<string>();

  const hingeCounts = new Map<HingeHardwareType, { qty: number; specs: Set<string>; cabs: Set<string> }>();
  const runnerCounts = new Map<
    string,
    {
      type: RunnerHardwareType;
      pairs: number;
      closingAction: 'standard' | 'soft_close';
      runnerLengthMm: number;
      specs: Set<string>;
      cabs: Set<string>;
      accessories: Set<string>;
    }
  >();
  const handleCounts = new Map<
    string,
    {
      type: HandleType;
      color: HandleColor;
      length: number;
      ctcMm: number;
      overallLengthMm: number;
      qty: number;
      cabs: Set<string>;
    }
  >();
  const stickerColorMap = new Map<string, { colorName: string; colorHex: string; qty: number }>();

  let pushLatches = 0;
  let shelfPins = 0;
  let assemblyFasteners = 0;
  let hangingRailMetres = 0;
  let railBrackets = 0;
  let aluKickplateMetres = 0;
  let kickplateClips = 0;
  let levellingFeet = 0;
  let plinthScrews = 0;
  let cleatScrews = 0;
  let fischerPlugs8mm = 0;
  let timberFrame40x60Screws = 0;
  let kickplateScrews = 0;
  let jointConnectors = 0;
  let undermountLockingPairs = 0;
  let totalHingesAll = 0;
  let screws35x16 = 0;
  let screws40x16Hinge = 0;
  let screws35x25Join = 0;
  let screwsCarcass35x50 = 0;
  let handleBoltsM4x22 = 0;
  let backFastenersNailed = 0;

  for (const { proj, run } of scopedEntries) {
    const scopedRunName = isCombined ? `[${proj.name}] ${run.name}` : run.name;
    warnings.push(...validateColorMatchForJoining(run.cabinets, colors));
    const wtPlans = optimizeRunWorktops(run);
    for (const wtPlan of wtPlans) {
      if (wtPlan.totalRunLengthMm > 0) {
        worktopCutPlans.push({ ...wtPlan, runName: scopedRunName });
      }
    }

    for (const cab of run.cabinets) {
      const panels = generateCabinetPanels(cab, run, colors, proj.sheetSettings);
      const backCfg = resolveBackConstruction(cab);
      const cleatSpec = resolveCleatSpec(cab);
      const plinthSpec = resolvePlinthSpec(cab);
      const cabHingeEntries: HingeSpecEntry[] = [];
      const cabRunnerEntries: RunnerSpecEntry[] = [];

      // Carcass fasteners (approx 16 cams/screws per box + 6 per divider/suitcase shelf)
      const cabCarcassScrewCount =
        16 +
        cab.dividers * 6 +
        (cab.type === 'wardrobe' && cab.suitcaseBox.enabled ? 6 : 0);
      assemblyFasteners += cabCarcassScrewCount;
      screwsCarcass35x50 += cabCarcassScrewCount;
      screws35x25Join += 4; // carcass-to-carcass / filler joining screws (3.5x25mm)

      // Sticker screw covers (14mm self-adhesive caps for visible carcass, gable & fixed-shelf screws)
      const hasExposedGable =
        Boolean(cab.leftExposedGable?.enabled) || Boolean(cab.rightExposedGable?.enabled);
      const stickerQtyForCab =
        (hasExposedGable ? 12 : 6) +
        (cab.shelvesAdjustable ? 0 : cab.shelfCount * 4) +
        (cab.leftFiller.enabled ? 4 : 0) +
        (cab.rightFiller.enabled ? 4 : 0);
      const stickerColorObj =
        colorMap.get(
          hasExposedGable
            ? cab.materials.gableColorId || cab.materials.doorColorId
            : cab.materials.carcassColorId,
        ) ?? fallbackColor;
      const prevSt = stickerColorMap.get(stickerColorObj.id) ?? {
        colorName: stickerColorObj.name,
        colorHex: stickerColorObj.hex,
        qty: 0,
      };
      prevSt.qty += stickerQtyForCab;
      stickerColorMap.set(stickerColorObj.id, prevSt);

      if (cab.materials.backMount === 'nailed') {
        const backPerimMm = 2 * (cab.width + cab.height);
        backFastenersNailed += Math.max(12, Math.ceil(backPerimMm / 150));
      }

      if (
        cab.hangingRail &&
        cab.type !== 'desk' &&
        cab.type !== 'corner' &&
        cab.type !== 'grocery_corner'
      ) {
        const bayLayout = computeCabinetBayLayout(cab);
        const railW =
          bayLayout.bayWidths[0] ??
          Math.max(40, cab.width - 2 * cab.materials.carcassThickness);
        hangingRailMetres += railW / 1000;
        railBrackets += 2;
        screws35x16 += 4; // 2 screws per end socket
      }

      // Shelf pins ONLY for adjustable shelves (fixed shelves use cleats / cams, not pins!)
      if (cab.shelvesAdjustable) {
        for (const sp of panels) {
          if (sp.category === 'shelf' && !sp.partKey.startsWith('int_drawer_top_')) {
            const pinsForShelf =
              sp.partKey.startsWith('custom_shelf_full_') && cab.dividers > 0 ? 6 : 4;
            shelfPins += pinsForShelf;
          }
        }
      }

      // Plinth & levelling feet hardware tracking
      const plinthRailsInCab = panels.filter((p) => p.category === 'plinth');
      if (plinthRailsInCab.length > 0) {
        const crossCount = plinthRailsInCab.filter((p) =>
          p.partKey.startsWith('plinth_cross_'),
        ).length;
        // 4 screws per side/cross rail into front/rear rail + carcass floor screws
        plinthScrews += (2 + crossCount) * 4 + 4 + crossCount * 2;
        if (plinthSpec.levellingFeet) {
          levellingFeet += 4 + crossCount * 2;
        }
        assemblyInstructionsSet.add(
          `1. Assemble 4-sided plinth box on floor using ${plinthSpec.boardThickness}mm ${plinthSpec.material} rails, check level & diagonal squareness, then screw carcass bottom down inside rails.`,
        );
      } else if (isCabinetFloorStandingForPlinth(cab) && plinthSpec.levellingFeet) {
        levellingFeet += 4;
      }

      // Specialty pull-out & rack hardware tracking
      if (cab.type === 'wine_steel') {
        wineSteelQty += 1;
        wineSteelCabs.add(cab.name);
      } else if (cab.type === 'spice_rack') {
        spiceRackQty += 1;
        spiceRackCabs.add(cab.name);
      } else if (cab.type === 'bin') {
        binKitQty += 1;
        binKitCabs.add(cab.name);
      }

      // Drawer runner specs + accessories + wide dual-handle check (includes pull-out spice/bin & oven pot drawer)
      const effectiveDrawerCount =
        cab.type === 'spice_rack' || cab.type === 'bin' || cab.type === 'oven_hob'
          ? Math.max(1, cab.drawerCount)
          : cab.drawerCount;
      if (effectiveDrawerCount > 0) {
        const bayLayout = computeCabinetBayLayout(cab);
        const openingW =
          cab.type === 'desk'
            ? Math.max(160, (cab.width >= 1100 ? Math.min(480, Math.round(cab.width * 0.34)) : 360) - 2 * cab.materials.carcassThickness)
            : cab.drawersExternal || cab.type === 'spice_rack' || cab.type === 'bin' || cab.type === 'oven_hob'
              ? backCfg.innerW
              : Math.max(160, bayLayout.bayWidths[bayLayout.bayCount - 1] ?? backCfg.innerW);
        const rEval = evaluateDrawerRunnerForOpening(
          cab,
          openingW,
          backCfg.usableInnerDepth,
          !cab.drawersExternal,
        );
        const entry: RunnerSpecEntry = {
          cabinetId: cab.id,
          cabinetName: isCombined ? `${proj.name} · ${cab.name}` : cab.name,
          drawerLabel:
            cab.type === 'spice_rack'
              ? 'Pull-Out Spice Frame'
              : cab.type === 'bin'
                ? 'Pull-Out Twin Bin Carrier'
                : cab.type === 'oven_hob'
                  ? 'Oven Pot Drawer'
                  : cab.drawersExternal
                    ? `${effectiveDrawerCount}× External Drawers`
                    : `${effectiveDrawerCount}× Internal Drawers`,
          brand: rEval.model.brand,
          modelName: rEval.model.name,
          mountKind: rEval.model.mountKind,
          softClose: rEval.softClose,
          recommendedLengthMm: rEval.recommendedLengthMm,
          runnerLengthMm: rEval.runnerLengthMm,
          usableInnerDepthMm: rEval.usableInnerDepthMm,
          boxWidthMm: rEval.boxWidthMm,
          boxDepthMm: rEval.boxDepthMm,
          widthClearanceMm: rEval.widthClearanceMm,
          sideClearanceMm: rEval.sideClearanceMm,
          rearClearanceMm: rEval.rearClearanceMm,
          qtyPairs: effectiveDrawerCount,
          accessories: rEval.model.accessoriesPerPair,
          warnings: rEval.warnings,
        };
        runnerSchedule.push(entry);
        cabRunnerEntries.push(entry);

        const rClosingAction = rEval.softClose ? ('soft_close' as const) : ('standard' as const);
        const rCountKey = `${cab.runnerType}__${rClosingAction}__${rEval.runnerLengthMm}`;
        const prevR = runnerCounts.get(rCountKey) ?? {
          type: cab.runnerType,
          pairs: 0,
          closingAction: rClosingAction,
          runnerLengthMm: rEval.runnerLengthMm,
          specs: new Set<string>(),
          cabs: new Set<string>(),
          accessories: new Set<string>(),
        };
        prevR.pairs += effectiveDrawerCount;
        prevR.specs.add(
          `${rEval.model.name} [${rEval.softClose ? 'Soft-Close' : 'Standard'}] (${rEval.runnerLengthMm}mm · ${rEval.sideClearanceMm}mm/side)`,
        );
        prevR.cabs.add(cab.name);
        prevR.accessories.add(rEval.model.accessoriesPerPair);
        runnerCounts.set(rCountKey, prevR);

        // Runner mounting screws (12 per pair side-mount / 8 per pair undermount) + drawer box assembly screws (8 per drawer)
        screws35x16 += effectiveDrawerCount * (rEval.model.mountKind === 'undermount' ? 8 : 12);
        screws35x25Join += effectiveDrawerCount * 8;

        if (rEval.model.mountKind === 'undermount') {
          undermountLockingPairs += effectiveDrawerCount;
        }

        if (cab.drawersExternal || cab.type === 'spice_rack' || cab.type === 'bin' || cab.type === 'oven_hob') {
          const drwFrontPanels = panels.filter((p) => p.partKey.startsWith('drawer_front_'));
          for (const df of drwFrontPanels) {
            const drill = buildHandleDrillingEntry(
              cab,
              colors,
              df.name,
              df.w,
              df.h,
              'drawer',
              df.y,
            );
            handleDrillingSchedule.push(drill);

            if (cab.handleType === 'push_to_open') {
              pushLatches += 1;
              screws35x16 += 3;
            } else if (cab.handleType !== 'groove' && drill.handleCount > 0) {
              const effH = resolveEffectiveHandleSpecs(cab, colors, df.w);
              handleBoltsM4x22 += drill.handleCount * (effH.ctcMm > 0 ? 2 : 1);
              const key = `${cab.handleType}_${effH.finish}_${effH.ctcMm || effH.overallLengthMm}`;
              const prevH = handleCounts.get(key) ?? {
                type: cab.handleType,
                color: effH.finish,
                length: effH.ctcMm || effH.overallLengthMm,
                ctcMm: effH.ctcMm,
                overallLengthMm: effH.overallLengthMm,
                qty: 0,
                cabs: new Set<string>(),
              };
              prevH.qty += drill.handleCount;
              prevH.cabs.add(cab.name);
              handleCounts.set(key, prevH);
            }
          }
        }
      }

      if (cab.kickplate.enabled && cab.kickplate.material === 'aluminium') {
        const kpLenMm = panels
          .filter((p) => p.isAluminium)
          .reduce((acc, p) => acc + p.cutLength, 0);
        if (kpLenMm > 0) {
          aluKickplateMetres += kpLenMm / 1000;
          kickplateClips += Math.max(2, Math.ceil(kpLenMm / 450));
        }
      }

      for (const p of panels) {
        if (p.category === 'worktop') {
          if (p.partKey === 'worktop_main') {
            const pattern = getWorktopPattern(p.worktopPatternId);
            const mat = p.worktopMaterial ?? pattern.material;
            let linearMetres = p.w / 1000;
            let areaSqm = (p.w * p.d) / 1_000_000;
            const isLShape = Boolean(p.lShape);
            if (p.lShape) {
              const { totalW, totalD, wingDepth } = p.lShape;
              const wingW = p.lShape.wingWidth ?? wingDepth;
              areaSqm =
                (wingW * totalD + Math.max(0, totalW - wingW) * wingDepth) / 1_000_000;
              linearMetres = (totalW + totalD) / 1000;
            }
            worktops.push({
              id: `${proj.id}__${cab.id}__${p.partKey}`,
              cabinetName: isCombined ? `${proj.name} · ${cab.name}` : cab.name,
              runName: scopedRunName,
              material: mat,
              profile:
                p.worktopProfile ??
                (mat === 'formica' ? 'bullnose_32' : 'pencil_20'),
              profileLabel: getWorktopProfileLabel(p.worktopProfile),
              patternId: pattern.id,
              patternName: pattern.name,
              patternHex: pattern.hex,
              length: Math.round(p.w),
              width: Math.round(p.d),
              thickness: Math.round(p.h),
              linearMetres: Math.round(linearMetres * 100) / 100,
              areaSqm: Math.round(areaSqm * 100) / 100,
              hasSinkCutout: Boolean(p.hasSinkCutout),
              isIsland: cab.type === 'island',
              isLShape,
            });
          } else if (p.partKey === 'worktop_upstand') {
            const pattern = getWorktopPattern(p.worktopPatternId);
            const mat = p.worktopMaterial ?? pattern.material;
            const areaSqm = (p.w * p.h) / 1_000_000;
            const linearMetres = (p.w / 1000) * Math.min(1, p.h / 600);
            worktops.push({
              id: `${proj.id}__${cab.id}__${p.partKey}`,
              cabinetName: isCombined
                ? `${proj.name} · ${cab.name} (Upstand)`
                : `${cab.name} (Upstand)`,
              runName: scopedRunName,
              material: mat,
              profile:
                p.worktopProfile ??
                (mat === 'formica' ? 'bullnose_32' : 'pencil_20'),
              profileLabel: 'Upstand / Backsplash',
              patternId: pattern.id,
              patternName: pattern.name,
              patternHex: pattern.hex,
              length: Math.round(p.w),
              width: Math.round(p.h),
              thickness: Math.round(p.d),
              linearMetres: Math.round(linearMetres * 100) / 100,
              areaSqm: Math.round(areaSqm * 100) / 100,
              hasSinkCutout: false,
              isIsland: false,
              isUpstand: true,
            });
          }
          continue;
        }

        // Collect kickplate screw count
        if (p.category === 'kickplate' && p.fixingPoints && p.fixingPoints.length > 0) {
          kickplateScrews += p.fixingPoints.length;
        }

        // Collect Smart-Joining assembly details for combined/split pieces
        if (p.assemblyId) {
          const allSiblings = panels
            .filter((sp) => sp.assemblyId === p.assemblyId)
            .sort((a, b) => (a.sectionIndex ?? 0) - (b.sectionIndex ?? 0) || a.x - b.x);
          if (!jointScheduleMap.has(p.assemblyId) && allSiblings.length > 0) {
            const totalSpan = Math.round(allSiblings.reduce((s, sp) => s + sp.w, 0));
            const usableLen = getUsableSheetLengthMm(proj.sheetSettings);
            const firstSibX = allSiblings[0].x;
            const junctionXs = allSiblings
              .slice(0, -1)
              .map((sp) => Math.round(sp.x + sp.w - firstSibX))
              .filter((v) => v > 150 && v < totalSpan - 150);

            const rePlan = planContinuousComponentSplit({
              assemblyId: p.assemblyId,
              role: p.partKey.replace(/_sec_\d+$/, ''),
              totalLengthMm: totalSpan,
              maxPieceLengthMm: p.isTimber ? Math.max(3000, usableLen) : p.isAluminium ? 3000 : usableLen,
              material: p.isAluminium ? 'aluminium' : p.isTimber ? 'timber' : 'melamine',
              thicknessMm: p.thickness,
              cabinetJunctionXs: junctionXs,
              manualJointOffsetsMm: cab.smartJoin?.manualJointOffsetsMm,
              baseName: p.name.replace(/\s*\[\d+\/\d+\]$/, ''),
            });

            // Sync section list directly to the generated panels when already multi-sectioned
            if (allSiblings.length > 1) {
              let offsetAcc = 0;
              rePlan.detail.isSinglePiece = false;
              rePlan.detail.sections = allSiblings.map((sp, idx) => {
                const len = Math.round(sp.w);
                const item = {
                  partKey: sp.partKey,
                  name: sp.name || `${rePlan.detail.role} (${idx + 1}/${allSiblings.length})`,
                  lengthMm: len,
                  xOffsetMm: offsetAcc,
                };
                offsetAcc += len;
                return item;
              });
              rePlan.detail.jointPositionsMm = junctionXs;
              jointConnectors += Math.max(1, allSiblings.length - 1);
            } else if (!rePlan.isSinglePiece) {
              jointConnectors += 1;
            }
            jointScheduleMap.set(p.assemblyId, rePlan.detail);
          }
        }

        if (p.isAluminium) continue;

        const boardColor = colorMap.get(p.colorId) ?? fallbackColor;
        const edgColor = colorMap.get(p.edging.colorId) ?? boardColor;

        if (p.category === 'door' && p.partKey !== 'blind_panel') {
          const finishedDoorW = p.partKey === 'corner_door_left' ? p.d : p.w;
          const finishedDoorH = p.h;
          const doorEval = evaluateDoorHingeCountAndWarnings(
            cab,
            p.name,
            finishedDoorW,
            finishedDoorH,
            getDoorLocalHingeYs(p),
          );
          const hCount =
            p.hingeCount ??
            doorEval.qty ??
            getDoorHingeCount(cab.type, p.partKey, finishedDoorH, finishedDoorW, cab);
          const boring = buildHingeBoringSpec({
            panel: p,
            partId: `${proj.id}__${cab.id}__${p.partKey}`,
            runName: scopedRunName,
            finishedWidthMm: finishedDoorW,
            finishedHeightMm: finishedDoorH,
            quantity: hCount,
            cupDiameterMm: doorEval.entry.cupDiameterMm,
            cupSetbackMm: doorEval.entry.cupSetbackMm,
            warnings: [
              ...doorEval.warnings,
              ...(hCount < doorEval.qty ? ['Calculated hinge quantity is below the hardware evaluation; check the selected model and load.'] : []),
            ],
            manualReason:
              cab.hingeType === 'gas_lift_top' || doorEval.model.hingeType === 'gas_lift_top'
                ? 'Lift hardware requires its manufacturer drilling template.'
                : cab.type === 'blind_corner' && doorEval.model.hingeType !== 'corner_165'
                  ? 'Confirm the 165-degree blind corner hinge model and template before drilling.'
                  : undefined,
          });
          const hingeEntry: HingeSpecEntry = {
            ...doorEval.entry,
            qty: hCount,
            hingePositionsFromBottomMm: boring.holes.map(hole => hole.yFromBottomMm),
            boring,
          };
          hingeSchedule.push({
            ...hingeEntry,
            cabinetName: isCombined ? `${proj.name} · ${cab.name}` : cab.name,
          });
          cabHingeEntries.push(hingeEntry);
          totalHingesAll += hCount;
          if (cab.hardwareConfig?.hingeScrewSize === '4.0x16') {
            screws40x16Hinge += hCount * 4; // 2× cup screws + 2× mounting plate screws per hinge (4.0x16mm)
          } else {
            screws35x16 += hCount * 4; // 2× cup screws + 2× mounting plate screws per hinge (3.5x16mm)
          }

          const effHingeType: HingeHardwareType =
            cab.type === 'blind_corner'
              ? 'corner_165'
              : p.doorOpeningDirection === 'top_lift_gas' || cab.doorOpeningDirection === 'top_lift_gas'
                ? 'gas_lift_top'
                : cab.hingeType;

          if (p.doorOpeningDirection === 'top_lift_gas' || cab.doorOpeningDirection === 'top_lift_gas') {
            gasStayCount += 2;
            screws35x16 += 8; // 4 screws per gas-stay bracket
            gasStayCabs.add(cab.name);
          }

          const prevHinge = hingeCounts.get(effHingeType) ?? {
            qty: 0,
            specs: new Set<string>(),
            cabs: new Set<string>(),
          };
          prevHinge.qty += hCount;
          prevHinge.specs.add(`${doorEval.model.name} (${doorEval.model.mountingPlateSpec})`);
          prevHinge.cabs.add(cab.name);
          hingeCounts.set(effHingeType, prevHinge);

          if (p.hasHandle !== false) {
            const role =
              p.animRole === 'door_left' ||
              p.animRole === 'door_right' ||
              p.animRole === 'top_door_left' ||
              p.animRole === 'top_door_right' ||
              p.animRole === 'corner_door_z' ||
              p.animRole === 'corner_door_x'
                ? p.animRole
                : 'door_left';
            const drill = buildHandleDrillingEntry(
              cab,
              colors,
              p.name,
              finishedDoorW,
              finishedDoorH,
              role,
              p.y,
            );
            handleDrillingSchedule.push(drill);

            if (cab.handleType === 'push_to_open') {
              pushLatches += 1;
              screws35x16 += 3;
            } else if (cab.handleType !== 'groove' && drill.handleCount > 0) {
              const effH = resolveEffectiveHandleSpecs(cab, colors, finishedDoorW);
              handleBoltsM4x22 += drill.handleCount * (effH.ctcMm > 0 ? 2 : 1);
              const key = `${cab.handleType}_${effH.finish}_${effH.ctcMm || effH.overallLengthMm}`;
              const prevH = handleCounts.get(key) ?? {
                type: cab.handleType,
                color: effH.finish,
                length: effH.ctcMm || effH.overallLengthMm,
                ctcMm: effH.ctcMm,
                overallLengthMm: effH.overallLengthMm,
                qty: 0,
                cabs: new Set<string>(),
              };
              prevH.qty += drill.handleCount;
              prevH.cabs.add(cab.name);
              handleCounts.set(key, prevH);
            }
          }
        }

        if (p.isGlazingOnly) continue;

        const resolved = resolvePhysicalEdges(
          p.edging,
          p.orientation,
          p.verticalFaceAxis,
          p.swapWL,
        );
        const edgeMm = computeEdgingMm(p.widthW, p.lengthL, resolved);
        if (edgeMm > 0) {
          const isWide = Boolean(p.isDoubleBoard || resolved.isWideDouble);
          const eKey = `${edgColor.id}__${resolved.thickness}__${isWide ? 'wide' : 'std'}`;
          const prevE = edgingTotals.get(eKey) ?? {
            colorId: edgColor.id,
            thickness: resolved.thickness,
            isWideDouble: isWide,
            mm: 0,
          };
          prevE.mm += edgeMm;
          edgingTotals.set(eKey, prevE);
        }

        const isMasoniteBack = p.category === 'back' && p.thickness <= 6;
        const isTimberBoard = Boolean(p.isTimber || p.boardMaterialKind === 'timber');
        const isWhiteWardrobeMasonite = isMasoniteBack && cab.type === 'wardrobe';

        const boardMaterialLabel = isMasoniteBack
          ? 'Masonite'
          : isTimberBoard
            ? p.category === 'plinth'
              ? 'Plinth Timber'
              : 'Structural Cleat Timber'
            : 'PG Bison Melamine';

        const effectiveColorId = isMasoniteBack
          ? isWhiteWardrobeMasonite
            ? 'masonite-white-face'
            : 'masonite-natural'
          : isTimberBoard
            ? p.category === 'plinth'
              ? 'timber-plinth'
              : 'timber-cleat'
            : boardColor.id;
        const effectiveColorName = isMasoniteBack
          ? isWhiteWardrobeMasonite
            ? MASONITE_WHITE_FACE_COLOR_NAME
            : MASONITE_STANDARD_COLOR_NAME
          : isTimberBoard
            ? `PAR Timber (${p.thickness}mm)`
            : boardColor.name;
        const effectiveColorCode = isMasoniteBack
          ? isWhiteWardrobeMasonite
            ? MASONITE_WHITE_FACE_COLOR_CODE
            : MASONITE_STANDARD_COLOR_CODE
          : isTimberBoard
            ? p.category === 'plinth'
              ? 'TMB-PLINTH'
              : 'TMB-CLEAT'
            : boardColor.code;
        const effectiveColorHex = isMasoniteBack
          ? isWhiteWardrobeMasonite
            ? MASONITE_WHITE_FACE_HEX
            : MASONITE_STANDARD_COLOR_HEX
          : isTimberBoard
            ? '#C8A16E'
            : boardColor.hex;
        const effectiveColorFinish = isMasoniteBack
          ? 'Matt'
          : isTimberBoard
            ? 'Planed'
            : boardColor.finish;

        if (isTimberBoard) {
          const tCat: TimberSummaryItem['category'] =
            p.category === 'plinth' ? 'Plinth Timber' : 'Structural Cleat Timber';
          const bKey = `${tCat}__${p.widthW}x${p.thickness}`;
          const prevT = timberBuckets.get(bKey) ?? {
            category: tCat,
            sectionLabel: `${p.widthW} × ${p.thickness} mm`,
            linearMetres: 0,
            stockLengthsNeeded3m: 0,
          };
          prevT.linearMetres += p.lengthL / 1000;
          prevT.stockLengthsNeeded3m = Math.ceil((prevT.linearMetres * 1.08) / 3.0);
          timberBuckets.set(bKey, prevT);
        }

        // Plinth schedule row
        if (
          p.category === 'plinth' ||
          p.category === 'kickplate' ||
          p.partKey.startsWith('base_platform_') ||
          p.partKey.startsWith('corner_platform_')
        ) {
          plinthSchedule.push({
            cabinetId: cab.id,
            cabinetName: isCombined ? `${proj.name} · ${cab.name}` : cab.name,
            partName: p.name,
            role: p.plinthRole ?? p.partKey,
            qty: 1,
            length: p.lengthL,
            width: p.widthW,
            thickness: p.thickness,
            material: boardMaterialLabel === 'Plinth Timber' ? `Timber (${p.thickness}mm)` : `${boardColor.name} (${p.thickness}mm)`,
            edging: resolved.isUnbanded ? 'None' : `${resolved.wlNotation} · ${resolved.thicknessLabel}`,
            assemblyId: p.assemblyId,
            fixingInstructions: p.fixingInstructions ?? 'Fix plumb & level underneath carcass perimeter',
          });
        }

        // Cleat schedule row
        const isCleatPanel =
          p.category === 'cleat' ||
          p.partKey.startsWith('top_cleat_') ||
          p.partKey.startsWith('sink_rail_') ||
          p.partKey.startsWith('corner_top_rail_');
        if (isCleatPanel) {
          const screwStep = cleatSpec.screwSpacingMm ?? 300;
          const sc = Math.max(2, Math.ceil(p.lengthL / screwStep) + 1);
          const isWallMountCleat =
            p.cleatRole === 'rear_top' ||
            p.cleatRole === 'rear_bottom' ||
            p.cleatRole === 'anti_rack' ||
            p.partKey === 'top_cleat_back' ||
            p.partKey === 'sink_rail_back' ||
            p.partKey === 'corner_top_rail_back';
          const isTimberWall = cleatSpec.wallSubstrate === 'timber_frame';
          cleatScrews += sc;
          if (isWallMountCleat) {
            if (isTimberWall) {
              timberFrame40x60Screws += sc;
            } else {
              fischerPlugs8mm += sc;
            }
          } else {
            screwsCarcass35x50 += sc;
          }
          const defaultCleatInstr = isWallMountCleat
            ? isTimberWall
              ? `${sc}× 4.0×60mm screws into timber frame/studs at <=${screwStep}mm centres`
              : `${sc}× 8mm Fischer wall plugs + screws into brick wall at <=${screwStep}mm centres`
            : `${sc}× 3.5×50mm screws at <=${screwStep}mm centres`;
          cleatSchedule.push({
            cabinetId: cab.id,
            cabinetName: isCombined ? `${proj.name} · ${cab.name}` : cab.name,
            partName: p.name,
            role: p.cleatRole ?? p.partKey,
            profileLabel: `${p.widthW} × ${p.thickness} mm`,
            qty: 1,
            length: p.lengthL,
            width: p.widthW,
            thickness: p.thickness,
            material: isTimberBoard ? `Timber (${p.thickness}mm)` : `${boardColor.name} (${p.thickness}mm)`,
            screwCount: sc,
            fixingInstructions: p.fixingInstructions ?? defaultCleatInstr,
          });
        }

        rawParts.push({
          id: `${proj.id}__${cab.id}__${p.partKey}`,
          partKey: p.partKey,
          runId: run.id,
          runName: scopedRunName,
          cabinetId: cab.id,
          cabinetName: isCombined ? `${proj.name} · ${cab.name}` : cab.name,
          name: p.name,
          category: p.category,
          boardMaterialKind: p.boardMaterialKind ?? (isMasoniteBack ? 'masonite' : isTimberBoard ? 'timber' : 'melamine'),
          qty: p.isDoubleBoard ? (p.doubleBoardQty ?? 2) : 1,
          length: p.cutLength,
          width: p.cutWidth,
          widthW: p.widthW,
          lengthL: p.lengthL,
          orientation: p.orientation,
          verticalFaceAxis: p.verticalFaceAxis,
          swapWL: p.swapWL,
          thickness: p.thickness,
          boardMaterialLabel,
          colorId: effectiveColorId,
          colorName: effectiveColorName,
          colorCode: effectiveColorCode,
          colorHex: effectiveColorHex,
          colorFinish: effectiveColorFinish,
          grain: p.grain,
          edging: p.edging,
          wlNotation: resolved.wlNotation,
          physicalEdgeLabels: resolved.bandedEdgeLabels,
          edgingColorName: edgColor.name,
          edgingColorHex: edgColor.hex,
          backMethod: p.backMethod,
          ...(p.isDoubleBoard ? { isDoubleBoard: true } : {}),
          ...(p.grooveSpec ? { grooveSpec: p.grooveSpec } : {}),
          ...(p.assemblyId ? { assemblyId: p.assemblyId } : {}),
          ...(p.jointMethod ? { jointMethod: p.jointMethod } : {}),
          ...(p.fixingInstructions ? { fixingInstructions: p.fixingInstructions } : {}),
        });
      }

      warnings.push(...collectCabinetSafetyWarnings(cab, cabHingeEntries, cabRunnerEntries));
    }
  }

  // Group parts by Material + Thickness + Colour
  const groupMap = new Map<string, CuttingReport['groupedByMaterial'][number]>();
  for (const part of rawParts) {
    const gKey = `${part.thickness}mm__${part.boardMaterialLabel}__${part.colorId}`;
    let g = groupMap.get(gKey);
    if (!g) {
      g = {
        groupKey: gKey,
        thickness: part.thickness,
        boardMaterialLabel: part.boardMaterialLabel,
        colorId: part.colorId,
        colorName: part.colorName,
        colorCode: part.colorCode,
        colorHex: part.colorHex,
        parts: [],
      };
      groupMap.set(gKey, g);
    }
    g.parts.push(part);
  }

  const groupedByMaterial = Array.from(groupMap.values()).sort(
    (a, b) =>
      b.thickness - a.thickness ||
      a.boardMaterialLabel.localeCompare(b.boardMaterialLabel) ||
      a.colorName.localeCompare(b.colorName),
  );

  const wasteFactor = 1 + (project.sheetSettings.edgingWastePercent ?? 10) / 100;
  const edgingSummary: EdgingSummaryItem[] = Array.from(edgingTotals.values())
    .map((e) => {
      const col = colorMap.get(e.colorId) ?? fallbackColor;
      const netMetres = Math.round((e.mm / 1000) * 100) / 100;
      const withWasteMetres = Math.ceil(netMetres * wasteFactor * 10) / 10;
      return {
        colorId: col.id,
        colorName: col.name,
        colorHex: col.hex,
        thickness: e.thickness,
        isWideDouble: e.isWideDouble,
        netMetres,
        withWasteMetres,
      };
    })
    .sort((a, b) => a.colorName.localeCompare(b.colorName) || a.thickness - b.thickness);

  // Build detailed HARDWARE REQUIRED schedule with manual override support
  const c = project.costing;
  const overrides = project.hardwareOverrides ?? {};
  const detailedSchedule: HardwareScheduleRow[] = [];

  const pushHwRow = (
    row: Omit<HardwareScheduleRow, 'overrideQty' | 'effectiveQty' | 'isOverridden' | 'totalCost'>,
  ) => {
    const ov = overrides[row.key];
    const hasOverride = ov?.qty !== undefined && Number.isFinite(ov.qty);
    const effectiveQty = hasOverride ? Math.max(0, ov.qty!) : row.calculatedQty;
    detailedSchedule.push({
      ...row,
      specification: ov?.specOverride?.trim() ? ov.specOverride : row.specification,
      overrideQty: hasOverride ? ov.qty : undefined,
      effectiveQty,
      isOverridden: hasOverride,
      note: ov?.note,
      totalCost: Math.round(effectiveQty * row.unitPrice * 100) / 100,
    });
  };

  const hingesArr = Array.from(hingeCounts.entries()).map(([type, d]) => {
    const label = HINGE_LABELS[type];
    const specStr = Array.from(d.specs).join(' / ') || label;
    pushHwRow({
      key: `hinge_${type}`,
      category: 'hinge',
      name: label,
      specification: `${specStr} (see hinge schedule for selected model and cup details)`,
      calculatedQty: d.qty,
      unit: 'pcs',
      unitPrice: c.hingePrice,
      cabinetBreakdown: Array.from(d.cabs),
    });
    const ov = overrides[`hinge_${type}`];
    return {
      type,
      label,
      qty: ov?.qty !== undefined ? Math.max(0, ov.qty) : d.qty,
    };
  });

  const runnersArr = Array.from(runnerCounts.entries()).map(([rKey, d]) => {
    const label = RUNNER_LABELS[d.type];
    const specStr = Array.from(d.specs).join(' · ') || label;
    const hwKey = `runner_${rKey}`;
    pushHwRow({
      key: hwKey,
      category: 'runner',
      name: `${label} [${d.closingAction === 'soft_close' ? 'Soft-Close' : 'Standard'}] (${d.runnerLengthMm} mm)`,
      specification: `${specStr} — includes ${Array.from(d.accessories).join('; ')}`,
      sizeLabel: `${d.runnerLengthMm} mm`,
      calculatedQty: d.pairs,
      unit: 'pairs',
      unitPrice: c.runnerPricePerPair,
      cabinetBreakdown: Array.from(d.cabs),
    });
    const ov = overrides[hwKey] ?? overrides[`runner_${d.type}`];
    return {
      type: d.type,
      label,
      closingAction: d.closingAction,
      runnerLengthMm: d.runnerLengthMm,
      pairs: ov?.qty !== undefined ? Math.max(0, ov.qty) : d.pairs,
    };
  });

  if (undermountLockingPairs > 0) {
    pushHwRow({
      key: 'undermount_locking_clips',
      category: 'runner',
      name: 'Undermount Locking Devices & Rear Brackets',
      specification: 'Left + Right front orange/cam locking clips + rear brackets',
      calculatedQty: undermountLockingPairs,
      unit: 'pairs',
      unitPrice: 0, // bundled in undermount price unless overridden
      cabinetBreakdown: ['Undermount Drawers'],
    });
  }

  const handlesArr = Array.from(handleCounts.entries()).map(([rawKey, h]) => {
    const colOpt = getHandleColorOption(h.color);
    const label = HANDLE_LABELS[h.type];
    const hKey = `handle_${rawKey}`;
    pushHwRow({
      key: hKey,
      category: 'handle',
      name: `${label} (${colOpt.label})`,
      specification:
        h.ctcMm > 0
          ? `${h.ctcMm} mm CTC (${h.overallLengthMm} mm overall) + M4×22mm bolts`
          : `${h.overallLengthMm} mm dia/profile + fixing screws`,
      calculatedQty: h.qty,
      unit: 'pcs',
      unitPrice: c.handlePrice,
      cabinetBreakdown: Array.from(h.cabs),
    });
    const ov = overrides[hKey];
    return {
      type: h.type,
      color: h.color,
      colorLabel: colOpt.label,
      colorHex: colOpt.hex,
      label,
      length: h.length,
      ctcMm: h.ctcMm,
      overallLengthMm: h.overallLengthMm,
      qty: ov?.qty !== undefined ? Math.max(0, ov.qty) : h.qty,
    };
  });

  if (pushLatches > 0) {
    pushHwRow({
      key: 'push_latches',
      category: 'latch',
      name: 'Push-to-Open Magnetic Tip-On Latches',
      specification: 'Spring plunger + magnetic catch plate',
      calculatedQty: pushLatches,
      unit: 'pcs',
      unitPrice: c.pushLatchPrice ?? 32,
      cabinetBreakdown: ['Push-to-open fronts'],
    });
  }
  if (shelfPins > 0) {
    pushHwRow({
      key: 'shelf_pins',
      category: 'support',
      name: '5mm Steel Shelf Support Pins',
      specification: 'For adjustable shelves ONLY (4–6 pins/shelf)',
      calculatedQty: shelfPins,
      unit: 'pcs',
      unitPrice: c.shelfPinPrice,
      cabinetBreakdown: ['Adjustable shelves'],
    });
  }
  if (assemblyFasteners > 0) {
    pushHwRow({
      key: 'assembly_fasteners',
      category: 'fastener',
      name: 'Carcass Cam & Dowel / Confirmat Sets',
      specification: '16mm cam-lock + wooden dowels / confirmat screws',
      calculatedQty: assemblyFasteners,
      unit: 'sets',
      unitPrice: c.screwCamSetPrice,
      cabinetBreakdown: ['Carcass joints'],
    });
  }
  if (plinthScrews > 0) {
    pushHwRow({
      key: 'plinth_screws',
      category: 'fastener',
      name: 'Plinth & Carcass Anchor Screws (3.5×50mm)',
      specification: 'Plinth frame assembly & carcass floor-to-plinth screws',
      sizeLabel: '3.5 × 50 mm',
      calculatedQty: plinthScrews,
      unit: 'pcs',
      unitPrice: 0.9,
      cabinetBreakdown: ['Plinth boxes'],
    });
  }
  if (fischerPlugs8mm > 0) {
    pushHwRow({
      key: 'fischer_plug_8mm',
      category: 'plug',
      name: '8 mm Fischer Wall Plugs (Brick / Masonry Wall)',
      specification: 'Fischer SX/UX 8×40 mm nylon plugs for brick wall securing',
      sizeLabel: 'Ø 8 × 40 mm',
      calculatedQty: fischerPlugs8mm,
      unit: 'pcs',
      unitPrice: 1.85,
      cabinetBreakdown: ['Brick wall securing'],
    });
    pushHwRow({
      key: 'brick_wall_screws',
      category: 'screw',
      name: 'Brick Wall Anchor Screws (5.0 × 50 mm for 8 mm Plugs)',
      specification: 'Paired 1:1 with 8 mm Fischer wall plugs through rear cleats',
      sizeLabel: '5.0 × 50 mm',
      calculatedQty: fischerPlugs8mm,
      unit: 'pcs',
      unitPrice: 1.35,
      cabinetBreakdown: ['Brick wall securing'],
    });
  }
  if (timberFrame40x60Screws > 0) {
    pushHwRow({
      key: 'screw_4_0x60',
      category: 'screw',
      name: 'Timber-Frame Securing Screws 4.0 × 60 mm (PZ2)',
      specification: 'Securing rear cleats & carcasses directly into timber wall frames/studs',
      sizeLabel: '4.0 × 60 mm',
      calculatedQty: timberFrame40x60Screws,
      unit: 'pcs',
      unitPrice: 1.25,
      cabinetBreakdown: ['Timber frame walls'],
    });
  }
  if (kickplateScrews > 0) {
    pushHwRow({
      key: 'kickplate_screws',
      category: 'fastener',
      name: 'Removable Kickplate Screws / Plinth Clips',
      specification: 'Removable fixing onto front plinth rail for maintenance',
      calculatedQty: kickplateScrews,
      unit: 'pcs',
      unitPrice: 1.5,
      cabinetBreakdown: ['Kickplates'],
    });
  }
  if (levellingFeet > 0) {
    pushHwRow({
      key: 'levelling_feet',
      category: 'foot',
      name: 'Heavy-Duty Adjustable Plinth Levelling Feet',
      specification: '150 kg/leg load rating under plinth frame junctions',
      calculatedQty: levellingFeet,
      unit: 'pcs',
      unitPrice: c.levellingFootPrice ?? 18,
      cabinetBreakdown: ['Plinth leveler bases'],
    });
  }
  if (hangingRailMetres > 0) {
    pushHwRow({
      key: 'hanging_rails',
      category: 'rail',
      name: 'Oval Chrome Wardrobe Hanging Rail',
      specification: '25×15mm oval chrome tube cut to bay width',
      calculatedQty: Math.round(hangingRailMetres * 100) / 100,
      unit: 'm',
      unitPrice: c.hangingRailPricePerMetre,
      cabinetBreakdown: ['Wardrobes'],
    });
    pushHwRow({
      key: 'rail_brackets',
      category: 'support',
      name: 'Oval Hanging Rail End Sockets',
      specification: 'Die-cast end sockets + 3.5×16mm screws',
      calculatedQty: railBrackets,
      unit: 'pcs',
      unitPrice: 15,
      cabinetBreakdown: ['Wardrobes'],
    });
  }
  if (aluKickplateMetres > 0) {
    pushHwRow({
      key: 'alu_kickplate',
      category: 'kickplate',
      name: 'Anodised Aluminium Kickplate Profile',
      specification: 'Plinth extrusion + PVC floor seal',
      calculatedQty: Math.round(aluKickplateMetres * 100) / 100,
      unit: 'm',
      unitPrice: c.aluKickplatePricePerMetre,
      cabinetBreakdown: ['Kickplates'],
    });
  }
  if (kickplateClips > 0) {
    pushHwRow({
      key: 'kickplate_clips',
      category: 'fastener',
      name: 'Kickplate Spring Retention Clips',
      specification: 'Push-fit clips spaced every 450mm',
      calculatedQty: kickplateClips,
      unit: 'pcs',
      unitPrice: 6,
      cabinetBreakdown: ['Alu kickplates'],
    });
  }
  if (jointConnectors > 0) {
    pushHwRow({
      key: 'joint_connectors',
      category: 'joint',
      name: 'Biscuit / Splice Joiner Plates (Sheet-Split Seams)',
      specification: 'No.20 biscuits / 200mm splice strips for split continuous boards',
      calculatedQty: jointConnectors * 4,
      unit: 'sets',
      unitPrice: 12,
      cabinetBreakdown: ['Joined continuous spans'],
    });
  }
  if (gasStayCount > 0) {
    pushHwRow({
      key: 'gas_lifter_stays',
      category: 'stay',
      name: 'Pneumatic Gas-Lifter Strut / Flap Stays (100N)',
      specification: 'Soft-opening upward flap stays with gable & door mounting brackets',
      calculatedQty: gasStayCount,
      unit: 'pcs',
      unitPrice: 85,
      cabinetBreakdown: Array.from(gasStayCabs),
    });
  }
  if (wineSteelQty > 0) {
    pushHwRow({
      key: 'wine_steel_rack',
      category: 'rack',
      name: 'Tubular Steel Bottle Wine Rack Insert',
      specification: 'Brushed chrome / matte black multi-tier wine cradle frame',
      calculatedQty: wineSteelQty,
      unit: 'sets',
      unitPrice: 480,
      cabinetBreakdown: Array.from(wineSteelCabs),
    });
  }
  if (spiceRackQty > 0) {
    pushHwRow({
      key: 'spice_wire_caddy',
      category: 'rack',
      name: 'Pull-Out Chrome Wire Multi-Tier Spice Basket',
      specification: 'Full-extension side/under-mount wire basket for narrow spice unit',
      calculatedQty: spiceRackQty,
      unit: 'sets',
      unitPrice: 650,
      cabinetBreakdown: Array.from(spiceRackCabs),
    });
  }
  if (binKitQty > 0) {
    pushHwRow({
      key: 'waste_bin_kit',
      category: 'bin',
      name: 'Pull-Out Twin Waste Bin Carrier System (2×20L)',
      specification: 'Dual recycling + waste buckets with frame mounted to door & runners',
      calculatedQty: binKitQty,
      unit: 'sets',
      unitPrice: 780,
      cabinetBreakdown: Array.from(binKitCabs),
    });
  }

  // Generic general construction instructions appended cleanly
  assemblyInstructionsSet.add(
    '2. Verify Masonite back construction before carcass assembly: grooved backs slot into 4mm×8mm dadoes (10mm setback); nailed backs fix flush rear with edge clearance.',
  );
  if (cleatSchedule.length > 0) {
    assemblyInstructionsSet.add(
      '3. Assemble carcasses with 3.5×50mm screws, join adjacent carcasses with 3.5×25mm screws, and anchor rear cleats into brick walls (8mm Fischer plugs) or timber frames (4.0×60mm). Do not add cleats under adjustable shelves.',
    );
  }
  if (hingeSchedule.length > 0) {
    assemblyInstructionsSet.add(
      '4. Use the Door Hinge Boring Schedule for cup centres on the finished rear face. Confirm actual door dimensions, selected hinge cup diameter, setback, depth and fixing pattern against its exact manufacturer template. Do not use estimated positions for manual-template doors. Door cut sizes already account for configured edging; verify finished size after edge-banding.',
    );
  }
  if (runnerSchedule.length > 0) {
    assemblyInstructionsSet.add(
      '5. Mount drawer runners level (12.7mm/side BB side-mount OR 5mm/side + 13mm bottom recess for undermount + front locking clips).',
    );
  }
  if (Array.from(jointScheduleMap.values()).some((j) => !j.isSinglePiece)) {
    assemblyInstructionsSet.add(
      '6. Splice oversized continuous plinths/kickplates/top-fillers at documented joint offsets over cross-rails with biscuits/splice cleats.',
    );
  }

  // Complete Screws & Wall Anchor Breakdown (Exact Sizes & Quantities)
  const screwsBreakdown: ScrewScheduleItem[] = [];
  if (screws35x16 > 0) {
    screwsBreakdown.push({
      key: 'screw_3_5x16',
      name: 'Countersunk Hinge Cup, Runner & Bracket Screws',
      size: '3.5 × 16 mm (PZ2)',
      qty: screws35x16,
      purpose: 'Hinge cups/plates, drawer runners, hanging rail sockets & push latches',
    });
    pushHwRow({
      key: 'screw_3_5x16',
      category: 'screw',
      name: 'Chipboard Screws 3.5 × 16 mm (PZ2)',
      specification: 'Hinge cups/plates, drawer runner tracks, rail brackets',
      sizeLabel: '3.5 × 16 mm',
      calculatedQty: screws35x16,
      unit: 'pcs',
      unitPrice: 0.45,
      cabinetBreakdown: ['Hinges / Runners / Brackets'],
    });
  }
  if (screws40x16Hinge > 0) {
    screwsBreakdown.push({
      key: 'screw_4_0x16',
      name: 'Hinge Cup & Mounting Plate Screws (4.0 mm Gauge)',
      size: '4.0 × 16 mm (PZ2)',
      qty: screws40x16Hinge,
      purpose: 'Heavy-gauge 35mm Euro hinge cup & cruciform mounting plate screws',
    });
    pushHwRow({
      key: 'screw_4_0x16',
      category: 'screw',
      name: 'Hinge Cup Screws 4.0 × 16 mm (PZ2)',
      specification: '35mm hinge cup & plate screws (selected 4.0×16mm spec)',
      sizeLabel: '4.0 × 16 mm',
      calculatedQty: screws40x16Hinge,
      unit: 'pcs',
      unitPrice: 0.52,
      cabinetBreakdown: ['Hinge cups & plates'],
    });
  }
  if (screws35x25Join > 0) {
    screwsBreakdown.push({
      key: 'screw_3_5x25',
      name: 'Carcass-to-Carcass Joining & Drawer Box Screws',
      size: '3.5 × 25 mm (PZ2)',
      qty: screws35x25Join,
      purpose: 'Carcass-to-carcass gable joining, side fillers & drawer box assembly',
    });
    pushHwRow({
      key: 'screw_3_5x25',
      category: 'screw',
      name: 'Carcass-to-Carcass Joining Screws 3.5 × 25 mm (PZ2)',
      specification: 'Adjacent carcass gable joining, side fillers & drawer boxes',
      sizeLabel: '3.5 × 25 mm',
      calculatedQty: screws35x25Join,
      unit: 'pcs',
      unitPrice: 0.6,
      cabinetBreakdown: ['Carcass-to-carcass & drawers'],
    });
  }
  if (screwsCarcass35x50 > 0) {
    screwsBreakdown.push({
      key: 'screw_3_5x50',
      name: 'Carcass Structural Assembly Screws',
      size: '3.5 × 50 mm (PZ2)',
      qty: screwsCarcass35x50,
      purpose: 'Carcass gables, top/bottom boards, dividers & fixed-shelf structural assembly',
    });
    pushHwRow({
      key: 'screw_3_5x50',
      category: 'screw',
      name: 'Carcass Assembly Screws 3.5 × 50 mm (PZ2)',
      specification: 'Gables, top/bottom boards, dividers, fixed shelves & cleats',
      sizeLabel: '3.5 × 50 mm',
      calculatedQty: screwsCarcass35x50,
      unit: 'pcs',
      unitPrice: 0.85,
      cabinetBreakdown: ['All carcass boxes'],
    });
  }
  if (plinthScrews > 0) {
    screwsBreakdown.push({
      key: 'plinth_screws',
      name: 'Plinth Frame & Carcass-to-Plinth Screws',
      size: '3.5 × 50 mm (PZ2)',
      qty: plinthScrews,
      purpose: 'Plinth box perimeter rails & carcass floor-to-plinth anchor points',
    });
  }
  if (timberFrame40x60Screws > 0) {
    screwsBreakdown.push({
      key: 'screw_4_0x60',
      name: 'Timber-Frame Wall Securing Screws',
      size: '4.0 × 60 mm (PZ2)',
      qty: timberFrame40x60Screws,
      purpose: 'Securing rear cleats & cabinets directly into timber wall frames/studs',
    });
  }
  if (fischerPlugs8mm > 0) {
    screwsBreakdown.push({
      key: 'fischer_plug_8mm',
      name: '8 mm Fischer Wall Plugs (Brick / Masonry Wall)',
      size: 'Ø 8 × 40 mm Fischer Plug',
      qty: fischerPlugs8mm,
      purpose: 'Brick & masonry wall anchoring for rear cleats & tall anti-rack braces',
    });
    screwsBreakdown.push({
      key: 'brick_wall_screws',
      name: 'Brick Wall Plug Anchor Screws',
      size: '5.0 × 50 mm (PZ2)',
      qty: fischerPlugs8mm,
      purpose: 'Screws matched to 8 mm Fischer plugs when securing cabinets to brick walls',
    });
  }
  if (kickplateScrews > 0) {
    screwsBreakdown.push({
      key: 'kickplate_screws',
      name: 'Kickplate Black / Cap Retaining Screws',
      size: '3.5 × 30 mm (PZ2)',
      qty: kickplateScrews,
      purpose: 'Removable kickplate screw fixing into front plinth rail',
    });
  }
  if (handleBoltsM4x22 > 0) {
    screwsBreakdown.push({
      key: 'bolt_m4x22',
      name: 'Handle & Knob Machine Bolts',
      size: 'M4 × 22 mm (PH2 / PZ1)',
      qty: handleBoltsM4x22,
      purpose: 'Through-door handle & knob fastening (16mm board)',
    });
    pushHwRow({
      key: 'bolt_m4x22',
      category: 'screw',
      name: 'Handle Machine Bolts M4 × 22 mm',
      specification: 'Bar pulls & knobs through 16mm door/drawer fronts',
      sizeLabel: 'M4 × 22 mm',
      calculatedQty: handleBoltsM4x22,
      unit: 'pcs',
      unitPrice: 0.75,
      cabinetBreakdown: ['Handles & knobs'],
    });
  }
  if (backFastenersNailed > 0) {
    screwsBreakdown.push({
      key: 'nail_masonite_back',
      name: 'Masonite Back Washer-Head Screws / Clout Nails',
      size: '3.5 × 20 mm / 25 mm Clout',
      qty: backFastenersNailed,
      purpose: 'Perimeter fixing of nailed 3mm Masonite rear panels @ 150mm centres',
    });
    pushHwRow({
      key: 'nail_masonite_back',
      category: 'screw',
      name: 'Masonite Back Nails / Washer Screws (3.5 × 20 mm)',
      specification: 'Nailed-on 3mm Masonite perimeter @ 150mm spacing',
      sizeLabel: '3.5 × 20 mm',
      calculatedQty: backFastenersNailed,
      unit: 'pcs',
      unitPrice: 0.35,
      cabinetBreakdown: ['Nailed Masonite backs'],
    });
  }

  // Drill & Driver Bits Required (Type & Quantity)
  const totalWoodScrews =
    screws35x16 +
    screws40x16Hinge +
    screws35x25Join +
    screwsCarcass35x50 +
    plinthScrews +
    timberFrame40x60Screws +
    fischerPlugs8mm +
    kickplateScrews +
    backFastenersNailed;
  const bitsBreakdown: DrillBitScheduleItem[] = [];
  if (totalWoodScrews > 0) {
    const pz2Qty = Math.max(2, Math.ceil(totalWoodScrews / 150));
    bitsBreakdown.push({
      key: 'bit_pz2_driver',
      name: 'PZ2 Impact Driver Bit (50 mm)',
      bitType: 'Pozidriv #2 Screwdriver Bit',
      qty: pz2Qty,
      purpose: `Drives ${totalWoodScrews} carcass, joining, wall, hinge & plinth screws`,
    });
    pushHwRow({
      key: 'bit_pz2_driver',
      category: 'bit',
      name: 'PZ2 Impact Driver Bit (50 mm)',
      specification: 'Pozidriv #2 magnetic torsion bit (1 per 150 screws)',
      sizeLabel: 'PZ2 × 50 mm',
      calculatedQty: pz2Qty,
      unit: 'pcs',
      unitPrice: 28,
      cabinetBreakdown: ['Screw driving'],
    });

    const pilotQty = Math.max(1, Math.ceil(totalWoodScrews / 250));
    bitsBreakdown.push({
      key: 'bit_3_5mm_countersink',
      name: '3.5 mm HSS Pilot & Countersink Bit',
      bitType: 'HSS Pilot + 90° Countersink',
      qty: pilotQty,
      purpose: 'Pre-drills melamine gables & cleats without splitting',
    });
    pushHwRow({
      key: 'bit_3_5mm_countersink',
      category: 'bit',
      name: '3.5 mm HSS Pilot & Countersink Drill Bit',
      specification: 'Prevents melamine edge splitting on carcass & cleat screws',
      sizeLabel: 'Ø 3.5 mm',
      calculatedQty: pilotQty,
      unit: 'pcs',
      unitPrice: 75,
      cabinetBreakdown: ['Pre-drilling'],
    });
  }
  if (fischerPlugs8mm > 0) {
    const masonryBitQty = Math.max(1, Math.ceil(fischerPlugs8mm / 40));
    bitsBreakdown.push({
      key: 'bit_8mm_masonry',
      name: '8 mm Carbide Masonry Drill Bit (Brick Wall)',
      bitType: 'Tungsten-Carbide Masonry Bit',
      qty: masonryBitQty,
      purpose: `Drills Ø 8 mm brick wall holes for ${fischerPlugs8mm} Fischer wall plugs`,
    });
    pushHwRow({
      key: 'bit_8mm_masonry',
      category: 'bit',
      name: '8 mm Carbide Masonry Drill Bit',
      specification: `Drills brick/masonry holes for ${fischerPlugs8mm}× 8 mm Fischer plugs`,
      sizeLabel: 'Ø 8.0 mm',
      calculatedQty: masonryBitQty,
      unit: 'pcs',
      unitPrice: 85,
      cabinetBreakdown: ['Brick wall anchoring'],
    });
  }
  if (totalHingesAll > 0) {
    bitsBreakdown.push({
      key: 'bit_35mm_forstner',
      name: 'Hinge Cup Boring Bit (tooling allowance)',
      bitType: 'Carbide Forstner Bore Bit',
      qty: 1,
      purpose: 'Tooling allowance only. Select cup bit diameter and boring depth from the exact hinge template.',
    });
    pushHwRow({
      key: 'bit_35mm_forstner',
      category: 'bit',
      name: 'Hinge Cup Boring Bit (tooling allowance)',
      specification: 'Tooling allowance only; verify cup diameter, setback and depth for the selected hardware.',
      sizeLabel: 'Model-specific',
      calculatedQty: 1,
      unit: 'pcs',
      unitPrice: 195,
      cabinetBreakdown: ['Hinge cup boring'],
    });
  }
  if (shelfPins > 0) {
    const pinBitQty = shelfPins > 40 ? 2 : 1;
    bitsBreakdown.push({
      key: 'bit_5mm_bradpoint',
      name: '5 mm Brad-Point Shelf-Pin Drill Bit',
      bitType: 'Brad-Point Wood Bit',
      qty: pinBitQty,
      purpose: `Drills 5mm adjustable shelf-pin holes (${shelfPins} pins)`,
    });
    pushHwRow({
      key: 'bit_5mm_bradpoint',
      category: 'bit',
      name: '5 mm Brad-Point Shelf-Pin Bit',
      specification: 'Clean 5mm bores for adjustable shelf support pins',
      sizeLabel: 'Ø 5.0 mm',
      calculatedQty: pinBitQty,
      unit: 'pcs',
      unitPrice: 55,
      cabinetBreakdown: ['Adjustable shelves'],
    });
  }
  if (handleBoltsM4x22 > 0) {
    bitsBreakdown.push({
      key: 'bit_4mm_handle',
      name: '4 mm Brad-Point Handle Clearance Drill Bit + PH2 Bit',
      bitType: '4 mm Wood Bit + PH2 Driver',
      qty: 2,
      purpose: `Drills M4 handle holes & tightens ${handleBoltsM4x22} bolts`,
    });
    pushHwRow({
      key: 'bit_4mm_handle',
      category: 'bit',
      name: '4 mm Handle Drill Bit + PH2 Driver Bit Set',
      specification: 'Through-drilling & fastening M4 handle bolts',
      sizeLabel: 'Ø 4.0 mm + PH2',
      calculatedQty: 2,
      unit: 'pcs',
      unitPrice: 65,
      cabinetBreakdown: ['Handles & knobs'],
    });
  }

  // Self-Adhesive Sticker Screw Covers (14mm Melamine Caps)
  const stickerCoversBreakdown: StickerCoverScheduleItem[] = Array.from(
    stickerColorMap.entries(),
  ).map(([colId, st]) => {
    const sheetsNeeded = Math.max(1, Math.ceil(st.qty / 54));
    pushHwRow({
      key: `sticker_cover_${colId}`,
      category: 'cover',
      name: `14 mm Screw Cover Stickers (${st.colorName})`,
      specification: `Self-adhesive PVC melamine screw caps (${sheetsNeeded} sheet(s) of 54 · ${st.qty} caps)`,
      sizeLabel: 'Ø 14 mm',
      calculatedQty: st.qty,
      unit: 'caps',
      unitPrice: 0.45,
      cabinetBreakdown: [st.colorName],
    });
    return {
      colorName: st.colorName,
      colorHex: st.colorHex,
      diameterMm: 14,
      qty: st.qty,
      sheetsNeeded,
      purpose: 'Covers visible carcass, gable join & fixed-shelf screws',
    };
  });

  const hardware: HardwareSummary = {
    hinges: hingesArr,
    runners: runnersArr,
    handles: handlesArr,
    pushLatches: overrides['push_latches']?.qty ?? pushLatches,
    shelfPins: overrides['shelf_pins']?.qty ?? shelfPins,
    assemblyFasteners: overrides['assembly_fasteners']?.qty ?? assemblyFasteners,
    hangingRailMetres: overrides['hanging_rails']?.qty ?? Math.round(hangingRailMetres * 100) / 100,
    railBrackets: overrides['rail_brackets']?.qty ?? railBrackets,
    aluKickplateMetres: overrides['alu_kickplate']?.qty ?? Math.round(aluKickplateMetres * 100) / 100,
    kickplateClips: overrides['kickplate_clips']?.qty ?? kickplateClips,
    levellingFeet: overrides['levelling_feet']?.qty ?? levellingFeet,
    plinthScrews: overrides['plinth_screws']?.qty ?? plinthScrews,
    cleatScrews: overrides['cleat_screws']?.qty ?? cleatScrews,
    fischerPlugs8mm: overrides['fischer_plug_8mm']?.qty ?? fischerPlugs8mm,
    timberFrameScrews40x60: overrides['screw_4_0x60']?.qty ?? timberFrame40x60Screws,
    kickplateScrews: overrides['kickplate_screws']?.qty ?? kickplateScrews,
    jointConnectors: overrides['joint_connectors']?.qty ?? jointConnectors,
    screwsBreakdown,
    bitsBreakdown,
    stickerCoversBreakdown,
    detailedSchedule,
  };

  return {
    parts: rawParts,
    groupedByMaterial,
    edgingSummary,
    worktops,
    worktopCutPlans,
    hardware,
    plinthSchedule,
    cleatSchedule,
    jointSchedule: Array.from(jointScheduleMap.values()),
    handleDrillingSchedule,
    hingeSchedule,
    runnerSchedule,
    timberSummary: Array.from(timberBuckets.values()).map((t) => ({
      ...t,
      linearMetres: Math.round(t.linearMetres * 100) / 100,
    })),
    assemblyInstructions: Array.from(assemblyInstructionsSet),
    warnings,
  };
}
