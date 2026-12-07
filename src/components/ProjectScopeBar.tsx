import React from 'react';
import { Check, FolderKanban, Layers, Plus, RotateCcw } from 'lucide-react';
import { Project } from '../types';

interface ProjectScopeBarProps {
  activeProject: Project;
  allProjects: Project[];
  extraProjectIds: string[];
  onToggleExtraProject: (projectId: string) => void;
  onClearExtraProjects: () => void;
  filterRunId: string;
  onChangeFilterRunId: (runId: string) => void;
  onOpenProjectsModal?: () => void;
}

export const ProjectScopeBar: React.FC<ProjectScopeBarProps> = ({
  activeProject,
  allProjects,
  extraProjectIds,
  onToggleExtraProject,
  onClearExtraProjects,
  filterRunId,
  onChangeFilterRunId,
  onOpenProjectsModal,
}) => {
  const otherProjects = allProjects.filter((p) => p.id !== activeProject.id);
  const includedExtras = otherProjects.filter((p) => extraProjectIds.includes(p.id));
  const activeClient = activeProject.clientName.trim().toLowerCase();

  return (
    <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-3.5 space-y-3 no-print">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#082D5B]/8 dark:bg-[#1A2942] border border-[#0756A5]/30 text-xs font-semibold text-[#082D5B] dark:text-sky-200">
            <FolderKanban className="w-3.5 h-3.5 text-[#F36C0B] shrink-0" />
            <span className="truncate max-w-[200px]">{activeProject.name}</span>
          </span>
          <span className="text-xs text-[#64748B] dark:text-slate-400">
            {includedExtras.length > 0
              ? `Combined with ${includedExtras.length} extra project(s)`
              : 'Current project only'}
            {activeProject.clientName ? ` · Client: ${activeProject.clientName}` : ''}
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <Layers className="w-3.5 h-3.5 text-[#64748B]" />
            <select
              value={filterRunId}
              onChange={(e) => onChangeFilterRunId(e.target.value)}
              className="h-8 px-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0B1320] text-xs font-medium"
              aria-label="Filter runs in current project"
            >
              <option value="all">
                All Runs in Project ({activeProject.runs.length})
              </option>
              {activeProject.runs.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name} ({r.cabinets.length} units)
                </option>
              ))}
            </select>
          </div>

          {includedExtras.length > 0 && (
            <button
              type="button"
              onClick={onClearExtraProjects}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] text-xs font-medium text-[#64748B] dark:text-slate-300 hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Current Project Only</span>
            </button>
          )}
        </div>
      </div>

      {/* Add 1 or more other projects (e.g. Kitchen + Wardrobes for 1 client) */}
      <div className="pt-2.5 border-t border-[#E2E8F0] dark:border-[#1E2E47] flex flex-wrap items-center gap-2">
        <span className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">
          Add other project(s) to {includedExtras.length > 0 ? 'combined' : 'this'} nesting &amp; quote (same client):
        </span>

        {otherProjects.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {otherProjects.map((p) => {
              const checked = extraProjectIds.includes(p.id);
              const sameClient =
                Boolean(activeClient) &&
                p.clientName.trim().toLowerCase() === activeClient;
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onToggleExtraProject(p.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors cursor-pointer ${
                    checked
                      ? 'border-[#F36C0B] bg-[#082D5B] text-white'
                      : 'border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0B1320] text-[#172B45] dark:text-slate-200 hover:border-[#0756A5]'
                  }`}
                >
                  {checked ? (
                    <Check className="w-3 h-3 text-[#F36C0B] shrink-0" />
                  ) : (
                    <Plus className="w-3 h-3 shrink-0 text-[#64748B]" />
                  )}
                  <span className="truncate max-w-[170px]">{p.name}</span>
                  {(sameClient || p.clientName) && (
                    <span
                      className={`text-[10px] ${
                        checked ? 'text-slate-300' : 'text-[#64748B]'
                      }`}
                    >
                      {sameClient ? '· Same client' : `· ${p.clientName}`}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-[#64748B]">
              No other saved projects yet.
            </span>
            {onOpenProjectsModal && (
              <button
                type="button"
                onClick={onOpenProjectsModal}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] text-[11px] font-semibold text-[#0756A5] dark:text-sky-400 hover:bg-[#0756A5]/10 cursor-pointer"
              >
                <Plus className="w-3 h-3" />
                <span>Create Another Project</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
