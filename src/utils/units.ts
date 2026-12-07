import { DisplayUnit } from '../types';

export function mmToUnitNumber(mm: number, unit: DisplayUnit): number {
  if (!Number.isFinite(mm)) return 0;
  if (unit === 'm') {
    return Math.round((mm / 1000) * 10000) / 10000;
  }
  return Math.round(mm * 10) / 10;
}

export function unitNumberToMm(value: number, unit: DisplayUnit): number {
  if (!Number.isFinite(value)) return 0;
  if (unit === 'm') {
    return Math.round(value * 1000 * 10) / 10;
  }
  return Math.round(value * 10) / 10;
}

export function formatDimValue(mm: number, unit: DisplayUnit): string {
  const num = mmToUnitNumber(mm, unit);
  return Number.isFinite(num) ? String(num) : '0';
}

export function formatDim(mm: number, unit: DisplayUnit): string {
  return `${formatDimValue(mm, unit)} ${unit}`;
}

export function formatDimsPair(aMm: number, bMm: number, unit: DisplayUnit): string {
  return `${formatDimValue(aMm, unit)}×${formatDimValue(bMm, unit)} ${unit}`;
}

export function formatDimsTriple(
  aMm: number,
  bMm: number,
  cMm: number,
  unit: DisplayUnit,
): string {
  return `${formatDimValue(aMm, unit)}×${formatDimValue(bMm, unit)}×${formatDimValue(cMm, unit)} ${unit}`;
}
