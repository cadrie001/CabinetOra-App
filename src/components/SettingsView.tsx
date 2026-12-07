import React, { useEffect, useRef, useState } from 'react';
import { Building2, Check, LifeBuoy, Moon, Palette, Ruler, Scissors, Sun, Trash2, Upload, Wrench } from 'lucide-react';
import {
  CompanyProfile,
  CostingSettings,
  DisplayUnit,
  MelamineColor,
  Project,
  SheetSettings,
} from '../types';
import { formatDim } from '../utils/units';
import { DimensionInput, NumberInput } from './DimensionInput';

interface SettingsViewProps {
  unit: DisplayUnit;
  onChangeUnit: (u: DisplayUnit) => void;
  theme: 'light' | 'dark';
  onChangeTheme: (t: 'light' | 'dark') => void;
  project: Project;
  colors: MelamineColor[];
  onUpdateSheetSettings: (patch: Partial<SheetSettings>) => void;
  onUpdateCosting: (patch: Partial<CostingSettings>) => void;
  onOpenColorModal: () => void;
  company?: CompanyProfile;
  onSaveCompany?: (patch: Partial<CompanyProfile>) => Promise<void> | void;
  onUpdatePalettes?: (nextColors: MelamineColor[]) => void;
  onOpenSupport?: () => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  unit,
  onChangeUnit,
  theme,
  onChangeTheme,
  project,
  colors,
  onUpdateSheetSettings,
  onUpdateCosting,
  onOpenColorModal,
  company,
  onSaveCompany,
  onUpdatePalettes,
  onOpenSupport,
}) => {
  const s = project.sheetSettings;
  const c = project.costing;

  const [orgName, setOrgName] = useState(company?.organisationName ?? c.businessName ?? '');
  const [phone, setPhone] = useState(company?.phone ?? '');
  const [email, setEmail] = useState(company?.email ?? '');
  const [details, setDetails] = useState(company?.details ?? '');
  const [logoDataUrl, setLogoDataUrl] = useState<string | null>(company?.logoDataUrl ?? null);
  const [companySavedMsg, setCompanySavedMsg] = useState('');
  const [companyErrorMsg, setCompanyErrorMsg] = useState('');
  const [paletteStatus, setPaletteStatus] = useState('');
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const paletteInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (company) {
      setOrgName(company.organisationName);
      setPhone(company.phone);
      setEmail(company.email);
      setDetails(company.details);
      setLogoDataUrl(company.logoDataUrl);
    }
  }, [company]);

  const handleLogoFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      setCompanyErrorMsg('Logo image must be under 1.5 MB (PNG, JPEG, or WebP).');
      e.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result ?? '');
      setLogoDataUrl(result);
      setCompanyErrorMsg('');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveCompanyDetails = async () => {
    setCompanyErrorMsg('');
    setCompanySavedMsg('');
    try {
      if (orgName.trim()) {
        onUpdateCosting({ businessName: orgName.trim() });
      }
      if (onSaveCompany) {
        await onSaveCompany({
          organisationName: orgName.trim(),
          phone: phone.trim(),
          email: email.trim(),
          details: details.trim(),
          logoDataUrl,
        });
      }
      setCompanySavedMsg('Organisation branding saved — all PDF & Excel exports updated.');
      setTimeout(() => setCompanySavedMsg(''), 3500);
    } catch (err) {
      setCompanyErrorMsg(err instanceof Error ? err.message : 'Failed to save organisation details.');
    }
  };

  const handleImportPaletteFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as MelamineColor[];
        if (Array.isArray(parsed) && parsed.length > 0 && parsed[0].id && parsed[0].hex) {
          const existingIds = new Set(colors.map((col) => col.id));
          const merged = [
            ...colors,
            ...parsed.filter((col) => col.id && col.hex && !existingIds.has(col.id)),
          ];
          onUpdatePalettes?.(merged);
          setPaletteStatus(`Imported ${merged.length - colors.length} new swatch(es) (${merged.length} total).`);
        } else {
          setPaletteStatus('Invalid palette JSON. Expected array of { id, name, code, hex, ... }.');
        }
      } catch {
        setPaletteStatus('Could not parse JSON palette file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="h-full overflow-y-auto p-4 sm:p-6 pb-24 max-w-4xl mx-auto space-y-5">
      <div>
        <h2 className="text-lg font-bold text-[#082D5B] dark:text-white">
          Settings &amp; Company Branding
        </h2>
        <p className="text-xs text-[#64748B] dark:text-slate-400">
          Configure organisation details &amp; logo for all exports, import colour palettes, units, and board defaults.
        </p>
      </div>

      {/* Organisation Branding & Logo (Included on all PDF/Excel Exports) */}
      <section className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#082D5B] text-white flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4 text-[#F36C0B]" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#172B45] dark:text-white">
                Organisation Name, Logo &amp; Contact Details
              </h3>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Automatically printed on every exported Quotation, Cutting List PDF, 2D Technical Drawing &amp; Excel workbook.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleSaveCompanyDetails}
            className="inline-flex items-center gap-1.5 min-h-[38px] px-4 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold border-b-2 border-[#F36C0B] cursor-pointer"
          >
            <Check className="w-3.5 h-3.5 text-[#F36C0B]" />
            <span>Save Company Details</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-start">
          <div className="sm:col-span-4 space-y-2">
            <label className="block text-[11px] font-medium text-zinc-500">
              Company Logo (PNG / JPG / WebP)
            </label>
            <div className="rounded-xl border border-dashed border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800/60 p-3 flex flex-col items-center justify-center gap-2 text-center min-h-[120px]">
              {logoDataUrl ? (
                <>
                  <img
                    src={logoDataUrl}
                    alt="Company logo"
                    className="max-h-20 max-w-full object-contain rounded"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      className="text-[11px] text-[#0756A5] dark:text-sky-400 font-semibold hover:underline cursor-pointer"
                    >
                      Change
                    </button>
                    <button
                      type="button"
                      onClick={() => setLogoDataUrl(null)}
                      className="inline-flex items-center gap-1 text-[11px] text-rose-600 hover:underline cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                      <span>Remove</span>
                    </button>
                  </div>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => logoInputRef.current?.click()}
                  className="inline-flex flex-col items-center gap-1.5 text-xs text-[#64748B] hover:text-[#082D5B] dark:hover:text-white cursor-pointer"
                >
                  <Upload className="w-5 h-5 text-[#F36C0B]" />
                  <span>Upload Logo</span>
                  <span className="text-[10px] text-[#64748B]">Max 1.5 MB</span>
                </button>
              )}
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleLogoFile}
                className="hidden"
              />
            </div>
          </div>

          <div className="sm:col-span-8 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Organisation / Studio Name
              </label>
              <input
                type="text"
                value={orgName}
                onChange={(e) => setOrgName(e.target.value)}
                placeholder="e.g. Khumalo Bespoke Joinery (Pty) Ltd"
                className="w-full min-h-[38px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Phone Number
              </label>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+27 82 000 0000"
                className="w-full min-h-[38px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Email Address
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="quotes@yourjoinery.co.za"
                className="w-full min-h-[38px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[11px] font-medium text-zinc-500 mb-1">
                Workshop Address, VAT No. &amp; Registration Details
              </label>
              <input
                type="text"
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Unit 4, Industrial Park, Johannesburg · VAT 4000123456"
                className="w-full min-h-[38px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
              />
            </div>
          </div>
        </div>

        {companySavedMsg && (
          <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-700 dark:text-emerald-300">
            {companySavedMsg}
          </div>
        )}
        {companyErrorMsg && (
          <div className="px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900 text-xs text-rose-700 dark:text-rose-300">
            {companyErrorMsg}
          </div>
        )}
      </section>

      {/* Measurement Units (mm or m) */}
      <section className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-4 sm:p-5 space-y-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#0756A5]/10 text-[#0756A5] dark:text-sky-300 flex items-center justify-center shrink-0">
              <Ruler className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#172B45] dark:text-white">
                Measurement Units
              </h3>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Switch between Millimetres (mm) and Metres (m) across all editable dimensions, 2D drawings, and cut lists.
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onChangeUnit('mm')}
            className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
              unit === 'mm'
                ? 'border-[#F36C0B] bg-[#F36C0B]/8'
                : 'border-[#E2E8F0] dark:border-[#1E2E47] hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-[#172B45] dark:text-white">
                Millimetres (mm)
              </span>
              <span
                className={`text-[11px] font-mono px-2 py-0.5 rounded-md ${
                  unit === 'mm'
                    ? 'bg-[#F36C0B] text-white'
                    : 'bg-[#F5F7FA] dark:bg-[#0B1320] text-[#64748B]'
                }`}
              >
                {unit === 'mm' ? 'Active' : 'Select'}
              </span>
            </div>
            <div className="mt-1.5 text-xs text-[#64748B] dark:text-slate-400 font-mono">
              e.g. Wall 2480 mm · Cabinet 900×720×560 mm
            </div>
          </button>

          <button
            type="button"
            onClick={() => onChangeUnit('m')}
            className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
              unit === 'm'
                ? 'border-[#F36C0B] bg-[#F36C0B]/8'
                : 'border-[#E2E8F0] dark:border-[#1E2E47] hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942]'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-[#172B45] dark:text-white">
                Metres (m)
              </span>
              <span
                className={`text-[11px] font-mono px-2 py-0.5 rounded-md ${
                  unit === 'm'
                    ? 'bg-[#F36C0B] text-white'
                    : 'bg-[#F5F7FA] dark:bg-[#0B1320] text-[#64748B]'
                }`}
              >
                {unit === 'm' ? 'Active' : 'Select'}
              </span>
            </div>
            <div className="mt-1.5 text-xs text-[#64748B] dark:text-slate-400 font-mono">
              e.g. Wall 2.48 m · Cabinet 0.9×0.72×0.56 m
            </div>
          </button>
        </div>

        <p className="text-[11px] text-[#64748B] dark:text-slate-400">
          All internal CAD geometry stays exact in millimetres so switching between <span className="font-mono">mm</span> and <span className="font-mono">m</span> preserves exact cut sizes without rounding loss.
        </p>
      </section>

      {/* Appearance & Colour Library */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <section className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#172B45] dark:text-white">
            Appearance Theme
          </h3>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => onChangeTheme('light')}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ${
                theme === 'light'
                  ? 'bg-[#082D5B] text-white border-[#082D5B]'
                  : 'border-[#E2E8F0] dark:border-[#1E2E47] text-[#64748B] dark:text-slate-300'
              }`}
            >
              <Sun className="w-4 h-4" />
              <span>Light Studio</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTheme('dark')}
              className={`min-h-[44px] px-3 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer ${
                theme === 'dark'
                  ? 'bg-[#082D5B] text-white border-[#F36C0B]'
                  : 'border-[#E2E8F0] dark:border-[#1E2E47] text-[#64748B] dark:text-slate-300'
              }`}
            >
              <Moon className="w-4 h-4" />
              <span>Dark Workshop</span>
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-4 sm:p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-[#172B45] dark:text-white">
              Colour Palette &amp; Swatch Library
            </h3>
            <span className="text-xs font-mono text-[#64748B]">{colors.length} colours</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={onOpenColorModal}
              className="min-h-[42px] px-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] hover:border-[#0756A5] text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Palette className="w-4 h-4 text-[#F36C0B]" />
              <span>Browse &amp; Edit Swatches</span>
            </button>
            <button
              type="button"
              onClick={() => paletteInputRef.current?.click()}
              className="min-h-[42px] px-3 rounded-xl bg-[#0756A5]/10 border border-[#0756A5]/30 text-[#082D5B] dark:text-sky-300 hover:bg-[#0756A5]/20 text-xs font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Upload className="w-4 h-4" />
              <span>Import Palette JSON</span>
            </button>
            <input
              ref={paletteInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleImportPaletteFile}
              className="hidden"
            />
          </div>
          {paletteStatus && (
            <p className="text-[11px] text-emerald-700 dark:text-emerald-300">{paletteStatus}</p>
          )}
        </section>
      </div>

      {/* Board Sheet & Kerf Settings */}
      <section className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-4 sm:p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Scissors className="w-4 h-4 text-[#F36C0B]" />
            <h3 className="text-sm font-semibold text-[#172B45] dark:text-white">
              Board Sheet &amp; Cutting Defaults
            </h3>
          </div>
          <button
            type="button"
            onClick={() =>
              onUpdateSheetSettings({
                sheetLength: 2750,
                sheetWidth: 1830,
                sawKerf: 4,
                trimMargin: 10,
                edgingWastePercent: 10,
              })
            }
            className="text-xs font-semibold text-[#0756A5] dark:text-sky-400 hover:underline cursor-pointer"
          >
            Reset Standard ({formatDim(2750, unit)} × {formatDim(1830, unit)})
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Sheet Length ({unit})
            </label>
            <DimensionInput
              valueMm={s.sheetLength}
              unit={unit}
              minMm={500}
              maxMm={6000}
              onChangeMm={(v) => onUpdateSheetSettings({ sheetLength: v })}
              className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Sheet Width ({unit})
            </label>
            <DimensionInput
              valueMm={s.sheetWidth}
              unit={unit}
              minMm={300}
              maxMm={4000}
              onChangeMm={(v) => onUpdateSheetSettings({ sheetWidth: v })}
              className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Saw Kerf ({unit})
            </label>
            <DimensionInput
              valueMm={s.sawKerf}
              unit={unit}
              minMm={0}
              maxMm={25}
              onChangeMm={(v) => onUpdateSheetSettings({ sawKerf: v })}
              className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Edge Trim ({unit})
            </label>
            <DimensionInput
              valueMm={s.trimMargin}
              unit={unit}
              minMm={0}
              maxMm={100}
              onChangeMm={(v) => onUpdateSheetSettings({ trimMargin: v })}
              className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Edging Waste (%)
            </label>
            <NumberInput
              value={s.edgingWastePercent}
              min={0}
              max={100}
              decimals={1}
              onChange={(v) => onUpdateSheetSettings({ edgingWastePercent: v })}
              className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
            />
          </div>
        </div>
      </section>

      {/* Studio & Quote Defaults */}
      <section className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center gap-2">
          <Wrench className="w-4 h-4 text-teal-600" />
          <h3 className="text-sm font-semibold text-zinc-900 dark:text-zinc-100">
            Workshop &amp; Quote Defaults
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Workshop / Business Name
            </label>
            <input
              type="text"
              value={c.businessName}
              onChange={(e) => onUpdateCosting({ businessName: e.target.value })}
              className="w-full min-h-[40px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Default Markup (%)
            </label>
            <NumberInput
              value={c.markupPercent}
              min={0}
              max={500}
              decimals={1}
              onChange={(v) => onUpdateCosting({ markupPercent: v })}
              className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              Quote Validity (days)
            </label>
            <NumberInput
              value={c.quoteValidityDays}
              min={1}
              max={365}
              decimals={0}
              onChange={(v) => onUpdateCosting({ quoteValidityDays: Math.round(v) })}
              className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
            />
          </div>
          <div>
            <label className="block text-[11px] font-medium text-zinc-500 mb-1">
              VAT Rate (%)
            </label>
            <NumberInput
              value={c.vatPercent}
              min={0}
              max={50}
              decimals={1}
              onChange={(v) => onUpdateCosting({ vatPercent: v })}
              className="w-full min-h-[40px] px-2.5 rounded-xl border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-mono tabular-nums"
            />
          </div>
          <div className="flex items-end sm:col-span-2">
            <label className="w-full min-h-[40px] px-3 rounded-xl border border-zinc-200 dark:border-zinc-700 flex items-center justify-between text-xs cursor-pointer">
              <span>Include VAT on Client Quotes</span>
              <input
                type="checkbox"
                checked={c.includeVat}
                onChange={(e) => onUpdateCosting({ includeVat: e.target.checked })}
                className="accent-[#F36C0B] w-4 h-4"
              />
            </label>
          </div>
        </div>
      </section>

      {onOpenSupport && (
        <section className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#082D5B] text-white flex items-center justify-center shrink-0">
              <LifeBuoy className="w-4 h-4 text-[#F36C0B]" />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-[#172B45] dark:text-white">
                CABINETORA Customer Support
              </h3>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Chat with the CABINETORA AI assistant or escalate a ticket to a human support specialist.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenSupport}
            className="inline-flex items-center gap-1.5 min-h-[40px] px-4 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold border-b-2 border-[#F36C0B] cursor-pointer"
          >
            <LifeBuoy className="w-4 h-4 text-[#F36C0B]" />
            <span>CABINETORA Support</span>
          </button>
        </section>
      )}
    </div>
  );
};
