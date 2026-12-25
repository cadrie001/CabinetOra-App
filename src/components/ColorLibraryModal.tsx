import React, { useMemo, useRef, useState } from 'react';
import { Check, Download, Plus, RotateCcw, Trash2, Upload, X } from 'lucide-react';
import {
  DEFAULT_PG_BISON_COLORS,
  buildColorLookupMap,
  inferMelamineCategory,
} from '../data/pgBisonColors';
import { MelamineColor } from '../types';
import { getUploadedBoardTexture } from '../data/extraBoardTextures';

export type ColorTargetRole =
  | 'carcassColorId'
  | 'doorColorId'
  | 'interiorColorId'
  | 'edgingColorId'
  | 'gableColorId'
  | 'gableEdgingColorId'
  | 'topFillerColorId';

interface ColorLibraryModalProps {
  colors: MelamineColor[];
  onUpdateColors: (next: MelamineColor[]) => void;
  activeRole: ColorTargetRole;
  onChangeRole: (role: ColorTargetRole) => void;
  selectedColors: {
    carcassColorId: string;
    doorColorId: string;
    interiorColorId: string;
    edgingColorId: string;
    gableColorId: string;
    gableEdgingColorId: string;
    topFillerColorId: string;
  };
  onPickColor: (role: ColorTargetRole, colorId: string) => void;
  onClose: () => void;
}

const ROLE_LABELS: { key: ColorTargetRole; label: string }[] = [
  { key: 'doorColorId', label: 'Doors & Fronts' },
  { key: 'carcassColorId', label: 'Carcass' },
  { key: 'interiorColorId', label: 'Interior & Shelves' },
  { key: 'edgingColorId', label: 'Edging' },
  { key: 'gableColorId', label: 'Exposed Gables' },
  { key: 'gableEdgingColorId', label: 'Gable Edging' },
  { key: 'topFillerColorId', label: 'Top Filler' },
];

type RangeFilter =
  | 'all'
  | 'Melawood'
  | 'Supagloss'
  | 'Supamatt'
  | 'Supatexture'
  | 'Carcassing'
  | 'Woodgrain'
  | 'Tops'
  | 'Uploaded Textures';

const RANGE_FILTERS: { key: RangeFilter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'Melawood', label: 'Melawood' },
  { key: 'Supagloss', label: 'Supagloss' },
  { key: 'Supamatt', label: 'Supamatt' },
  { key: 'Supatexture', label: 'Supatexture' },
  { key: 'Carcassing', label: 'Carcassing' },
  { key: 'Woodgrain', label: 'Woodgrains' },
  { key: 'Uploaded Textures', label: 'Uploaded textures' },
  { key: 'Tops', label: 'Formica / Luxora' },
];

export const ColorLibraryModal: React.FC<ColorLibraryModalProps> = ({
  colors,
  onUpdateColors,
  activeRole,
  onChangeRole,
  selectedColors,
  onPickColor,
  onClose,
}) => {
  const [search, setSearch] = useState('');
  const [rangeFilter, setRangeFilter] = useState<RangeFilter>('all');
  const [editing, setEditing] = useState<MelamineColor | null>(null);
  const [isAdding, setIsAdding] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const colorMap = useMemo(() => buildColorLookupMap(colors), [colors]);

  const [form, setForm] = useState<Omit<MelamineColor, 'id'>>({
    name: '',
    code: '',
    hex: '#D4C5B2',
    finish: 'Peen',
    category: 'Solid',
    isWoodgrain: false,
  });

  const filtered = colors.filter((c) => {
    if (rangeFilter === 'Woodgrain') {
      if (!c.isWoodgrain) return false;
    } else if (rangeFilter === 'Tops') {
      const isTopRange =
        (c.ranges ?? []).some(
          (r) => r.includes('Formica') || r.includes('Luxora'),
        ) ||
        c.finish === 'Formica' ||
        c.finish === 'Lifeseal' ||
        c.finish === 'Luxora Premium Worktops';
      if (!isTopRange) return false;
    } else if (rangeFilter !== 'all') {
      if (!(c.ranges ?? []).includes(rangeFilter)) return false;
    }

    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      c.name.toLowerCase().includes(q) ||
      c.code.toLowerCase().includes(q) ||
      c.category.toLowerCase().includes(q) ||
      c.finish.toLowerCase().includes(q) ||
      (c.ranges ?? []).some((r) => r.toLowerCase().includes(q))
    );
  });

  const startAdd = () => {
    setIsAdding(true);
    setEditing(null);
    setForm({
      name: '',
      code: 'PGB-CUS',
      hex: '#C9B99F',
      finish: 'Matt',
      category: 'Solid',
      isWoodgrain: false,
    });
  };

  const startEdit = (c: MelamineColor) => {
    setEditing(c);
    setIsAdding(false);
    setForm({
      name: c.name,
      code: c.code,
      hex: c.hex,
      finish: c.finish,
      category: c.category,
      isWoodgrain: c.isWoodgrain,
      ranges: c.ranges,
      finishes: c.finishes,
    });
  };

  const saveForm = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) return;
    if (isAdding) {
      const next: MelamineColor = {
        ...form,
        id: `pg-custom-${Date.now()}`,
      };
      onUpdateColors([next, ...colors]);
      onPickColor(activeRole, next.id);
      setIsAdding(false);
    } else if (editing) {
      onUpdateColors(
        colors.map((c) => (c.id === editing.id ? { ...c, ...form } : c)),
      );
      setEditing(null);
    }
  };

  const handleDelete = (id: string) => {
    if (colors.length <= 1) return;
    onUpdateColors(colors.filter((c) => c.id !== id));
  };

  const handleExportJSON = () => {
    const blob = new Blob([JSON.stringify(colors, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'pg_bison_colour_library.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportJSON = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].name && parsed[0].hex) {
          const normalized: MelamineColor[] = parsed.map((item, idx) => {
            const id = String(item.id || `pgb-imp-${idx}`);
            const inferred = inferMelamineCategory(id, String(item.name));
            return {
              id,
              name: String(item.name),
              code: String(item.code || 'PGB'),
              hex: String(item.hex),
              finish: (item.finish || 'Matt') as MelamineColor['finish'],
              category: item.category || inferred.category,
              isWoodgrain:
                typeof item.isWoodgrain === 'boolean'
                  ? item.isWoodgrain
                  : inferred.isWoodgrain,
              ranges: Array.isArray(item.ranges) ? item.ranges : undefined,
              finishes: Array.isArray(item.finishes) ? item.finishes : undefined,
            };
          });
          onUpdateColors(normalized);
        }
      } catch {
        // invalid JSON ignored safely
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const currentColorId = selectedColors[activeRole];
  const resolvedCurrentId = colorMap.get(currentColorId)?.id ?? currentColorId;

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
      <div className="w-full sm:max-w-3xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#111C2E] border border-[#E2E8F0] dark:border-[#1E2E47] shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 bg-[#082D5B] text-white border-b-2 border-[#F36C0B]">
          <div>
            <h2 className="text-base font-bold">
              Board &amp; Finish Colour Library ({colors.length} Finishes)
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Hex values are approximate — verify against physical board samples.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Role Target Tabs */}
        <div className="px-5 pt-3 pb-2 border-b border-[#E2E8F0] dark:border-[#1E2E47] flex flex-wrap gap-1.5">
          {ROLE_LABELS.map((r) => {
            const swatch = colorMap.get(selectedColors[r.key]);
            const isAct = activeRole === r.key;
            return (
              <button
                key={r.key}
                type="button"
                onClick={() => onChangeRole(r.key)}
                className={`inline-flex items-center gap-2 min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors cursor-pointer ${
                  isAct
                    ? 'bg-[#082D5B] text-white border-[#082D5B]'
                    : 'bg-[#F5F7FA] dark:bg-[#0B1320] text-[#172B45] dark:text-slate-300 border-[#E2E8F0] dark:border-[#1E2E47]'
                }`}
              >
                <span
                  className="w-3.5 h-3.5 rounded border border-black/20 shrink-0"
                  style={{ backgroundColor: swatch?.hex ?? '#ccc' }}
                />
                <span className="whitespace-nowrap">{r.label}</span>
              </button>
            );
          })}
        </div>

        {/* Search, Range Filters & Library Actions */}
        <div className="px-5 py-3 space-y-2.5 border-b border-[#E2E8F0] dark:border-[#1E2E47]">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search Nata, Bellavista, Esperanza Oak, Iceberg..."
              className="flex-1 min-w-[180px] min-h-[38px] px-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0B1320] text-sm text-[#172B45] dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-[#0756A5]"
            />
            <button
              type="button"
              onClick={startAdd}
              className="inline-flex items-center gap-1 min-h-[38px] px-3 rounded-xl bg-[#F36C0B] hover:bg-[#D95D04] text-white text-xs font-semibold cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Colour</span>
            </button>
            <button
              type="button"
              onClick={handleExportJSON}
              className="inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              title="Export colour JSON"
            >
              <Download className="w-3.5 h-3.5" />
              <span>JSON</span>
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              title="Import colour JSON"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import</span>
            </button>
            <button
              type="button"
              onClick={() => onUpdateColors([...DEFAULT_PG_BISON_COLORS])}
              className="inline-flex items-center gap-1 min-h-[38px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium text-zinc-600 dark:text-zinc-400 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
              title="Reset PG Bison 87-colour library"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportJSON}
              className="hidden"
            />
          </div>

          <div className="flex flex-wrap gap-1.5">
            {RANGE_FILTERS.map((rf) => (
              <button
                key={rf.key}
                type="button"
                onClick={() => setRangeFilter(rf.key)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border cursor-pointer transition-colors ${
                  rangeFilter === rf.key
                    ? 'bg-[#082D5B] text-white border-[#082D5B]'
                    : 'border-[#E2E8F0] dark:border-[#1E2E47] text-[#64748B] dark:text-slate-300 hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942]'
                }`}
              >
                {rf.label}
              </button>
            ))}
          </div>
        </div>

        {/* Add / Edit Inline Form */}
        {(isAdding || editing) && (
          <form
            onSubmit={saveForm}
            className="px-5 py-3 bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 grid grid-cols-2 sm:grid-cols-6 gap-2 items-end"
          >
            <div className="col-span-2">
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Colour Name
              </label>
              <input
                type="text"
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                className="w-full h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Code
              </label>
              <input
                type="text"
                value={form.code}
                onChange={(e) => setForm({ ...form, code: e.target.value })}
                className="w-full h-9 px-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Hex
              </label>
              <div className="flex items-center gap-1">
                <input
                  type="color"
                  value={form.hex}
                  onChange={(e) => setForm({ ...form, hex: e.target.value })}
                  className="w-9 h-9 rounded cursor-pointer border-0 bg-transparent p-0"
                />
                <input
                  type="text"
                  value={form.hex}
                  onChange={(e) => setForm({ ...form, hex: e.target.value })}
                  className="w-full h-9 px-1.5 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Finish
              </label>
              <select
                value={form.finish}
                onChange={(e) =>
                  setForm({
                    ...form,
                    finish: e.target.value as MelamineColor['finish'],
                    isWoodgrain: e.target.value === 'Linear' || form.isWoodgrain,
                  })
                }
                className="w-full h-9 px-2 rounded-lg border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
              >
                <option value="Peen">Peen</option>
                <option value="Matt">Matt</option>
                <option value="Linear">Linear (Grain)</option>
                <option value="Textured">Textured</option>
                <option value="Gloss">Gloss</option>
                <option value="Monteo">Monteo</option>
                <option value="Formica">Formica</option>
                <option value="Lifeseal">Lifeseal</option>
              </select>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="submit"
                className="flex-1 h-9 rounded-lg bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold cursor-pointer"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsAdding(false);
                  setEditing(null);
                }}
                className="h-9 px-2.5 rounded-lg border border-zinc-300 dark:border-zinc-700 text-xs cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </form>
        )}

        {/* Swatch Grid */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {filtered.map((c) => {
            const texture = getUploadedBoardTexture(c.id);
            const isSelected = c.id === currentColorId || c.id === resolvedCurrentId;
            const rangeSummary =
              c.ranges && c.ranges.length > 0 ? c.ranges.slice(0, 2).join(', ') : c.category;
            return (
              <div
                key={c.id}
                className={`group relative rounded-xl border p-2.5 transition-all ${
                  isSelected
                    ? 'border-[#F36C0B] ring-2 ring-[#F36C0B]/30 bg-[#F36C0B]/8'
                    : 'border-[#E2E8F0] dark:border-[#1E2E47] hover:border-[#0756A5]'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onPickColor(activeRole, c.id)}
                  className="w-full text-left cursor-pointer"
                >
                  <div
                    className="w-full h-16 rounded-lg border border-black/10 relative overflow-hidden mb-2"
                    style={{ backgroundColor: c.hex }}
                  >
                    {texture && (
                      <img src={texture.url} alt="" loading="lazy" decoding="async"
                        className="absolute inset-0 w-full h-full object-cover"
                        onError={(event) => { event.currentTarget.hidden = true; }}
                      />
                    )}
                    {!texture && c.isWoodgrain && (
                      <div
                        className="absolute inset-0 opacity-20"
                        style={{
                          backgroundImage:
                            'repeating-linear-gradient(90deg, transparent, transparent 4px, rgba(0,0,0,0.22) 4px, rgba(0,0,0,0.22) 5px)',
                        }}
                      />
                    )}
                    {isSelected && (
                      <div className="absolute top-1.5 right-1.5 w-5 h-5 rounded-full bg-[#F36C0B] text-white flex items-center justify-center shadow">
                        <Check className="w-3 h-3" />
                      </div>
                    )}
                  </div>
                  <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                    {c.name}
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 font-mono truncate">
                    {c.code} · {c.finish}
                  </div>
                  <div className="text-[10px] text-zinc-400 dark:text-zinc-500 truncate mt-0.5">
                    {rangeSummary}
                  </div>
                </button>
                {!texture && <div className="mt-1.5 flex items-center justify-between pt-1.5 border-t border-zinc-100 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => startEdit(c)}
                    className="text-[11px] font-medium text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 cursor-pointer"
                  >
                    Edit
                  </button>
                  {colors.length > 1 && (
                    <button
                      type="button"
                      onClick={() => handleDelete(c.id)}
                      className="text-zinc-400 hover:text-red-600 cursor-pointer"
                      title="Delete swatch"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
