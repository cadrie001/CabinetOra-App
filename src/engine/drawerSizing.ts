import type { CabinetSpec } from '../types';

/**
 * Returns equal slot heights (mm), or null if the requested bank does not fit.
 * A slot includes its front gap; geometry.ts deducts the gap to get the front.
 * External doorless banks and desk pedestals fill their available opening.
 * Mixed units retain the previous bank height when feasible.
 */
export function getEqualDrawerSlotHeights(
  cab: CabinetSpec,
  count: number,
): number[] | null {
  if (!Number.isInteger(count) || count < 0 || count > 6) return null;
  if (count === 0) return [];

  const tc = cab.materials.carcassThickness;
  const ts = cab.materials.shelfThickness;
  const gap = Math.max(1, cab.doorGap ?? 2);
  const inset = cab.doorMount === 'inset';
  const desk = cab.type === 'desk';
  const external = desk || cab.drawersExternal;
  const hasSuitcase = cab.type === 'wardrobe' && cab.suitcaseBox.enabled && cab.suitcaseBox.height > 120;
  const suitcaseH = hasSuitcase ? Math.min(cab.height - 400, cab.suitcaseBox.height) : 0;
  const mainBoxH = cab.height - suitcaseH;
  const innerH = Math.max(20, cab.height - 2 * tc);
  let budget: number;
  const fullOpening = desk || (external && cab.doorCount === 0);
  const minimumSlot = desk ? 60 + gap : external ? 56 + gap : 88;
  const maximumSlot = external ? Infinity : 220;

  if (desk) {
    const H = Math.max(600, cab.height);
    budget = inset ? H - 2 * tc - gap : H - tc;
  } else if (external) {
    budget = cab.doorCount === 0
      ? (inset ? innerH - gap : cab.height)
      : (hasSuitcase ? mainBoxH - (inset ? tc * 1.5 : 0) : inset ? innerH - gap : cab.height) - 180;
  } else {
    // Internal bank starts above the bottom board, with 15mm clearance and
    // a fixed top shelf. Its original engine uses a 220mm max per slot.
    budget = mainBoxH - tc - 15 - Math.max(tc, ts) - tc;
  }

  if (!Number.isFinite(budget) || budget < count * minimumSlot) return null;
  const oldCount = Math.max(0, Math.min(6, cab.drawerCount));
  const previousTotal = Array.from({ length: oldCount }, (_, i) => {
    const h = cab.drawerHeights[i] ?? 180;
    return Number.isFinite(h) && h > 0 ? Math.min(h, maximumSlot) : 180;
  }).reduce((sum, h) => sum + h, 0);
  const target = fullOpening ? budget : previousTotal || 180 * count;
  const total = Math.min(budget, count * maximumSlot, Math.max(count * minimumSlot, target));
  // Exact fractional slots avoid a cumulative rounding error or a different
  // last drawer. Cutting-list rounding stays in the existing panel engine.
  return Array.from({ length: count }, () => total / count);
}
