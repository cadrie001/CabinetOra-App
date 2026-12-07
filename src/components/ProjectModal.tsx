import React, { useRef } from 'react';
import { Download, FolderPlus, Plus, Trash2, Upload, X } from 'lucide-react';
import { createInitialProject, createTemplateRun } from '../data/pgBisonColors';
import { DisplayUnit, Project, RoomRun } from '../types';
import { formatDimsPair } from '../utils/units';

interface ProjectModalProps {
  projects: Project[];
  activeProject: Project;
  unit: DisplayUnit;
  onSelectProject: (id: string) => void;
  onCreateProject: (proj: Project) => void;
  onUpdateProject: (patch: Partial<Project>) => void;
  onDeleteProject: (id: string) => void;
  onAddRunFromTemplate: (tpl: 'wardrobe_4door' | 'kitchen_base_wall' | 'blank_wall') => void;
  onDeleteRun: (runId: string) => void;
  onImportProjectJSON: (proj: Project) => void;
  onOpenNewProjectModal?: () => void;
  onClose: () => void;
}

export const ProjectModal: React.FC<ProjectModalProps> = ({
  projects,
  activeProject,
  unit,
  onSelectProject,
  onCreateProject,
  onUpdateProject,
  onDeleteProject,
  onAddRunFromTemplate,
  onDeleteRun,
  onImportProjectJSON,
  onOpenNewProjectModal,
  onClose,
}) => {
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleCreateNew = () => {
    const base = createInitialProject();
    const run = createTemplateRun('blank_wall');
    const next: Project = {
      ...base,
      id: `proj-${Date.now()}`,
      name: `New Project ${projects.length + 1}`,
      clientName: '',
      notes: '',
      runs: [run],
      activeRunId: run.id,
      updatedAt: new Date().toISOString(),
    };
    onCreateProject(next);
  };

  const handleCreateForSameClient = () => {
    const base = createInitialProject();
    const run = createTemplateRun('blank_wall');
    const clientLabel = activeProject.clientName.trim();
    const next: Project = {
      ...base,
      id: `proj-${Date.now()}`,
      name: clientLabel
        ? `${clientLabel} — Job ${projects.length + 1}`
        : `${activeProject.name} — Part ${projects.length + 1}`,
      clientName: activeProject.clientName,
      clientPhone: activeProject.clientPhone,
      clientEmail: activeProject.clientEmail,
      projectLocation: activeProject.projectLocation,
      preferredBoardColorId: activeProject.preferredBoardColorId,
      notes: '',
      sheetSettings: { ...activeProject.sheetSettings },
      costing: {
        ...activeProject.costing,
        sheetPricesByThickness: { ...activeProject.costing.sheetPricesByThickness },
        edgingPricePerMetre: { ...activeProject.costing.edgingPricePerMetre },
      },
      runs: [run],
      activeRunId: run.id,
      updatedAt: new Date().toISOString(),
    };
    onCreateProject(next);
  };

  const handleExportProject = () => {
    const blob = new Blob([JSON.stringify(activeProject, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activeProject.name.replace(/\s+/g, '_')}.cabinetora.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as Project;
        if (parsed && Array.isArray(parsed.runs) && parsed.runs.length > 0) {
          onImportProjectJSON({
            ...parsed,
            id: `proj-imp-${Date.now()}`,
            updatedAt: new Date().toISOString(),
          });
        }
      } catch {
        // ignore invalid file
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 p-0 sm:p-4">
      <div className="w-full sm:max-w-2xl max-h-[90vh] flex flex-col rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#111C2E] border border-[#E2E8F0] dark:border-[#1E2E47] shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 bg-[#082D5B] text-white border-b-2 border-[#F36C0B]">
          <h2 className="text-base font-bold">
            Projects, Client Info &amp; Templates
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {/* Active Project Metadata */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold text-zinc-500">Current Project Details</h3>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleExportProject}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-medium hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Import JSON</span>
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleImportFile}
                  className="hidden"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Project Name
                </label>
                <input
                  type="text"
                  value={activeProject.name}
                  onChange={(e) => onUpdateProject({ name: e.target.value })}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Client Name
                </label>
                <input
                  type="text"
                  value={activeProject.clientName}
                  onChange={(e) => onUpdateProject({ clientName: e.target.value })}
                  placeholder="e.g. Mrs. Khumalo"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Client Phone
                </label>
                <input
                  type="tel"
                  value={activeProject.clientPhone ?? ''}
                  onChange={(e) => onUpdateProject({ clientPhone: e.target.value })}
                  placeholder="+27 82 000 0000"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm"
                />
              </div>
              <div>
                <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                  Project Location / Site Address
                </label>
                <input
                  type="text"
                  value={activeProject.projectLocation ?? ''}
                  onChange={(e) => onUpdateProject({ projectLocation: e.target.value })}
                  placeholder="e.g. Sandton, Johannesburg"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Site Notes
              </label>
              <textarea
                rows={2}
                value={activeProject.notes}
                onChange={(e) => onUpdateProject({ notes: e.target.value })}
                placeholder="Ceiling heights, electrical points, plumbing notes..."
                className="w-full p-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-sm"
              />
            </div>
          </section>

          {/* Units / Runs in Current Project */}
          <section className="space-y-2.5 pt-4 border-t border-zinc-100 dark:border-zinc-800">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-xs font-semibold text-zinc-500">
                Room Runs / Units ({activeProject.runs.length})
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onAddRunFromTemplate('wardrobe_4door')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#F36C0B] hover:bg-[#D95D04] text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>4-Door Wardrobe</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddRunFromTemplate('kitchen_base_wall')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Kitchen Run</span>
                </button>
                <button
                  type="button"
                  onClick={() => onAddRunFromTemplate('blank_wall')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] text-xs font-medium cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Blank Wall</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              {activeProject.runs.map((r: RoomRun) => (
                <div
                  key={r.id}
                  className={`flex items-center justify-between px-3 py-2.5 rounded-xl border ${
                    r.id === activeProject.activeRunId
                      ? 'border-[#F36C0B] bg-[#F36C0B]/8'
                      : 'border-[#E2E8F0] dark:border-[#1E2E47]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onUpdateProject({ activeRunId: r.id });
                      onClose();
                    }}
                    className="flex-1 text-left cursor-pointer"
                  >
                    <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {r.name}
                    </div>
                    <div className="text-xs font-mono text-zinc-500">
                      {formatDimsPair(r.wallWidth, r.wallHeight, unit)} · {r.cabinets.length} unit(s)
                    </div>
                  </button>
                  {activeProject.runs.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteRun(r.id)}
                      className="p-2 text-zinc-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>

          {/* Saved Projects List */}
          <section className="space-y-2.5 pt-4 border-t border-zinc-100 dark:border-zinc-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-zinc-500">
                Saved Offline Projects ({projects.length})
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCreateForSameClient}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#F36C0B]/50 bg-[#F36C0B]/10 text-[#082D5B] dark:text-orange-200 text-xs font-semibold cursor-pointer"
                  title="Create a separate project (e.g. Wardrobes or Kitchen) carrying over the same client and studio rates"
                >
                  <Plus className="w-3.5 h-3.5 text-[#F36C0B]" />
                  <span>Same Client Project</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (onOpenNewProjectModal) {
                      onClose();
                      onOpenNewProjectModal();
                    } else {
                      handleCreateNew();
                    }
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-[#F36C0B]" />
                  <span>New Project</span>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              {projects.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between px-3 py-2.5 rounded-xl border ${
                    p.id === activeProject.id
                      ? 'border-[#F36C0B] bg-[#F36C0B]/8'
                      : 'border-[#E2E8F0] dark:border-[#1E2E47]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => {
                      onSelectProject(p.id);
                      onClose();
                    }}
                    className="flex-1 text-left cursor-pointer"
                  >
                    <div className="text-sm font-medium text-zinc-900 dark:text-zinc-100">
                      {p.name}
                    </div>
                    <div className="text-xs text-zinc-500">
                      {p.clientName || 'No client'} · {p.runs.length} run(s) ·{' '}
                      {new Date(p.updatedAt).toLocaleDateString('en-ZA')}
                    </div>
                  </button>
                  {projects.length > 1 && (
                    <button
                      type="button"
                      onClick={() => onDeleteProject(p.id)}
                      className="p-2 text-zinc-400 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
