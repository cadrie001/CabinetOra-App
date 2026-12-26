import React, { useState } from 'react';
import {
  AlertTriangle,
  AlignHorizontalJustifyStart,
  CheckCircle2,
  Copy,
  Magnet,
  Palette,
  Plus,
  RotateCw,
  Trash2,
} from 'lucide-react';
import {
  compareBackMethods,
  getBackSettings,
  resolveBackConstructionForMethod,
  validateBackSettings,
} from '../engine/backPanel';
import {
  computeCabinetBayLayout,
  generateCabinetPanels,
  getCabinetDoorWidths,
  getCabinetTotalFootprint,
  getDoorHingeCount,
  getIslandBoxZSpan,
} from '../engine/geometry';
import {
  collectCabinetSafetyWarnings,
  evaluateDoorHingeCountAndWarnings,
  evaluateDrawerRunnerForOpening,
  isCabinetFloorStandingForPlinth,
  resolveCabinetRunnerModel,
  resolveCleatSpec,
  resolveEffectiveHandleSpecs,
  resolvePlinthSpec,
} from '../engine/hardwareEngine';
import { resolveSmartJoinSpec, validateColorMatchForJoining } from '../engine/smartJoiner';
import { optimizeRunWorktops } from '../engine/worktopOptimizer';
import {
  CLEAT_PROFILE_OPTIONS,
  MANUFACTURER_HINGES,
  MANUFACTURER_RUNNERS,
  STANDARD_HANDLE_SIZES,
  recommendHandleFinishForBoard,
} from '../data/hardwareCatalog';
import { buildColorLookupMap } from '../data/pgBisonColors';
import { boardPanelGrainAxis } from '../data/extraBoardTextures';
import {
  HANDLE_COLOR_OPTIONS,
  WALL_PAINT_SWATCHES,
} from '../data/wallPaintColors';
import {
  FORMICA_PROFILES,
  STONE_PROFILES,
  WORKTOP_PATTERNS,
  getDefaultPatternForWorktop,
  getWorktopPattern,
} from '../data/worktopColors';
import {
  AluminiumFinish,
  ApplianceKind,
  BackMount,
  CabinetSpec,
  CleatMaterial,
  CleatProfilePreset,
  CleatSpec,
  CustomShelfSpec,
  DisplayUnit,
  DoorMount,
  DoorStyle,
  HandleColor,
  HandlePosition,
  HandleType,
  HingeHardwareType,
  HingeSide,
  KickplateMountMode,
  MelamineColor,
  PaintBrand,
  PlinthFixingMethod,
  PlinthMaterial,
  PlinthSpec,
  RoomOpening,
  RoomRun,
  RunnerHardwareType,
  SmartJoinSpec,
  WorktopMaterial,
  WorktopProfile,
} from '../types';
import { formatDim, formatDimValue, formatDimsPair, formatDimsTriple } from '../utils/units';
import { ColorTargetRole } from './ColorLibraryModal';
import { getEqualDrawerSlotHeights } from '../engine/drawerSizing';
import { DimensionInput, NumberInput } from './DimensionInput';

interface InspectorSheetProps {
  run: RoomRun;
  cabinet: CabinetSpec | null;
  colors: MelamineColor[];
  unit: DisplayUnit;
  onUpdateRun: (patch: Partial<RoomRun>) => void;
  onUpdateCabinet: (cabId: string, updater: (c: CabinetSpec) => CabinetSpec) => void;
  onDuplicateCabinet: (cabId: string) => void;
  onDeleteCabinet: (cabId: string) => void;
  onSnapToWall: (cabId: string, side: 'left' | 'right') => void;
  onSnapToNeighbour: (cabId: string) => void;
  onOpenColorPicker: (role: ColorTargetRole) => void;
  onApplyBackSpecToProject?: (
    backSpec: Pick<
      CabinetSpec['materials'],
      | 'backMount'
      | 'backThickness'
      | 'grooveWidth'
      | 'grooveDepth'
      | 'grooveSetback'
      | 'nailedBackClearance'
      | 'grooveAssemblyClearance'
    >,
  ) => void;
}

type InspectorTab = 'dims' | 'interior' | 'doors' | 'materials' | 'plinth';

export const InspectorSheet: React.FC<InspectorSheetProps> = ({
  run,
  cabinet,
  colors,
  unit,
  onUpdateRun,
  onUpdateCabinet,
  onDuplicateCabinet,
  onDeleteCabinet,
  onSnapToWall,
  onSnapToNeighbour,
  onOpenColorPicker,
  onApplyBackSpecToProject,
}) => {
  const [tab, setTab] = useState<InspectorTab>('dims');
  const [drawerSizingWarning, setDrawerSizingWarning] = useState<{
    cabinetId: string;
    message: string;
  } | null>(null);
  const [paintBrand, setPaintBrand] = useState<'All' | PaintBrand>('Dulux');
  const [worktopFilter, setWorktopFilter] = useState<string>('all');
  const [showBackComparison, setShowBackComparison] = useState<boolean>(true);

  const colorMap = buildColorLookupMap(colors);

  if (!cabinet) {
    const currentWallHex = (run.wallColor || '#EDEAE3').toLowerCase();
    const matchedPaint = WALL_PAINT_SWATCHES.find(
      (s) => s.hex.toLowerCase() === currentWallHex,
    );
    const filteredSwatches =
      paintBrand === 'All'
        ? WALL_PAINT_SWATCHES
        : WALL_PAINT_SWATCHES.filter((s) => s.brand === paintBrand);
    // Room / Wall Setup Inspector
    return (
      <div className="h-full overflow-y-auto p-4 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
              Room & Wall Setup
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Tap any cabinet to edit it, or adjust {run.name} walls below.
            </p>
          </div>
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1">
            Unit / Run Name
          </label>
          <input
            type="text"
            value={run.name}
            onChange={(e) => onUpdateRun({ name: e.target.value })}
            className="w-full min-h-[42px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm"
          />
        </div>

        <div className="grid grid-cols-3 gap-2.5">
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Wall Width ({unit})
            </label>
            <DimensionInput
              valueMm={run.wallWidth}
              unit={unit}
              minMm={100}
              maxMm={30000}
              onChangeMm={(v) => onUpdateRun({ wallWidth: v })}
              className="w-full min-h-[42px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Ceiling H ({unit})
            </label>
            <DimensionInput
              valueMm={run.wallHeight}
              unit={unit}
              minMm={300}
              maxMm={10000}
              onChangeMm={(v) => onUpdateRun({ wallHeight: v })}
              className="w-full min-h-[42px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Room Depth ({unit})
            </label>
            <DimensionInput
              valueMm={run.roomDepth}
              unit={unit}
              minMm={200}
              maxMm={30000}
              onChangeMm={(v) => onUpdateRun({ roomDepth: v })}
              className="w-full min-h-[42px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono tabular-nums"
            />
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-zinc-500">Room Walls</span>
            {(run.backWall || run.leftWall || run.rightWall) && (
              <button
                type="button"
                onClick={() =>
                  onUpdateRun({ backWall: false, leftWall: false, rightWall: false })
                }
                className="text-[11px] font-medium text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
              >
                Remove All Walls
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onUpdateRun({ backWall: !run.backWall })}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer ${
                run.backWall
                  ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                  : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
              }`}
            >
              <span>Back Wall</span>
              <span>{run.backWall ? 'On' : 'Off'}</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateRun({ leftWall: !run.leftWall })}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer ${
                run.leftWall
                  ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                  : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
              }`}
            >
              <span>Left Wall</span>
              <span>{run.leftWall ? 'On' : 'Off'}</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateRun({ rightWall: !run.rightWall })}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer ${
                run.rightWall
                  ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                  : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
              }`}
            >
              <span>Right Wall</span>
              <span>{run.rightWall ? 'On' : 'Off'}</span>
            </button>
          </div>
        </div>

        {/* Wall Paint Colour (Dulux, Plascon, Duram) */}
        <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                Wall Paint Colour
              </span>
              <span className="block text-[11px] text-zinc-500">
                {matchedPaint
                  ? `${matchedPaint.brand} · ${matchedPaint.name} (${matchedPaint.code})`
                  : `Custom ${run.wallColor.toUpperCase()}`}
              </span>
            </div>
            <label
              className="inline-flex items-center gap-1.5 px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-[11px] font-mono cursor-pointer"
              title="Pick custom wall hex colour"
            >
              <input
                type="color"
                value={run.wallColor || '#EDEAE3'}
                onChange={(e) => onUpdateRun({ wallColor: e.target.value })}
                className="w-5 h-5 rounded border-0 p-0 bg-transparent cursor-pointer"
              />
              <span>Custom</span>
            </label>
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-lg bg-zinc-100 dark:bg-zinc-800/80">
            {(['Dulux', 'Plascon', 'Duram', 'All'] as const).map((brand) => (
              <button
                key={brand}
                type="button"
                onClick={() => setPaintBrand(brand)}
                className={`flex-1 py-1 rounded-md text-[11px] font-medium cursor-pointer transition-colors ${
                  paintBrand === brand
                    ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                    : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-200'
                }`}
              >
                {brand}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
            {filteredSwatches.map((sw) => {
              const active = sw.hex.toLowerCase() === currentWallHex;
              return (
                <button
                  key={sw.id}
                  type="button"
                  onClick={() => onUpdateRun({ wallColor: sw.hex })}
                  className={`px-2 py-1.5 rounded-xl border text-left flex items-center gap-2 cursor-pointer transition-colors ${
                    active
                      ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30'
                      : 'border-zinc-200 dark:border-zinc-800 hover:border-zinc-300 dark:hover:border-zinc-700'
                  }`}
                >
                  <span
                    className="w-6 h-6 rounded-lg border border-black/15 shrink-0"
                    style={{ backgroundColor: sw.hex }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[11px] font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {sw.name}
                    </div>
                    <div className="text-[9px] font-mono text-zinc-500 truncate">
                      {paintBrand === 'All' ? `${sw.brand} · ` : ''}
                      {sw.code}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
          <p className="text-[10px] text-zinc-400">
            Paint hex values are approximate; verify physical Dulux, Plascon &amp; Duram swatches.
          </p>
        </div>

        {/* Room Windows & Doors */}
        <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
              Room Windows & Doors ({(run.openings ?? []).length})
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const defaultWall: RoomOpening['wall'] = run.backWall
                    ? 'back'
                    : run.leftWall
                      ? 'left'
                      : run.rightWall
                        ? 'right'
                        : 'back';
                  const wallLen = defaultWall === 'back' ? run.wallWidth : run.roomDepth;
                  const next: RoomOpening = {
                    id: `op-${Date.now()}-w`,
                    kind: 'window',
                    wall: defaultWall,
                    offset: Math.max(100, Math.round(wallLen / 2 - 600)),
                    width: 1200,
                    height: 1100,
                    sillHeight: 950,
                  };
                  onUpdateRun({ openings: [...(run.openings ?? []), next] });
                }}
                className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[11px] font-medium cursor-pointer"
              >
                + Window
              </button>
              <button
                type="button"
                onClick={() => {
                  const defaultWall: RoomOpening['wall'] = run.backWall
                    ? 'back'
                    : run.leftWall
                      ? 'left'
                      : run.rightWall
                        ? 'right'
                        : 'back';
                  const next: RoomOpening = {
                    id: `op-${Date.now()}-d`,
                    kind: 'door',
                    wall: defaultWall,
                    offset: 150,
                    width: 820,
                    height: 2050,
                    sillHeight: 0,
                  };
                  onUpdateRun({ openings: [...(run.openings ?? []), next] });
                }}
                className="px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[11px] font-medium cursor-pointer"
              >
                + Door
              </button>
            </div>
          </div>

          {(run.openings ?? []).length > 0 && (
            <div className="space-y-2">
              {(run.openings ?? []).map((op) => {
                const patchOp = (partial: Partial<RoomOpening>) =>
                  onUpdateRun({
                    openings: (run.openings ?? []).map((item) =>
                      item.id === op.id ? { ...item, ...partial } : item,
                    ),
                  });
                return (
                  <div
                    key={op.id}
                    className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold capitalize text-zinc-900 dark:text-zinc-100">
                        Room {op.kind}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <select
                          value={op.wall}
                          onChange={(e) => patchOp({ wall: e.target.value as RoomOpening['wall'] })}
                          className="h-7 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px]"
                        >
                          <option value="back">Back Wall{!run.backWall ? ' (Off)' : ''}</option>
                          <option value="left">Left Wall{!run.leftWall ? ' (Off)' : ''}</option>
                          <option value="right">Right Wall{!run.rightWall ? ' (Off)' : ''}</option>
                        </select>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateRun({
                              openings: (run.openings ?? []).filter((item) => item.id !== op.id),
                            })
                          }
                          className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                          title="Remove opening"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-4 gap-1.5">
                      <div>
                        <label className="block text-[9px] text-zinc-500">Offset ({unit})</label>
                        <DimensionInput
                          valueMm={op.offset}
                          unit={unit}
                          minMm={0}
                          maxMm={30000}
                          onChangeMm={(v) => patchOp({ offset: v })}
                          className="w-full h-8 px-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] text-zinc-500">Width ({unit})</label>
                        <DimensionInput
                          valueMm={op.width}
                          unit={unit}
                          minMm={50}
                          maxMm={10000}
                          onChangeMm={(v) => patchOp({ width: v })}
                          className="w-full h-8 px-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] text-zinc-500">Height ({unit})</label>
                        <DimensionInput
                          valueMm={op.height}
                          unit={unit}
                          minMm={50}
                          maxMm={10000}
                          onChangeMm={(v) => patchOp({ height: v })}
                          className="w-full h-8 px-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[9px] text-zinc-500">
                          {op.kind === 'window' ? `Sill (${unit})` : 'Floor'}
                        </label>
                        <DimensionInput
                          valueMm={op.kind === 'door' ? 0 : op.sillHeight}
                          unit={unit}
                          minMm={0}
                          maxMm={5000}
                          disabled={op.kind === 'door'}
                          onChangeMm={(v) => patchOp({ sillHeight: v })}
                          className="w-full h-8 px-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-mono disabled:opacity-50"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">
            Units in {run.name} ({run.cabinets.length})
          </label>
          <div className="space-y-1.5">
            {run.cabinets.map((c) => {
              const fp = getCabinetTotalFootprint(c);
              return (
                <div
                  key={c.id}
                  className="flex items-center justify-between px-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/50 text-xs"
                >
                  <span className="font-medium text-zinc-900 dark:text-zinc-100 truncate">
                    {c.name}
                  </span>
                  <span className="font-mono tabular-nums text-zinc-500">
                    {formatDimsTriple(fp.totalWidth, c.height, c.depth, unit)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const fp = getCabinetTotalFootprint(cabinet);
  const autoTopGap = Math.max(0, run.wallHeight - fp.topY);
  const activeTopFillerH = cabinet.topFiller.enabled
    ? cabinet.topFiller.autoHeight
      ? autoTopGap
      : cabinet.topFiller.manualHeight
    : 0;
  const overallCabHeight = fp.kickplateHeight + cabinet.height + activeTopFillerH;
  const leftAgainstWall = run.leftWall && cabinet.x <= 5;
  const rightAgainstWall =
    run.rightWall && cabinet.x + fp.totalWidth >= run.wallWidth - 5;
  const matchDoorGable = cabinet.exposedGableMatchDoor !== false;
  const effectiveGableColorId = matchDoorGable
    ? cabinet.materials.doorColorId
    : cabinet.materials.gableColorId || cabinet.materials.doorColorId;
  const gableCol = colorMap.get(effectiveGableColorId);
  const hasCustomGableEdgingColor = Boolean(cabinet.materials.gableEdgingColorId);
  const effectiveGableEdgingColorId =
    cabinet.materials.gableEdgingColorId ||
    (matchDoorGable
      ? cabinet.materials.edgingColorId || cabinet.materials.doorColorId
      : effectiveGableColorId);
  const gableEdgingCol = colorMap.get(effectiveGableEdgingColorId);
  const effectiveTopFillerColorId =
    cabinet.topFiller.colorId ||
    (cabinet.topFiller.useDoorColor
      ? cabinet.materials.doorColorId
      : cabinet.materials.carcassColorId);
  const topFillerCol = colorMap.get(effectiveTopFillerColorId);
  const bayLayout = computeCabinetBayLayout(cabinet);
  const hingeCountPerDoor = getDoorHingeCount(
    cabinet.type,
    'door_0',
    cabinet.height,
    typeof cabinet.hingeCountOverride === 'number' ? cabinet.hingeCountOverride : undefined,
  );

  const patch = (partial: Partial<CabinetSpec>) =>
    onUpdateCabinet(cabinet.id, (prev) => ({ ...prev, ...partial }));

  const patchMat = (partial: Partial<CabinetSpec['materials']>) =>
    onUpdateCabinet(cabinet.id, (prev) => ({
      ...prev,
      materials: { ...prev.materials, ...partial },
    }));

  const isDrawerCarcass = cabinet.type === 'drawer' || cabinet.type === 'chest';
  // Keep any existing doors editable in unusual mixed saved designs.
  const drawerOnly = isDrawerCarcass && cabinet.doorCount === 0;
  const minDrawers = isDrawerCarcass ? 2 : 0;
  const maxDrawers =
    cabinet.type === 'wardrobe'
      ? 4
      : cabinet.type === 'base' || cabinet.type === 'drawer' || cabinet.type === 'sink' || cabinet.type === 'desk'
        ? 5
        : 6;

  const setDrawerCount = (rawCount: number, equalise = false) => {
    let clamped = Math.max(minDrawers, Math.min(maxDrawers, rawCount));
    if (minDrawers === 0 && clamped === 1) {
      clamped = rawCount > cabinet.drawerCount ? 2 : 0;
    }
    if (clamped === cabinet.drawerCount && !equalise) return;
    const nextHeights = getEqualDrawerSlotHeights(cabinet, clamped);
    if (!nextHeights) {
      setDrawerSizingWarning({
        cabinetId: cabinet.id,
        message: 'Not enough height for that many equal drawers with the current board thickness and clearances. Increase carcass height or select fewer drawers.',
      });
      return;
    }
    setDrawerSizingWarning(null);
    patch({ drawerCount: clamped, drawerHeights: nextHeights });
  };

  const renderDrawerControls = () => (
    <>
            {/* Drawers */}
            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Drawers ({cabinet.drawerCount})
                  <span className="ml-1.5 text-[10px] font-normal text-zinc-500">
                    {cabinet.type === 'wardrobe'
                      ? 'Off or 2–4'
                      : cabinet.type === 'drawer'
                        ? '2–5'
                        : cabinet.type === 'base' || cabinet.type === 'sink'
                          ? 'Off or 2–5'
                          : `${minDrawers}–${maxDrawers}`}
                  </span>
                </span>
                <div className="flex items-center gap-1">
                  {minDrawers === 0 && (
                    <button
                      type="button"
                      onClick={() => setDrawerCount(0)}
                      className={`h-8 px-2 rounded-lg border text-[11px] font-medium cursor-pointer ${
                        cabinet.drawerCount === 0
                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-zinc-700'
                      }`}
                    >
                      Off
                    </button>
                  )}
                  {(cabinet.type === 'wardrobe'
                    ? [2, 3, 4]
                    : cabinet.type === 'chest'
                      ? [2, 3, 4, 5, 6]
                      : [2, 3, 4, 5]
                  ).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setDrawerCount(n)}
                      className={`h-8 w-8 rounded-lg border text-xs font-mono font-semibold cursor-pointer ${
                        cabinet.drawerCount === n
                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              {drawerSizingWarning?.cabinetId === cabinet.id && (
                <p role="alert" className="text-xs text-amber-700 dark:text-amber-400">
                  {drawerSizingWarning.message}
                </p>
              )}
              {cabinet.drawerCount > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() => setDrawerCount(cabinet.drawerCount, true)}
                    className="w-full min-h-[36px] px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    Equalise all drawers
                  </button>
                  <p className="text-[10px] text-zinc-500">
                    Changing drawer count redistributes the bank into equal slots. Front clearances are deducted automatically; individual heights can still be edited below.
                  </p>
                  <button
                    type="button"
                    onClick={() => patch({ drawersExternal: !cabinet.drawersExternal })}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium flex items-center justify-between cursor-pointer"
                  >
                    <span>Drawer Mounting</span>
                    <span className="text-amber-600 dark:text-amber-400">
                      {cabinet.drawersExternal ? 'External Fronts' : 'Internal (Groove Pulls)'}
                    </span>
                  </button>
                  {(() => {
                    const fronts = generateCabinetPanels(cabinet, run, colors).filter((p) =>
                      /^(?:int_)?drawer_front_/.test(p.partKey) &&
                      Boolean(colorMap.get(p.colorId)?.isWoodgrain));
                    if (!fronts.length) return null;
                    const directionOf = (p: (typeof fronts)[number]) =>
                      p.grain === 'none' ? 'unlocked' :
                        boardPanelGrainAxis([p.w, p.h, p.d], 2, p.grain, Boolean(p.swapWL)) === 0
                          ? 'horizontal' : 'vertical';
                    const active = fronts.every((p) => directionOf(p) === 'horizontal') ? 'horizontal'
                      : fronts.every((p) => directionOf(p) === 'vertical') ? 'vertical' : 'mixed';
                    return (
                      <div className="space-y-1.5">
                        <label className="block text-[11px] font-medium text-zinc-500">Drawer front grain</label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(['horizontal', 'vertical'] as const).map((direction) => (
                            <button
                              key={direction}
                              type="button"
                              onClick={() => onUpdateCabinet(cabinet.id, (prev) => {
                                const overrides = { ...(prev.partOverrides ?? {}) };
                                for (const p of fronts) {
                                  const cross = (direction === 'horizontal') !== Boolean(p.swapWL);
                                  overrides[p.partKey] = { ...overrides[p.partKey], grain: cross ? 'cross' : 'lengthwise' };
                                }
                                return { ...prev, partOverrides: overrides };
                              })}
                              className={`h-9 rounded-lg border text-xs font-medium capitalize cursor-pointer ${active === direction
                                ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                                : 'border-zinc-200 dark:border-zinc-700'}`}
                            >
                              {direction}
                            </button>
                          ))}
                        </div>
                        <p className="text-[10px] text-zinc-500">Also updates the cutting-list grain direction.</p>
                      </div>
                    );
                  })()}
                  {!cabinet.drawersExternal && (() => {
                    const tc = cabinet.materials.carcassThickness;
                    const divCount = Math.max(0, Math.min(3, cabinet.dividers));
                    const bayW = Math.round((cabinet.width - 2 * tc - divCount * tc) / (divCount + 1));
                    const mode = cabinet.internalDrawerWidthMode ?? 'full';
                    const defaultPartialW = Math.max(220, Math.min(bayW - 120, Math.round((bayW - tc) / 2)));
                    return (
                      <div className="space-y-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-700 p-2.5">
                        <div className="flex items-center justify-between">
                          <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300">
                            Internal Bank Width
                          </span>
                          <span className="text-[10px] font-mono text-zinc-500">
                            Bay {bayW}mm
                          </span>
                        </div>
                        <div className="grid grid-cols-2 gap-1.5">
                          <button
                            type="button"
                            onClick={() => patch({ internalDrawerWidthMode: 'full' })}
                            className={`min-h-[36px] px-2 rounded-lg border text-[11px] font-medium cursor-pointer ${
                              mode === 'full'
                                ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                                : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800'
                            }`}
                          >
                            Full Width (+ Top Shelf)
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              patch({
                                internalDrawerWidthMode: 'partial',
                                internalDrawerWidth:
                                  cabinet.internalDrawerWidth ?? defaultPartialW,
                                internalDrawerSide: cabinet.internalDrawerSide ?? 'left',
                              })
                            }
                            className={`min-h-[36px] px-2 rounded-lg border text-[11px] font-medium cursor-pointer ${
                              mode === 'partial'
                                ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                                : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800'
                            }`}
                          >
                            Partial (+ Side &amp; Top)
                          </button>
                        </div>

                        {mode === 'partial' && (
                          bayW < 360 ? (
                            <p className="text-[11px] text-amber-600 dark:text-amber-400">
                              Bay width ({bayW}mm) is under 360mm, so drawers default to full bay width with a top shelf.
                            </p>
                          ) : (
                            <div className="grid grid-cols-2 gap-2 pt-0.5">
                              <div>
                                <label className="block text-[10px] text-zinc-500 mb-0.5">
                                  Bank Width ({unit})
                                </label>
                                <DimensionInput
                                  valueMm={cabinet.internalDrawerWidth ?? defaultPartialW}
                                  unit={unit}
                                  minMm={220}
                                  maxMm={Math.max(240, bayW - 120)}
                                  onChangeMm={(v) => patch({ internalDrawerWidth: v })}
                                  className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800 text-xs font-mono tabular-nums"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-zinc-500 mb-0.5">
                                  Bank Position
                                </label>
                                <div className="grid grid-cols-2 gap-1">
                                  {(['left', 'right'] as const).map((side) => (
                                    <button
                                      key={side}
                                      type="button"
                                      onClick={() => patch({ internalDrawerSide: side })}
                                      className={`h-9 rounded-lg border text-[11px] font-medium capitalize cursor-pointer ${
                                        (cabinet.internalDrawerSide ?? 'left') === side
                                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                                          : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-800'
                                      }`}
                                    >
                                      {side}
                                    </button>
                                  ))}
                                </div>
                              </div>
                            </div>
                          )
                        )}

                        <p className="text-[11px] text-zinc-500">
                          All-melamine drawer boxes with flush groove pulls. {mode === 'partial' && bayW >= 360 ? 'Adds a vertical side panel and top divider enclosure.' : 'Adds a top shelf so top drawer items stay enclosed.'}
                        </p>
                      </div>
                    );
                  })()}
                  <div className="grid grid-cols-3 gap-2">
                    {Array.from({ length: cabinet.drawerCount }, (_, idx) => cabinet.drawerHeights[idx] ?? 180).map((dh, idx) => (
                      <div key={idx}>
                        <label className="block text-[10px] text-zinc-500 mb-0.5">
                          Slot {idx + 1} ({unit})
                        </label>
                        <DimensionInput
                          valueMm={dh}
                          unit={unit}
                          minMm={40}
                          maxMm={1200}
                          onChangeMm={(v) => {
                            const next = Array.from({ length: cabinet.drawerCount }, (_, i) => cabinet.drawerHeights[i] ?? 180);
                            setDrawerSizingWarning(null);
                            next[idx] = v;
                            patch({ drawerHeights: next });
                          }}
                          className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
                        />
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
    </>
  );

  return (
    <div className="flex flex-col h-full">
      {/* Cabinet Quick Action Header */}
      <div className="shrink-0 px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <input
            type="text"
            value={cabinet.name}
            onChange={(e) => patch({ name: e.target.value })}
            className="w-full font-semibold text-sm text-zinc-900 dark:text-zinc-100 bg-transparent border-b border-transparent focus:border-amber-500 focus:outline-none truncate"
          />
          <div className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400">
            Box {formatDimsTriple(cabinet.width, cabinet.height, cabinet.depth, unit)} · Total H{' '}
            {formatDim(fp.topY - cabinet.elevation + activeTopFillerH, unit)}
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => onDuplicateCabinet(cabinet.id)}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-700 dark:text-zinc-200 cursor-pointer"
            title="Duplicate cabinet"
          >
            <Copy className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => onDeleteCabinet(cabinet.id)}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-red-50 dark:hover:bg-red-950/40 text-red-600 cursor-pointer"
            title="Delete cabinet"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Inspector Section Tabs */}
      <div className="shrink-0 px-3 py-2 border-b border-zinc-200 dark:border-zinc-800 flex items-center gap-1 overflow-x-auto">
        {(
          [
            ['dims', 'Size & Move'],
            ['interior', 'Components'],
            ['doors', drawerOnly ? 'Drawers & Runners' : isDrawerCarcass ? 'Doors, Drawers & Runners' : 'Doors & Handles'],
            ['materials', 'Board & Edging'],
            ['plinth', 'Plinth & Tops'],
          ] as [InspectorTab, string][]
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              tab === k
                ? 'bg-zinc-900 text-white dark:bg-amber-500 dark:text-zinc-950'
                : 'text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Tab Body */}
      <div className="flex-1 min-h-0 overflow-y-auto p-4 space-y-4">
        {(() => {
          const doorEval =
            cabinet.doorCount > 0
              ? [
                  evaluateDoorHingeCountAndWarnings(
                    cabinet,
                    'Door',
                    cabinet.width / Math.max(1, cabinet.doorCount),
                    cabinet.height,
                    [100, cabinet.height - 100],
                  ).entry,
                ]
              : [];
          const cabWarnings = [
            ...collectCabinetSafetyWarnings(cabinet, doorEval, []),
            ...validateColorMatchForJoining(run.cabinets, colors).filter(
              (w) => w.cabinetId === cabinet.id,
            ),
          ];
          if (cabWarnings.length === 0) return null;
          return (
            <div className="p-2.5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50/80 dark:bg-amber-950/40 space-y-1">
              {cabWarnings.slice(0, 3).map((w) => (
                <div
                  key={w.id}
                  className="flex items-start gap-1.5 text-[11px] text-amber-900 dark:text-amber-200"
                >
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-amber-600" />
                  <span>{w.message}</span>
                </div>
              ))}
            </div>
          );
        })()}
        {tab === 'dims' && (
          <>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-1">
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Carcass Size (Excl. Kickplate &amp; Top Filler)
                </span>
                <span className="text-[10px] font-mono tabular-nums text-zinc-500">
                  {formatDimValue(cabinet.height, unit)} + {formatDimValue(fp.kickplateHeight, unit)} + {formatDimValue(activeTopFillerH, unit)} = {formatDim(overallCabHeight, unit)}
                </span>
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                    Width ({unit})
                  </label>
                  <DimensionInput
                    valueMm={cabinet.width}
                    unit={unit}
                    minMm={50}
                    maxMm={10000}
                    onChangeMm={(v) => patch({ width: v })}
                    className="w-full min-h-[42px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                    Carcass H ({unit})
                  </label>
                  <DimensionInput
                    valueMm={cabinet.height}
                    unit={unit}
                    minMm={50}
                    maxMm={5000}
                    onChangeMm={(v) => patch({ height: v })}
                    className="w-full min-h-[42px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                    {cabinet.type === 'corner' || cabinet.type === 'grocery_corner'
                      ? `Wing D (${unit})`
                      : `Depth (${unit})`}
                  </label>
                  <DimensionInput
                    valueMm={cabinet.depth}
                    unit={unit}
                    minMm={50}
                    maxMm={3000}
                    onChangeMm={(v) => patch({ depth: v })}
                    className="w-full min-h-[42px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>

              {/* Direct Kickplate Size Quick Controls alongside Carcass Size */}
              <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 grid grid-cols-3 gap-2 items-end">
                <button
                  type="button"
                  onClick={() =>
                    patch({
                      kickplate: { ...cabinet.kickplate, enabled: !cabinet.kickplate.enabled },
                    })
                  }
                  className={`h-9 px-2 rounded-lg border text-[11px] font-medium cursor-pointer ${
                    cabinet.kickplate.enabled
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                  }`}
                >
                  Kickplate: {cabinet.kickplate.enabled ? 'On' : 'Off'}
                </button>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-0.5">
                    Kick H ({unit})
                  </label>
                  <DimensionInput
                    valueMm={cabinet.kickplate.height}
                    unit={unit}
                    minMm={10}
                    maxMm={1000}
                    onChangeMm={(v) =>
                      patch({
                        kickplate: { ...cabinet.kickplate, enabled: true, height: v },
                      })
                    }
                    className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-0.5">
                    Setback ({unit})
                  </label>
                  <DimensionInput
                    valueMm={cabinet.kickplate.setback}
                    unit={unit}
                    minMm={0}
                    maxMm={500}
                    onChangeMm={(v) =>
                      patch({
                        kickplate: { ...cabinet.kickplate, setback: v },
                      })
                    }
                    className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                  />
                </div>
              </div>
            </div>

            {cabinet.type === 'island' && (
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                    Kitchen Island Size Preset
                  </span>
                  <span className="text-[10px] font-mono text-zinc-500">Quartz / Granite only</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  {(
                    [
                      ['600', '600mm', 600, 0],
                      ['900', '900mm', 900, 280],
                      ['custom', 'Custom', cabinet.depth, cabinet.worktop?.overhangBack ?? 200],
                    ] as const
                  ).map(([preset, label, targetDepth, targetBack]) => {
                    const active = (cabinet.islandSizePreset ?? '900') === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          patch({
                            islandSizePreset: preset,
                            ...(preset !== 'custom' ? { depth: targetDepth } : {}),
                            worktop: cabinet.worktop
                              ? {
                                  ...cabinet.worktop,
                                  material:
                                    cabinet.worktop.material === 'formica'
                                      ? 'quartz'
                                      : cabinet.worktop.material,
                                  overhangBack: preset === 'custom' ? cabinet.worktop.overhangBack : targetBack,
                                }
                              : cabinet.worktop,
                          })
                        }
                        className={`h-9 rounded-lg border text-xs font-medium cursor-pointer ${
                          active
                            ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                            : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {cabinet.type === 'grocery_corner' && (
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                    Grocery Corner ({formatDimsPair(cabinet.width, cabinet.cornerReturnLength ?? 900, unit)})
                  </span>
                  <span className="font-mono text-zinc-500">
                    Front ≈{' '}
                    {formatDim(
                      Math.round(
                        Math.hypot(
                          Math.max(180, cabinet.width - cabinet.depth),
                          Math.max(180, (cabinet.cornerReturnLength ?? 900) - cabinet.depth),
                        ),
                      ),
                      unit,
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">
                      Return Length ({unit})
                    </label>
                    <DimensionInput
                      valueMm={cabinet.cornerReturnLength ?? 900}
                      unit={unit}
                      minMm={200}
                      maxMm={5000}
                      onChangeMm={(v) => patch({ cornerReturnLength: v })}
                      className="w-full h-10 px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">
                      Door Hinge Side
                    </label>
                    <select
                      value={cabinet.hingeSide === 'right' ? 'right' : 'left'}
                      onChange={(e) => patch({ hingeSide: e.target.value as HingeSide })}
                      className="w-full h-10 px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                    >
                      <option value="left">Left Hinged</option>
                      <option value="right">Right Hinged</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {cabinet.type === 'desk' && (
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Desk Drawer Pedestal
                </span>
                <select
                  value={cabinet.deskPedestalSide ?? 'right'}
                  onChange={(e) =>
                    patch({ deskPedestalSide: e.target.value as CabinetSpec['deskPedestalSide'] })
                  }
                  className="h-9 px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                >
                  <option value="right">Right Side Pedestal</option>
                  <option value="left">Left Side Pedestal</option>
                  <option value="none">No Pedestal (Open Table)</option>
                </select>
              </div>
            )}

            {cabinet.type === 'corner' && (
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-zinc-800 dark:text-zinc-200">
                    L-Corner Footprint
                  </span>
                  <span className="font-mono text-zinc-500">
                    Openings{' '}
                    {formatDimsPair(
                      Math.max(150, (cabinet.cornerReturnLength ?? 900) - cabinet.depth),
                      Math.max(150, cabinet.width - cabinet.depth),
                      unit,
                    )}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">
                      Return Length ({unit})
                    </label>
                    <DimensionInput
                      valueMm={cabinet.cornerReturnLength ?? 900}
                      unit={unit}
                      minMm={200}
                      maxMm={5000}
                      onChangeMm={(v) => patch({ cornerReturnLength: v })}
                      className="w-full h-10 px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">
                      Handle & Opens 1st
                    </label>
                    <select
                      value={cabinet.cornerLeadDoor ?? 'left'}
                      onChange={(e) => {
                        const lead = e.target.value as 'left' | 'right';
                        const L = cabinet.cornerReturnLength ?? 900;
                        const W = cabinet.width;
                        const D = cabinet.depth;
                        const td = cabinet.materials.doorThickness;
                        const gap = cabinet.doorGap ?? 2;
                        const w1 = lead === 'left' ? L - D - 2 * gap : Math.max(140, L - D - td - 2 * gap);
                        const w2 = lead === 'right' ? W - D - 2 * gap : Math.max(140, W - D - td - 2 * gap);
                        patch({
                          cornerLeadDoor: lead,
                          doorWidthMode: 'custom',
                          customDoorWidths: [Math.round(w1), Math.round(w2)],
                        });
                      }}
                      className="w-full h-10 px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                    >
                      <option value="left">Left Door (Has Handle)</option>
                      <option value="right">Right Door (Has Handle)</option>
                    </select>
                  </div>
                </div>
              </div>
            )}

            {cabinet.type === 'blind_corner' && (
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2.5">
                <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Straight Blind Corner (Non-Turning Wall Run)
                </div>
                <p className="text-[11px] text-zinc-500">
                  Sits flat on one wall without turning 90°, keeping room for a stove hob or washing machine beside the corner.
                </p>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">Blind Side</label>
                    <select
                      value={cabinet.blindSide ?? 'left'}
                      onChange={(e) => patch({ blindSide: e.target.value as 'left' | 'right' })}
                      className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                    >
                      <option value="left">Blind Left (Access Right)</option>
                      <option value="right">Blind Right (Access Left)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">
                      Blank Panel ({unit})
                    </label>
                    <DimensionInput
                      valueMm={cabinet.blindPanelWidth ?? 450}
                      unit={unit}
                      minMm={150}
                      maxMm={700}
                      onChangeMm={(v) => patch({ blindPanelWidth: v })}
                      className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>
            )}

            {cabinet.type === 'fridge_opening' && (
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2.5">
                <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Fridge Opening &amp; Top Bridging Box
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      ['single', 'Single Fridge (780mm)', 780],
                      ['double', 'Double Door (980mm)', 980],
                    ] as const
                  ).map(([modeVal, lbl, recW]) => (
                    <button
                      key={modeVal}
                      type="button"
                      onClick={() => patch({ fridgeMode: modeVal, width: recW })}
                      className={`h-9 px-2 rounded-xl border text-[11px] font-medium cursor-pointer ${
                        (cabinet.fridgeMode ?? 'single') === modeVal
                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                      }`}
                    >
                      {lbl}
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2 items-center">
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cabinet.fridgeTopBox ?? true}
                      onChange={(e) => patch({ fridgeTopBox: e.target.checked })}
                      className="accent-amber-600 w-4 h-4"
                    />
                    <span>Top Bridging Cupboard</span>
                  </label>
                  {(cabinet.fridgeTopBox ?? true) && (
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-0.5">
                        Top Box H ({unit})
                      </label>
                      <DimensionInput
                        valueMm={cabinet.fridgeTopBoxHeight ?? 360}
                        unit={unit}
                        minMm={200}
                        maxMm={800}
                        onChangeMm={(v) => patch({ fridgeTopBoxHeight: v })}
                        className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                      />
                    </div>
                  )}
                </div>
              </div>
            )}

            {(cabinet.type === 'wine_wood' || cabinet.type === 'wine_steel') && (
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2">
                <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  {cabinet.type === 'wine_steel' ? 'Steel Wire Wine Rack Grid' : 'Solid Wood Wine Pigeonholes'}
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">Rows</label>
                    <NumberInput
                      value={cabinet.wineRackRows ?? 5}
                      min={2}
                      max={10}
                      decimals={0}
                      onChange={(v) => patch({ wineRackRows: Math.round(v) })}
                      className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">Columns</label>
                    <NumberInput
                      value={cabinet.wineRackCols ?? 3}
                      min={1}
                      max={8}
                      decimals={0}
                      onChange={(v) => patch({ wineRackCols: Math.round(v) })}
                      className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>
            )}

            {(cabinet.type === 'bin' || cabinet.type === 'spice_rack') && (
              <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 flex items-center justify-between gap-3">
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  {cabinet.type === 'bin' ? 'Pull-Out Waste Bins' : 'Pull-Up Spice Rack Tiers'}
                </span>
                <select
                  value={cabinet.type === 'bin' ? (cabinet.binCount ?? 2) : (cabinet.spiceTierCount ?? 3)}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    patch(cabinet.type === 'bin' ? { binCount: n } : { spiceTierCount: n });
                  }}
                  className="h-9 px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                >
                  {cabinet.type === 'bin' ? (
                    <>
                      <option value={1}>1 Large Bin</option>
                      <option value={2}>2 Recycling Bins</option>
                    </>
                  ) : (
                    <>
                      <option value={2}>2 Wire Baskets</option>
                      <option value={3}>3 Wire Baskets</option>
                    </>
                  )}
                </select>
              </div>
            )}

            {(cabinet.type === 'microwave' ||
              cabinet.type === 'extractor_top' ||
              cabinet.type === 'washing_machine' ||
              cabinet.type === 'fridge_opening' ||
              cabinet.type === 'oven_hob') && (() => {
              const kindMap: Record<string, ApplianceKind> = {
                microwave: 'microwave',
                extractor_top: 'extractor',
                washing_machine: 'washing_machine',
                fridge_opening: cabinet.fridgeMode === 'double' ? 'fridge_double' : 'fridge_single',
                oven_hob: 'oven_hob',
              };
              const defKind = cabinet.appliance?.kind ?? kindMap[cabinet.type] ?? 'none';
              const appEnabled = Boolean(cabinet.appliance?.enabled);
              return (
                <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        3D Appliance Model ({defKind.replace('_', ' & ')})
                      </div>
                      <div className="text-[10px] text-zinc-500">
                        Toggle appliance preview inside the cabinet cutout
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        patch({
                          appliance: {
                            ...(cabinet.appliance ?? { kind: defKind, enabled: false }),
                            kind: defKind,
                            enabled: !appEnabled,
                          },
                        })
                      }
                      className={`h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer ${
                        appEnabled
                          ? 'bg-amber-600 border-amber-600 text-white'
                          : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                      }`}
                    >
                      {appEnabled ? 'Appliance On' : 'Appliance Off'}
                    </button>
                  </div>
                  {cabinet.type === 'microwave' && (
                    <div className="grid grid-cols-2 gap-2 items-center">
                      <span className="text-[11px] text-zinc-500">
                        Microwave Recess H ({unit})
                      </span>
                      <DimensionInput
                        valueMm={cabinet.microwaveRecessHeight ?? cabinet.appliance?.recessHeightMm ?? 380}
                        unit={unit}
                        minMm={250}
                        maxMm={550}
                        onChangeMm={(v) =>
                          patch({
                            microwaveRecessHeight: v,
                            appliance: {
                              ...(cabinet.appliance ?? { kind: 'microwave', enabled: appEnabled }),
                              recessHeightMm: v,
                            },
                          })
                        }
                        className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                      />
                    </div>
                  )}
                </div>
              );
            })()}

            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  Position &amp; Rotation (All Axis)
                </span>
                <span className="text-[10px] font-mono text-zinc-500">
                  {Math.round(cabinet.rotationY ?? 0)}°
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                    Left – Right X ({unit})
                  </label>
                  <DimensionInput
                    valueMm={cabinet.x}
                    unit={unit}
                    minMm={-5000}
                    maxMm={30000}
                    onChangeMm={(v) => patch({ x: v })}
                    className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                    Front – Back Z ({unit})
                  </label>
                  <DimensionInput
                    valueMm={cabinet.z ?? cabinet.islandZ ?? 0}
                    unit={unit}
                    minMm={-5000}
                    maxMm={20000}
                    onChangeMm={(v) =>
                      patch({
                        z: v,
                        ...(cabinet.type === 'island' ? { islandZ: v } : {}),
                      })
                    }
                    className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                    Up – Down Elev. Y ({unit})
                  </label>
                  <DimensionInput
                    valueMm={cabinet.elevation}
                    unit={unit}
                    minMm={0}
                    maxMm={10000}
                    onChangeMm={(v) => patch({ elevation: v })}
                    className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                    Rotation Angle (°)
                  </label>
                  <NumberInput
                    value={cabinet.rotationY ?? 0}
                    min={-360}
                    max={360}
                    decimals={0}
                    onChange={(v) => patch({ rotationY: ((v % 360) + 360) % 360 })}
                    className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono tabular-nums"
                  />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {[0, 90, 180, 270].map((deg) => (
                  <button
                    key={deg}
                    type="button"
                    onClick={() => patch({ rotationY: deg })}
                    className={`px-2.5 py-1 rounded-lg border text-[11px] font-mono cursor-pointer ${
                      Math.round((((cabinet.rotationY ?? 0) % 360) + 360) % 360) === deg
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {deg}°
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() =>
                    patch({ rotationY: (((cabinet.rotationY ?? 0) - 15) % 360 + 360) % 360 })
                  }
                  className="px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[11px] font-mono cursor-pointer"
                >
                  -15°
                </button>
                <button
                  type="button"
                  onClick={() =>
                    patch({ rotationY: (((cabinet.rotationY ?? 0) + 15) % 360 + 360) % 360 })
                  }
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-[11px] font-mono cursor-pointer"
                >
                  <RotateCw className="w-3 h-3" />
                  +15°
                </button>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">
                Snap Position
              </span>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => onSnapToWall(cabinet.id, 'left')}
                  className="min-h-[42px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <AlignHorizontalJustifyStart className="w-3.5 h-3.5" />
                  <span>Left Wall</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSnapToNeighbour(cabinet.id)}
                  className="min-h-[42px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Magnet className="w-3.5 h-3.5 text-teal-600" />
                  <span>Neighbour</span>
                </button>
                <button
                  type="button"
                  onClick={() => onSnapToWall(cabinet.id, 'right')}
                  className="min-h-[42px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 text-xs font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <span>Right Wall</span>
                </button>
              </div>
            </div>

            {/* Added End Gables */}
            {(() => {
              const gableT = cabinet.materials.gableThickness ?? cabinet.materials.carcassThickness;
              const gableEdgT =
                cabinet.materials.gableEdgingThickness ?? cabinet.materials.edgingThickness;
              const tb = cabinet.materials.backThickness;
              const { boxDepth } = getIslandBoxZSpan(cabinet);
              const carcassD = boxDepth;
              const endGableDepthMm =
                cabinet.type === 'island'
                  ? boxDepth +
                    (cabinet.doorMount === 'overlay' &&
                    (cabinet.doorCount > 0 || cabinet.drawersExternal)
                      ? cabinet.materials.doorThickness
                      : 0)
                  : Math.round(
                      (tb + carcassD + gableEdgT + cabinet.materials.doorThickness + 5.6) * 10,
                    ) / 10;

              return (
                <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      Added End Gables ({gableT}mm · {gableEdgT}mm Edge)
                    </span>
                    <span className="text-[10px] font-mono text-zinc-500">
                      Depth {formatDim(endGableDepthMm, unit)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={leftAgainstWall && !cabinet.leftExposedGable?.enabled}
                      onClick={() =>
                        patch({
                          leftExposedGable: {
                            enabled: !(cabinet.leftExposedGable?.enabled ?? false),
                          },
                        })
                      }
                      className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-left cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        cabinet.leftExposedGable?.enabled
                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                          : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-medium">
                        <span>Left End</span>
                        <span>{cabinet.leftExposedGable?.enabled ? 'Gable On' : 'Off'}</span>
                      </div>
                      <div
                        className={`text-[10px] mt-0.5 ${
                          cabinet.leftExposedGable?.enabled
                            ? 'text-zinc-300 dark:text-zinc-900/80'
                            : 'text-zinc-500'
                        }`}
                      >
                        {leftAgainstWall ? 'Directly in wall' : 'Exposed end'}
                      </div>
                    </button>

                    <button
                      type="button"
                      disabled={rightAgainstWall && !cabinet.rightExposedGable?.enabled}
                      onClick={() =>
                        patch({
                          rightExposedGable: {
                            enabled: !(cabinet.rightExposedGable?.enabled ?? false),
                          },
                        })
                      }
                      className={`min-h-[44px] px-2.5 py-2 rounded-xl border text-left cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                        cabinet.rightExposedGable?.enabled
                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                          : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-800/40'
                      }`}
                    >
                      <div className="flex items-center justify-between text-xs font-medium">
                        <span>Right End</span>
                        <span>{cabinet.rightExposedGable?.enabled ? 'Gable On' : 'Off'}</span>
                      </div>
                      <div
                        className={`text-[10px] mt-0.5 ${
                          cabinet.rightExposedGable?.enabled
                            ? 'text-zinc-300 dark:text-zinc-900/80'
                            : 'text-zinc-500'
                        }`}
                      >
                        {rightAgainstWall ? 'Directly in wall' : 'Exposed end'}
                      </div>
                    </button>
                  </div>

                  {(cabinet.leftExposedGable?.enabled || cabinet.rightExposedGable?.enabled) && (
                    <div className="space-y-2 p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40">
                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => patch({ exposedGableMatchDoor: true })}
                          className={`h-9 rounded-lg border text-[11px] font-medium cursor-pointer ${
                            matchDoorGable
                              ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                              : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                          }`}
                        >
                          Match Door Colour
                        </button>
                        <button
                          type="button"
                          onClick={() => patch({ exposedGableMatchDoor: false })}
                          className={`h-9 rounded-lg border text-[11px] font-medium cursor-pointer ${
                            !matchDoorGable
                              ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                              : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                          }`}
                        >
                          Custom Colour
                        </button>
                      </div>
                      <button
                        type="button"
                        onClick={() => onOpenColorPicker('gableColorId')}
                        className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-amber-500 flex items-center gap-2.5 text-left cursor-pointer"
                      >
                        <span
                          className="w-5 h-5 rounded-md border border-black/15 shrink-0"
                          style={{ backgroundColor: gableCol?.hex ?? '#C4A47C' }}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[10px] text-zinc-500">
                            Gable Colour ({matchDoorGable ? 'Matches Doors' : 'Custom'})
                          </div>
                          <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                            {gableCol?.name ?? 'Select Colour'}
                          </div>
                        </div>
                        <Palette className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                      </button>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onOpenColorPicker('gableEdgingColorId')}
                          className="flex-1 min-w-0 min-h-[40px] px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-amber-500 flex items-center gap-2.5 text-left cursor-pointer"
                        >
                          <span
                            className="w-5 h-5 rounded-md border border-black/15 shrink-0"
                            style={{ backgroundColor: gableEdgingCol?.hex ?? '#C4A47C' }}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="text-[10px] text-zinc-500">
                              Gable Edging Colour (
                              {hasCustomGableEdgingColor
                                ? 'Custom'
                                : matchDoorGable
                                  ? 'Auto · Matches Edging'
                                  : 'Auto · Matches Gable'}
                              )
                            </div>
                            <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                              {gableEdgingCol?.name ?? 'Select Colour'}
                            </div>
                          </div>
                          <Palette className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                        </button>
                        {hasCustomGableEdgingColor && (
                          <button
                            type="button"
                            onClick={() => patchMat({ gableEdgingColorId: undefined })}
                            className="min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-amber-500 text-[11px] font-medium text-zinc-600 dark:text-zinc-300 cursor-pointer shrink-0"
                            title="Reset gable edging back to automatic colour"
                          >
                            Auto
                          </button>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[10px] text-zinc-500 pt-0.5">
                        <span>
                          Masonite ({tb}) + Carcass ({carcassD}) + Edge ({gableEdgT}) + Door (
                          {cabinet.materials.doorThickness}) + 5.6mm wall scribe ={' '}
                          <strong className="font-mono text-zinc-700 dark:text-zinc-200">
                            {formatDim(endGableDepthMm, unit)}
                          </strong>
                        </span>
                        <button
                          type="button"
                          onClick={() => setTab('materials')}
                          className="text-amber-600 dark:text-amber-400 font-medium shrink-0 hover:underline cursor-pointer"
                        >
                          Board &amp; Edging
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </>
        )}

        {tab === 'interior' && (
          <>
            {(() => {
              const tc = cabinet.materials.carcassThickness;
              const tb = cabinet.materials.backThickness;
              const ts = cabinet.materials.shelfThickness;
              const divCount = Math.max(0, Math.min(3, cabinet.dividers));
              const { boxDepth } = getIslandBoxZSpan(cabinet);
              const backResolved = resolveBackConstructionForMethod({
                ...cabinet,
                depth: boxDepth,
              });
              const usableInnerDepth = backResolved.usableInnerDepth;
              const td = cabinet.materials.doorThickness;
              const hasInsetFront =
                cabinet.doorMount === 'inset' &&
                (cabinet.doorCount > 0 || (cabinet.drawerCount > 0 && cabinet.drawersExternal));
              const maxInternalFrontDepth = Math.max(
                80,
                usableInnerDepth - (hasInsetFront ? td + 2 : 0),
              );
              const defaultShelfDepth = Math.max(
                80,
                Math.min(maxInternalFrontDepth, usableInnerDepth - 18),
              );
              const activeShelfDepth = Math.min(
                maxInternalFrontDepth,
                Math.max(80, cabinet.shelfDepth ?? defaultShelfDepth),
              );

              const innerW = bayLayout.innerW;
              const innerH = Math.max(40, cabinet.height - 2 * tc);
              const fullInnerShelfW = Math.max(80, innerW - 2);
              const usableSpan = Math.max(120, innerW - divCount * tc);
              const minBay = 110;
              const maxFirst = Math.max(minBay, usableSpan - divCount * minBay);
              const maxRest =
                divCount > 0 ? Math.max(minBay, Math.floor((usableSpan - minBay) / divCount)) : maxFirst;
              const minBayShelfW = Math.max(60, minBay - 2);
              const maxLeftShelfW = Math.max(minBayShelfW, maxFirst - 2);
              const maxRightShelfW = Math.max(minBayShelfW, maxRest - 2);
              const leftBayW = Math.round(bayLayout.bayWidths[0] ?? 300);
              const rightBayW = Math.round(
                bayLayout.bayWidths[bayLayout.bayWidths.length - 1] ?? 300,
              );
              const leftShelfW = Math.max(60, Math.round((bayLayout.bayWidths[0] ?? 300) - 2));
              const rightShelfW = Math.max(
                60,
                Math.round((bayLayout.bayWidths[bayLayout.bayWidths.length - 1] ?? 300) - 2),
              );

              const hasSuitcase =
                cabinet.type === 'wardrobe' &&
                cabinet.suitcaseBox.enabled &&
                cabinet.suitcaseBox.height > 120;
              const suitcaseH = hasSuitcase
                ? Math.min(cabinet.height - 400, cabinet.suitcaseBox.height)
                : 0;
              const mainBoxH = cabinet.height - suitcaseH;
              const drwCnt = Math.max(0, Math.min(6, cabinet.drawerCount));
              const doorCnt = Math.max(0, Math.min(6, cabinet.doorCount));
              const drawerHList = Array.from(
                { length: drwCnt },
                (_, i) => cabinet.drawerHeights[i] ?? 180,
              );
              const rawDrawerSum = drawerHList.reduce((a, b) => a + b, 0);
              const maxExtBudget =
                doorCnt === 0
                  ? cabinet.height
                  : Math.max(120, (hasSuitcase ? mainBoxH : cabinet.height) - 180);
              const extScale =
                drwCnt > 0 &&
                cabinet.drawersExternal &&
                (doorCnt === 0 || rawDrawerSum > maxExtBudget)
                  ? maxExtBudget / Math.max(100, rawDrawerSum)
                  : 1;
              const externalDrawerReserveH =
                drwCnt > 0 && cabinet.drawersExternal
                  ? drawerHList.reduce((acc, h) => acc + h * extScale, 0)
                  : 0;

              const maxInnerH = Math.max(200, cabinet.height - 2 * tc);
              const maxInnerD = Math.max(80, maxInternalFrontDepth);
              const maxShelfY = Math.max(
                80,
                Math.round((hasSuitcase ? mainBoxH : cabinet.height) - 2 * tc - ts),
              );
              const maxDividerH = Math.max(
                100,
                Math.round((hasSuitcase ? mainBoxH - tc * 1.5 : innerH) - externalDrawerReserveH),
              );

              const customList = cabinet.customShelves ?? [];
              const fullCustomShelves = customList.filter((s) => s.bay === 'full');
              const topFullShelf =
                fullCustomShelves.length > 0
                  ? fullCustomShelves.reduce((best, s) => (s.y > best.y ? s : best))
                  : null;
              const lowestFullLocalY =
                fullCustomShelves.length > 0
                  ? Math.min(...fullCustomShelves.map((s) => s.y)) - externalDrawerReserveH
                  : Infinity;

              const effectiveDivH =
                cabinet.dividerHeightMode === 'custom' && cabinet.dividerHeight !== undefined
                  ? Math.max(80, Math.min(maxDividerH, cabinet.dividerHeight))
                  : lowestFullLocalY < maxDividerH && lowestFullLocalY > 100
                    ? Math.max(80, lowestFullLocalY)
                    : maxDividerH;

              const setDividers = (rawDivs: number) => {
                const nextDivs = Math.max(0, Math.min(3, Math.round(rawDivs)));
                if (divCount === 0 && nextDivs > 0 && cabinet.shelfWidth !== undefined) {
                  const nextUsable = Math.max(120, innerW - nextDivs * tc);
                  const nextMaxFirst = Math.max(minBay, nextUsable - nextDivs * minBay);
                  const snappedFirst = Math.max(
                    minBay,
                    Math.min(nextMaxFirst, Math.round(cabinet.shelfWidth) + 2),
                  );
                  patch({
                    dividers: nextDivs,
                    dividerOffsetMm: snappedFirst,
                    shelfWidth: undefined,
                  });
                } else {
                  patch({ dividers: nextDivs });
                }
              };

              const applyBayShelfWidth = (side: 'left' | 'right', targetShelfW: number) => {
                if (divCount <= 0) {
                  const clamped = Math.max(80, Math.min(fullInnerShelfW, Math.round(targetShelfW)));
                  patch({
                    shelfWidth: clamped,
                    customShelves: customList.map((cs) =>
                      cs.bay === 'full' ? cs : { ...cs, width: undefined },
                    ),
                  });
                  return;
                }
                if (side === 'left') {
                  const nextFirstBay = Math.max(
                    minBay,
                    Math.min(maxFirst, Math.round(targetShelfW) + 2),
                  );
                  patch({
                    dividerOffsetMm: nextFirstBay,
                    customShelves: customList.map((cs) =>
                      cs.bay === 'full' ? cs : { ...cs, width: undefined },
                    ),
                  });
                } else {
                  const clampedRestBay = Math.max(
                    minBay,
                    Math.min(maxRest, Math.round(targetShelfW) + 2),
                  );
                  const nextFirstBay = Math.max(
                    minBay,
                    Math.min(maxFirst, Math.round(usableSpan - divCount * clampedRestBay)),
                  );
                  patch({
                    dividerOffsetMm: nextFirstBay,
                    customShelves: customList.map((cs) =>
                      cs.bay === 'full' ? cs : { ...cs, width: undefined },
                    ),
                  });
                }
              };

              const updateDividerHeightMagnetic = (rawDivH: number) => {
                const maxConnDivH = topFullShelf
                  ? Math.max(80, maxShelfY - Math.round(externalDrawerReserveH))
                  : maxDividerH;
                const clampedDivH = Math.max(80, Math.min(maxConnDivH, Math.round(rawDivH)));
                if (topFullShelf) {
                  const snappedY = Math.min(
                    maxShelfY,
                    Math.max(40, Math.round(externalDrawerReserveH + clampedDivH)),
                  );
                  patch({
                    dividerHeightMode: 'custom',
                    dividerHeight: clampedDivH,
                    customShelves: customList.map((item) =>
                      item.id === topFullShelf.id ? { ...item, y: snappedY } : item,
                    ),
                  });
                } else {
                  patch({
                    dividerHeightMode: 'custom',
                    dividerHeight: clampedDivH,
                  });
                }
              };

              const addCustomShelf = (bay: CustomShelfSpec['bay']) => {
                const count = customList.length;
                const defaultY =
                  bay === 'full' && divCount > 0
                    ? Math.min(
                        maxShelfY,
                        Math.max(150, Math.round(externalDrawerReserveH + effectiveDivH)),
                      )
                    : Math.min(
                        maxShelfY,
                        Math.max(150, Math.round(cabinet.height * (0.28 + ((count * 0.16) % 0.55)))),
                      );
                const next: CustomShelfSpec = {
                  id: `sh_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
                  bay,
                  y: defaultY,
                  depth: activeShelfDepth,
                };
                patch({ customShelves: [...customList, next] });
              };

              const updateCustomShelf = (id: string, pShelf: Partial<CustomShelfSpec>) => {
                const target = customList.find((item) => item.id === id);
                const updatedList = customList.map((item) =>
                  item.id === id ? { ...item, ...pShelf } : item,
                );
                if (
                  pShelf.y !== undefined &&
                  divCount > 0 &&
                  target &&
                  target.id === topFullShelf?.id &&
                  cabinet.dividerHeightMode === 'custom'
                ) {
                  const nextDivH = Math.max(
                    80,
                    Math.min(maxDividerH, Math.round(pShelf.y - externalDrawerReserveH)),
                  );
                  patch({
                    customShelves: updatedList,
                    dividerHeight: nextDivH,
                  });
                  return;
                }
                patch({ customShelves: updatedList });
              };

              const removeCustomShelf = (id: string) =>
                patch({
                  customShelves: customList.filter((item) => item.id !== id),
                });

              return (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Even Shelves ({cabinet.shelfCount})
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => patch({ shelfCount: Math.max(0, cabinet.shelfCount - 1) })}
                          className="min-h-[40px] w-10 rounded-xl border border-zinc-200 dark:border-zinc-700 font-bold cursor-pointer"
                        >
                          −
                        </button>
                        <NumberInput
                          value={cabinet.shelfCount}
                          min={0}
                          max={20}
                          decimals={0}
                          onChange={(v) => patch({ shelfCount: Math.round(v) })}
                          className="w-full min-w-0 h-[40px] text-center font-mono text-sm tabular-nums rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800"
                        />
                        <button
                          type="button"
                          onClick={() => patch({ shelfCount: Math.min(20, cabinet.shelfCount + 1) })}
                          className="min-h-[40px] w-10 rounded-xl border border-zinc-200 dark:border-zinc-700 font-bold cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Vertical Dividers ({cabinet.dividers})
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setDividers(cabinet.dividers - 1)}
                          className="min-h-[40px] w-10 rounded-xl border border-zinc-200 dark:border-zinc-700 font-bold cursor-pointer"
                        >
                          −
                        </button>
                        <NumberInput
                          value={cabinet.dividers}
                          min={0}
                          max={3}
                          decimals={0}
                          onChange={setDividers}
                          className="w-full min-w-0 h-[40px] text-center font-mono text-sm tabular-nums rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800"
                        />
                        <button
                          type="button"
                          onClick={() => setDividers(cabinet.dividers + 1)}
                          className="min-h-[40px] w-10 rounded-xl border border-zinc-200 dark:border-zinc-700 font-bold cursor-pointer"
                        >
                          +
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Even Shelves Width & Depth (only shown when Even Shelves > 0) */}
                  {cabinet.shelfCount > 0 && (
                    <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                          Even Shelves Width &amp; Depth
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500">
                          {divCount > 0
                            ? `L ${formatDimValue(leftShelfW, unit)} · R ${formatDimValue(rightShelfW, unit)}`
                            : `${formatDimValue(cabinet.shelfWidth ?? fullInnerShelfW, unit)} × ${formatDimValue(activeShelfDepth, unit)}`}
                        </span>
                      </div>

                      <div className={`grid gap-2 ${divCount > 0 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                        {divCount === 0 ? (
                          <div>
                            <div className="flex items-center justify-between mb-0.5">
                              <label className="text-[10px] text-zinc-500">
                                Width ({unit})
                              </label>
                              {cabinet.shelfWidth !== undefined && (
                                <button
                                  type="button"
                                  onClick={() => patch({ shelfWidth: undefined })}
                                  className="text-[10px] text-amber-600 dark:text-amber-400 cursor-pointer"
                                >
                                  Full
                                </button>
                              )}
                            </div>
                            <DimensionInput
                              valueMm={cabinet.shelfWidth ?? fullInnerShelfW}
                              unit={unit}
                              minMm={80}
                              maxMm={fullInnerShelfW}
                              onChangeMm={(v) => applyBayShelfWidth('left', v)}
                              className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                            />
                          </div>
                        ) : (
                          <>
                            <div>
                              <label className="block text-[10px] text-zinc-500 mb-0.5">
                                Left W ({unit})
                              </label>
                              <DimensionInput
                                valueMm={leftShelfW}
                                unit={unit}
                                minMm={minBayShelfW}
                                maxMm={maxLeftShelfW}
                                onChangeMm={(v) => applyBayShelfWidth('left', v)}
                                className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] text-zinc-500 mb-0.5">
                                Right W ({unit})
                              </label>
                              <DimensionInput
                                valueMm={rightShelfW}
                                unit={unit}
                                minMm={minBayShelfW}
                                maxMm={maxRightShelfW}
                                onChangeMm={(v) => applyBayShelfWidth('right', v)}
                                className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                              />
                            </div>
                          </>
                        )}

                        <div>
                          <div className="flex items-center justify-between mb-0.5">
                            <label className="text-[10px] text-zinc-500">
                              Depth ({unit})
                            </label>
                            {cabinet.shelfDepth !== undefined && (
                              <button
                                type="button"
                                onClick={() =>
                                  patch({
                                    shelfDepth: undefined,
                                    customShelves: customList.map((cs) => ({
                                      ...cs,
                                      depth: defaultShelfDepth,
                                    })),
                                  })
                                }
                                className="text-[10px] text-amber-600 dark:text-amber-400 cursor-pointer"
                              >
                                Auto
                              </button>
                            )}
                          </div>
                          <DimensionInput
                            valueMm={activeShelfDepth}
                            unit={unit}
                            minMm={80}
                            maxMm={maxInternalFrontDepth}
                            onChangeMm={(v) =>
                              patch({
                                shelfDepth: v,
                                customShelves: customList.map((cs) => ({ ...cs, depth: v })),
                              })
                            }
                            className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                          />
                        </div>
                      </div>
                    </div>
                  )}

                  {divCount > 0 && (
                    <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                          Divider Size &amp; Bay Split
                        </span>
                        <span className="text-[10px] font-mono text-zinc-500">
                          L {formatDimValue(leftBayW, unit)} · R {formatDimValue(rightBayW, unit)}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5">
                        <button
                          type="button"
                          onClick={() => patch({ dividerHeightMode: 'full' })}
                          className={`h-8 rounded-lg border text-[11px] font-medium cursor-pointer ${
                            (cabinet.dividerHeightMode ?? 'full') === 'full'
                              ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                              : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                          }`}
                        >
                          Full Height Divider
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            updateDividerHeightMagnetic(
                              cabinet.dividerHeight ??
                                (topFullShelf
                                  ? Math.max(80, Math.round(topFullShelf.y - externalDrawerReserveH))
                                  : Math.round(maxInnerH * 0.65)),
                            )
                          }
                          className={`h-8 rounded-lg border text-[11px] font-medium cursor-pointer ${
                            cabinet.dividerHeightMode === 'custom'
                              ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                              : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                          }`}
                        >
                          Custom Divider Height
                        </button>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {cabinet.dividerHeightMode === 'custom' && (
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-0.5">
                              Div H ({unit})
                            </label>
                            <DimensionInput
                              valueMm={cabinet.dividerHeight ?? Math.round(maxInnerH * 0.65)}
                              unit={unit}
                              minMm={80}
                              maxMm={maxDividerH}
                              onChangeMm={updateDividerHeightMagnetic}
                              className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                            />
                          </div>
                        )}
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-0.5">
                            Div Depth ({unit})
                          </label>
                          <DimensionInput
                            valueMm={cabinet.dividerDepth ?? maxInnerD}
                            unit={unit}
                            minMm={100}
                            maxMm={maxInnerD}
                            onChangeMm={(v) => patch({ dividerDepth: v })}
                            className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                          />
                        </div>
                        <div className={cabinet.dividerHeightMode === 'custom' ? '' : 'col-span-2'}>
                          <div className="flex items-center justify-between mb-0.5">
                            <label className="text-[10px] text-zinc-500">
                              Left Bay W ({unit})
                            </label>
                            {cabinet.dividerOffsetMm !== undefined && (
                              <button
                                type="button"
                                onClick={() => patch({ dividerOffsetMm: undefined })}
                                className="text-[10px] text-amber-600 dark:text-amber-400 cursor-pointer"
                              >
                                Equal
                              </button>
                            )}
                          </div>
                          <DimensionInput
                            valueMm={cabinet.dividerOffsetMm ?? leftBayW}
                            unit={unit}
                            minMm={minBay}
                            maxMm={maxFirst}
                            onChangeMm={(v) => patch({ dividerOffsetMm: v })}
                            className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                          />
                        </div>
                      </div>
                      {topFullShelf && (
                        <p className="text-[10px] text-zinc-500 flex items-center gap-1">
                          <Magnet className="w-3 h-3 text-amber-600 shrink-0" />
                          <span>
                            Top Full Shelf magnetically connects to the divider top when Divider Height changes.
                          </span>
                        </p>
                      )}
                    </div>
                  )}

                  {/* Shelves: Height, Width & Depth per shelf */}
                  <div className="p-3 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <div>
                        <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                          Shelves (Height, Width &amp; Depth)
                        </span>
                        {!drawerOnly && (
                          <p className="text-[10px] text-zinc-500">
                            {hingeCountPerDoor} hinges/door auto-shift clear of all shelf positions
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      <button
                        type="button"
                        onClick={() => addCustomShelf('full')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-[11px] font-medium cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Full Shelf</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => addCustomShelf('left')}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-medium cursor-pointer"
                      >
                        <Plus className="w-3 h-3" />
                        <span>Left Shelf</span>
                      </button>
                      {divCount > 0 && (
                        <button
                          type="button"
                          onClick={() => addCustomShelf('right')}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-medium cursor-pointer"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Right Shelf</span>
                        </button>
                      )}
                    </div>

                    {customList.length > 0 && (
                      <div className="space-y-2">
                        {customList.map((sh, idx) => {
                          const isFullBay = sh.bay === 'full';
                          const isRightBay =
                            divCount > 0 &&
                            (sh.bay === 'right' || (typeof sh.bay === 'number' && sh.bay > 0));
                          const isLeftBay =
                            divCount > 0 && !isFullBay && !isRightBay;
                          const displayShelfW = isFullBay
                            ? sh.width ?? fullInnerShelfW
                            : isLeftBay
                              ? leftShelfW
                              : isRightBay
                                ? rightShelfW
                                : sh.width ?? cabinet.shelfWidth ?? fullInnerShelfW;
                          const minW = isLeftBay || isRightBay ? minBayShelfW : 80;
                          const maxW = isLeftBay
                            ? maxLeftShelfW
                            : isRightBay
                              ? maxRightShelfW
                              : fullInnerShelfW;
                          const isConnectedToDivider =
                            divCount > 0 &&
                            isFullBay &&
                            sh.id === topFullShelf?.id &&
                            Math.abs(sh.y - (externalDrawerReserveH + effectiveDivH)) <= 2;

                          return (
                            <div
                              key={sh.id}
                              className="p-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 space-y-1.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <span className="text-[11px] font-semibold text-zinc-700 dark:text-zinc-200">
                                    Shelf #{idx + 1}
                                  </span>
                                  {isConnectedToDivider && (
                                    <span className="inline-flex items-center gap-0.5 text-[9px] font-medium text-amber-600 dark:text-amber-400">
                                      <Magnet className="w-2.5 h-2.5" />
                                      <span>Divider Top</span>
                                    </span>
                                  )}
                                </div>
                                <div className="flex items-center gap-1.5">
                                  <select
                                    value={String(sh.bay)}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      const bayVal: CustomShelfSpec['bay'] =
                                        raw === 'full' || raw === 'left' || raw === 'right'
                                          ? raw
                                          : Number(raw);
                                      updateCustomShelf(sh.id, { bay: bayVal, width: undefined });
                                    }}
                                    className="h-7 px-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-[11px]"
                                  >
                                    <option value="full">Full Width</option>
                                    <option value="left">Left of Divider</option>
                                    {divCount > 0 && <option value="right">Right of Divider</option>}
                                  </select>
                                  <button
                                    type="button"
                                    onClick={() => removeCustomShelf(sh.id)}
                                    className="p-1 text-red-500 hover:bg-red-50 dark:hover:bg-red-950/30 rounded cursor-pointer"
                                    title="Remove shelf"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </div>

                              <div className="grid grid-cols-3 gap-2 items-center">
                                <div>
                                  <label className="block text-[10px] text-zinc-500 mb-0.5">
                                    Height ({unit})
                                  </label>
                                  <DimensionInput
                                    valueMm={sh.y}
                                    unit={unit}
                                    minMm={40}
                                    maxMm={maxShelfY}
                                    onChangeMm={(v) => updateCustomShelf(sh.id, { y: v })}
                                    className="w-full h-8 px-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-zinc-500 mb-0.5">
                                    Width ({unit})
                                  </label>
                                  <DimensionInput
                                    valueMm={displayShelfW}
                                    unit={unit}
                                    minMm={minW}
                                    maxMm={maxW}
                                    onChangeMm={(v) => {
                                      if (isFullBay) {
                                        updateCustomShelf(sh.id, { width: v });
                                      } else if (isLeftBay) {
                                        applyBayShelfWidth('left', v);
                                      } else if (isRightBay) {
                                        applyBayShelfWidth('right', v);
                                      } else {
                                        applyBayShelfWidth('left', v);
                                      }
                                    }}
                                    className="w-full h-8 px-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                                  />
                                </div>
                                <div>
                                  <label className="block text-[10px] text-zinc-500 mb-0.5">
                                    Depth ({unit})
                                  </label>
                                  <DimensionInput
                                    valueMm={sh.depth ?? activeShelfDepth}
                                    unit={unit}
                                    minMm={80}
                                    maxMm={usableInnerDepth}
                                    onChangeMm={(v) => updateCustomShelf(sh.id, { depth: v })}
                                    className="w-full h-8 px-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                                  />
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </>
              );
            })()}

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => patch({ shelvesAdjustable: !cabinet.shelvesAdjustable })}
                className={`min-h-[42px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer ${
                  cabinet.shelvesAdjustable
                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                    : 'border-zinc-200 dark:border-zinc-700'
                }`}
              >
                <span>Adjustable Shelves</span>
                <span>{cabinet.shelvesAdjustable ? 'Pins' : 'Fixed'}</span>
              </button>
              <button
                type="button"
                onClick={() => patch({ hangingRail: !cabinet.hangingRail })}
                className={`min-h-[42px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer ${
                  cabinet.hangingRail
                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                    : 'border-zinc-200 dark:border-zinc-700'
                }`}
              >
                <span>Hanging Rail</span>
                <span>{cabinet.hangingRail ? 'Yes' : 'No'}</span>
              </button>
            </div>

            {cabinet.hangingRail && (
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Hanging Rail Height from Box Bottom ({unit})
                </label>
                <DimensionInput
                  valueMm={cabinet.hangingRailHeight}
                  unit={unit}
                  minMm={100}
                  maxMm={4000}
                  onChangeMm={(v) => patch({ hangingRailHeight: v })}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono tabular-nums"
                />
              </div>
            )}

            {renderDrawerControls()}

            {/* Wardrobe Suitcase Box */}
            {cabinet.type === 'wardrobe' && (
              <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                <button
                  type="button"
                  onClick={() => {
                    const nextEnabled = !cabinet.suitcaseBox.enabled;
                    patch({
                      suitcaseBox: {
                        ...cabinet.suitcaseBox,
                        enabled: nextEnabled,
                        height: cabinet.suitcaseBox.height > 0 ? cabinet.suitcaseBox.height : 400,
                        doorCount: Math.max(
                          0,
                          Math.min(2, cabinet.suitcaseBox.doorCount ?? Math.min(2, cabinet.doorCount)),
                        ),
                      },
                    });
                  }}
                  className={`w-full min-h-[42px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer ${
                    cabinet.suitcaseBox.enabled
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                      : 'border-zinc-200 dark:border-zinc-700'
                  }`}
                >
                  <span>Top Suitcase Box Compartment</span>
                  <span>{cabinet.suitcaseBox.enabled ? 'Enabled' : 'Off'}</span>
                </button>
                {cabinet.suitcaseBox.enabled && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">
                        Suitcase Height ({unit})
                      </label>
                      <DimensionInput
                        valueMm={cabinet.suitcaseBox.height}
                        unit={unit}
                        minMm={50}
                        maxMm={2000}
                        onChangeMm={(v) =>
                          patch({
                            suitcaseBox: {
                              ...cabinet.suitcaseBox,
                              height: v,
                            },
                          })
                        }
                        className="w-full h-10 px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">
                        Upper Doors (0–2)
                      </label>
                      <div className="grid grid-cols-3 gap-1.5">
                        {[0, 1, 2].map((cnt) => (
                          <button
                            key={cnt}
                            type="button"
                            onClick={() =>
                              patch({
                                suitcaseBox: {
                                  ...cabinet.suitcaseBox,
                                  doorCount: cnt,
                                },
                              })
                            }
                            className={`h-10 rounded-xl border text-xs font-mono font-semibold cursor-pointer ${
                              Math.min(2, Math.max(0, cabinet.suitcaseBox.doorCount)) === cnt
                                ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                                : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800'
                            }`}
                          >
                            {cnt === 0 ? 'None' : cnt}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Top Filler under Components (Size & Colour) */}
            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
              <button
                type="button"
                onClick={() =>
                  patch({
                    topFiller: { ...cabinet.topFiller, enabled: !cabinet.topFiller.enabled },
                  })
                }
                className={`w-full min-h-[40px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer ${
                  cabinet.topFiller.enabled
                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                    : 'border-zinc-200 dark:border-zinc-700'
                }`}
              >
                <span>Top Filler / Bulkhead</span>
                <span>{cabinet.topFiller.enabled ? `${formatDim(activeTopFillerH, unit)}` : 'Off'}</span>
              </button>

              {cabinet.topFiller.enabled && (
                <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-600 dark:text-zinc-300">
                      Ceiling Gap: <strong className="font-mono">{formatDim(autoTopGap, unit)}</strong>
                    </span>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cabinet.topFiller.autoHeight}
                        onChange={(e) =>
                          patch({
                            topFiller: { ...cabinet.topFiller, autoHeight: e.target.checked },
                          })
                        }
                        className="accent-amber-600"
                      />
                      <span>Auto to Ceiling</span>
                    </label>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    {!cabinet.topFiller.autoHeight && (
                      <div>
                        <label className="block text-[10px] text-zinc-500 mb-0.5">
                          Size H ({unit})
                        </label>
                        <DimensionInput
                          valueMm={cabinet.topFiller.manualHeight}
                          unit={unit}
                          minMm={10}
                          maxMm={2000}
                          onChangeMm={(v) =>
                            patch({
                              topFiller: { ...cabinet.topFiller, manualHeight: v },
                            })
                          }
                          className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-0.5">
                        Scribe (+{unit})
                      </label>
                      <DimensionInput
                        valueMm={cabinet.topFiller.scribeAllowance}
                        unit={unit}
                        minMm={0}
                        maxMm={200}
                        onChangeMm={(v) =>
                          patch({
                            topFiller: { ...cabinet.topFiller, scribeAllowance: v },
                          })
                        }
                        className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-0.5">
                        Setback ({unit})
                      </label>
                      <DimensionInput
                        valueMm={cabinet.topFiller.setback}
                        unit={unit}
                        minMm={0}
                        maxMm={500}
                        onChangeMm={(v) =>
                          patch({
                            topFiller: { ...cabinet.topFiller, setback: v },
                          })
                        }
                        className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          patch({
                            topFiller: { ...cabinet.topFiller, useDoorColor: true, colorId: undefined },
                          })
                        }
                        className={`h-8 rounded-lg border text-[11px] font-medium cursor-pointer ${
                          !cabinet.topFiller.colorId && cabinet.topFiller.useDoorColor
                            ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                            : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                        }`}
                      >
                        Match Doors
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          patch({
                            topFiller: { ...cabinet.topFiller, useDoorColor: false, colorId: undefined },
                          })
                        }
                        className={`h-8 rounded-lg border text-[11px] font-medium cursor-pointer ${
                          !cabinet.topFiller.colorId && !cabinet.topFiller.useDoorColor
                            ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                            : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                        }`}
                      >
                        Match Carcass
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenColorPicker('topFillerColorId')}
                      className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-amber-500 flex items-center gap-2.5 text-left cursor-pointer"
                    >
                      <span
                        className="w-5 h-5 rounded-md border border-black/15 shrink-0"
                        style={{ backgroundColor: topFillerCol?.hex ?? '#E5E0D5' }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] text-zinc-500">
                          Top Filler Colour ({cabinet.topFiller.colorId ? 'Custom' : cabinet.topFiller.useDoorColor ? 'Doors' : 'Carcass'})
                        </div>
                        <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {topFillerCol?.name ?? 'Select Colour'}
                        </div>
                      </div>
                      <Palette className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Structural Cleats */}
            {(() => {
              const cl = resolveCleatSpec(cabinet);
              const patchCleat = (cPatch: Partial<CleatSpec>) =>
                patch({ cleatConfig: { ...cl, ...cPatch } });

              return (
                <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                      Structural Cleats (Cupboards &amp; Wardrobes)
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => patchCleat({ visible: !cl.visible })}
                        className={`px-2 py-1 rounded-lg border text-[10px] font-medium cursor-pointer ${
                          cl.visible
                            ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                            : 'border-zinc-200 dark:border-zinc-700 text-zinc-500'
                        }`}
                        title="Hide or show cleats in 3D/2D without deleting them from cutting list"
                      >
                        {cl.visible ? 'Visible' : 'Hidden'}
                      </button>
                      <button
                        type="button"
                        onClick={() => patchCleat({ enabled: !cl.enabled })}
                        className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium cursor-pointer ${
                          cl.enabled
                            ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                            : 'border-zinc-200 dark:border-zinc-700 text-zinc-500'
                        }`}
                      >
                        {cl.enabled ? 'On' : 'Off'}
                      </button>
                    </div>
                  </div>

                  {cl.enabled && (
                    <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2.5">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-1">
                            Cleat Profile Preset
                          </label>
                          <select
                            value={cl.profile}
                            onChange={(e) => {
                              const pid = e.target.value as CleatProfilePreset;
                              const opt = CLEAT_PROFILE_OPTIONS.find((o) => o.id === pid);
                              if (opt && pid !== 'custom') {
                                patchCleat({
                                  profile: pid,
                                  material: opt.material,
                                  width: opt.widthMm,
                                  thickness:
                                    opt.material === 'melamine'
                                      ? cabinet.materials.carcassThickness
                                      : opt.thicknessMm,
                                });
                              } else {
                                patchCleat({ profile: pid });
                              }
                            }}
                            className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                          >
                            {CLEAT_PROFILE_OPTIONS.map((o) => (
                              <option key={o.id} value={o.id}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-1">Material</label>
                          <select
                            value={cl.material}
                            onChange={(e) =>
                              patchCleat({
                                profile: 'custom',
                                material: e.target.value as CleatMaterial,
                              })
                            }
                            className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                          >
                            <option value="timber">Structural Timber</option>
                            <option value="melamine">Matched Melamine</option>
                          </select>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] text-zinc-500 mb-1">
                          Wall Securing Surface
                        </label>
                        <div className="grid grid-cols-2 gap-1.5">
                          {(
                            [
                              ['brick_masonry', 'Brick Wall (8mm Fischer Plugs)'],
                              ['timber_frame', 'Timber Frame (4×60mm Screws)'],
                            ] as const
                          ).map(([sub, label]) => {
                            const active = (cl.wallSubstrate ?? 'brick_masonry') === sub;
                            return (
                              <button
                                key={sub}
                                type="button"
                                onClick={() => patchCleat({ wallSubstrate: sub })}
                                className={`h-8 px-2 rounded-lg border text-[11px] font-medium cursor-pointer transition-colors ${
                                  active
                                    ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                                    : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-zinc-600 dark:text-zinc-300'
                                }`}
                              >
                                {label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-0.5">
                            Section H (mm)
                          </label>
                          <NumberInput
                            value={cl.width}
                            min={35}
                            max={200}
                            decimals={0}
                            onChange={(v) => patchCleat({ profile: 'custom', width: v })}
                            className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-0.5">
                            Thick (mm)
                          </label>
                          <NumberInput
                            value={cl.thickness}
                            min={12}
                            max={75}
                            decimals={0}
                            onChange={(v) => patchCleat({ profile: 'custom', thickness: v })}
                            className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-0.5">
                            {cabinet.type === 'sink' ? 'Sink Rail (mm)' : 'Top Rail (mm)'}
                          </label>
                          <NumberInput
                            value={
                              cabinet.type === 'sink'
                                ? cl.sinkTopCleatWidth ?? 70
                                : cl.baseTopCleatWidth ?? 100
                            }
                            min={40}
                            max={200}
                            decimals={0}
                            onChange={(v) =>
                              patchCleat(
                                cabinet.type === 'sink'
                                  ? { sinkTopCleatWidth: v }
                                  : { baseTopCleatWidth: v },
                              )
                            }
                            className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={cl.rearTopCleat}
                            onChange={(e) => patchCleat({ rearTopCleat: e.target.checked })}
                            className="accent-amber-600"
                          />
                          <span>Rear Top Cleat</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={cl.rearBottomCleat}
                            onChange={(e) => patchCleat({ rearBottomCleat: e.target.checked })}
                            className="accent-amber-600"
                          />
                          <span>Rear Bottom Cleat</span>
                        </label>
                        <label className="flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={cl.fixedShelfCleats}
                            onChange={(e) => patchCleat({ fixedShelfCleats: e.target.checked })}
                            className="accent-amber-600"
                          />
                          <span>Fixed-Shelf Cleats</span>
                        </label>
                        {(cabinet.type === 'wardrobe' || cabinet.type === 'tall') && (
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={cl.wardrobeAntiRackCleat}
                              onChange={(e) =>
                                patchCleat({ wardrobeAntiRackCleat: e.target.checked })
                              }
                              className="accent-amber-600"
                            />
                            <span>Anti-Racking Brace</span>
                          </label>
                        )}
                      </div>
                      {cabinet.shelvesAdjustable && cl.fixedShelfCleats && (
                        <p className="text-[10px] text-zinc-500">
                          Adjustable shelves use 5mm pins — cleats are automatically omitted under adjustable shelves.
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })()}
          </>
        )}

        {tab === 'doors' && (
          <>
            {isDrawerCarcass && renderDrawerControls()}
            {drawerOnly ? (
              <div className="space-y-2">
                {cabinet.drawersExternal && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Front Gap ({unit})
                      </label>
                      <DimensionInput
                        valueMm={cabinet.doorGap ?? 2}
                        unit={unit}
                        minMm={1}
                        maxMm={50}
                        onChangeMm={(v) => patch({ doorGap: v })}
                        className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                        Drawer Front Mount
                      </label>
                      <select
                        value={cabinet.doorMount}
                        onChange={(e) => patch({ doorMount: e.target.value as DoorMount })}
                        className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                      >
                        <option value="overlay">Overlay</option>
                        <option value="inset">Inset</option>
                      </select>
                    </div>
                  </div>
                )}
                <p className="text-xs text-zinc-500">
                  {cabinet.drawersExternal
                    ? 'Drawer fronts: ' + cabinet.materials.doorThickness + 'mm board · ' + (cabinet.materials.doorEdgingThickness ?? 1) + 'mm edging'
                    : 'Internal drawer fronts: ' + cabinet.materials.carcassThickness + 'mm board'}
                  {' — change materials under Board & Edging.'}
                </p>
              </div>
            ) : (
              <>
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Door Material & Glazing Style
              </label>
              <select
                value={cabinet.doorStyle ?? 'solid_wood'}
                onChange={(e) => patch({ doorStyle: e.target.value as DoorStyle })}
                className="w-full min-h-[42px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-medium"
              >
                <option value="solid_wood">Solid Wood / Melamine Door</option>
                <option value="alu_tinted_glass">Modern Tinted Glass (Aluminium Frame)</option>
                <option value="wood_clear_glass">Wood Frame + Clear Glass</option>
                <option value="wood_tinted_glass">Wood Frame + Tinted Glass</option>
              </select>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Door Count (
                  {cabinet.type === 'grocery_corner'
                    ? '1'
                    : cabinet.type === 'wardrobe'
                      ? '1–2'
                      : '0–6'}
                  )
                </label>
                {cabinet.type === 'wardrobe' ? (
                  <div className="grid grid-cols-2 gap-1.5">
                    {[1, 2].map((cnt) => (
                      <button
                        key={cnt}
                        type="button"
                        onClick={() =>
                          patch({
                            doorCount: cnt,
                            hingeSide:
                              cnt === 1 && cabinet.hingeSide === 'pair'
                                ? 'left'
                                : cabinet.hingeSide,
                          })
                        }
                        className={`min-h-[40px] rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                          cabinet.doorCount === cnt
                            ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                            : 'border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800'
                        }`}
                      >
                        {cnt} {cnt === 1 ? 'Door' : 'Doors'}
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={cabinet.type === 'grocery_corner'}
                      onClick={() => {
                        const next = Math.max(0, cabinet.doorCount - 1);
                        patch({
                          doorCount: next,
                          hingeSide:
                            next <= 1 && cabinet.hingeSide === 'pair' ? 'left' : cabinet.hingeSide,
                        });
                      }}
                      className="min-h-[40px] w-10 rounded-xl border border-zinc-200 dark:border-zinc-700 font-bold cursor-pointer disabled:opacity-40"
                    >
                      −
                    </button>
                    <span className="flex-1 text-center font-mono text-sm tabular-nums">
                      {cabinet.doorCount}
                    </span>
                    <button
                      type="button"
                      disabled={cabinet.type === 'grocery_corner'}
                      onClick={() => patch({ doorCount: Math.min(6, cabinet.doorCount + 1) })}
                      className="min-h-[40px] w-10 rounded-xl border border-zinc-200 dark:border-zinc-700 font-bold cursor-pointer disabled:opacity-40"
                    >
                      +
                    </button>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Door Side Clearance ({unit}/side)
                </label>
                <DimensionInput
                  valueMm={cabinet.doorGap}
                  unit={unit}
                  minMm={0}
                  maxMm={50}
                  onChangeMm={(v) => patch({ doorGap: v })}
                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm font-mono tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Hinge Side
                </label>
                <select
                  value={
                    cabinet.doorCount <= 1 && cabinet.hingeSide === 'pair'
                      ? 'left'
                      : cabinet.hingeSide
                  }
                  onChange={(e) => patch({ hingeSide: e.target.value as HingeSide })}
                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                >
                  {cabinet.doorCount > 1 && <option value="pair">Paired (L / R)</option>}
                  <option value="left">
                    {cabinet.doorCount <= 1 ? 'Left Hinged' : 'All Left Hinged'}
                  </option>
                  <option value="right">
                    {cabinet.doorCount <= 1 ? 'Right Hinged' : 'All Right Hinged'}
                  </option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Door Mount
                </label>
                <select
                  value={cabinet.doorMount}
                  onChange={(e) => patch({ doorMount: e.target.value as DoorMount })}
                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                >
                  <option value="overlay">Overlay</option>
                  <option value="inset">Inset</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Door Opening Action
                </label>
                <select
                  value={cabinet.doorOpeningDirection ?? 'hinged'}
                  onChange={(e) => {
                    const dir = e.target.value as 'hinged' | 'top_lift_gas';
                    patch({
                      doorOpeningDirection: dir,
                      hingeType: dir === 'top_lift_gas' ? 'gas_lift_top' : cabinet.hingeType === 'gas_lift_top' ? 'soft_close_110' : cabinet.hingeType,
                    });
                  }}
                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                >
                  <option value="hinged">Standard Side-Hinged</option>
                  <option value="top_lift_gas">Down-to-Top Gas Lifter</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Number of Hinges / Stays
                </label>
                <select
                  value={
                    cabinet.hingeCountOverride === undefined || cabinet.hingeCountOverride === 'auto'
                      ? 'auto'
                      : String(cabinet.hingeCountOverride)
                  }
                  onChange={(e) => {
                    const v = e.target.value;
                    patch({ hingeCountOverride: v === 'auto' ? 'auto' : Number(v) });
                  }}
                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                >
                  <option value="auto">Auto ({hingeCountPerDoor} per door)</option>
                  {[2, 3, 4, 5, 6].map((cnt) => (
                    <option key={cnt} value={String(cnt)}>
                      {cnt} per door
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="px-3 py-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-1.5 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-zinc-600 dark:text-zinc-300">
                  Doors:{' '}
                  <strong className="font-mono">
                    {cabinet.materials.doorThickness}mm board ·{' '}
                    {cabinet.materials.doorEdgingThickness ?? 1}mm edging
                  </strong>
                </span>
                <button
                  type="button"
                  onClick={() => setTab('materials')}
                  className="text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer shrink-0"
                >
                  Board &amp; Edging
                </button>
              </div>
              {(() => {
                const doorPanels = generateCabinetPanels(cabinet, run, colors).filter(
                  (p) => p.category === 'door' && p.doorStyle !== 'alu_tinted_glass',
                );
                if (doorPanels.length === 0) return null;
                const firstDoor = doorPanels[0];
                const finW = Math.round(
                  firstDoor.partKey === 'corner_door_left' ? firstDoor.d : firstDoor.w,
                );
                const finH = Math.round(firstDoor.h);
                const cutW = firstDoor.widthW;
                const cutL = firstDoor.lengthL;
                const edgT = firstDoor.edging.thickness ?? 1;
                return (
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono leading-relaxed">
                    Finished: {formatDimValue(finW, unit)}×{formatDimValue(finH, unit)} ({unit}) → Saw Cut:{' '}
                    <span className="text-zinc-800 dark:text-zinc-200 font-semibold">
                      {formatDimValue(cutW, unit)}×{formatDimValue(cutL, unit)}
                    </span>{' '}
                    (W: −{edgT}mm edge &amp; −{cabinet.doorGap ?? 2}mm/side · H: −{edgT}mm edge only)
                  </div>
                );
              })()}
            </div>

            {cabinet.doorCount >= 1 && (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] font-medium text-zinc-500">
                    {cabinet.type === 'corner'
                      ? `Corner Door Widths (L · R ${unit})`
                      : `Door Widths (${unit})`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const nextMode = cabinet.doorWidthMode === 'equal' ? 'custom' : 'equal';
                      const gap = cabinet.doorGap ?? 2;
                      const totalSpan =
                        cabinet.doorMount === 'overlay'
                          ? Math.max(40, cabinet.width - 2 * gap)
                          : Math.max(
                              40,
                              cabinet.width - 2 * cabinet.materials.carcassThickness - 2 * gap,
                            );
                      const eqWidths =
                        cabinet.type === 'corner'
                          ? Array.from({ length: cabinet.doorCount }, () => 300)
                          : getCabinetDoorWidths({ ...cabinet, doorWidthMode: 'equal' }, totalSpan).map(
                              (w) => Math.round(w * 10) / 10,
                            );
                      patch({
                        doorWidthMode: nextMode,
                        customDoorWidths:
                          cabinet.customDoorWidths.length === cabinet.doorCount
                            ? cabinet.customDoorWidths
                            : eqWidths,
                      });
                    }}
                    className="text-xs font-medium text-amber-600 dark:text-amber-400 cursor-pointer"
                  >
                    {cabinet.doorWidthMode === 'equal' ? 'Switch to Custom' : 'Switch to Equal'}
                  </button>
                </div>
                {cabinet.doorWidthMode === 'custom' && (() => {
                  const gap = cabinet.doorGap ?? 2;
                  const totalSpan =
                    cabinet.doorMount === 'overlay'
                      ? Math.max(40, cabinet.width - 2 * gap)
                      : Math.max(
                          40,
                          cabinet.width - 2 * cabinet.materials.carcassThickness - 2 * gap,
                        );
                  const fallbackWidths =
                    cabinet.type === 'corner'
                      ? Array.from({ length: cabinet.doorCount }, () => 300)
                      : getCabinetDoorWidths({ ...cabinet, doorWidthMode: 'equal' }, totalSpan).map(
                          (w) => Math.round(w * 10) / 10,
                        );
                  return (
                    <div className="grid grid-cols-3 gap-2">
                      {Array.from({ length: cabinet.doorCount }).map((_, idx) => (
                        <DimensionInput
                          key={idx}
                          valueMm={cabinet.customDoorWidths[idx] ?? fallbackWidths[idx]}
                          unit={unit}
                          minMm={50}
                          maxMm={3000}
                          onChangeMm={(v) => {
                            const arr = Array.from(
                              { length: cabinet.doorCount },
                              (__, i) => cabinet.customDoorWidths[i] ?? fallbackWidths[i],
                            );
                            arr[idx] = v;
                            patch({ customDoorWidths: arr });
                          }}
                          className="h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                        />
                      ))}
                    </div>
                  );
                })()}
                {cabinet.type === 'corner' && (
                  <p className="mt-1.5 text-[11px] text-zinc-500">
                    1 handle on {(cabinet.cornerLeadDoor ?? 'left') === 'left' ? 'Left' : 'Right'} door (opens 1st) · all doors edged all 4 sides
                  </p>
                )}
              </div>
            )}

              </>
            )}

            {/* Wall-Side Filler / Spacer Panels */}
            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
              <span className="block text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                {drawerOnly ? 'Wall-Side Clearance Fillers' : 'Wall-Side Door Clearance Fillers'}
              </span>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-1.5">
                  <label className="flex items-center justify-between text-xs font-medium cursor-pointer">
                    <span>Left Filler</span>
                    <input
                      type="checkbox"
                      checked={cabinet.leftFiller.enabled}
                      onChange={(e) =>
                        patch({ leftFiller: { ...cabinet.leftFiller, enabled: e.target.checked } })
                      }
                      className="accent-amber-600 w-4 h-4"
                    />
                  </label>
                  {cabinet.leftFiller.enabled && (
                    <DimensionInput
                      valueMm={cabinet.leftFiller.width}
                      unit={unit}
                      minMm={10}
                      maxMm={1000}
                      onChangeMm={(v) =>
                        patch({
                          leftFiller: {
                            ...cabinet.leftFiller,
                            width: v,
                          },
                        })
                      }
                      className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                    />
                  )}
                </div>

                <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 space-y-1.5">
                  <label className="flex items-center justify-between text-xs font-medium cursor-pointer">
                    <span>Right Filler</span>
                    <input
                      type="checkbox"
                      checked={cabinet.rightFiller.enabled}
                      onChange={(e) =>
                        patch({ rightFiller: { ...cabinet.rightFiller, enabled: e.target.checked } })
                      }
                      className="accent-amber-600 w-4 h-4"
                    />
                  </label>
                  {cabinet.rightFiller.enabled && (
                    <DimensionInput
                      valueMm={cabinet.rightFiller.width}
                      unit={unit}
                      minMm={10}
                      maxMm={1000}
                      onChangeMm={(v) =>
                        patch({
                          rightFiller: {
                            ...cabinet.rightFiller,
                            width: v,
                          },
                        })
                      }
                      className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                    />
                  )}
                </div>
              </div>
            </div>

            {/* Handles & Hardware */}
            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
              {(() => {
                const sampleDoorW = Math.max(250, cabinet.width / Math.max(1, cabinet.doorCount || 1));
                const effHandle = resolveEffectiveHandleSpecs(cabinet, colors, sampleDoorW);
                const doorCol = colors.find((c) => c.id === cabinet.materials.doorColorId);
                const recFinish = recommendHandleFinishForBoard(doorCol);
                const bayLayoutDoors = computeCabinetBayLayout(cabinet);
                const hingeEval =
                  cabinet.doorCount > 0
                    ? evaluateDoorHingeCountAndWarnings(
                        cabinet,
                        'Door',
                        sampleDoorW,
                        cabinet.height,
                        [100, cabinet.height - 100],
                      )
                    : null;
                const runnerEval =
                  cabinet.drawerCount > 0
                    ? evaluateDrawerRunnerForOpening(
                        cabinet,
                        bayLayoutDoors.bayWidths[0] ?? cabinet.width - 2 * cabinet.materials.carcassThickness,
                        cabinet.depth - 20,
                        !cabinet.drawersExternal,
                      )
                    : null;
                const filteredHinges = MANUFACTURER_HINGES.filter(
                  (h) => h.hingeType === cabinet.hingeType,
                );
                const filteredRunners = MANUFACTURER_RUNNERS.filter(
                  (r) => r.runnerType === cabinet.runnerType,
                );

                return (
                  <>
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        {drawerOnly ? 'Drawer Handles & Runners' : 'Handles & Hardware'}
                      </span>
                      <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                        {drawerOnly ? `${cabinet.drawerCount} drawers` : hingeEval ? `${hingeEval.qty} hinges/door (${hingeEval.estimatedWeightKg.toFixed(1)}kg)` : `${hingeCountPerDoor} hinges/door`}
                      </span>
                    </div>

                    <div className={`grid gap-2 ${cabinet.handleType === 'push_to_open' ? 'grid-cols-1' : 'grid-cols-3'}`}>
                      <div>
                        <label className="block text-[10px] text-zinc-500 mb-1">Opening System</label>
                        <select
                          value={cabinet.handleType}
                          onChange={(e) => patch({ handleType: e.target.value as HandleType })}
                          className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                        >
                          <option value="bar">Bar Pull</option>
                          <option value="knob">Round Knob</option>
                          <option value="finger_pull">Aluminium Finger-Pull</option>
                          <option value="groove">Routed Finger Groove (No Handle)</option>
                          <option value="push_to_open">Push-to-Open (No Grooves / Handles)</option>
                        </select>
                      </div>
                      {cabinet.handleType !== 'push_to_open' && (
                        <>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">Position</label>
                            <select
                              value={cabinet.handlePosition}
                              onChange={(e) => patch({ handlePosition: e.target.value as HandlePosition })}
                              className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                            >
                              <option value="top">Top</option>
                              <option value="middle">Middle</option>
                              <option value="bottom">Bottom</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">
                              {cabinet.handleType === 'bar' ? 'Handle Size (CTC / OA)' : `Length (${unit})`}
                            </label>
                            {cabinet.handleType === 'bar' ? (
                              <select
                                value={effHandle.ctcMm || cabinet.hardwareConfig?.handleCtcMm || 160}
                                onChange={(e) => {
                                  const ctc = Number(e.target.value);
                                  patch({
                                    handleLength: ctc,
                                    hardwareConfig: { ...cabinet.hardwareConfig, handleCtcMm: ctc },
                                  });
                                }}
                                className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-[11px] font-mono"
                              >
                                {STANDARD_HANDLE_SIZES.map((opt) => (
                                  <option key={opt.ctcMm} value={opt.ctcMm}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              <DimensionInput
                                valueMm={cabinet.handleLength}
                                unit={unit}
                                minMm={10}
                                maxMm={2500}
                                onChangeMm={(v) => patch({ handleLength: v })}
                                className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                              />
                            )}
                          </div>
                        </>
                      )}
                    </div>

                    {cabinet.handleType !== 'push_to_open' && cabinet.handleType !== 'groove' && (
                      <>
                        <div className="flex items-center justify-between gap-2 text-[11px] px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-800">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={cabinet.hardwareConfig?.dualHandlesOnWide ?? true}
                              onChange={(e) =>
                                patch({
                                  hardwareConfig: {
                                    ...cabinet.hardwareConfig,
                                    dualHandlesOnWide: e.target.checked,
                                  },
                                })
                              }
                              className="accent-amber-600"
                            />
                            <span>2 handles on wide fronts (≥{cabinet.hardwareConfig?.wideHandleThresholdMm ?? 800}mm)</span>
                          </label>
                          <button
                            type="button"
                            onClick={() =>
                              patch({
                                handleColor: recFinish.color,
                                hardwareConfig: { ...cabinet.hardwareConfig, handleFinishAuto: true },
                              })
                            }
                            className="text-amber-700 dark:text-amber-400 font-medium hover:underline shrink-0 cursor-pointer"
                            title={recFinish.reason}
                          >
                            Auto Match
                          </button>
                        </div>

                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-1.5">
                            Handle Finish ({effHandle.finishLabel})
                          </label>
                          <div className="grid grid-cols-3 gap-1.5">
                            {HANDLE_COLOR_OPTIONS.map((opt) => {
                              const selected = effHandle.finish === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() =>
                                    patch({
                                      handleColor: opt.id as HandleColor,
                                      hardwareConfig: { ...cabinet.hardwareConfig, handleFinishAuto: false },
                                    })
                                  }
                                  className={`px-2 py-1.5 rounded-lg border text-[11px] flex items-center gap-1.5 cursor-pointer ${
                                    selected
                                      ? 'border-amber-500 bg-amber-50/70 dark:bg-amber-950/30 font-semibold'
                                      : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800'
                                  }`}
                                >
                                  <span
                                    className="w-3.5 h-3.5 rounded-full border border-black/20 shrink-0"
                                    style={{ backgroundColor: opt.hex }}
                                  />
                                  <span className="truncate">{opt.label.replace('Polished ', '').replace('Brushed ', '').replace('Matte ', '').replace('Oil ', '')}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    )}

                    {cabinet.handleType === 'push_to_open' && (
                      <p className="text-[11px] text-zinc-500 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-2">
                        Concealed magnetic tip-on latches billed on the hardware schedule — zero handles and zero routed grooves.
                      </p>
                    )}
                    {cabinet.handleType === 'groove' && (
                      <p className="text-[11px] text-zinc-500 bg-zinc-50 dark:bg-zinc-800/60 border border-zinc-200 dark:border-zinc-800 rounded-lg px-2.5 py-2">
                        CNC-routed finger groove directly along door/drawer opening edge — no protruding metal hardware needed.
                      </p>
                    )}

                    {!drawerOnly && (<>
                    {/* Manufacturer Hinge Selection */}
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] text-zinc-500 mb-1">Hinge Type</label>
                        <select
                          value={cabinet.hingeType}
                          onChange={(e) => {
                            const nextType = e.target.value as HingeHardwareType;
                            const firstModel = MANUFACTURER_HINGES.find((h) => h.hingeType === nextType);
                            patch({
                              hingeType: nextType,
                              hardwareConfig: {
                                ...cabinet.hardwareConfig,
                                hingeModelId: firstModel?.id,
                                hingeBrand: firstModel?.brand,
                              },
                            });
                          }}
                          className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                        >
                          <option value="soft_close_110">Soft-Close 110°</option>
                          <option value="standard_110">Standard 110°</option>
                          <option value="corner_165">Corner 165°</option>
                          <option value="push_tip_on">Push Tip-On</option>
                          <option value="gas_lift_top">Gas Lifter (Down-to-Top)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[10px] text-zinc-500 mb-1">Hinge Model (Blum/Hettich/Grass)</label>
                        <select
                          value={cabinet.hardwareConfig?.hingeModelId ?? filteredHinges[0]?.id ?? ''}
                          onChange={(e) => {
                            const m = MANUFACTURER_HINGES.find((x) => x.id === e.target.value);
                            patch({
                              hardwareConfig: {
                                ...cabinet.hardwareConfig,
                                hingeModelId: e.target.value,
                                hingeBrand: m?.brand,
                              },
                            });
                          }}
                          className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                        >
                          {(filteredHinges.length > 0 ? filteredHinges : MANUFACTURER_HINGES).map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-1">
                        Hinge Cup Screw Size (Carcass Assembly: 3.5×50mm · Join: 3.5×25mm)
                      </label>
                      <div className="grid grid-cols-2 gap-1.5 bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-lg border border-zinc-200 dark:border-zinc-700">
                        {(
                          [
                            ['3.5x16', '3.5 × 16 mm (Standard)'],
                            ['4.0x16', '4.0 × 16 mm (Heavy Gauge)'],
                          ] as const
                        ).map(([sz, label]) => {
                          const active = (cabinet.hardwareConfig?.hingeScrewSize ?? '3.5x16') === sz;
                          return (
                            <button
                              key={sz}
                              type="button"
                              onClick={() =>
                                patch({
                                  hardwareConfig: {
                                    ...cabinet.hardwareConfig,
                                    hingeScrewSize: sz,
                                  },
                                })
                              }
                              className={`h-7 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                                active
                                  ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-sm'
                                  : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    </>)}

                    {/* Manufacturer Drawer Runner Selection */}
                    <div className="space-y-2">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-1">Closing Action</label>
                          <div className="grid grid-cols-2 gap-1 bg-zinc-100 dark:bg-zinc-800 p-0.5 rounded-lg border border-zinc-200 dark:border-zinc-700">
                            {(
                              [
                                ['standard', 'Standard'],
                                ['soft_close', 'Soft-Close'],
                              ] as const
                            ).map(([mode, label]) => {
                              const currentAction =
                                cabinet.hardwareConfig?.runnerClosingAction ??
                                (cabinet.runnerType === 'soft_close_undermount' ? 'soft_close' : 'standard');
                              const active = currentAction === mode;
                              return (
                                <button
                                  key={mode}
                                  type="button"
                                  onClick={() => {
                                    const nextRunnerType: RunnerHardwareType =
                                      mode === 'soft_close'
                                        ? cabinet.runnerType === 'standard_roller'
                                          ? 'ball_bearing_full'
                                          : cabinet.runnerType
                                        : cabinet.runnerType === 'soft_close_undermount'
                                          ? 'ball_bearing_full'
                                          : cabinet.runnerType;
                                    const matched =
                                      MANUFACTURER_RUNNERS.find(
                                        (r) =>
                                          r.runnerType === nextRunnerType &&
                                          r.softClose === (mode === 'soft_close'),
                                      ) ??
                                      MANUFACTURER_RUNNERS.find(
                                        (r) => r.softClose === (mode === 'soft_close'),
                                      );
                                    patch({
                                      runnerType: matched?.runnerType ?? nextRunnerType,
                                      hardwareConfig: {
                                        ...cabinet.hardwareConfig,
                                        runnerClosingAction: mode,
                                        runnerModelId: matched?.id,
                                        runnerBrand: matched?.brand,
                                      },
                                    });
                                  }}
                                  className={`h-7 rounded-md text-[11px] font-medium transition-colors cursor-pointer ${
                                    active
                                      ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-sm'
                                      : 'text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200'
                                  }`}
                                >
                                  {label}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-1">
                            Runner Size {runnerEval ? `(Rec: ${runnerEval.recommendedLengthMm}mm)` : ''}
                          </label>
                          <select
                            value={cabinet.hardwareConfig?.runnerLengthOverrideMm ?? 'auto'}
                            onChange={(e) => {
                              const val = e.target.value;
                              patch({
                                hardwareConfig: {
                                  ...cabinet.hardwareConfig,
                                  runnerLengthOverrideMm: val === 'auto' ? 'auto' : Number(val),
                                },
                              });
                            }}
                            className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                          >
                            <option value="auto">
                              Auto Recommended{runnerEval ? ` (${runnerEval.recommendedLengthMm}mm)` : ''}
                            </option>
                            {[250, 300, 350, 400, 450, 500, 550, 600].map((len) => (
                              <option key={len} value={len}>
                                {len} mm{runnerEval?.recommendedLengthMm === len ? ' (Recommended)' : ''}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-1">Drawer Runner System</label>
                          <select
                            value={cabinet.runnerType}
                            onChange={(e) => {
                              const nextType = e.target.value as RunnerHardwareType;
                              const firstRunner = MANUFACTURER_RUNNERS.find((r) => r.runnerType === nextType);
                              patch({
                                runnerType: nextType,
                                hardwareConfig: {
                                  ...cabinet.hardwareConfig,
                                  runnerClosingAction: firstRunner?.softClose ? 'soft_close' : 'standard',
                                  runnerModelId: firstRunner?.id,
                                  runnerBrand: firstRunner?.brand,
                                },
                              });
                            }}
                            className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                          >
                            <option value="ball_bearing_full">Ball-Bearing Full</option>
                            <option value="soft_close_undermount">Soft-Close Undermount</option>
                            <option value="standard_roller">Standard Roller</option>
                          </select>
                        </div>
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-1">Runner Brand &amp; Series</label>
                          <select
                            value={cabinet.hardwareConfig?.runnerModelId ?? resolveCabinetRunnerModel(cabinet).id}
                            onChange={(e) => {
                              const m = MANUFACTURER_RUNNERS.find((x) => x.id === e.target.value);
                              patch({
                                hardwareConfig: {
                                  ...cabinet.hardwareConfig,
                                  runnerClosingAction: m?.softClose ? 'soft_close' : 'standard',
                                  runnerModelId: e.target.value,
                                  runnerBrand: m?.brand,
                                },
                              });
                            }}
                            className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                          >
                            {(filteredRunners.length > 0 ? filteredRunners : MANUFACTURER_RUNNERS).map((r) => (
                              <option key={r.id} value={r.id}>
                                {r.name} ({r.softClose ? 'Soft-Close' : 'Standard'} · {r.loadCapacityKg}kg)
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    {runnerEval && (
                      <div className="p-2 rounded-lg bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-200 dark:border-zinc-800 text-[10px] font-mono text-zinc-600 dark:text-zinc-300 space-y-0.5">
                        <div>
                          Runner {runnerEval.runnerLengthMm}mm ({runnerEval.softClose ? 'Soft-Close' : 'Standard'}) · Rec {runnerEval.recommendedLengthMm}mm · Box W {runnerEval.boxWidthMm}mm (−{runnerEval.widthClearanceMm}mm = {runnerEval.sideClearanceMm}mm/side) · Depth {runnerEval.boxDepthMm}mm
                        </div>
                        {runnerEval.warnings.length > 0 && (
                          <div className="text-amber-600 dark:text-amber-400">
                            {runnerEval.warnings[0]}
                          </div>
                        )}
                      </div>
                    )}
                    {!drawerOnly && (
                      <p className="text-[10px] text-zinc-500">
                        Hinge placement avoids all shelves, dividers, hanging rails &amp; internal drawers automatically.
                      </p>
                    )}
                  </>
                );
              })()}
            </div>
          </>
        )}

        {tab === 'materials' && (
          <>
            {/* PG Bison Colour Swatches */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  PG Bison Melamine Colours
                </span>
                <span className="text-[10px] text-zinc-500">Approximate hex</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    ['doorColorId', drawerOnly ? 'Drawer Fronts' : 'Doors'],
                    ['carcassColorId', 'Carcass'],
                    ['interiorColorId', 'Interior'],
                    ['edgingColorId', 'Edging'],
                  ] as [
                    Exclude<
                      ColorTargetRole,
                      'gableColorId' | 'gableEdgingColorId' | 'topFillerColorId'
                    >,
                    string,
                  ][]
                ).map(([role, label]) => {
                  const col = colorMap.get(cabinet.materials[role]);
                  return (
                    <button
                      key={role}
                      type="button"
                      onClick={() => onOpenColorPicker(role)}
                      className="min-h-[44px] px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 flex items-center gap-2.5 text-left cursor-pointer"
                    >
                      <span
                        className="w-6 h-6 rounded-lg border border-black/15 shrink-0"
                        style={{ backgroundColor: col?.hex ?? '#E5E0D5' }}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="text-[10px] text-zinc-500">{label}</div>
                        <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                          {col?.name ?? 'Select'}
                        </div>
                      </div>
                      <Palette className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                    </button>
                  );
                })}
              </div>

              {/* Exposed End Gables Colour & Toggles */}
              <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                    Exposed End Gables
                  </span>
                  <button
                    type="button"
                    onClick={() => patch({ exposedGableMatchDoor: !matchDoorGable })}
                    className="text-[11px] font-medium text-amber-600 dark:text-amber-400 cursor-pointer"
                  >
                    {matchDoorGable ? 'Matching Doors' : 'Custom Colour'}
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={leftAgainstWall && !cabinet.leftExposedGable?.enabled}
                    onClick={() =>
                      patch({
                        leftExposedGable: {
                          enabled: !(cabinet.leftExposedGable?.enabled ?? false),
                        },
                      })
                    }
                    className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      cabinet.leftExposedGable?.enabled
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-zinc-700'
                    }`}
                  >
                    <span>Left End</span>
                    <span>
                      {cabinet.leftExposedGable?.enabled
                        ? 'On'
                        : leftAgainstWall
                          ? 'In Wall'
                          : 'Off'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={rightAgainstWall && !cabinet.rightExposedGable?.enabled}
                    onClick={() =>
                      patch({
                        rightExposedGable: {
                          enabled: !(cabinet.rightExposedGable?.enabled ?? false),
                        },
                      })
                    }
                    className={`min-h-[40px] px-2.5 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      cabinet.rightExposedGable?.enabled
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-zinc-700'
                    }`}
                  >
                    <span>Right End</span>
                    <span>
                      {cabinet.rightExposedGable?.enabled
                        ? 'On'
                        : rightAgainstWall
                          ? 'In Wall'
                          : 'Off'}
                    </span>
                  </button>
                </div>
                {(cabinet.leftExposedGable?.enabled || cabinet.rightExposedGable?.enabled) && (
                  <div className="grid grid-cols-2 gap-2">
                    {cabinet.leftExposedGable?.enabled && (
                      <label className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 text-[11px] cursor-pointer">
                        <span>Left Front &amp; Back (2L)</span>
                        <input
                          type="checkbox"
                          checked={Boolean(cabinet.leftExposedGable?.exposedFrontBack)}
                          onChange={(e) =>
                            patch({
                              leftExposedGable: {
                                ...cabinet.leftExposedGable,
                                enabled: true,
                                exposedFrontBack: e.target.checked,
                              },
                            })
                          }
                          className="accent-amber-600"
                        />
                      </label>
                    )}
                    {cabinet.rightExposedGable?.enabled && (
                      <label className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 text-[11px] cursor-pointer">
                        <span>Right Front &amp; Back (2L)</span>
                        <input
                          type="checkbox"
                          checked={Boolean(cabinet.rightExposedGable?.exposedFrontBack)}
                          onChange={(e) =>
                            patch({
                              rightExposedGable: {
                                ...cabinet.rightExposedGable,
                                enabled: true,
                                exposedFrontBack: e.target.checked,
                              },
                            })
                          }
                          className="accent-amber-600"
                        />
                      </label>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => onOpenColorPicker('gableColorId')}
                  className="w-full min-h-[42px] px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <span
                    className="w-6 h-6 rounded-lg border border-black/15 shrink-0"
                    style={{ backgroundColor: gableCol?.hex ?? '#C4A47C' }}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-[10px] text-zinc-500">
                      Exposed Gable Colour ({matchDoorGable ? 'Matches Doors' : 'Custom'})
                    </div>
                    <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                      {gableCol?.name ?? 'Select'}
                    </div>
                  </div>
                  <Palette className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                </button>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onOpenColorPicker('gableEdgingColorId')}
                    className="flex-1 min-w-0 min-h-[42px] px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <span
                      className="w-6 h-6 rounded-lg border border-black/15 shrink-0"
                      style={{ backgroundColor: gableEdgingCol?.hex ?? '#C4A47C' }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] text-zinc-500">
                        Gable Edging Colour (
                        {hasCustomGableEdgingColor
                          ? 'Custom'
                          : matchDoorGable
                            ? 'Auto · Matches Edging'
                            : 'Auto · Matches Gable'}
                        )
                      </div>
                      <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {gableEdgingCol?.name ?? 'Select'}
                      </div>
                    </div>
                    <Palette className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  </button>
                  {hasCustomGableEdgingColor && (
                    <button
                      type="button"
                      onClick={() => patchMat({ gableEdgingColorId: undefined })}
                      className="min-h-[42px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 text-xs font-medium text-zinc-600 dark:text-zinc-300 cursor-pointer shrink-0"
                      title="Reset gable edging back to automatic colour"
                    >
                      Auto
                    </button>
                  )}
                </div>
                <p className="text-[10px] text-zinc-500">
                  Wall gables edge 1L side; gables marked Front &amp; Back edge both 2L exposed sides.
                </p>

                {/* Join 2 Boards Into 1 Double-Board + 1 Big Wide Edging */}
                <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-1.5">
                  <span className="block text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                    Join 2 Boards Into 1 Double-Board + 1 Wide Edging
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    {(
                      [
                        cabinet.type === 'desk'
                          ? ['desk_top', 'Desk Top (2× Board)']
                          : ['carcass_top', 'Top Panel (2× Board)'],
                        ...(cabinet.leftExposedGable?.enabled
                          ? [['exposed_gable_left', 'Left Gable (2×)']]
                          : []),
                        ...(cabinet.rightExposedGable?.enabled
                          ? [['exposed_gable_right', 'Right Gable (2×)']]
                          : []),
                      ] as [string, string][]
                    ).map(([pKey, pLabel]) => {
                      const activeDouble = Boolean(cabinet.partOverrides[pKey]?.doubleBoard);
                      return (
                        <button
                          key={pKey}
                          type="button"
                          onClick={() =>
                            patch({
                              partOverrides: {
                                ...cabinet.partOverrides,
                                [pKey]: {
                                  ...(cabinet.partOverrides[pKey] ?? {}),
                                  doubleBoard: !activeDouble,
                                },
                              },
                            })
                          }
                          className={`h-8 px-2 rounded-lg border text-[11px] font-medium flex items-center justify-between cursor-pointer ${
                            activeDouble
                              ? 'bg-amber-600 border-amber-600 text-white'
                              : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                          }`}
                        >
                          <span className="truncate">{pLabel}</span>
                          <span>{activeDouble ? 'On' : '1×'}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Board Thicknesses & Edging Sizes (single unified source of truth) */}
            <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                  All Board Thicknesses &amp; Edging Sizes
                </span>
                <div className="flex flex-wrap items-center gap-1">
                  {[
                    {
                      label: 'Default (16mm · 0.4/1)',
                      matPatch: {
                        carcassThickness: 16,
                        shelfThickness: 16,
                        doorThickness: 16,
                        gableThickness: 16,
                        topFillerThickness: 16,
                        kickplateThickness: 16,
                        edgingThickness: 0.4,
                        doorEdgingThickness: 1,
                        gableEdgingThickness: 0.4,
                        topFillerEdgingThickness: 0.4,
                        kickplateEdgingThickness: 0.4,
                      },
                      kpT: 16,
                    },
                    {
                      label: '18mm Doors',
                      matPatch: {
                        carcassThickness: 16,
                        shelfThickness: 16,
                        doorThickness: 18,
                        gableThickness: 16,
                        topFillerThickness: 16,
                        kickplateThickness: 16,
                        edgingThickness: 0.4,
                        doorEdgingThickness: 1,
                        gableEdgingThickness: 0.4,
                        topFillerEdgingThickness: 0.4,
                        kickplateEdgingThickness: 0.4,
                      },
                      kpT: 16,
                    },
                    {
                      label: '18mm All',
                      matPatch: {
                        carcassThickness: 18,
                        shelfThickness: 18,
                        doorThickness: 18,
                        gableThickness: 18,
                        topFillerThickness: 18,
                        kickplateThickness: 18,
                        edgingThickness: 0.4,
                        doorEdgingThickness: 1,
                        gableEdgingThickness: 0.4,
                        topFillerEdgingThickness: 0.4,
                        kickplateEdgingThickness: 0.4,
                      },
                      kpT: 18,
                    },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() =>
                        patch({
                          kickplate: { ...cabinet.kickplate, woodThickness: preset.kpT },
                          materials: { ...cabinet.materials, ...preset.matPatch },
                        })
                      }
                      className="px-2 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 text-[10px] font-medium text-zinc-600 dark:text-zinc-300 cursor-pointer"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">Carcass (mm)</label>
                  <NumberInput
                    value={cabinet.materials.carcassThickness}
                    min={6}
                    max={50}
                    decimals={1}
                    onChange={(v) => patchMat({ carcassThickness: v })}
                    className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">Shelves (mm)</label>
                  <NumberInput
                    value={cabinet.materials.shelfThickness}
                    min={6}
                    max={50}
                    decimals={1}
                    onChange={(v) => patchMat({ shelfThickness: v })}
                    className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">{drawerOnly ? 'Fronts (mm)' : 'Doors (mm)'}</label>
                  <NumberInput
                    value={cabinet.materials.doorThickness}
                    min={6}
                    max={50}
                    decimals={1}
                    onChange={(v) => patchMat({ doorThickness: v })}
                    className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">End Gables (mm)</label>
                  <NumberInput
                    value={cabinet.materials.gableThickness ?? cabinet.materials.carcassThickness}
                    min={6}
                    max={50}
                    decimals={1}
                    onChange={(v) => patchMat({ gableThickness: v })}
                    className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">Top Filler (mm)</label>
                  <NumberInput
                    value={
                      cabinet.materials.topFillerThickness ?? cabinet.materials.carcassThickness
                    }
                    min={6}
                    max={50}
                    decimals={1}
                    onChange={(v) => patchMat({ topFillerThickness: v })}
                    className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">Kickplate (mm)</label>
                  <NumberInput
                    value={
                      cabinet.materials.kickplateThickness ?? cabinet.kickplate.woodThickness
                    }
                    min={6}
                    max={50}
                    decimals={1}
                    onChange={(v) =>
                      patch({
                        kickplate: { ...cabinet.kickplate, woodThickness: v },
                        materials: { ...cabinet.materials, kickplateThickness: v },
                      })
                    }
                    className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                  />
                </div>
              </div>

              {(() => {
                const backSet = getBackSettings(cabinet);
                const validation = validateBackSettings(cabinet);
                const comparison = compareBackMethods(cabinet);
                const isGrooved = backSet.method === 'grooved';
                const buildBackPayload = () => ({
                  backMount: backSet.method,
                  backThickness: backSet.masoniteThickness,
                  grooveWidth: backSet.grooveWidth,
                  grooveDepth: backSet.grooveDepth,
                  grooveSetback: backSet.grooveSetback,
                  nailedBackClearance: backSet.nailedBackClearance,
                  grooveAssemblyClearance: backSet.grooveAssemblyClearance,
                });

                // Technical rear-edge cross-section SVG coordinates
                const boardH = 62;
                const boardTopY = 26;
                const scaleX = 5.5;
                const boardStartX = 52;
                const boardEndX = 258;
                const channelX = boardStartX + Math.min(34, Math.max(0, backSet.grooveSetback * 2.2));
                const channelW = Math.min(28, Math.max(8, backSet.grooveWidth * 2.4));
                const depthRatio = Math.min(
                  0.92,
                  Math.max(0.15, backSet.grooveDepth / Math.max(8, backSet.carcassThickness)),
                );
                const channelDepthPx = Math.round(boardH * depthRatio);
                const masoniteDrawW = Math.max(
                  5,
                  Math.min(channelW - 2, backSet.masoniteThickness * 2.2),
                );

                return (
                  <div className="pt-2.5 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-700 dark:text-zinc-300">
                        Back Panel Installation Method
                      </span>
                      <span
                        className={`text-[10px] font-semibold px-2 py-0.5 rounded-md ${
                          isGrooved
                            ? 'bg-teal-100 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {isGrooved ? 'Grooved Masonite' : 'Nailed Masonite'}
                      </span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => patchMat({ backMount: 'nailed' as BackMount })}
                        className={`min-h-[42px] px-2.5 py-1.5 rounded-xl border text-left cursor-pointer transition-colors ${
                          !isGrooved
                            ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950 dark:border-amber-500'
                            : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/40'
                        }`}
                      >
                        <div className="text-xs font-semibold">Nailed</div>
                        <div
                          className={`text-[10px] ${
                            !isGrooved ? 'text-zinc-300 dark:text-zinc-900/80' : 'text-zinc-500'
                          }`}
                        >
                          Flush rear face · Full depth
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() => patchMat({ backMount: 'grooved' as BackMount })}
                        className={`min-h-[42px] px-2.5 py-1.5 rounded-xl border text-left cursor-pointer transition-colors ${
                          isGrooved
                            ? 'bg-teal-700 text-white border-teal-700 dark:bg-teal-500 dark:text-zinc-950 dark:border-teal-500'
                            : 'border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/40'
                        }`}
                      >
                        <div className="text-xs font-semibold">Grooved</div>
                        <div
                          className={`text-[10px] ${
                            isGrooved ? 'text-teal-100 dark:text-zinc-900/80' : 'text-zinc-500'
                          }`}
                        >
                          Dado channel · Auto-trim inside
                        </div>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const payload = buildBackPayload();
                          onUpdateRun({
                            cabinets: run.cabinets.map((c) => ({
                              ...c,
                              materials: { ...c.materials, ...payload },
                            })),
                          });
                        }}
                        className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-teal-500 text-[11px] font-medium cursor-pointer"
                      >
                        Apply Back to {run.name}
                      </button>
                      <button
                        type="button"
                        onClick={() => onApplyBackSpecToProject?.(buildBackPayload())}
                        className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-teal-500 text-[11px] font-medium cursor-pointer"
                      >
                        Apply Back to Project
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] text-zinc-500 mb-1">
                          Masonite (mm)
                        </label>
                        <div className="flex gap-1">
                          <NumberInput
                            value={backSet.masoniteThickness}
                            min={1.5}
                            max={12}
                            decimals={1}
                            onChange={(v) => patchMat({ backThickness: v })}
                            className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                          />
                          <button
                            type="button"
                            onClick={() => patchMat({ backThickness: 3 })}
                            className={`px-1.5 h-8 rounded-lg border text-[10px] font-mono cursor-pointer ${
                              backSet.masoniteThickness === 3
                                ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                                : 'border-zinc-200 dark:border-zinc-700'
                            }`}
                          >
                            3
                          </button>
                          <button
                            type="button"
                            onClick={() => patchMat({ backThickness: 6 })}
                            className={`px-1.5 h-8 rounded-lg border text-[10px] font-mono cursor-pointer ${
                              backSet.masoniteThickness === 6
                                ? 'border-teal-600 bg-teal-50 dark:bg-teal-950/40 text-teal-800 dark:text-teal-300'
                                : 'border-zinc-200 dark:border-zinc-700'
                            }`}
                          >
                            6
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[10px] text-zinc-500 mb-1">
                          Carcass Board
                        </label>
                        <div className="h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-100/80 dark:bg-zinc-800/60 text-xs font-mono flex items-center text-zinc-700 dark:text-zinc-300">
                          {backSet.carcassThickness} mm (inherited)
                        </div>
                      </div>

                      {!isGrooved ? (
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-1">
                            Edge Clearance (mm)
                          </label>
                          <NumberInput
                            value={backSet.nailedBackClearance}
                            min={0}
                            max={20}
                            decimals={1}
                            onChange={(v) => patchMat({ nailedBackClearance: v })}
                            className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                          />
                        </div>
                      ) : (
                        <>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">
                              Groove Width (mm)
                            </label>
                            <NumberInput
                              value={backSet.grooveWidth}
                              min={1}
                              max={12}
                              decimals={1}
                              onChange={(v) => patchMat({ grooveWidth: v })}
                              className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">
                              Groove Depth (mm)
                            </label>
                            <NumberInput
                              value={backSet.grooveDepth}
                              min={1}
                              max={backSet.carcassThickness}
                              decimals={1}
                              onChange={(v) => patchMat({ grooveDepth: v })}
                              className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">
                              Rear Setback (mm)
                            </label>
                            <NumberInput
                              value={backSet.grooveSetback}
                              min={0}
                              max={50}
                              decimals={1}
                              onChange={(v) => patchMat({ grooveSetback: v })}
                              className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">
                              Asm. Clearance (mm)
                            </label>
                            <NumberInput
                              value={backSet.grooveAssemblyClearance}
                              min={0}
                              max={10}
                              decimals={1}
                              onChange={(v) => patchMat({ grooveAssemblyClearance: v })}
                              className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                            />
                          </div>
                        </>
                      )}
                    </div>

                    {/* Validation Errors / Warnings */}
                    {validation.errors.length > 0 && (
                      <div className="p-2 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 text-[11px] space-y-1">
                        {validation.errors.map((err, i) => (
                          <div key={i} className="flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{err}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {validation.warnings.length > 0 && (
                      <div className="p-2 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 text-[11px] space-y-1">
                        {validation.warnings.map((warn, i) => (
                          <div key={i} className="flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{warn}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {validation.valid && validation.warnings.length === 0 && (
                      <div className="flex items-center gap-1.5 text-[10px] text-teal-700 dark:text-teal-300">
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {isGrooved
                            ? `Valid groove (${validation.remainingWallThickness.toFixed(1)} mm remaining wall · ${validation.engagementPerEdge.toFixed(1)} mm Masonite engagement/edge)`
                            : `Nailed rear Masonite (${backSet.masoniteThickness} mm thick · ${backSet.nailedBackClearance} mm inset per edge)`}
                        </span>
                      </div>
                    )}

                    {validation.supplierNote && (
                      <p className="text-[10px] leading-relaxed text-zinc-500 dark:text-zinc-400">
                        {validation.supplierNote}
                      </p>
                    )}

                    {/* Technical Rear-Edge Cross-Section Diagram */}
                    <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/70 space-y-1.5">
                      <div className="flex items-center justify-between text-[10px] font-semibold text-zinc-600 dark:text-zinc-300">
                        <span>Rear Edge Cross-Section ({backSet.carcassThickness} mm board)</span>
                        <span className="font-mono text-zinc-400">0 mm = Rear Edge</span>
                      </div>
                      <svg
                        viewBox="0 0 280 116"
                        className="w-full h-28 rounded-lg bg-white dark:bg-zinc-950 border border-zinc-200/80 dark:border-zinc-800"
                        role="img"
                        aria-label="Masonite back panel rear-edge cross section"
                      >
                        {/* Carcass board body */}
                        {isGrooved ? (
                          <polygon
                            points={`${boardStartX},${boardTopY} ${channelX},${boardTopY} ${channelX},${boardTopY + channelDepthPx} ${channelX + channelW},${boardTopY + channelDepthPx} ${channelX + channelW},${boardTopY} ${boardEndX},${boardTopY} ${boardEndX},${boardTopY + boardH} ${boardStartX},${boardTopY + boardH}`}
                            fill="#E5E7EB"
                            stroke="#52525B"
                            strokeWidth="1.2"
                          />
                        ) : (
                          <rect
                            x={boardStartX}
                            y={boardTopY}
                            width={boardEndX - boardStartX}
                            height={boardH}
                            fill="#E5E7EB"
                            stroke="#52525B"
                            strokeWidth="1.2"
                          />
                        )}

                        {/* Inner face / front label */}
                        <text
                          x={boardStartX + (boardEndX - boardStartX) * 0.62}
                          y={boardTopY + boardH / 2 + 3}
                          fontSize="9"
                          fill="#3F3F46"
                          textAnchor="middle"
                        >
                          Carcass {backSet.carcassThickness}mm
                        </text>
                        <text
                          x={boardEndX - 4}
                          y={boardTopY - 6}
                          fontSize="8"
                          fill="#71717A"
                          textAnchor="end"
                        >
                          Toward Front →
                        </text>

                        {/* Rear reference line (0 mm) */}
                        <line
                          x1={boardStartX}
                          y1={14}
                          x2={boardStartX}
                          y2={106}
                          stroke="#D97706"
                          strokeWidth="1"
                          strokeDasharray="3,2"
                        />
                        <text x={boardStartX - 4} y={14} fontSize="8" fill="#B45309" textAnchor="end">
                          Rear 0mm
                        </text>

                        {isGrooved ? (
                          <>
                            {/* Masonite sheet seated inside groove */}
                            <rect
                              x={channelX + Math.max(1, (channelW - masoniteDrawW) / 2)}
                              y={6}
                              width={masoniteDrawW}
                              height={boardTopY + Math.max(4, channelDepthPx - 3) - 6}
                              fill="#7E5233"
                              stroke="#54331D"
                              strokeWidth="0.9"
                            />
                            <text
                              x={channelX + channelW / 2}
                              y={11}
                              fontSize="8"
                              fill="#7E5233"
                              fontWeight="600"
                              textAnchor="middle"
                            >
                              {backSet.masoniteThickness}mm Masonite
                            </text>

                            {/* Setback arrow */}
                            <line
                              x1={boardStartX}
                              y1={boardTopY - 8}
                              x2={channelX}
                              y2={boardTopY - 8}
                              stroke="#0F766E"
                              strokeWidth="1.1"
                            />
                            <text
                              x={(boardStartX + channelX) / 2}
                              y={boardTopY - 11}
                              fontSize="7.5"
                              fill="#0F766E"
                              textAnchor="middle"
                            >
                              {backSet.grooveSetback}mm
                            </text>

                            {/* Groove width callout */}
                            <text
                              x={channelX + channelW / 2}
                              y={boardTopY + channelDepthPx + 11}
                              fontSize="7.5"
                              fill="#0F766E"
                              fontWeight="600"
                              textAnchor="middle"
                            >
                              {backSet.grooveWidth}W × {backSet.grooveDepth}D
                            </text>

                            {/* Remaining board thickness callout */}
                            <text
                              x={channelX + channelW / 2}
                              y={boardTopY + boardH + 13}
                              fontSize="7.5"
                              fill={validation.remainingWallThickness < 5 ? '#DC2626' : '#52525B'}
                              textAnchor="middle"
                            >
                              Wall left: {validation.remainingWallThickness.toFixed(1)}mm
                            </text>
                          </>
                        ) : (
                          <>
                            {/* Nailed Masonite attached flush to rear carcass edge */}
                            <rect
                              x={boardStartX - Math.max(5, Math.round(backSet.masoniteThickness * scaleX * 0.45))}
                              y={boardTopY + 3}
                              width={Math.max(5, Math.round(backSet.masoniteThickness * scaleX * 0.45))}
                              height={boardH - 6}
                              fill="#7E5233"
                              stroke="#54331D"
                              strokeWidth="0.9"
                            />
                            <text
                              x={boardStartX - 10}
                              y={boardTopY + boardH / 2 + 3}
                              fontSize="8"
                              fill="#7E5233"
                              fontWeight="600"
                              textAnchor="end"
                            >
                              Nailed {backSet.masoniteThickness}mm
                            </text>
                            <text
                              x={boardStartX + (boardEndX - boardStartX) / 2}
                              y={boardTopY + boardH + 13}
                              fontSize="7.5"
                              fill="#52525B"
                              textAnchor="middle"
                            >
                              No grooves · Inset {backSet.nailedBackClearance}mm/edge from outer perimeter
                            </text>
                          </>
                        )}
                      </svg>
                    </div>

                    {/* Live Nailed vs Grooved Comparison */}
                    <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                      <button
                        type="button"
                        onClick={() => setShowBackComparison((v) => !v)}
                        className="w-full px-2.5 py-2 bg-zinc-50 dark:bg-zinc-900 flex items-center justify-between text-[11px] font-semibold text-zinc-700 dark:text-zinc-200 cursor-pointer"
                      >
                        <span>Nailed vs Grooved Comparison (This Unit)</span>
                        <span className="text-[10px] font-mono text-zinc-400">
                          {showBackComparison ? 'Hide' : 'Show'}
                        </span>
                      </button>
                      {showBackComparison && (
                        <div className="p-2 bg-white dark:bg-zinc-950 text-[10px] overflow-x-auto">
                          <table className="w-full text-left border-collapse">
                            <thead>
                              <tr className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                                <th className="py-1 pr-2 font-medium">Dimension</th>
                                <th
                                  className={`py-1 px-1.5 font-semibold ${
                                    !isGrooved
                                      ? 'text-amber-700 dark:text-amber-300'
                                      : 'text-zinc-500'
                                  }`}
                                >
                                  Nailed {!isGrooved ? '●' : ''}
                                </th>
                                <th
                                  className={`py-1 pl-1.5 font-semibold ${
                                    isGrooved
                                      ? 'text-teal-700 dark:text-teal-300'
                                      : 'text-zinc-500'
                                  }`}
                                >
                                  Grooved {isGrooved ? '●' : ''}
                                </th>
                              </tr>
                            </thead>
                            <tbody className="font-mono divide-y divide-zinc-100 dark:divide-zinc-900">
                              <tr>
                                <td className="py-1 pr-2 font-sans text-zinc-600 dark:text-zinc-400">
                                  External (W×H×D)
                                </td>
                                <td className="py-1 px-1.5">
                                  {comparison.carcassW}×{comparison.carcassH}×{comparison.carcassD}
                                </td>
                                <td className="py-1 pl-1.5">
                                  {comparison.carcassW}×{comparison.carcassH}×{comparison.carcassD}
                                </td>
                              </tr>
                              <tr>
                                <td className="py-1 pr-2 font-sans text-zinc-600 dark:text-zinc-400">
                                  Masonite Cut
                                </td>
                                <td className="py-1 px-1.5">
                                  {comparison.nailed.backW}×{comparison.nailed.backH}
                                </td>
                                <td className="py-1 pl-1.5">
                                  {comparison.grooved.backW}×{comparison.grooved.backH}
                                </td>
                              </tr>
                              <tr>
                                <td className="py-1 pr-2 font-sans text-zinc-600 dark:text-zinc-400">
                                  Usable Inner D
                                </td>
                                <td className="py-1 px-1.5">
                                  {comparison.nailed.usableInnerDepth} mm
                                </td>
                                <td className="py-1 pl-1.5">
                                  {comparison.grooved.usableInnerDepth} mm
                                </td>
                              </tr>
                              <tr>
                                <td className="py-1 pr-2 font-sans text-zinc-600 dark:text-zinc-400">
                                  Max Shelf D
                                </td>
                                <td className="py-1 px-1.5">{comparison.nailed.shelfDepth} mm</td>
                                <td className="py-1 pl-1.5">{comparison.grooved.shelfDepth} mm</td>
                              </tr>
                              <tr>
                                <td className="py-1 pr-2 font-sans text-zinc-600 dark:text-zinc-400">
                                  Divider / Drawer D
                                </td>
                                <td className="py-1 px-1.5">
                                  {comparison.nailed.dividerDepth} / {comparison.nailed.drawerBoxDepth}
                                </td>
                                <td className="py-1 pl-1.5">
                                  {comparison.grooved.dividerDepth} / {comparison.grooved.drawerBoxDepth}
                                </td>
                              </tr>
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })()}

              <div className="pt-2 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
                <span className="block text-[11px] font-semibold text-zinc-700 dark:text-zinc-300">
                  Edging Sizes (mm)
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">
                      Boards Edge (mm)
                    </label>
                    <NumberInput
                      value={cabinet.materials.edgingThickness}
                      min={0.4}
                      max={10}
                      decimals={1}
                      onChange={(v) => patchMat({ edgingThickness: v })}
                      className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">
                      {drawerOnly ? 'Front Edge (mm)' : 'Doors Edge (mm)'}
                    </label>
                    <NumberInput
                      value={cabinet.materials.doorEdgingThickness ?? 1}
                      min={0.4}
                      max={10}
                      decimals={1}
                      onChange={(v) => patchMat({ doorEdgingThickness: v })}
                      className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">
                      End Gable Edge (mm)
                    </label>
                    <NumberInput
                      value={
                        cabinet.materials.gableEdgingThickness ?? cabinet.materials.edgingThickness
                      }
                      min={0.4}
                      max={10}
                      decimals={1}
                      onChange={(v) => patchMat({ gableEdgingThickness: v })}
                      className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">
                      Top Filler Edge (mm)
                    </label>
                    <NumberInput
                      value={
                        cabinet.materials.topFillerEdgingThickness ??
                        cabinet.materials.edgingThickness
                      }
                      min={0.4}
                      max={10}
                      decimals={1}
                      onChange={(v) => patchMat({ topFillerEdgingThickness: v })}
                      className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-zinc-500 mb-1">
                      Kickplate Edge (mm)
                    </label>
                    <NumberInput
                      value={
                        cabinet.materials.kickplateEdgingThickness ??
                        cabinet.materials.edgingThickness
                      }
                      min={0.4}
                      max={10}
                      decimals={1}
                      onChange={(v) => patchMat({ kickplateEdgingThickness: v })}
                      className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    patchMat({
                      gableEdgingThickness: cabinet.materials.edgingThickness,
                      topFillerEdgingThickness: cabinet.materials.edgingThickness,
                      kickplateEdgingThickness: cabinet.materials.edgingThickness,
                    })
                  }
                  className="h-9 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 text-[11px] font-medium cursor-pointer"
                >
                  Sync All Board Edges ({cabinet.materials.edgingThickness}mm)
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const m = cabinet.materials;
                    const kpT = m.kickplateThickness ?? cabinet.kickplate.woodThickness;
                    onUpdateRun({
                      cabinets: run.cabinets.map((c) => ({
                        ...c,
                        kickplate: {
                          ...c.kickplate,
                          woodThickness: kpT,
                        },
                        materials: {
                          ...c.materials,
                          carcassThickness: m.carcassThickness,
                          shelfThickness: m.shelfThickness,
                          doorThickness: m.doorThickness,
                          gableThickness: m.gableThickness ?? m.carcassThickness,
                          topFillerThickness: m.topFillerThickness ?? m.carcassThickness,
                          kickplateThickness: kpT,
                          backThickness: m.backThickness,
                          backMount: m.backMount,
                          grooveWidth: m.grooveWidth,
                          grooveDepth: m.grooveDepth,
                          grooveSetback: m.grooveSetback,
                          nailedBackClearance: m.nailedBackClearance,
                          grooveAssemblyClearance: m.grooveAssemblyClearance,
                          edgingThickness: m.edgingThickness,
                          doorEdgingThickness: m.doorEdgingThickness ?? 1,
                          gableEdgingThickness: m.gableEdgingThickness ?? m.edgingThickness,
                          topFillerEdgingThickness:
                            m.topFillerEdgingThickness ?? m.edgingThickness,
                          kickplateEdgingThickness:
                            m.kickplateEdgingThickness ?? m.edgingThickness,
                        },
                      })),
                    });
                  }}
                  className="h-9 px-3 rounded-xl bg-zinc-900 dark:bg-amber-500 text-white dark:text-zinc-950 text-[11px] font-medium cursor-pointer"
                >
                  Sync All Units in {run.name}
                </button>
              </div>
            </div>
          </>
        )}

        {tab === 'plinth' && (
          <>
            {/* Kickplate */}
            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() =>
                  patch({
                    kickplate: { ...cabinet.kickplate, enabled: !cabinet.kickplate.enabled },
                  })
                }
                className={`w-full min-h-[42px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer ${
                  cabinet.kickplate.enabled
                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                    : 'border-zinc-200 dark:border-zinc-700'
                }`}
              >
                <span>Kickplate / Plinth</span>
                <span>{cabinet.kickplate.enabled ? 'Enabled' : 'None'}</span>
              </button>

              {cabinet.kickplate.enabled && (
                <div className="space-y-2.5 pl-1">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        patch({ kickplate: { ...cabinet.kickplate, material: 'wood' } })
                      }
                      className={`h-10 rounded-xl border text-xs font-medium cursor-pointer ${
                        cabinet.kickplate.material === 'wood'
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                          : 'border-zinc-200 dark:border-zinc-700'
                      }`}
                    >
                      Wood Board
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        patch({ kickplate: { ...cabinet.kickplate, material: 'aluminium' } })
                      }
                      className={`h-10 rounded-xl border text-xs font-medium cursor-pointer ${
                        cabinet.kickplate.material === 'aluminium'
                          ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                          : 'border-zinc-200 dark:border-zinc-700'
                      }`}
                    >
                      Aluminium Profile
                    </button>
                  </div>

                  <div className={`grid gap-2 ${cabinet.kickplate.material === 'aluminium' ? 'grid-cols-3' : 'grid-cols-2'}`}>
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-1">
                        Height ({unit})
                      </label>
                      <DimensionInput
                        valueMm={cabinet.kickplate.height}
                        unit={unit}
                        minMm={10}
                        maxMm={1000}
                        onChangeMm={(v) =>
                          patch({
                            kickplate: {
                              ...cabinet.kickplate,
                              height: v,
                            },
                          })
                        }
                        className="w-full h-10 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-1">
                        Setback ({unit})
                      </label>
                      <DimensionInput
                        valueMm={cabinet.kickplate.setback}
                        unit={unit}
                        minMm={0}
                        maxMm={500}
                        onChangeMm={(v) =>
                          patch({
                            kickplate: {
                              ...cabinet.kickplate,
                              setback: v,
                            },
                          })
                        }
                        className="w-full h-10 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                      />
                    </div>
                    {cabinet.kickplate.material === 'aluminium' && (
                      <div>
                        <label className="block text-[10px] text-zinc-500 mb-1">Finish</label>
                        <select
                          value={cabinet.kickplate.aluminiumFinish}
                          onChange={(e) =>
                            patch({
                              kickplate: {
                                ...cabinet.kickplate,
                                aluminiumFinish: e.target.value as AluminiumFinish,
                              },
                            })
                          }
                          className="w-full h-10 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                        >
                          <option value="brushed">Brushed</option>
                          <option value="silver">Silver</option>
                          <option value="black">Black</option>
                        </select>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-1">Mount Mode</label>
                      <select
                        value={cabinet.kickplate.mountMode ?? 'recessed'}
                        onChange={(e) =>
                          patch({
                            kickplate: {
                              ...cabinet.kickplate,
                              mountMode: e.target.value as KickplateMountMode,
                            },
                          })
                        }
                        className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                      >
                        <option value="recessed">Recessed</option>
                        <option value="flush">Flush (0 mm)</option>
                        <option value="custom">Custom Inset</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-1">Side Returns</label>
                      <select
                        value={cabinet.kickplate.includeReturns ?? 'auto'}
                        onChange={(e) =>
                          patch({
                            kickplate: {
                              ...cabinet.kickplate,
                              includeReturns: e.target.value as CabinetSpec['kickplate']['includeReturns'],
                            },
                          })
                        }
                        className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                      >
                        <option value="auto">Auto (Exposed Ends)</option>
                        <option value="both">Both (L + R)</option>
                        <option value="left">Left Only</option>
                        <option value="right">Right Only</option>
                        <option value="none">Front Only</option>
                      </select>
                    </div>
                  </div>
                  {cabinet.kickplate.mountMode === 'custom' && (
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-1">
                        Custom Kickplate Inset ({unit})
                      </label>
                      <DimensionInput
                        valueMm={cabinet.kickplate.customInset ?? cabinet.kickplate.setback}
                        unit={unit}
                        minMm={0}
                        maxMm={400}
                        onChangeMm={(v) =>
                          patch({ kickplate: { ...cabinet.kickplate, customInset: v } })
                        }
                        className="w-full h-9 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                      />
                    </div>
                  )}

                  {cabinet.kickplate.material === 'wood' && (
                    <div className="px-2.5 py-2 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 flex items-center justify-between gap-2 text-[11px]">
                      <span className="text-zinc-600 dark:text-zinc-300">
                        Kickplate:{' '}
                        <strong className="font-mono">
                          {cabinet.materials.kickplateThickness ?? cabinet.kickplate.woodThickness}mm
                          {' '}board ·{' '}
                          {cabinet.materials.kickplateEdgingThickness ??
                            cabinet.materials.edgingThickness}
                          mm edge
                        </strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => setTab('materials')}
                        className="text-amber-600 dark:text-amber-400 font-medium hover:underline cursor-pointer shrink-0"
                      >
                        Board &amp; Edging
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Automatic Plinth Box Support Frame */}
            {(() => {
              const pl = resolvePlinthSpec(cabinet);
              const sj = resolveSmartJoinSpec(cabinet);
              const floorStanding = isCabinetFloorStandingForPlinth(cabinet);
              const patchPlinth = (pPatch: Partial<PlinthSpec>) =>
                patch({ plinth: { ...pl, ...pPatch } });
              const patchSj = (sPatch: Partial<SmartJoinSpec>) =>
                patch({ smartJoin: { ...sj, ...sPatch } });

              return (
                <>
                  <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                    <button
                      type="button"
                      onClick={() => patchPlinth({ enabled: !pl.enabled })}
                      className={`w-full min-h-[42px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer ${
                        pl.enabled && floorStanding
                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                          : 'border-zinc-200 dark:border-zinc-700'
                      }`}
                    >
                      <span>Plinth Support Box Frame</span>
                      <span>{pl.enabled ? `${pl.material} · ${formatDim(pl.height, unit)}` : 'Off'}</span>
                    </button>

                    {pl.enabled && (
                      <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2.5">
                        <div className="grid grid-cols-2 gap-2">
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">Material</label>
                            <select
                              value={pl.material}
                              onChange={(e) => {
                                const mat = e.target.value as PlinthMaterial;
                                patchPlinth({
                                  material: mat,
                                  boardThickness: mat === 'timber' ? 22 : cabinet.materials.carcassThickness,
                                  railDepth: mat === 'timber' ? 45 : cabinet.materials.carcassThickness,
                                });
                              }}
                              className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                            >
                              <option value="melamine">Melamine Frame</option>
                              <option value="timber">Plinth Timber Frame</option>
                            </select>
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-1">Carcass Fixing</label>
                            <select
                              value={pl.fixingMethod}
                              onChange={(e) =>
                                patchPlinth({ fixingMethod: e.target.value as PlinthFixingMethod })
                              }
                              className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                            >
                              <option value="screwed_down_pocket">Screwed Down From Inside</option>
                              <option value="l_brackets">L-Brackets</option>
                              <option value="corner_brackets">Corner Blocks</option>
                              <option value="cam_dowel">Cam &amp; Dowel</option>
                            </select>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-0.5">Height ({unit})</label>
                            <DimensionInput
                              valueMm={pl.height}
                              unit={unit}
                              minMm={40}
                              maxMm={400}
                              onChangeMm={(v) => patchPlinth({ height: v })}
                              className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-0.5">Thick (mm)</label>
                            <NumberInput
                              value={pl.boardThickness}
                              min={12}
                              max={50}
                              decimals={0}
                              onChange={(v) => patchPlinth({ boardThickness: v })}
                              className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-0.5">Cross c/c (mm)</label>
                            <NumberInput
                              value={pl.crossSupportSpacing}
                              min={300}
                              max={900}
                              decimals={0}
                              onChange={(v) => patchPlinth({ crossSupportSpacing: v })}
                              className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-0.5">Front Inset</label>
                            <NumberInput
                              value={pl.frontInset}
                              min={0}
                              max={250}
                              decimals={0}
                              onChange={(v) => patchPlinth({ frontInset: v })}
                              className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-0.5">Side Inset</label>
                            <NumberInput
                              value={pl.sideInset}
                              min={0}
                              max={150}
                              decimals={0}
                              onChange={(v) => patchPlinth({ sideInset: v })}
                              className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                            />
                          </div>
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-0.5">Rear Inset</label>
                            <NumberInput
                              value={pl.rearInset}
                              min={0}
                              max={150}
                              decimals={0}
                              onChange={(v) => patchPlinth({ rearInset: v })}
                              className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                            />
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 pt-1 text-[11px]">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={pl.levellingFeet}
                              onChange={(e) => patchPlinth({ levellingFeet: e.target.checked })}
                              className="accent-amber-600"
                            />
                            <span>Adjustable Levelling Feet</span>
                          </label>
                          {pl.levellingFeet && (
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] text-zinc-500">H:</span>
                              <NumberInput
                                value={pl.levellingFootHeight}
                                min={10}
                                max={80}
                                decimals={0}
                                onChange={(v) => patchPlinth({ levellingFootHeight: v })}
                                className="w-14 h-7 px-1.5 rounded-md border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono text-center"
                              />
                              <span className="text-[10px] text-zinc-500">mm</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Smart Component Joining & 1-Piece Manufacturing */}
                  <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-zinc-800 dark:text-zinc-200">
                        Smart Component Joining (Continuous Runs)
                      </span>
                      <input
                        type="checkbox"
                        checked={sj.enabled}
                        onChange={(e) => patchSj({ enabled: e.target.checked })}
                        className="accent-amber-600 w-4 h-4 cursor-pointer"
                      />
                    </div>
                    {sj.enabled && (
                      <div className="p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 space-y-2 text-[11px]">
                        <div className="grid grid-cols-2 gap-1.5">
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={sj.combineKickplates}
                              onChange={(e) => patchSj({ combineKickplates: e.target.checked })}
                              className="accent-amber-600"
                            />
                            <span>Continuous Kickplate</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={sj.combinePlinthRails}
                              onChange={(e) => patchSj({ combinePlinthRails: e.target.checked })}
                              className="accent-amber-600"
                            />
                            <span>Continuous Plinth Rails</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={sj.combineTopFillers}
                              onChange={(e) => patchSj({ combineTopFillers: e.target.checked })}
                              className="accent-amber-600"
                            />
                            <span>Continuous Top Filler</span>
                          </label>
                          <label className="flex items-center gap-1.5 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={sj.combineCleats}
                              onChange={(e) => patchSj({ combineCleats: e.target.checked })}
                              className="accent-amber-600"
                            />
                            <span>Continuous Cleats</span>
                          </label>
                        </div>
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-0.5">
                            Manual Split Joint Offsets (mm from start, comma-separated, optional)
                          </label>
                          <input
                            type="text"
                            placeholder="Auto (prefers cabinet junctions over 2730mm)"
                            value={(sj.manualJointOffsetsMm ?? []).join(', ')}
                            onChange={(e) => {
                              const nums = e.target.value
                                .split(',')
                                .map((s) => Number(s.trim()))
                                .filter((n) => Number.isFinite(n) && n > 100);
                              patchSj({ manualJointOffsetsMm: nums.length > 0 ? nums : undefined });
                            }}
                            className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </>
              );
            })()}

            {/* Worktops & Kitchen Island Stone Tops */}
            {(cabinet.type === 'base' ||
              cabinet.type === 'drawer' ||
              cabinet.type === 'sink' ||
              cabinet.type === 'corner' ||
              cabinet.type === 'oven_hob' ||
              cabinet.type === 'bin' ||
              cabinet.type === 'spice_rack' ||
              cabinet.type === 'wine_wood' ||
              cabinet.type === 'wine_steel' ||
              cabinet.type === 'blind_corner' ||
              cabinet.type === 'washing_machine' ||
              cabinet.type === 'island') && (() => {
              const isIsland = cabinet.type === 'island';
              const wt = cabinet.worktop;
              const enabled = Boolean(wt?.enabled);
              const curMaterial: WorktopMaterial = isIsland
                ? wt?.material === 'granite'
                  ? 'granite'
                  : 'quartz'
                : wt?.material ?? 'formica';
              const availProfiles =
                curMaterial === 'formica' ? FORMICA_PROFILES : STONE_PROFILES;
              const curPattern = getWorktopPattern(wt?.patternId);
              const matPatterns = WORKTOP_PATTERNS.filter(
                (p) => p.material === curMaterial,
              );

              const ensureWorktop = (overrideMat?: WorktopMaterial) => {
                const mat = overrideMat ?? curMaterial;
                const pat = getDefaultPatternForWorktop(mat);
                return {
                  enabled: true,
                  material: mat,
                  profile: (mat === 'formica' ? 'bullnose_32' : 'pencil_20') as WorktopProfile,
                  patternId: pat.id,
                  thickness: mat === 'formica' ? 32 : 20,
                  overhangFront: 25,
                  overhangBack: isIsland ? (cabinet.depth >= 850 ? 280 : 0) : 0,
                  overhangLeft: 0,
                  overhangRight: 0,
                  backsplashHeight: isIsland ? 0 : 100,
                };
              };

              const updateWorktop = (partial: Partial<NonNullable<CabinetSpec['worktop']>>) =>
                patch({
                  worktop: {
                    ...(wt ?? ensureWorktop()),
                    ...partial,
                  },
                });

              return (
                <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      wt
                        ? updateWorktop({ enabled: !wt.enabled })
                        : patch({ worktop: ensureWorktop() })
                    }
                    className={`w-full min-h-[42px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer ${
                      enabled
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                        : 'border-zinc-200 dark:border-zinc-700'
                    }`}
                  >
                    <span>
                      {isIsland ? 'Island Countertop (Quartz / Granite)' : 'Countertop / Worktop'}
                    </span>
                    <span>{enabled ? curPattern.name : 'Off'}</span>
                  </button>

                  {enabled && wt && (
                    <div className="space-y-2.5 p-2.5 rounded-xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40">
                      <div className={`grid gap-1.5 ${isIsland ? 'grid-cols-2' : 'grid-cols-3'}`}>
                        {(isIsland
                          ? (['quartz', 'granite'] as const)
                          : (['formica', 'quartz', 'granite'] as const)
                        ).map((mat) => (
                          <button
                            key={mat}
                            type="button"
                            onClick={() => {
                              const defPat = getDefaultPatternForWorktop(mat);
                              setWorktopFilter('all');
                              updateWorktop({
                                material: mat,
                                patternId: defPat.id,
                                profile: mat === 'formica' ? 'bullnose_32' : 'pencil_20',
                                thickness: mat === 'formica' ? 32 : 20,
                              });
                            }}
                            className={`h-9 rounded-lg border text-[11px] font-medium cursor-pointer ${
                              curMaterial === mat
                                ? 'border-amber-500 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300'
                                : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                            }`}
                          >
                            {mat === 'formica'
                              ? 'Formica LifeSeal'
                              : mat === 'quartz'
                                ? 'Quartz'
                                : 'Granite'}
                          </button>
                        ))}
                      </div>

                      <div>
                        <label className="block text-[10px] text-zinc-500 mb-1">
                          Edge Profile &amp; Core
                        </label>
                        <select
                          value={wt.profile}
                          onChange={(e) => {
                            const prof = e.target.value as WorktopProfile;
                            const matchedProf = availProfiles.find((pr) => pr.id === prof);
                            updateWorktop({
                              profile: prof,
                              thickness: matchedProf?.thickness ?? wt.thickness,
                            });
                          }}
                          className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                        >
                          {availProfiles.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <div className="flex items-center justify-between mb-1">
                          <label className="text-[10px] text-zinc-500">
                            {curMaterial === 'formica'
                              ? `PG Bison Formica® LifeSeal® (${matPatterns.length})`
                              : curMaterial === 'quartz'
                                ? `Engineered Quartz Stone (${matPatterns.length})`
                                : `Natural SA Granite (${matPatterns.length})`}
                          </label>
                          <span className="text-[10px] font-mono text-zinc-500">
                            {curPattern.code}
                          </span>
                        </div>
                        {curMaterial === 'formica' && (
                          <div className="flex flex-wrap gap-1 mb-1.5">
                            {(['all', 'Stones & Structure', 'Woodgrains', 'Solid Colours'] as const).map(
                              (cat) => (
                                <button
                                  key={cat}
                                  type="button"
                                  onClick={() => setWorktopFilter(cat)}
                                  className={`px-2 py-0.5 rounded-md border text-[10px] font-medium cursor-pointer ${
                                    worktopFilter === cat ||
                                    (worktopFilter !== 'all' &&
                                      !['Stones & Structure', 'Woodgrains', 'Solid Colours'].includes(
                                        worktopFilter,
                                      ) &&
                                      cat === 'all')
                                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                                      : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 bg-white dark:bg-zinc-900'
                                  }`}
                                >
                                  {cat === 'all' ? 'All' : cat}
                                </button>
                              ),
                            )}
                          </div>
                        )}
                        {curMaterial === 'quartz' && (
                          <div className="flex flex-wrap gap-1 mb-1.5">
                            {(['all', 'Caesarstone', 'Eezi Quartz'] as const).map((brand) => (
                              <button
                                key={brand}
                                type="button"
                                onClick={() => setWorktopFilter(brand)}
                                className={`px-2 py-0.5 rounded-md border text-[10px] font-medium cursor-pointer ${
                                  worktopFilter === brand ||
                                  (worktopFilter !== 'all' &&
                                    !['Caesarstone', 'Eezi Quartz'].includes(worktopFilter) &&
                                    brand === 'all')
                                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                                    : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 bg-white dark:bg-zinc-900'
                                }`}
                              >
                                {brand === 'all' ? 'All Slabs' : brand}
                              </button>
                            ))}
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-0.5">
                          {matPatterns
                            .filter((pat) => {
                              if (worktopFilter === 'all') return true;
                              if (curMaterial === 'formica') {
                                return (
                                  !['Stones & Structure', 'Woodgrains', 'Solid Colours'].includes(
                                    worktopFilter,
                                  ) || pat.category === worktopFilter
                                );
                              }
                              if (curMaterial === 'quartz') {
                                return (
                                  !['Caesarstone', 'Eezi Quartz'].includes(worktopFilter) ||
                                  (pat.category ?? '').includes(worktopFilter)
                                );
                              }
                              return true;
                            })
                            .map((pat) => {
                              const sel = wt.patternId === pat.id || curPattern.id === pat.id;
                              return (
                                <button
                                  key={pat.id}
                                  type="button"
                                  onClick={() => updateWorktop({ patternId: pat.id })}
                                  className={`p-1.5 rounded-lg border flex items-center gap-2 text-left cursor-pointer ${
                                    sel
                                      ? 'border-amber-500 ring-1 ring-amber-500 bg-amber-50/70 dark:bg-amber-950/30'
                                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                                  }`}
                                >
                                  <span
                                    className="w-5 h-5 rounded-md border border-black/15 shrink-0"
                                    style={{ backgroundColor: pat.hex }}
                                  />
                                  <div className="min-w-0 flex-1">
                                    <div className="text-[11px] font-medium truncate">
                                      {pat.name}
                                    </div>
                                    <div className="text-[9px] text-zinc-500 truncate">
                                      {pat.category ?? pat.finish}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-0.5">
                            Thick (mm)
                          </label>
                          <NumberInput
                            value={wt.thickness}
                            min={12}
                            max={80}
                            decimals={0}
                            onChange={(v) => updateWorktop({ thickness: v })}
                            className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-zinc-500 mb-0.5">
                            Front Over ({unit})
                          </label>
                          <DimensionInput
                            valueMm={wt.overhangFront}
                            unit={unit}
                            minMm={0}
                            maxMm={300}
                            onChangeMm={(v) => updateWorktop({ overhangFront: v })}
                            className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                          />
                        </div>
                        {isIsland ? (
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-0.5">
                              Seating Over ({unit})
                            </label>
                            <DimensionInput
                              valueMm={wt.overhangBack}
                              unit={unit}
                              minMm={0}
                              maxMm={500}
                              onChangeMm={(v) => updateWorktop({ overhangBack: v })}
                              className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                            />
                          </div>
                        ) : (
                          <div>
                            <label className="block text-[10px] text-zinc-500 mb-0.5">
                              Upstand ({unit})
                            </label>
                            <DimensionInput
                              valueMm={wt.backsplashHeight ?? 0}
                              unit={unit}
                              minMm={0}
                              maxMm={300}
                              onChangeMm={(v) => updateWorktop({ backsplashHeight: v })}
                              className="w-full h-9 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                            />
                          </div>
                        )}
                      </div>

                      {!isIsland && (() => {
                        const slabLen = wt.slabLengthMm ?? 3600;
                        const slabWid = wt.slabWidthMm ?? 600;
                        const plans = optimizeRunWorktops(run);
                        const applyStockSlabsToRun = (nextLen: number, nextWid: number) => {
                          onUpdateRun({
                            cabinets: run.cabinets.map((rc) =>
                              rc.worktop?.enabled
                                ? {
                                    ...rc,
                                    worktop: {
                                      ...rc.worktop,
                                      slabLengthMm: nextLen,
                                      slabWidthMm: nextWid,
                                    },
                                  }
                                : rc,
                            ),
                          });
                        };

                        return (
                          <div className="pt-2.5 border-t border-zinc-200 dark:border-zinc-700 space-y-2">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-semibold text-zinc-800 dark:text-zinc-200">
                                Stock Worktop Optimization (3600 × 600–900 mm)
                              </span>
                              <button
                                type="button"
                                onClick={() => applyStockSlabsToRun(slabLen, slabWid)}
                                className="text-[10px] font-semibold text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                              >
                                Recalculate &amp; Save
                              </button>
                            </div>
                            <div className="flex flex-wrap gap-1">
                              {[600, 650, 750, 900].map((presetW) => (
                                <button
                                  key={presetW}
                                  type="button"
                                  onClick={() => applyStockSlabsToRun(slabLen, presetW)}
                                  className={`px-2 py-1 rounded-md border text-[10px] font-mono cursor-pointer ${
                                    Math.abs(slabWid - presetW) < 2
                                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                                      : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900'
                                  }`}
                                >
                                  {presetW}mm
                                </button>
                              ))}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <label className="block text-[10px] text-zinc-500 mb-0.5">
                                  Stock Slab L ({unit})
                                </label>
                                <DimensionInput
                                  valueMm={slabLen}
                                  unit={unit}
                                  minMm={1800}
                                  maxMm={4200}
                                  onChangeMm={(v) => applyStockSlabsToRun(v, slabWid)}
                                  className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                                />
                              </div>
                              <div>
                                <label className="block text-[10px] text-zinc-500 mb-0.5">
                                  Slab Width 600–900 ({unit})
                                </label>
                                <DimensionInput
                                  valueMm={slabWid}
                                  unit={unit}
                                  minMm={600}
                                  maxMm={900}
                                  onChangeMm={(v) => applyStockSlabsToRun(slabLen, v)}
                                  className="w-full h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                                />
                              </div>
                            </div>
                            {plans.length > 0 && (
                              <div className="rounded-lg bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 p-2 space-y-1 text-[10px]">
                                {plans.map((pl, pi) => (
                                  <div key={pi} className="space-y-0.5">
                                    <div className="font-semibold text-zinc-800 dark:text-zinc-100">
                                      {pl.stockSlabsRequired} × {formatDimValue(pl.stockSlabLengthMm, unit)}×{formatDimValue(pl.stockSlabWidthMm, unit)} · Waste {pl.wastePercent}%
                                    </div>
                                    <div className="font-mono text-zinc-500">
                                      {pl.pieces.map((pc) => `${formatDimValue(pc.lengthMm, unit)}`).join(' + ')}
                                    </div>
                                    {pl.savingNotes[0] && (
                                      <div className="text-emerald-700 dark:text-emerald-300">
                                        {pl.savingNotes[0]}
                                      </div>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              );
            })()}

            {/* Top Filler */}
            <div className="pt-3 border-t border-zinc-100 dark:border-zinc-800 space-y-2.5">
              <button
                type="button"
                onClick={() =>
                  patch({
                    topFiller: { ...cabinet.topFiller, enabled: !cabinet.topFiller.enabled },
                  })
                }
                className={`w-full min-h-[42px] px-3 rounded-xl border text-xs font-medium flex items-center justify-between cursor-pointer ${
                  cabinet.topFiller.enabled
                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-amber-500 dark:text-zinc-950'
                    : 'border-zinc-200 dark:border-zinc-700'
                }`}
              >
                <span>Top Ceiling Filler / Bulkhead</span>
                <span>{cabinet.topFiller.enabled ? 'Enabled' : 'Off'}</span>
              </button>

              {cabinet.topFiller.enabled && (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-zinc-50 dark:bg-zinc-800/70">
                    <span className="text-zinc-600 dark:text-zinc-300">
                      Ceiling Gap: <strong className="font-mono">{formatDim(autoTopGap, unit)}</strong>
                    </span>
                    <label className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={cabinet.topFiller.autoHeight}
                        onChange={(e) =>
                          patch({
                            topFiller: { ...cabinet.topFiller, autoHeight: e.target.checked },
                          })
                        }
                        className="accent-amber-600"
                      />
                      <span>Auto</span>
                    </label>
                  </div>

                  <div className={`grid gap-2 ${cabinet.topFiller.autoHeight ? 'grid-cols-2' : 'grid-cols-3'}`}>
                    {!cabinet.topFiller.autoHeight && (
                      <div>
                        <label className="block text-[10px] text-zinc-500 mb-1">
                          Height ({unit})
                        </label>
                        <DimensionInput
                          valueMm={cabinet.topFiller.manualHeight}
                          unit={unit}
                          minMm={10}
                          maxMm={2000}
                          onChangeMm={(v) =>
                            patch({
                              topFiller: {
                                ...cabinet.topFiller,
                                manualHeight: v,
                              },
                            })
                          }
                          className="w-full h-10 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                        />
                      </div>
                    )}
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-1">
                        Scribe (+{unit})
                      </label>
                      <DimensionInput
                        valueMm={cabinet.topFiller.scribeAllowance}
                        unit={unit}
                        minMm={0}
                        maxMm={200}
                        onChangeMm={(v) =>
                          patch({
                            topFiller: {
                              ...cabinet.topFiller,
                              scribeAllowance: v,
                            },
                          })
                        }
                        className="w-full h-10 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-zinc-500 mb-1">
                        Setback ({unit})
                      </label>
                      <DimensionInput
                        valueMm={cabinet.topFiller.setback}
                        unit={unit}
                        minMm={0}
                        maxMm={500}
                        onChangeMm={(v) =>
                          patch({
                            topFiller: {
                              ...cabinet.topFiller,
                              setback: v,
                            },
                          })
                        }
                        className="w-full h-10 px-2 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                      />
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onOpenColorPicker('topFillerColorId')}
                    className="w-full min-h-[40px] px-2.5 py-1.5 rounded-xl border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 flex items-center gap-2.5 text-left cursor-pointer"
                  >
                    <span
                      className="w-5 h-5 rounded-md border border-black/15 shrink-0"
                      style={{ backgroundColor: topFillerCol?.hex ?? '#E5E0D5' }}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-[10px] text-zinc-500">
                        Top Filler Colour ({cabinet.topFiller.colorId ? 'Custom' : cabinet.topFiller.useDoorColor ? 'Doors' : 'Carcass'})
                      </div>
                      <div className="text-xs font-medium text-zinc-900 dark:text-zinc-100 truncate">
                        {topFillerCol?.name ?? 'Select Colour'}
                      </div>
                    </div>
                    <Palette className="w-3.5 h-3.5 text-zinc-400 shrink-0" />
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
