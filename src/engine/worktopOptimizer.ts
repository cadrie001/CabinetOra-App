import { CabinetSpec, RoomRun, WorktopCutPiece, WorktopCutPlan } from '../types';
import { getWorktopPattern } from '../data/worktopColors';

const WORKTOP_ELIGIBLE_TYPES = new Set<CabinetSpec['type']>([
  'base',
  'drawer',
  'sink',
  'oven_hob',
  'bin',
  'spice_rack',
  'wine_wood',
  'wine_steel',
  'blind_corner',
  'washing_machine',
]);

export function optimizeRunWorktops(run: RoomRun): WorktopCutPlan[] {
  const candidates = run.cabinets
    .filter(
      (c) =>
        c.worktop?.enabled &&
        WORKTOP_ELIGIBLE_TYPES.has(c.type) &&
        Math.abs((((c.rotationY ?? 0) % 360) + 360) % 360) <= 1,
    )
    .sort((a, b) => a.x - b.x);

  if (candidates.length === 0) return [];

  // Group into continuous linear chains sharing top elevation, z-row & pattern
  const chains: CabinetSpec[][] = [];
  for (const cab of candidates) {
    const prevChain = chains[chains.length - 1];
    if (!prevChain) {
      chains.push([cab]);
      continue;
    }
    const last = prevChain[prevChain.length - 1];
    const lastTopY = last.elevation + (last.kickplate.enabled ? last.kickplate.height : 0) + last.height;
    const curTopY = cab.elevation + (cab.kickplate.enabled ? cab.kickplate.height : 0) + cab.height;
    const touches = Math.abs(cab.x - (last.x + last.width + (last.rightFiller.enabled ? last.rightFiller.width : 0) + (last.rightExposedGable?.enabled ? last.materials.gableThickness ?? last.materials.carcassThickness : 0))) <= 45;
    const sameRow = Math.abs((cab.z ?? 0) - (last.z ?? 0)) <= 5;
    const sameMat =
      cab.worktop!.patternId === last.worktop!.patternId &&
      cab.worktop!.material === last.worktop!.material &&
      Math.abs(lastTopY - curTopY) <= 5;

    if (touches && sameRow && sameMat) {
      prevChain.push(cab);
    } else {
      chains.push([cab]);
    }
  }

  return chains.map((chain) => {
    const first = chain[0];
    const last = chain[chain.length - 1];
    const wt = first.worktop!;
    const pattern = getWorktopPattern(wt.patternId);
    const stockLen = Math.max(1800, Math.min(4200, wt.slabLengthMm ?? 3600));
    const stockWidth = Math.max(600, Math.min(900, wt.slabWidthMm ?? 600));
    const overhangL = wt.overhangLeft ?? 0;
    const overhangR = last.worktop?.overhangRight ?? 0;

    const startWorld = first.x - overhangL;
    const lastRightWorld =
      last.x +
      (last.leftExposedGable?.enabled ? last.materials.gableThickness ?? last.materials.carcassThickness : 0) +
      (last.leftFiller.enabled ? last.leftFiller.width : 0) +
      last.width +
      (last.rightFiller.enabled ? last.rightFiller.width : 0) +
      (last.rightExposedGable?.enabled ? last.materials.gableThickness ?? last.materials.carcassThickness : 0) +
      overhangR;

    const totalLen = Math.max(300, Math.round(lastRightWorld - startWorld));

    // Identify seam positions between cabinets and cutout forbidden zones (Sink & Stove Hob)
    const seams: number[] = [];
    const cutouts: { start: number; end: number; label: string }[] = [];

    for (let i = 0; i < chain.length; i++) {
      const c = chain[i];
      const leftPad =
        (c.leftExposedGable?.enabled ? c.materials.gableThickness ?? c.materials.carcassThickness : 0) +
        (c.leftFiller.enabled ? c.leftFiller.width : 0);
      const cRelStart = Math.round(c.x + leftPad - startWorld);
      const cRelEnd = Math.round(cRelStart + c.width);

      if (i > 0) {
        seams.push(cRelStart);
      }

      if (c.type === 'sink') {
        const halfCut = Math.min(390, c.width * 0.44);
        const mid = (cRelStart + cRelEnd) / 2;
        cutouts.push({ start: mid - halfCut, end: mid + halfCut, label: `${c.name} Sink Cutout` });
      } else if (c.type === 'oven_hob' || c.appliance?.kind === 'oven_hob') {
        const halfCut = Math.min(285, (c.appliance?.cutoutWidthMm ?? 560) / 2);
        const mid = (cRelStart + cRelEnd) / 2;
        cutouts.push({ start: mid - halfCut, end: mid + halfCut, label: `${c.name} Hob Cutout` });
      }
    }

    const isSafeJoin = (pos: number): boolean => {
      if (pos < 350 || pos > totalLen - 350) return false;
      for (const co of cutouts) {
        if (pos >= co.start - 150 && pos <= co.end + 150) return false;
      }
      return true;
    };

    const joinOffsetsMm: number[] = [];
    let cursor = 0;
    while (totalLen - cursor > stockLen) {
      const maxReach = cursor + stockLen;
      const minReach = cursor + Math.min(stockLen - 150, 450);

      // Prefer a cabinet boundary seam within [minReach, maxReach] that avoids all cutouts
      const seamCands = seams
        .filter((s) => s >= minReach && s <= maxReach && isSafeJoin(s))
        .sort((a, b) => b - a);

      let chosenJoin: number;
      if (seamCands.length > 0) {
        chosenJoin = seamCands[0];
      } else {
        // Fallback: walk back from maxReach in 25mm steps until clear of sink/hob cutout
        chosenJoin = maxReach;
        while (chosenJoin > minReach && !isSafeJoin(chosenJoin)) {
          chosenJoin -= 25;
        }
        chosenJoin = Math.round(chosenJoin);
      }

      joinOffsetsMm.push(chosenJoin);
      cursor = chosenJoin;
    }

    const boundaries = [0, ...joinOffsetsMm, totalLen];
    const pieces: WorktopCutPiece[] = [];
    for (let i = 0; i < boundaries.length - 1; i++) {
      const s = boundaries[i];
      const e = boundaries[i + 1];
      const len = Math.round(e - s);
      const notes = cutouts
        .filter((co) => co.end > s && co.start < e)
        .map((co) => `${co.label} @ ${Math.round(co.start - s)}–${Math.round(co.end - s)}mm`);
      pieces.push({
        pieceLabel: boundaries.length > 2 ? `Worktop Section ${i + 1}/${boundaries.length - 1}` : 'One-Piece Worktop',
        startMm: Math.round(s),
        endMm: Math.round(e),
        lengthMm: len,
        widthMm: stockWidth,
        thicknessMm: wt.thickness,
        joinAfterMm: i < boundaries.length - 2 ? Math.round(e) : null,
        cutoutNotes: notes,
      });
    }

    // Best-fit bin packing into standard `stockLen` slabs to report offcut salvage & slab count
    const slabsRemaining: number[] = [];
    const sortedCuts = [...pieces].sort((a, b) => b.lengthMm - a.lengthMm);
    const slabKerf = 6;
    for (const piece of sortedCuts) {
      let placedIdx = -1;
      let bestRem = Infinity;
      for (let i = 0; i < slabsRemaining.length; i++) {
        if (slabsRemaining[i] >= piece.lengthMm + slabKerf && slabsRemaining[i] - piece.lengthMm < bestRem) {
          bestRem = slabsRemaining[i] - piece.lengthMm;
          placedIdx = i;
        }
      }
      if (placedIdx >= 0) {
        slabsRemaining[placedIdx] -= piece.lengthMm + slabKerf;
      } else {
        slabsRemaining.push(Math.max(0, stockLen - piece.lengthMm));
      }
    }

    const totalStockBought = slabsRemaining.length * stockLen;
    const wastePercent =
      totalStockBought > 0
        ? Math.max(0, Math.round(((totalStockBought - totalLen) / totalStockBought) * 1000) / 10)
        : 0;

    const savingNotes: string[] = [];
    if (joinOffsetsMm.length === 0) {
      savingNotes.push(
        `Fits cleanly inside 1× ${stockLen}×${stockWidth}mm slab (0 joins; ${stockLen - totalLen}mm offcut saved).`,
      );
    } else {
      savingNotes.push(
        `Optimal ${joinOffsetsMm.length} mason-mitre join(s) placed clear of sink/hob cutouts using ${slabsRemaining.length}× ${stockLen}×${stockWidth}mm slabs.`,
      );
    }
    if (stockWidth > 600) {
      savingNotes.push(
        `Upgraded top width to ${stockWidth}mm (from standard 600mm) for deep overhang / breakfast bar.`,
      );
    }

    return {
      runId: run.id,
      runName: run.name,
      patternName: pattern.name,
      material: wt.material,
      totalRunLengthMm: totalLen,
      stockSlabLengthMm: stockLen,
      stockSlabWidthMm: stockWidth,
      stockSlabsRequired: slabsRemaining.length,
      pieces,
      offcutsMm: slabsRemaining.map((v) => Math.max(0, Math.round(v))),
      joinOffsetsMm,
      wastePercent,
      savingNotes,
    };
  });
}
