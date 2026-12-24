import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type {
  AccountType,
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
  SecurityAuditLogRecord,
  SubscriptionPricingConfig,
  SupportCategory,
  SupportMessageRecord,
  SupportTicketRecord,
  UserRole,
} from '../src/types.ts';

export const DATA_DIR = path.resolve(process.cwd(), '.data');
export const STORE_PATH = path.join(DATA_DIR, 'store.json');

function resolveServerSecret(name: string): string {
  const configured = process.env[name]?.trim();

  if (configured) {
    if (process.env.NODE_ENV === 'production' && configured.length < 32) {
      throw new Error(`${name} must contain at least 32 characters in production.`);
    }
    return configured;
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error(`${name} must be explicitly configured in production.`);
  }

  return crypto.randomBytes(32).toString('hex');
}

export const SESSION_SECRET = resolveServerSecret('SESSION_SECRET');
export const PAYMENT_WEBHOOK_SECRET = resolveServerSecret('PAYMENT_WEBHOOK_SECRET');

export const TOKEN_TTL_MS = 1000 * 60 * 60 * 24 * 30;
export const MAX_LOGO_CHARS = 1_500_000;

export interface StoredCompanyProfile {
  organisationName: string;
  details: string;
  phone: string;
  email: string;
  logoDataUrl: string | null;
}

export interface StoredSubscription {
  plan: 'free' | 'monthly' | 'annual';
  status: 'trial' | 'active' | 'grace_period' | 'expired' | 'cancelled';
  renewedAt: string | null;
  expiresAt: string | null;
  graceEndsAt?: string | null;
  lastExpiryNoticeFor?: string | null;
}

export interface StoredUser {
  id: string;
  email: string;
  fullName: string;
  phone: string;
  role: UserRole;
  accountType: AccountType;
  companyId: string | null;
  emailVerified: boolean;
  verificationCodeHash: string | null;
  verificationExpiresAt: string | null;
  passwordResetTokenHash: string | null;
  passwordResetExpiresAt: string | null;
  mfaEnabled: boolean;
  mfaCodeHash: string | null;
  mfaExpiresAt: string | null;
  totpEnabled?: boolean;
  totpSecret?: string | null;
  totpPendingSecret?: string | null;
  billingTimezone: string;
  status: 'pending_verification' | 'active' | 'suspended' | 'locked';
  failedLoginAttempts: number;
  lockedUntil: string | null;
  passwordSalt: string;
  passwordHash: string;
  company: StoredCompanyProfile;
  subscription: StoredSubscription;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface StoredUserRoleAssignment {
  userId: string;
  role: UserRole;
  assignedBy: string;
  assignedAt: string;
}

export interface StoredDevice extends RegisteredDeviceRecord {
  publicKeyJwk?: JsonWebKey | null;
  webAuthnCredentialId?: string | null;
}

export interface StoredSession {
  id: string;
  userId: string;
  role: UserRole;
  deviceId: string | null;
  installationId: string | null;
  tokenHash: string;
  active: boolean;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  revokedReason?: string;
}

export interface StoredCompany {
  id: string;
  name: string;
  ownerUserId: string;
  packageType: CompanyPackageType;
  seatLimit: number;
  billingCycle: BillingCycle;
  subscription: StoredSubscription;
  createdAt: string;
}

export interface StoredCompanyMember {
  id: string;
  companyId: string;
  userId: string | null;
  email: string;
  fullName: string;
  companyRole: 'company_admin' | 'employee';
  status: 'invited' | 'active' | 'disabled' | 'revoked';
  inviteTokenHash: string | null;
  invitedAt: string;
  joinedAt: string | null;
  revokedAt: string | null;
  lastLoginAt: string | null;
}

export interface StoredCompanyLicence {
  id: string;
  companyId: string;
  seatNumber: number;
  assignedMemberId: string | null;
  assignedUserId: string | null;
  status: 'available' | 'assigned';
  assignedAt: string | null;
}

export interface StoredPayment extends PaymentRecord {
  metadata?: Record<string, unknown>;
}

export interface StoredProjectRecord {
  id: string;
  userId: string;
  companyId?: string | null;
  data: Record<string, unknown>;
  updatedAt: string;
}

export interface StoreSchema {
  users: StoredUser[];
  userRoles: StoredUserRoleAssignment[];
  registeredDevices: StoredDevice[];
  deviceChangeHistory: DeviceChangeRecord[];
  sessions: StoredSession[];
  companies: StoredCompany[];
  companyMembers: StoredCompanyMember[];
  companyLicences: StoredCompanyLicence[];
  pricingConfig: SubscriptionPricingConfig;
  payments: StoredPayment[];
  invoices: InvoiceRecord[];
  supportTickets: SupportTicketRecord[];
  supportMessages: SupportMessageRecord[];
  supportAgents: { userId: string; email: string; fullName: string; active: boolean }[];
  securityAuditLogs: SecurityAuditLogRecord[];
  notificationRecords: NotificationRecord[];
  projects: StoredProjectRecord[];
  customPalettes: Record<string, unknown[]>;
}

export function defaultPricingConfig(): SubscriptionPricingConfig {
  return {
    currency: 'ZAR',
    taxPercent: 15,
    gracePeriodDays: 7,
    individualMonthlyPrice: 499,
    individualAnnualPrice: 4990,
    company5MonthlyPrice: 1995,
    company5AnnualPrice: 19950,
    company10MonthlyPrice: 3490,
    company10AnnualPrice: 34900,
    company10PlusPerSeatMonthlyPrice: 310,
    company10PlusPerSeatAnnualPrice: 3100,
    company10PlusVolumeDiscountPercent: 35,
    extraDeviceChangeFee: 149,
    deviceChangeSubscriptionDurationDays: 30,
    promoLabel: 'Standard Workshop Pricing',
    promoDiscountPercent: 0,
    enabledPaymentMethods: ['card_gateway', 'eft_instant'],
    notificationTiming: {
      expiryReminderDaysBefore: [7, 3, 1],
      sendWelcomeEmail: true,
      sendSecurityAlerts: true,
    },
  };
}

export function ensureStore(): StoreSchema {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial: StoreSchema = {
      users: [],
      userRoles: [],
      registeredDevices: [],
      deviceChangeHistory: [],
      sessions: [],
      companies: [],
      companyMembers: [],
      companyLicences: [],
      pricingConfig: defaultPricingConfig(),
      payments: [],
      invoices: [],
      supportTickets: [],
      supportMessages: [],
      supportAgents: [],
      securityAuditLogs: [],
      notificationRecords: [],
      projects: [],
      customPalettes: {},
    };
    saveStore(initial);
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as Partial<StoreSchema>;
    return {
      users: Array.isArray(parsed.users) ? parsed.users : [],
      userRoles: Array.isArray(parsed.userRoles) ? parsed.userRoles : [],
      registeredDevices: Array.isArray(parsed.registeredDevices) ? parsed.registeredDevices : [],
      deviceChangeHistory: Array.isArray(parsed.deviceChangeHistory) ? parsed.deviceChangeHistory : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      companies: Array.isArray(parsed.companies) ? parsed.companies : [],
      companyMembers: Array.isArray(parsed.companyMembers) ? parsed.companyMembers : [],
      companyLicences: Array.isArray(parsed.companyLicences) ? parsed.companyLicences : [],
      pricingConfig:
        parsed.pricingConfig && typeof parsed.pricingConfig === 'object'
          ? { ...defaultPricingConfig(), ...parsed.pricingConfig }
          : defaultPricingConfig(),
      payments: Array.isArray(parsed.payments) ? parsed.payments : [],
      invoices: Array.isArray(parsed.invoices) ? parsed.invoices : [],
      supportTickets: Array.isArray(parsed.supportTickets) ? parsed.supportTickets : [],
      supportMessages: Array.isArray(parsed.supportMessages) ? parsed.supportMessages : [],
      supportAgents: Array.isArray(parsed.supportAgents) ? parsed.supportAgents : [],
      securityAuditLogs: Array.isArray(parsed.securityAuditLogs) ? parsed.securityAuditLogs : [],
      notificationRecords: Array.isArray(parsed.notificationRecords) ? parsed.notificationRecords : [],
      projects: Array.isArray(parsed.projects) ? parsed.projects : [],
      customPalettes:
        parsed.customPalettes && typeof parsed.customPalettes === 'object'
          ? parsed.customPalettes
          : {},
    };
  } catch {
    const fallback: StoreSchema = {
      users: [],
      userRoles: [],
      registeredDevices: [],
      deviceChangeHistory: [],
      sessions: [],
      companies: [],
      companyMembers: [],
      companyLicences: [],
      pricingConfig: defaultPricingConfig(),
      payments: [],
      invoices: [],
      supportTickets: [],
      supportMessages: [],
      supportAgents: [],
      securityAuditLogs: [],
      notificationRecords: [],
      projects: [],
      customPalettes: {},
    };
    saveStore(fallback);
    return fallback;
  }
}

export function saveStore(store: StoreSchema): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  const tmpPath = `${STORE_PATH}.${crypto.randomUUID()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

export function verifyPassword(password: string, salt: string, storedHash: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function hashOpaqueToken(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function generateNumericCode(digits = 6): string {
  const max = 10 ** digits;
  const min = 10 ** (digits - 1);
  return String(crypto.randomInt(min, max));
}

export function signSessionToken(sessionId: string, userId: string, role: UserRole): string {
  const payload = Buffer.from(
    JSON.stringify({ sid: sessionId, uid: userId, role, exp: Date.now() + TOKEN_TTL_MS }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

export function verifySessionToken(
  token: string,
): { sid: string; uid: string; role: UserRole } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      sid?: string;
      uid?: string;
      role?: UserRole;
      exp?: number;
    };
    if (
      !decoded.sid ||
      !decoded.uid ||
      !decoded.role ||
      typeof decoded.exp !== 'number' ||
      Date.now() > decoded.exp
    ) {
      return null;
    }
    return { sid: decoded.sid, uid: decoded.uid, role: decoded.role };
  } catch {
    return null;
  }
}

export function signWebhookPayload(rawPayload: string): string {
  return crypto.createHmac('sha256', PAYMENT_WEBHOOK_SECRET).update(rawPayload).digest('hex');
}

export function verifyWebhookSignature(rawPayload: string, signature: string): boolean {
  if (!/^[a-fA-F0-9]{64}$/.test(signature)) return false;
  const expected = signWebhookPayload(rawPayload);
  const sigBuf = Buffer.from(signature, 'hex');
  const expBuf = Buffer.from(expected, 'hex');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

export function getMonthKeyInTimezone(timeZone: string, date = new Date()): string {
  const safeTz = (() => {
    try {
      Intl.DateTimeFormat('en-CA', { timeZone: timeZone || 'UTC' }).format(date);
      return timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  })();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: safeTz,
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? String(date.getUTCFullYear());
  const month =
    parts.find((p) => p.type === 'month')?.value ??
    String(date.getUTCMonth() + 1).padStart(2, '0');
  return `${year}-${month}`;
}

export function evaluateSubscriptionState(
  sub: StoredSubscription,
  gracePeriodDays: number,
  freeProjectsUsed: number,
): AuthUser['subscription'] {
  const nowMs = Date.now();
  if (sub.plan === 'free') {
    return {
      plan: 'free',
      status: 'trial',
      freeProjectsUsed,
      freeProjectLimit: 1,
      renewedAt: sub.renewedAt,
      expiresAt: sub.expiresAt,
      graceEndsAt: null,
    };
  }
  const expMs = sub.expiresAt ? new Date(sub.expiresAt).getTime() : Infinity;
  const graceMs = Math.max(0, gracePeriodDays) * 86_400_000;
  const graceEndMs = Number.isFinite(expMs) ? expMs + graceMs : Infinity;
  const graceEndsAt = Number.isFinite(graceEndMs) ? new Date(graceEndMs).toISOString() : null;

  if (sub.status === 'cancelled' && nowMs > expMs) {
    return {
      plan: 'free',
      status: 'cancelled',
      freeProjectsUsed,
      freeProjectLimit: 1,
      renewedAt: sub.renewedAt,
      expiresAt: sub.expiresAt,
      graceEndsAt,
    };
  }

  if (nowMs <= expMs) {
    return {
      plan: sub.plan,
      status: 'active',
      freeProjectsUsed,
      freeProjectLimit: 1,
      renewedAt: sub.renewedAt,
      expiresAt: sub.expiresAt,
      graceEndsAt,
    };
  }

  if (nowMs <= graceEndMs) {
    return {
      plan: sub.plan,
      status: 'grace_period',
      freeProjectsUsed,
      freeProjectLimit: 1,
      renewedAt: sub.renewedAt,
      expiresAt: sub.expiresAt,
      graceEndsAt,
    };
  }

  return {
    plan: 'free',
    status: 'expired',
    freeProjectsUsed,
    freeProjectLimit: 1,
    renewedAt: sub.renewedAt,
    expiresAt: sub.expiresAt,
    graceEndsAt,
  };
}

export function calculateCompanyPricingBreakdown(
  pricing: SubscriptionPricingConfig,
  packageType: CompanyPackageType,
  requestedSeats: number,
  billingCycle: BillingCycle,
): CompanyPricingBreakdown {
  const seatCount =
    packageType === 'pkg_5'
      ? 5
      : packageType === 'pkg_10'
        ? 10
        : Math.max(10, Math.round(requestedSeats || 10));

  const unitIndividual =
    billingCycle === 'monthly' ? pricing.individualMonthlyPrice : pricing.individualAnnualPrice;
  const normalPrice = Math.round(unitIndividual * seatCount * 100) / 100;

  let basePackagePrice = normalPrice;
  if (packageType === 'pkg_5') {
    basePackagePrice =
      billingCycle === 'monthly' ? pricing.company5MonthlyPrice : pricing.company5AnnualPrice;
  } else if (packageType === 'pkg_10') {
    basePackagePrice =
      billingCycle === 'monthly' ? pricing.company10MonthlyPrice : pricing.company10AnnualPrice;
  } else {
    const perSeat =
      billingCycle === 'monthly'
        ? pricing.company10PlusPerSeatMonthlyPrice
        : pricing.company10PlusPerSeatAnnualPrice;
    basePackagePrice = perSeat * seatCount;
  }

  const promoFactor = Math.max(0, Math.min(90, pricing.promoDiscountPercent || 0)) / 100;
  const finalPriceExclTax = Math.max(
    0,
    Math.round(basePackagePrice * (1 - promoFactor) * 100) / 100,
  );
  const discountAmount = Math.max(0, Math.round((normalPrice - finalPriceExclTax) * 100) / 100);
  const discountPercent =
    normalPrice > 0 ? Math.round((discountAmount / normalPrice) * 1000) / 10 : 0;
  const taxAmount = Math.round(finalPriceExclTax * (pricing.taxPercent / 100) * 100) / 100;
  const finalPriceInclTax = Math.round((finalPriceExclTax + taxAmount) * 100) / 100;
  const costPerEmployee =
    seatCount > 0 ? Math.round((finalPriceExclTax / seatCount) * 100) / 100 : 0;

  return {
    packageType,
    seatCount,
    billingCycle,
    currency: pricing.currency,
    normalPrice,
    discountPercent,
    discountAmount,
    finalPriceExclTax,
    taxAmount,
    finalPriceInclTax,
    totalSavings: discountAmount,
    costPerEmployee,
  };
}

export function appendAuditLog(
  store: StoreSchema,
  entry: Omit<SecurityAuditLogRecord, 'id' | 'timestamp'>,
): void {
  store.securityAuditLogs.unshift({
    id: `aud_${crypto.randomUUID()}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (store.securityAuditLogs.length > 2000) {
    store.securityAuditLogs.length = 2000;
  }
}

export function dispatchNotification(
  store: StoreSchema,
  params: {
    userId: string;
    recipientEmail: string;
    category: string;
    subject: string;
    bodyPreview: string;
    channels?: ('email' | 'in_app')[];
  },
): void {
  const channels = params.channels ?? ['email', 'in_app'];
  const now = new Date().toISOString();
  for (const channel of channels) {
    store.notificationRecords.unshift({
      id: `ntf_${crypto.randomUUID()}`,
      userId: params.userId,
      recipientEmail: params.recipientEmail,
      channel,
      category: params.category,
      subject: params.subject,
      bodyPreview: params.bodyPreview,
      read: channel === 'email',
      createdAt: now,
    });
  }
  if (store.notificationRecords.length > 3000) {
    store.notificationRecords.length = 3000;
  }
}

export function getUserEffectiveRole(store: StoreSchema, user: StoredUser): UserRole {
  const roleRow = store.userRoles.find((r) => r.userId === user.id);
  return roleRow?.role ?? user.role;
}

export function getDeviceTransferQuotaForUser(store: StoreSchema, user: StoredUser) {
  const monthKey = getMonthKeyInTimezone(user.billingTimezone || 'UTC');
  const changesThisMonth = store.deviceChangeHistory.filter(
    (h) =>
      h.userId === user.id &&
      h.billingMonthKey === monthKey &&
      !h.adminOverrideByUserId &&
      h.reason !== 'initial_registration',
  );
  const freeUsedThisMonth = changesThisMonth.some((h) => h.isFree);
  return {
    monthKey,
    totalChangesThisMonth: changesThisMonth.length,
    freeDeviceChangesRemaining: freeUsedThisMonth ? 0 : 1,
  };
}

export function sanitizeDevice(device: StoredDevice): RegisteredDeviceRecord {
  return {
    id: device.id,
    userId: device.userId,
    installationId: device.installationId,
    deviceName: device.deviceName,
    platformLabel: device.platformLabel,
    hasHardwareKey: device.hasHardwareKey,
    hasPasskey: device.hasPasskey,
    status: device.status,
    activatedAt: device.activatedAt,
    lastActiveAt: device.lastActiveAt,
    revokedAt: device.revokedAt,
    revokedReason: device.revokedReason,
  };
}

export function buildPublicUser(store: StoreSchema, user: StoredUser): AuthUser {
  const projectCount = store.projects.filter((p) => p.userId === user.id).length;
  const company = user.companyId
    ? store.companies.find((c) => c.id === user.companyId)
    : undefined;
  const effectiveSubSource = company ? company.subscription : user.subscription;
  const subState = evaluateSubscriptionState(
    effectiveSubSource,
    store.pricingConfig.gracePeriodDays,
    projectCount,
  );
  const activeDevice =
    store.registeredDevices.find((d) => d.userId === user.id && d.status === 'active') ?? null;
  const quota = getDeviceTransferQuotaForUser(store, user);

  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    role: getUserEffectiveRole(store, user),
    accountType: user.accountType,
    companyId: user.companyId,
    emailVerified: user.emailVerified,
    mfaEnabled: user.mfaEnabled,
    totpEnabled: Boolean(user.totpEnabled && user.totpSecret),
    billingTimezone: user.billingTimezone || 'UTC',
    status: user.status,
    company: user.company,
    subscription: subState,
    activeDevice: activeDevice ? sanitizeDevice(activeDevice) : null,
    deviceChangesThisMonth: quota.totalChangesThisMonth,
    freeDeviceChangesRemaining: quota.freeDeviceChangesRemaining,
    createdAt: user.createdAt,
  };
}

export function buildCompanySummary(store: StoreSchema, companyId: string): CompanySummary | null {
  const company = store.companies.find((c) => c.id === companyId);
  if (!company) return null;
  const membersRaw = store.companyMembers.filter((m) => m.companyId === company.id);
  const members = membersRaw.map((m) => {
    const dev = m.userId
      ? store.registeredDevices.find((d) => d.userId === m.userId && d.status === 'active')
      : undefined;
    return {
      id: m.id,
      companyId: m.companyId,
      userId: m.userId,
      email: m.email,
      fullName: m.fullName,
      companyRole: m.companyRole,
      status: m.status,
      invitedAt: m.invitedAt,
      joinedAt: m.joinedAt,
      revokedAt: m.revokedAt,
      lastLoginAt: m.lastLoginAt,
      activeDeviceName: dev?.deviceName ?? null,
      activeDeviceActivatedAt: dev?.activatedAt ?? null,
    };
  });
  const licences = store.companyLicences
    .filter((l) => l.companyId === company.id)
    .sort((a, b) => a.seatNumber - b.seatNumber);
  const seatsUsed = licences.filter((l) => l.status === 'assigned').length;
  const seatsAvailable = Math.max(0, company.seatLimit - seatsUsed);

  return {
    id: company.id,
    name: company.name,
    packageType: company.packageType,
    seatLimit: company.seatLimit,
    seatsUsed,
    seatsAvailable,
    members,
    licences,
    subscription: evaluateSubscriptionState(
      company.subscription,
      store.pricingConfig.gracePeriodDays,
      0,
    ),
  };
}

export function generateTicketNumber(store: StoreSchema): string {
  const year = new Date().getFullYear();
  const nextSeq = store.supportTickets.length + 1;
  return `TL-${year}-${String(nextSeq).padStart(4, '0')}`;
}

export function generateInvoiceNumber(store: StoreSchema): string {
  const year = new Date().getFullYear();
  const nextSeq = store.invoices.length + 1;
  return `INV-${year}-${String(nextSeq).padStart(5, '0')}`;
}

export function sanitizeSupportCategory(val: unknown): SupportCategory {
  const allowed: SupportCategory[] = [
    'general',
    'design_help',
    'cutting_list',
    'payment',
    'security',
    'missing_data',
    'bug',
  ];
  return typeof val === 'string' && allowed.includes(val as SupportCategory)
    ? (val as SupportCategory)
    : 'general';
}

export function seedInitialAdminIfConfigured(store: StoreSchema): void {
  const bootstrapPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim();
  if (!bootstrapPassword || bootstrapPassword.length < 8) return;

  const email = (process.env.ADMIN_BOOTSTRAP_EMAIL || 'admin@takelight.co.za')
    .trim()
    .toLowerCase();
  if (!email || !email.includes('@')) return;

  const now = new Date().toISOString();
  const salt = crypto.randomBytes(16).toString('hex');
  const existingByEmail = store.users.find((u) => u.email === email);

  if (existingByEmail) {
    existingByEmail.role = 'admin';
    existingByEmail.emailVerified = true;
    existingByEmail.mfaEnabled = true;
    existingByEmail.status = 'active';
    existingByEmail.failedLoginAttempts = 0;
    existingByEmail.lockedUntil = null;
    existingByEmail.passwordSalt = salt;
    existingByEmail.passwordHash = hashPassword(bootstrapPassword, salt);

    if (!store.userRoles.some((r) => r.userId === existingByEmail.id && r.role === 'admin')) {
      store.userRoles.push({
        userId: existingByEmail.id,
        role: 'admin',
        assignedBy: 'bootstrap_env',
        assignedAt: now,
      });
    }
    appendAuditLog(store, {
      actorUserId: existingByEmail.id,
      actorEmail: email,
      actorRole: 'admin',
      eventType: 'ADMIN_BOOTSTRAP_SYNCED',
      severity: 'info',
      summary: 'Administrator credentials synced from environment bootstrap secrets',
      details: 'MFA enabled on administrator account.',
    });
    saveStore(store);
    return;
  }

  const adminId = `usr_${crypto.randomUUID()}`;
  const adminUser: StoredUser = {
    id: adminId,
    email,
    fullName: 'CABINETORA Platform Admin',
    phone: '',
    role: 'admin',
    accountType: 'individual',
    companyId: null,
    emailVerified: true,
    verificationCodeHash: null,
    verificationExpiresAt: null,
    passwordResetTokenHash: null,
    passwordResetExpiresAt: null,
    mfaEnabled: true,
    mfaCodeHash: null,
    mfaExpiresAt: null,
    billingTimezone: 'Africa/Johannesburg',
    status: 'active',
    failedLoginAttempts: 0,
    lockedUntil: null,
    passwordSalt: salt,
    passwordHash: hashPassword(bootstrapPassword, salt),
    company: {
      organisationName: 'CABINETORA Administration',
      details: 'Platform Administration',
      phone: '',
      email,
      logoDataUrl: null,
    },
    subscription: {
      plan: 'annual',
      status: 'active',
      renewedAt: now,
      expiresAt: new Date(Date.now() + 3650 * 86_400_000).toISOString(),
    },
    createdAt: now,
    lastLoginAt: null,
  };
  store.users.push(adminUser);
  store.userRoles.push({
    userId: adminId,
    role: 'admin',
    assignedBy: 'bootstrap_env',
    assignedAt: now,
  });
  appendAuditLog(store, {
    actorUserId: adminId,
    actorEmail: email,
    actorRole: 'admin',
    eventType: 'ADMIN_BOOTSTRAP_SEEDED',
    severity: 'info',
    summary: 'Initial administrator account configured from environment bootstrap',
    details: 'MFA enabled on administrator account.',
  });
  saveStore(store);
}

export function syncCompanySeatsAndLicences(
  store: StoreSchema,
  company: StoredCompany,
  targetSeatCount: number,
): void {
  company.seatLimit = targetSeatCount;
  const existingLicences = store.companyLicences.filter((l) => l.companyId === company.id);
  const existingMax = existingLicences.reduce((m, l) => Math.max(m, l.seatNumber), 0);
  for (let s = existingMax + 1; s <= targetSeatCount; s++) {
    store.companyLicences.push({
      id: `lic_${crypto.randomUUID()}`,
      companyId: company.id,
      seatNumber: s,
      assignedMemberId: null,
      assignedUserId: null,
      status: 'available',
      assignedAt: null,
    });
  }
}
