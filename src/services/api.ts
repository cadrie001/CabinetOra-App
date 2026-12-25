import {
  AuthUser,
  BillingCycle,
  CompanyPackageType,
  CompanyPricingBreakdown,
  CompanyProfile,
  CompanySummary,
  DeviceChangeRecord,
  InvoiceRecord,
  MelamineColor,
  NotificationRecord,
  PaymentRecord,
  Project,
  RegisteredDeviceRecord,
  SecurityAuditLogRecord,
  SubscriptionPricingConfig,
  SubscriptionState,
  SupportCategory,
  SupportTicketRecord,
  SupportTicketStatus,
  UserRole,
} from '../types';
import { Capacitor } from '@capacitor/core';
import { getDeviceIdentityPayload as resolveDeviceIdentityPayload } from './deviceIdentity';

function normalizeApiBaseUrl(raw: string | undefined): string {
  const trimmed = (raw ?? '').trim().replace(/^['"]|['"]$/g, '').replace(/\/+$/, '');
  if (!trimmed || trimmed.startsWith('MY_')) return '';
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (/^(localhost|127\.0\.0\.1)(:\d+)?$/i.test(trimmed)) {
    return `http://${trimmed}`;
  }
  return `https://${trimmed}`;
}

const API_BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_BASE_URL);

export function resolveApiUrl(path: string): string {
  if (/^https?:\/\//i.test(path)) return path;
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;

  // In web browsers served by the CABINETORA server, keep same-origin relative paths
  // so Dev/Preview URLs never hit cross-origin CORS mismatches if VITE_API_BASE_URL is set.
  if (!Capacitor.isNativePlatform()) {
    return normalizedPath;
  }

  if (API_BASE_URL) {
    return `${API_BASE_URL}${normalizedPath}`;
  }
  return normalizedPath;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  data?: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    code?: string,
    data?: Record<string, unknown>,
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

// Keep auth & MFA tokens strictly in JS memory (never in localStorage/sessionStorage)
let memoryToken: string | null = null;
let memoryMfaToken: string | null = null;

export function setAuthToken(token: string | null): void {
  memoryToken = token;
  if (!token) memoryMfaToken = null;
}

export function getAuthToken(): string | null {
  return memoryToken;
}

export function setAdminMfaToken(token: string | null): void {
  memoryMfaToken = token;
}

export function getAdminMfaToken(): string | null {
  return memoryMfaToken;
}

async function getDeviceIdentityPayload() {
  try {
    return await resolveDeviceIdentityPayload();
  } catch (err) {
    throw new ApiError(err instanceof Error ? err.message : 'Device storage unavailable. Reopen the app and try again.',
      503, 'DEVICE_STORAGE_UNAVAILABLE');
  }
}

async function request<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers);
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  const cloudShellPreview = !Capacitor.isNativePlatform() &&
    window.location.hostname.endsWith('.cloudshell.dev');

  if (memoryToken) {
    headers.set(
      cloudShellPreview ? 'X-CabinetOra-Session' : 'Authorization',
      `Bearer ${memoryToken}`
    );
  }
  if (memoryMfaToken && !headers.has('X-Mfa-Token')) {
    headers.set('X-Mfa-Token', memoryMfaToken);
  }

  // These public onboarding routes neither issue a session nor register a device.
  // They must not depend on an installation ID before account verification.
  const noDeviceRequired = !memoryToken && (
    path === '/api/auth/register' ||
    path === '/api/auth/resend-verification' ||
    path === '/api/auth/verify-email' ||
    path === '/api/auth/admin/bootstrap-status'
  );
  if (!noDeviceRequired) {
    const dev = await getDeviceIdentityPayload();
    headers.set('X-Device-Id', dev.installationId);
    headers.set('X-Device-Name', dev.deviceName);
    headers.set('X-Device-Platform', dev.platform);
  }

  const targetUrl = resolveApiUrl(path);

  // Render's free instance may need time to wake. Auth requests must still finish
  // or give the user an actionable error instead of hanging forever.
  const isOnboarding = path.startsWith('/api/auth/') || path.startsWith('/api/devices/');
  const controller = isOnboarding && !options.signal ? new AbortController() : null;
  const timeout = controller ? setTimeout(() => controller.abort(), 90_000) : undefined;
  let res: Response;
  let payload: any;
  try {
    res = await fetch(targetUrl, {
      ...options,
      headers,
      ...(cloudShellPreview ? { redirect: 'error' as const } : {}),
      ...(controller ? { signal: controller.signal } : {}),
    });
    try {
      payload = await res.json();
    } catch (err) {
      if (controller?.signal.aborted) throw err;
      if (res.ok && isOnboarding) {
        throw new ApiError('CabinetOra received an unexpected server response. Reopen the app and try again.', 502, 'INVALID_AUTH_RESPONSE');
      }
      payload = {};
    }
  } catch (err) {
    if (controller?.signal.aborted) {
      throw new ApiError('CabinetOra did not receive a response in time. If you created an account, check your email or use Sign In and Resend before trying to register again.', 504, 'AUTH_REQUEST_TIMEOUT');
    }
    if (err instanceof ApiError) throw err;
    if (isOnboarding) throw new ApiError('Could not connect to CabinetOra. Check your internet connection and try again.', 503, 'AUTH_NETWORK_ERROR');
    throw err;
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
  if (!res.ok) {
    const fallbackMessage =
      res.status === 403
        ? 'Authorization rejected (403). Please refresh the page, check your Portal Access role, or verify your email address.'
        : `Request failed (${res.status})`;
    throw new ApiError(
      typeof payload?.error === 'string' ? payload.error : fallbackMessage,
      res.status,
      typeof payload?.code === 'string' ? payload.code : undefined,
      payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : undefined,
    );
  }
  return payload as T;
}

// Auth & Account Onboarding
export async function apiGetAdminBootstrapStatus(): Promise<{
  needsBootstrap: boolean;
  hasAdmin: boolean;
}> {
  return request('/api/auth/admin/bootstrap-status');
}

export async function apiClaimAdminBootstrap(params: {
  fullName: string;
  email: string;
  password: string;
  phone?: string;
}): Promise<{ token: string; user: AuthUser }> {
  const dev = await getDeviceIdentityPayload();
  const data = await request<{ token: string; user: AuthUser }>(
    '/api/auth/admin/bootstrap-claim',
    {
      method: 'POST',
      body: JSON.stringify({ ...params, ...dev }),
    },
  );
  setAuthToken(data.token);
  return data;
}

export async function apiRegister(params: {
  email: string;
  password: string;
  fullName: string;
  phone: string;
  accountType: 'individual' | 'company';
  companyName?: string;
  organisationName?: string;
  acceptedTerms: boolean;
  billingTimezone?: string;
}): Promise<{
  requiresVerification: boolean;
  email: string;
  accountType: 'individual' | 'company';
  emailConfigured?: boolean;
  emailSent?: boolean;
  sandboxVerificationCode?: string;
}> {
  return request('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function apiResendVerification(email: string): Promise<{
  ok?: boolean;
  alreadyVerified?: boolean;
  emailConfigured?: boolean;
  emailSent?: boolean;
  sandboxVerificationCode?: string;
}> {
  return request('/api/auth/resend-verification', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function apiVerifyEmail(params: {
  email: string;
  code: string;
}): Promise<{
  verified: boolean;
  requiresDeviceRegistration: boolean;
  message?: string;
}> {
  return request('/api/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function apiRegisterDevice(params: {
  email: string;
  password: string;
}): Promise<{ token: string; user: AuthUser }> {
  const dev = await getDeviceIdentityPayload();
  const data = await request<{ token: string; user: AuthUser }>('/api/devices/register', {
    method: 'POST',
    body: JSON.stringify({ ...params, ...dev }),
  });
  setAuthToken(data.token);
  return data;
}

export async function apiGoogleLogin(params: {
  idToken: string;
  loginRole: 'client' | 'support_staff';
  existingPassword?: string;
  acceptedTerms: boolean;
}): Promise<{token: string; user: AuthUser}> {
  const dev = await getDeviceIdentityPayload();
  const data = await request<{token: string; user: AuthUser}>('/api/auth/google', {
    method: 'POST', body: JSON.stringify({...params, ...dev}),
  });
  setAuthToken(data.token);
  return data;
}

export async function apiLogin(params: {
  email: string;
  password: string;
  loginRole?: 'client' | 'admin' | 'support_staff';
  mfaCode?: string;
  registerDeviceIfNone?: boolean;
}): Promise<{
  token?: string;
  user?: AuthUser;
  requiresMfa?: boolean;
  totpEnabled?: boolean;
  message?: string;
  emailConfigured?: boolean;
  emailSent?: boolean;
  sandboxMfaCode?: string;
}> {
  const dev = await getDeviceIdentityPayload();
  const data = await request<{
    token?: string;
    user?: AuthUser;
    requiresMfa?: boolean;
    totpEnabled?: boolean;
    message?: string;
    emailConfigured?: boolean;
    emailSent?: boolean;
    sandboxMfaCode?: string;
  }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ ...params, ...dev }),
  });
  if (data.token) {
    setAuthToken(data.token);
  }
  return data;
}

export async function apiRequestAdminLoginEmailFallback(
  email: string,
  password: string,
): Promise<{
  ok: boolean;
  emailConfigured?: boolean;
  emailSent?: boolean;
  message: string;
  sandboxMfaCode?: string;
}> {
  return request('/api/auth/mfa/login-email-fallback', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export async function apiLogout(): Promise<void> {
  try {
    if (memoryToken) {
      await request('/api/auth/logout', { method: 'POST' });
    }
  } finally {
    setAuthToken(null);
  }
}

export async function apiGetMe(): Promise<{ user: AuthUser }> {
  return request('/api/auth/me');
}

export async function apiRequestPasswordReset(email: string): Promise<{
  ok: boolean;
  message: string;
  emailConfigured?: boolean;
  emailSent?: boolean;
}> {
  return request('/api/auth/password-reset/request', {
    method: 'POST',
    body: JSON.stringify({ email }),
  });
}

export async function apiConfirmPasswordReset(params: {
  resetToken: string;
  newPassword: string;
}): Promise<{ ok: boolean }> {
  return request('/api/auth/password-reset/confirm', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function apiRequestAdminStepUpMfa(forceEmail = false): Promise<{
  ok: boolean;
  totpEnabled?: boolean;
  emailSent?: boolean;
  message: string;
  sandboxMfaCode?: string;
}> {
  return request('/api/auth/mfa/stepup/request', {
    method: 'POST',
    body: JSON.stringify({ forceEmail }),
  });
}

export async function apiVerifyAdminStepUpMfa(code: string): Promise<{
  mfaToken: string;
  expiresInSeconds: number;
}> {
  const res = await request<{ mfaToken: string; expiresInSeconds: number }>(
    '/api/auth/mfa/stepup/verify',
    {
      method: 'POST',
      body: JSON.stringify({ code }),
    },
  );
  setAdminMfaToken(res.mfaToken);
  return res;
}

export async function apiSetupAdminTotp(): Promise<{
  secret: string;
  otpauthUrl: string;
}> {
  return request('/api/auth/mfa/totp/setup', { method: 'POST' });
}

export async function apiEnableAdminTotp(code: string): Promise<{
  ok: boolean;
  mfaToken: string;
  user: AuthUser;
}> {
  const res = await request<{ ok: boolean; mfaToken: string; user: AuthUser }>(
    '/api/auth/mfa/totp/enable',
    {
      method: 'POST',
      body: JSON.stringify({ code }),
    },
  );
  if (res.mfaToken) {
    setAdminMfaToken(res.mfaToken);
  }
  return res;
}

export async function apiDisableAdminTotp(): Promise<{
  ok: boolean;
  user: AuthUser;
}> {
  return request('/api/auth/mfa/totp/disable', { method: 'POST' });
}

// Device Transfers
export async function apiGetDeviceStatus(): Promise<{
  activeDevice: RegisteredDeviceRecord | null;
  devices: RegisteredDeviceRecord[];
  history: DeviceChangeRecord[];
  monthKey: string;
  deviceChangesThisMonth: number;
  freeDeviceChangesRemaining: number;
  extraDeviceChangeFee: number;
  currency: string;
  taxPercent: number;
}> {
  return request('/api/devices/status');
}

export async function apiRequestDeviceChange(params: {
  email: string;
  password: string;
}): Promise<{ transferred: boolean; token: string; user: AuthUser }> {
  const dev = await getDeviceIdentityPayload();
  const res = await request<{ transferred: boolean; token: string; user: AuthUser }>(
    '/api/devices/change/request',
    {
      method: 'POST',
      body: JSON.stringify({ ...params, ...dev }),
    },
  );
  if (res.token) setAuthToken(res.token);
  return res;
}

export async function apiCompletePaidDeviceChange(params: {
  email: string;
  password: string;
  paymentId: string;
}): Promise<{ transferred: boolean; token: string; user: AuthUser }> {
  const dev = await getDeviceIdentityPayload();
  const res = await request<{ transferred: boolean; token: string; user: AuthUser }>(
    '/api/devices/change/complete',
    {
      method: 'POST',
      body: JSON.stringify({ ...params, ...dev }),
    },
  );
  if (res.token) setAuthToken(res.token);
  return res;
}

// Pricing, Payments & Billing
export async function apiGetPricing(): Promise<{
  pricing: SubscriptionPricingConfig;
  packages: {
    pkg_5: { monthly: CompanyPricingBreakdown; annual: CompanyPricingBreakdown };
    pkg_10: { monthly: CompanyPricingBreakdown; annual: CompanyPricingBreakdown };
  };
}> {
  return request('/api/pricing');
}

export async function apiCalculateCompanyPricing(
  packageType: CompanyPackageType,
  seats: number,
  cycle: BillingCycle,
): Promise<{ breakdown: CompanyPricingBreakdown }> {
  const q = new URLSearchParams({
    packageType,
    seats: String(seats),
    cycle,
  });
  return request(`/api/pricing/calculate-company?${q.toString()}`);
}

export async function apiCreatePaymentCheckout(params: {
  purpose: 'subscription' | 'company_package' | 'extra_seats' | 'device_change' | 'renewal';
  billingCycle?: BillingCycle;
  packageType?: CompanyPackageType;
  seats?: number;
  addSeats?: number;
  companyName?: string;
  provider?: string;
  email?: string;
  password?: string;
}): Promise<{ payment: PaymentRecord; webhookUrl: string }> {
  const dev = await getDeviceIdentityPayload();
  return request('/api/payments/checkout', {
    method: 'POST',
    body: JSON.stringify({ ...params, ...dev }),
  });
}

export async function apiSandboxSettlePayment(
  paymentId: string,
  status: 'confirmed' | 'failed',
): Promise<{ ok: boolean; paymentStatus: string; invoice?: InvoiceRecord }> {
  return request('/api/payments/sandbox-settle', {
    method: 'POST',
    body: JSON.stringify({ paymentId, status }),
  });
}

export async function apiGetBillingSummary(): Promise<{
  subscription: SubscriptionState;
  pricing: SubscriptionPricingConfig;
  payments: PaymentRecord[];
  invoices: InvoiceRecord[];
}> {
  return request('/api/billing/summary');
}

// Company Licensing & Multi-User
export async function apiGetCompanyDashboard(): Promise<{
  company: CompanySummary;
  payments: PaymentRecord[];
  invoices: InvoiceRecord[];
  pricing: SubscriptionPricingConfig;
}> {
  return request('/api/company/dashboard');
}

export async function apiInviteCompanyEmployee(params: {
  fullName: string;
  email: string;
  companyRole: 'employee' | 'company_admin';
  companyId?: string;
}): Promise<{ company: CompanySummary; inviteId: string; sandboxInviteToken?: string }> {
  return request('/api/company/invite', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function apiAcceptCompanyInvite(params: {
  inviteToken: string;
  password: string;
  fullName?: string;
  phone?: string;
}): Promise<{ token: string; user: AuthUser }> {
  const dev = await getDeviceIdentityPayload();
  const data = await request<{ token: string; user: AuthUser }>(
    '/api/company/invites/accept',
    {
      method: 'POST',
      body: JSON.stringify({ ...params, ...dev }),
    },
  );
  setAuthToken(data.token);
  return data;
}

export async function apiRevokeCompanyMember(
  memberId: string,
): Promise<{ company: CompanySummary }> {
  return request(`/api/company/members/${encodeURIComponent(memberId)}/revoke`, {
    method: 'POST',
  });
}

export async function apiToggleDisableCompanyMember(
  memberId: string,
): Promise<{ company: CompanySummary }> {
  return request(`/api/company/members/${encodeURIComponent(memberId)}/toggle-disable`, {
    method: 'POST',
  });
}

// Notifications
export async function apiGetNotifications(): Promise<{ notifications: NotificationRecord[] }> {
  return request('/api/notifications');
}

export async function apiMarkNotificationRead(id?: string): Promise<void> {
  await request('/api/notifications/read', {
    method: 'POST',
    body: JSON.stringify({ id }),
  });
}

// Takelight AI Support & Human Ticketing
export async function apiGetMyTickets(): Promise<{
  tickets: SupportTicketRecord[];
  activeHumanTicket: SupportTicketRecord | null;
}> {
  return request('/api/support/my-tickets');
}

export async function apiSendSupportChat(params: {
  message: string;
  history: { senderRole: 'customer' | 'ai'; body: string; createdAt?: string }[];
  errorContext?: string;
}): Promise<{
  mode: 'ai' | 'human_ticket';
  escalated: boolean;
  reply: string;
  category?: SupportCategory;
  stepsSuggested?: string[];
  ticket?: SupportTicketRecord;
}> {
  return request('/api/support/chat', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function apiEscalateToHuman(params: {
  message: string;
  category?: SupportCategory;
  reason?: string;
  history?: { senderRole: 'customer' | 'ai'; body: string; createdAt?: string }[];
  errorContext?: string;
}): Promise<{ escalated: boolean; reply: string; ticket: SupportTicketRecord }> {
  return request('/api/support/escalate', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

// Support Agent Dashboard APIs
export async function apiAgentGetTickets(filters?: {
  status?: string;
  category?: string;
}): Promise<{
  tickets: (SupportTicketRecord & {
    customerAccountStatus?: string;
    customerDeviceName?: string | null;
  })[];
  agents: { id: string; fullName: string; email: string; role: UserRole }[];
}> {
  const q = new URLSearchParams();
  if (filters?.status) q.set('status', filters.status);
  if (filters?.category) q.set('category', filters.category);
  const qs = q.toString();
  return request(`/api/support/agent/tickets${qs ? `?${qs}` : ''}`);
}

export async function apiAgentAcceptTicket(
  ticketId: string,
): Promise<{ ticket: SupportTicketRecord }> {
  return request(`/api/support/agent/tickets/${encodeURIComponent(ticketId)}/accept`, {
    method: 'POST',
  });
}

export async function apiAgentReplyTicket(
  ticketId: string,
  body: string,
  isInternalNote = false,
): Promise<{ ticket: SupportTicketRecord }> {
  return request(`/api/support/agent/tickets/${encodeURIComponent(ticketId)}/reply`, {
    method: 'POST',
    body: JSON.stringify({ body, isInternalNote }),
  });
}

export async function apiAgentUpdateTicketStatus(
  ticketId: string,
  status: SupportTicketStatus,
): Promise<{ ticket: SupportTicketRecord }> {
  return request(`/api/support/agent/tickets/${encodeURIComponent(ticketId)}/status`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  });
}

export async function apiAgentAssignTicket(
  ticketId: string,
  agentId: string,
): Promise<{ ticket: SupportTicketRecord }> {
  return request(`/api/support/agent/tickets/${encodeURIComponent(ticketId)}/assign`, {
    method: 'POST',
    body: JSON.stringify({ agentId }),
  });
}

// Admin Console APIs
export async function apiAdminGetOverview(): Promise<{
  stats: {
    totalUsers: number;
    totalCompanies: number;
    activeSubscriptions: number;
    registeredDevices: number;
    openSupportTickets: number;
    escalatedToAdminTickets: number;
    totalRevenue: number;
    currency: string;
    criticalAlertsCount: number;
  };
  pricing: SubscriptionPricingConfig;
  users: AuthUser[];
  companies: CompanySummary[];
  devices: RegisteredDeviceRecord[];
  deviceHistory: DeviceChangeRecord[];
  payments: PaymentRecord[];
  invoices: InvoiceRecord[];
  notifications: NotificationRecord[];
}> {
  return request('/api/admin/overview');
}

export async function apiAdminGetAuditLogs(): Promise<{
  auditLogs: SecurityAuditLogRecord[];
}> {
  return request('/api/admin/audit-logs');
}

export async function apiAdminUpdatePricing(
  pricing: Partial<SubscriptionPricingConfig>,
): Promise<{ pricing: SubscriptionPricingConfig }> {
  return request('/api/admin/pricing', {
    method: 'PUT',
    body: JSON.stringify({ pricing }),
  });
}

export async function apiAdminCreateStaff(params: {
  fullName: string;
  email: string;
  password: string;
  role: 'support_staff' | 'admin';
  phone?: string;
}): Promise<{ user: AuthUser }> {
  return request('/api/admin/staff', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function apiAdminRevokeOwnDevice(deviceId: string): Promise<{ ok: boolean }> {
  return request(`/api/admin/devices/self/${encodeURIComponent(deviceId)}/revoke`, { method: 'POST' });
}

export async function apiAdminOverrideDeviceReset(
  userId: string,
): Promise<{ ok: boolean; user: AuthUser }> {
  return request(`/api/admin/devices/${encodeURIComponent(userId)}/override-reset`, {
    method: 'POST',
  });
}

export async function apiAdminUpdateUserStatus(
  userId: string,
  status: 'active' | 'suspended' | 'locked',
): Promise<{ user: AuthUser }> {
  return request(`/api/admin/users/${encodeURIComponent(userId)}/status`, {
    method: 'POST',
    body: JSON.stringify({ status }),
  });
}

export async function apiAdminUpdateCompanySeats(
  companyId: string,
  seatLimit: number,
): Promise<{ company: CompanySummary }> {
  return request(`/api/admin/companies/${encodeURIComponent(companyId)}/seats`, {
    method: 'POST',
    body: JSON.stringify({ seatLimit }),
  });
}

export async function apiAdminManualSubscription(params: {
  targetType: 'user' | 'company';
  targetId: string;
  plan: 'monthly' | 'annual';
  expiresOn: string;
  reason: string;
}): Promise<{ok: boolean}> {
  return request('/api/admin/subscriptions/manual-activate', {
    method: 'POST', body: JSON.stringify(params),
  });
}

// Existing Company, Projects & Palette APIs
export async function apiUpdateCompany(
  company: Partial<CompanyProfile>,
): Promise<{ company: CompanyProfile; user: AuthUser }> {
  return request('/api/company', {
    method: 'PUT',
    body: JSON.stringify(company),
  });
}

export async function apiListProjects(): Promise<Project[]> {
  const res = await request<{ projects: Project[] }>('/api/projects');
  return res.projects;
}

export async function apiSaveProject(
  project: Project,
): Promise<{ project: Project; user: AuthUser }> {
  return request('/api/projects', {
    method: 'POST',
    body: JSON.stringify({ project }),
  });
}

export async function apiDeleteProject(
  projectId: string,
): Promise<{ ok: boolean; user: AuthUser }> {
  return request(`/api/projects/${encodeURIComponent(projectId)}`, {
    method: 'DELETE',
  });
}

export async function apiGetPalettes(): Promise<MelamineColor[] | null> {
  const res = await request<{ colors: MelamineColor[] | null }>('/api/palettes');
  return res.colors;
}

export async function apiSavePalettes(colors: MelamineColor[]): Promise<void> {
  await request('/api/palettes', {
    method: 'PUT',
    body: JSON.stringify({ colors }),
  });
}
