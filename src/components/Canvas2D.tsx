import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, FileText, Maximize2, ZoomIn, ZoomOut } from 'lucide-react';
import {
  computeCabinetBayLayout,
  generateCabinetPanels,
  getCabinetTotalFootprint,
  getDoorHingeDirection,
  getEffectiveHangingRailWorldY,
  getIslandBoxZSpan,
} from '../engine/geometry';
import { getBackSettings, resolveBackConstruction } from '../engine/backPanel';
import {
  buildCarcassToPlinthFixingPoints,
  buildHandleDrillingEntry,
  buildKickplateScrewPoints,
  evaluateDoorHingeCountAndWarnings,
  evaluateDrawerRunnerForOpening,
  isCabinetFloorStandingForPlinth,
  resolveCleatSpec,
  resolveKickplateInsetFromFront,
  resolvePlinthSpec,
} from '../engine/hardwareEngine';
import { export2DCanvasToPDF } from '../engine/pdfExport';
import {
  buildColorLookupMap,
  MASONITE_STANDARD_COLOR_HEX,
  MASONITE_WHITE_FACE_HEX,
} from '../data/pgBisonColors';
import { getHandleColorOption } from '../data/wallPaintColors';
import { getWorktopPattern } from '../data/worktopColors';
import { CabinetSpec, CompanyProfile, DisplayUnit, MelamineColor, Project, RoomRun, View2DMode } from '../types';
import { formatDim, formatDimValue, formatDimsPair } from '../utils/units';

interface Canvas2DProps {
  project: Project;
  run: RoomRun;
  colors: MelamineColor[];
  unit: DisplayUnit;
  selectedCabinetId: string | null;
  onSelectCabinet: (id: string | null) => void;
  theme: 'light' | 'dark';
  company?: CompanyProfile;
}

export const Canvas2D: React.FC<Canvas2DProps> = ({
  project,
  run,
  colors,
  unit,
  selectedCabinetId,
  onSelectCabinet,
  theme,
  company,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<View2DMode>('elevation');
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origPanX: number;
    origPanY: number;
    moved: boolean;
  }>({ active: false, startX: 0, startY: 0, origPanX: 0, origPanY: 0, moved: false });

  // Store hitboxes for tap-to-select
  const hitboxesRef = useRef<
    { id: string; x1: number; y1: number; x2: number; y2: number }[]
  >([]);

  const resetView = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  const drawScene = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cssW = container.clientWidth;
    const cssH = container.clientHeight;
    if (cssW <= 0 || cssH <= 0) return;

    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.save();
    ctx.scale(dpr, dpr);

    const isDark = theme === 'dark';
    const bgCol = isDark ? '#141518' : '#F8F7F4';
    const gridCol = isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.04)';
    const wallStroke = isDark ? '#52525B' : '#71717A';
    const wallFill = run.wallColor || (isDark ? '#1E2025' : '#EFECE5');
    const inkCol = isDark ? '#E4E4E7' : '#18181B';
    const mutedInk = isDark ? '#A1A1AA' : '#52525B';
    const dimCol = isDark ? '#38BDF8' : '#0F766E';
    const selectCol = '#D97706';

    ctx.fillStyle = bgCol;
    ctx.fillRect(0, 0, cssW, cssH);

    // Subtle CAD grid
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    const step = 28;
    for (let gx = (pan.x % step + step) % step; gx < cssW; gx += step) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, cssH);
      ctx.stroke();
    }
    for (let gy = (pan.y % step + step) % step; gy < cssH; gy += step) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(cssW, gy);
      ctx.stroke();
    }

    const colorMap = buildColorLookupMap(colors);

    const isStandardMode = mode === 'elevation' || mode === 'plan';

    // World bounds (mm)
    const maxCabZ = run.cabinets.reduce((acc, c) => {
      const cz = c.z ?? c.islandZ ?? 0;
      const span =
        c.type === 'corner' || c.type === 'grocery_corner' || c.type === 'corner_wall'
          ? Math.max(c.depth, c.cornerReturnLength ?? 900)
          : Math.max(c.width, c.depth);
      return Math.max(acc, cz + span + 250);
    }, 1200);
    const worldW = Math.max(1200, run.wallWidth);
    const worldH =
      mode === 'elevation'
        ? Math.max(1200, run.wallHeight)
        : Math.max(1200, run.roomDepth, maxCabZ);

    const padX = 76;
    const padY = 66;
    const baseScale = Math.min((cssW - padX * 2) / worldW, (cssH - padY * 2) / worldH);
    const scale = baseScale * zoom;

    const originX = (cssW - worldW * scale) / 2 + pan.x;
    const originY =
      mode === 'elevation'
        ? (cssH + worldH * scale) / 2 + pan.y // Y=0 is floor at bottom
        : (cssH - worldH * scale) / 2 + pan.y; // Y=0 is back wall at top

    const toScreenX = (mmX: number) => originX + mmX * scale;
    const toScreenY = (mmY: number) =>
      mode === 'elevation' ? originY - mmY * scale : originY + mmY * scale;

    const drawDim = (
      x1: number,
      y1: number,
      x2: number,
      y2: number,
      label: string,
      offset = 0,
      vertical = false,
    ) => {
      ctx.save();
      ctx.strokeStyle = dimCol;
      ctx.fillStyle = dimCol;
      ctx.lineWidth = 1;
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';

      const dx1 = vertical ? x1 + offset : x1;
      const dy1 = vertical ? y1 : y1 + offset;
      const dx2 = vertical ? x2 + offset : x2;
      const dy2 = vertical ? y2 : y2 + offset;

      ctx.globalAlpha = 0.45;
      ctx.beginPath();
      ctx.moveTo(x1, y1);
      ctx.lineTo(dx1, dy1);
      ctx.moveTo(x2, y2);
      ctx.lineTo(dx2, dy2);
      ctx.stroke();

      ctx.globalAlpha = 0.9;
      ctx.beginPath();
      ctx.moveTo(dx1, dy1);
      ctx.lineTo(dx2, dy2);
      ctx.stroke();

      const t = 3.5;
      ctx.beginPath();
      ctx.moveTo(dx1 - t, dy1 - t);
      ctx.lineTo(dx1 + t, dy1 + t);
      ctx.moveTo(dx2 - t, dy2 - t);
      ctx.lineTo(dx2 + t, dy2 + t);
      ctx.stroke();

      const mx = (dx1 + dx2) / 2;
      const my = (dy1 + dy2) / 2;
      const textW = ctx.measureText(label).width + 8;

      if (vertical) {
        ctx.translate(mx, my);
        ctx.rotate(-Math.PI / 2);
        ctx.fillStyle = bgCol;
        ctx.fillRect(-textW / 2, -7, textW, 14);
        ctx.fillStyle = dimCol;
        ctx.fillText(label, 0, 0);
      } else {
        ctx.fillStyle = bgCol;
        ctx.fillRect(mx - textW / 2, my - 7, textW, 14);
        ctx.fillStyle = dimCol;
        ctx.fillText(label, mx, my);
      }
      ctx.restore();
    };

    const newHitboxes: typeof hitboxesRef.current = [];

    if (!isStandardMode) {
      const targetCabs: CabinetSpec[] = selectedCabinetId
        ? run.cabinets.filter((c) => c.id === selectedCabinetId)
        : run.cabinets;

      if (targetCabs.length === 0) {
        ctx.fillStyle = mutedInk;
        ctx.font = '500 12px "Plus Jakarta Sans", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Add a cabinet unit to view technical drawings.', cssW / 2, cssH / 2);
        hitboxesRef.current = [];
        ctx.restore();
        return;
      }

      const modeTitles: Record<View2DMode, string> = {
        elevation: 'Front Elevation',
        plan: 'Top / Plan View',
        side: 'Side Cross-Section (Plinth, Carcass, Cleats & Masonite)',
        exploded: '2D Technical Exploded Layout',
        plinth: 'Plinth Box Plan & Kickplate Fixing Details',
        cleats: 'Structural Cleats & Fixing Layout',
        drilling: 'Handle Drilling & Hinge Cup Schedule',
        runners: 'Drawer Runners & Box Clearances Schematic',
      };

      ctx.fillStyle = inkCol;
      ctx.font = '600 12px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText(modeTitles[mode], 18 + pan.x * 0.25, 22);
      ctx.fillStyle = mutedInk;
      ctx.font = '500 10px "JetBrains Mono", monospace';
      ctx.fillText(
        `${selectedCabinetId ? targetCabs[0].name : `All ${targetCabs.length} units in ${run.name}`} · Tap background to show all`,
        18 + pan.x * 0.25,
        37,
      );

      if (mode === 'runners') {
        const drawerCabs = targetCabs.filter((c) => c.drawerCount > 0);
        if (drawerCabs.length === 0) {
          ctx.fillStyle = mutedInk;
          ctx.font = '500 12px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText('No drawers configured in the selected scope.', cssW / 2, cssH / 2);
          hitboxesRef.current = [];
          ctx.restore();
          return;
        }
        const cardW = Math.min(540, cssW - 40);
        const startX = Math.max(20, (cssW - cardW) / 2 + pan.x);
        let curY = 58 + pan.y;

        for (const cab of drawerCabs) {
          const tc = cab.materials.carcassThickness || 16;
          const bayLayout = computeCabinetBayLayout(cab);
          const { boxDepth } = getIslandBoxZSpan(cab);
          const backInfo = resolveBackConstruction({ ...cab, depth: boxDepth });
          const usableInnerDepth = backInfo.usableInnerDepth;
          const openingW = Math.max(120, Math.round(bayLayout.bayWidths[0] ?? cab.width - 2 * tc));
          const ev = evaluateDrawerRunnerForOpening(
            cab,
            openingW,
            usableInnerDepth,
            !cab.drawersExternal,
          );
          const boxH = Math.round(145 * Math.min(1.4, Math.max(0.85, zoom)));

          ctx.fillStyle = isDark ? '#1B1D22' : '#FFFFFF';
          ctx.strokeStyle = cab.id === selectedCabinetId ? selectCol : wallStroke;
          ctx.lineWidth = cab.id === selectedCabinetId ? 2 : 1;
          ctx.beginPath();
          ctx.roundRect(startX, curY, cardW, boxH, 10);
          ctx.fill();
          ctx.stroke();
          newHitboxes.push({ id: cab.id, x1: startX, y1: curY, x2: startX + cardW, y2: curY + boxH });

          ctx.fillStyle = inkCol;
          ctx.font = '600 11px "Plus Jakarta Sans", sans-serif';
          ctx.fillText(
            `${cab.name} · ${cab.drawerCount}× ${cab.drawersExternal ? 'External' : 'Internal'} Drawers`,
            startX + 12,
            curY + 20,
          );
          ctx.fillStyle = dimCol;
          ctx.font = '500 10px "JetBrains Mono", monospace';
          ctx.fillText(
            `${ev.model.name} · ${ev.runnerLengthMm}mm Runner · Side Clear ${ev.sideClearanceMm}mm/side (${ev.widthClearanceMm}mm total)`,
            startX + 12,
            curY + 35,
          );

          // Top-down schematic of opening vs drawer box
          const schX = startX + 24;
          const schY = curY + 52;
          const schW = cardW * 0.44;
          const schH = Math.max(54, boxH - 68);
          // Outer opening
          ctx.strokeStyle = mutedInk;
          ctx.lineWidth = 1.2;
          ctx.strokeRect(schX, schY, schW, schH);
          // Side clearance strips
          const gapPx = Math.max(5, Math.min(18, (ev.sideClearanceMm / Math.max(200, openingW)) * schW * 3));
          ctx.fillStyle = ev.model.mountKind === 'undermount' ? 'rgba(13,148,136,0.28)' : 'rgba(217,119,6,0.24)';
          ctx.fillRect(schX + 1, schY + 2, gapPx, schH - 4);
          ctx.fillRect(schX + schW - gapPx - 1, schY + 2, gapPx, schH - 4);
          // Drawer box inside
          ctx.fillStyle = isDark ? '#2E3138' : '#EFE9DE';
          ctx.fillRect(schX + gapPx + 2, schY + 4, Math.max(20, schW - 2 * gapPx - 4), schH - 12);
          ctx.strokeStyle = inkCol;
          ctx.strokeRect(schX + gapPx + 2, schY + 4, Math.max(20, schW - 2 * gapPx - 4), schH - 12);

          ctx.fillStyle = inkCol;
          ctx.font = '600 10px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`Box W ${formatDimValue(ev.boxWidthMm, unit)} × D ${formatDimValue(ev.boxDepthMm, unit)}`, schX + schW / 2, schY + schH / 2 + 2);
          ctx.textAlign = 'left';

          // Right summary column
          const rx = startX + cardW * 0.52;
          ctx.fillStyle = mutedInk;
          ctx.font = '500 10px "JetBrains Mono", monospace';
          ctx.fillText(`Opening Width:  ${formatDim(openingW, unit)}`, rx, curY + 64);
          ctx.fillText(`Usable Depth:   ${formatDim(usableInnerDepth, unit)}`, rx, curY + 79);
          ctx.fillText(`Drawer Box W:   ${formatDim(ev.boxWidthMm, unit)}`, rx, curY + 94);
          ctx.fillText(`Drawer Box D:   ${formatDim(ev.boxDepthMm, unit)}`, rx, curY + 109);
          ctx.fillStyle = ev.warnings.length > 0 ? '#DC2626' : '#0F766E';
          ctx.fillText(
            ev.warnings.length > 0 ? `! ${ev.warnings[0].slice(0, 42)}...` : `Accessories: ${ev.model.accessoriesPerPair.slice(0, 38)}`,
            rx,
            curY + 125,
          );

          curY += boxH + 14;
        }

        hitboxesRef.current = newHitboxes;
        ctx.restore();
        return;
      }

      if (mode === 'drilling') {
        const cols = Math.max(1, Math.min(3, targetCabs.length));
        const slotW = (cssW - 48) / cols;
        const maxH = Math.max(1200, ...targetCabs.map((c) => c.height + (c.kickplate.enabled ? c.kickplate.height : 0)));
        const drScale = Math.min((slotW - 40) / Math.max(600, ...targetCabs.map((c) => c.width)), (cssH - 120) / maxH) * zoom;

        targetCabs.forEach((cab, idx) => {
          const cx = 24 + idx * slotW + slotW / 2 + pan.x;
          const panels = generateCabinetPanels(cab, run, colors, project.sheetSettings);
          const cabLeftX = cx - (cab.width * drScale) / 2;
          const floorY = cssH - 48 + pan.y;
          const xMm = (m: number) => cabLeftX + m * drScale;
          const yMm = (m: number) => floorY - (m - cab.elevation) * drScale;

          const fronts = panels.filter((p) => p.category === 'door' || p.partKey.startsWith('drawer_front_'));
          for (const p of fronts) {
            const fx = xMm(p.x);
            const fy = yMm(p.y + p.h);
            const fw = p.w * drScale;
            const fh = p.h * drScale;
            ctx.fillStyle = colorMap.get(p.colorId)?.hex ?? '#E5E0D5';
            ctx.fillRect(fx, fy, fw, fh);
            ctx.strokeStyle = cab.id === selectedCabinetId ? selectCol : inkCol;
            ctx.lineWidth = cab.id === selectedCabinetId ? 1.8 : 1;
            ctx.strokeRect(fx, fy, fw, fh);

            // Hinge cup positions
            if (p.category === 'door' && p.hingeYs && p.hingeYs.length > 0) {
              const isLeft = p.animRole === 'door_left' || p.animRole === 'top_door_left' || p.animRole === 'corner_door_z';
              const cupX = isLeft ? fx + Math.max(5, 22 * drScale) : fx + fw - Math.max(5, 22 * drScale);
              const hingeEval = evaluateDoorHingeCountAndWarnings(cab, p.name, p.w, p.h, p.hingeYs);
              for (const hy of p.hingeYs) {
                const cy = yMm(hy);
                ctx.beginPath();
                ctx.arc(cupX, cy, Math.max(3.5, 17.5 * drScale), 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(217,119,6,0.28)';
                ctx.fill();
                ctx.strokeStyle = '#B45309';
                ctx.lineWidth = 1.2;
                ctx.stroke();
              }
              ctx.fillStyle = inkCol;
              ctx.font = '500 8px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.fillText(`${hingeEval.qty}×Ø35 K=${hingeEval.model.cupSetbackRecommendedMm}`, fx + fw / 2, fy + fh - 6);
            }

            // Handle drilling coordinates
            const role = (p.animRole === 'door_left' || p.animRole === 'door_right' || p.animRole === 'top_door_left' || p.animRole === 'top_door_right' || p.animRole === 'corner_door_z' || p.animRole === 'corner_door_x') ? p.animRole : 'drawer';
            const drill = buildHandleDrillingEntry(cab, colors, p.name, p.w, p.h, role, p.y);
            for (const h of drill.holes) {
              const hx = fx + h.xFromLeftMm * drScale;
              const hy = fy + fh - h.yFromBottomMm * drScale;
              ctx.beginPath();
              ctx.arc(hx, hy, 3, 0, Math.PI * 2);
              ctx.fillStyle = '#0F766E';
              ctx.fill();
            }
            if (drill.holes.length > 0) {
              const h0 = drill.holes[0];
              ctx.fillStyle = dimCol;
              ctx.font = '600 8px "JetBrains Mono", monospace';
              ctx.textAlign = 'center';
              ctx.fillText(
                `${drill.ctcMm > 0 ? `${drill.ctcMm}CTC` : 'Knob'} (${h0.xFromLeftMm},${h0.yFromBottomMm})`,
                fx + fw / 2,
                fy + 13,
              );
            }
          }

          newHitboxes.push({
            id: cab.id,
            x1: cabLeftX,
            y1: floorY - (cab.height + 160) * drScale,
            x2: cabLeftX + cab.width * drScale,
            y2: floorY,
          });
          ctx.fillStyle = inkCol;
          ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(cab.name, cx, floorY + 16);
        });

        hitboxesRef.current = newHitboxes;
        ctx.restore();
        return;
      }

      if (mode === 'plinth') {
        const totalW = Math.max(800, run.wallWidth);
        const maxD = Math.max(700, ...targetCabs.map((c) => c.depth));
        const pScale = Math.min((cssW - 140) / totalW, (cssH - 150) / (maxD + 260)) * zoom;
        const ox = (cssW - totalW * pScale) / 2 + pan.x;
        const oz = 90 + pan.y;
        const px = (m: number) => ox + m * pScale;
        const pz = (m: number) => oz + m * pScale;

        for (const cab of targetCabs) {
          const fp = getCabinetTotalFootprint(cab);
          const cabX0 = cab.x + fp.leftOffset;
          const cabZ0 = cab.z ?? 0;
          const x1 = px(cabX0);
          const z1 = pz(cabZ0);
          const cw = cab.width * pScale;
          const cd = cab.depth * pScale;

          // Carcass footprint dashed
          ctx.save();
          ctx.setLineDash([4, 3]);
          ctx.strokeStyle = mutedInk;
          ctx.strokeRect(x1, z1, cw, cd);
          ctx.restore();
          newHitboxes.push({ id: cab.id, x1, y1: z1, x2: x1 + cw, y2: z1 + cd });

          if (isCabinetFloorStandingForPlinth(cab)) {
            const plinth = resolvePlinthSpec(cab);
            const panels = generateCabinetPanels(cab, run, colors, project.sheetSettings);
            const plinthPanels = panels.filter((p) => p.category === 'plinth' || p.category === 'kickplate');
            for (const pp of plinthPanels) {
              ctx.fillStyle =
                pp.category === 'kickplate'
                  ? 'rgba(217, 119, 6, 0.42)'
                  : plinth.material === 'timber'
                    ? 'rgba(180, 128, 72, 0.55)'
                    : 'rgba(13, 148, 136, 0.35)';
              ctx.fillRect(px(cab.x + pp.x), pz(cabZ0 + pp.z), Math.max(3, pp.w * pScale), Math.max(3, pp.d * pScale));
              ctx.strokeStyle = cab.id === selectedCabinetId ? selectCol : inkCol;
              ctx.lineWidth = 1;
              ctx.strokeRect(px(cab.x + pp.x), pz(cabZ0 + pp.z), Math.max(3, pp.w * pScale), Math.max(3, pp.d * pScale));

              // Levelling feet circles at left/right + intermediate rail ends
              if (plinth.levellingFeet && pp.category === 'plinth' && pp.plinthRole === 'front_rail') {
                const footXs = [pp.x + 25, pp.x + pp.w - 25];
                for (const fxMm of footXs) {
                  ctx.beginPath();
                  ctx.arc(px(cab.x + fxMm), pz(cabZ0 + pp.z + pp.d / 2), 4.5, 0, Math.PI * 2);
                  ctx.fillStyle = '#18181B';
                  ctx.fill();
                  ctx.strokeStyle = '#F59E0B';
                  ctx.stroke();
                }
              }
            }

            // Carcass-to-plinth screw positions (safe of hinges & runners)
            const fixPts = buildCarcassToPlinthFixingPoints(cab, plinth, 0, 0);
            for (const pt of fixPts) {
              const fx = px(cabX0 + pt.x);
              const fz = pz(cabZ0 + pt.z);
              ctx.beginPath();
              ctx.arc(fx, fz, 2.8, 0, Math.PI * 2);
              ctx.fillStyle = '#0F766E';
              ctx.fill();
            }

            // Kickplate screw positions along front rail
            const kickInset = resolveKickplateInsetFromFront(cab);
            const kPts = buildKickplateScrewPoints(0, cab.width, 0, plinth.height, cab.depth - kickInset);
            for (const kp of kPts) {
              const fx = px(cabX0 + kp.x);
              const fz = pz(cabZ0 + kp.z);
              ctx.fillStyle = '#DC2626';
              ctx.fillRect(fx - 2, fz - 2, 4, 4);
            }

            ctx.fillStyle = inkCol;
            ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(
              `${cab.name} Plinth (${plinth.material}, H=${formatDim(plinth.height, unit)}, c/c<=${plinth.crossSupportSpacing}mm)`,
              x1 + cw / 2,
              z1 + cd + 16,
            );
          } else {
            ctx.fillStyle = mutedInk;
            ctx.font = '500 10px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText(`${cab.name} (Wall/No Plinth)`, x1 + cw / 2, z1 + cd / 2);
          }
        }

        // Legend at bottom
        ctx.fillStyle = mutedInk;
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('● Green: Carcass-to-Plinth screws (>=75mm clear of gables)   ■ Red: Removable Kickplate fixings   ◯ Black/Amber: Adjustable feet', 20, cssH - 18);

        hitboxesRef.current = newHitboxes;
        ctx.restore();
        return;
      }

      if (mode === 'cleats') {
        const worldClW = Math.max(1000, run.wallWidth);
        const worldClH = Math.max(1200, run.wallHeight);
        const cScale = Math.min((cssW - 140) / worldClW, (cssH - 130) / worldClH) * zoom;
        const ox = (cssW - worldClW * cScale) / 2 + pan.x;
        const oy = (cssH + worldClH * cScale) / 2 + pan.y;
        const cxMm = (m: number) => ox + m * cScale;
        const cyMm = (m: number) => oy - m * cScale;

        for (const cab of targetCabs) {
          const panels = generateCabinetPanels(cab, run, colors, project.sheetSettings);
          const fp = getCabinetTotalFootprint(cab);
          const bx1 = cxMm(cab.x);
          const bx2 = cxMm(cab.x + fp.totalWidth);
          const by1 = cyMm(fp.topY);
          const by2 = cyMm(cab.elevation);
          newHitboxes.push({ id: cab.id, x1: bx1, y1: by1, x2: bx2, y2: by2 });

          // Carcass wireframe + internal shelves & dividers
          for (const p of panels) {
            if (p.category === 'carcass' || p.category === 'shelf') {
              const px = cxMm(cab.x + p.x);
              const py = cyMm(p.y + p.h);
              const pw = p.w * cScale;
              const ph = p.h * cScale;
              ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.22)' : 'rgba(24,24,27,0.28)';
              ctx.lineWidth = 0.9;
              ctx.strokeRect(px, py, pw, ph);
            }
          }

          // Structural cleats highlighted
          const cleats = panels.filter((p) => p.category === 'cleat');
          const clSpec = resolveCleatSpec(cab);
          for (const cl of cleats) {
            const px = cxMm(cab.x + cl.x);
            const py = cyMm(cl.y + cl.h);
            const pw = Math.max(4, cl.w * cScale);
            const ph = Math.max(4, cl.h * cScale);
            ctx.fillStyle = clSpec.material === 'timber' ? '#C28E54' : '#0F766E';
            ctx.fillRect(px, py, pw, ph);
            ctx.strokeStyle = inkCol;
            ctx.lineWidth = 1;
            ctx.strokeRect(px, py, pw, ph);

            // Screw centers along cleat
            const sCount = Math.max(2, Math.floor(cl.w / (clSpec.screwSpacingMm ?? 300)) + 1);
            for (let si = 0; si < sCount; si++) {
              const sx = sCount === 1 ? px + pw / 2 : px + 8 + ((pw - 16) * si) / (sCount - 1);
              ctx.beginPath();
              ctx.arc(sx, py + ph / 2, 2.2, 0, Math.PI * 2);
              ctx.fillStyle = '#FEF3C7';
              ctx.fill();
              ctx.strokeStyle = '#78350F';
              ctx.stroke();
            }
          }

          ctx.fillStyle = inkCol;
          ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(
            `${cab.name} (${cleats.length} cleats${cab.shelvesAdjustable ? ' · Adj shelves = pins' : ' · Fixed shelf cleats'})`,
            (bx1 + bx2) / 2,
            by1 - 10,
          );
        }

        hitboxesRef.current = newHitboxes;
        ctx.restore();
        return;
      }

      if (mode === 'side') {
        const slotW = (cssW - 60) / Math.max(1, targetCabs.length);
        const maxH = Math.max(900, ...targetCabs.map((c) => c.height + (c.kickplate.enabled ? c.kickplate.height : 0) + 120));
        const maxD = Math.max(650, ...targetCabs.map((c) => c.depth));
        const sScale = Math.min((slotW - 60) / (maxD + 160), (cssH - 130) / maxH) * zoom;

        targetCabs.forEach((cab, idx) => {
          const panels = generateCabinetPanels(cab, run, colors, project.sheetSettings);
          const originSx = 40 + idx * slotW + slotW * 0.25 + pan.x;
          const floorY = cssH - 48 + pan.y;
          const zToX = (zMm: number) => originSx + zMm * sScale;
          const yToScreen = (yMm: number) => floorY - (yMm - cab.elevation) * sScale;

          for (const p of panels) {
            const x1 = zToX(p.z);
            const y1 = yToScreen(p.y + p.h);
            const w = Math.max(2, p.d * sScale);
            const h = Math.max(2, p.h * sScale);
            if (p.category === 'plinth') {
              ctx.fillStyle = 'rgba(13, 148, 136, 0.35)';
            } else if (p.category === 'cleat') {
              ctx.fillStyle = '#C28E54';
            } else if (p.category === 'back') {
              ctx.fillStyle = MASONITE_STANDARD_COLOR_HEX;
            } else if (p.category === 'door' || p.category === 'kickplate') {
              ctx.fillStyle = colorMap.get(p.colorId)?.hex ?? '#D4B896';
            } else {
              ctx.fillStyle = colorMap.get(p.colorId)?.hex ?? '#ECE7DD';
            }
            ctx.fillRect(x1, y1, w, h);
            ctx.strokeStyle = inkCol;
            ctx.lineWidth = 0.8;
            ctx.strokeRect(x1, y1, w, h);
          }

          drawDim(zToX(0), floorY, zToX(cab.depth), floorY, `Depth ${formatDimValue(cab.depth, unit)}`, 16);
          ctx.fillStyle = inkCol;
          ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(`${cab.name} (Side Section · Rear→Front)`, zToX(cab.depth / 2), 62);
          newHitboxes.push({
            id: cab.id,
            x1: zToX(-10),
            y1: yToScreen(cab.elevation + cab.height + 200),
            x2: zToX(cab.depth + 40),
            y2: floorY,
          });
        });

        hitboxesRef.current = newHitboxes;
        ctx.restore();
        return;
      }

      if (mode === 'exploded') {
        const worldWEx = Math.max(1200, run.wallWidth);
        const worldHEx = Math.max(1200, run.wallHeight);
        const eScale = Math.min((cssW - 140) / worldWEx, (cssH - 130) / worldHEx) * 0.72 * zoom;
        const ox = (cssW - worldWEx * eScale) / 2 + pan.x;
        const oy = (cssH + worldHEx * eScale) / 2 + pan.y;
        const exX = (m: number) => ox + m * eScale;
        const exY = (m: number) => oy - m * eScale;

        for (const cab of targetCabs) {
          const panels = generateCabinetPanels(cab, run, colors, project.sheetSettings);
          const fp = getCabinetTotalFootprint(cab);
          newHitboxes.push({
            id: cab.id,
            x1: exX(cab.x) - 40,
            y1: exY(fp.topY) - 60,
            x2: exX(cab.x + fp.totalWidth) + 40,
            y2: exY(cab.elevation) + 40,
          });
          for (const p of panels) {
            let offX = 0;
            let offY = 0;
            if (p.category === 'plinth') offY = -120;
            else if (p.category === 'kickplate') { offY = -140; offX = 40; }
            else if (p.category === 'cleat') offX = -55;
            else if (p.category === 'back') { offX = -80; offY = 40; }
            else if (p.category === 'door' || p.category === 'drawer') offX = 95;
            else if (p.category === 'worktop') offY = 120;
            else if (p.category === 'shelf') offY = 24;

            const sx = exX(cab.x + p.x + offX);
            const sy = exY(p.y + p.h + offY);
            const sw = Math.max(3, p.w * eScale);
            const sh = Math.max(3, p.h * eScale);
            ctx.fillStyle =
              p.category === 'cleat'
                ? '#C28E54'
                : p.category === 'plinth'
                  ? 'rgba(13,148,136,0.45)'
                  : colorMap.get(p.colorId)?.hex ?? '#E5E0D5';
            ctx.fillRect(sx, sy, sw, sh);
            ctx.strokeStyle = inkCol;
            ctx.lineWidth = 0.8;
            ctx.strokeRect(sx, sy, sw, sh);
          }
        }
        hitboxesRef.current = newHitboxes;
        ctx.restore();
        return;
      }
    }

    // Draw room shell
    if (mode === 'elevation') {
      const rx = toScreenX(0);
      const ry = toScreenY(run.wallHeight);
      const rw = run.wallWidth * scale;
      const rh = run.wallHeight * scale;
      if (run.backWall) {
        ctx.fillStyle = wallFill;
        ctx.fillRect(rx, ry, rw, rh);
        ctx.strokeStyle = wallStroke;
        ctx.lineWidth = 1.5;
        ctx.strokeRect(rx, ry, rw, rh);
      } else {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = wallStroke;
        ctx.lineWidth = 1;
        ctx.strokeRect(rx, ry, rw, rh);
        ctx.restore();
        // Ground line
        ctx.strokeStyle = wallStroke;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(rx - 10, toScreenY(0));
        ctx.lineTo(rx + rw + 10, toScreenY(0));
        ctx.stroke();
      }

      // Side walls indication
      ctx.fillStyle = isDark ? '#27272A' : '#D4D4D8';
      ctx.strokeStyle = wallStroke;
      ctx.lineWidth = 1.5;
      if (run.leftWall) {
        ctx.fillRect(rx - 14, ry, 14, rh);
        ctx.strokeRect(rx - 14, ry, 14, rh);
      }
      if (run.rightWall) {
        ctx.fillRect(rx + rw, ry, 14, rh);
        ctx.strokeRect(rx + rw, ry, 14, rh);
      }
    } else {
      // Top / Plan View
      const rx = toScreenX(0);
      const rw = run.wallWidth * scale;
      const rd = run.roomDepth * scale;
      const maxNailedTbMm = run.cabinets.reduce(
        (mx, c) =>
          c.type !== 'island' && c.materials.backMount === 'nailed'
            ? Math.max(mx, c.materials.backThickness ?? 3)
            : mx,
        0,
      );
      const backWallEdgeY = toScreenY(-maxNailedTbMm);
      const extraBackWallPx = maxNailedTbMm * scale;
      if (run.backWall || run.leftWall || run.rightWall) {
        ctx.fillStyle = wallFill;
        ctx.fillRect(rx, backWallEdgeY, rw, rd + extraBackWallPx);
      } else {
        ctx.save();
        ctx.setLineDash([4, 4]);
        ctx.strokeStyle = wallStroke;
        ctx.lineWidth = 1;
        ctx.strokeRect(rx, backWallEdgeY, rw, rd + extraBackWallPx);
        ctx.restore();
      }

      // Wall thickness strips
      ctx.fillStyle = isDark ? '#27272A' : '#D4D4D8';
      ctx.strokeStyle = wallStroke;
      ctx.lineWidth = 1.5;
      if (run.backWall) {
        ctx.fillRect(rx, backWallEdgeY - 12, rw, 12);
        ctx.strokeRect(rx, backWallEdgeY - 12, rw, 12);
      }
      const sideStartY = run.backWall ? backWallEdgeY - 12 : backWallEdgeY;
      const sideHeight = rd + extraBackWallPx + (run.backWall ? 12 : 0);
      if (run.leftWall) {
        ctx.fillRect(rx - 12, sideStartY, 12, sideHeight);
        ctx.strokeRect(rx - 12, sideStartY, 12, sideHeight);
      }
      if (run.rightWall) {
        ctx.fillRect(rx + rw, sideStartY, 12, sideHeight);
        ctx.strokeRect(rx + rw, sideStartY, 12, sideHeight);
      }
    }

    // Draw room windows and doors
    for (const op of run.openings ?? []) {
      if (op.wall === 'back' && !run.backWall) continue;
      if (op.wall === 'left' && !run.leftWall) continue;
      if (op.wall === 'right' && !run.rightWall) continue;
      if (mode === 'elevation') {
        if (op.wall === 'back') {
          const ox1 = toScreenX(op.offset);
          const ox2 = toScreenX(op.offset + op.width);
          const oy1 = toScreenY((op.kind === 'door' ? 0 : op.sillHeight) + op.height);
          const oy2 = toScreenY(op.kind === 'door' ? 0 : op.sillHeight);
          const ow = Math.max(4, ox2 - ox1);
          const oh = Math.max(4, oy2 - oy1);

          ctx.save();
          if (op.kind === 'window') {
            ctx.fillStyle = isDark ? 'rgba(56, 189, 248, 0.14)' : 'rgba(56, 189, 248, 0.2)';
            ctx.fillRect(ox1, oy1, ow, oh);
            ctx.strokeStyle = isDark ? '#38BDF8' : '#0284C7';
            ctx.lineWidth = 1.6;
            ctx.strokeRect(ox1, oy1, ow, oh);
            if (ow > 36) {
              ctx.beginPath();
              ctx.moveTo(ox1 + ow / 2, oy1);
              ctx.lineTo(ox1 + ow / 2, oy1 + oh);
              ctx.stroke();
            }
            ctx.lineWidth = 2.4;
            ctx.beginPath();
            ctx.moveTo(ox1 - 4, oy2);
            ctx.lineTo(ox2 + 4, oy2);
            ctx.stroke();
          } else {
            ctx.fillStyle = isDark ? 'rgba(212, 212, 216, 0.1)' : 'rgba(120, 113, 108, 0.14)';
            ctx.fillRect(ox1, oy1, ow, oh);
            ctx.strokeStyle = wallStroke;
            ctx.lineWidth = 1.8;
            ctx.strokeRect(ox1, oy1, ow, oh);
            ctx.fillStyle = mutedInk;
            ctx.fillRect(ox2 - 10, oy1 + oh * 0.48, 5, 2.5);
          }
          ctx.fillStyle = dimCol;
          ctx.font = '500 9px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(
            `${op.kind === 'window' ? 'Win' : 'Door'} ${formatDimsPair(op.width, op.height, unit)}`,
            ox1 + ow / 2,
            oy1 + 12,
          );
          ctx.restore();
        } else {
          // Side wall opening elevation marker strip
          const sx = op.wall === 'left' ? toScreenX(0) - 14 : toScreenX(run.wallWidth);
          const oy1 = toScreenY((op.kind === 'door' ? 0 : op.sillHeight) + op.height);
          const oy2 = toScreenY(op.kind === 'door' ? 0 : op.sillHeight);
          ctx.save();
          ctx.fillStyle = op.kind === 'window' ? '#38BDF8' : '#F59E0B';
          ctx.fillRect(sx + 2, oy1, 10, Math.max(4, oy2 - oy1));
          ctx.restore();
        }
      } else {
        // Top / Plan View architectural openings
        ctx.save();
        const spanPx = op.width * scale;
        if (op.wall === 'back') {
          const x1 = toScreenX(op.offset);
          const wy = toScreenY(0) - 12;
          ctx.fillStyle = bgCol;
          ctx.fillRect(x1, wy - 1, spanPx, 14);
          if (op.kind === 'window') {
            ctx.strokeStyle = '#0284C7';
            ctx.lineWidth = 1.4;
            ctx.strokeRect(x1, wy + 2, spanPx, 8);
            ctx.beginPath();
            ctx.moveTo(x1, wy + 6);
            ctx.lineTo(x1 + spanPx, wy + 6);
            ctx.stroke();
          } else {
            ctx.strokeStyle = inkCol;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(x1, wy + 12);
            ctx.lineTo(x1, wy + 12 + spanPx);
            ctx.stroke();
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.arc(x1, wy + 12, spanPx, 0, Math.PI / 2, false);
            ctx.stroke();
          }
        } else {
          const wx = op.wall === 'left' ? toScreenX(0) - 12 : toScreenX(run.wallWidth);
          const y1 = toScreenY(op.offset);
          ctx.fillStyle = bgCol;
          ctx.fillRect(wx - 1, y1, 14, spanPx);
          if (op.kind === 'window') {
            ctx.strokeStyle = '#0284C7';
            ctx.lineWidth = 1.4;
            ctx.strokeRect(wx + 2, y1, 8, spanPx);
          } else {
            const hx = op.wall === 'left' ? wx + 12 : wx;
            const dir = op.wall === 'left' ? 1 : -1;
            ctx.strokeStyle = inkCol;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(hx, y1);
            ctx.lineTo(hx + dir * spanPx, y1);
            ctx.stroke();
            ctx.setLineDash([3, 3]);
            ctx.beginPath();
            ctx.arc(hx, y1, spanPx, op.wall === 'left' ? 0 : Math.PI / 2, op.wall === 'left' ? Math.PI / 2 : Math.PI, false);
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }

    // Draw cabinets
    for (const cab of run.cabinets) {
      const panels = generateCabinetPanels(cab, run, colors, project.sheetSettings);
      const fp = getCabinetTotalFootprint(cab);
      const isSelected = cab.id === selectedCabinetId;

      if (mode === 'elevation') {
        // Draw carcass & interior first, then doors/fillers/kickplate/worktop on top
        const orderRank: Record<string, number> = {
          back: 1,
          plinth: 1,
          cleat: 2,
          carcass: 2,
          shelf: 3,
          kickplate: 4,
          filler: 5,
          drawer: 6,
          door: 7,
          worktop: 8,
        };
        const sorted = [...panels].sort(
          (a, b) =>
            (orderRank[a.category] ?? 0) - (orderRank[b.category] ?? 0) ||
            a.z - b.z,
        );

        let maxPanelTopY = fp.topY;

        for (const p of sorted) {
          if (p.category === 'cleat' && cab.cleatConfig?.visible === false) continue;
          maxPanelTopY = Math.max(maxPanelTopY, p.y + p.h);
          let sx = toScreenX(cab.x + p.x);
          const sy = toScreenY(p.y + p.h);
          let sw = p.w * scale;
          const sh = p.h * scale;

          // Project diagonal grocery corner door/kickplate/filler onto 2D elevation X span [D .. W]
          if (cab.type === 'grocery_corner' && p.doorAngleY !== undefined) {
            const leftX = cab.x + (cab.leftFiller.enabled ? cab.leftFiller.width : 0);
            const D = Math.min(cab.width - 180, (cab.cornerReturnLength ?? 900) - 180, Math.max(400, cab.depth));
            sx = toScreenX(leftX + D);
            sw = Math.max(20, (cab.width - D) * scale);
          }

          const col = colorMap.get(p.colorId);
          let fill = col?.hex ?? '#E5E0D5';
          if (p.category === 'back' && p.thickness <= 6) {
            fill =
              cab.type === 'wardrobe'
                ? MASONITE_WHITE_FACE_HEX
                : MASONITE_STANDARD_COLOR_HEX;
          } else if (p.isTimber || p.boardMaterialKind === 'timber') {
            fill = '#C28E54';
          } else if (p.category === 'worktop') {
            fill = getWorktopPattern(p.worktopPatternId).hex;
          } else if (p.isAluminium) {
            fill =
              p.aluminiumFinish === 'black'
                ? '#27272A'
                : p.aluminiumFinish === 'silver'
                  ? '#D4D4D8'
                  : '#A1A1AA';
          }

          const dStyle = p.doorStyle ?? 'solid_wood';
          if (p.category === 'door' && dStyle !== 'solid_wood') {
            const isAlu = dStyle === 'alu_tinted_glass';
            const frameCol = isAlu ? '#27272A' : fill;
            const fw = Math.max(3, Math.min(sw * 0.22, (isAlu ? 26 : 58) * scale));
            ctx.fillStyle = frameCol;
            ctx.fillRect(sx, sy, sw, sh);
            ctx.fillStyle =
              dStyle === 'wood_clear_glass'
                ? 'rgba(186, 230, 253, 0.35)'
                : 'rgba(15, 23, 42, 0.55)';
            ctx.fillRect(sx + fw, sy + fw, Math.max(2, sw - 2 * fw), Math.max(2, sh - 2 * fw));
            ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(24,24,27,0.45)';
            ctx.lineWidth = 1.2;
            ctx.strokeRect(sx, sy, sw, sh);
            // Glazing diagonal sheen tick
            ctx.beginPath();
            ctx.moveTo(sx + fw + 4, sy + fw + 14);
            ctx.lineTo(sx + fw + 14, sy + fw + 4);
            ctx.stroke();
          } else {
            ctx.fillStyle = fill;
            ctx.fillRect(sx, sy, sw, sh);
            ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.28)' : 'rgba(24,24,27,0.45)';
            ctx.lineWidth = p.category === 'door' || p.category === 'worktop' ? 1.2 : 0.8;
            ctx.strokeRect(sx, sy, sw, sh);
            if (p.sectionTotal && p.sectionTotal > 1 && p.sectionIndex && p.sectionIndex < p.sectionTotal) {
              ctx.save();
              ctx.strokeStyle = '#D97706';
              ctx.lineWidth = 1.6;
              ctx.beginPath();
              ctx.moveTo(sx + sw, sy - 2);
              ctx.lineTo(sx + sw, sy + sh + 2);
              ctx.stroke();
              ctx.restore();
            }
          }

          // Sink mixer tap icon centered above worktop when sink cutout present
          if (p.category === 'worktop' && p.hasSinkCutout) {
            const tapCx = sx + sw / 2;
            const tapBaseY = sy;
            const tapH = Math.max(10, Math.min(28, 220 * scale));
            ctx.save();
            ctx.strokeStyle = isDark ? '#D4D4D8' : '#3F3F46';
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.moveTo(tapCx, tapBaseY);
            ctx.lineTo(tapCx, tapBaseY - tapH);
            ctx.arc(tapCx + tapH * 0.25, tapBaseY - tapH, tapH * 0.25, Math.PI, 0, false);
            ctx.lineTo(tapCx + tapH * 0.5, tapBaseY - tapH * 0.65);
            ctx.stroke();
            ctx.restore();
          }

          // Door swing triangle indicator (dashed)
          if (p.animRole === 'door_left' || p.animRole === 'top_door_left') {
            ctx.save();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.4)' : 'rgba(24,24,27,0.35)';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(sx, sy);
            ctx.lineTo(sx + sw, sy + sh / 2);
            ctx.lineTo(sx, sy + sh);
            ctx.stroke();
            ctx.restore();
          } else if (
            p.animRole === 'door_right' ||
            p.animRole === 'top_door_right' ||
            p.animRole === 'corner_door_x'
          ) {
            ctx.save();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.4)' : 'rgba(24,24,27,0.35)';
            ctx.lineWidth = 0.8;
            ctx.beginPath();
            ctx.moveTo(sx + sw, sy);
            ctx.lineTo(sx, sy + sh / 2);
            ctx.lineTo(sx + sw, sy + sh);
            ctx.stroke();
            ctx.restore();
          } else if (p.animRole === 'door_top_lift') {
            ctx.save();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.45)' : 'rgba(24,24,27,0.4)';
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.moveTo(sx, sy + sh);
            ctx.lineTo(sx + sw / 2, sy);
            ctx.lineTo(sx + sw, sy + sh);
            ctx.stroke();
            ctx.restore();
          }

          // Concealed Hinge markers along hinge side (clear of interior shelves)
          if (
            p.category === 'door' &&
            p.animRole !== 'door_top_lift' &&
            p.hingeYs &&
            p.hingeYs.length > 0 &&
            p.doorAngleY === undefined
          ) {
            const isLeft = p.animRole === 'door_left' || p.animRole === 'top_door_left';
            const hingeX = isLeft ? sx + 1.5 : sx + sw - 5.5;
            ctx.save();
            ctx.fillStyle = isDark ? '#F59E0B' : '#B45309';
            for (const hyMm of p.hingeYs) {
              const hy = toScreenY(hyMm);
              ctx.fillRect(hingeX, hy - 1.5, 4, 3);
            }
            ctx.restore();
          }

          // Door / drawer handle line (no handle or groove on push_to_open)
          if (p.category === 'door' && cab.handleType !== 'push_to_open' && p.hasHandle !== false) {
            if (p.animRole === 'door_top_lift') {
              const hLen = Math.min(sw * 0.52, Math.max(12, cab.handleLength * scale));
              if (cab.handleType === 'groove') {
                ctx.save();
                ctx.fillStyle = isDark ? 'rgba(0,0,0,0.68)' : 'rgba(24,24,27,0.58)';
                ctx.fillRect(sx + sw / 2 - hLen / 2, sy + sh - 5, hLen, 3.5);
                ctx.restore();
              } else {
                ctx.fillStyle = getHandleColorOption(cab.handleColor).hex;
                ctx.strokeStyle = 'rgba(0,0,0,0.35)';
                ctx.lineWidth = 0.6;
                const hyTopLift = sy + sh - Math.max(6, 22 * scale);
                ctx.fillRect(sx + sw / 2 - hLen / 2, hyTopLift, hLen, 3.5);
                ctx.strokeRect(sx + sw / 2 - hLen / 2, hyTopLift, hLen, 3.5);
              }
            } else {
              const hLen = Math.min(sh * 0.6, Math.max(8, cab.handleLength * scale));
              let hy = sy + sh / 2 - hLen / 2;
              if (cab.handlePosition === 'top') hy = sy + Math.max(6, 35 * scale);
              if (cab.handlePosition === 'bottom') hy = sy + sh - hLen - Math.max(6, 35 * scale);

              if (cab.handleType === 'groove') {
                ctx.save();
                ctx.fillStyle = isDark ? 'rgba(0,0,0,0.68)' : 'rgba(24,24,27,0.58)';
                const isLeft = p.animRole === 'door_left' || p.animRole === 'top_door_left';
                const gx = isLeft ? sx + sw - 4.5 : sx + 1.5;
                ctx.fillRect(gx, hy, 3, hLen);
                ctx.restore();
              } else {
                const handleHex = getHandleColorOption(cab.handleColor).hex;
                ctx.fillStyle = handleHex;
                ctx.strokeStyle = 'rgba(0,0,0,0.35)';
                ctx.lineWidth = 0.6;
                if (p.animRole === 'corner_door_z') {
                  ctx.fillRect(sx + sw, hy, 4, hLen);
                  ctx.strokeRect(sx + sw, hy, 4, hLen);
                } else {
                  const isLeft = p.animRole === 'door_left' || p.animRole === 'top_door_left';
                  const hx = isLeft ? sx + sw - Math.max(4, 18 * scale) : sx + Math.max(4, 18 * scale);
                  if (cab.handleType === 'knob') {
                    ctx.beginPath();
                    ctx.arc(hx, hy + hLen / 2, Math.max(2.5, 7 * scale), 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                  } else {
                    ctx.fillRect(hx - 1.5, hy, 3.5, hLen);
                    ctx.strokeRect(hx - 1.5, hy, 3.5, hLen);
                  }
                }
              }
            }
          }
          if (p.animRole === 'drawer' && p.partKey.startsWith('drawer_front_') && cab.handleType !== 'push_to_open') {
            const hLen = Math.min(sw * 0.5, Math.max(12, cab.handleLength * scale));
            if (cab.handleType === 'groove') {
              ctx.save();
              ctx.fillStyle = isDark ? 'rgba(0,0,0,0.68)' : 'rgba(24,24,27,0.58)';
              ctx.fillRect(sx + sw / 2 - hLen / 2, sy + 1.5, hLen, 3.5);
              ctx.restore();
            } else {
              ctx.fillStyle = getHandleColorOption(cab.handleColor).hex;
              ctx.strokeStyle = 'rgba(0,0,0,0.35)';
              ctx.lineWidth = 0.6;
              ctx.fillRect(sx + sw / 2 - hLen / 2, sy + Math.max(5, 22 * scale), hLen, 3.5);
              ctx.strokeRect(sx + sw / 2 - hLen / 2, sy + Math.max(5, 22 * scale), hLen, 3.5);
            }
          }
          if (p.animRole === 'drawer' && p.partKey.startsWith('int_drawer_front_')) {
            const gw = Math.min(sw * 0.44, Math.max(10, 140 * scale));
            const gh = Math.min(sh * 0.26, Math.max(3, 22 * scale));
            const gx = sx + sw / 2 - gw / 2;
            ctx.save();
            ctx.fillStyle = isDark ? 'rgba(0,0,0,0.45)' : 'rgba(24,24,27,0.22)';
            ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.35)' : 'rgba(24,24,27,0.55)';
            ctx.lineWidth = 0.9;
            ctx.beginPath();
            ctx.roundRect(gx, sy, gw, gh, [0, 0, Math.min(4, gh * 0.6), Math.min(4, gh * 0.6)]);
            ctx.fill();
            ctx.stroke();
            ctx.restore();
          }
        }

        // 2D Elevation Schematic Overlays for Specialty Appliances & Racks
        if (cab.appliance?.enabled !== false) {
          const tc = cab.materials.carcassThickness;
          const kickH = cab.kickplate.enabled ? cab.kickplate.height : 0;
          const bayX1 = toScreenX(cab.x + fp.leftOffset + tc + 8);
          const bayX2 = toScreenX(cab.x + fp.leftOffset + cab.width - tc - 8);
          const bayW = Math.max(10, bayX2 - bayX1);

          if (cab.type === 'oven_hob') {
            const ovBotY = toScreenY(cab.elevation + kickH + 160 + tc + 6);
            const ovTopY = toScreenY(cab.elevation + kickH + cab.height - tc - 6);
            const ovH = Math.max(12, ovBotY - ovTopY);
            ctx.save();
            ctx.fillStyle = isDark ? '#18181B' : '#27272A';
            ctx.fillRect(bayX1, ovTopY, bayW, ovH);
            ctx.strokeStyle = '#71717A';
            ctx.strokeRect(bayX1, ovTopY, bayW, ovH);
            ctx.fillStyle = 'rgba(186,230,253,0.18)';
            ctx.fillRect(bayX1 + 6, ovTopY + ovH * 0.28, Math.max(4, bayW - 12), ovH * 0.56);
            ctx.restore();
          } else if (cab.type === 'washing_machine') {
            const wmTopY = toScreenY(cab.elevation + cab.height - tc - 10);
            const wmBotY = toScreenY(cab.elevation + 6);
            const wmH = Math.max(16, wmBotY - wmTopY);
            ctx.save();
            ctx.fillStyle = isDark ? '#3F3F46' : '#F4F4F5';
            ctx.fillRect(bayX1, wmTopY, bayW, wmH);
            ctx.strokeStyle = inkCol;
            ctx.strokeRect(bayX1, wmTopY, bayW, wmH);
            ctx.beginPath();
            ctx.arc((bayX1 + bayX2) / 2, wmTopY + wmH * 0.56, Math.min(bayW, wmH) * 0.28, 0, Math.PI * 2);
            ctx.stroke();
            ctx.restore();
          } else if (cab.type === 'fridge_opening') {
            const hasTop = cab.fridgeTopBox !== false && cab.height >= 2000;
            const alcH = hasTop ? Math.min(cab.height - 240, 1840) : cab.height;
            const frTopY = toScreenY(cab.elevation + alcH - 15);
            const frBotY = toScreenY(cab.elevation + 6);
            const frH = Math.max(20, frBotY - frTopY);
            ctx.save();
            ctx.fillStyle = isDark ? 'rgba(212,212,216,0.22)' : 'rgba(212,212,216,0.55)';
            ctx.fillRect(bayX1, frTopY, bayW, frH);
            ctx.strokeStyle = inkCol;
            ctx.strokeRect(bayX1, frTopY, bayW, frH);
            if (cab.fridgeMode === 'double') {
              ctx.beginPath();
              ctx.moveTo((bayX1 + bayX2) / 2, frTopY);
              ctx.lineTo((bayX1 + bayX2) / 2, frTopY + frH * 0.65);
              ctx.moveTo(bayX1, frTopY + frH * 0.65);
              ctx.lineTo(bayX2, frTopY + frH * 0.65);
              ctx.stroke();
            }
            ctx.restore();
          } else if (cab.type === 'microwave') {
            const recH = Math.min(cab.height - 200, cab.microwaveRecessHeight ?? 380);
            const mwBotY = toScreenY(cab.elevation + kickH + tc + 4);
            const mwTopY = toScreenY(cab.elevation + kickH + tc + recH - 12);
            const mwH = Math.max(10, mwBotY - mwTopY);
            ctx.save();
            ctx.fillStyle = isDark ? '#27272A' : '#3F3F46';
            ctx.fillRect(bayX1, mwTopY, bayW, mwH);
            ctx.strokeStyle = inkCol;
            ctx.strokeRect(bayX1, mwTopY, bayW, mwH);
            ctx.restore();
          }
        }
        if (cab.type === 'wine_steel') {
          const tc = cab.materials.carcassThickness;
          const kickH = cab.kickplate.enabled ? cab.kickplate.height : 0;
          const wx1 = toScreenX(cab.x + fp.leftOffset + tc + 6);
          const wx2 = toScreenX(cab.x + fp.leftOffset + cab.width - tc - 6);
          const rows = Math.max(2, Math.min(6, cab.wineRackRows ?? 4));
          const cols = Math.max(2, Math.min(6, cab.wineRackCols ?? 3));
          const yBot = toScreenY(cab.elevation + kickH + tc + 24);
          const yTop = toScreenY(cab.elevation + kickH + cab.height - tc - 28);
          ctx.save();
          ctx.strokeStyle = dimCol;
          ctx.lineWidth = 1;
          for (let r = 0; r < rows; r++) {
            const ry = rows === 1 ? yBot : yBot + ((yTop - yBot) * r) / (rows - 1);
            ctx.beginPath();
            ctx.moveTo(wx1, ry);
            ctx.lineTo(wx2, ry);
            ctx.stroke();
            for (let c = 0; c < cols; c++) {
              const cx = cols === 1 ? (wx1 + wx2) / 2 : wx1 + 6 + ((wx2 - wx1 - 12) * c) / (cols - 1);
              ctx.beginPath();
              ctx.arc(cx, ry - 4, Math.max(2, 18 * scale), 0, Math.PI * 2);
              ctx.stroke();
            }
          }
          ctx.restore();
        }

        // Hanging rail dotted line inside wardrobe / left bay
        if (
          cab.hangingRail &&
          cab.type !== 'desk' &&
          cab.type !== 'corner' &&
          cab.type !== 'corner_wall' &&
          cab.type !== 'grocery_corner'
        ) {
          const bayLayout = computeCabinetBayLayout(cab);
          const railW = bayLayout.bayWidths[0] ?? Math.max(40, cab.width - 2 * cab.materials.carcassThickness);
          const ry = toScreenY(getEffectiveHangingRailWorldY(cab));
          const rx1 = toScreenX(cab.x + fp.leftOffset + cab.materials.carcassThickness + 10);
          const rx2 = toScreenX(cab.x + fp.leftOffset + cab.materials.carcassThickness + railW - 10);
          ctx.save();
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = isDark ? '#A1A1AA' : '#52525B';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(rx1, ry);
          ctx.lineTo(rx2, ry);
          ctx.stroke();
          ctx.restore();
        }

        // Hitbox & Selection outline
        const bx1 = toScreenX(cab.x);
        const bx2 = toScreenX(cab.x + fp.totalWidth);
        const by1 = toScreenY(maxPanelTopY);
        const by2 = toScreenY(cab.elevation);
        newHitboxes.push({ id: cab.id, x1: bx1, y1: by1, x2: bx2, y2: by2 });

        if (isSelected) {
          ctx.save();
          ctx.strokeStyle = selectCol;
          ctx.lineWidth = 2.5;
          ctx.strokeRect(bx1 - 1, by1 - 1, bx2 - bx1 + 2, by2 - by1 + 2);
          ctx.restore();
        }

        // Cabinet label
        const labelW = bx2 - bx1;
        if (labelW > 38) {
          const rotSuffix = Math.abs(cab.rotationY ?? 0) > 1 ? ` · ${Math.round(cab.rotationY ?? 0)}°` : '';
          ctx.save();
          ctx.fillStyle = inkCol;
          ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(cab.name + rotSuffix, (bx1 + bx2) / 2, (by1 + by2) / 2 - 5, labelW - 8);
          ctx.fillStyle = mutedInk;
          ctx.font = '500 9px "JetBrains Mono", monospace';
          ctx.fillText(
            `${formatDimValue(cab.width, unit)}×${formatDimValue(cab.height, unit)}`,
            (bx1 + bx2) / 2,
            (by1 + by2) / 2 + 8,
            labelW - 8,
          );
          ctx.restore();
        }

        // Unit width dimension below floor or above wall unit
        drawDim(
          bx1,
          cab.elevation > 400 ? by1 : toScreenY(0),
          bx2,
          cab.elevation > 400 ? by1 : toScreenY(0),
          `${formatDimValue(fp.totalWidth, unit)}`,
          cab.elevation > 400 ? -14 : 18,
        );
      } else {
        // Top / Plan View with universal X/Z placement and rotationY support
        const cabZ = cab.z ?? cab.islandZ ?? 0;
        const rotRad = ((cab.rotationY ?? 0) * Math.PI) / 180;
        const effDepthMm =
          cab.type === 'corner' || cab.type === 'grocery_corner' || cab.type === 'corner_wall'
            ? Math.max(700, cab.cornerReturnLength ?? 900)
            : cab.depth;
        const pivotSx = toScreenX(cab.x + fp.totalWidth / 2);
        const pivotSy = toScreenY(cabZ + effDepthMm / 2);
        const toPlanY = (localZMm: number) => toScreenY(cabZ + localZMm);

        const pushRotatedHitbox = (x1: number, y1: number, x2: number, y2: number) => {
          if (Math.abs(rotRad) <= 0.001) {
            newHitboxes.push({ id: cab.id, x1, y1, x2, y2 });
            return;
          }
          const cos = Math.cos(rotRad);
          const sin = Math.sin(rotRad);
          const pts = [
            [x1, y1],
            [x2, y1],
            [x2, y2],
            [x1, y2],
          ].map(([px, py]) => {
            const dx = px - pivotSx;
            const dy = py - pivotSy;
            return [pivotSx + dx * cos - dy * sin, pivotSy + dx * sin + dy * cos];
          });
          newHitboxes.push({
            id: cab.id,
            x1: Math.min(...pts.map((p) => p[0])),
            y1: Math.min(...pts.map((p) => p[1])),
            x2: Math.max(...pts.map((p) => p[0])),
            y2: Math.max(...pts.map((p) => p[1])),
          });
        };

        ctx.save();
        if (Math.abs(rotRad) > 0.001) {
          ctx.translate(pivotSx, pivotSy);
          ctx.rotate(rotRad);
          ctx.translate(-pivotSx, -pivotSy);
        }

        if (cab.type === 'corner' || cab.type === 'corner_wall') {
          const W = Math.max(550, cab.width);
          const L = Math.max(550, cab.cornerReturnLength ?? 900);
          const D = Math.min(W - 180, L - 180, Math.max(400, cab.depth));
          const ox = cab.x + fp.leftOffset;

          const bx1 = toScreenX(ox);
          const bx2 = toScreenX(ox + W);
          const bxd = toScreenX(ox + D);
          const bz1 = toPlanY(0);
          const bzd = toPlanY(D);
          const bz2 = toPlanY(L);

          const doorCol = colorMap.get(cab.materials.doorColorId)?.hex ?? '#C4A47C';
          const carcassCol = colorMap.get(cab.materials.carcassColorId)?.hex ?? '#EAE4D7';

          ctx.beginPath();
          ctx.moveTo(bx1, bz1);
          ctx.lineTo(bx2, bz1);
          ctx.lineTo(bx2, bzd);
          ctx.lineTo(bxd, bzd);
          ctx.lineTo(bxd, bz2);
          ctx.lineTo(bx1, bz2);
          ctx.closePath();
          ctx.fillStyle = carcassCol;
          ctx.fill();
          ctx.strokeStyle = isSelected ? selectCol : inkCol;
          ctx.lineWidth = isSelected ? 2.5 : 1.2;
          ctx.stroke();

          if (cab.kickplate.enabled) {
            const sb = cab.kickplate.setback;
            ctx.save();
            ctx.setLineDash([3, 3]);
            ctx.strokeStyle = mutedInk;
            ctx.beginPath();
            ctx.moveTo(toScreenX(ox + D - sb), bz2);
            ctx.lineTo(toScreenX(ox + D - sb), toPlanY(D - sb));
            ctx.lineTo(bx2, toPlanY(D - sb));
            ctx.stroke();
            ctx.restore();
          }

          // Masonite back & rear groove in Corner Plan View
          {
            const backInfo = resolveBackConstruction({ ...cab, depth: D });
            const bs = backInfo.settings;
            const tc = bs.carcassThickness;
            const tb = bs.masoniteThickness;
            if (bs.method === 'nailed') {
              const ins = bs.nailedBackClearance;
              const mThickPx = Math.max(2.5, tb * scale);
              ctx.fillStyle = MASONITE_STANDARD_COLOR_HEX;
              ctx.fillRect(
                toScreenX(ox + ins),
                toPlanY(0) - mThickPx,
                Math.max(4, (W - 2 * ins) * scale),
                mThickPx,
              );
            } else {
              const gs = bs.grooveSetback;
              const gw = bs.grooveWidth;
              const gd = bs.grooveDepth;
              const mThickPx = Math.max(2.5, tb * scale);
              const gThickPx = Math.max(2, gw * scale);
              ctx.fillStyle = 'rgba(13, 148, 136, 0.25)';
              ctx.fillRect(
                toScreenX(ox),
                toPlanY(gs),
                W * scale,
                gThickPx,
              );
              ctx.fillStyle = MASONITE_STANDARD_COLOR_HEX;
              ctx.fillRect(
                toScreenX(ox + (tc - gd)),
                toPlanY(gs),
                Math.max(4, (W - 2 * (tc - gd)) * scale),
                mThickPx,
              );
              ctx.save();
              ctx.strokeStyle = '#0F766E';
              ctx.lineWidth = 1.1;
              ctx.setLineDash([2, 2]);
              ctx.strokeRect(toScreenX(ox), toPlanY(gs), tc * scale, gThickPx);
              ctx.strokeRect(toScreenX(ox + W - tc), toPlanY(gs), tc * scale, gThickPx);
              ctx.restore();
            }
          }

          const matchDoorGable = cab.exposedGableMatchDoor !== false;
          const effGableColorId = matchDoorGable
            ? cab.materials.doorColorId
            : cab.materials.gableColorId || cab.materials.doorColorId;
          const gableColHex = colorMap.get(effGableColorId)?.hex ?? doorCol;
          const effGableEdgingColorId =
            cab.materials.gableEdgingColorId ||
            (matchDoorGable
              ? cab.materials.edgingColorId || cab.materials.doorColorId
              : effGableColorId);
          const gableEdgColHex = colorMap.get(effGableEdgingColorId)?.hex ?? gableColHex;
          const gableThickMm = cab.materials.gableThickness ?? cab.materials.carcassThickness;
          const gablePlanStartZ = toPlanY(
            cab.materials.backMount === 'nailed' ? -cab.materials.backThickness : 0,
          );
          const gableEdgeT = cab.materials.gableEdgingThickness ?? cab.materials.edgingThickness;
          const gableEdgePx = Math.max(1.5, Math.min(4, gableEdgeT * scale + 1));
          const leftGablePlanD =
            (cab.materials.backThickness + L + gableEdgeT + cab.materials.doorThickness + 5.6) *
            scale;
          const rightGablePlanD =
            (cab.materials.backThickness + D + gableEdgeT + cab.materials.doorThickness + 5.6) *
            scale;
          const carcassSideT = cab.materials.carcassThickness;
          if (cab.leftExposedGable?.enabled) {
            const gx = toScreenX(cab.x);
            const gw = gableThickMm * scale;
            ctx.fillStyle = gableColHex;
            ctx.fillRect(gx, gablePlanStartZ, gw, leftGablePlanD);
            ctx.fillStyle = gableEdgColHex;
            ctx.fillRect(gx, gablePlanStartZ + leftGablePlanD - gableEdgePx, gw, gableEdgePx);
            ctx.strokeStyle = inkCol;
            ctx.lineWidth = 0.9;
            ctx.strokeRect(gx, gablePlanStartZ, gw, leftGablePlanD);
          } else if (cab.materials.gableEdgingColorId) {
            const gx = toScreenX(ox);
            const gw = carcassSideT * scale;
            const gFrontZ = toPlanY(L);
            ctx.fillStyle = gableEdgColHex;
            ctx.fillRect(gx, gFrontZ - gableEdgePx, gw, gableEdgePx);
          }
          if (cab.rightExposedGable?.enabled) {
            const gw = gableThickMm * scale;
            const gx = toScreenX(ox + W + (cab.rightFiller.enabled ? cab.rightFiller.width : 0));
            ctx.fillStyle = gableColHex;
            ctx.fillRect(gx, gablePlanStartZ, gw, rightGablePlanD);
            ctx.fillStyle = gableEdgColHex;
            ctx.fillRect(gx, gablePlanStartZ + rightGablePlanD - gableEdgePx, gw, gableEdgePx);
            ctx.strokeStyle = inkCol;
            ctx.lineWidth = 0.9;
            ctx.strokeRect(gx, gablePlanStartZ, gw, rightGablePlanD);
          } else if (cab.materials.gableEdgingColorId) {
            const gx = toScreenX(ox + W - carcassSideT);
            const gw = carcassSideT * scale;
            const gFrontZ = toPlanY(D);
            ctx.fillStyle = gableEdgColHex;
            ctx.fillRect(gx, gFrontZ - gableEdgePx, gw, gableEdgePx);
          }

          const doorThicknessPx = Math.max(3, cab.materials.doorThickness * scale);
          for (const p of panels) {
            if (p.animRole === 'corner_door_z') {
              const dx = toScreenX(cab.x + p.x);
              const dz1 = toPlanY(p.z);
              const dz2 = toPlanY(p.z + p.d);
              const rPx = p.d * scale;

              ctx.fillStyle = doorCol;
              ctx.fillRect(dx, dz1, doorThicknessPx, dz2 - dz1);
              ctx.strokeStyle = inkCol;
              ctx.lineWidth = 0.9;
              ctx.strokeRect(dx, dz1, doorThicknessPx, dz2 - dz1);

              if (p.hasHandle !== false && cab.handleType !== 'push_to_open' && cab.handleType !== 'groove') {
                ctx.fillStyle = getHandleColorOption(cab.handleColor).hex;
                ctx.fillRect(dx + doorThicknessPx, dz1 + Math.max(3, 12 * scale), 4, Math.max(4, 14 * scale));
              }

              ctx.save();
              ctx.setLineDash([3, 3]);
              ctx.strokeStyle = dimCol;
              ctx.beginPath();
              ctx.moveTo(dx, dz2);
              ctx.lineTo(dx + rPx, dz2);
              ctx.arc(dx, dz2, rPx, 0, -Math.PI / 2, true);
              ctx.stroke();
              ctx.restore();
            } else if (p.animRole === 'corner_door_x') {
              const dx1 = toScreenX(cab.x + p.x);
              const dx2 = toScreenX(cab.x + p.x + p.w);
              const dz = toPlanY(p.z);
              const rPx = p.w * scale;

              ctx.fillStyle = doorCol;
              ctx.fillRect(dx1, dz, dx2 - dx1, doorThicknessPx);
              ctx.strokeStyle = inkCol;
              ctx.lineWidth = 0.9;
              ctx.strokeRect(dx1, dz, dx2 - dx1, doorThicknessPx);

              if (p.hasHandle !== false && cab.handleType !== 'push_to_open' && cab.handleType !== 'groove') {
                ctx.fillStyle = getHandleColorOption(cab.handleColor).hex;
                ctx.fillRect(dx1 + Math.max(3, 12 * scale), dz + doorThicknessPx, Math.max(4, 14 * scale), 4);
              }

              ctx.save();
              ctx.setLineDash([3, 3]);
              ctx.strokeStyle = dimCol;
              ctx.beginPath();
              ctx.moveTo(dx2, dz);
              ctx.lineTo(dx2, dz + rPx);
              ctx.arc(dx2, dz, rPx, Math.PI / 2, Math.PI, false);
              ctx.stroke();
              ctx.restore();
            }
          }

          pushRotatedHitbox(bx1, bz1, bx2, bz2);

          ctx.fillStyle = inkCol;
          ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(cab.name, (bx1 + bxd) / 2, (bz1 + bzd) / 2 - 4);
          ctx.fillStyle = mutedInk;
          ctx.font = '500 9px "JetBrains Mono", monospace';
          ctx.fillText(
            `${formatDimValue(W, unit)}×${formatDimValue(L, unit)} (D${formatDimValue(D, unit)})`,
            (bx1 + bxd) / 2,
            (bz1 + bzd) / 2 + 9,
          );
        } else if (cab.type === 'grocery_corner') {
          const W = Math.max(700, cab.width);
          const L = Math.max(700, cab.cornerReturnLength ?? 900);
          const D = Math.min(W - 180, L - 180, Math.max(400, cab.depth));
          const ox = cab.x + fp.leftOffset;

          const bx1 = toScreenX(ox);
          const bx2 = toScreenX(ox + W);
          const bxd = toScreenX(ox + D);
          const bz1 = toPlanY(0);
          const bzd = toPlanY(D);
          const bz2 = toPlanY(L);

          const doorCol = colorMap.get(cab.materials.doorColorId)?.hex ?? '#C4A47C';
          const carcassCol = colorMap.get(cab.materials.carcassColorId)?.hex ?? '#EAE4D7';

          ctx.beginPath();
          ctx.moveTo(bx1, bz1);
          ctx.lineTo(bx2, bz1);
          ctx.lineTo(bx2, bzd);
          ctx.lineTo(bxd, bz2);
          ctx.lineTo(bx1, bz2);
          ctx.closePath();
          ctx.fillStyle = carcassCol;
          ctx.fill();
          ctx.strokeStyle = isSelected ? selectCol : inkCol;
          ctx.lineWidth = isSelected ? 2.5 : 1.2;
          ctx.stroke();

          const rPx = Math.hypot(bx2 - bxd, bzd - bz2);
          ctx.save();
          ctx.strokeStyle = doorCol;
          ctx.lineWidth = Math.max(3, cab.materials.doorThickness * scale);
          ctx.beginPath();
          ctx.moveTo(bxd, bz2);
          ctx.lineTo(bx2, bzd);
          ctx.stroke();

          const hingeRight = cab.hingeSide === 'right';
          const hx = hingeRight ? bx2 : bxd;
          const hz = hingeRight ? bzd : bz2;
          const startA = Math.atan2((hingeRight ? bz2 : bzd) - hz, (hingeRight ? bxd : bx2) - hx);
          ctx.setLineDash([3, 3]);
          ctx.strokeStyle = dimCol;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.arc(hx, hz, rPx, startA, startA + (hingeRight ? -Math.PI / 2 : Math.PI / 2), hingeRight);
          ctx.stroke();
          ctx.restore();

          pushRotatedHitbox(bx1, bz1, bx2, bz2);

          ctx.fillStyle = inkCol;
          ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(cab.name, (bx1 + bxd) / 2, (bz1 + bzd) / 2 - 4);
          ctx.fillStyle = mutedInk;
          ctx.font = '500 9px "JetBrains Mono", monospace';
          ctx.fillText(
            `${formatDimValue(W, unit)}×${formatDimValue(L, unit)} (1 Door)`,
            (bx1 + bxd) / 2,
            (bz1 + bzd) / 2 + 9,
          );
        } else {
          // Rectangular & Kitchen Island Plan View
          const bx1 = toScreenX(cab.x);
          const bx2 = toScreenX(cab.x + fp.totalWidth);
          const isIsland = cab.type === 'island';
          const wt = cab.worktop;
          const { boxStartZ: islandBoxStartZ, boxDepth: islandBoxDepth } = getIslandBoxZSpan(cab);
          const boxStartMm = isIsland ? islandBoxStartZ : 0;
          const boxD = isIsland ? islandBoxDepth : cab.depth;

          const bz1 = toPlanY(0);
          const bz2 = toPlanY(cab.depth);
          const boxBz1 = toPlanY(boxStartMm);
          const boxBz2 = toPlanY(boxStartMm + boxD);

          const doorCol = colorMap.get(cab.materials.doorColorId)?.hex ?? '#C4A47C';
          const carcassCol = colorMap.get(cab.materials.carcassColorId)?.hex ?? '#EAE4D7';

          // Optional Worktop Slab / Stone Island Top
          if (wt?.enabled) {
            const wtPat = getWorktopPattern(wt.patternId);
            const wx1 = toScreenX(cab.x - (wt.overhangLeft ?? 0));
            const wx2 = toScreenX(cab.x + fp.totalWidth + (wt.overhangRight ?? 0));
            const wz1 = toPlanY(0);
            const wz2 = toPlanY(isIsland ? Math.max(400, cab.depth) : cab.depth + (wt.overhangFront ?? 0));
            ctx.fillStyle = wtPat.hex;
            ctx.fillRect(wx1, wz1, wx2 - wx1, wz2 - wz1);
            ctx.strokeStyle = isSelected ? selectCol : inkCol;
            ctx.lineWidth = isSelected ? 2.5 : 1.2;
            ctx.strokeRect(wx1, wz1, wx2 - wx1, wz2 - wz1);

            // Inner dashed box outline when island or overhang differs
            ctx.save();
            ctx.setLineDash([4, 3]);
            ctx.strokeStyle = mutedInk;
            ctx.lineWidth = 0.9;
            ctx.strokeRect(bx1, boxBz1, bx2 - bx1, boxBz2 - boxBz1);
            ctx.restore();

            if (cab.type === 'sink') {
              const bowlW = Math.min(bx2 - bx1 - 12, Math.max(24, cab.width * 0.56 * scale));
              const bowlD = Math.min(boxBz2 - boxBz1 - 12, Math.max(18, cab.depth * 0.6 * scale));
              const bowlX = (bx1 + bx2) / 2 - bowlW / 2;
              const bowlY = (boxBz1 + boxBz2) / 2 - bowlD / 2;
              ctx.fillStyle = isDark ? '#3F3F46' : '#E4E4E7';
              ctx.fillRect(bowlX, bowlY, bowlW, bowlD);
              ctx.strokeStyle = inkCol;
              ctx.lineWidth = 1;
              ctx.strokeRect(bowlX, bowlY, bowlW, bowlD);
            } else if (cab.type === 'oven_hob') {
              const hobW = Math.min(bx2 - bx1 - 10, Math.max(26, cab.width * 0.72 * scale));
              const hobD = Math.min(boxBz2 - boxBz1 - 10, Math.max(20, cab.depth * 0.74 * scale));
              const hobX = (bx1 + bx2) / 2 - hobW / 2;
              const hobY = (boxBz1 + boxBz2) / 2 - hobD / 2;
              ctx.fillStyle = '#18181B';
              ctx.fillRect(hobX, hobY, hobW, hobD);
              ctx.strokeStyle = '#71717A';
              ctx.lineWidth = 1;
              ctx.strokeRect(hobX, hobY, hobW, hobD);
              for (const [rx, ry] of [
                [0.28, 0.3],
                [0.72, 0.3],
                [0.28, 0.7],
                [0.72, 0.7],
              ]) {
                ctx.beginPath();
                ctx.arc(hobX + hobW * rx, hobY + hobD * ry, Math.max(3, hobW * 0.14), 0, Math.PI * 2);
                ctx.stroke();
              }
            }
          } else {
            ctx.fillStyle = cab.elevation > 400 ? 'rgba(15, 118, 110, 0.14)' : carcassCol;
            ctx.fillRect(bx1, bz1, bx2 - bx1, bz2 - bz1);
            ctx.strokeStyle = isSelected ? selectCol : inkCol;
            ctx.lineWidth = isSelected ? 2.5 : 1.2;
            if (cab.elevation > 400) ctx.setLineDash([5, 3]);
            ctx.strokeRect(bx1, bz1, bx2 - bx1, bz2 - bz1);
            ctx.setLineDash([]);
            if (cab.type === 'blind_corner') {
              const blindW = Math.max(220, Math.min(cab.width - 240, cab.blindPanelWidth ?? 450));
              const blindX = cab.blindSide === 'right' ? bx2 - blindW * scale : bx1 + fp.leftOffset * scale;
              ctx.save();
              ctx.setLineDash([3, 2]);
              ctx.strokeStyle = '#D97706';
              ctx.strokeRect(blindX, bz1 + 2, blindW * scale, bz2 - bz1 - 4);
              ctx.restore();
            } else if ((cab.type === 'washing_machine' || cab.type === 'fridge_opening') && cab.appliance?.enabled !== false) {
              ctx.save();
              ctx.setLineDash([3, 3]);
              ctx.strokeStyle = dimCol;
              ctx.strokeRect(bx1 + 6, bz1 + 4, Math.max(8, bx2 - bx1 - 12), Math.max(8, bz2 - bz1 - 8));
              ctx.restore();
            }
          }

          // Kickplate setback dashed line
          if (cab.kickplate.enabled) {
            const kz = toPlanY((boxStartMm + boxD) - cab.kickplate.setback);
            ctx.save();
            ctx.setLineDash([3, 3]);
            ctx.strokeStyle = mutedInk;
            ctx.beginPath();
            ctx.moveTo(bx1 + fp.leftOffset * scale, kz);
            ctx.lineTo(bx2 - fp.rightOffset * scale, kz);
            ctx.stroke();
            ctx.restore();
          }

          // Masonite back & rear groove channels in Plan View
          if (cab.type !== 'desk') {
            const backInfo = resolveBackConstruction({ ...cab, depth: boxD });
            const bs = backInfo.settings;
            const tc = bs.carcassThickness;
            const tb = bs.masoniteThickness;
            const carX1 = toScreenX(cab.x + fp.leftOffset);
            const carX2 = toScreenX(cab.x + fp.leftOffset + cab.width);

            if (bs.method === 'nailed') {
              const ins = bs.nailedBackClearance;
              const mThickPx = Math.max(2.5, tb * scale);
              const mx1 = toScreenX(cab.x + fp.leftOffset + ins);
              const mx2 = toScreenX(cab.x + fp.leftOffset + cab.width - ins);
              const my = isIsland ? toPlanY(boxStartMm) - mThickPx : toPlanY(0) - mThickPx;
              ctx.fillStyle = MASONITE_STANDARD_COLOR_HEX;
              ctx.fillRect(mx1, my, Math.max(4, mx2 - mx1), mThickPx);
            } else {
              const gs = bs.grooveSetback;
              const gw = bs.grooveWidth;
              const gd = bs.grooveDepth;
              const mThickPx = Math.max(2.5, tb * scale);
              const gThickPx = Math.max(2, gw * scale);
              const gy = toPlanY(boxStartMm + gs);
              // Subtle groove corridor tint across back
              ctx.fillStyle = 'rgba(13, 148, 136, 0.22)';
              ctx.fillRect(carX1, gy, Math.max(4, carX2 - carX1), gThickPx);
              // Seated Masonite spanning groove depth on left/right gables
              const mx1 = toScreenX(cab.x + fp.leftOffset + (tc - gd));
              const mx2 = toScreenX(cab.x + fp.leftOffset + cab.width - (tc - gd));
              ctx.fillStyle = MASONITE_STANDARD_COLOR_HEX;
              ctx.fillRect(mx1, gy, Math.max(4, mx2 - mx1), mThickPx);
              // Dashed teal groove channel outlines on left & right gables
              ctx.save();
              ctx.strokeStyle = '#0F766E';
              ctx.lineWidth = 1.1;
              ctx.setLineDash([2, 2]);
              ctx.strokeRect(carX1, gy, tc * scale, gThickPx);
              ctx.strokeRect(carX2 - tc * scale, gy, tc * scale, gThickPx);
              ctx.restore();
            }
          }

          // Exposed End Gables in Plan View
          const matchDoorGable = cab.exposedGableMatchDoor !== false;
          const effGableColorId = matchDoorGable
            ? cab.materials.doorColorId
            : cab.materials.gableColorId || cab.materials.doorColorId;
          const gableColHex = colorMap.get(effGableColorId)?.hex ?? doorCol;
          const effGableEdgingColorId =
            cab.materials.gableEdgingColorId ||
            (matchDoorGable
              ? cab.materials.edgingColorId || cab.materials.doorColorId
              : effGableColorId);
          const gableEdgColHex = colorMap.get(effGableEdgingColorId)?.hex ?? gableColHex;
          const hasOverlay =
            cab.doorMount === 'overlay' && (cab.doorCount > 0 || cab.drawersExternal);
          const tdMm = cab.materials.doorThickness;
          const carcassD = boxD;
          const gableEdgeT = cab.materials.gableEdgingThickness ?? cab.materials.edgingThickness;
          const gableEdgePx = Math.max(1.5, Math.min(4, gableEdgeT * scale + 1));
          const gablePlanStartZ = toPlanY(
            isIsland
              ? boxStartMm - tdMm
              : cab.materials.backMount === 'nailed'
                ? -cab.materials.backThickness
                : 0,
          );
          const gablePlanD =
            (isIsland
              ? boxD + (hasOverlay ? tdMm : 0) + tdMm
              : cab.materials.backThickness + carcassD + gableEdgeT + tdMm + 5.6) * scale;
          const gableThickMm = cab.materials.gableThickness ?? cab.materials.carcassThickness;
          const carcassSideT = cab.materials.carcassThickness;
          const carcassLeftScreenX = toScreenX(cab.x + fp.leftOffset);
          const carcassRightScreenX = toScreenX(cab.x + fp.leftOffset + cab.width);
          if (cab.leftExposedGable?.enabled) {
            const gw = gableThickMm * scale;
            ctx.fillStyle = gableColHex;
            ctx.fillRect(bx1, gablePlanStartZ, gw, gablePlanD);
            ctx.fillStyle = gableEdgColHex;
            ctx.fillRect(bx1, gablePlanStartZ + gablePlanD - gableEdgePx, gw, gableEdgePx);
            ctx.strokeStyle = inkCol;
            ctx.lineWidth = 0.9;
            ctx.strokeRect(bx1, gablePlanStartZ, gw, gablePlanD);
          } else if (cab.materials.gableEdgingColorId) {
            const gw = carcassSideT * scale;
            const gFrontY = toPlanY(boxStartMm + boxD);
            ctx.fillStyle = gableEdgColHex;
            ctx.fillRect(carcassLeftScreenX, gFrontY - gableEdgePx, gw, gableEdgePx);
          }
          if (cab.rightExposedGable?.enabled) {
            const gw = gableThickMm * scale;
            ctx.fillStyle = gableColHex;
            ctx.fillRect(bx2 - gw, gablePlanStartZ, gw, gablePlanD);
            ctx.fillStyle = gableEdgColHex;
            ctx.fillRect(bx2 - gw, gablePlanStartZ + gablePlanD - gableEdgePx, gw, gableEdgePx);
            ctx.strokeStyle = inkCol;
            ctx.lineWidth = 0.9;
            ctx.strokeRect(bx2 - gw, gablePlanStartZ, gw, gablePlanD);
          } else if (cab.materials.gableEdgingColorId) {
            const gw = carcassSideT * scale;
            const gFrontY = toPlanY(boxStartMm + boxD);
            ctx.fillStyle = gableEdgColHex;
            ctx.fillRect(carcassRightScreenX - gw, gFrontY - gableEdgePx, gw, gableEdgePx);
          }

          // Doors & Swing Arcs in Plan View
          const doorCount = Math.max(0, Math.min(6, cab.doorCount));
          if (doorCount > 0) {
            const doorPanels = panels
              .filter(
                (p) =>
                  p.animRole === 'door_left' || p.animRole === 'door_right',
              )
              .sort((a, b) => a.x - b.x);
            const doorThickPx = Math.max(3, cab.materials.doorThickness * scale);
            const doorFrontBz =
              cab.doorMount === 'overlay' ? boxBz2 : boxBz2 - doorThickPx;

            if (doorPanels.length > 0) {
              for (let i = 0; i < doorPanels.length; i++) {
                const dp = doorPanels[i];
                const hinge =
                  dp.animRole === 'door_left'
                    ? 'left'
                    : dp.animRole === 'door_right'
                      ? 'right'
                      : getDoorHingeDirection(cab, i, doorPanels.length);
                const dx1 = toScreenX(cab.x + dp.x);
                const dx2 = toScreenX(cab.x + dp.x + dp.w);
                const rPx = dp.w * scale;

                ctx.fillStyle = doorCol;
                ctx.fillRect(dx1, doorFrontBz, dx2 - dx1, doorThickPx);
                ctx.strokeStyle = inkCol;
                ctx.lineWidth = 0.9;
                ctx.strokeRect(dx1, doorFrontBz, dx2 - dx1, doorThickPx);

                ctx.save();
                ctx.setLineDash([3, 3]);
                ctx.strokeStyle = dimCol;
                ctx.lineWidth = 1;
                ctx.beginPath();
                if (hinge === 'left') {
                  ctx.moveTo(dx1, doorFrontBz);
                  ctx.lineTo(dx1, doorFrontBz + rPx);
                  ctx.arc(dx1, doorFrontBz, rPx, Math.PI / 2, 0, true);
                } else {
                  ctx.moveTo(dx2, doorFrontBz);
                  ctx.lineTo(dx2, doorFrontBz + rPx);
                  ctx.arc(dx2, doorFrontBz, rPx, Math.PI / 2, Math.PI, false);
                }
                ctx.stroke();
                ctx.restore();
              }
            } else {
              const doorInsetOffset =
                cab.doorMount === 'overlay' ? 0 : cab.materials.carcassThickness;
              const sideGap = Math.max(1, cab.doorGap ?? 2);
              const startOffset =
                cab.doorMount === 'overlay' ? sideGap : doorInsetOffset + sideGap;
              let curX = cab.x + fp.leftOffset + startOffset;
              const totalSpan =
                cab.doorMount === 'overlay'
                  ? cab.width - 2 * sideGap
                  : cab.width - 2 * doorInsetOffset - 2 * sideGap;
              const eqW = (totalSpan - Math.max(0, doorCount - 1) * (2 * sideGap)) / doorCount;
              for (let i = 0; i < doorCount; i++) {
                const hinge = getDoorHingeDirection(cab, i, doorCount);
                const dx1 = toScreenX(curX);
                const dx2 = toScreenX(curX + eqW);
                const rPx = eqW * scale;

                ctx.fillStyle = doorCol;
                ctx.fillRect(dx1, doorFrontBz, dx2 - dx1, doorThickPx);
                ctx.strokeStyle = inkCol;
                ctx.lineWidth = 0.9;
                ctx.strokeRect(dx1, doorFrontBz, dx2 - dx1, doorThickPx);

                ctx.save();
                ctx.setLineDash([3, 3]);
                ctx.strokeStyle = dimCol;
                ctx.lineWidth = 1;
                ctx.beginPath();
                if (hinge === 'left') {
                  ctx.moveTo(dx1, doorFrontBz);
                  ctx.lineTo(dx1, doorFrontBz + rPx);
                  ctx.arc(dx1, doorFrontBz, rPx, Math.PI / 2, 0, true);
                } else {
                  ctx.moveTo(dx2, doorFrontBz);
                  ctx.lineTo(dx2, doorFrontBz + rPx);
                  ctx.arc(dx2, doorFrontBz, rPx, Math.PI / 2, Math.PI, false);
                }
                ctx.stroke();
                ctx.restore();

                curX += eqW + 2 * sideGap;
              }
            }
          }

          pushRotatedHitbox(bx1, bz1, bx2, bz2);

          ctx.fillStyle = inkCol;
          ctx.font = '600 10px "Plus Jakarta Sans", sans-serif';
          ctx.textAlign = 'center';
          ctx.fillText(cab.name, (bx1 + bx2) / 2, (bz1 + bz2) / 2 - 4, Math.max(24, bx2 - bx1 - 6));
          ctx.fillStyle = mutedInk;
          ctx.font = '500 9px "JetBrains Mono", monospace';
          ctx.fillText(
            `${formatDimValue(cab.width, unit)}×${formatDimValue(cab.depth, unit)}`,
            (bx1 + bx2) / 2,
            (bz1 + bz2) / 2 + 9,
            Math.max(24, bx2 - bx1 - 6),
          );
        }

        ctx.restore();
      }
    }

    // Overall Wall Dimension Lines
    if (mode === 'elevation') {
      drawDim(
        toScreenX(0),
        toScreenY(run.wallHeight),
        toScreenX(run.wallWidth),
        toScreenY(run.wallHeight),
        `Wall ${formatDim(run.wallWidth, unit)}`,
        -26,
      );
      drawDim(
        toScreenX(run.wallWidth),
        toScreenY(0),
        toScreenX(run.wallWidth),
        toScreenY(run.wallHeight),
        `Ceiling ${formatDim(run.wallHeight, unit)}`,
        32,
        true,
      );
    } else {
      drawDim(
        toScreenX(0),
        toScreenY(0),
        toScreenX(run.wallWidth),
        toScreenY(0),
        `Wall ${formatDim(run.wallWidth, unit)}`,
        -28,
      );
      drawDim(
        toScreenX(run.wallWidth),
        toScreenY(0),
        toScreenX(run.wallWidth),
        toScreenY(run.roomDepth),
        `Room Depth ${formatDim(run.roomDepth, unit)}`,
        32,
        true,
      );

      // Selected unit Masonite back construction callout in Plan View
      const selCab = selectedCabinetId
        ? run.cabinets.find((c) => c.id === selectedCabinetId)
        : null;
      if (selCab && selCab.type !== 'desk') {
        const bs = getBackSettings(selCab);
        const bc = resolveBackConstruction(selCab);
        const summary =
          bs.method === 'grooved'
            ? `${selCab.name}: Grooved ${bs.masoniteThickness}mm Masonite · ${bs.grooveWidth}×${bs.grooveDepth}mm groove @ ${bs.grooveSetback}mm setback · Usable D ${formatDim(bc.usableInnerDepth, unit)}`
            : `${selCab.name}: Nailed ${bs.masoniteThickness}mm Masonite · ${bs.nailedBackClearance}mm/edge clearance · Full D ${formatDim(bc.usableInnerDepth, unit)}`;
        ctx.save();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.font = '600 10px "JetBrains Mono", monospace';
        const tw = ctx.measureText(summary).width + 16;
        ctx.fillStyle = isDark ? 'rgba(24, 24, 27, 0.88)' : 'rgba(255, 255, 255, 0.9)';
        ctx.strokeStyle = bs.method === 'grooved' ? '#0F766E' : '#B45309';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect(12, cssH - 30, Math.min(cssW - 24, tw), 20, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = bs.method === 'grooved' ? (isDark ? '#5EEAD4' : '#0F766E') : (isDark ? '#FCD34D' : '#92400E');
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText(summary, 20, cssH - 20, cssW - 40);
        ctx.restore();
      }
    }

    hitboxesRef.current = newHitboxes;
    ctx.restore();
  }, [colors, mode, pan.x, pan.y, run, selectedCabinetId, theme, unit, zoom]);

  useEffect(() => {
    drawScene();
  }, [drawScene]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => drawScene());
    ro.observe(el);
    return () => ro.disconnect();
  }, [drawScene]);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origPanX: pan.x,
      origPanY: pan.y,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    if (Math.abs(dx) > 4 || Math.abs(dy) > 4) {
      dragRef.current.moved = true;
    }
    setPan({
      x: dragRef.current.origPanX + dx,
      y: dragRef.current.origPanY + dy,
    });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    if (!dragRef.current.moved) {
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      // Search top-most (last drawn) first
      const hit = [...hitboxesRef.current]
        .reverse()
        .find((b) => px >= b.x1 && px <= b.x2 && py >= b.y1 && py <= b.y2);
      onSelectCabinet(hit ? hit.id : null);
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.1 : 0.9;
    setZoom((z) => Math.max(0.4, Math.min(4, z * factor)));
  };

  const handleExportPNG = () => {
    if (!canvasRef.current) return;
    drawScene();
    const link = document.createElement('a');
    link.download = `${project.name.replace(/\s+/g, '_')}_${mode}.png`;
    link.href = canvasRef.current.toDataURL('image/png');
    link.click();
  };

  const handleExportPDF = () => {
    if (!canvasRef.current) return;
    drawScene();
    const titleByMode: Record<View2DMode, string> = {
      elevation: 'Front Elevation',
      plan: 'Top Plan View',
      side: 'Side Cross-Section',
      exploded: 'Exploded View',
      plinth: 'Plinth & Kickplate Plan',
      cleats: 'Structural Cleats Layout',
      drilling: 'Handle Drilling & Hinges',
      runners: 'Drawer Runner Clearances',
    };
    export2DCanvasToPDF(
      canvasRef.current,
      project,
      run,
      titleByMode[mode],
      unit,
      company,
    );
  };

  return (
    <div className="w-full h-full flex flex-col overflow-hidden select-none">
      {/* Non-overlapping 2D Toolbar */}
      <div className="shrink-0 px-2.5 py-1.5 border-b border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 flex flex-wrap items-center justify-between gap-1.5 z-10">
        {/* 2D Mode Segmented Switch */}
        <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700 overflow-x-auto max-w-full">
          {(
            [
              ['elevation', 'Elevation'],
              ['plan', 'Plan'],
              ['side', 'Side'],
              ['exploded', 'Exploded'],
              ['plinth', 'Plinth'],
              ['cleats', 'Cleats'],
              ['drilling', 'Drilling'],
              ['runners', 'Runners'],
            ] as [View2DMode, string][]
          ).map(([mVal, mLabel]) => (
            <button
              key={mVal}
              type="button"
              onClick={() => {
                setMode(mVal);
                resetView();
              }}
              className={`px-2 py-1 rounded-lg text-[11px] font-medium whitespace-nowrap transition-colors cursor-pointer ${
                mode === mVal
                  ? 'bg-[#082D5B] text-white'
                  : 'text-[#64748B] dark:text-slate-300 hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942]'
              }`}
            >
              {mLabel}
            </button>
          ))}
        </div>

        {/* Zoom & Export Controls */}
        <div className="flex items-center gap-1.5">
          <div className="flex items-center gap-0.5 p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.4, z * 0.85))}
              className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 cursor-pointer"
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={resetView}
              className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 cursor-pointer"
              title="Fit to screen"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(4, z * 1.15))}
              className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-300 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 cursor-pointer"
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="flex items-center gap-1 p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
            <button
              type="button"
              onClick={handleExportPNG}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-200/70 dark:hover:bg-zinc-700 whitespace-nowrap cursor-pointer"
              title="Download 2D PNG"
            >
              <Download className="w-3.5 h-3.5" />
              <span>PNG</span>
            </button>
            <button
              type="button"
              onClick={handleExportPDF}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold bg-[#F36C0B] hover:bg-[#D95D04] text-white whitespace-nowrap cursor-pointer"
              title="Export 2D PDF"
            >
              <FileText className="w-3.5 h-3.5" />
              <span>PDF</span>
            </button>
          </div>
        </div>
      </div>

      {/* Canvas Container */}
      <div ref={containerRef} className="relative flex-1 min-h-0 overflow-hidden">
        <canvas
          ref={canvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onWheel={handleWheel}
          className="w-full h-full block touch-none cursor-grab active:cursor-grabbing"
        />
      </div>
    </div>
  );
};
