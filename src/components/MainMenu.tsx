import React, { useState } from 'react';
import {
  Bell,
  Building2,
  Crown,
  FolderOpen,
  LayoutTemplate,
  LogOut,
  MapPin,
  Plus,
  Settings,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { buildColorLookupMap } from '../data/pgBisonColors';
import { AuthUser, MelamineColor, Project } from '../types';
import { BrandLogo } from './BrandLogo';

export type MenuTemplateId = 'wardrobe_4door' | 'kitchen_base_wall' | 'blank_wall';

interface MainMenuProps {
  user: AuthUser;
  projects: Project[];
  colors: MelamineColor[];
  onOpenProject: (project: Project) => void;
  onDeleteProject: (projectId: string) => void;
  onStartNewProject: (initialTemplate?: MenuTemplateId) => void;
  onOpenSettings: () => void;
  onOpenSubscription: (
    tab?: 'plans' | 'team' | 'device' | 'invoices' | 'notifications',
  ) => void;
  onLogout: () => void;
}

const TEMPLATES: {
  id: MenuTemplateId;
  title: string;
  subtitle: string;
  specs: string;
}[] = [
  {
    id: 'kitchen_base_wall',
    title: 'Kitchen Base + Top Cupboards',
    subtitle: 'Drawer bank, sink box, base unit, tall pantry & 3 wall cupboards',
    specs: '3200 × 2480 mm · Formica / Stone top ready',
  },
  {
    id: 'wardrobe_4door',
    title: '4-Door Built-In Wardrobe',
    subtitle: '2 paired bedroom carcasses with side fillers & top bulkhead',
    specs: '2290 × 2400 mm · White interior + Preferred exterior',
  },
  {
    id: 'blank_wall',
    title: 'Blank Custom Room Run',
    subtitle: 'Start from a clean floor wall with a white base unit',
    specs: '3000 × 2450 mm · Fully customisable',
  },
];

export const MainMenu: React.FC<MainMenuProps> = ({
  user,
  projects,
  colors,
  onOpenProject,
  onDeleteProject,
  onStartNewProject,
  onOpenSettings,
  onOpenSubscription,
  onLogout,
}) => {
  const [section, setSection] = useState<'saved' | 'templates'>('saved');
  const colorMap = buildColorLookupMap(colors);
  const sub = user.subscription;
  const isSubscribed =
    sub.plan !== 'free' && (sub.status === 'active' || sub.status === 'grace_period');
  const freeRemaining = Math.max(0, sub.freeProjectLimit - projects.length);

  return (
    <div className="min-h-dvh w-screen bg-[#F5F7FA] dark:bg-[#0B1320] text-[#172B45] dark:text-slate-100 flex flex-col safe-x safe-bottom">
      <div className="shrink-0 bg-[#082D5B] safe-top" />
      {/* Top Bar */}
      <header className="h-16 px-4 sm:px-8 border-b border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <BrandLogo variant="compact" />
          <div className="hidden md:block h-6 w-px bg-[#E2E8F0] dark:bg-[#1E2E47] shrink-0" />
          <div className="hidden md:flex items-center gap-2 min-w-0">
            {user.company.logoDataUrl ? (
              <img
                src={user.company.logoDataUrl}
                alt={user.company.organisationName}
                className="w-7 h-7 rounded-md object-contain border border-[#E2E8F0] dark:border-[#1E2E47] bg-white shrink-0"
              />
            ) : null}
            <div className="text-xs text-[#64748B] dark:text-slate-400 truncate">
              {user.company.organisationName || user.fullName} ·{' '}
              {user.activeDevice?.deviceName ?? 'Registered Device'}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {(user.accountType === 'company' || user.role === 'company_admin') && (
            <button
              type="button"
              onClick={() => onOpenSubscription('team')}
              className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#0F1828] hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] text-xs font-semibold cursor-pointer whitespace-nowrap"
            >
              <Building2 className="w-3.5 h-3.5 text-[#F36C0B]" />
              <span>Team &amp; Seats</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => onOpenSubscription('device')}
            className="hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#0F1828] hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] text-xs font-medium cursor-pointer whitespace-nowrap"
            title="Device Security & Transfers"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#0756A5]" />
            <span>Device</span>
          </button>

          <button
            type="button"
            onClick={() => onOpenSubscription('notifications')}
            className="h-9 w-9 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#0F1828] hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] flex items-center justify-center cursor-pointer"
            title="Notifications"
          >
            <Bell className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => onOpenSubscription('plans')}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border text-xs font-semibold cursor-pointer whitespace-nowrap ${
              sub.status === 'grace_period' || sub.status === 'expired'
                ? 'border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                : isSubscribed
                  ? 'border-[#0756A5]/40 bg-[#0756A5]/10 text-[#082D5B] dark:text-sky-200'
                  : 'border-[#F36C0B]/40 bg-[#F36C0B]/10 text-[#082D5B] dark:text-orange-200'
            }`}
          >
            <Crown className="w-3.5 h-3.5 text-[#F36C0B]" />
            <span>
              {sub.status === 'grace_period'
                ? 'Grace Period'
                : sub.status === 'expired'
                  ? 'Expired (Renew)'
                  : isSubscribed
                    ? `${sub.plan === 'annual' ? 'Annual' : 'Monthly'} Pro`
                    : `Free Trial (${freeRemaining} left)`}
            </span>
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 h-9 px-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#0F1828] hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] text-xs font-medium cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto p-4 sm:p-8 max-w-5xl w-full mx-auto space-y-6">
        {/* Primary 4 Menu Tiles: New Project, Saved Projects, Templates, Settings */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <button
            type="button"
            onClick={() => onStartNewProject()}
            className="p-5 rounded-2xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-left flex flex-col justify-between gap-4 border-b-4 border-[#F36C0B] shadow-sm cursor-pointer transition-colors"
          >
            <div className="w-10 h-10 rounded-xl bg-[#F36C0B] text-white flex items-center justify-center">
              <Plus className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold">New Project</div>
              <div className="text-xs text-slate-200 mt-0.5">
                Set client, site location &amp; default board colour
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSection('saved')}
            className={`p-5 rounded-2xl border text-left flex flex-col justify-between gap-4 cursor-pointer transition-colors ${
              section === 'saved'
                ? 'border-[#082D5B] dark:border-[#F36C0B] bg-white dark:bg-[#111C2E] shadow-sm'
                : 'border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] hover:border-[#0756A5]'
            }`}
          >
            <div className="w-10 h-10 rounded-xl bg-[#082D5B]/8 dark:bg-[#1A2942] text-[#082D5B] dark:text-sky-300 flex items-center justify-center">
              <FolderOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#172B45] dark:text-white">
                Saved Projects ({projects.length})
              </div>
              <div className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                Open, edit &amp; export saved client jobs
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => setSection('templates')}
            className={`p-5 rounded-2xl border text-left flex flex-col justify-between gap-4 cursor-pointer transition-colors ${
              section === 'templates'
                ? 'border-[#082D5B] dark:border-[#F36C0B] bg-white dark:bg-[#111C2E] shadow-sm'
                : 'border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] hover:border-[#0756A5]'
            }`}
          >
            <div className="w-10 h-10 rounded-xl bg-[#082D5B]/8 dark:bg-[#1A2942] text-[#082D5B] dark:text-sky-300 flex items-center justify-center">
              <LayoutTemplate className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#172B45] dark:text-white">
                Templates ({TEMPLATES.length})
              </div>
              <div className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                Start fast from Kitchen or Wardrobe layouts
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={onOpenSettings}
            className="p-5 rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] hover:border-[#0756A5] text-left flex flex-col justify-between gap-4 cursor-pointer transition-colors"
          >
            <div className="w-10 h-10 rounded-xl bg-[#082D5B]/8 dark:bg-[#1A2942] text-[#082D5B] dark:text-sky-300 flex items-center justify-center">
              <Settings className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-[#172B45] dark:text-white">Settings</div>
              <div className="text-xs text-[#64748B] dark:text-slate-400 mt-0.5">
                Company logo, contact details &amp; colour palettes
              </div>
            </div>
          </button>
        </div>

        {/* Subscription Gate Banner for Trial Users */}
        {!isSubscribed && projects.length >= sub.freeProjectLimit && (
          <div className="rounded-2xl border border-[#F36C0B]/40 bg-[#F36C0B]/10 p-4 flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-sm font-semibold text-[#082D5B] dark:text-white">
                Free evaluation limit reached ({projects.length} / {sub.freeProjectLimit} saved project)
              </div>
              <div className="text-xs text-[#64748B] dark:text-slate-300">
                Subscribe Monthly or Annually to save unlimited projects and keep editing across multiple client jobs.
              </div>
            </div>
            <button
              type="button"
              onClick={() => onOpenSubscription('plans')}
              className="h-9 px-4 rounded-xl bg-[#F36C0B] hover:bg-[#D95D04] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Upgrade Plan
            </button>
          </div>
        )}

        {/* Saved Projects View */}
        {section === 'saved' && (
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-[#082D5B] dark:text-white">
                Saved Projects
              </h2>
              <button
                type="button"
                onClick={() => onStartNewProject()}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#F36C0B] hover:underline cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create New Project</span>
              </button>
            </div>

            {projects.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-10 text-center space-y-3">
                <div className="text-sm font-semibold text-[#082D5B] dark:text-white">
                  No saved projects yet
                </div>
                <p className="text-xs text-[#64748B] dark:text-slate-400 max-w-md mx-auto">
                  Create your first project for free. Enter client details, location, and preferred board colour—carcasses automatically stay White with matching outside edging.
                </p>
                <button
                  type="button"
                  onClick={() => onStartNewProject('kitchen_base_wall')}
                  className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl bg-[#F36C0B] hover:bg-[#D95D04] text-white text-xs font-semibold cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Start Your First Free Project</span>
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {projects.map((p) => {
                  const prefCol = colorMap.get(p.preferredBoardColorId || 'pgb-white');
                  return (
                    <div
                      key={p.id}
                      className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-4 flex flex-col justify-between gap-3 hover:border-[#0756A5] transition-colors"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#172B45] dark:text-white truncate">
                            {p.name}
                          </h3>
                          {prefCol && (
                            <span
                              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded border border-[#E2E8F0] dark:border-[#1E2E47] text-[10px] font-mono text-[#64748B] dark:text-slate-300 shrink-0"
                              title={`Outside colour: ${prefCol.name}`}
                            >
                              <span
                                className="w-2.5 h-2.5 rounded-xs border border-black/15"
                                style={{ backgroundColor: prefCol.hex }}
                              />
                              <span>{prefCol.name}</span>
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#64748B] dark:text-slate-400">
                          <span className="inline-flex items-center gap-1">
                            <UserCheck className="w-3.5 h-3.5" />
                            <span>{p.clientName || 'No client'}</span>
                          </span>
                          {p.projectLocation && (
                            <span className="inline-flex items-center gap-1">
                              <MapPin className="w-3.5 h-3.5" />
                              <span>{p.projectLocation}</span>
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-[#64748B]">
                          {p.runs.length} room run(s) ·{' '}
                          {p.runs.reduce((a, r) => a + r.cabinets.length, 0)} unit(s) · Updated{' '}
                          {new Date(p.updatedAt).toLocaleDateString('en-ZA')}
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-2 border-t border-[#E2E8F0] dark:border-[#1E2E47]">
                        <button
                          type="button"
                          onClick={() => onOpenProject(p)}
                          className="flex-1 h-9 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold transition-colors cursor-pointer"
                        >
                          Open in Designer
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteProject(p.id)}
                          className="h-9 w-9 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] text-[#64748B] hover:text-red-600 hover:border-red-300 flex items-center justify-center cursor-pointer"
                          title="Delete saved project"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Templates Gallery */}
        {section === 'templates' && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-[#082D5B] dark:text-white">
              Starter Templates
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
              {TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => onStartNewProject(tpl.id)}
                  className="p-4 rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] hover:border-[#0756A5] text-left flex flex-col justify-between gap-3 cursor-pointer transition-colors"
                >
                  <div className="space-y-1">
                    <div className="text-sm font-bold text-[#172B45] dark:text-white">
                      {tpl.title}
                    </div>
                    <p className="text-xs text-[#64748B] dark:text-slate-400">
                      {tpl.subtitle}
                    </p>
                  </div>
                  <div className="flex items-center justify-between pt-2 border-t border-[#E2E8F0] dark:border-[#1E2E47]">
                    <span className="text-[11px] font-mono text-[#64748B]">{tpl.specs}</span>
                    <span className="text-xs font-semibold text-[#F36C0B]">Use →</span>
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}
      </main>
    </div>
  );
};
