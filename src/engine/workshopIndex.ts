import type { CuttingPart, MaterialSheetGroup, Project } from '../types';

export interface WorkshopPart {
  code: string;
  part: CuttingPart;
  copies: { number: number; sheet: string; oversized: boolean; qr: string }[];
}
/** Use the same filtered report for labels and assembly packs. Do not change cutting sizes. */
export function buildWorkshopIndex(parts: CuttingPart[], groups: MaterialSheetGroup[]): WorkshopPart[] {
  const locations = new Map<string, { sheet: string; oversized: boolean }[]>();
  for (const group of groups) {
    for (const sheet of group.sheets) {
      for (const placed of sheet.parts) {
        const entries = locations.get(placed.partId) ?? [];
        entries.push({
          sheet: `${group.colorCode} / ${group.thickness}mm / Sheet ${sheet.index}`,
          oversized: Boolean(placed.oversized),
        });
        locations.set(placed.partId, entries);
      }
    }
  }
  const seen = new Set<string>();
  return parts.map((part, index) => {
    if (seen.has(part.id)) throw new Error('Duplicate cutting-part identifier. Refresh the report before exporting.');
    seen.add(part.id);
    if (!Number.isInteger(part.qty) || part.qty < 1 || part.qty > 10000) {
      throw new Error('Invalid cutting quantity for ' + part.name);
    }
    const code = 'P' + String(index + 1).padStart(4, '0');
    const copies = Array.from({ length: part.qty }, (_, i) => {
      const location = locations.get(part.id)?.[i];
      return {
        number: i + 1,
        sheet: location?.sheet ?? (part.boardMaterialKind === 'timber' ? 'Timber stock schedule' : 'Not on nesting sheet - verify'),
        oversized: Boolean(location?.oversized),
        // Offline QR text, not a website URL. Contains no customer name, phone, email or credentials.
        qr: JSON.stringify({ co: 1, id: part.id, copy: i + 1,
          w: part.widthW, l: part.lengthL, t: part.thickness, grain: part.grain,
          edges: part.wlNotation, material: part.colorCode }),
      };
    });
    return { code, part, copies };
  });
}

export function scopedWorkshopProjects(project: Project, extras: Project[], filterRunId: string): Project[] {
  const runs = filterRunId !== 'all' && project.runs.some(r => r.id === filterRunId)
    ? project.runs.filter(r => r.id === filterRunId) : project.runs;
  const seen = new Set([project.id]);
  const output = [{ ...project, runs }];
  for (const extra of extras) {
    if (seen.has(extra.id)) continue;
    seen.add(extra.id);
    output.push(extra);
  }
  return output;
}
