import React, { useMemo, useState } from 'react';
import { Check, Info, X } from 'lucide-react';
import {
  DEFAULT_COSTING_SETTINGS,
  DEFAULT_SHEET_SETTINGS,
  createTemplateRun,
} from '../data/pgBisonColors';
import { CompanyProfile, MelamineColor, Project } from '../types';
import { MenuTemplateId } from './MainMenu';

interface NewProjectModalProps {
  colors: MelamineColor[];
  company: CompanyProfile;
  initialTemplate?: MenuTemplateId;
  defaultProjectNumber: number;
  onCreate: (project: Project) => void;
  creating?: boolean;
  errorMessage?: string | null;
  onClose: () => void;
}

export const NewProjectModal: React.FC<NewProjectModalProps> = ({
  colors,
  company,
  initialTemplate = 'kitchen_base_wall',
  defaultProjectNumber,
  onCreate,
  onClose,
  creating = false,
  errorMessage = null,
}) => {
  const [projectId] = useState(() => `proj-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`);
  const [name, setName] = useState(`Project ${defaultProjectNumber}`);
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [projectLocation, setProjectLocation] = useState('');
  const [notes, setNotes] = useState('');
  const [template, setTemplate] = useState<MenuTemplateId>(initialTemplate);
  const [preferredColorId, setPreferredColorId] = useState<string>('pgb-white');
  const [colorSearch, setColorSearch] = useState('');

  const selectedColor = useMemo(
    () => colors.find((c) => c.id === preferredColorId) ?? colors[0],
    [colors, preferredColorId],
  );

  const filteredColors = useMemo(() => {
    const q = colorSearch.trim().toLowerCase();
    if (!q) return colors;
    return colors.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q) ||
        c.finish.toLowerCase().includes(q),
    );
  }, [colorSearch, colors]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (creating) return;
    const run = createTemplateRun(template, preferredColorId);
    const nextProject: Project = {
      id: projectId,
      name: name.trim() || `Project ${defaultProjectNumber}`,
      clientName: clientName.trim(),
      clientPhone: clientPhone.trim(),
      clientEmail: clientEmail.trim(),
      projectLocation: projectLocation.trim(),
      preferredBoardColorId: preferredColorId,
      notes: notes.trim(),
      updatedAt: new Date().toISOString(),
      runs: [run],
      activeRunId: run.id,
      sheetSettings: { ...DEFAULT_SHEET_SETTINGS },
      costing: {
        ...DEFAULT_COSTING_SETTINGS,
        businessName: company.organisationName || DEFAULT_COSTING_SETTINGS.businessName,
      },
    };
    onCreate(nextProject);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl max-h-[92vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#111C2E] border border-[#E2E8F0] dark:border-[#1E2E47] shadow-2xl overflow-hidden">
        <div className="px-5 py-4 bg-[#082D5B] text-white border-b-2 border-[#F36C0B] flex items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold">
              New Joinery Project
            </h2>
            <p className="text-xs text-slate-300">
              Enter client, site location &amp; preferred outside board colour
            </p>
          </div>
          <button
            type="button"
            onClick={onClose} disabled={creating}
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Project Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Dlamini Kitchen & Wardrobes"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Starting Template
              </label>
              <select
                value={template}
                onChange={(e) => setTemplate(e.target.value as MenuTemplateId)}
                className="w-full h-10 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm"
              >
                <option value="kitchen_base_wall">Kitchen Base &amp; Top Cupboards</option>
                <option value="wardrobe_4door">4-Door Built-In Wardrobe</option>
                <option value="blank_wall">Blank Room Run (White Base)</option>
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Client Name
              </label>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="e.g. Mrs. N. Khumalo"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Project Location / Address
              </label>
              <input
                type="text"
                value={projectLocation}
                onChange={(e) => setProjectLocation(e.target.value)}
                placeholder="e.g. Bryanston, Johannesburg"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Client Phone Number
              </label>
              <input
                type="tel"
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
                placeholder="e.g. +27 82 555 0142"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Client Email
              </label>
              <input
                type="email"
                value={clientEmail}
                onChange={(e) => setClientEmail(e.target.value)}
                placeholder="client@example.co.za"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm"
              />
            </div>
          </div>

          {/* Client Preferred Board Colour Selector */}
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-zinc-50/70 dark:bg-zinc-800/40 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <label className="block text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                  Client Preferred Board Colour (Default: White)
                </label>
                <span className="text-[11px] text-zinc-500">
                  Selected: <strong className="text-zinc-800 dark:text-zinc-200">{selectedColor?.name ?? 'White'}</strong> ({selectedColor?.code})
                </span>
              </div>
              <input
                type="text"
                value={colorSearch}
                onChange={(e) => setColorSearch(e.target.value)}
                placeholder="Search PG Bison..."
                className="h-8 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs w-44"
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-40 overflow-y-auto pr-0.5">
              {filteredColors.map((col) => {
                const active = col.id === preferredColorId;
                return (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => setPreferredColorId(col.id)}
                    className={`p-2 rounded-xl border text-left flex items-center gap-2 cursor-pointer transition-colors ${
                      active
                        ? 'border-amber-500 bg-amber-50/80 dark:bg-amber-950/30 ring-1 ring-amber-500'
                        : 'border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:border-zinc-300'
                    }`}
                  >
                    <span
                      className="w-6 h-6 rounded-md border border-black/15 shrink-0 flex items-center justify-center"
                      style={{ backgroundColor: col.hex }}
                    >
                      {active && <Check className="w-3.5 h-3.5 text-amber-600 drop-shadow" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold truncate">{col.name}</div>
                      <div className="text-[9px] font-mono text-zinc-500 truncate">
                        {col.code} · {col.finish}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex items-start gap-2 rounded-xl bg-white dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-700 px-3 py-2 text-[11px] text-zinc-600 dark:text-zinc-300">
              <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
              <span>
                Exposed doors, added gables, gable edging, top fillers &amp; side fillers automatically default to{' '}
                <strong>{selectedColor?.name ?? 'White'}</strong>. All carcasses &amp; interiors stay{' '}
                <strong>White</strong> with <strong>{selectedColor?.name ?? 'White'}</strong> carcass edging.
              </span>
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Site Notes (Optional)
            </label>
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Plumbing points, appliance sizes, access details..."
              className="w-full p-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
            />
          </div>

          {errorMessage && (
            <div role="alert" className="rounded-xl border border-red-300 bg-red-50 text-red-800 p-3 text-xs">
              {errorMessage}
            </div>
          )}
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
            <button
              type="button"
              onClick={onClose} disabled={creating}
              className="h-10 px-4 rounded-xl border border-zinc-200 dark:border-zinc-700 text-xs font-medium cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit" disabled={creating}
              className="h-10 px-5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold cursor-pointer"
            >
              {creating ? 'Saving project...' : 'Create & Open Designer'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
