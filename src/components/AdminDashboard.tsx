import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import {
  BarChart3,
  Building2,
  Copy,
  CreditCard,
  KeyRound,
  LifeBuoy,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Smartphone,
  Users,
  X,
} from 'lucide-react';
import {
  ApiError,
  apiAdminCreateStaff,
  apiAdminGetAuditLogs,
  apiAdminGetOverview,
  apiAdminManualSubscription,
  apiAdminOverrideDeviceReset,
  apiAdminRevokeOwnDevice,
  apiAdminUpdateCompanySeats,
  apiAdminUpdatePricing,
  apiAdminUpdateUserStatus,
  apiDisableAdminTotp,
  apiEnableAdminTotp,
  apiRequestAdminStepUpMfa,
  apiSetupAdminTotp,
  apiVerifyAdminStepUpMfa,
  getAdminMfaToken,
} from '../services/api';
import {
  AuthUser,
  CompanySummary,
  DeviceChangeRecord,
  InvoiceRecord,
  NotificationRecord,
  PaymentRecord,
  RegisteredDeviceRecord,
  SecurityAuditLogRecord,
  SubscriptionPricingConfig,
} from '../types';
import { BrandLogo } from './BrandLogo';
import { SupportDashboard } from './SupportDashboard';

interface AdminDashboardProps {
  user: AuthUser;
  onLogout: () => void;
}

type AdminSection =
  | 'overview'
  | 'pricing'
  | 'users'
  | 'companies'
  | 'devices'
  | 'payments'
  | 'audit'
  | 'support';

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ user, onLogout }) => {
  const [section, setSection] = useState<AdminSection>('overview');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  // Overview data
  const [stats, setStats] = useState<{
    totalUsers: number;
    totalCompanies: number;
    activeSubscriptions: number;
    registeredDevices: number;
    openSupportTickets: number;
    escalatedToAdminTickets: number;
    totalRevenue: number;
    currency: string;
    criticalAlertsCount: number;
  } | null>(null);
  const [pricingDraft, setPricingDraft] = useState<SubscriptionPricingConfig | null>(null);
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [companies, setCompanies] = useState<CompanySummary[]>([]);
  const [devices, setDevices] = useState<RegisteredDeviceRecord[]>([]);
  const [deviceHistory, setDeviceHistory] = useState<DeviceChangeRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<SecurityAuditLogRecord[]>([]);

  // MFA step-up unlock & TOTP authenticator state
  const [mfaUnlocked, setMfaUnlocked] = useState(Boolean(getAdminMfaToken()));
  const [mfaPromptOpen, setMfaPromptOpen] = useState(false);
  const [mfaPromptIsTotp, setMfaPromptIsTotp] = useState(Boolean(user.totpEnabled));
  const [mfaPromptMessage, setMfaPromptMessage] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [sandboxMfaHint, setSandboxMfaHint] = useState<string | null>(null);

  const [totpEnabled, setTotpEnabled] = useState(Boolean(user.totpEnabled));
  const [totpModalOpen, setTotpModalOpen] = useState(false);
  const [totpSecret, setTotpSecret] = useState<string | null>(null);
  const [totpQrDataUrl, setTotpQrDataUrl] = useState<string | null>(null);
  const [totpCode, setTotpCode] = useState('');
  const [totpBusy, setTotpBusy] = useState(false);
  const [totpCopied, setTotpCopied] = useState(false);

  // Create staff form
  const [staffName, setStaffName] = useState('');
  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffRole, setStaffRole] = useState<'support_staff' | 'admin'>('support_staff');
  const [manualTarget, setManualTarget] = useState<{type:'user'|'company'; id:string; label:string; currentExpiry:string|null} | null>(null);
  const [manualPlan, setManualPlan] = useState<'monthly'|'annual'>('monthly');
  const [manualExpiry, setManualExpiry] = useState('');
  const [manualReason, setManualReason] = useState('');
  const [manualBusy, setManualBusy] = useState(false);
  const [manualError, setManualError] = useState<string|null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ov, aud] = await Promise.all([apiAdminGetOverview(), apiAdminGetAuditLogs()]);
      setStats(ov.stats);
      setPricingDraft(ov.pricing);
      setUsers(ov.users);
      setCompanies(ov.companies);
      setDevices(ov.devices);
      setDeviceHistory(ov.deviceHistory);
      setPayments(ov.payments);
      setInvoices(ov.invoices);
      setNotifications(ov.notifications);
      setAuditLogs(aud.auditLogs);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load admin console.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleRequestStepUp = async (forceEmail = false) => {
    setError(null);
    try {
      const res = await apiRequestAdminStepUpMfa(forceEmail);
      setMfaPromptIsTotp(Boolean(res.totpEnabled) && !forceEmail);
      setMfaPromptMessage(res.message);
      setSandboxMfaHint(res.sandboxMfaCode ?? null);
      setMfaPromptOpen(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not initiate MFA step-up.');
    }
  };

  const handleVerifyStepUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await apiVerifyAdminStepUpMfa(mfaCode.trim());
      setMfaUnlocked(true);
      setMfaPromptOpen(false);
      setMfaCode('');
      setStatusMsg('Sensitive admin actions unlocked via MFA for 5 minutes.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'MFA verification failed.');
    }
  };

  const handleSensitiveError = (err: unknown) => {
    if (err instanceof ApiError && err.code === 'MFA_STEPUP_REQUIRED') {
      setMfaUnlocked(false);
      void handleRequestStepUp();
    }
    setError(err instanceof ApiError ? err.message : 'Operation failed.');
  };

  const handleStartTotpEnrollment = async () => {
    setError(null);
    setTotpBusy(true);
    setTotpCopied(false);
    try {
      const res = await apiSetupAdminTotp();
      const qrDataUrl = await QRCode.toDataURL(res.otpauthUrl, {
        width: 200,
        margin: 1,
        color: { dark: '#082D5B', light: '#FFFFFF' },
      });
      setTotpSecret(res.secret);
      setTotpQrDataUrl(qrDataUrl);
      setTotpCode('');
      setTotpModalOpen(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not initialize authenticator setup.');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleOpenTotpModal = () => {
    setError(null);
    setTotpCopied(false);
    if (totpEnabled) {
      setTotpSecret(null);
      setTotpQrDataUrl(null);
      setTotpCode('');
      setTotpModalOpen(true);
    } else {
      void handleStartTotpEnrollment();
    }
  };

  const handleEnableTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    setTotpBusy(true);
    try {
      const res = await apiEnableAdminTotp(totpCode.trim());
      setTotpEnabled(Boolean(res.user.totpEnabled));
      setMfaUnlocked(Boolean(res.mfaToken));
      setTotpModalOpen(false);
      setTotpSecret(null);
      setTotpQrDataUrl(null);
      setTotpCode('');
      setStatusMsg('Authenticator App 2FA is now active for Administrator sign-in and sensitive actions.');
      void loadAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authenticator verification failed.');
    } finally {
      setTotpBusy(false);
    }
  };

  const handleDisableTotp = async () => {
    setError(null);
    setStatusMsg(null);
    setTotpBusy(true);
    try {
      const res = await apiDisableAdminTotp();
      setTotpEnabled(Boolean(res.user.totpEnabled));
      setTotpModalOpen(false);
      setTotpSecret(null);
      setTotpQrDataUrl(null);
      setStatusMsg('Authenticator App 2FA disabled. Email OTP MFA remains active.');
      void loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MFA_STEPUP_REQUIRED') {
        setTotpModalOpen(false);
      }
      handleSensitiveError(err);
    } finally {
      setTotpBusy(false);
    }
  };

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pricingDraft) return;
    setError(null);
    setStatusMsg(null);
    try {
      const res = await apiAdminUpdatePricing(pricingDraft);
      setPricingDraft(res.pricing);
      setStatusMsg('Pricing configuration saved cleanly.');
      void loadAll();
    } catch (err) {
      handleSensitiveError(err);
    }
  };

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setStatusMsg(null);
    try {
      await apiAdminCreateStaff({
        fullName: staffName.trim(),
        email: staffEmail.trim(),
        password: staffPassword,
        role: staffRole,
      });
      setStaffName('');
      setStaffEmail('');
      setStaffPassword('');
      setStatusMsg(`Created ${staffRole} account.`);
      void loadAll();
    } catch (err) {
      handleSensitiveError(err);
    }
  };

  const handleRevokeOwnDevice = async (deviceId: string) => {
    if (!window.confirm('Revoke this device and sign it out? Your other devices will remain signed in.')) return;
    setError(null);
    setStatusMsg(null);
    try {
      await apiAdminRevokeOwnDevice(deviceId);
      setStatusMsg('Device revoked. Other administrator devices remain signed in.');
      void loadAll();
    } catch (err) {
      handleSensitiveError(err);
    }
  };

  const handleOverrideDevice = async (userId: string) => {
    setError(null);
    setStatusMsg(null);
    try {
      await apiAdminOverrideDeviceReset(userId);
      setStatusMsg('Registered device reset by administrator override.');
      void loadAll();
    } catch (err) {
      handleSensitiveError(err);
    }
  };

  const handleUserStatus = async (
    userId: string,
    status: 'active' | 'suspended' | 'locked',
  ) => {
    setError(null);
    try {
      await apiAdminUpdateUserStatus(userId, status);
      setStatusMsg(`User status updated to ${status}.`);
      void loadAll();
    } catch (err) {
      handleSensitiveError(err);
    }
  };

  const handleAdjustSeats = async (companyId: string, nextSeats: number) => {
    setError(null);
    try {
      await apiAdminUpdateCompanySeats(companyId, nextSeats);
      setStatusMsg(`Company seats updated to ${nextSeats}.`);
      void loadAll();
    } catch (err) {
      handleSensitiveError(err);
    }
  };

  const suggestedManualExpiry = (plan:'monthly'|'annual', currentExpiry:string|null) => {
    const base = Math.max(Date.now(), Date.parse(currentExpiry || '') || 0);
    return new Date(base + (plan === 'annual' ? 365 : 30)*86400000).toISOString().slice(0,10);
  };
  const openManualSubscription = (target:NonNullable<typeof manualTarget>) => {
    if (!mfaUnlocked) {
      void handleRequestStepUp();
      return;
    }
    setManualTarget(target);
    setManualPlan('monthly');
    setManualExpiry(suggestedManualExpiry('monthly', target.currentExpiry));
    setManualReason('');
    setManualError(null);
  };
  const handleManualSubscription = async (event:React.FormEvent) => {
    event.preventDefault();
    if (!manualTarget || manualBusy) return;
    setManualBusy(true);
    setManualError(null);
    setError(null);
    try {
      await apiAdminManualSubscription({
        targetType:manualTarget.type,targetId:manualTarget.id,plan:manualPlan,
        expiresOn:manualExpiry,reason:manualReason,
      });
      setManualTarget(null);
      setStatusMsg('Manual subscription activated. No gateway payment or invoice was recorded.');
      await loadAll();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'MFA_STEPUP_REQUIRED') {
        setManualTarget(null);
        handleSensitiveError(err);
      } else {
        setManualError(err instanceof Error ? err.message : 'Unable to activate subscription.');
      }
    } finally {
      setManualBusy(false);
    }
  };

  const navItems: { id: AdminSection; label: string; Icon: React.FC<{ className?: string }> }[] = [
    { id: 'overview', label: 'Overview', Icon: BarChart3 },
    { id: 'pricing', label: 'Pricing Engine', Icon: Sliders },
    { id: 'users', label: 'Users & Staff', Icon: Users },
    { id: 'companies', label: 'Companies', Icon: Building2 },
    { id: 'devices', label: 'Devices', Icon: Smartphone },
    { id: 'payments', label: 'Payments', Icon: CreditCard },
    { id: 'audit', label: 'Audit Logs', Icon: ShieldAlert },
    { id: 'support', label: 'Support Queue', Icon: LifeBuoy },
  ];

  // Live pricing preview helper for 5, 10, 15 seats
  const previewSavings = (seats: number, packageTotal: number) => {
    if (!pricingDraft) return null;
    const normal = pricingDraft.individualMonthlyPrice * seats;
    const promo = Math.max(0, Math.min(90, pricingDraft.promoDiscountPercent)) / 100;
    const final = Math.round(packageTotal * (1 - promo) * 100) / 100;
    const savings = Math.max(0, Math.round((normal - final) * 100) / 100);
    return {
      normal,
      final,
      savings,
      perEmp: Math.round((final / seats) * 100) / 100,
    };
  };

  return (
    <div className="min-h-screen w-screen bg-[#F5F7FA] dark:bg-[#0B1320] text-[#172B45] dark:text-slate-100 flex flex-col">
      {/* Header */}
      <header className="h-14 px-4 sm:px-6 border-b-2 border-[#F36C0B] bg-[#082D5B] text-white flex items-center justify-between gap-4 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <BrandLogo variant="compact" tone="dark" />
          <div className="hidden sm:block h-5 w-px bg-white/20 shrink-0" />
          <div className="min-w-0">
            <div className="font-display text-sm font-bold truncate flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-[#F36C0B] shrink-0" />
              <span>Administrator Console</span>
            </div>
            <div className="text-[11px] text-slate-300 truncate">
              {user.fullName} · {user.email}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleOpenTotpModal}
            disabled={totpBusy}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              totpEnabled
                ? 'border-sky-400/50 bg-sky-500/20 text-sky-100 hover:bg-sky-500/30'
                : 'border-white/25 bg-white/10 text-white hover:bg-white/20'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>{totpEnabled ? '2FA Active' : 'Authenticator 2FA'}</span>
          </button>

          <button
            type="button"
            onClick={() => void handleRequestStepUp()}
            className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors ${
              mfaUnlocked
                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                : 'border-[#F36C0B] bg-[#F36C0B] hover:bg-[#D95D04] text-white'
            }`}
          >
            <KeyRound className="w-3.5 h-3.5" />
            <span>{mfaUnlocked ? 'MFA Actions Unlocked' : 'Unlock Sensitive MFA'}</span>
          </button>

          <button
            type="button"
            onClick={() => void loadAll()}
            className="h-8 px-2.5 rounded-lg border border-white/20 text-slate-200 hover:bg-white/10 text-xs cursor-pointer shrink-0"
            title="Refresh"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-white/20 text-slate-200 hover:bg-white/10 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        </div>
      </header>

      {mfaPromptOpen && (
        <div className="px-4 py-3 bg-[#F36C0B]/10 dark:bg-[#F36C0B]/15 border-b border-[#F36C0B]/30 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="space-y-0.5">
            <div className="font-semibold text-[#082D5B] dark:text-[#FDBA74]">
              {mfaPromptIsTotp
                ? 'Confirm 6-Digit Authenticator Code for Sensitive Mutations'
                : 'Confirm Administrator MFA for Sensitive Mutations'}
            </div>
            {mfaPromptMessage && (
              <div className="text-[11px] text-[#475569] dark:text-slate-300">{mfaPromptMessage}</div>
            )}
            {sandboxMfaHint && (
              <div className="font-mono text-[11px]">
                Sandbox MFA Code: <strong>{sandboxMfaHint}</strong>
              </div>
            )}
          </div>
          <form onSubmit={handleVerifyStepUp} className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
              value={mfaCode}
              onChange={(e) => setMfaCode(e.target.value)}
              placeholder={mfaPromptIsTotp ? 'Authenticator 6-digit' : '6-digit MFA code'}
              className="h-8 w-40 px-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] font-mono"
            />
            <button
              type="submit"
              className="h-8 px-3 rounded-lg bg-[#082D5B] hover:bg-[#0756A5] text-white font-semibold cursor-pointer whitespace-nowrap"
            >
              Confirm MFA
            </button>
            {totpEnabled && mfaPromptIsTotp && (
              <button
                type="button"
                onClick={() => void handleRequestStepUp(true)}
                className="h-8 px-3 rounded-lg border border-[#082D5B]/30 dark:border-slate-600 text-[#082D5B] dark:text-slate-200 hover:bg-white/60 dark:hover:bg-white/10 font-semibold cursor-pointer whitespace-nowrap"
              >
                Send Email Code
              </button>
            )}
            <button
              type="button"
              onClick={() => setMfaPromptOpen(false)}
              className="h-8 px-2 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
              aria-label="Close MFA prompt"
            >
              <X className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {(error || statusMsg) && (
        <div className="px-6 pt-3">
          {error && (
            <div className="px-3.5 py-2 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {statusMsg && (
            <div className="px-3.5 py-2 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-700 dark:text-emerald-300">
              {statusMsg}
            </div>
          )}
        </div>
      )}

      <div className="flex-1 flex flex-col md:flex-row min-h-0">
        {/* Sidebar */}
        <aside className="md:w-56 border-b md:border-b-0 md:border-r border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-3 flex md:flex-col gap-1 overflow-x-auto shrink-0">
          {navItems.map(({ id, label, Icon }) => {
            const active = section === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSection(id)}
                className={`inline-flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#082D5B] text-white shadow-xs ring-1 ring-[#F36C0B]/60'
                    : 'text-[#64748B] dark:text-slate-400 hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] hover:text-[#172B45] dark:hover:text-white'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-[#F36C0B]' : ''}`} />
                <span>{label}</span>
              </button>
            );
          })}
        </aside>

        {/* Main Content */}
        <main className="flex-1 overflow-y-auto p-4 sm:p-6">
          {section === 'overview' && stats && (
            <div className="space-y-6 max-w-6xl">
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                {[
                  ['Total Accounts', stats.totalUsers],
                  ['Company Teams', stats.totalCompanies],
                  ['Active Paid Subscriptions', stats.activeSubscriptions],
                  ['Active Registered Devices', stats.registeredDevices],
                  ['Confirmed Revenue', `${stats.currency} ${stats.totalRevenue.toFixed(2)}`],
                  ['Open Support Tickets', stats.openSupportTickets],
                  ['Admin Escalations', stats.escalatedToAdminTickets],
                  ['Critical Security Events', stats.criticalAlertsCount],
                ].map(([label, val]) => (
                  <div
                    key={String(label)}
                    className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-4"
                  >
                    <div className="text-[11px] font-medium text-[#64748B] dark:text-slate-400">{label}</div>
                    <div className="text-xl font-bold font-mono tabular-nums mt-1 text-[#082D5B] dark:text-white">{val}</div>
                  </div>
                ))}
              </div>

              <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-4 space-y-2">
                <div className="text-sm font-bold">Recent System Email &amp; Security Dispatches</div>
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs max-h-80 overflow-y-auto">
                  {notifications.slice(0, 20).map((n) => (
                    <div key={n.id} className="py-2 flex items-start justify-between gap-3">
                      <div className="space-y-0.5">
                        <div className="font-semibold">
                          {n.subject} <span className="font-mono text-[10px] text-zinc-500">→ {n.recipientEmail}</span>
                        </div>
                        <div className="text-[11px] text-zinc-500">{n.bodyPreview}</div>
                      </div>
                      <span className="text-[10px] font-mono text-zinc-400 shrink-0">
                        {new Date(n.createdAt).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'pricing' && pricingDraft && (
            <form onSubmit={handleSavePricing} className="max-w-4xl space-y-5">
              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#181A1E] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-bold">Configurable Pricing &amp; Policy Engine</h2>
                    <p className="text-xs text-zinc-500">
                      Every subscription price, company bundle rate, tax %, extra device fee, and grace period is configurable here.
                    </p>
                  </div>
                  <button
                    type="submit"
                    className="h-9 px-4 rounded-xl bg-[#F36C0B] hover:bg-[#D95D04] text-white text-xs font-semibold cursor-pointer transition-colors"
                  >
                    Save Pricing Config
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-zinc-500 mb-1">Currency Code</label>
                    <input
                      type="text"
                      value={pricingDraft.currency}
                      onChange={(e) => setPricingDraft({ ...pricingDraft, currency: e.target.value })}
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Tax / VAT (%)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={pricingDraft.taxPercent}
                      onChange={(e) =>
                        setPricingDraft({ ...pricingDraft, taxPercent: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Promo Discount (%)</label>
                    <input
                      type="number"
                      step="1"
                      value={pricingDraft.promoDiscountPercent}
                      onChange={(e) =>
                        setPricingDraft({
                          ...pricingDraft,
                          promoDiscountPercent: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-zinc-500 mb-1">Individual Monthly</label>
                    <input
                      type="number"
                      value={pricingDraft.individualMonthlyPrice}
                      onChange={(e) =>
                        setPricingDraft({
                          ...pricingDraft,
                          individualMonthlyPrice: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Individual Annual</label>
                    <input
                      type="number"
                      value={pricingDraft.individualAnnualPrice}
                      onChange={(e) =>
                        setPricingDraft({
                          ...pricingDraft,
                          individualAnnualPrice: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Extra Device-Change Fee</label>
                    <input
                      type="number"
                      value={pricingDraft.extraDeviceChangeFee}
                      onChange={(e) =>
                        setPricingDraft({
                          ...pricingDraft,
                          extraDeviceChangeFee: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-zinc-500 mb-1">Package A (5 Seats) Monthly</label>
                    <input
                      type="number"
                      value={pricingDraft.company5MonthlyPrice}
                      onChange={(e) =>
                        setPricingDraft({
                          ...pricingDraft,
                          company5MonthlyPrice: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Package A (5 Seats) Annual</label>
                    <input
                      type="number"
                      value={pricingDraft.company5AnnualPrice}
                      onChange={(e) =>
                        setPricingDraft({
                          ...pricingDraft,
                          company5AnnualPrice: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Expiry Grace Period (Days)</label>
                    <input
                      type="number"
                      value={pricingDraft.gracePeriodDays}
                      onChange={(e) =>
                        setPricingDraft({ ...pricingDraft, gracePeriodDays: Number(e.target.value) })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-zinc-500 mb-1">Package B (10 Seats) Monthly</label>
                    <input
                      type="number"
                      value={pricingDraft.company10MonthlyPrice}
                      onChange={(e) =>
                        setPricingDraft({
                          ...pricingDraft,
                          company10MonthlyPrice: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Package B (10 Seats) Annual</label>
                    <input
                      type="number"
                      value={pricingDraft.company10AnnualPrice}
                      onChange={(e) =>
                        setPricingDraft({
                          ...pricingDraft,
                          company10AnnualPrice: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-zinc-500 mb-1">Package C (10+) Per-Seat Monthly</label>
                    <input
                      type="number"
                      value={pricingDraft.company10PlusPerSeatMonthlyPrice}
                      onChange={(e) =>
                        setPricingDraft({
                          ...pricingDraft,
                          company10PlusPerSeatMonthlyPrice: Number(e.target.value),
                        })
                      }
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                    />
                  </div>
                </div>

                {/* Live Savings Preview */}
                <div className="pt-3 border-t border-zinc-200 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  {[
                    { title: '5-User Bundle (Monthly)', p: previewSavings(5, pricingDraft.company5MonthlyPrice) },
                    { title: '10-User Bundle (Monthly)', p: previewSavings(10, pricingDraft.company10MonthlyPrice) },
                    {
                      title: '15-User Custom (Monthly)',
                      p: previewSavings(15, 15 * pricingDraft.company10PlusPerSeatMonthlyPrice),
                    },
                  ].map(({ title, p }) =>
                    p ? (
                      <div key={title} className="rounded-xl bg-zinc-50 dark:bg-zinc-900 p-3 space-y-1 font-mono">
                        <div className="font-sans font-semibold">{title}</div>
                        <div className="text-[11px] text-zinc-500">
                          Normal: {pricingDraft.currency} {p.normal.toFixed(2)}
                        </div>
                        <div className="text-[11px]">
                          Final: <strong>{pricingDraft.currency} {p.final.toFixed(2)}</strong> ({pricingDraft.currency} {p.perEmp}/seat)
                        </div>
                        <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                          Total Savings: {pricingDraft.currency} {p.savings.toFixed(2)}
                        </div>
                      </div>
                    ) : null,
                  )}
                </div>
              </div>
            </form>
          )}

          {section === 'users' && (
            <div className="space-y-5 max-w-6xl">
              <form
                onSubmit={handleCreateStaff}
                className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#181A1E] p-4 grid grid-cols-1 sm:grid-cols-5 gap-2.5 items-end"
              >
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Staff Full Name</label>
                  <input
                    type="text"
                    required
                    value={staffName}
                    onChange={(e) => setStaffName(e.target.value)}
                    placeholder="Thabo Support"
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Staff Email</label>
                  <input
                    type="email"
                    required
                    value={staffEmail}
                    onChange={(e) => setStaffEmail(e.target.value)}
                    placeholder="agent@cabinetora.com"
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Temporary Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={staffPassword}
                    onChange={(e) => setStaffPassword(e.target.value)}
                    placeholder="8+ chars (Alphanumeric)"
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 mb-1">Role</label>
                  <select
                    value={staffRole}
                    onChange={(e) => setStaffRole(e.target.value as 'support_staff' | 'admin')}
                    className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                  >
                    <option value="support_staff">Support Staff</option>
                    <option value="admin">Administrator</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="h-9 px-3 rounded-lg bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Add Staff Account
                </button>
              </form>

              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#181A1E] overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-2.5 px-3">User</th>
                      <th className="py-2.5 px-3">Role / Type</th>
                      <th className="py-2.5 px-3">Plan</th>
                      <th className="py-2.5 px-3">Device</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {users.map((u) => (
                      <tr key={u.id}>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold">{u.fullName}</div>
                          <div className="text-[11px] text-zinc-500">{u.email}</div>
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">
                          {u.role} · {u.accountType}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">
                          {u.subscription.plan} ({u.subscription.status})
                        </td>
                        <td className="py-2.5 px-3 text-[11px]">
                          {u.activeDevice?.deviceName ?? 'Unregistered'}
                        </td>
                        <td className="py-2.5 px-3 font-mono text-[11px]">{u.status}</td>
                        <td className="py-2.5 px-3 text-right space-x-1.5 whitespace-nowrap">
                          {u.accountType === 'individual' && u.role === 'client' && u.status === 'active' && u.emailVerified && (
                            <button type="button"
                              onClick={() => openManualSubscription({type:'user',id:u.id,label:u.email,currentExpiry:u.subscription.expiresAt})}
                              className="px-2 py-1 rounded border border-blue-300 text-blue-700 dark:text-blue-300 text-[11px] cursor-pointer">
                              Activate / Renew Plan
                            </button>
                          )}
                          {u.status !== 'active' && (
                            <button
                              type="button"
                              onClick={() => void handleUserStatus(u.id, 'active')}
                              className="px-2 py-1 rounded border border-emerald-300 text-emerald-700 text-[11px] cursor-pointer"
                            >
                              Activate
                            </button>
                          )}
                          {u.status === 'active' && u.id !== user.id && (
                            <button
                              type="button"
                              onClick={() => void handleUserStatus(u.id, 'suspended')}
                              className="px-2 py-1 rounded border border-red-300 text-red-600 text-[11px] cursor-pointer"
                            >
                              Suspend
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'companies' && (
            <div className="space-y-4 max-w-6xl">
              {companies.length === 0 ? (
                <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#181A1E] p-8 text-center text-xs text-zinc-500">
                  No company multi-seat packages registered yet.
                </div>
              ) : (
                companies.map((c) => (
                  <div
                    key={c.id}
                    className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#181A1E] p-4 space-y-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-sm font-bold">{c.name}</div>
                        <div className="text-xs text-zinc-500 font-mono">
                          {c.packageType.toUpperCase()} · {c.seatsUsed}/{c.seatLimit} seats used · Plan {c.subscription.plan} ({c.subscription.status})
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button"
                          onClick={() => openManualSubscription({type:'company',id:c.id,label:c.name,currentExpiry:c.subscription.expiresAt})}
                          className="h-8 px-3 rounded-lg border border-blue-300 text-blue-700 dark:text-blue-300 text-xs font-semibold cursor-pointer">
                          Activate / Renew Plan
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleAdjustSeats(c.id, c.seatLimit + 5)}
                          className="h-8 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
                        >
                          +5 Admin Grant Seats
                        </button>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}

          {section === 'devices' && (
            <div className="space-y-5 max-w-6xl">
              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#181A1E] overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-2.5 px-3">Account</th>
                      <th className="py-2.5 px-3">Device Name</th>
                      <th className="py-2.5 px-3">Installation ID</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3 text-right">Admin Override</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {devices.map((d) => {
                      const owner = users.find((u) => u.id === d.userId);
                      return (
                        <tr key={d.id}>
                          <td className="py-2.5 px-3">{owner?.email ?? d.userId}</td>
                          <td className="py-2.5 px-3">{d.deviceName}</td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">{d.installationId}</td>
                          <td className="py-2.5 px-3 font-mono text-[11px]">{d.status}</td>
                          <td className="py-2.5 px-3 text-right">
                            {d.status === 'active' && (
                              d.userId === user.id && d.id === user.activeDevice?.id ? (
                                <span className="text-zinc-500">Current device</span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => d.userId === user.id
                                    ? void handleRevokeOwnDevice(d.id)
                                    : void handleOverrideDevice(d.userId)}
                                  className="px-2.5 py-1 rounded border border-[#F36C0B]/50 text-[#F36C0B] hover:bg-[#F36C0B]/10 text-[11px] font-semibold cursor-pointer"
                                >
                                  {d.userId === user.id ? 'Revoke device' : owner?.role === 'admin' ? 'Reset all devices' : 'Override Reset Device'}
                                </button>
                              )
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#181A1E] p-4 space-y-2">
                <div className="text-xs font-bold">Device Transfer &amp; Override History</div>
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs max-h-72 overflow-y-auto">
                  {deviceHistory.map((h) => (
                    <div key={h.id} className="py-2 flex justify-between gap-2">
                      <span>
                        <strong>{h.reason}</strong> · {h.previousDeviceName || 'None'} → {h.newDeviceName}
                        {!h.isFree && h.feePaid > 0 ? ` (${h.currency} ${h.feePaid.toFixed(2)})` : ''}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-500">
                        {h.billingMonthKey} · {new Date(h.changeDate).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {section === 'payments' && (
            <div className="space-y-5 max-w-6xl">
              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#181A1E] overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-2.5 px-3">Date</th>
                      <th className="py-2.5 px-3">Purpose</th>
                      <th className="py-2.5 px-3">Description</th>
                      <th className="py-2.5 px-3">Amount</th>
                      <th className="py-2.5 px-3">Webhook</th>
                      <th className="py-2.5 px-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {payments.map((p) => (
                      <tr key={p.id}>
                        <td className="py-2 px-3 font-mono text-[11px]">
                          {new Date(p.createdAt).toLocaleString()}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px]">{p.purpose}</td>
                        <td className="py-2 px-3">{p.description}</td>
                        <td className="py-2 px-3 font-mono tabular-nums">
                          {p.currency} {p.totalAmount.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px]">
                          {p.webhookVerified ? 'Verified' : 'Pending'}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px]">{p.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#181A1E] overflow-x-auto">
                <div className="px-4 py-2.5 border-b border-zinc-200 dark:border-zinc-800 text-xs font-bold">
                  Generated Invoices
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-100 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-2 px-3">Invoice #</th>
                      <th className="py-2 px-3">Recipient</th>
                      <th className="py-2 px-3">Description</th>
                      <th className="py-2 px-3">Total</th>
                      <th className="py-2 px-3">Issued</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-2 px-3 font-mono font-semibold">{inv.invoiceNumber}</td>
                        <td className="py-2 px-3">{inv.recipientEmail}</td>
                        <td className="py-2 px-3">{inv.description}</td>
                        <td className="py-2 px-3 font-mono">
                          {inv.currency} {inv.totalAmount.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 font-mono text-[11px]">
                          {new Date(inv.issuedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'audit' && (
            <div className="max-w-6xl rounded-2xl border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-[#181A1E] overflow-x-auto">
              <div className="px-4 py-3 border-b border-zinc-200 dark:border-zinc-800 text-xs font-bold">
                Protected Security Audit Trail (Administrator Access Only)
              </div>
              <table className="w-full text-left text-xs">
                <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                  <tr>
                    <th className="py-2 px-3">Timestamp</th>
                    <th className="py-2 px-3">Severity</th>
                    <th className="py-2 px-3">Event</th>
                    <th className="py-2 px-3">Actor</th>
                    <th className="py-2 px-3">Summary &amp; Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                  {auditLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 px-3 font-mono text-[11px] whitespace-nowrap">
                        {new Date(log.timestamp).toLocaleString()}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] uppercase">{log.severity}</td>
                      <td className="py-2 px-3 font-mono text-[11px]">{log.eventType}</td>
                      <td className="py-2 px-3 text-[11px]">
                        {log.actorEmail} ({log.actorRole})
                      </td>
                      <td className="py-2 px-3">
                        <div className="font-medium">{log.summary}</div>
                        <div className="text-[11px] text-zinc-500">{log.details}</div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {section === 'support' && (
            <div className="h-[calc(100vh-8rem)]">
              <SupportDashboard user={user} embedded />
            </div>
          )}
        </main>
      </div>

      {manualTarget && (
        <div role="dialog" aria-modal="true" aria-label="Manual subscription activation" className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={handleManualSubscription} className="w-full max-w-md max-h-[90vh] overflow-auto rounded-2xl bg-white dark:bg-[#111C2E] p-5 shadow-xl space-y-4">
            <h2 className="font-bold">Activate / Renew Subscription</h2>
            <p className="text-xs text-slate-500 break-words">{manualTarget.label}</p>
            <label className="block text-xs font-semibold">Plan
              <select value={manualPlan} disabled={manualBusy} onChange={e=>{
                const plan=e.target.value as 'monthly'|'annual';
                setManualPlan(plan);setManualExpiry(suggestedManualExpiry(plan,manualTarget.currentExpiry));
              }} className="block w-full mt-1 border rounded-lg p-2 bg-white dark:bg-slate-800">
                <option value="monthly">Monthly</option><option value="annual">Annual</option>
              </select>
            </label>
            <label className="block text-xs font-semibold">Expiry date (end of day UTC)
              <input type="date" required min={new Date().toISOString().slice(0,10)} value={manualExpiry} disabled={manualBusy}
                onChange={e=>setManualExpiry(e.target.value)} className="block w-full mt-1 border rounded-lg p-2 bg-white dark:bg-slate-800"/>
            </label>
            <label className="block text-xs font-semibold">Offline payment reference or test access reason
              <textarea required minLength={5} maxLength={300} value={manualReason} disabled={manualBusy} onChange={e=>setManualReason(e.target.value)}
                placeholder="Test account, or reference for a separately verified offline payment" className="block w-full mt-1 border rounded-lg p-2 bg-white dark:bg-slate-800" rows={3}/>
            </label>
            <p className="text-xs text-slate-500">This grants access only. No gateway payment or invoice is created.{manualTarget.type==='company'?' Existing company seats and members are preserved; manage seat grants separately.':''}</p>
            {manualError && <p role="alert" className="text-xs text-red-600 dark:text-red-300">{manualError}</p>}
            <div className="flex justify-end gap-2">
              <button type="button" disabled={manualBusy} onClick={()=>setManualTarget(null)} className="px-3 py-2 rounded-lg border text-xs">Cancel</button>
              <button type="submit" disabled={manualBusy} className="px-3 py-2 rounded-lg bg-[#082D5B] text-white text-xs font-semibold disabled:opacity-50">{manualBusy?'Activating…':'Confirm Activation'}</button>
            </div>
          </form>
        </div>
      )}

      {totpModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1E2E47] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 font-display text-sm font-bold text-[#082D5B] dark:text-white">
                <Smartphone className="w-4 h-4 text-[#F36C0B]" />
                <span>Administrator Authenticator App (2FA)</span>
              </div>
              <button
                type="button"
                onClick={() => setTotpModalOpen(false)}
                aria-label="Close authenticator dialog"
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs">
              {totpEnabled && !totpQrDataUrl ? (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 space-y-1">
                    <div className="font-semibold">Authenticator 2FA is active</div>
                    <p className="text-[11px] opacity-90">
                      Sign-in and 5-minute sensitive action unlocks verify against your enrolled TOTP authenticator app, with Email OTP available as backup.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      disabled={totpBusy}
                      onClick={() => void handleStartTotpEnrollment()}
                      className="h-9 px-3.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] font-semibold text-[#082D5B] dark:text-white hover:bg-[#F5F7FA] dark:hover:bg-[#17253B] cursor-pointer"
                    >
                      Rotate Authenticator Key
                    </button>
                    <button
                      type="button"
                      disabled={totpBusy}
                      onClick={() => void handleDisableTotp()}
                      className="h-9 px-3.5 rounded-lg border border-red-200 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 font-semibold hover:bg-red-100 dark:hover:bg-red-950/60 cursor-pointer"
                    >
                      {totpBusy ? 'Working...' : 'Disable Authenticator'}
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleEnableTotp} className="space-y-4">
                  <p className="text-[#475569] dark:text-slate-300 leading-relaxed">
                    Scan this QR code in Google Authenticator, Authy, 1Password, or Apple Passwords, then enter the 6-digit code to activate hardware/app TOTP.
                  </p>

                  {totpQrDataUrl && (
                    <div className="flex justify-center p-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white">
                      <img
                        src={totpQrDataUrl}
                        alt="CABINETORA Admin Authenticator QR Code"
                        className="w-44 h-44"
                      />
                    </div>
                  )}

                  {totpSecret && (
                    <div className="p-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0B1320] flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[10px] uppercase tracking-wider font-semibold text-[#64748B]">
                          Manual Setup Key
                        </div>
                        <div className="font-mono text-[11px] font-semibold text-[#082D5B] dark:text-white truncate">
                          {totpSecret}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          void navigator.clipboard?.writeText(totpSecret);
                          setTotpCopied(true);
                        }}
                        className="inline-flex items-center gap-1 h-7 px-2.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] font-semibold text-[11px] cursor-pointer shrink-0"
                      >
                        <Copy className="w-3 h-3" />
                        <span>{totpCopied ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )}

                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
                      6-Digit Verification Code
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      maxLength={6}
                      required
                      value={totpCode}
                      onChange={(e) => setTotpCode(e.target.value)}
                      placeholder="123456"
                      className="w-full h-10 px-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#0B1320] font-mono text-sm tracking-widest"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setTotpModalOpen(false)}
                      className="h-9 px-3.5 rounded-lg border border-[#E2E8F0] dark:border-[#1E2E47] font-semibold cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={totpBusy}
                      className="h-9 px-4 rounded-lg bg-[#082D5B] hover:bg-[#0756A5] text-white font-semibold border-b-2 border-[#F36C0B] cursor-pointer disabled:opacity-50"
                    >
                      {totpBusy ? 'Activating...' : 'Verify & Activate 2FA'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
