import React, { useMemo } from 'react';
import { FileSpreadsheet, FileText, Scissors } from 'lucide-react';
import { CuttingReport } from '../engine/cuttingList';
import { formatGrainLabel } from '../engine/edgeBanding';
import { exportCuttingListExcel } from '../engine/excelExport';
import { optimiseSheets } from '../engine/optimiser';
import { exportCuttingAndOptimiserPDF } from '../engine/pdfExport';
import { CompanyProfile, DisplayUnit, Project, SheetSettings } from '../types';
import { formatDimValue, formatDimsPair } from '../utils/units';
import { DimensionInput } from './DimensionInput';
import { ProjectScopeBar } from './ProjectScopeBar';

interface OptimiserViewProps {
  project: Project;
  allProjects: Project[];
  extraProjectIds: string[];
  onToggleExtraProject: (id: string) => void;
  onClearExtraProjects: () => void;
  filterRunId: string;
  onChangeFilterRunId: (id: string) => void;
  onOpenProjectsModal?: () => void;
  report: CuttingReport;
  unit: DisplayUnit;
  onUpdateSheetSettings: (patch: Partial<SheetSettings>) => void;
  company?: CompanyProfile;
}

export const OptimiserView: React.FC<OptimiserViewProps> = ({
  project,
  allProjects,
  extraProjectIds,
  onToggleExtraProject,
  onClearExtraProjects,
  filterRunId,
  onChangeFilterRunId,
  onOpenProjectsModal,
  report,
  unit,
  onUpdateSheetSettings,
  company,
}) => {
  const extraProjects = useMemo(
    () => allProjects.filter((p) => p.id !== project.id && extraProjectIds.includes(p.id)),
    [allProjects, extraProjectIds, project.id],
  );

  const sheetGroups = useMemo(
    () => optimiseSheets(report, project.sheetSettings),
    [project.sheetSettings, report],
  );

  const totalSheets = sheetGroups.reduce((acc, g) => acc + g.sheets.length, 0);
  const totalOversized = sheetGroups.reduce((acc, g) => acc + (g.oversizedCount ?? 0), 0);
  const { totalArea, totalUsedArea } = sheetGroups.reduce(
    (acc, g) => {
      for (const s of g.sheets) {
        acc.totalArea += s.sheetLength * s.sheetWidth;
        acc.totalUsedArea += s.usedArea;
      }
      return acc;
    },
    { totalArea: 0, totalUsedArea: 0 },
  );
  const avgWaste =
    totalArea > 0
      ? Math.max(0, Math.round(((totalArea - totalUsedArea) / totalArea) * 1000) / 10)
      : 0;

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 pb-24 max-w-6xl mx-auto space-y-5">
      {/* Header & Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-[#082D5B] dark:text-white">
            Sheet Nesting Optimiser
          </h2>
          <p className="text-xs text-[#64748B] dark:text-slate-400 font-mono tabular-nums">
            {totalSheets} total boards · Avg waste {avgWaste}% · Grain-locked rotation preserves physical edges
            {totalOversized > 0 ? ` · ${totalOversized} oversized panel(s)` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => exportCuttingListExcel(project, report, unit, extraProjects, company)}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] text-[#172B45] dark:text-slate-100 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
            <span>Export Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={() =>
              exportCuttingAndOptimiserPDF(project, report, sheetGroups, unit, extraProjects, company)
            }
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold border-b-2 border-[#F36C0B] whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-4 h-4 text-[#F36C0B]" />
            <span>Export Layouts PDF</span>
          </button>
        </div>
      </div>

      <ProjectScopeBar
        activeProject={project}
        allProjects={allProjects}
        extraProjectIds={extraProjectIds}
        onToggleExtraProject={onToggleExtraProject}
        onClearExtraProjects={onClearExtraProjects}
        filterRunId={filterRunId}
        onChangeFilterRunId={onChangeFilterRunId}
        onOpenProjectsModal={onOpenProjectsModal}
      />

      {/* Sheet & Kerf Settings Strip */}
      <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 grid grid-cols-2 sm:grid-cols-4 gap-3">
        <div>
          <label className="block text-[11px] font-medium text-zinc-500 mb-1">
            Sheet Length ({unit})
          </label>
          <DimensionInput
            valueMm={project.sheetSettings.sheetLength}
            unit={unit}
            minMm={500}
            maxMm={6000}
            onChangeMm={(v) => onUpdateSheetSettings({ sheetLength: v })}
            className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-zinc-500 mb-1">
            Sheet Width ({unit})
          </label>
          <DimensionInput
            valueMm={project.sheetSettings.sheetWidth}
            unit={unit}
            minMm={300}
            maxMm={4000}
            onChangeMm={(v) => onUpdateSheetSettings({ sheetWidth: v })}
            className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-zinc-500 mb-1">
            Saw Kerf ({unit})
          </label>
          <DimensionInput
            valueMm={project.sheetSettings.sawKerf}
            unit={unit}
            minMm={0}
            maxMm={25}
            onChangeMm={(v) => onUpdateSheetSettings({ sawKerf: v })}
            className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
          />
        </div>
        <div>
          <label className="block text-[11px] font-medium text-zinc-500 mb-1">
            Edge Trim ({unit})
          </label>
          <DimensionInput
            valueMm={project.sheetSettings.trimMargin}
            unit={unit}
            minMm={0}
            maxMm={100}
            onChangeMm={(v) => onUpdateSheetSettings({ trimMargin: v })}
            className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
          />
        </div>
      </div>

      {/* Nesting Edge, Groove & Rotation Legend */}
      <div className="rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] px-3.5 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-[#64748B] dark:text-slate-300">
        <span className="inline-flex items-center gap-2">
          <span className="w-5 h-1.5 bg-[#F36C0B] rounded-sm inline-block" />
          <span>Orange border = physical edge banding (stays on the exact physical side after 90° rotation)</span>
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="w-5 h-1.5 bg-[#0756A5]/30 border border-dashed border-[#0756A5] rounded-sm inline-block" />
          <span>Blue dashed channel = rear Masonite groove (rotated with panel)</span>
        </span>
        <span className="font-mono text-[11px]">
          ↻ = Rotated 90° · W/L dimensions &amp; notation reflect nested sheet axis
        </span>
      </div>

      {/* Sheet Diagrams Grouped by Material */}
      <div className="space-y-6">
        {sheetGroups.map((group) => (
          <section key={group.groupKey} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span
                  className="w-5 h-5 rounded-md border border-black/15"
                  style={{ backgroundColor: group.colorHex }}
                />
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  {group.thickness}mm {group.boardMaterialLabel} · {group.colorName} ({group.colorCode})
                </h3>
              </div>
              <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-zinc-500">
                {(group.oversizedCount ?? 0) > 0 && (
                  <span className="text-rose-600 dark:text-rose-400 font-sans font-semibold">
                    {group.oversizedCount} oversized
                  </span>
                )}
                <span>{group.sheets.length} sheet(s)</span>
                <span>·</span>
                <span>Waste {group.totalWastePercent}%</span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {group.sheets.map((sheet) => (
                <div
                  key={sheet.index}
                  className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-zinc-800 dark:text-zinc-200">
                      Sheet #{sheet.index} ({sheet.parts.length} parts)
                    </span>
                    <span className="font-mono tabular-nums text-zinc-500">
                      {formatDimsPair(sheet.sheetLength, sheet.sheetWidth, unit)} · Waste {sheet.wastePercent}%
                    </span>
                  </div>

                  {/* SVG Board Diagram */}
                  <svg
                    viewBox={`0 0 ${sheet.sheetLength} ${sheet.sheetWidth}`}
                    className="w-full h-auto rounded-lg border border-zinc-300 dark:border-zinc-700 bg-zinc-100 dark:bg-zinc-800"
                  >
                    {/* Usable trim zone */}
                    {project.sheetSettings.trimMargin > 0 && (
                      <rect
                        x={project.sheetSettings.trimMargin}
                        y={project.sheetSettings.trimMargin}
                        width={sheet.sheetLength - 2 * project.sheetSettings.trimMargin}
                        height={sheet.sheetWidth - 2 * project.sheetSettings.trimMargin}
                        fill="none"
                        stroke="rgba(113,113,122,0.35)"
                        strokeDasharray="18 12"
                        strokeWidth={3}
                      />
                    )}

                    {sheet.parts.map((part, pIdx) => {
                      const er = part.edgeRect;
                      const gr = part.grooveRect;
                      const inset = 6;
                      const sw = part.sheetWidthW ?? part.h;
                      const sl = part.sheetLengthL ?? part.w;
                      const edgeLabels = part.physicalEdgeLabels?.length
                        ? part.physicalEdgeLabels.join(', ')
                        : 'None';
                      const tooltip = `${part.cabinetName} · ${part.label} | Design: ${part.origWidthW}W × ${part.origLengthL}L (${part.origWLNotation}) | Sheet: ${sw}W × ${sl}L (${part.sheetWLNotation})${part.rotated ? ' [Rotated 90°]' : ''} | Banded: ${edgeLabels} | Grain: ${formatGrainLabel(part.grain ?? 'none')}${gr ? ` | ${gr.description}` : ''}`;

                      return (
                        <g key={`${part.partId}_${pIdx}`}>
                          <title>{tooltip}</title>
                          <rect
                            x={part.x}
                            y={part.y}
                            width={part.w}
                            height={part.h}
                            fill={part.colorHex}
                            fillOpacity={0.85}
                            stroke={part.oversized ? '#DC2626' : '#18181B'}
                            strokeDasharray={part.oversized ? '24 12' : undefined}
                            strokeWidth={part.oversized ? 8 : 3.5}
                          />

                          {/* Exact Physical Edge Banding Side Highlights */}
                          {er?.top && (
                            <line
                              x1={part.x + 2}
                              y1={part.y + inset}
                              x2={part.x + part.w - 2}
                              y2={part.y + inset}
                              stroke="#F36C0B"
                              strokeWidth={12}
                              strokeLinecap="butt"
                            />
                          )}
                          {er?.bottom && (
                            <line
                              x1={part.x + 2}
                              y1={part.y + part.h - inset}
                              x2={part.x + part.w - 2}
                              y2={part.y + part.h - inset}
                              stroke="#F36C0B"
                              strokeWidth={12}
                              strokeLinecap="butt"
                            />
                          )}
                          {er?.left && (
                            <line
                              x1={part.x + inset}
                              y1={part.y + 2}
                              x2={part.x + inset}
                              y2={part.y + part.h - 2}
                              stroke="#F36C0B"
                              strokeWidth={12}
                              strokeLinecap="butt"
                            />
                          )}
                          {er?.right && (
                            <line
                              x1={part.x + part.w - inset}
                              y1={part.y + 2}
                              x2={part.x + part.w - inset}
                              y2={part.y + part.h - 2}
                              stroke="#F36C0B"
                              strokeWidth={12}
                              strokeLinecap="butt"
                            />
                          )}

                          {/* Rear Masonite Groove Machining Channel */}
                          {gr && (() => {
                            const gx =
                              gr.side === 'right'
                                ? part.x + part.w - gr.setback - gr.width
                                : gr.side === 'left'
                                  ? part.x + gr.setback
                                  : part.x + 2;
                            const gy =
                              gr.side === 'bottom'
                                ? part.y + part.h - gr.setback - gr.width
                                : gr.side === 'top'
                                  ? part.y + gr.setback
                                  : part.y + 2;
                            const gw =
                              gr.side === 'top' || gr.side === 'bottom'
                                ? Math.max(4, part.w - 4)
                                : Math.max(8, gr.width);
                            const gh =
                              gr.side === 'left' || gr.side === 'right'
                                ? Math.max(4, part.h - 4)
                                : Math.max(8, gr.width);
                            return (
                              <rect
                                x={gx}
                                y={gy}
                                width={gw}
                                height={gh}
                                fill="rgba(13, 148, 136, 0.28)"
                                stroke="#0F766E"
                                strokeWidth={3}
                                strokeDasharray="16 10"
                              />
                            );
                          })()}

                          {part.w > 220 && part.h > 115 && (
                            <>
                              <text
                                x={part.x + part.w / 2}
                                y={part.y + part.h / 2 - 22}
                                textAnchor="middle"
                                fontSize={40}
                                fontFamily="Plus Jakarta Sans, sans-serif"
                                fontWeight="600"
                                fill="#18181B"
                              >
                                {part.label.slice(0, 18)}
                                {part.rotated ? ' ↻' : ''}
                              </text>
                              <text
                                x={part.x + part.w / 2}
                                y={part.y + part.h / 2 + 22}
                                textAnchor="middle"
                                fontSize={36}
                                fontFamily="JetBrains Mono, monospace"
                                fill="#27272A"
                              >
                                {formatDimValue(sw, unit)}W×{formatDimValue(sl, unit)}L ·{' '}
                                {part.sheetWLNotation}
                              </text>
                              {part.h > 180 && (
                                <text
                                  x={part.x + part.w / 2}
                                  y={part.y + part.h / 2 + 64}
                                  textAnchor="middle"
                                  fontSize={30}
                                  fontFamily="JetBrains Mono, monospace"
                                  fill="#52525B"
                                >
                                  Grain: {formatGrainLabel(part.grain ?? 'none')}
                                </text>
                              )}
                            </>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                </div>
              ))}
            </div>
          </section>
        ))}

        {sheetGroups.length === 0 && (
          <div className="rounded-2xl border border-dashed border-zinc-300 dark:border-zinc-700 p-10 text-center text-sm text-zinc-500">
            <Scissors className="w-6 h-6 mx-auto mb-2 text-zinc-400" />
            Add cabinets in the Design tab to generate nested board layouts.
          </div>
        )}

        {report.worktopCutPlans && report.worktopCutPlans.length > 0 && (
          <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Kitchen Worktop Cut &amp; Join Optimizer (3600 × 600–900 mm Stock Slabs)
                </h3>
                <p className="text-xs text-zinc-500">
                  Automatically calculates mason-mitre joins clear of sink &amp; stove hob cutouts to minimize slab waste.
                </p>
              </div>
              <span className="text-xs font-mono text-[#F36C0B]">
                {report.worktopCutPlans.length} worktop chain(s)
              </span>
            </div>
            <div className="space-y-3">
              {report.worktopCutPlans.map((plan, idx) => (
                <div
                  key={`${plan.runId}_${idx}`}
                  className="rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0B1320] p-3 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-[#172B45] dark:text-white">
                      {plan.runName} · {plan.patternName} ({plan.material})
                    </div>
                    <div className="font-mono text-[#64748B] dark:text-slate-300">
                      {plan.stockSlabsRequired} × {formatDimsPair(plan.stockSlabLengthMm, plan.stockSlabWidthMm, unit)} slab(s) · Waste {plan.wastePercent}%
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {plan.pieces.map((pc, pi) => (
                      <div
                        key={pi}
                        className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#111C2E] border border-[#E2E8F0] dark:border-[#1E2E47] font-mono text-[11px]"
                      >
                        <div className="font-semibold text-[#172B45] dark:text-slate-100">
                          {pc.pieceLabel}: {formatDimValue(pc.lengthMm, unit)} × {formatDimValue(pc.widthMm, unit)} × {pc.thicknessMm}mm
                        </div>
                        {pc.cutoutNotes.length > 0 && (
                          <div className="text-[10px] text-[#F36C0B]">
                            {pc.cutoutNotes.join(' · ')}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                  {plan.savingNotes.length > 0 && (
                    <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                      {plan.savingNotes.join(' ')}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};

