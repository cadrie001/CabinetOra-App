import React, { useMemo, useState } from 'react';
import { FileText, Printer } from 'lucide-react';
import { CuttingReport } from '../engine/cuttingList';
import { optimiseSheets } from '../engine/optimiser';
import { QuoteTotals, exportQuotePDF, formatZAR } from '../engine/pdfExport';
import { scopedWorkshopProjects } from '../engine/workshopIndex';
import { CompanyProfile, CostingSettings, DisplayUnit, Project } from '../types';
import { formatDimsPair } from '../utils/units';
import { NumberInput } from './DimensionInput';
import { ProjectScopeBar } from './ProjectScopeBar';

interface QuoteViewProps {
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
  onUpdateCosting: (patch: Partial<CostingSettings>) => void;
  company?: CompanyProfile;
}

export const QuoteView: React.FC<QuoteViewProps> = ({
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
  onUpdateCosting,
  company,
}) => {
  const c = project.costing;
  const [quoteError, setQuoteError] = useState<string | null>(null);

  const extraProjects = useMemo(
    () => allProjects.filter((p) => p.id !== project.id && extraProjectIds.includes(p.id)),
    [allProjects, extraProjectIds, project.id],
  );
  const includedProjects = useMemo(() => [project, ...extraProjects], [extraProjects, project]);

  const includedRunEntries = useMemo(() => {
    const primaryRuns =
      filterRunId !== 'all' && project.runs.some((r) => r.id === filterRunId)
        ? project.runs.filter((r) => r.id === filterRunId)
        : project.runs;
    return [
      ...primaryRuns.map((run) => ({ proj: project, run })),
      ...extraProjects.flatMap((ep) => ep.runs.map((run) => ({ proj: ep, run }))),
    ];
  }, [extraProjects, filterRunId, project]);

  const sheetGroups = useMemo(
    () => optimiseSheets(report, project.sheetSettings),
    [project.sheetSettings, report],
  );

  const totals: QuoteTotals = useMemo(() => {
    let sheetCount = 0;
    let boardCost = 0;

    for (const sg of sheetGroups) {
      sheetCount += sg.sheets.length;
      const unitPrice = c.sheetPricesByThickness[sg.thickness] ?? 960;
      boardCost += sg.sheets.length * unitPrice;
    }

    const edgingCost = report.edgingSummary.reduce((acc, e) => {
      const normT = Math.round(e.thickness * 10) / 10;
      const rate =
        c.edgingPricePerMetre[normT] ??
        c.edgingPricePerMetre[Math.round(normT)] ??
        (normT <= 0.5 ? 8 : 18);
      return acc + e.withWasteMetres * rate;
    }, 0);

    const hingeQty = report.hardware.hinges.reduce((a, h) => a + h.qty, 0);
    const runnerPairs = report.hardware.runners.reduce((a, r) => a + r.pairs, 0);
    const handleQty = report.hardware.handles.reduce((a, h) => a + h.qty, 0);
    const pushLatchQty = report.hardware.pushLatches ?? 0;

    const formicaRate = c.formicaPricePerMetre ?? 1350;
    const graniteRate = c.granitePricePerSqm ?? 4200;
    const quartzRate = c.quartzPricePerSqm ?? 4850;
    const worktopCost = report.worktops.reduce((acc, wt) => {
      if (wt.material === 'formica') return acc + wt.linearMetres * formicaRate;
      if (wt.material === 'granite') return acc + wt.areaSqm * graniteRate;
      return acc + wt.areaSqm * quartzRate;
    }, 0);

    const plinthTimberMetres = report.timberSummary
      .filter((t) => t.category === 'Plinth Timber')
      .reduce((a, t) => a + t.linearMetres, 0);
    const cleatTimberMetres = report.timberSummary
      .filter((t) => t.category === 'Structural Cleat Timber')
      .reduce((a, t) => a + t.linearMetres, 0);
    const timberCost =
      plinthTimberMetres * (c.plinthTimberPricePerMetre ?? 45) +
      cleatTimberMetres * (c.cleatTimberPricePerMetre ?? 38);

    const detailedScheduleCost =
      report.hardware.detailedSchedule && report.hardware.detailedSchedule.length > 0
        ? report.hardware.detailedSchedule.reduce((acc, row) => acc + row.totalCost, 0)
        : hingeQty * c.hingePrice +
          runnerPairs * c.runnerPricePerPair +
          handleQty * c.handlePrice +
          pushLatchQty * (c.pushLatchPrice ?? 32) +
          report.hardware.shelfPins * c.shelfPinPrice +
          report.hardware.assemblyFasteners * c.screwCamSetPrice +
          report.hardware.hangingRailMetres * c.hangingRailPricePerMetre +
          report.hardware.aluKickplateMetres * c.aluKickplatePricePerMetre;

    const hardwareCost = detailedScheduleCost + timberCost;

    const labourAndDelivery = c.labourAmount + c.deliveryAmount;
    const subtotalCost = boardCost + edgingCost + worktopCost + hardwareCost + labourAndDelivery;
    const markupAmount = subtotalCost * (c.markupPercent / 100);
    const beforeVat = subtotalCost + markupAmount;
    const vatAmount = c.includeVat ? beforeVat * (c.vatPercent / 100) : 0;
    const grandTotal = beforeVat + vatAmount;

    return {
      sheetCount,
      boardCost,
      edgingCost,
      worktopCost,
      hardwareCost,
      labourAndDelivery,
      subtotalCost,
      markupAmount,
      beforeVat,
      vatAmount,
      grandTotal,
    };
  }, [c, report, sheetGroups]);

  const oversizedCount = sheetGroups.reduce((total, group) => total + (group.oversizedCount ?? 0), 0);
  const normalized = (s?: string) => (s || '').trim().toLowerCase();
  const mixedClients = extraProjects.some((p) =>
    (['clientName', 'clientEmail', 'clientPhone'] as const).some(key =>
      normalized(project[key]) && normalized(p[key]) &&
      normalized(project[key]) !== normalized(p[key])),
  );
  const customerQuoteBlocked = oversizedCount > 0 || mixedClients || !includedRunEntries.some(({ run }) => run.cabinets.length > 0);
  const downloadCustomer = async () => {
    setQuoteError(null);
    try {
      if (customerQuoteBlocked) throw new Error('Resolve quotation checks first.');
      const { exportCustomerQuotation } = await import('../engine/workshopPdf');
      exportCustomerQuotation(project, extraProjects, filterRunId, totals, company);
    } catch (error) {
      setQuoteError(error instanceof Error ? error.message : 'Unable to export quotation.');
    }
  };
  const downloadInternal = () => {
    setQuoteError(null);
    try {
      const [scoped, ...extras] = scopedWorkshopProjects(project, extraProjects, filterRunId);
      exportQuotePDF(scoped, report, sheetGroups, totals, unit, extras, company);
    } catch (error) {
      setQuoteError(error instanceof Error ? error.message : 'Unable to export internal costing.');
    }
  };

  const distinctThicknesses = Array.from(
    new Set(sheetGroups.map((s) => s.thickness)),
  ).sort((a, b) => a - b);

  const distinctEdgingT = Array.from(
    new Set(report.edgingSummary.map((e) => Math.round(e.thickness * 10) / 10)),
  ).sort((a, b) => a - b);

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 pb-24 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 no-print">
        <div>
          <h2 className="text-lg font-bold text-[#082D5B] dark:text-white">
            Costing &amp; Client Quote (ZAR)
          </h2>
          <p className="text-xs text-[#64748B] dark:text-slate-400">
            Internal costs and markup are private. Use Customer Quote PDF for the client-ready selling price.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] text-xs font-medium hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] cursor-pointer"
          >
            <Printer className="w-4 h-4 text-[#0756A5]" />
            <span>Print internal costing</span>
          </button>
          <button type="button" onClick={downloadInternal}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] text-xs font-medium cursor-pointer">
            <FileText className="w-4 h-4" />
            Internal Costing PDF
          </button>
          <button type="button" onClick={() => void downloadCustomer()} disabled={customerQuoteBlocked}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold border-b-2 border-[#F36C0B] disabled:opacity-50 cursor-pointer">
            <FileText className="w-4 h-4 text-[#F36C0B]" />
            Customer Quote PDF
          </button>
        </div>
      </div>

      {quoteError && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{quoteError}</p>}
      {oversizedCount > 0 && (
        <p role="alert" className="rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 p-3 text-xs">
          {oversizedCount} panel(s) do not fit the stock sheet. Resolve oversized parts in Optimiser before issuing a customer quote. Internal estimates remain available.
        </p>
      )}
      {mixedClients && (
        <p role="alert" className="rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 p-3 text-xs">
          Included projects have different client details. Choose projects belonging to the same customer before exporting.
        </p>
      )}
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Editable Rates Column */}
        <div className="lg:col-span-5 space-y-4 no-print">
          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
            <h3 className="text-xs font-semibold text-zinc-500">Workshop & Studio Settings</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <div className="col-span-2">
                <label className="block text-[11px] text-zinc-500 mb-1">Business Name</label>
                <input
                  type="text"
                  value={c.businessName}
                  onChange={(e) => onUpdateCosting({ businessName: e.target.value })}
                  className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Markup (%)</label>
                <NumberInput
                  value={c.markupPercent}
                  min={0}
                  max={500}
                  decimals={1}
                  onChange={(v) => onUpdateCosting({ markupPercent: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div className="flex items-end">
                <label className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 flex items-center justify-between text-xs cursor-pointer">
                  <span>Include {c.vatPercent}% VAT</span>
                  <input
                    type="checkbox"
                    checked={c.includeVat}
                    onChange={(e) => onUpdateCosting({ includeVat: e.target.checked })}
                    className="accent-[#F36C0B]"
                  />
                </label>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
            <h3 className="text-xs font-semibold text-zinc-500">Board & Edging Rates (R)</h3>
            <div className="grid grid-cols-2 gap-2.5">
              {distinctThicknesses.map((t) => (
                <div key={t}>
                  <label className="block text-[11px] text-zinc-500 mb-1">
                    {t}mm Sheet (R/sheet)
                  </label>
                  <NumberInput
                    value={c.sheetPricesByThickness[t] ?? 960}
                    min={0}
                    max={50000}
                    decimals={2}
                    onChange={(v) =>
                      onUpdateCosting({
                        sheetPricesByThickness: {
                          ...c.sheetPricesByThickness,
                          [t]: v,
                        },
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                  />
                </div>
              ))}
              {distinctEdgingT.map((et) => (
                <div key={et}>
                  <label className="block text-[11px] text-zinc-500 mb-1">
                    {et}mm Edging (R/m)
                  </label>
                  <NumberInput
                    value={
                      c.edgingPricePerMetre[et] ??
                      c.edgingPricePerMetre[Math.round(et)] ??
                      (et <= 0.5 ? 8 : 18)
                    }
                    min={0}
                    max={5000}
                    decimals={2}
                    onChange={(v) =>
                      onUpdateCosting({
                        edgingPricePerMetre: {
                          ...c.edgingPricePerMetre,
                          [et]: v,
                        },
                      })
                    }
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                  />
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 space-y-3">
            <h3 className="text-xs font-semibold text-zinc-500">Hardware & Labour (R)</h3>
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Hinge (R/ea)</label>
                <NumberInput
                  value={c.hingePrice}
                  min={0}
                  max={50000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ hingePrice: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Runner (R/pair)</label>
                <NumberInput
                  value={c.runnerPricePerPair}
                  min={0}
                  max={50000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ runnerPricePerPair: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Handle (R/ea)</label>
                <NumberInput
                  value={c.handlePrice}
                  min={0}
                  max={50000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ handlePrice: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Hanging Rail (R/m)</label>
                <NumberInput
                  value={c.hangingRailPricePerMetre}
                  min={0}
                  max={50000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ hangingRailPricePerMetre: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Alu Plinth (R/m)</label>
                <NumberInput
                  value={c.aluKickplatePricePerMetre}
                  min={0}
                  max={50000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ aluKickplatePricePerMetre: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Push Latch (R/ea)</label>
                <NumberInput
                  value={c.pushLatchPrice ?? 32}
                  min={0}
                  max={5000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ pushLatchPrice: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Plinth Timber (R/m)</label>
                <NumberInput
                  value={c.plinthTimberPricePerMetre ?? 45}
                  min={0}
                  max={5000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ plinthTimberPricePerMetre: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Cleat Timber (R/m)</label>
                <NumberInput
                  value={c.cleatTimberPricePerMetre ?? 38}
                  min={0}
                  max={5000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ cleatTimberPricePerMetre: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Levelling Foot (R/ea)</label>
                <NumberInput
                  value={c.levellingFootPrice ?? 18}
                  min={0}
                  max={5000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ levellingFootPrice: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Formica Top (R/m)</label>
                <NumberInput
                  value={c.formicaPricePerMetre ?? 1350}
                  min={0}
                  max={50000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ formicaPricePerMetre: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Granite Top (R/m²)</label>
                <NumberInput
                  value={c.granitePricePerSqm ?? 4200}
                  min={0}
                  max={100000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ granitePricePerSqm: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Quartz Top (R/m²)</label>
                <NumberInput
                  value={c.quartzPricePerSqm ?? 4850}
                  min={0}
                  max={100000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ quartzPricePerSqm: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Workshop Labour (R)</label>
                <NumberInput
                  value={c.labourAmount}
                  min={0}
                  max={1000000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ labourAmount: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 mb-1">Delivery & Install (R)</label>
                <NumberInput
                  value={c.deliveryAmount}
                  min={0}
                  max={1000000}
                  decimals={2}
                  onChange={(v) => onUpdateCosting({ deliveryAmount: v })}
                  className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Printable Quote Preview */}
        <div className="lg:col-span-7 rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] overflow-hidden shadow-sm">
          <div className="bg-[#082D5B] text-white px-6 py-5 flex items-start justify-between gap-4 border-b-4 border-[#F36C0B]">
            <div className="flex items-start gap-3.5">
              {company?.logoDataUrl && (
                <img
                  src={company.logoDataUrl}
                  alt={company.organisationName || c.businessName}
                  className="w-12 h-12 rounded-xl object-contain bg-white p-1 shrink-0"
                />
              )}
              <div>
                <div className="text-xs text-[#F36C0B] font-semibold">
                  {company?.organisationName || c.businessName}
                </div>
                <h3 className="text-xl font-bold mt-0.5">Internal costing preview</h3>
                <div className="text-xs text-slate-300 mt-1">
                  {includedProjects.map((p) => p.name).join(' + ')} · Client:{' '}
                  {project.clientName || 'N/A'}
                  {project.clientPhone ? ` · ${project.clientPhone}` : ''}
                  {project.projectLocation ? ` · ${project.projectLocation}` : ''}
                </div>
                {(company?.phone || company?.email || company?.details) && (
                  <div className="text-[11px] text-slate-300 mt-1">
                    {[company.phone, company.email, company.details].filter(Boolean).join(' · ')}
                  </div>
                )}
              </div>
            </div>
            <div className="text-right text-xs text-slate-200 font-mono shrink-0">
              <div>{new Date().toLocaleDateString('en-ZA')}</div>
              <div className="text-slate-300 mt-0.5">Valid {c.quoteValidityDays} days</div>
            </div>
          </div>

          <div className="p-6 space-y-4">
            {project.notes && (
              <p className="text-xs text-zinc-600 dark:text-zinc-400 border-b border-zinc-100 dark:border-zinc-800 pb-3">
                {project.notes}
              </p>
            )}

            {includedRunEntries.length > 0 && (
              <div className="rounded-xl bg-zinc-50 dark:bg-zinc-800/50 border border-zinc-100 dark:border-zinc-800 px-3.5 py-2.5 space-y-1">
                <div className="text-[11px] font-semibold text-zinc-500">
                  Included Units &amp; Rooms
                </div>
                {includedRunEntries.map(({ proj, run }) => (
                  <div
                    key={`${proj.id}_${run.id}`}
                    className="text-xs text-zinc-700 dark:text-zinc-300 flex items-center justify-between gap-2"
                  >
                    <span>
                      {includedProjects.length > 1 ? `[${proj.name}] ` : ''}
                      {run.name}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500">
                      {run.cabinets.length} unit(s) ·{' '}
                      {formatDimsPair(run.wallWidth, run.wallHeight, unit)}
                    </span>
                  </div>
                ))}
              </div>
            )}

            <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-sm">
              <div className="py-2.5 flex justify-between">
                <div>
                  <div className="font-medium">Boards & Melamine Sheets</div>
                  <div className="text-xs text-zinc-500">
                    {totals.sheetCount} sheets ({formatDimsPair(project.sheetSettings.sheetLength, project.sheetSettings.sheetWidth, unit)})
                  </div>
                </div>
                <span className="font-mono tabular-nums font-medium">
                  {formatZAR(totals.boardCost)}
                </span>
              </div>

              <div className="py-2.5 flex justify-between">
                <div>
                  <div className="font-medium">ABS / PVC Edge Banding</div>
                  <div className="text-xs text-zinc-500">
                    {report.edgingSummary
                      .reduce((a, e) => a + e.withWasteMetres, 0)
                      .toFixed(1)}{' '}
                    m total (incl. waste)
                  </div>
                </div>
                <span className="font-mono tabular-nums font-medium">
                  {formatZAR(totals.edgingCost)}
                </span>
              </div>

              {report.worktops.length > 0 && (
                <div className="py-2.5 flex justify-between">
                  <div>
                    <div className="font-medium">Countertops &amp; Stone Worktops</div>
                    <div className="text-xs text-zinc-500">
                      {Array.from(new Set(report.worktops.map((w) => w.patternName))).join(', ')} (
                      {report.worktops.length} piece{report.worktops.length === 1 ? '' : 's'})
                    </div>
                  </div>
                  <span className="font-mono tabular-nums font-medium">
                    {formatZAR(totals.worktopCost ?? 0)}
                  </span>
                </div>
              )}

              <div className="py-2.5 flex justify-between">
                <div>
                  <div className="font-medium">Hardware, Timber Framing, Hinges, Runners &amp; Handles</div>
                  <div className="text-xs text-zinc-500">
                    {report.hardware.hinges.reduce((a, h) => a + h.qty, 0)} hinges ·{' '}
                    {report.hardware.runners.reduce((a, r) => a + r.pairs, 0)} runner pairs ·{' '}
                    {report.hardware.handles.reduce((a, h) => a + h.qty, 0)} handles
                    {report.hardware.pushLatches > 0
                      ? ` · ${report.hardware.pushLatches} push latches`
                      : ''}
                    {(report.hardware.levellingFeet ?? 0) > 0
                      ? ` · ${report.hardware.levellingFeet} feet`
                      : ''}
                    {report.timberSummary.length > 0
                      ? ` · ${report.timberSummary.reduce((a, t) => a + t.linearMetres, 0).toFixed(1)}m timber`
                      : ''}
                    {report.hardware.hangingRailMetres > 0
                      ? ` · ${report.hardware.hangingRailMetres.toFixed(1)}m rail`
                      : ''}
                    {report.hardware.aluKickplateMetres > 0
                      ? ` · ${report.hardware.aluKickplateMetres.toFixed(1)}m alu plinth`
                      : ''}
                  </div>
                </div>
                <span className="font-mono tabular-nums font-medium">
                  {formatZAR(totals.hardwareCost)}
                </span>
              </div>

              <div className="py-2.5 flex justify-between">
                <div>
                  <div className="font-medium">Fabrication Labour & Installation</div>
                </div>
                <span className="font-mono tabular-nums font-medium">
                  {formatZAR(totals.labourAndDelivery)}
                </span>
              </div>

              <div className="py-2.5 flex justify-between">
                <span className="text-zinc-600 dark:text-zinc-400">
                  Margin ({c.markupPercent}%)
                </span>
                <span className="font-mono tabular-nums">{formatZAR(totals.markupAmount)}</span>
              </div>
            </div>

            <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 space-y-1.5 text-sm">
              <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                <span>Subtotal (Excl. VAT)</span>
                <span className="font-mono tabular-nums">{formatZAR(totals.beforeVat)}</span>
              </div>
              {c.includeVat && (
                <div className="flex justify-between text-zinc-600 dark:text-zinc-400">
                  <span>VAT ({c.vatPercent}%)</span>
                  <span className="font-mono tabular-nums">{formatZAR(totals.vatAmount)}</span>
                </div>
              )}
              <div className="pt-2 flex items-center justify-between text-lg font-bold text-[#082D5B] dark:text-white">
                <span>Total Quoted</span>
                <span className="font-mono tabular-nums text-[#F36C0B]">
                  {formatZAR(totals.grandTotal)}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
