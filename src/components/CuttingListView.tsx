import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  FileSpreadsheet,
  FileText,
  Layers,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Wrench,
  X,
} from 'lucide-react';
import { CuttingReport } from '../engine/cuttingList';
import {
  ALL_WL_MEANINGS,
  WL_LEGEND_LINES,
  buildCommercialCuttingRows,
  formatEdgeThicknessLabel,
  formatGrainLabel,
  resolvePhysicalEdges,
} from '../engine/edgeBanding';
import { exportCuttingListExcel } from '../engine/excelExport';
import { optimiseSheets } from '../engine/optimiser';
import { exportCuttingAndOptimiserPDF } from '../engine/pdfExport';
import {
  CompanyProfile,
  ComponentOrientation,
  CuttingPart,
  DisplayUnit,
  EdgeSpec,
  GrainDirection,
  HardwareOverrideEntry,
  MelamineColor,
  Project,
} from '../types';
import { formatDim, formatDimValue } from '../utils/units';
import { NumberInput } from './DimensionInput';
import { ProjectScopeBar } from './ProjectScopeBar';
import { HingeBoringView } from './HingeBoringView';

interface CuttingListViewProps {
  project: Project;
  allProjects: Project[];
  extraProjectIds: string[];
  onToggleExtraProject: (id: string) => void;
  onClearExtraProjects: () => void;
  onOpenProjectsModal?: () => void;
  colors: MelamineColor[];
  unit: DisplayUnit;
  report: CuttingReport;
  filterRunId: string;
  onChangeFilterRunId: (id: string) => void;
  company?: CompanyProfile;
  onUpdatePartOverride: (
    cabinetId: string,
    partKey: string,
    override: {
      grain?: GrainDirection;
      edging?: Partial<EdgeSpec>;
      orientationOverride?: ComponentOrientation;
      swapWL?: boolean;
      doubleBoard?: boolean;
    },
  ) => void;
  onUpdateHardwareOverride?: (key: string, entry: HardwareOverrideEntry | null) => void;
}

interface EditingSelection {
  title: string;
  targets: { cabinetId: string; partKey: string }[];
}

export const CuttingListView: React.FC<CuttingListViewProps> = ({
  project,
  allProjects,
  extraProjectIds,
  onToggleExtraProject,
  onClearExtraProjects,
  onOpenProjectsModal,
  colors: _colors,
  unit,
  report,
  filterRunId,
  onChangeFilterRunId,
  company,
  onUpdatePartOverride,
  onUpdateHardwareOverride,
}) => {
  const [subTab, setSubTab] = useState<'parts' | 'edging' | 'plinth_cleats' | 'hardware' | 'hinge_boring'>('parts');
  const [tableMode, setTableMode] = useState<'grouped' | 'detailed'>('grouped');
  const [editing, setEditing] = useState<EditingSelection | null>(null);
  const [applyToAllGroup, setApplyToAllGroup] = useState(true);
  const [workshopBusy, setWorkshopBusy] = useState(false);
  const [workshopError, setWorkshopError] = useState<string | null>(null);

  const extraProjects = allProjects.filter(
    (p) => p.id !== project.id && extraProjectIds.includes(p.id),
  );

  const handleExportPDF = () => {
    const sheets = optimiseSheets(report, project.sheetSettings);
    exportCuttingAndOptimiserPDF(project, report, sheets, unit, extraProjects, company);
  };

  const handleExportExcel = () => {
    exportCuttingListExcel(project, report, unit, extraProjects, company);
  };

  const handleWorkshopExport = async (kind: 'labels' | 'assembly') => {
    if (workshopBusy) return;
    setWorkshopBusy(true);
    setWorkshopError(null);
    try {
      const { exportWorkshopLabels, exportAssemblyPack } = await import('../engine/workshopPdf');
      if (kind === 'labels') await exportWorkshopLabels(project, report);
      else exportAssemblyPack(project, extraProjects, filterRunId, report, _colors);
    } catch (error) {
      setWorkshopError(error instanceof Error ? error.message : 'Unable to export workshop PDF.');
    } finally {
      setWorkshopBusy(false);
    }
  };

  const cycleGrain = (g: GrainDirection): GrainDirection => {
    if (g === 'lengthwise') return 'cross';
    if (g === 'cross') return 'none';
    return 'lengthwise';
  };

  const activeEditPart: CuttingPart | null = useMemo(() => {
    if (!editing || editing.targets.length === 0) return null;
    const first = editing.targets[0];
    return (
      report.parts.find(
        (p) => p.cabinetId === first.cabinetId && p.partKey === first.partKey,
      ) ?? null
    );
  }, [editing, report.parts]);

  const applyEditOverride = (
    override: {
      grain?: GrainDirection;
      edging?: Partial<EdgeSpec>;
      orientationOverride?: ComponentOrientation;
      swapWL?: boolean;
      doubleBoard?: boolean;
    },
  ) => {
    if (!editing) return;
    const list = applyToAllGroup ? editing.targets : editing.targets.slice(0, 1);
    for (const t of list) {
      onUpdatePartOverride(t.cabinetId, t.partKey, override);
    }
  };

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 pb-24 max-w-6xl mx-auto space-y-5">
      {/* Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-100">
            Commercial Cutting List &amp; Edge Banding
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            {report.parts.length} parts · {report.groupedByMaterial.length} board groups · Click any Edge Banding cell to edit physical edges &amp; W/L notation
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void handleWorkshopExport('labels')}
            disabled={workshopBusy || report.parts.length === 0}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 cursor-pointer">
            <Layers className="w-3.5 h-3.5 text-[#0756A5]" />
            {workshopBusy ? 'Preparing PDF...' : 'Print QR Labels'}
          </button>
          <button type="button" onClick={() => void handleWorkshopExport('assembly')}
            disabled={workshopBusy || report.parts.length === 0}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-medium hover:bg-zinc-50 dark:hover:bg-zinc-800 disabled:opacity-50 cursor-pointer">
            <Wrench className="w-3.5 h-3.5 text-[#0756A5]" />
            Assembly Pack
          </button>
          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-zinc-50 dark:hover:bg-zinc-800 text-zinc-800 dark:text-zinc-100 text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span>Export Excel (.xlsx)</span>
          </button>
          <button
            type="button"
            onClick={handleExportPDF}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 rounded-xl bg-[#F36C0B] hover:bg-[#D95D04] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer shadow-xs transition-colors"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>Export PDF</span>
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

      {workshopError && (
        <p role="alert" className="text-sm text-red-700 dark:text-red-300">{workshopError}</p>
      )}
      {report.warnings.length > 0 && (
        <div className="rounded-2xl border border-[#F36C0B]/40 dark:border-[#F36C0B]/40 bg-[#F36C0B]/10 dark:bg-[#F36C0B]/15 p-3.5 space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#082D5B] dark:text-[#FDBA74]">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#F36C0B]" />
            <span>Engineering &amp; Hardware Alerts ({report.warnings.length})</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-1.5 text-[11px] text-[#172B45] dark:text-slate-200">
            {report.warnings.map((w, idx) => (
              <div
                key={`${w.id}_${idx}`}
                className="px-2.5 py-1.5 rounded-lg bg-white/85 dark:bg-[#111C2E]/80 border border-[#F36C0B]/30 dark:border-[#F36C0B]/30"
              >
                <span className="font-semibold">{w.cabinetName ? `${w.cabinetName}: ` : ''}</span>
                <span>{w.message}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Sub-navigation + Grouped/Detailed toggle */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#E2E8F0]/75 dark:bg-[#1A2942] w-fit">
          {(
            [
              ['parts', `Cutting Parts (${report.parts.length})`],
              ['edging', `Edging (${report.edgingSummary.length})`],
              ['plinth_cleats', `Plinth & Cleats (${report.plinthSchedule.length + report.cleatSchedule.length})`],
              ['hardware', 'Hardware Required'],
              ['hinge_boring', `Hinge Boring (${report.hingeSchedule.length})`],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setSubTab(k)}
              className={`px-3.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                subTab === k
                  ? 'bg-[#082D5B] text-white shadow-sm'
                  : 'text-[#64748B] dark:text-slate-400 hover:text-[#172B45] dark:hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {subTab === 'parts' && (
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#E2E8F0]/75 dark:bg-[#1A2942] w-fit">
            <button
              type="button"
              onClick={() => setTableMode('grouped')}
              className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                tableMode === 'grouped'
                  ? 'bg-[#082D5B] text-white shadow-sm'
                  : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              Grouped (Commercial)
            </button>
            <button
              type="button"
              onClick={() => setTableMode('detailed')}
              className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                tableMode === 'detailed'
                  ? 'bg-[#082D5B] text-white shadow-sm'
                  : 'text-[#64748B] dark:text-slate-400'
              }`}
            >
              Detailed (By Unit)
            </button>
          </div>
        )}
      </div>

      {subTab === 'parts' && (
        <div className="space-y-4">
          {report.groupedByMaterial.map((group) => {
            const finishLabel = group.parts[0]?.colorFinish ?? 'Peen';
            const commercialRows =
              tableMode === 'grouped' ? buildCommercialCuttingRows(group.parts) : [];

            return (
              <div
                key={group.groupKey}
                className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden"
              >
                <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-5 h-5 rounded-md border border-black/15 shrink-0"
                      style={{ backgroundColor: group.colorHex }}
                    />
                    <div className="flex flex-wrap items-baseline gap-x-2">
                      <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                        {group.thickness}mm {group.boardMaterialLabel} · {group.colorName}
                      </span>
                      <span className="text-xs font-mono text-zinc-500">
                        {group.colorCode} · {finishLabel}
                      </span>
                    </div>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-zinc-500">
                    {group.parts.reduce((acc, p) => acc + p.qty, 0)} parts
                  </span>
                </div>

                <div className="overflow-x-auto">
                  {tableMode === 'grouped' ? (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-100 dark:border-zinc-800 text-zinc-500">
                        <tr>
                          <th className="py-2.5 px-3 font-medium">Part name</th>
                          <th className="py-2.5 px-3 font-medium text-right">Quantity</th>
                          <th className="py-2.5 px-3 font-medium text-right">W ({unit})</th>
                          <th className="py-2.5 px-3 font-medium text-right">L ({unit})</th>
                          <th className="py-2.5 px-3 font-medium">Edge banding</th>
                          <th className="py-2.5 px-3 font-medium">Thickness</th>
                          <th className="py-2.5 px-3 font-medium">Grain</th>
                          <th className="py-2.5 px-3 font-medium">Groove / Back</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                        {commercialRows.map((row) => (
                          <tr
                            key={row.groupId}
                            className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                          >
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-100">
                                <span>{row.partName}</span>
                                {row.grooveSpec?.enabled && (
                                  <span className="px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-[10px] font-mono text-teal-700 dark:text-teal-300">
                                    Grooved
                                  </span>
                                )}
                                {(row.representative.jointMethod || row.representative.assemblyId) && (
                                  <span
                                    className="px-1.5 py-0.5 rounded bg-[#0756A5]/10 dark:bg-[#0756A5]/20 border border-[#0756A5]/25 text-[10px] font-mono text-[#0756A5] dark:text-sky-300"
                                    title={row.representative.jointMethod ?? row.representative.fixingInstructions}
                                  >
                                    {row.representative.jointMethod ? 'Joined / Split' : 'Continuous'}
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] text-zinc-500">
                                {row.orientation === 'vertical' ? 'Vertical' : 'Horizontal'}
                                {row.physicalEdgeLabels.length > 0
                                  ? ` · Edges: ${row.physicalEdgeLabels.join(', ')}`
                                  : ' · Unbanded'}
                                {row.representative.category === 'door' &&
                                  row.representative.boardMaterialKind !== 'aluminium' &&
                                  row.representative.edging.thickness > 0 &&
                                  row.wlNotation !== '0W 0L' &&
                                  ` · Saw cut −${row.representative.edging.thickness}mm/edge`}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                              {row.qty}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-right text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                              {formatDimValue(row.widthW, unit)}
                            </td>
                            <td className="py-2.5 px-3 font-mono tabular-nums text-right text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                              {formatDimValue(row.lengthL, unit)}
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  setApplyToAllGroup(true);
                                  setEditing({
                                    title: `${row.partName} (×${row.qty})`,
                                    targets: row.memberParts.map((m) => ({
                                      cabinetId: m.cabinetId,
                                      partKey: m.partKey,
                                    })),
                                  });
                                }}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-[#F36C0B] bg-zinc-50 dark:bg-zinc-800/70 font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100 cursor-pointer transition-colors"
                                title={ALL_WL_MEANINGS[row.wlNotation]}
                              >
                                <span>{row.wlNotation}</span>
                                <SlidersHorizontal className="w-3 h-3 text-zinc-400" />
                              </button>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5 font-mono text-zinc-700 dark:text-zinc-300">
                                {row.wlNotation !== '0W 0L' && (
                                  <span
                                    className="w-3 h-3 rounded-sm border border-black/15 shrink-0"
                                    style={{ backgroundColor: row.edgingColorHex }}
                                  />
                                )}
                                <span>{row.edgeThicknessLabel}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => {
                                  const nextGrain = cycleGrain(row.grain);
                                  for (const m of row.memberParts) {
                                    onUpdatePartOverride(m.cabinetId, m.partKey, {
                                      grain: nextGrain,
                                    });
                                  }
                                }}
                                className="px-2 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 text-[11px] font-mono hover:border-amber-500 cursor-pointer"
                                title="Cycle grain direction"
                              >
                                {row.grainLabel}
                              </button>
                            </td>
                            <td className="py-2.5 px-3 whitespace-nowrap">
                              {row.grooveSpec?.enabled ? (
                                <div className="text-[11px] font-mono text-teal-700 dark:text-teal-300">
                                  {row.grooveSpec.description}
                                </div>
                              ) : row.representative.partKey === 'back_panel' ? (
                                <span
                                  className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                                    row.backMethod === 'nailed'
                                      ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                                      : 'bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300'
                                  }`}
                                >
                                  {row.backMethod === 'nailed'
                                    ? 'Nailed to rear carcass'
                                    : 'Fitted in rear grooves'}
                                </span>
                              ) : (
                                <span className="text-[11px] text-zinc-400">
                                  {row.backMethod === 'nailed' ? 'Nailed back (no groove)' : '—'}
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-100 dark:border-zinc-800 text-zinc-500">
                        <tr>
                          <th className="py-2.5 px-3 font-medium">Part name</th>
                          <th className="py-2.5 px-3 font-medium">Unit</th>
                          <th className="py-2.5 px-3 font-medium text-right">Qty</th>
                          <th className="py-2.5 px-3 font-medium text-right">W ({unit})</th>
                          <th className="py-2.5 px-3 font-medium text-right">L ({unit})</th>
                          <th className="py-2.5 px-3 font-medium">Edge banding</th>
                          <th className="py-2.5 px-3 font-medium">Thickness</th>
                          <th className="py-2.5 px-3 font-medium">Grain</th>
                          <th className="py-2.5 px-3 font-medium">Groove / Back</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                        {group.parts.map((p) => {
                          const isUnbanded = p.wlNotation === '0W 0L';
                          const edgeLabel = formatEdgeThicknessLabel(
                            p.edging.thickness,
                            isUnbanded,
                          );
                          return (
                            <tr
                              key={p.id}
                              className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40"
                            >
                              <td className="py-2 px-3 whitespace-nowrap">
                                <div className="flex items-center gap-1.5 font-medium text-zinc-900 dark:text-zinc-100">
                                  <span>{p.name}</span>
                                  {p.grooveSpec?.enabled && (
                                    <span className="px-1.5 py-0.5 rounded bg-teal-50 dark:bg-teal-950/50 border border-teal-200 dark:border-teal-800 text-[10px] font-mono text-teal-700 dark:text-teal-300">
                                      Grooved
                                    </span>
                                  )}
                                  {(p.jointMethod || p.assemblyId) && (
                                    <span
                                      className="px-1.5 py-0.5 rounded bg-[#0756A5]/10 dark:bg-[#0756A5]/20 border border-[#0756A5]/25 text-[10px] font-mono text-[#0756A5] dark:text-sky-300"
                                      title={p.jointMethod ?? p.fixingInstructions}
                                    >
                                      {p.jointMethod ? 'Joined / Split' : 'Continuous'}
                                    </span>
                                  )}
                                  {p.isDoubleBoard && (
                                    <span className="px-1.5 py-0.5 rounded bg-indigo-50 dark:bg-indigo-950/50 border border-indigo-200 dark:border-indigo-800 text-[10px] font-mono text-indigo-700 dark:text-indigo-300">
                                      2-Board Laminated
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-zinc-500">
                                  {p.orientation === 'vertical' ? 'Vertical' : 'Horizontal'}
                                  {p.physicalEdgeLabels.length > 0
                                    ? ` · ${p.physicalEdgeLabels.join(', ')}`
                                    : ' · Unbanded'}
                                  {p.category === 'door' &&
                                    p.boardMaterialKind !== 'aluminium' &&
                                    p.edging.thickness > 0 &&
                                    p.wlNotation !== '0W 0L' &&
                                    ` · Saw cut −${p.edging.thickness}mm/edge`}
                                  {p.edging.wideThickness ? ` · ${p.edging.wideThickness}mm Wide Edge` : ''}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-zinc-500 whitespace-nowrap">
                                {p.cabinetName}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums text-right text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                                {p.qty}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums text-right text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                                {formatDimValue(p.widthW, unit)}
                              </td>
                              <td className="py-2 px-3 font-mono tabular-nums text-right text-zinc-800 dark:text-zinc-200 whitespace-nowrap">
                                {formatDimValue(p.lengthL, unit)}
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setApplyToAllGroup(false);
                                    setEditing({
                                      title: `${p.cabinetName} · ${p.name}`,
                                      targets: [
                                        { cabinetId: p.cabinetId, partKey: p.partKey },
                                      ],
                                    });
                                  }}
                                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:border-amber-500 bg-zinc-50 dark:bg-zinc-800/70 font-mono text-xs font-semibold text-zinc-900 dark:text-zinc-100 cursor-pointer"
                                  title={ALL_WL_MEANINGS[p.wlNotation]}
                                >
                                  <span>{p.wlNotation}</span>
                                  <SlidersHorizontal className="w-3 h-3 text-zinc-400" />
                                </button>
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                <div className="inline-flex items-center gap-1.5 font-mono text-zinc-700 dark:text-zinc-300">
                                  {!isUnbanded && (
                                    <span
                                      className="w-3 h-3 rounded-sm border border-black/15 shrink-0"
                                      style={{ backgroundColor: p.edgingColorHex }}
                                    />
                                  )}
                                  <span>{edgeLabel}</span>
                                </div>
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                <button
                                  type="button"
                                  onClick={() =>
                                    onUpdatePartOverride(p.cabinetId, p.partKey, {
                                      grain: cycleGrain(p.grain),
                                    })
                                  }
                                  className="px-2 py-1 rounded-md border border-zinc-200 dark:border-zinc-700 text-[11px] font-mono hover:border-amber-500 cursor-pointer"
                                  title="Cycle grain direction"
                                >
                                  {formatGrainLabel(p.grain)}
                                </button>
                              </td>
                              <td className="py-2 px-3 whitespace-nowrap">
                                {p.grooveSpec?.enabled ? (
                                  <div className="text-[11px] font-mono text-teal-700 dark:text-teal-300">
                                    {p.grooveSpec.description}
                                  </div>
                                ) : p.partKey === 'back_panel' ? (
                                  <span
                                    className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                                      p.backMethod === 'nailed'
                                        ? 'bg-zinc-100 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-300'
                                        : 'bg-teal-50 dark:bg-teal-950/40 text-teal-700 dark:text-teal-300'
                                    }`}
                                  >
                                    {p.backMethod === 'nailed'
                                      ? 'Nailed to rear carcass'
                                      : 'Fitted in rear grooves'}
                                  </span>
                                ) : (
                                  <span className="text-[11px] text-zinc-400">
                                    {p.backMethod === 'nailed' ? 'Nailed back (no groove)' : '—'}
                                  </span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            );
          })}

          {/* Commercial W/L Legend */}
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                W/L Edge-Banding Legend
              </span>
              <span className="text-[11px] text-zinc-500">
                Vertical: W = horizontal face width, L = vertical height · Horizontal: W = front-to-back, L = left-to-right
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs font-mono text-zinc-700 dark:text-zinc-300">
              {WL_LEGEND_LINES.map((line) => (
                <div
                  key={line}
                  className="px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200/70 dark:border-zinc-800"
                >
                  {line}
                </div>
              ))}
            </div>
          </div>

          {report.worktops.length > 0 && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
              <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Countertops, Formica® &amp; Stone Worktops
                </span>
                <span className="text-xs font-mono tabular-nums text-zinc-500">
                  {report.worktops.length} top(s)
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-100 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Unit / Run</th>
                      <th className="py-2.5 px-3 font-medium">Material &amp; Colour</th>
                      <th className="py-2.5 px-3 font-medium">Profile</th>
                      <th className="py-2.5 px-3 font-medium">L × W ({unit}) × T</th>
                      <th className="py-2.5 px-3 font-medium">Measure</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                    {report.worktops.map((wt) => (
                      <tr key={wt.id} className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40">
                        <td className="py-2 px-3 whitespace-nowrap">
                          <div className="font-medium text-zinc-900 dark:text-zinc-100">
                            {wt.cabinetName}
                            {wt.isIsland ? ' (Island)' : ''}
                            {wt.isLShape ? ' (L-Shape)' : ''}
                          </div>
                          <div className="text-[11px] text-zinc-500">{wt.runName}</div>
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <span
                              className="w-4 h-4 rounded border border-black/15 shrink-0"
                              style={{ backgroundColor: wt.patternHex }}
                            />
                            <div>
                              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                                {wt.patternName}
                              </div>
                              <div className="text-[10px] uppercase text-zinc-500">
                                {wt.material === 'formica' ? 'PG Bison Formica' : wt.material}
                                {wt.hasSinkCutout ? ' · Sink Cutout' : ''}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="py-2 px-3 text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                          {wt.profileLabel}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                          {formatDimValue(wt.length, unit)} × {formatDimValue(wt.width, unit)} ×{' '}
                          {wt.thickness}mm
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums whitespace-nowrap">
                          {wt.material === 'formica'
                            ? `${wt.linearMetres.toFixed(2)} m`
                            : `${wt.areaSqm.toFixed(2)} m²`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {report.worktopCutPlans && report.worktopCutPlans.length > 0 && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
              <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                  Kitchen Worktop Cut &amp; Join Plan (3600 × 600–900 mm Stock Slabs)
                </span>
                <span className="text-xs font-mono text-[#F36C0B]">
                  {report.worktopCutPlans.reduce((a, p) => a + p.stockSlabsRequired, 0)} stock slab(s)
                </span>
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
                {report.worktopCutPlans.map((plan, idx) => (
                  <div key={`${plan.runId}_wt_${idx}`} className="p-4 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {plan.runName} · {plan.patternName} ({plan.material})
                      </span>
                      <span className="font-mono text-zinc-600 dark:text-zinc-300">
                        {plan.stockSlabsRequired} × {formatDimValue(plan.stockSlabLengthMm, unit)}×{formatDimValue(plan.stockSlabWidthMm, unit)} · Waste {plan.wastePercent}%
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {plan.pieces.map((pc, pi) => (
                        <div
                          key={pi}
                          className="px-2.5 py-1.5 rounded-lg bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-700 font-mono text-[11px]"
                        >
                          {pc.pieceLabel}: {formatDimValue(pc.lengthMm, unit)} × {formatDimValue(pc.widthMm, unit)} × {pc.thicknessMm}mm
                          {pc.cutoutNotes.length > 0 ? ` · ${pc.cutoutNotes.join(', ')}` : ''}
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
            </div>
          )}
        </div>
      )}

      {subTab === 'hinge_boring' && <HingeBoringView schedule={report.hingeSchedule} />}

      {subTab === 'edging' && (
        <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
            <span className="text-sm font-semibold">Edging Totals by Colour &amp; Thickness</span>
            <span className="text-xs text-zinc-500">
              Includes {project.sheetSettings.edgingWastePercent}% waste allowance
            </span>
          </div>
          <div className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {report.edgingSummary.map((e) => (
              <div
                key={`${e.colorId}_${e.thickness}`}
                className="px-4 py-3 flex items-center justify-between gap-3 text-sm"
              >
                <div className="flex items-center gap-3">
                  <span
                    className="w-6 h-6 rounded-lg border border-black/15"
                    style={{ backgroundColor: e.colorHex }}
                  />
                  <div>
                    <div className="font-medium text-zinc-900 dark:text-zinc-100">
                      {e.colorName}
                    </div>
                    <div className="text-xs font-mono text-zinc-500">
                      {e.thickness} mm PVC edging
                    </div>
                  </div>
                </div>
                <div className="text-right font-mono tabular-nums">
                  <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                    {e.withWasteMetres.toFixed(1)} m
                  </div>
                  <div className="text-[11px] text-zinc-500">
                    {e.netMetres.toFixed(2)} m net
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {subTab === 'plinth_cleats' && (
        <div className="space-y-4">
          {report.timberSummary.length > 0 && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
              <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                <span className="text-sm font-semibold">Timber Stock Summary (Excluded from Sheet Nesting)</span>
                <span className="text-xs text-zinc-500">3.0 m linear stock estimate</span>
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
                {report.timberSummary.map((t, idx) => (
                  <div key={`${t.category}_${t.sectionLabel}_${idx}`} className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">{t.category}</span>
                      <span className="ml-2 font-mono text-zinc-500">{t.sectionLabel}</span>
                    </div>
                    <div className="font-mono tabular-nums text-zinc-800 dark:text-zinc-200">
                      <span className="font-semibold">{t.linearMetres.toFixed(2)} m</span>
                      <span className="ml-2 text-zinc-500">({t.stockLengthsNeeded3m} × 3m lengths)</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
            <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <span className="text-sm font-semibold">Plinth Support Box &amp; Kickplate Schedule</span>
              <span className="text-xs font-mono tabular-nums text-zinc-500">
                {report.plinthSchedule.length} items
              </span>
            </div>
            {report.plinthSchedule.length === 0 ? (
              <div className="p-4 text-xs text-zinc-500">No plinth components in current selection.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-100 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Unit / Assembly</th>
                      <th className="py-2.5 px-3 font-medium">Component</th>
                      <th className="py-2.5 px-3 font-medium text-right">Qty</th>
                      <th className="py-2.5 px-3 font-medium text-right">L × W × T ({unit})</th>
                      <th className="py-2.5 px-3 font-medium">Material</th>
                      <th className="py-2.5 px-3 font-medium">Edging</th>
                      <th className="py-2.5 px-3 font-medium">Fixing Instructions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                    {report.plinthSchedule.map((r, i) => (
                      <tr key={`${r.cabinetId}_${r.partName}_${i}`} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                        <td className="py-2 px-3 font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                          {r.cabinetName}
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap">
                          <span className="text-zinc-800 dark:text-zinc-200">{r.partName}</span>
                          {r.assemblyId && (
                            <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[#0756A5]/10 dark:bg-[#0756A5]/20 text-[10px] font-mono text-[#0756A5] dark:text-sky-300">
                              Joined
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 font-mono tabular-nums text-right">{r.qty}</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-right whitespace-nowrap">
                          {formatDimValue(r.length, unit)} × {formatDimValue(r.width, unit)} × {r.thickness}mm
                        </td>
                        <td className="py-2 px-3 whitespace-nowrap text-zinc-600 dark:text-zinc-300">{r.material}</td>
                        <td className="py-2 px-3 font-mono whitespace-nowrap text-zinc-500">{r.edging}</td>
                        <td className="py-2 px-3 text-[11px] text-zinc-600 dark:text-zinc-400">{r.fixingInstructions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
            <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
              <span className="text-sm font-semibold">Structural Cleats Schedule</span>
              <span className="text-xs font-mono tabular-nums text-zinc-500">
                {report.cleatSchedule.length} items
              </span>
            </div>
            {report.cleatSchedule.length === 0 ? (
              <div className="p-4 text-xs text-zinc-500">No structural cleats in current selection.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-100 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-2.5 px-3 font-medium">Unit</th>
                      <th className="py-2.5 px-3 font-medium">Cleat Component</th>
                      <th className="py-2.5 px-3 font-medium text-right">Qty</th>
                      <th className="py-2.5 px-3 font-medium text-right">Length ({unit})</th>
                      <th className="py-2.5 px-3 font-medium">Profile</th>
                      <th className="py-2.5 px-3 font-medium">Material</th>
                      <th className="py-2.5 px-3 font-medium text-right">Screws</th>
                      <th className="py-2.5 px-3 font-medium">Placement</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                    {report.cleatSchedule.map((c, i) => (
                      <tr key={`${c.cabinetId}_${c.partName}_${i}`} className="hover:bg-zinc-50/70 dark:hover:bg-zinc-800/40">
                        <td className="py-2 px-3 font-medium text-zinc-900 dark:text-zinc-100 whitespace-nowrap">{c.cabinetName}</td>
                        <td className="py-2 px-3 whitespace-nowrap">{c.partName}</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-right">{c.qty}</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-right">{formatDimValue(c.length, unit)}</td>
                        <td className="py-2 px-3 font-mono whitespace-nowrap">{c.profileLabel}</td>
                        <td className="py-2 px-3 whitespace-nowrap text-zinc-600 dark:text-zinc-300">{c.material}</td>
                        <td className="py-2 px-3 font-mono tabular-nums text-right">{c.screwCount}</td>
                        <td className="py-2 px-3 text-[11px] text-zinc-600 dark:text-zinc-400">{c.fixingInstructions}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {report.jointSchedule.length > 0 && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
              <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between">
                <span className="text-sm font-semibold">Smart Joining &amp; Continuous Spans</span>
                <span className="text-xs font-mono tabular-nums text-zinc-500">
                  {report.jointSchedule.length} continuous run(s)
                </span>
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
                {report.jointSchedule.map((j) => (
                  <div key={j.assemblyId} className="p-4 space-y-1.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-zinc-900 dark:text-zinc-100">
                        {j.role} · {formatDim(j.totalSpanMm, unit)} total span
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-medium ${
                          j.isSinglePiece
                            ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                            : 'bg-[#0756A5]/10 dark:bg-[#0756A5]/20 text-[#0756A5] dark:text-sky-300 border border-[#0756A5]/25'
                        }`}
                      >
                        {j.isSinglePiece ? '1-Piece Continuous' : `Split (${j.sections.length} sections)`}
                      </span>
                    </div>
                    <div className="text-zinc-600 dark:text-zinc-400">
                      Method: <span className="font-medium text-zinc-800 dark:text-zinc-200">{j.jointMethod}</span>
                      {j.jointPositionsMm.length > 0 && (
                        <span className="ml-2 font-mono">
                          · Joint seams @ {j.jointPositionsMm.map((pos) => formatDim(pos, unit)).join(', ')}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-zinc-500">
                      Hardware: {j.hardwareRequired} · {j.instructions}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {report.assemblyInstructions.length > 0 && (
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-2">
              <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Workshop Assembly Sequence
              </div>
              <ol className="space-y-1 text-xs text-zinc-600 dark:text-zinc-300 list-decimal list-inside">
                {report.assemblyInstructions.map((step, i) => (
                  <li key={i}>{step}</li>
                ))}
              </ol>
            </div>
          )}
        </div>
      )}

      {subTab === 'hardware' && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 overflow-hidden">
            <div className="px-4 py-3 bg-zinc-50 dark:bg-zinc-800/60 border-b border-zinc-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Wrench className="w-4 h-4 text-[#F36C0B]" />
                <span>HARDWARE REQUIRED (Auto-Calculated + Manual Overrides)</span>
              </div>
              <span className="text-[11px] text-zinc-500">
                Edit Manual Override to adjust quantities for procurement &amp; quoting
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-100 dark:border-zinc-800 text-zinc-500">
                  <tr>
                    <th className="py-2.5 px-3 font-medium">Item &amp; Specification</th>
                    <th className="py-2.5 px-3 font-medium">Category</th>
                    <th className="py-2.5 px-3 font-medium text-right">Calculated</th>
                    <th className="py-2.5 px-3 font-medium text-right">Manual Override</th>
                    <th className="py-2.5 px-3 font-medium text-right">Effective Qty</th>
                    <th className="py-2.5 px-3 font-medium text-right">Rate (R)</th>
                    <th className="py-2.5 px-3 font-medium text-right">Line Total (R)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                  {(report.hardware.detailedSchedule ?? []).map((row) => (
                    <tr key={row.key} className="hover:bg-zinc-50/80 dark:hover:bg-zinc-800/40">
                      <td className="py-2.5 px-3">
                        <div className="font-medium text-zinc-900 dark:text-zinc-100">{row.name}</div>
                        <div className="text-[11px] text-zinc-500">{row.specification}</div>
                      </td>
                      <td className="py-2.5 px-3 uppercase font-mono text-[10px] text-zinc-500 whitespace-nowrap">
                        {row.category}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                        {row.calculatedQty} {row.unit}
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {onUpdateHardwareOverride ? (
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <input
                              type="number"
                              min={0}
                              step={row.unit === 'm' ? 0.1 : 1}
                              placeholder={String(row.calculatedQty)}
                              value={row.isOverridden && row.overrideQty !== undefined ? row.overrideQty : ''}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                if (raw === '') {
                                  onUpdateHardwareOverride(row.key, null);
                                  return;
                                }
                                const num = Number(raw);
                                if (Number.isFinite(num) && num >= 0) {
                                  onUpdateHardwareOverride(row.key, {
                                    ...(project.hardwareOverrides?.[row.key] ?? {}),
                                    qty: num,
                                  });
                                }
                              }}
                              className="w-20 h-7 px-2 rounded-md border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-right font-mono text-xs"
                            />
                            {row.isOverridden && (
                              <button
                                type="button"
                                onClick={() => onUpdateHardwareOverride(row.key, null)}
                                title="Reset to calculated quantity"
                                className="p-1 rounded border border-zinc-200 dark:border-zinc-700 hover:border-[#F36C0B] text-zinc-500 cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="font-mono text-zinc-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold whitespace-nowrap">
                        <span className={row.isOverridden ? 'text-[#F36C0B]' : 'text-zinc-900 dark:text-zinc-100'}>
                          {row.effectiveQty} {row.unit}
                        </span>
                        {row.isOverridden && (
                          <span className="ml-1 text-[10px] font-mono text-amber-600 dark:text-amber-400">
                            (OVR)
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right text-zinc-600 dark:text-zinc-300 whitespace-nowrap">
                        {row.unitPrice.toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-right font-semibold text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
                        {row.totalCost.toFixed(2)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Wrench className="w-4 h-4 text-amber-600" />
                <span>Handle Drilling Coordinates &amp; Finishes</span>
              </div>
              {report.handleDrillingSchedule.length === 0 ? (
                <p className="text-xs text-zinc-500">No handle-fitted fronts in current selection.</p>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs max-h-72 overflow-y-auto">
                  {report.handleDrillingSchedule.map((hd, idx) => (
                    <div key={`${hd.cabinetId}_${hd.frontLabel}_${idx}`} className="py-2 space-y-0.5">
                      <div className="flex justify-between gap-2 font-medium text-zinc-900 dark:text-zinc-100">
                        <span>{hd.cabinetName} · {hd.frontLabel}</span>
                        <span className="font-mono text-[11px] text-zinc-500">
                          {hd.finishLabel} ({hd.handleCount}× {hd.ctcMm > 0 ? `${hd.ctcMm} CTC` : 'Knob'})
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                        Holes (X from left, Y from bottom):{' '}
                        {hd.holes.map((pt) => `(${pt.xFromLeftMm}, ${pt.yFromBottomMm})`).join(' · ')} mm
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <Layers className="w-4 h-4 text-teal-600" />
                <span>Board Area Summary</span>
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
                {report.groupedByMaterial.map((g) => {
                  const areaM2 = g.parts.reduce(
                    (acc, p) => acc + (p.widthW * p.lengthL * p.qty) / 1_000_000,
                    0,
                  );
                  return (
                    <div key={g.groupKey} className="py-2 flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-3.5 h-3.5 rounded border border-black/15"
                          style={{ backgroundColor: g.colorHex }}
                        />
                        <span>
                          {g.thickness}mm {g.boardMaterialLabel} · {g.colorName}
                        </span>
                      </div>
                      <span className="font-mono tabular-nums font-semibold">
                        {areaM2.toFixed(2)} m² ({g.parts.reduce((acc, p) => acc + p.qty, 0)} parts)
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-2.5">
              <div className="text-sm font-semibold">Manufacturer Hinge Specifications</div>
              {report.hingeSchedule.length === 0 ? (
                <p className="text-xs text-zinc-500">No hinged doors in current selection.</p>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs max-h-64 overflow-y-auto">
                  {report.hingeSchedule.map((hs, idx) => (
                    <div key={`${hs.cabinetId}_${hs.doorLabel}_${idx}`} className="py-2 space-y-0.5">
                      <div className="flex justify-between gap-2 font-medium text-zinc-900 dark:text-zinc-100">
                        <span>{hs.cabinetName} · {hs.doorLabel}</span>
                        <span className="font-mono">{hs.qty} hinges</span>
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono">
                        {hs.modelName} · Ø{hs.cupDiameterMm}mm K={hs.cupSetbackMm}mm · {hs.estimatedWeightKg.toFixed(1)}kg
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono">
                        {hs.boring?.status === 'manual' ? 'Manual template required — see Hinge Boring.'
                          : `Cup centres from finished bottom: ${hs.hingePositionsFromBottomMm.join(', ')} mm`}
                        <button type="button" onClick={() => setSubTab('hinge_boring')}
                          className="block mt-1 text-blue-600 dark:text-blue-400 underline">View hinge hole schedule</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-2.5">
              <div className="text-sm font-semibold">Drawer Runner Models, Sizes &amp; Clearances</div>
              {report.runnerSchedule.length === 0 ? (
                <p className="text-xs text-zinc-500">No drawer units in current selection.</p>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs max-h-64 overflow-y-auto">
                  {report.runnerSchedule.map((rs, idx) => (
                    <div key={`${rs.cabinetId}_${rs.drawerLabel}_${idx}`} className="py-2 space-y-0.5">
                      <div className="flex justify-between gap-2 font-medium text-zinc-900 dark:text-zinc-100">
                        <span>{rs.cabinetName} · {rs.drawerLabel}</span>
                        <span className="font-mono">
                          {rs.runnerLengthMm}mm ({rs.softClose ? 'Soft-Close' : 'Standard'} · {rs.qtyPairs} pr)
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono">
                        {rs.modelName} · Rec {rs.recommendedLengthMm}mm · Side clearance {rs.sideClearanceMm}mm/side ({rs.widthClearanceMm}mm total) · Box {rs.boxWidthMm}×{rs.boxDepthMm}mm
                      </div>
                      <div className="text-[11px] text-zinc-500">{rs.accessories}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-2.5">
              <div className="text-sm font-semibold">Required Screws &amp; Wall Plugs</div>
              {(report.hardware.screwsBreakdown?.length ?? 0) === 0 ? (
                <p className="text-xs text-zinc-500">No screws calculated.</p>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs max-h-64 overflow-y-auto">
                  {report.hardware.screwsBreakdown!.map((sc) => (
                    <div key={sc.key} className="py-2 space-y-0.5">
                      <div className="flex justify-between gap-2 font-medium text-zinc-900 dark:text-zinc-100">
                        <span>{sc.name}</span>
                        <span className="font-mono tabular-nums">{sc.qty} pcs</span>
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono">
                        Size: {sc.size} · {sc.purpose}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-2.5">
              <div className="text-sm font-semibold">Drill &amp; Driver Bits Required</div>
              {(report.hardware.bitsBreakdown?.length ?? 0) === 0 ? (
                <p className="text-xs text-zinc-500">No drill/driver bits required.</p>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs max-h-64 overflow-y-auto">
                  {report.hardware.bitsBreakdown!.map((bit) => (
                    <div key={bit.key} className="py-2 space-y-0.5">
                      <div className="flex justify-between gap-2 font-medium text-zinc-900 dark:text-zinc-100">
                        <span>{bit.name}</span>
                        <span className="font-mono tabular-nums">{bit.qty} pcs</span>
                      </div>
                      <div className="text-[11px] text-zinc-500 font-mono">
                        {bit.bitType} · {bit.purpose}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-2.5">
              <div className="text-sm font-semibold">Sticker Screw Covers (14 mm Caps)</div>
              {(report.hardware.stickerCoversBreakdown?.length ?? 0) === 0 ? (
                <p className="text-xs text-zinc-500">No exposed screw sticker covers needed.</p>
              ) : (
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs max-h-64 overflow-y-auto">
                  {report.hardware.stickerCoversBreakdown!.map((cov, idx) => (
                    <div key={`${cov.colorName}_${idx}`} className="py-2 space-y-0.5">
                      <div className="flex items-center justify-between gap-2 font-medium text-zinc-900 dark:text-zinc-100">
                        <span className="flex items-center gap-2">
                          <span
                            className="w-3 h-3 rounded-full border border-black/15 shrink-0"
                            style={{ backgroundColor: cov.colorHex }}
                          />
                          <span>{cov.colorName} ({cov.diameterMm}mm)</span>
                        </span>
                        <span className="font-mono tabular-nums">
                          {cov.qty} caps ({cov.sheetsNeeded} sh)
                        </span>
                      </div>
                      <div className="text-[11px] text-zinc-500">{cov.purpose}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Interactive Physical Edge Banding & Orientation Editor Modal */}
      {editing && activeEditPart && (() => {
        const resolved = resolvePhysicalEdges(
          activeEditPart.edging,
          activeEditPart.orientation,
          activeEditPart.verticalFaceAxis,
          activeEditPart.swapWL,
        );
        const isVert = resolved.orientation === 'vertical';
        const isSideVert = isVert && resolved.verticalFaceAxis === 'side';

        // Visual rectangle horizontal vs vertical axis follows component orientation
        const horizDim = isVert
          ? (activeEditPart.swapWL ? activeEditPart.lengthL : activeEditPart.widthW)
          : (activeEditPart.swapWL ? activeEditPart.widthW : activeEditPart.lengthL);
        const vertDim = isVert
          ? (activeEditPart.swapWL ? activeEditPart.widthW : activeEditPart.lengthL)
          : (activeEditPart.swapWL ? activeEditPart.lengthL : activeEditPart.widthW);

        const maxBox = 180;
        const minBox = 72;
        const scale = Math.min(maxBox / Math.max(1, horizDim), maxBox / Math.max(1, vertDim));
        const boxW = Math.max(minBox, Math.round(horizDim * scale));
        const boxH = Math.max(minBox, Math.round(vertDim * scale));

        const topLabel = isVert ? 'Top' : 'Back';
        const bottomLabel = isVert ? 'Bottom' : 'Front';
        const leftLabel = isVert ? (isSideVert ? 'Front' : 'Left') : 'Left';
        const rightLabel = isVert ? (isSideVert ? 'Back' : 'Right') : 'Right';

        const topActive = isVert ? resolved.top : resolved.back;
        const bottomActive = isVert ? resolved.bottom : resolved.front;
        const leftActive = resolved.left;
        const rightActive = resolved.right;

        const toggleTop = () => {
          if (isVert) {
            const next = !topActive;
            applyEditOverride({ edging: { top: next, front: next } });
          } else {
            applyEditOverride({ edging: { back: !topActive } });
          }
        };

        const toggleBottom = () => {
          if (isVert) {
            const next = !bottomActive;
            applyEditOverride({ edging: { bottom: next, back: next } });
          } else {
            applyEditOverride({ edging: { front: !bottomActive } });
          }
        };

        const toggleLeft = () => {
          applyEditOverride({ edging: { left: !leftActive } });
        };

        const toggleRight = () => {
          applyEditOverride({ edging: { right: !rightActive } });
        };

        return (
          <div className="fixed inset-0 z-50 bg-black/45 flex items-center justify-center p-4">
            <div className="w-full max-w-lg rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-2xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-zinc-200 dark:border-zinc-800 flex items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
                    {editing.title}
                  </h3>
                  <p className="text-[11px] font-mono text-zinc-500">
                    {formatDimValue(activeEditPart.widthW, unit)}W × {formatDimValue(activeEditPart.lengthL, unit)}L · {activeEditPart.thickness}mm {activeEditPart.boardMaterialLabel} ({activeEditPart.colorName})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="p-1.5 rounded-lg hover:bg-zinc-100 dark:hover:bg-zinc-800 text-zinc-500 cursor-pointer"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 max-h-[80vh] overflow-y-auto">
                {/* Live Notation Readout */}
                <div className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-zinc-50 dark:bg-zinc-800/70 border border-zinc-200 dark:border-zinc-800">
                  <div>
                    <div className="text-[11px] text-zinc-500">W/L Edge-Banding Notation</div>
                    <div className="text-base font-mono font-bold text-zinc-900 dark:text-zinc-100">
                      {resolved.wlNotation}{' '}
                      <span className="text-xs font-sans font-normal text-zinc-500">
                        · {ALL_WL_MEANINGS[resolved.wlNotation]}
                      </span>
                    </div>
                  </div>
                  <div className="text-right text-[11px] font-mono text-zinc-600 dark:text-zinc-300">
                    {resolved.thicknessLabel}
                  </div>
                </div>

                {/* Interactive Physical 4-Edge Diagram */}
                <div className="flex flex-col items-center gap-2 py-2">
                  <div className="text-[11px] text-zinc-500">
                    Click any edge below to apply or remove edge banding
                  </div>

                  <button
                    type="button"
                    onClick={toggleTop}
                    className={`px-3 py-1 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      topActive
                        ? 'bg-[#F36C0B] border-[#F36C0B] text-white'
                        : 'bg-white dark:bg-zinc-800 border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {topLabel} ({isVert ? 'W' : 'L'}: {formatDimValue(horizDim, unit)})
                  </button>

                  <div className="flex items-center gap-2.5">
                    <button
                      type="button"
                      onClick={toggleLeft}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        leftActive
                          ? 'bg-amber-600 border-amber-600 text-white'
                          : 'bg-white dark:bg-zinc-800 border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {leftLabel} ({isVert ? 'L' : 'W'}: {formatDimValue(vertDim, unit)})
                    </button>

                    <div
                      className="relative flex flex-col items-center justify-center rounded-sm border-2 transition-colors select-none"
                      style={{
                        width: `${boxW}px`,
                        height: `${boxH}px`,
                        backgroundColor: activeEditPart.colorHex,
                        borderTopWidth: topActive ? '6px' : '2px',
                        borderBottomWidth: bottomActive ? '6px' : '2px',
                        borderLeftWidth: leftActive ? '6px' : '2px',
                        borderRightWidth: rightActive ? '6px' : '2px',
                        borderTopColor: topActive ? '#F36C0B' : '#A1A1AA',
                        borderBottomColor: bottomActive ? '#D97706' : '#A1A1AA',
                        borderLeftColor: leftActive ? '#D97706' : '#A1A1AA',
                        borderRightColor: rightActive ? '#D97706' : '#A1A1AA',
                      }}
                    >
                      <span className="px-1.5 py-0.5 rounded bg-white/85 dark:bg-zinc-900/85 text-[10px] font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                        {formatDimValue(activeEditPart.widthW, unit)}W × {formatDimValue(activeEditPart.lengthL, unit)}L
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={toggleRight}
                      className={`px-2.5 py-1 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        rightActive
                          ? 'bg-amber-600 border-amber-600 text-white'
                          : 'bg-white dark:bg-zinc-800 border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {rightLabel} ({isVert ? 'L' : 'W'}: {formatDimValue(vertDim, unit)})
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={toggleBottom}
                    className={`px-3 py-1 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                      bottomActive
                        ? 'bg-amber-600 border-amber-600 text-white'
                        : 'bg-white dark:bg-zinc-800 border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                    }`}
                  >
                    {bottomLabel} ({isVert ? 'W' : 'L'}: {formatDimValue(horizDim, unit)})
                  </button>
                </div>

                {/* Thickness & Clear Actions */}
                <div className="space-y-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-zinc-700 dark:text-zinc-300">
                      Edge-Banding Thickness (PVC)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        applyEditOverride({
                          edging: {
                            front: false,
                            back: false,
                            left: false,
                            right: false,
                            top: false,
                            bottom: false,
                          },
                        })
                      }
                      className="text-[11px] text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 underline cursor-pointer"
                    >
                      Clear all edges (0W 0L)
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {[0.4, 1, 2].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() =>
                          applyEditOverride({
                            edging: { thickness: preset },
                          })
                        }
                        className={`px-3 py-1.5 rounded-lg border text-xs font-mono cursor-pointer ${
                          Math.abs(activeEditPart.edging.thickness - preset) < 0.05
                            ? 'bg-amber-600 border-amber-600 text-white'
                            : 'border-zinc-200 dark:border-zinc-700 text-zinc-700 dark:text-zinc-300'
                        }`}
                      >
                        {preset} mm PVC
                      </button>
                    ))}
                    <div className="inline-flex items-center gap-1.5 ml-auto">
                      <span className="text-[11px] text-zinc-500">Custom:</span>
                      <NumberInput
                        value={activeEditPart.edging.thickness}
                        min={0.4}
                        max={10}
                        decimals={1}
                        onChange={(val) =>
                          applyEditOverride({ edging: { thickness: val } })
                        }
                        className="w-16 h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono text-center"
                      />
                      <span className="text-xs text-zinc-500">mm</span>
                    </div>
                  </div>
                </div>

                {/* Orientation, Manual W/L Swap, and Grain Direction */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-zinc-500">
                      Orientation (does not change 3D size)
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(['vertical', 'horizontal'] as const).map((ori) => (
                        <button
                          key={ori}
                          type="button"
                          onClick={() =>
                            applyEditOverride({ orientationOverride: ori })
                          }
                          className={`flex-1 py-1.5 rounded-lg border text-xs font-medium capitalize cursor-pointer ${
                            activeEditPart.orientation === ori
                              ? 'bg-[#082D5B] text-white border-[#082D5B]'
                              : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                          }`}
                        >
                          {ori}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() =>
                          applyEditOverride({ swapWL: !activeEditPart.swapWL })
                        }
                        className={`px-2.5 py-1.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                          activeEditPart.swapWL
                            ? 'bg-[#F36C0B] border-[#F36C0B] text-white'
                            : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                        }`}
                        title="Manually swap W and L assignment"
                      >
                        <RotateCw className="w-3 h-3" />
                        <span>Swap W/L</span>
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-medium text-zinc-500">
                      Grain Direction
                    </span>
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          ['lengthwise', 'Length (L)'],
                          ['cross', 'Width (W)'],
                          ['none', 'None'],
                        ] as const
                      ).map(([gVal, gLabel]) => (
                        <button
                          key={gVal}
                          type="button"
                          onClick={() => applyEditOverride({ grain: gVal })}
                          className={`flex-1 py-1.5 rounded-lg border text-[11px] font-mono whitespace-nowrap cursor-pointer ${
                            activeEditPart.grain === gVal
                              ? 'bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-900 dark:border-zinc-100'
                              : 'border-zinc-200 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300'
                          }`}
                        >
                          {gLabel}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Join 2 Boards Into 1 Double-Board + 1 Big Wide Edging */}
                {activeEditPart.boardMaterialLabel !== 'Masonite' && (
                  <div className="pt-2 border-t border-zinc-200 dark:border-zinc-800">
                    <label className="flex items-start justify-between gap-3 p-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50/70 dark:bg-zinc-800/40 cursor-pointer">
                      <div>
                        <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                          Join 2 Boards Into 1 Double-Board + 1 Wide Edging
                        </div>
                        <div className="text-[11px] text-zinc-500 mt-0.5">
                          Cuts 2× base boards (e.g. 2×{activeEditPart.thickness}mm = {activeEditPart.thickness * 2}mm thick) and bills 1× perimeter {activeEditPart.thickness * 2}mm wide edging tape.
                        </div>
                      </div>
                      <input
                        type="checkbox"
                        checked={Boolean(activeEditPart.isDoubleBoard)}
                        onChange={(e) => applyEditOverride({ doubleBoard: e.target.checked })}
                        className="accent-[#F36C0B] w-4 h-4 mt-0.5 shrink-0"
                      />
                    </label>
                  </div>
                )}

                {editing.targets.length > 1 && (
                  <label className="flex items-center gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800 text-xs text-zinc-600 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={applyToAllGroup}
                      onChange={(e) => setApplyToAllGroup(e.target.checked)}
                      className="rounded border-zinc-300 text-[#F36C0B] focus:ring-[#F36C0B]"
                    />
                    <span>
                      Apply changes to all {editing.targets.length} matching parts in this row
                    </span>
                  </label>
                )}
              </div>

              <div className="px-5 py-3 border-t border-zinc-200 dark:border-zinc-800 bg-[#F5F7FA] dark:bg-[#111C2E] flex justify-end">
                <button
                  type="button"
                  onClick={() => setEditing(null)}
                  className="px-4 py-2 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
