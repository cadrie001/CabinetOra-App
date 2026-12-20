import React, { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  Building2,
  Check,
  CreditCard,
  Crown,
  Smartphone,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  fsGetDevices,
  fsGetNotifications,
  fsMarkNotificationRead,
  isFirebaseSessionActive,
} from '../services/firebaseBackend';
import {
  ApiError,
  apiCalculateCompanyPricing,
  apiCreatePaymentCheckout,
  apiGetBillingSummary,
  apiGetCompanyDashboard,
  apiGetDeviceStatus,
  apiGetNotifications,
  apiGetPricing,
  apiInviteCompanyEmployee,
  apiMarkNotificationRead,
  apiRevokeCompanyMember,
  apiSandboxSettlePayment,
  apiToggleDisableCompanyMember,
} from '../services/api';
import {
  AuthUser,
  BillingCycle,
  CompanyPackageType,
  CompanyPricingBreakdown,
  CompanySummary,
  DeviceChangeRecord,
  InvoiceRecord,
  NotificationRecord,
  PaymentRecord,
  RegisteredDeviceRecord,
  SubscriptionPricingConfig,
} from '../types';
import { BrandLogo } from './BrandLogo';

interface AccountBillingModalProps {
  user: AuthUser;
  initialTab?: 'plans' | 'team' | 'device' | 'invoices' | 'notifications';
  reasonMessage?: string | null;
  onUserUpdated: (user: AuthUser) => void;
  onClose: () => void;
}

export const AccountBillingModal: React.FC<AccountBillingModalProps> = ({
  user,
  initialTab = 'plans',
  reasonMessage,
  onUserUpdated,
  onClose,
}) => {
  const [tab, setTab] = useState(initialTab);
  const [pricing, setPricing] = useState<SubscriptionPricingConfig | null>(null);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [devices, setDevices] = useState<RegisteredDeviceRecord[]>([]);
  const [deviceHistory, setDeviceHistory] = useState<DeviceChangeRecord[]>([]);
  const [freeChangesRemaining, setFreeChangesRemaining] = useState<number>(
    user.freeDeviceChangesRemaining,
  );
  const [companySummary, setCompanySummary] = useState<CompanySummary | null>(null);

  // Company checkout calculator
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [selectedPkg, setSelectedPkg] = useState<CompanyPackageType>('pkg_5');
  const [customSeats, setCustomSeats] = useState(12);
  const [companyCheckoutName, setCompanyCheckoutName] = useState(
    user.company.organisationName || '',
  );
  const [pkgBreakdown, setPkgBreakdown] = useState<CompanyPricingBreakdown | null>(null);
  const [pendingPayment, setPendingPayment] = useState<PaymentRecord | null>(null);

  // Company employee invite form
  const [inviteName, setInviteName] = useState('');
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<'employee' | 'company_admin'>('employee');
  const [sandboxInviteLink, setSandboxInviteLink] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const refreshData = useCallback(async () => {
    try {
      if (isFirebaseSessionActive() && auth.currentUser) {
        const [pricingRes, fbDevices, fbNotifs] = await Promise.all([
          apiGetPricing().catch(() => null),
          fsGetDevices(auth.currentUser.uid),
          fsGetNotifications(auth.currentUser.uid),
        ]);
        if (pricingRes?.pricing) setPricing(pricingRes.pricing);
        setDevices(fbDevices);
        setNotifications(fbNotifs);
        return;
      }

      const [bill, dev, ntf] = await Promise.all([
        apiGetBillingSummary(),
        apiGetDeviceStatus(),
        apiGetNotifications(),
      ]);
      setPricing(bill.pricing);
      setPayments(bill.payments);
      setInvoices(bill.invoices);
      setDevices(dev.devices);
      setDeviceHistory(dev.history);
      setFreeChangesRemaining(dev.freeDeviceChangesRemaining);
      setNotifications(ntf.notifications);

      if (user.companyId) {
        try {
          const cmp = await apiGetCompanyDashboard();
          setCompanySummary(cmp.company);
        } catch {
          setCompanySummary(null);
        }
      }
    } catch {
      // ignore transient error
    }
  }, [user.companyId]);

  useEffect(() => {
    void refreshData();
  }, [refreshData]);

  useEffect(() => {
    const seats = selectedPkg === 'pkg_5' ? 5 : selectedPkg === 'pkg_10' ? 10 : customSeats;
    const hasNativeApiBase = Boolean((import.meta.env.VITE_API_BASE_URL ?? '').trim());
    if (isFirebaseSessionActive() && !hasNativeApiBase) {
      return;
    }
    void apiCalculateCompanyPricing(selectedPkg, seats, billingCycle)
      .then((res) => setPkgBreakdown(res.breakdown))
      .catch(() => {});
  }, [billingCycle, customSeats, selectedPkg]);

  const startCheckout = async (
    purpose: 'subscription' | 'company_package' | 'extra_seats',
    extra?: { cycle?: BillingCycle; addSeats?: number },
  ) => {
    setBusy(true);
    setError(null);
    setInfo(null);
    try {
      const seats =
        selectedPkg === 'pkg_5' ? 5 : selectedPkg === 'pkg_10' ? 10 : customSeats;
      const res = await apiCreatePaymentCheckout({
        purpose,
        billingCycle: extra?.cycle ?? billingCycle,
        packageType: purpose === 'company_package' ? selectedPkg : undefined,
        seats: purpose === 'company_package' ? seats : undefined,
        addSeats: extra?.addSeats,
        companyName: companyCheckoutName.trim() || undefined,
        provider: 'card_gateway',
      });
      setPendingPayment(res.payment);
      setInfo(
        `Pending checkout ${res.payment.id} created (${res.payment.currency} ${res.payment.totalAmount.toFixed(2)}). Complete verified webhook payment below.`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Checkout initiation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleSettle = async (outcome: 'confirmed' | 'failed') => {
    if (!pendingPayment) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiSandboxSettlePayment(pendingPayment.id, outcome);
      if (res.paymentStatus === 'failed') {
        setError('Payment failed via webhook. No subscription or seats were modified.');
        setPendingPayment(null);
        void refreshData();
        return;
      }
      setInfo(
        `Payment confirmed (${res.invoice?.invoiceNumber ?? 'Paid'}). Entitlements updated cleanly.`,
      );
      setPendingPayment(null);
      await refreshData();
      // Trigger updated /api/auth/me via reload helper or simple updated sub notification
      const meRes = await import('../services/api').then((m) => m.apiGetMe());
      onUserUpdated(meRes.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Webhook confirmation failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleInviteEmployee = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    setSandboxInviteLink(null);
    try {
      const res = await apiInviteCompanyEmployee({
        fullName: inviteName.trim(),
        email: inviteEmail.trim(),
        companyRole: inviteRole,
      });
      setCompanySummary(res.company);
      setInviteName('');
      setInviteEmail('');
      setInfo('Employee invitation recorded and licence seat reserved.');
      if (res.sandboxInviteToken) {
        setSandboxInviteLink(res.sandboxInviteToken);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to invite employee.');
    } finally {
      setBusy(false);
    }
  };

  const handleRevokeMember = async (memberId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiRevokeCompanyMember(memberId);
      setCompanySummary(res.company);
      setInfo('Employee access revoked, device session terminated, and seat freed.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not revoke employee.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleDisableMember = async (memberId: string) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiToggleDisableCompanyMember(memberId);
      setCompanySummary(res.company);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update member.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/55 flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="w-full sm:max-w-4xl max-h-[92vh] rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#111C2E] border border-[#E2E8F0] dark:border-[#1E2E47] shadow-2xl flex flex-col overflow-hidden">
        <div className="px-5 py-4 bg-[#082D5B] text-white border-b-2 border-[#F36C0B] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <BrandLogo variant="icon" tone="dark" />
            <div className="min-w-0">
              <h2 className="text-sm font-bold truncate">CABINETORA · Account Security, Licensing &amp; Billing</h2>
              <p className="text-[11px] text-slate-300 truncate">
                {user.email} · Plan: {user.subscription.plan.toUpperCase()} ({user.subscription.status})
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 py-2 border-b border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0B1320] flex gap-2 overflow-x-auto shrink-0">
          {(
            [
              ['plans', 'Plans & Company Packages', Crown],
              ...(user.accountType === 'company' || user.role === 'company_admin'
                ? [['team', 'Company Team & Seats', Building2] as const]
                : []),
              ['device', 'Device Security', Smartphone],
              ['invoices', 'Payments & Invoices', CreditCard],
              ['notifications', `Notifications (${notifications.filter((n) => !n.read).length})`, Bell],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                tab === id
                  ? 'bg-[#082D5B] text-white shadow-xs ring-1 ring-[#F36C0B]/60'
                  : 'text-[#64748B] dark:text-slate-400 hover:bg-white dark:hover:bg-[#1A2942] hover:text-[#172B45] dark:hover:text-white'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${tab === id ? 'text-[#F36C0B]' : ''}`} />
              <span>{label}</span>
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {reasonMessage && (
            <div className="p-3 rounded-xl border border-[#F36C0B]/40 bg-[#F36C0B]/10 dark:bg-[#F36C0B]/15 text-xs text-[#082D5B] dark:text-[#FDBA74]">
              {reasonMessage}
            </div>
          )}
          {error && (
            <div className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}
          {info && (
            <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/40 text-xs text-emerald-800 dark:text-emerald-200">
              {info}
            </div>
          )}

          {pendingPayment && (
            <div className="rounded-xl border-2 border-[#F36C0B] bg-[#F36C0B]/10 dark:bg-[#F36C0B]/15 p-4 space-y-2.5">
              <div className="text-xs font-bold">
                Verified Payment Gateway Settlement ({pendingPayment.currency}{' '}
                {pendingPayment.totalAmount.toFixed(2)})
              </div>
              <div className="text-[11px] font-mono text-zinc-500">
                Intent {pendingPayment.id} · {pendingPayment.description}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSettle('confirmed')}
                  className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                >
                  Confirm Payment (Signed Webhook)
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSettle('failed')}
                  className="h-9 px-4 rounded-xl border border-red-300 text-red-600 text-xs font-semibold cursor-pointer"
                >
                  Simulate Failed Payment
                </button>
              </div>
            </div>
          )}

          {tab === 'plans' && pricing && (
            <div className="space-y-5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">Billing Cycle</span>
                <div className="grid grid-cols-2 p-0.5 rounded-xl bg-zinc-100 dark:bg-zinc-800 border border-zinc-200 dark:border-zinc-700">
                  {(['monthly', 'annual'] as const).map((cy) => (
                    <button
                      key={cy}
                      type="button"
                      onClick={() => setBillingCycle(cy)}
                      className={`h-7 px-3 rounded-lg text-xs font-semibold capitalize cursor-pointer ${
                        billingCycle === cy
                          ? 'bg-white dark:bg-zinc-900 text-zinc-900 dark:text-zinc-100 shadow-xs'
                          : 'text-zinc-500'
                      }`}
                    >
                      {cy}
                    </button>
                  ))}
                </div>
              </div>

              {/* Individual Plan */}
              <div className="rounded-2xl border border-zinc-200 dark:border-zinc-800 p-4 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-sm font-bold">Individual Designer Licence (1 Active Device)</div>
                  <div className="text-xs text-zinc-500">
                    Unlimited saved projects, branded PDF/Excel, hardware &amp; nesting, 1 free device change/month.
                  </div>
                  <div className="font-mono text-sm font-bold">
                    {pricing.currency}{' '}
                    {(billingCycle === 'annual'
                      ? pricing.individualAnnualPrice
                      : pricing.individualMonthlyPrice
                    ).toFixed(2)}{' '}
                    <span className="text-xs font-normal text-zinc-500">
                      + {pricing.taxPercent}% tax / {billingCycle}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void startCheckout('subscription', { cycle: billingCycle })}
                  className="h-10 px-4 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Checkout Individual ({billingCycle})
                </button>
              </div>

              {/* Company Multi-Seat Packages */}
              <div className="rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-bold">Company Multi-User Licensing (5 / 10 / 10+ Seats)</div>
                    <div className="text-xs text-[#64748B] dark:text-slate-400">
                      Volume savings compared against {pricing.currency} {billingCycle === 'annual' ? pricing.individualAnnualPrice : pricing.individualMonthlyPrice}/seat individual pricing.
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {(
                    [
                      ['pkg_5', 'Package A · 5 Users', '5 seats · 5 devices · 1 admin'],
                      ['pkg_10', 'Package B · 10 Users', '10 seats · 10 devices · 1+ admins'],
                      ['pkg_10_plus', 'Package C · 10+ Custom', 'Custom seat volume + dedicated support'],
                    ] as const
                  ).map(([pkgId, title, desc]) => (
                    <button
                      key={pkgId}
                      type="button"
                      onClick={() => setSelectedPkg(pkgId)}
                      className={`p-3 rounded-xl border text-left space-y-1 cursor-pointer transition-colors ${
                        selectedPkg === pkgId
                          ? 'border-[#F36C0B] bg-[#F36C0B]/10 dark:bg-[#F36C0B]/15'
                          : 'border-[#E2E8F0] dark:border-[#1E2E47] hover:border-[#0756A5]'
                      }`}
                    >
                      <div className="text-xs font-bold">{title}</div>
                      <div className="text-[11px] text-zinc-500">{desc}</div>
                    </button>
                  ))}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block text-zinc-500 mb-1">Company Name</label>
                    <input
                      type="text"
                      value={companyCheckoutName}
                      onChange={(e) => setCompanyCheckoutName(e.target.value)}
                      placeholder="Company Name"
                      className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800"
                    />
                  </div>
                  {selectedPkg === 'pkg_10_plus' && (
                    <div>
                      <label className="block text-zinc-500 mb-1">Number of Seats (min 10)</label>
                      <input
                        type="number"
                        min={10}
                        max={250}
                        value={customSeats}
                        onChange={(e) => setCustomSeats(Math.max(10, Number(e.target.value) || 10))}
                        className="w-full h-9 px-3 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 font-mono"
                      />
                    </div>
                  )}
                </div>

                {pkgBreakdown && (
                  <div className="rounded-xl bg-zinc-50 dark:bg-zinc-900 border border-zinc-200 dark:border-zinc-800 p-3.5 grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs font-mono">
                    <div>
                      <div className="text-[10px] font-sans text-zinc-500">Normal Price</div>
                      <div className="line-through text-zinc-400">
                        {pkgBreakdown.currency} {pkgBreakdown.normalPrice.toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans text-zinc-500">Discount</div>
                      <div className="text-emerald-600">{pkgBreakdown.discountPercent}%</div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans text-zinc-500">Total Savings</div>
                      <div className="text-emerald-600 font-bold">
                        {pkgBreakdown.currency} {pkgBreakdown.totalSavings.toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans text-zinc-500">Cost / Employee</div>
                      <div>
                        {pkgBreakdown.currency} {pkgBreakdown.costPerEmployee.toFixed(2)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] font-sans text-zinc-500">Final Incl. Tax</div>
                      <div className="font-bold">
                        {pkgBreakdown.currency} {pkgBreakdown.finalPriceInclTax.toFixed(2)}
                      </div>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void startCheckout('company_package')}
                  className="h-10 px-5 rounded-xl bg-[#F36C0B] hover:bg-[#D95D04] text-white text-xs font-semibold cursor-pointer transition-colors"
                >
                  Purchase Company Package ({selectedPkg === 'pkg_10_plus' ? `${customSeats} Seats` : selectedPkg === 'pkg_10' ? '10 Seats' : '5 Seats'})
                </button>
              </div>
            </div>
          )}

          {tab === 'team' && (
            <div className="space-y-4">
              {!companySummary ? (
                <div className="text-xs text-zinc-500">
                  Purchase a Company Package on the Plans tab to activate multi-seat employee management.
                </div>
              ) : (
                <>
                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-bold">{companySummary.name}</div>
                      <div className="text-xs font-mono text-zinc-500">
                        Seats Used: {companySummary.seatsUsed} / {companySummary.seatLimit} · Available: {companySummary.seatsAvailable}
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void startCheckout('extra_seats', { addSeats: 2 })}
                      className="h-9 px-3 rounded-xl border border-[#F36C0B]/50 text-[#F36C0B] hover:bg-[#F36C0B]/10 text-xs font-semibold cursor-pointer transition-colors"
                    >
                      + Buy 2 Extra Seats
                    </button>
                  </div>

                  <form
                    onSubmit={handleInviteEmployee}
                    className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end"
                  >
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Employee Name</label>
                      <input
                        type="text"
                        required
                        value={inviteName}
                        onChange={(e) => setInviteName(e.target.value)}
                        placeholder="Lerato Khumalo"
                        className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Employee Email</label>
                      <input
                        type="email"
                        required
                        value={inviteEmail}
                        onChange={(e) => setInviteEmail(e.target.value)}
                        placeholder="lerato@company.co.za"
                        className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-zinc-500 mb-1">Company Role</label>
                      <select
                        value={inviteRole}
                        onChange={(e) =>
                          setInviteRole(e.target.value as 'employee' | 'company_admin')
                        }
                        className="w-full h-9 px-2.5 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                      >
                        <option value="employee">Employee (Designer)</option>
                        <option value="company_admin">Company Admin</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      disabled={busy || companySummary.seatsAvailable <= 0}
                      className="h-9 px-3 rounded-lg bg-[#082D5B] hover:bg-[#0756A5] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Invite Employee</span>
                    </button>
                  </form>

                  {sandboxInviteLink && (
                    <div className="p-3 rounded-xl bg-zinc-100 dark:bg-zinc-800 text-[11px] font-mono break-all">
                      Sandbox Employee Invite Token: <strong>{sandboxInviteLink}</strong>
                    </div>
                  )}

                  <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                        <tr>
                          <th className="py-2 px-3">Employee</th>
                          <th className="py-2 px-3">Role</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3">Active Device</th>
                          <th className="py-2 px-3 text-right">Controls</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                        {companySummary.members.map((m) => (
                          <tr key={m.id}>
                            <td className="py-2 px-3">
                              <div className="font-semibold">{m.fullName}</div>
                              <div className="text-[11px] text-zinc-500">{m.email}</div>
                            </td>
                            <td className="py-2 px-3 font-mono text-[11px]">{m.companyRole}</td>
                            <td className="py-2 px-3 font-mono text-[11px]">{m.status}</td>
                            <td className="py-2 px-3 text-[11px]">
                              {m.activeDeviceName ?? 'Not registered'}
                            </td>
                            <td className="py-2 px-3 text-right space-x-1.5 whitespace-nowrap">
                              {m.userId !== user.id && (m.status === 'active' || m.status === 'disabled') && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleToggleDisableMember(m.id)}
                                  className="px-2 py-1 rounded border border-zinc-300 dark:border-zinc-700 text-[11px] cursor-pointer"
                                >
                                  {m.status === 'disabled' ? 'Enable' : 'Disable'}
                                </button>
                              )}
                              {m.userId !== user.id && m.status !== 'revoked' && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void handleRevokeMember(m.id)}
                                  className="px-2 py-1 rounded border border-red-300 text-red-600 text-[11px] inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>Revoke Seat</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'device' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-4 space-y-2 text-xs">
                <div className="font-bold">Single-Device Security Policy</div>
                <p className="text-zinc-500">
                  Each account allows strictly 1 active device and 1 active session at a time. Browser storage identifiers can be cleared or copied, so registration combines your unique installation credential with server-side session challenges.
                </p>
                <div className="font-mono text-[11px] pt-1">
                  Free monthly device changes remaining ({user.billingTimezone}):{' '}
                  <strong>{freeChangesRemaining} / 1</strong>
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-zinc-200 dark:border-zinc-800 text-xs font-bold">
                  Registered Devices
                </div>
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
                  {devices.map((d) => (
                    <div key={d.id} className="p-3 flex items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold">{d.deviceName}</div>
                        <div className="font-mono text-[11px] text-zinc-500">
                          {d.installationId} · Activated {new Date(d.activatedAt).toLocaleString()}
                        </div>
                      </div>
                      <span className="font-mono text-[11px] uppercase font-semibold">
                        {d.status}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-hidden">
                <div className="px-4 py-2.5 border-b border-zinc-200 dark:border-zinc-800 text-xs font-bold">
                  Device-Change History
                </div>
                <div className="divide-y divide-zinc-100 dark:divide-zinc-800 text-xs">
                  {deviceHistory.map((h) => (
                    <div key={h.id} className="p-3 flex justify-between gap-2">
                      <span>
                        <strong>{h.reason}</strong> · {h.previousDeviceName || 'None'} → {h.newDeviceName}
                        {!h.isFree && h.feePaid > 0 ? ` (${h.currency} ${h.feePaid.toFixed(2)})` : ''}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-500">
                        {new Date(h.changeDate).toLocaleString()}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'invoices' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-zinc-200 dark:border-zinc-800 text-zinc-500">
                    <tr>
                      <th className="py-2 px-3">Invoice #</th>
                      <th className="py-2 px-3">Description</th>
                      <th className="py-2 px-3">Total</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3">Date</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                    {invoices.map((inv) => (
                      <tr key={inv.id}>
                        <td className="py-2 px-3 font-mono font-semibold">{inv.invoiceNumber}</td>
                        <td className="py-2 px-3">{inv.description}</td>
                        <td className="py-2 px-3 font-mono">
                          {inv.currency} {inv.totalAmount.toFixed(2)}
                        </td>
                        <td className="py-2 px-3 font-mono">{inv.status}</td>
                        <td className="py-2 px-3 font-mono text-[11px]">
                          {new Date(inv.issuedAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                    {invoices.length === 0 && (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-zinc-500">
                          No invoices issued yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              {payments.length > 0 && (
                <div className="rounded-xl border border-zinc-200 dark:border-zinc-800 p-3 text-xs space-y-1.5">
                  <div className="font-bold">Payment Attempts</div>
                  {payments.map((p) => (
                    <div key={p.id} className="flex justify-between font-mono text-[11px]">
                      <span>
                        {p.description} ({p.status})
                      </span>
                      <span>
                        {p.currency} {p.totalAmount.toFixed(2)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'notifications' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold">Account &amp; Security Notifications</span>
                <button
                  type="button"
                  onClick={() => {
                    const markPromise =
                      isFirebaseSessionActive() && auth.currentUser
                        ? fsMarkNotificationRead(auth.currentUser.uid)
                        : apiMarkNotificationRead();
                    void markPromise.then(() =>
                      setNotifications((prev) => prev.map((n) => ({ ...n, read: true }))),
                    );
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0756A5] dark:text-[#F36C0B] hover:underline cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Mark all read</span>
                </button>
              </div>
              <div className="divide-y divide-zinc-100 dark:divide-zinc-800 rounded-xl border border-zinc-200 dark:border-zinc-800">
                {notifications.map((n) => (
                  <div key={n.id} className="p-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2 font-semibold">
                      <span>{n.subject}</span>
                      <span className="text-[10px] font-mono text-zinc-400">
                        {n.channel} · {new Date(n.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-500">{n.bodyPreview}</div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
