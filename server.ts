import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type {
  BillingCycle,
  CompanyPackageType,
  SupportCategory,
  SupportTicketStatus,
  UserRole,
} from './src/types.ts';
import { runAiFirstResponder } from './server/aiSupport.ts';
import { isEmailTransportConfigured, sendTransactionalEmail } from './server/email.ts';
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from './server/totp.ts';
import {
  SESSION_SECRET,
  MAX_LOGO_CHARS,
  appendAuditLog,
  buildCompanySummary,
  buildPublicUser,
  calculateCompanyPricingBreakdown,
  dispatchNotification,
  ensureStore,
  evaluateSubscriptionState,
  generateInvoiceNumber,
  generateNumericCode,
  generateTicketNumber,
  getDeviceTransferQuotaForUser,
  getMonthKeyInTimezone,
  getUserEffectiveRole,
  hashOpaqueToken,
  hashPassword,
  sanitizeDevice,
  sanitizeSupportCategory,
  saveStore,
  seedInitialAdminIfConfigured,
  signSessionToken,
  signWebhookPayload,
  syncCompanySeatsAndLicences,
  verifyPassword,
  verifySessionToken,
  verifyWebhookSignature,
  type StoreSchema,
  type StoredCompany,
  type StoredDevice,
  type StoredUser,
} from './server/store.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_NON_PROD = process.env.NODE_ENV !== 'production';
const APP_URL =
  process.env.APP_URL && process.env.APP_URL.startsWith('http') && !process.env.APP_URL.includes('MY_APP_URL')
    ? process.env.APP_URL.replace(/\/+$/, '')
    : `http://localhost:${PORT}`;

function resolvePublicAppUrl(req: Request): string {
  const configured = process.env.APP_URL?.trim();
  if (configured && configured.startsWith('http') && !configured.includes('MY_APP_URL')) {
    return configured.replace(/\/+$/, '');
  }
  const forwardedProto =
    typeof req.headers['x-forwarded-proto'] === 'string'
      ? req.headers['x-forwarded-proto'].split(',')[0].trim()
      : req.protocol || 'https';
  const forwardedHost =
    typeof req.headers['x-forwarded-host'] === 'string'
      ? req.headers['x-forwarded-host'].split(',')[0].trim()
      : req.get('host');
  if (forwardedHost) {
    return `${forwardedProto}://${forwardedHost}`;
  }
  return APP_URL;
}

async function deliverAuthEmail(
  store: StoreSchema,
  params: {
    userId: string;
    recipientEmail: string;
    category: string;
    subject: string;
    bodyPreview: string;
    channels?: ('email' | 'in_app')[];
  },
) {
  dispatchNotification(store, params);
  try {
    return await sendTransactionalEmail({
      to: params.recipientEmail,
      subject: params.subject,
      text: params.bodyPreview,
    });
  } catch (err) {
    return {
      sent: false,
      configured: isEmailTransportConfigured(),
      provider: 'none' as const,
      error: err instanceof Error ? err.message : 'Email delivery error',
    };
  }
}

interface AuthedRequest extends Request {
  userId?: string;
  sessionId?: string;
  userRole?: UserRole;
  deviceId?: string;
  rawBody?: string;
}

const loginRateLimits = new Map<string, { count: number; windowStartMs: number }>();

function checkRateLimit(key: string, maxAttempts = 12, windowMs = 15 * 60_000): boolean {
  const now = Date.now();
  const entry = loginRateLimits.get(key);
  if (!entry || now - entry.windowStartMs > windowMs) {
    loginRateLimits.set(key, { count: 1, windowStartMs: now });
    return true;
  }
  entry.count += 1;
  return entry.count <= maxAttempts;
}

function clearRateLimit(key: string): void {
  loginRateLimits.delete(key);
}

function validateLogoDataUrl(raw: unknown): string | null {
  if (raw === null || raw === undefined || raw === '') return null;
  if (typeof raw !== 'string') throw new Error('Invalid logo format');
  if (raw.length > MAX_LOGO_CHARS) throw new Error('Logo image is too large (max ~1 MB)');
  const okPrefix =
    raw.startsWith('data:image/png;base64,') ||
    raw.startsWith('data:image/jpeg;base64,') ||
    raw.startsWith('data:image/webp;base64,') ||
    raw.startsWith('data:image/svg+xml;base64,');
  if (!okPrefix) throw new Error('Logo must be a PNG, JPG, WebP, or SVG image');
  return raw;
}

function validatePasswordStrength(password: string): string | null {
  if (password.length < 8) return 'Password must be at least 8 characters long.';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include both letters and numbers.';
  }
  return null;
}

function extractDeviceFromReq(req: Request): {
  installationId: string;
  deviceName: string;
  platform: string;
  publicKeyJwk: JsonWebKey | null;
} {
  const headerId =
    typeof req.headers['x-device-id'] === 'string' ? req.headers['x-device-id'].trim() : '';
  const bodyId =
    typeof req.body?.installationId === 'string' ? req.body.installationId.trim() : '';
  const installationId = (bodyId || headerId).slice(0, 140);

  const headerName =
    typeof req.headers['x-device-name'] === 'string' ? req.headers['x-device-name'].trim() : '';
  const bodyName = typeof req.body?.deviceName === 'string' ? req.body.deviceName.trim() : '';
  const deviceName = (bodyName || headerName || 'Unknown Browser Device').slice(0, 140);

  const headerPlatform =
    typeof req.headers['x-device-platform'] === 'string'
      ? req.headers['x-device-platform'].trim()
      : '';
  const bodyPlatform = typeof req.body?.platform === 'string' ? req.body.platform.trim() : '';
  const platform = (bodyPlatform || headerPlatform || 'web').slice(0, 60);

  let publicKeyJwk: JsonWebKey | null = null;
  const rawPub = req.body?.publicKeyJwk ?? req.headers['x-device-pubkey'];
  if (typeof rawPub === 'string' && rawPub.trim()) {
    try {
      publicKeyJwk = JSON.parse(rawPub) as JsonWebKey;
    } catch {
      publicKeyJwk = null;
    }
  } else if (rawPub && typeof rawPub === 'object') {
    publicKeyJwk = rawPub as JsonWebKey;
  }

  return { installationId, deviceName, platform, publicKeyJwk };
}

function createSingleActiveSession(
  store: StoreSchema,
  user: StoredUser,
  role: UserRole,
  device: StoredDevice | null,
  reasonForPreviousRevoke = 'replaced_by_new_login',
): { token: string; sessionId: string } {
  const now = new Date().toISOString();
  for (const s of store.sessions) {
    if (s.userId === user.id && s.active) {
      s.active = false;
      s.revokedReason = reasonForPreviousRevoke;
    }
  }
  const sessionId = `sess_${crypto.randomUUID()}`;
  const token = signSessionToken(sessionId, user.id, role);
  store.sessions.push({
    id: sessionId,
    userId: user.id,
    role,
    deviceId: device?.id ?? null,
    installationId: device?.installationId ?? null,
    tokenHash: hashOpaqueToken(token),
    active: true,
    createdAt: now,
    lastSeenAt: now,
    expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
  });
  return { token, sessionId };
}

function checkAndDispatchExpiryNotifications(store: StoreSchema, user: StoredUser): boolean {
  const company = user.companyId
    ? store.companies.find((c) => c.id === user.companyId)
    : undefined;
  const subSource = company ? company.subscription : user.subscription;
  if (subSource.plan === 'free' || !subSource.expiresAt) return false;

  const state = evaluateSubscriptionState(
    subSource,
    store.pricingConfig.gracePeriodDays,
    0,
  );
  const reminderDays = Math.max(
    1,
    ...(store.pricingConfig.notificationTiming?.expiryReminderDaysBefore?.length
      ? store.pricingConfig.notificationTiming.expiryReminderDaysBefore
      : [7]),
  );
  const reminderWindowMs = reminderDays * 86_400_000;
  const expMs = new Date(subSource.expiresAt).getTime();
  const nowMs = Date.now();
  let changed = false;

  if (
    state.status === 'active' &&
    expMs - nowMs <= reminderWindowMs &&
    subSource.lastExpiryNoticeFor !== `soon:${subSource.expiresAt}`
  ) {
    subSource.lastExpiryNoticeFor = `soon:${subSource.expiresAt}`;
    dispatchNotification(store, {
      userId: user.id,
      recipientEmail: user.email,
      category: 'subscription_reminder',
      subject: 'Your CABINETORA subscription renews soon',
      bodyPreview: `Your ${subSource.plan} subscription expires on ${new Date(subSource.expiresAt).toLocaleDateString()}. Renew early to avoid interruption.`,
    });
    changed = true;
  } else if (
    state.status === 'grace_period' &&
    subSource.lastExpiryNoticeFor !== `grace:${subSource.expiresAt}`
  ) {
    subSource.lastExpiryNoticeFor = `grace:${subSource.expiresAt}`;
    dispatchNotification(store, {
      userId: user.id,
      recipientEmail: user.email,
      category: 'subscription_grace',
      subject: 'Subscription expired — Grace period active (Projects preserved)',
      bodyPreview: `Your subscription expired and is in a ${store.pricingConfig.gracePeriodDays}-day grace period ending ${state.graceEndsAt ? new Date(state.graceEndsAt).toLocaleDateString() : 'soon'}. All saved projects remain intact.`,
    });
    changed = true;
  } else if (
    state.status === 'expired' &&
    subSource.lastExpiryNoticeFor !== `expired:${subSource.expiresAt}`
  ) {
    subSource.lastExpiryNoticeFor = `expired:${subSource.expiresAt}`;
    dispatchNotification(store, {
      userId: user.id,
      recipientEmail: user.email,
      category: 'subscription_expired',
      subject: 'Subscription expired — Paid features paused (Projects preserved)',
      bodyPreview: `Your subscription has expired. All saved cupboard designs remain safely preserved, and you can renew anytime to resume creating new projects and exports.`,
    });
    changed = true;
  }
  return changed;
}

function getEffectiveSubscriptionForUser(store: StoreSchema, user: StoredUser) {
  const company = user.companyId
    ? store.companies.find((c) => c.id === user.companyId)
    : undefined;
  const source = company ? company.subscription : user.subscription;
  const count = store.projects.filter((p) => p.userId === user.id).length;
  return evaluateSubscriptionState(source, store.pricingConfig.gracePeriodDays, count);
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  const token = auth.slice(7).trim();
  const decoded = verifySessionToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }

  const store = ensureStore();
  const session = store.sessions.find((s) => s.id === decoded.sid);
  if (!session || !session.active || session.tokenHash !== hashOpaqueToken(token)) {
    res.status(401).json({ error: 'Session has been revoked or replaced. Please sign in again.' });
    return;
  }

  const user = store.users.find((u) => u.id === decoded.uid);
  if (!user) {
    res.status(401).json({ error: 'Account not found.' });
    return;
  }
  if (!user.emailVerified) {
    res.status(403).json({ error: 'Email verification required before accessing the platform.' });
    return;
  }
  if (user.status !== 'active') {
    res.status(403).json({ error: `Account is ${user.status}. Please contact support.` });
    return;
  }

  const effectiveRole = getUserEffectiveRole(store, user);
  const incomingDevice = extractDeviceFromReq(req);

  // Enforce strict 1-device-1-session binding on the backend for all active device-bound accounts
  const activeDevice = store.registeredDevices.find(
    (d) => d.userId === user.id && d.status === 'active',
  );
  if (session.installationId) {
    if (!activeDevice || activeDevice.installationId !== session.installationId) {
      session.active = false;
      session.revokedReason = 'device_no_longer_active';
      appendAuditLog(store, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: effectiveRole,
        eventType: 'SESSION_REVOKED_DEVICE_MISMATCH',
        severity: 'warning',
        summary: 'Session revoked because registered device changed or was revoked',
        details: `Session device ${session.installationId} no longer matches active device.`,
      });
      dispatchNotification(store, {
        userId: user.id,
        recipientEmail: user.email,
        category: 'security_alert',
        subject: 'Security Alert: Session revoked after device change',
        bodyPreview: `An older session was automatically revoked on ${new Date().toUTCString()} because your active registered device changed.`,
      });
      saveStore(store);
      res.status(401).json({
        code: 'SESSION_REVOKED',
        error: 'Your session was revoked because this account was transferred or revoked.',
      });
      return;
    }

    if (
      incomingDevice.installationId &&
      incomingDevice.installationId !== activeDevice.installationId
    ) {
      session.active = false;
      session.revokedReason = 'spoofed_or_mismatched_device_header';
      appendAuditLog(store, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: effectiveRole,
        eventType: 'SUSPICIOUS_SESSION_DEVICE_MISMATCH',
        severity: 'critical',
        summary: 'Session token presented from a different installation identifier',
        details: `Token bound to ${activeDevice.installationId} presented from ${incomingDevice.installationId}.`,
      });
      dispatchNotification(store, {
        userId: user.id,
        recipientEmail: user.email,
        category: 'security_alert',
        subject: 'Security Alert: Suspicious session access blocked',
        bodyPreview: `A session token presented from an unregistered device (${incomingDevice.deviceName}) was blocked and revoked on ${new Date().toUTCString()}.`,
      });
      saveStore(store);
      res.status(401).json({
        code: 'DEVICE_MISMATCH',
        error:
          'This account is already registered to another device. Please complete the device-change verification process or contact support.',
      });
      return;
    }
  }

  req.userId = user.id;
  req.sessionId = session.id;
  req.userRole = effectiveRole;
  req.deviceId = activeDevice?.id ?? undefined;
  next();
}

function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.userRole || !allowedRoles.includes(req.userRole)) {
      const store = ensureStore();
      const user = store.users.find((u) => u.id === req.userId);
      appendAuditLog(store, {
        actorUserId: req.userId ?? null,
        actorEmail: user?.email ?? 'unknown',
        actorRole: req.userRole ?? 'unknown',
        eventType: 'UNAUTHORISED_ROLE_ENDPOINT_ACCESS',
        severity: 'critical',
        summary: `Blocked access to restricted endpoint ${req.originalUrl}`,
        details: `User role ${req.userRole} attempted endpoint requiring [${allowedRoles.join(', ')}].`,
      });
      saveStore(store);
      res.status(403).json({ error: 'Access denied for your account role.' });
      return;
    }
    next();
  };
}

function signMfaStepUp(userId: string, sessionId: string): string {
  const payload = Buffer.from(
    JSON.stringify({ kind: 'mfa_stepup', uid: userId, sid: sessionId, exp: Date.now() + 5 * 60_000 }),
    'utf8',
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function checkMfaStepUp(req: AuthedRequest, res: Response, next: NextFunction): void {
  const raw = typeof req.headers['x-mfa-token'] === 'string' ? req.headers['x-mfa-token'].trim() : '';
  if (!raw || !req.userId || !req.sessionId) {
    res.status(403).json({
      code: 'MFA_STEPUP_REQUIRED',
      error: 'Administrator MFA confirmation is required for this sensitive action.',
    });
    return;
  }
  const parts = raw.split('.');
  if (parts.length !== 2) {
    res.status(403).json({ code: 'MFA_STEPUP_REQUIRED', error: 'Invalid MFA confirmation token.' });
    return;
  }
  const [payload, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    res.status(403).json({ code: 'MFA_STEPUP_REQUIRED', error: 'Invalid MFA confirmation signature.' });
    return;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as {
      kind?: string;
      uid?: string;
      sid?: string;
      exp?: number;
    };
    if (
      parsed.kind !== 'mfa_stepup' ||
      parsed.uid !== req.userId ||
      parsed.sid !== req.sessionId ||
      typeof parsed.exp !== 'number' ||
      Date.now() > parsed.exp
    ) {
      res.status(403).json({ code: 'MFA_STEPUP_REQUIRED', error: 'MFA confirmation expired. Please re-verify.' });
      return;
    }
    next();
  } catch {
    res.status(403).json({ code: 'MFA_STEPUP_REQUIRED', error: 'Invalid MFA token payload.' });
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const allowedOrigins = new Set([
      'capacitor://localhost',
      'ionic://localhost',
      'http://localhost',
      'https://localhost',
      APP_URL,
    ]);
    if (origin && (allowedOrigins.has(origin) || origin.startsWith('http://localhost:') || origin.startsWith('https://localhost:'))) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, X-Mfa-Token, X-Device-Id, X-Device-Name, X-Device-Platform, X-Device-Pubkey',
      );
      if (req.method === 'OPTIONS') {
        res.status(204).end();
        return;
      }
    }
    next();
  });
  app.use(
    express.json({
      limit: '10mb',
      verify: (req, _res, buf) => {
        (req as AuthedRequest).rawBody = buf.toString('utf8');
      },
    }),
  );

  // Seed admin from env if explicitly configured
  {
    const initialStore = ensureStore();
    seedInitialAdminIfConfigured(initialStore);
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Public admin-configured pricing view & company package calculator
  app.get('/api/pricing', (_req, res) => {
    const store = ensureStore();
    res.json({
      pricing: store.pricingConfig,
      packages: {
        pkg_5: {
          monthly: calculateCompanyPricingBreakdown(store.pricingConfig, 'pkg_5', 5, 'monthly'),
          annual: calculateCompanyPricingBreakdown(store.pricingConfig, 'pkg_5', 5, 'annual'),
        },
        pkg_10: {
          monthly: calculateCompanyPricingBreakdown(store.pricingConfig, 'pkg_10', 10, 'monthly'),
          annual: calculateCompanyPricingBreakdown(store.pricingConfig, 'pkg_10', 10, 'annual'),
        },
      },
    });
  });

  app.get('/api/pricing/calculate-company', (req, res) => {
    const store = ensureStore();
    const pkgRaw = typeof req.query.packageType === 'string' ? req.query.packageType : 'pkg_5';
    const packageType: CompanyPackageType =
      pkgRaw === 'pkg_10' || pkgRaw === 'pkg_10_plus' ? pkgRaw : 'pkg_5';
    const cycle: BillingCycle = req.query.cycle === 'annual' ? 'annual' : 'monthly';
    const seats = Number(req.query.seats) || (packageType === 'pkg_10' ? 10 : 5);
    res.json({
      breakdown: calculateCompanyPricingBreakdown(store.pricingConfig, packageType, seats, cycle),
    });
  });

  // First-Run Admin bootstrap status & claim (only active when 0 admins exist & no ADMIN_BOOTSTRAP_PASSWORD env)
  app.get('/api/auth/admin/bootstrap-status', (_req, res) => {
    const store = ensureStore();
    const hasAdmin = store.users.some((u) => getUserEffectiveRole(store, u) === 'admin');
    const envConfigured = Boolean(process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim());
    res.json({ needsBootstrap: !hasAdmin && !envConfigured, hasAdmin });
  });

  app.post('/api/auth/admin/bootstrap-claim', (req, res) => {
    const store = ensureStore();
    const hasAdmin = store.users.some((u) => getUserEffectiveRole(store, u) === 'admin');
    if (hasAdmin || process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim()) {
      res.status(403).json({ error: 'Administrator account is already configured.' });
      return;
    }

    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!emailRaw || !emailRaw.includes('@')) {
      res.status(400).json({ error: 'Valid administrator email is required.' });
      return;
    }
    const pwErr = validatePasswordStrength(password);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }
    if (store.users.some((u) => u.email === emailRaw)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const devInfo = extractDeviceFromReq(req);
    const now = new Date().toISOString();
    const salt = crypto.randomBytes(16).toString('hex');
    const adminId = `usr_${crypto.randomUUID()}`;
    const adminUser: StoredUser = {
      id: adminId,
      email: emailRaw,
      fullName: fullName || 'Platform Administrator',
      phone: typeof req.body?.phone === 'string' ? req.body.phone.trim() : '',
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
      passwordHash: hashPassword(password, salt),
      company: {
        organisationName: 'Takelight Cabinet Software',
        details: 'Platform Administration',
        phone: '',
        email: emailRaw,
        logoDataUrl: null,
      },
      subscription: {
        plan: 'annual',
        status: 'active',
        renewedAt: now,
        expiresAt: new Date(Date.now() + 3650 * 86_400_000).toISOString(),
      },
      createdAt: now,
      lastLoginAt: now,
    };

    store.users.push(adminUser);
    store.userRoles.push({
      userId: adminId,
      role: 'admin',
      assignedBy: 'first_run_bootstrap',
      assignedAt: now,
    });

    let activeDevice: StoredDevice | null = null;
    if (devInfo.installationId) {
      activeDevice = {
        id: `dev_${crypto.randomUUID()}`,
        userId: adminId,
        installationId: devInfo.installationId,
        deviceName: devInfo.deviceName,
        platformLabel: devInfo.platform,
        hasHardwareKey: Boolean(devInfo.publicKeyJwk),
        hasPasskey: false,
        publicKeyJwk: devInfo.publicKeyJwk,
        status: 'active',
        activatedAt: now,
        lastActiveAt: now,
      };
      store.registeredDevices.push(activeDevice);
      store.deviceChangeHistory.push({
        id: `dch_${crypto.randomUUID()}`,
        userId: adminId,
        previousDeviceId: null,
        previousDeviceName: 'None',
        newDeviceId: activeDevice.id,
        newDeviceName: activeDevice.deviceName,
        changeDate: now,
        billingMonthKey: getMonthKeyInTimezone(adminUser.billingTimezone),
        reason: 'initial_registration',
        isFree: true,
        feePaid: 0,
        currency: store.pricingConfig.currency,
        paymentReference: null,
        adminOverrideByUserId: null,
      });
    }

    appendAuditLog(store, {
      actorUserId: adminId,
      actorEmail: emailRaw,
      actorRole: 'admin',
      eventType: 'ADMIN_BOOTSTRAP_CLAIMED',
      severity: 'info',
      summary: 'First-run administrator account created with MFA enabled',
      details: `Device: ${activeDevice?.deviceName ?? 'None'}`,
    });

    const { token } = createSingleActiveSession(store, adminUser, 'admin', activeDevice);
    saveStore(store);
    res.status(201).json({ token, user: buildPublicUser(store, adminUser) });
  });

  // Registration with Email Verification Requirement (Never exposes plaintext password in email records)
  app.post('/api/auth/register', async (req, res) => {
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const accountType: 'individual' | 'company' =
      req.body?.accountType === 'company' ? 'company' : 'individual';
    const companyName =
      typeof req.body?.companyName === 'string'
        ? req.body.companyName.trim()
        : typeof req.body?.organisationName === 'string'
          ? req.body.organisationName.trim()
          : '';
    const acceptedTerms = req.body?.acceptedTerms === true;
    const billingTimezone =
      typeof req.body?.billingTimezone === 'string' && req.body.billingTimezone.trim()
        ? req.body.billingTimezone.trim()
        : 'UTC';

    if (!fullName) {
      res.status(400).json({ error: 'Full name is required.' });
      return;
    }
    if (!emailRaw || !emailRaw.includes('@')) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (!phone || phone.length < 5) {
      res.status(400).json({ error: 'Phone number is required.' });
      return;
    }
    if (accountType === 'company' && !companyName) {
      res.status(400).json({ error: 'Company name is required for Company accounts.' });
      return;
    }
    if (!acceptedTerms) {
      res.status(400).json({ error: 'Please accept the Terms and Conditions to continue.' });
      return;
    }
    const pwErr = validatePasswordStrength(password);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    const store = ensureStore();
    if (store.users.some((u) => u.email === emailRaw)) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const salt = crypto.randomBytes(16).toString('hex');
    const code = generateNumericCode(6);
    const userId = `usr_${crypto.randomUUID()}`;
    const assignedRole: UserRole = accountType === 'company' ? 'company_admin' : 'client';

    let companyId: string | null = null;
    if (accountType === 'company') {
      companyId = `cmp_${crypto.randomUUID()}`;
      const newCompany: StoredCompany = {
        id: companyId,
        name: companyName,
        ownerUserId: userId,
        packageType: 'pkg_5',
        seatLimit: 1, // Upgraded upon verified Company Package payment (5 / 10 / 10+)
        billingCycle: 'monthly',
        subscription: {
          plan: 'free',
          status: 'trial',
          renewedAt: null,
          expiresAt: null,
        },
        createdAt: now,
      };
      store.companies.push(newCompany);
      store.companyMembers.push({
        id: `mem_${crypto.randomUUID()}`,
        companyId,
        userId,
        email: emailRaw,
        fullName,
        companyRole: 'company_admin',
        status: 'active',
        inviteTokenHash: null,
        invitedAt: now,
        joinedAt: now,
        revokedAt: null,
        lastLoginAt: null,
      });
      store.companyLicences.push({
        id: `lic_${crypto.randomUUID()}`,
        companyId,
        seatNumber: 1,
        assignedMemberId: null,
        assignedUserId: userId,
        status: 'assigned',
        assignedAt: now,
      });
    }

    const newUser: StoredUser = {
      id: userId,
      email: emailRaw,
      fullName,
      phone,
      role: assignedRole,
      accountType,
      companyId,
      emailVerified: false,
      verificationCodeHash: hashOpaqueToken(code),
      verificationExpiresAt: new Date(Date.now() + 30 * 60_000).toISOString(),
      passwordResetTokenHash: null,
      passwordResetExpiresAt: null,
      mfaEnabled: false,
      mfaCodeHash: null,
      mfaExpiresAt: null,
      billingTimezone,
      status: 'pending_verification',
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordSalt: salt,
      passwordHash: hashPassword(password, salt),
      company: {
        organisationName: companyName || 'Studio Joinery & Cabinets',
        details: '',
        phone,
        email: emailRaw,
        logoDataUrl: null,
      },
      subscription: {
        plan: 'free',
        status: 'trial',
        renewedAt: null,
        expiresAt: null,
      },
      createdAt: now,
      lastLoginAt: null,
    };

    store.users.push(newUser);
    store.userRoles.push({
      userId,
      role: assignedRole,
      assignedBy: 'self_registration',
      assignedAt: now,
    });

    const emailDelivery = await deliverAuthEmail(store, {
      userId,
      recipientEmail: emailRaw,
      category: 'email_verification',
      subject: 'Verify your email for CABINETORA',
      bodyPreview: `Hello ${fullName},\n\nEnter this 6-digit verification code (expires in 30 minutes) to verify your CABINETORA email and register your device:\n\n${code}`,
      channels: ['email'],
    });

    appendAuditLog(store, {
      actorUserId: userId,
      actorEmail: emailRaw,
      actorRole: assignedRole,
      eventType: 'USER_REGISTERED_PENDING_VERIFICATION',
      severity: 'info',
      summary: 'New account registered; awaiting email verification',
      details: `Account type: ${accountType}. Email verification code dispatched (live email sent: ${emailDelivery.sent}).`,
    });

    saveStore(store);
    res.status(201).json({
      requiresVerification: true,
      email: emailRaw,
      accountType,
      emailConfigured: emailDelivery.configured,
      emailSent: emailDelivery.sent,
      ...(IS_NON_PROD && !emailDelivery.sent ? { sandboxVerificationCode: code } : {}),
    });
  });

  app.post('/api/auth/resend-verification', async (req, res) => {
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const store = ensureStore();
    const user = store.users.find((u) => u.email === emailRaw);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (user.emailVerified) {
      res.json({ alreadyVerified: true });
      return;
    }
    const code = generateNumericCode(6);
    user.verificationCodeHash = hashOpaqueToken(code);
    user.verificationExpiresAt = new Date(Date.now() + 30 * 60_000).toISOString();
    const emailDelivery = await deliverAuthEmail(store, {
      userId: user.id,
      recipientEmail: user.email,
      category: 'email_verification',
      subject: 'New verification code for CABINETORA',
      bodyPreview: `Your new CABINETORA verification code is:\n\n${code}\n\nThis code is valid for 30 minutes.`,
      channels: ['email'],
    });
    saveStore(store);
    res.json({
      ok: true,
      emailConfigured: emailDelivery.configured,
      emailSent: emailDelivery.sent,
      ...(IS_NON_PROD && !emailDelivery.sent ? { sandboxVerificationCode: code } : {}),
    });
  });

  // Email verification -> activates account & sends Welcome email (NO plaintext password!)
  app.post('/api/auth/verify-email', async (req, res) => {
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

    if (!emailRaw || !code) {
      res.status(400).json({ error: 'Email and verification code are required.' });
      return;
    }

    const store = ensureStore();
    const user = store.users.find((u) => u.email === emailRaw);
    if (!user) {
      res.status(404).json({ error: 'Account not found.' });
      return;
    }
    if (user.emailVerified && user.status === 'active') {
      const hasDevice = store.registeredDevices.some(
        (d) => d.userId === user.id && d.status === 'active',
      );
      res.json({ verified: true, requiresDeviceRegistration: !hasDevice });
      return;
    }

    const expMs = user.verificationExpiresAt ? new Date(user.verificationExpiresAt).getTime() : 0;
    if (
      !user.verificationCodeHash ||
      hashOpaqueToken(code) !== user.verificationCodeHash ||
      Date.now() > expMs
    ) {
      res.status(400).json({ error: 'Verification code is invalid or expired.' });
      return;
    }

    user.emailVerified = true;
    user.status = 'active';
    user.verificationCodeHash = null;
    user.verificationExpiresAt = null;

    // One-time expiring password setup/reset link for Welcome email (never plaintext passwords)
    const oneTimeResetToken = crypto.randomBytes(24).toString('hex');
    user.passwordResetTokenHash = hashOpaqueToken(oneTimeResetToken);
    user.passwordResetExpiresAt = new Date(Date.now() + 24 * 60 * 60_000).toISOString();

    const pkgLabel =
      user.accountType === 'company' ? 'Company Trial / Pending Package Selection' : 'Individual Free Trial (1 Project)';

    const baseAppUrl = resolvePublicAppUrl(req);
    await deliverAuthEmail(store, {
      userId: user.id,
      recipientEmail: user.email,
      category: 'welcome',
      subject: 'Welcome to CABINETORA — Account Verified',
      bodyPreview: `Welcome ${user.fullName}!\n\nEmail: ${user.email}\nAccount Type: ${user.accountType}\nPlan: ${pkgLabel}\nLogin: ${baseAppUrl}\n\nOne-time password setup/reset link (expires in 24h): ${baseAppUrl}?resetToken=${oneTimeResetToken}\n\nNote: Passwords are never transmitted by email.`,
    });

    appendAuditLog(store, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: getUserEffectiveRole(store, user),
      eventType: 'EMAIL_VERIFIED',
      severity: 'info',
      summary: 'Account email verified; welcome notification dispatched',
      details: 'Password excluded from notification payload; one-time expiring reset link issued.',
    });

    saveStore(store);
    const hasDevice = store.registeredDevices.some(
      (d) => d.userId === user.id && d.status === 'active',
    );
    res.json({
      verified: true,
      requiresDeviceRegistration: !hasDevice,
      message: 'Email verified. Please register your authorised device to enter the workspace.',
    });
  });

  // Password reset request & confirmation (one-time expiring link sent exclusively to registered email)
  app.post('/api/auth/password-reset/request', async (req, res) => {
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const store = ensureStore();
    const user = store.users.find((u) => u.email === emailRaw);
    const baseAppUrl = resolvePublicAppUrl(req);
    let emailConfigured = isEmailTransportConfigured();
    let emailSent = false;

    if (user) {
      const token = crypto.randomBytes(24).toString('hex');
      user.passwordResetTokenHash = hashOpaqueToken(token);
      user.passwordResetExpiresAt = new Date(Date.now() + 60 * 60_000).toISOString();
      const resetUrl = `${baseAppUrl}?resetToken=${token}`;
      const result = await deliverAuthEmail(store, {
        userId: user.id,
        recipientEmail: user.email,
        category: 'password_reset',
        subject: 'Password reset link for CABINETORA',
        bodyPreview: `Hello ${user.fullName},\n\nUse this one-time password reset link (expires in 1 hour):\n\n${resetUrl}\n\nIf you did not request this password reset, you can safely ignore this email.`,
        channels: ['email'],
      });
      emailConfigured = result.configured;
      emailSent = result.sent;
      if (!result.sent && IS_NON_PROD) {
        console.log(`[DEV ONLY] Password reset link for ${user.email}: ${resetUrl}`);
      }
      saveStore(store);
    }

    res.json({
      ok: true,
      emailConfigured,
      emailSent,
      message: emailConfigured
        ? 'If an account matches that email, a one-time password reset link has been sent to your registered inbox.'
        : 'Email transport (RESEND_API_KEY or SMTP settings) is not configured on the server yet. Configure email credentials in Secrets to receive password reset emails.',
    });
  });

  app.post('/api/auth/password-reset/confirm', (req, res) => {
    const token = typeof req.body?.resetToken === 'string' ? req.body.resetToken.trim() : '';
    const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
    const pwErr = validatePasswordStrength(newPassword);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }
    const store = ensureStore();
    const hash = hashOpaqueToken(token);
    const user = store.users.find(
      (u) =>
        u.passwordResetTokenHash === hash &&
        u.passwordResetExpiresAt &&
        new Date(u.passwordResetExpiresAt).getTime() > Date.now(),
    );
    if (!user) {
      res.status(400).json({ error: 'Password reset token is invalid or expired.' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    user.passwordSalt = salt;
    user.passwordHash = hashPassword(newPassword, salt);
    user.passwordResetTokenHash = null;
    user.passwordResetExpiresAt = null;
    // Revoke existing sessions on password reset
    for (const s of store.sessions) {
      if (s.userId === user.id && s.active) {
        s.active = false;
        s.revokedReason = 'password_reset';
      }
    }
    appendAuditLog(store, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: getUserEffectiveRole(store, user),
      eventType: 'PASSWORD_RESET_COMPLETED',
      severity: 'info',
      summary: 'User completed password reset via one-time link',
      details: 'Existing active sessions revoked.',
    });
    saveStore(store);
    res.json({ ok: true });
  });

  // Device challenge generation
  app.post('/api/devices/challenge', (_req, res) => {
    const nonce = crypto.randomBytes(24).toString('base64url');
    res.json({
      challengeId: `chg_${crypto.randomUUID()}`,
      nonce,
      expiresAt: new Date(Date.now() + 5 * 60_000).toISOString(),
    });
  });

  // Initial Device Registration right after email verification
  app.post('/api/devices/register', (req, res) => {
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const devInfo = extractDeviceFromReq(req);

    if (!emailRaw || !password) {
      res.status(400).json({ error: 'Email and password are required to register your device.' });
      return;
    }
    if (!devInfo.installationId) {
      res.status(400).json({ error: 'Device installation identifier is required.' });
      return;
    }

    const store = ensureStore();
    const user = store.users.find((u) => u.email === emailRaw);
    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }
    if (!user.emailVerified) {
      res.status(403).json({
        code: 'EMAIL_VERIFICATION_REQUIRED',
        error: 'Please verify your email before registering your device.',
      });
      return;
    }
    if (user.status !== 'active') {
      res.status(403).json({ error: `Account is ${user.status}. Please contact support.` });
      return;
    }

    const existingActive = store.registeredDevices.find(
      (d) => d.userId === user.id && d.status === 'active',
    );
    if (existingActive && existingActive.installationId !== devInfo.installationId) {
      appendAuditLog(store, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: getUserEffectiveRole(store, user),
        eventType: 'UNAUTHORISED_DEVICE_REGISTRATION_BLOCKED',
        severity: 'warning',
        summary: 'Blocked attempt to register a second device without transfer process',
        details: `Existing: ${existingActive.deviceName}; Attempted: ${devInfo.deviceName} (${devInfo.installationId})`,
      });
      dispatchNotification(store, {
        userId: user.id,
        recipientEmail: user.email,
        category: 'security_alert',
        subject: 'Security Alert: New device registration blocked',
        bodyPreview: `An attempt to register "${devInfo.deviceName}" on ${new Date().toUTCString()} was blocked because your account already has an active registered device.`,
      });
      saveStore(store);
      res.status(403).json({
        code: 'DEVICE_MISMATCH',
        error:
          'This account is already registered to another device. Please complete the device-change verification process or contact support.',
      });
      return;
    }

    const now = new Date().toISOString();
    let activeDevice = existingActive ?? null;
    if (!activeDevice) {
      activeDevice = {
        id: `dev_${crypto.randomUUID()}`,
        userId: user.id,
        installationId: devInfo.installationId,
        deviceName: devInfo.deviceName,
        platformLabel: devInfo.platform,
        hasHardwareKey: Boolean(devInfo.publicKeyJwk),
        hasPasskey: Boolean(req.body?.webAuthnCredentialId),
        publicKeyJwk: devInfo.publicKeyJwk,
        webAuthnCredentialId:
          typeof req.body?.webAuthnCredentialId === 'string'
            ? req.body.webAuthnCredentialId
            : null,
        status: 'active',
        activatedAt: now,
        lastActiveAt: now,
      };
      store.registeredDevices.push(activeDevice);
      store.deviceChangeHistory.push({
        id: `dch_${crypto.randomUUID()}`,
        userId: user.id,
        previousDeviceId: null,
        previousDeviceName: 'None',
        newDeviceId: activeDevice.id,
        newDeviceName: activeDevice.deviceName,
        changeDate: now,
        billingMonthKey: getMonthKeyInTimezone(user.billingTimezone),
        reason: 'initial_registration',
        isFree: true,
        feePaid: 0,
        currency: store.pricingConfig.currency,
        paymentReference: null,
        adminOverrideByUserId: null,
      });

      dispatchNotification(store, {
        userId: user.id,
        recipientEmail: user.email,
        category: 'security_alert',
        subject: 'Device registered on your CABINETORA account',
        bodyPreview: `Device "${activeDevice.deviceName}" (${activeDevice.platformLabel}) was registered as your single authorised device on ${new Date().toUTCString()}.`,
      });
      appendAuditLog(store, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: getUserEffectiveRole(store, user),
        eventType: 'DEVICE_REGISTERED',
        severity: 'info',
        summary: 'Primary device registered for account',
        details: `${activeDevice.deviceName} (${activeDevice.installationId})`,
      });
    } else {
      activeDevice.lastActiveAt = now;
    }

    const role = getUserEffectiveRole(store, user);
    user.lastLoginAt = now;
    const { token } = createSingleActiveSession(store, user, role, activeDevice);
    saveStore(store);

    res.status(201).json({
      token,
      user: buildPublicUser(store, user),
    });
  });

  // Unified Login with Role Toggle Check, Admin MFA, 1-Device + 1-Session Enforcement
  app.post('/api/auth/login', async (req, res) => {
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const requestedRoleToggle: 'client' | 'admin' | 'support_staff' =
      req.body?.loginRole === 'admin'
        ? 'admin'
        : req.body?.loginRole === 'support_staff'
          ? 'support_staff'
          : 'client';
    const mfaCodeInput = typeof req.body?.mfaCode === 'string' ? req.body.mfaCode.trim() : '';
    const devInfo = extractDeviceFromReq(req);

    if (!emailRaw || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const rateKey = `${emailRaw}|${req.ip}`;
    if (!checkRateLimit(rateKey, 15, 15 * 60_000)) {
      const store = ensureStore();
      appendAuditLog(store, {
        actorUserId: null,
        actorEmail: emailRaw,
        actorRole: requestedRoleToggle,
        eventType: 'LOGIN_RATE_LIMIT_TRIGGERED',
        severity: 'critical',
        summary: 'Excessive login attempts blocked by rate limiter',
        details: `Target email: ${emailRaw}`,
      });
      saveStore(store);
      res.status(429).json({
        error: 'Too many login attempts detected. Please wait 15 minutes or contact support.',
      });
      return;
    }

    const store = ensureStore();
    const user = store.users.find((u) => u.email === emailRaw);
    if (!user) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    if (user.status === 'locked' && user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
      res.status(423).json({
        error: 'Account temporarily locked due to repeated suspicious attempts. Contact support or reset your password.',
      });
      return;
    }

    if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
      if (user.failedLoginAttempts >= 6) {
        user.status = 'locked';
        user.lockedUntil = new Date(Date.now() + 30 * 60_000).toISOString();
        appendAuditLog(store, {
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: getUserEffectiveRole(store, user),
          eventType: 'ACCOUNT_LOCKED_FAILED_ATTEMPTS',
          severity: 'critical',
          summary: 'Account locked after repeated failed login attempts',
          details: `Device: ${devInfo.deviceName}`,
        });
        dispatchNotification(store, {
          userId: user.id,
          recipientEmail: user.email,
          category: 'security_alert',
          subject: 'Security Alert: Your account was temporarily locked',
          bodyPreview: `Your account was locked for 30 minutes on ${new Date().toUTCString()} after multiple failed sign-in attempts from ${devInfo.deviceName}.`,
        });
      }
      saveStore(store);
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    clearRateLimit(rateKey);

    if (!user.emailVerified || user.status === 'pending_verification') {
      res.status(403).json({
        code: 'EMAIL_VERIFICATION_REQUIRED',
        error: 'Please verify your email address before signing in.',
        email: user.email,
      });
      return;
    }
    if (user.status === 'suspended' || user.status === 'locked') {
      res.status(403).json({
        error: `This account is currently ${user.status}. Please contact Takelight Support or your company admin.`,
      });
      return;
    }

    // Strict backend role verification against UI role toggle
    const actualRole = getUserEffectiveRole(store, user);
    if (requestedRoleToggle === 'admin' && actualRole !== 'admin') {
      appendAuditLog(store, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: actualRole,
        eventType: 'SUSPICIOUS_ADMIN_TOGGLE_LOGIN_DENIED',
        severity: 'critical',
        summary: 'Client or non-admin user attempted to sign in using Admin role toggle',
        details: `Actual role: ${actualRole}; Device: ${devInfo.deviceName}`,
      });
      dispatchNotification(store, {
        userId: user.id,
        recipientEmail: user.email,
        category: 'security_alert',
        subject: 'Security Alert: Unauthorised Admin role login attempt',
        bodyPreview: `An attempt to access the Administrator portal using your credentials was denied on ${new Date().toUTCString()}.`,
      });
      saveStore(store);
      res.status(403).json({
        code: 'ROLE_ACCESS_DENIED',
        error: 'Access denied. Your account is not authorised for Administrator access.',
      });
      return;
    }

    if (
      requestedRoleToggle === 'support_staff' &&
      actualRole !== 'support_staff' &&
      actualRole !== 'admin'
    ) {
      appendAuditLog(store, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: actualRole,
        eventType: 'SUSPICIOUS_SUPPORT_TOGGLE_LOGIN_DENIED',
        severity: 'warning',
        summary: 'Non-staff user attempted to sign in using Support Staff role toggle',
        details: `Actual role: ${actualRole}; Device: ${devInfo.deviceName}`,
      });
      saveStore(store);
      res.status(403).json({
        code: 'ROLE_ACCESS_DENIED',
        error: 'Access denied. Your account is not authorised for Support Staff access.',
      });
      return;
    }

    // Admin MFA enforcement (Authenticator TOTP or single-use Email OTP)
    if (actualRole === 'admin') {
      const hasTotp = Boolean(user.totpEnabled && user.totpSecret);
      if (!mfaCodeInput) {
        if (hasTotp) {
          res.json({
            requiresMfa: true,
            totpEnabled: true,
            emailConfigured: isEmailTransportConfigured(),
            emailSent: false,
            message: 'Enter the 6-digit code from your Authenticator app.',
          });
          return;
        }
        const mfaCode = generateNumericCode(6);
        user.mfaCodeHash = hashOpaqueToken(mfaCode);
        user.mfaExpiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
        const emailDelivery = await deliverAuthEmail(store, {
          userId: user.id,
          recipientEmail: user.email,
          category: 'admin_mfa',
          subject: 'CABINETORA Administrator MFA Sign-In Verification Code',
          bodyPreview: `Your single-use CABINETORA administrator MFA verification code is:\n\n${mfaCode}\n\nThis code expires in 10 minutes.`,
          channels: ['email'],
        });
        saveStore(store);
        res.json({
          requiresMfa: true,
          totpEnabled: false,
          emailConfigured: emailDelivery.configured,
          emailSent: emailDelivery.sent,
          message: emailDelivery.sent
            ? `A 6-digit administrator MFA verification code has been sent to ${user.email}.`
            : 'Enter the 6-digit administrator MFA verification code.',
          ...(IS_NON_PROD && !emailDelivery.sent ? { sandboxMfaCode: mfaCode } : {}),
        });
        return;
      }

      const totpMatch =
        hasTotp && user.totpSecret ? verifyTotpCode(user.totpSecret, mfaCodeInput) : false;
      const expMs = user.mfaExpiresAt ? new Date(user.mfaExpiresAt).getTime() : 0;
      const emailOtpMatch = Boolean(
        user.mfaCodeHash &&
          hashOpaqueToken(mfaCodeInput) === user.mfaCodeHash &&
          Date.now() <= expMs,
      );

      if (!totpMatch && !emailOtpMatch) {
        appendAuditLog(store, {
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: actualRole,
          eventType: 'ADMIN_MFA_FAILED',
          severity: 'critical',
          summary: 'Invalid or expired MFA code submitted on Admin login',
          details: `Device: ${devInfo.deviceName}`,
        });
        saveStore(store);
        res.status(401).json({ error: 'Invalid or expired MFA verification code.' });
        return;
      }
      if (emailOtpMatch) {
        user.mfaCodeHash = null;
        user.mfaExpiresAt = null;
      }
    }

    if (!devInfo.installationId) {
      res.status(400).json({ error: 'Device installation identifier is required.' });
      return;
    }

    // Enforce 1-Account = 1-Registered-Device
    const activeDevice = store.registeredDevices.find(
      (d) => d.userId === user.id && d.status === 'active',
    );
    if (!activeDevice) {
      // Prompt first-time device registration (or auto-register if registerDeviceIfNone is passed for admin bootstrap)
      if (actualRole === 'admin' && req.body?.registerDeviceIfNone) {
        const now = new Date().toISOString();
        const newDev: StoredDevice = {
          id: `dev_${crypto.randomUUID()}`,
          userId: user.id,
          installationId: devInfo.installationId,
          deviceName: devInfo.deviceName,
          platformLabel: devInfo.platform,
          hasHardwareKey: Boolean(devInfo.publicKeyJwk),
          hasPasskey: false,
          publicKeyJwk: devInfo.publicKeyJwk,
          status: 'active',
          activatedAt: now,
          lastActiveAt: now,
        };
        store.registeredDevices.push(newDev);
        store.deviceChangeHistory.push({
          id: `dch_${crypto.randomUUID()}`,
          userId: user.id,
          previousDeviceId: null,
          previousDeviceName: 'None',
          newDeviceId: newDev.id,
          newDeviceName: newDev.deviceName,
          changeDate: now,
          billingMonthKey: getMonthKeyInTimezone(user.billingTimezone),
          reason: 'initial_registration',
          isFree: true,
          feePaid: 0,
          currency: store.pricingConfig.currency,
          paymentReference: null,
          adminOverrideByUserId: null,
        });
        user.lastLoginAt = now;
        const { token } = createSingleActiveSession(store, user, actualRole, newDev);
        saveStore(store);
        res.json({ token, user: buildPublicUser(store, user) });
        return;
      }

      saveStore(store);
      res.status(403).json({
        code: 'DEVICE_REGISTRATION_REQUIRED',
        error: 'Please register this device to complete account setup.',
        email: user.email,
      });
      return;
    }

    if (activeDevice.installationId !== devInfo.installationId) {
      const quota = getDeviceTransferQuotaForUser(store, user);
      appendAuditLog(store, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: actualRole,
        eventType: 'SUSPICIOUS_SECOND_DEVICE_LOGIN_BLOCKED',
        severity: 'warning',
        summary: 'Blocked login attempt from an unregistered second device',
        details: `Active device: ${activeDevice.deviceName}; Attempted: ${devInfo.deviceName} (${devInfo.installationId})`,
      });
      dispatchNotification(store, {
        userId: user.id,
        recipientEmail: user.email,
        category: 'security_alert',
        subject: 'Security Alert: Unauthorised device login attempt blocked',
        bodyPreview: `Someone attempted to sign in from "${devInfo.deviceName}" (${devInfo.platform}) on ${new Date().toUTCString()}. Your active device remains "${activeDevice.deviceName}".`,
      });
      saveStore(store);
      res.status(403).json({
        code: 'DEVICE_MISMATCH',
        error:
          'This account is already registered to another device. Please complete the device-change verification process or contact support.',
        currentDeviceName: activeDevice.deviceName,
        freeDeviceChangesRemaining: quota.freeDeviceChangesRemaining,
        extraDeviceChangeFee: store.pricingConfig.extraDeviceChangeFee,
        currency: store.pricingConfig.currency,
      });
      return;
    }

    const now = new Date().toISOString();
    activeDevice.lastActiveAt = now;
    user.lastLoginAt = now;
    if (user.companyId) {
      const member = store.companyMembers.find(
        (m) => m.companyId === user.companyId && m.userId === user.id,
      );
      if (member) member.lastLoginAt = now;
    }
    checkAndDispatchExpiryNotifications(store, user);

    const { token } = createSingleActiveSession(store, user, actualRole, activeDevice);
    appendAuditLog(store, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: actualRole,
      eventType: 'USER_LOGIN_SUCCESS',
      severity: 'info',
      summary: `Authenticated as ${actualRole} on registered device`,
      details: `${activeDevice.deviceName} (${activeDevice.installationId})`,
    });
    saveStore(store);
    res.json({
      token,
      user: buildPublicUser(store, user),
    });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const session = store.sessions.find((s) => s.id === req.sessionId);
    if (session) {
      session.active = false;
      session.revokedReason = 'user_logout';
      saveStore(store);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/me', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const user = store.users.find((u) => u.id === req.userId);
    if (!user) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    const notified = checkAndDispatchExpiryNotifications(store, user);
    if (notified) saveStore(store);
    res.json({ user: buildPublicUser(store, user) });
  });

  // Admin MFA email backup code request during login (when credentials match)
  app.post('/api/auth/mfa/login-email-fallback', async (req, res) => {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const rateKey = `mfa_fallback:${req.ip}:${email}`;
    if (!checkRateLimit(rateKey, 6, 15 * 60_000)) {
      res.status(429).json({ error: 'Too many MFA code requests. Please wait a few minutes.' });
      return;
    }
    const store = ensureStore();
    const user = store.users.find((u) => u.email === email);
    if (!user || getUserEffectiveRole(store, user) !== 'admin' || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid administrator credentials.' });
      return;
    }
    const code = generateNumericCode(6);
    user.mfaCodeHash = hashOpaqueToken(code);
    user.mfaExpiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
    const emailDelivery = await deliverAuthEmail(store, {
      userId: user.id,
      recipientEmail: user.email,
      category: 'admin_mfa',
      subject: 'CABINETORA Administrator Backup MFA Code',
      bodyPreview: `Your single-use CABINETORA administrator MFA backup code is:\n\n${code}\n\nThis code expires in 10 minutes.`,
      channels: ['email'],
    });
    saveStore(store);
    res.json({
      ok: true,
      emailConfigured: emailDelivery.configured,
      emailSent: emailDelivery.sent,
      message: emailDelivery.sent
        ? `Backup 6-digit MFA code sent to ${user.email}.`
        : 'Backup 6-digit MFA code generated.',
      ...(IS_NON_PROD && !emailDelivery.sent ? { sandboxMfaCode: code } : {}),
    });
  });

  // Admin MFA step-up challenge & verify for sensitive actions
  app.post(
    '/api/auth/mfa/stepup/request',
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res) => {
      const store = ensureStore();
      const user = store.users.find((u) => u.id === req.userId);
      if (!user) {
        res.status(401).json({ error: 'Account not found.' });
        return;
      }
      const hasTotp = Boolean(user.totpEnabled && user.totpSecret);
      const forceEmail = Boolean(req.body?.forceEmail);
      if (hasTotp && !forceEmail) {
        res.json({
          ok: true,
          totpEnabled: true,
          emailConfigured: isEmailTransportConfigured(),
          emailSent: false,
          message: 'Enter the 6-digit code from your Authenticator app to unlock sensitive admin actions for 5 minutes.',
        });
        return;
      }
      const code = generateNumericCode(6);
      user.mfaCodeHash = hashOpaqueToken(code);
      user.mfaExpiresAt = new Date(Date.now() + 5 * 60_000).toISOString();
      const emailDelivery = await deliverAuthEmail(store, {
        userId: user.id,
        recipientEmail: user.email,
        category: 'admin_mfa',
        subject: 'CABINETORA Administrator Action MFA Confirmation Code',
        bodyPreview: `Your sensitive-action MFA code is:\n\n${code}\n\nValid for 5 minutes.`,
        channels: ['email'],
      });
      saveStore(store);
      res.json({
        ok: true,
        totpEnabled: hasTotp,
        emailConfigured: emailDelivery.configured,
        emailSent: emailDelivery.sent,
        message: emailDelivery.sent
          ? `6-digit MFA code sent to ${user.email}. Valid for 5 minutes.`
          : 'Enter the 6-digit MFA code to authorise sensitive admin actions for 5 minutes.',
        ...(IS_NON_PROD && !emailDelivery.sent ? { sandboxMfaCode: code } : {}),
      });
    },
  );

  app.post(
    '/api/auth/mfa/stepup/verify',
    requireAuth,
    requireRole('admin'),
    (req: AuthedRequest, res) => {
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      const store = ensureStore();
      const user = store.users.find((u) => u.id === req.userId);
      if (!user) {
        res.status(401).json({ error: 'Account not found.' });
        return;
      }
      const totpMatch = Boolean(
        user.totpEnabled && user.totpSecret && verifyTotpCode(user.totpSecret, code),
      );
      const expMs = user.mfaExpiresAt ? new Date(user.mfaExpiresAt).getTime() : 0;
      const emailOtpMatch = Boolean(
        user.mfaCodeHash && hashOpaqueToken(code) === user.mfaCodeHash && Date.now() <= expMs,
      );
      if (!totpMatch && !emailOtpMatch) {
        res.status(401).json({ error: 'Invalid or expired MFA code.' });
        return;
      }
      if (emailOtpMatch) {
        user.mfaCodeHash = null;
        user.mfaExpiresAt = null;
      }
      const mfaToken = signMfaStepUp(user.id, req.sessionId!);
      saveStore(store);
      res.json({ mfaToken, expiresInSeconds: 300 });
    },
  );

  // Admin Authenticator App (TOTP 2FA) Enrollment Routes
  app.post(
    '/api/auth/mfa/totp/setup',
    requireAuth,
    requireRole('admin'),
    (req: AuthedRequest, res) => {
      const store = ensureStore();
      const user = store.users.find((u) => u.id === req.userId);
      if (!user) {
        res.status(401).json({ error: 'Account not found.' });
        return;
      }
      const secret = generateTotpSecret(20);
      user.totpPendingSecret = secret;
      saveStore(store);
      res.json({
        secret,
        otpauthUrl: buildOtpAuthUri({
          email: user.email,
          secret,
          issuer: 'CABINETORA Admin',
        }),
      });
    },
  );

  app.post(
    '/api/auth/mfa/totp/enable',
    requireAuth,
    requireRole('admin'),
    (req: AuthedRequest, res) => {
      const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      const store = ensureStore();
      const user = store.users.find((u) => u.id === req.userId);
      if (!user || !user.totpPendingSecret) {
        res.status(400).json({ error: 'Start Authenticator setup before verifying a code.' });
        return;
      }
      if (!verifyTotpCode(user.totpPendingSecret, code)) {
        res.status(401).json({ error: 'Invalid 6-digit Authenticator code. Check device clock and try again.' });
        return;
      }
      user.totpSecret = user.totpPendingSecret;
      user.totpPendingSecret = null;
      user.totpEnabled = true;
      user.mfaEnabled = true;
      const mfaToken = signMfaStepUp(user.id, req.sessionId!);
      appendAuditLog(store, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: 'admin',
        eventType: 'ADMIN_TOTP_ENABLED',
        severity: 'info',
        summary: 'Administrator Authenticator App (TOTP 2FA) enabled',
        details: 'RFC 6238 Authenticator App verification activated on admin account.',
      });
      saveStore(store);
      res.json({
        ok: true,
        mfaToken,
        user: buildPublicUser(store, user),
      });
    },
  );

  app.post(
    '/api/auth/mfa/totp/disable',
    requireAuth,
    requireRole('admin'),
    checkMfaStepUp,
    (req: AuthedRequest, res) => {
      const store = ensureStore();
      const user = store.users.find((u) => u.id === req.userId);
      if (!user) {
        res.status(401).json({ error: 'Account not found.' });
        return;
      }
      user.totpEnabled = false;
      user.totpSecret = null;
      user.totpPendingSecret = null;
      user.mfaEnabled = true;
      appendAuditLog(store, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: 'admin',
        eventType: 'ADMIN_TOTP_DISABLED',
        severity: 'warning',
        summary: 'Administrator Authenticator App (TOTP 2FA) removed',
        details: 'Account reverted to single-use Email OTP MFA.',
      });
      saveStore(store);
      res.json({
        ok: true,
        user: buildPublicUser(store, user),
      });
    },
  );

  // Device status & transfer endpoints (Part 2: 1 Free/Month + Paid 2nd+)
  app.get('/api/devices/status', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const user = store.users.find((u) => u.id === req.userId);
    if (!user) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    const quota = getDeviceTransferQuotaForUser(store, user);
    const devices = store.registeredDevices
      .filter((d) => d.userId === user.id)
      .map(sanitizeDevice);
    const history = store.deviceChangeHistory.filter((h) => h.userId === user.id);
    res.json({
      activeDevice: devices.find((d) => d.status === 'active') ?? null,
      devices,
      history,
      monthKey: quota.monthKey,
      deviceChangesThisMonth: quota.totalChangesThisMonth,
      freeDeviceChangesRemaining: quota.freeDeviceChangesRemaining,
      extraDeviceChangeFee: store.pricingConfig.extraDeviceChangeFee,
      currency: store.pricingConfig.currency,
      taxPercent: store.pricingConfig.taxPercent,
    });
  });

  app.post('/api/devices/change/request', (req, res) => {
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const devInfo = extractDeviceFromReq(req);

    if (!emailRaw || !password || !devInfo.installationId) {
      res.status(400).json({ error: 'Email, password, and new device identifier are required.' });
      return;
    }

    const store = ensureStore();
    const user = store.users.find((u) => u.email === emailRaw);
    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }
    if (!user.emailVerified || user.status !== 'active') {
      res.status(403).json({ error: 'Account is not active or verified.' });
      return;
    }

    const quota = getDeviceTransferQuotaForUser(store, user);
    const oldDevice =
      store.registeredDevices.find((d) => d.userId === user.id && d.status === 'active') ?? null;

    if (oldDevice && oldDevice.installationId === devInfo.installationId) {
      const { token } = createSingleActiveSession(store, user, getUserEffectiveRole(store, user), oldDevice);
      saveStore(store);
      res.json({ transferred: true, token, user: buildPublicUser(store, user) });
      return;
    }

    // 2nd+ change in same calendar month requires payment
    if (quota.freeDeviceChangesRemaining === 0) {
      const fee = store.pricingConfig.extraDeviceChangeFee;
      const tax = Math.round(fee * (store.pricingConfig.taxPercent / 100) * 100) / 100;
      appendAuditLog(store, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: getUserEffectiveRole(store, user),
        eventType: 'EXTRA_DEVICE_CHANGE_FEE_REQUIRED',
        severity: 'info',
        summary: '2nd monthly device change gated behind payment requirement',
        details: `Month ${quota.monthKey}; attempted device ${devInfo.deviceName}`,
      });
      saveStore(store);
      res.status(402).json({
        code: 'DEVICE_CHANGE_PAYMENT_REQUIRED',
        error:
          'You have already used your free device change this month. An additional device change requires payment of the device-change subscription fee.',
        feeAmount: fee,
        taxAmount: tax,
        totalAmount: Math.round((fee + tax) * 100) / 100,
        currency: store.pricingConfig.currency,
        durationDays: store.pricingConfig.deviceChangeSubscriptionDurationDays,
      });
      return;
    }

    // 1st free monthly change -> atomic transfer
    const now = new Date().toISOString();
    if (oldDevice) {
      oldDevice.status = 'revoked';
      oldDevice.revokedAt = now;
    }
    const newDevice: StoredDevice = {
      id: `dev_${crypto.randomUUID()}`,
      userId: user.id,
      installationId: devInfo.installationId,
      deviceName: devInfo.deviceName,
      platformLabel: devInfo.platform,
      hasHardwareKey: Boolean(devInfo.publicKeyJwk),
      hasPasskey: false,
      publicKeyJwk: devInfo.publicKeyJwk,
      status: 'active',
      activatedAt: now,
      lastActiveAt: now,
    };
    store.registeredDevices.push(newDevice);
    store.deviceChangeHistory.push({
      id: `dch_${crypto.randomUUID()}`,
      userId: user.id,
      previousDeviceId: oldDevice?.id ?? null,
      previousDeviceName: oldDevice?.deviceName ?? 'None',
      newDeviceId: newDevice.id,
      newDeviceName: newDevice.deviceName,
      changeDate: now,
      billingMonthKey: quota.monthKey,
      reason: 'free_monthly_change',
      isFree: true,
      feePaid: 0,
      currency: store.pricingConfig.currency,
      paymentReference: null,
      adminOverrideByUserId: null,
    });

    const role = getUserEffectiveRole(store, user);
    const { token } = createSingleActiveSession(store, user, role, newDevice, 'free_monthly_device_change');
    user.lastLoginAt = now;

    dispatchNotification(store, {
      userId: user.id,
      recipientEmail: user.email,
      category: 'security_alert',
      subject: 'Device registration changed (Free monthly change used)',
      bodyPreview: `Your registered device was transferred from "${oldDevice?.deviceName ?? 'None'}" to "${newDevice.deviceName}" on ${new Date().toUTCString()}. Your 1 free monthly change for ${quota.monthKey} has been used.`,
    });
    appendAuditLog(store, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: role,
      eventType: 'FREE_MONTHLY_DEVICE_CHANGE_COMPLETED',
      severity: 'info',
      summary: 'Completed 1st free monthly device transfer',
      details: `${oldDevice?.deviceName ?? 'None'} -> ${newDevice.deviceName}`,
    });

    saveStore(store);
    res.json({
      transferred: true,
      token,
      user: buildPublicUser(store, user),
    });
  });

  app.post('/api/devices/change/complete', (req, res) => {
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const paymentId = typeof req.body?.paymentId === 'string' ? req.body.paymentId.trim() : '';
    const devInfo = extractDeviceFromReq(req);

    if (!emailRaw || !password || !paymentId || !devInfo.installationId) {
      res.status(400).json({ error: 'Email, password, paymentId, and deviceId are required.' });
      return;
    }

    const store = ensureStore();
    const user = store.users.find((u) => u.email === emailRaw);
    if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
      res.status(401).json({ error: 'Invalid credentials.' });
      return;
    }
    const payment = store.payments.find(
      (p) => p.id === paymentId && p.userId === user.id && p.purpose === 'device_change',
    );
    if (!payment || payment.status !== 'confirmed' || !payment.webhookVerified) {
      res.status(402).json({
        error: 'Payment confirmation is not yet verified. Your previous device remains active.',
      });
      return;
    }

    const activeDevice = store.registeredDevices.find(
      (d) =>
        d.userId === user.id &&
        d.status === 'active' &&
        d.installationId === devInfo.installationId,
    );
    if (!activeDevice) {
      res.status(403).json({ error: 'Paid device transfer target does not match this device.' });
      return;
    }

    const role = getUserEffectiveRole(store, user);
    const { token } = createSingleActiveSession(store, user, role, activeDevice, 'paid_device_change');
    saveStore(store);
    res.json({ transferred: true, token, user: buildPublicUser(store, user) });
  });

  // Payment Checkout + Cryptographically Signed Webhook Verification (Part 8)
  app.post('/api/payments/checkout', (req, res) => {
    const store = ensureStore();
    let user: StoredUser | undefined;

    // Supports authenticated user OR credential-verified payer (for blocked device-change checkout)
    const auth = req.headers.authorization;
    if (auth?.startsWith('Bearer ')) {
      const decoded = verifySessionToken(auth.slice(7).trim());
      if (decoded) {
        const sess = store.sessions.find((s) => s.id === decoded.sid && s.active);
        if (sess) user = store.users.find((u) => u.id === decoded.uid);
      }
    }
    if (!user) {
      const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const candidate = store.users.find((u) => u.email === emailRaw);
      if (candidate && verifyPassword(password, candidate.passwordSalt, candidate.passwordHash)) {
        user = candidate;
      }
    }
    if (!user) {
      res.status(401).json({ error: 'Authentication required to create payment checkout.' });
      return;
    }

    const purpose = req.body?.purpose as
      | 'subscription'
      | 'company_package'
      | 'extra_seats'
      | 'device_change'
      | 'renewal';
    const provider = typeof req.body?.provider === 'string' ? req.body.provider.trim() : 'paystack_card';
    const billingCycle: BillingCycle = req.body?.billingCycle === 'annual' ? 'annual' : 'monthly';
    const pricing = store.pricingConfig;

    let amount = 0;
    let taxAmount = 0;
    let totalAmount = 0;
    let description = '';
    const metadata: Record<string, unknown> = { billingCycle };

    if (purpose === 'subscription' || purpose === 'renewal') {
      amount =
        billingCycle === 'annual' ? pricing.individualAnnualPrice : pricing.individualMonthlyPrice;
      const promo = Math.max(0, Math.min(90, pricing.promoDiscountPercent || 0)) / 100;
      amount = Math.round(amount * (1 - promo) * 100) / 100;
      taxAmount = Math.round(amount * (pricing.taxPercent / 100) * 100) / 100;
      totalAmount = Math.round((amount + taxAmount) * 100) / 100;
      description = `Individual ${billingCycle === 'annual' ? 'Annual' : 'Monthly'} Subscription`;
    } else if (purpose === 'company_package') {
      const pkgRaw = req.body?.packageType;
      const packageType: CompanyPackageType =
        pkgRaw === 'pkg_10' || pkgRaw === 'pkg_10_plus' ? pkgRaw : 'pkg_5';
      const seats = Number(req.body?.seats) || (packageType === 'pkg_10' ? 10 : 5);
      const breakdown = calculateCompanyPricingBreakdown(pricing, packageType, seats, billingCycle);
      amount = breakdown.finalPriceExclTax;
      taxAmount = breakdown.taxAmount;
      totalAmount = breakdown.finalPriceInclTax;
      description = `Company ${packageType.toUpperCase()} (${breakdown.seatCount} seats, ${billingCycle})`;
      metadata.packageType = packageType;
      metadata.seatCount = breakdown.seatCount;
      metadata.companyName =
        typeof req.body?.companyName === 'string' && req.body.companyName.trim()
          ? req.body.companyName.trim()
          : user.company.organisationName;
    } else if (purpose === 'extra_seats') {
      if (!user.companyId) {
        res.status(400).json({ error: 'Extra seats require an active Company account.' });
        return;
      }
      const company = store.companies.find((c) => c.id === user.companyId);
      if (!company) {
        res.status(404).json({ error: 'Company account not found.' });
        return;
      }
      const addSeats = Math.max(1, Math.round(Number(req.body?.addSeats) || 1));
      const newTotalSeats = Math.max(company.seatLimit + addSeats, addSeats);
      const perSeat =
        company.billingCycle === 'annual'
          ? pricing.company10PlusPerSeatAnnualPrice
          : pricing.company10PlusPerSeatMonthlyPrice;
      const promo = Math.max(0, Math.min(90, pricing.promoDiscountPercent || 0)) / 100;
      amount = Math.round(perSeat * addSeats * (1 - promo) * 100) / 100;
      taxAmount = Math.round(amount * (pricing.taxPercent / 100) * 100) / 100;
      totalAmount = Math.round((amount + taxAmount) * 100) / 100;
      description = `Add ${addSeats} extra company seat(s) (Total ${newTotalSeats})`;
      metadata.companyId = company.id;
      metadata.addSeats = addSeats;
    } else if (purpose === 'device_change') {
      const devInfo = extractDeviceFromReq(req);
      if (!devInfo.installationId) {
        res.status(400).json({ error: 'Target device installation ID is required.' });
        return;
      }
      amount = pricing.extraDeviceChangeFee;
      taxAmount = Math.round(amount * (pricing.taxPercent / 100) * 100) / 100;
      totalAmount = Math.round((amount + taxAmount) * 100) / 100;
      description = `Additional Device Change Fee (${devInfo.deviceName})`;
      metadata.newDevice = devInfo;
    } else {
      res.status(400).json({ error: 'Invalid payment purpose.' });
      return;
    }

    const paymentId = `pay_${crypto.randomUUID()}`;
    const payment: (typeof store.payments)[number] = {
      id: paymentId,
      ownerType:
        purpose === 'company_package' || purpose === 'extra_seats' ? 'company' : 'individual',
      ownerId: user.companyId ?? user.id,
      userId: user.id,
      purpose,
      provider,
      amount,
      taxAmount,
      totalAmount,
      currency: pricing.currency,
      status: 'pending',
      providerTxId: `tx_${crypto.randomUUID().slice(0, 12)}`,
      webhookVerified: false,
      description,
      createdAt: new Date().toISOString(),
      confirmedAt: null,
      metadata,
    };

    store.payments.unshift(payment);
    saveStore(store);

    const { metadata: _m, ...publicPayment } = payment;
    res.status(201).json({
      payment: publicPayment,
      webhookUrl: '/api/payments/webhook',
    });
  });

  // Verified Payment Webhook Endpoint (HMAC-SHA256)
  app.post('/api/payments/webhook', (req: AuthedRequest, res) => {
    const sigHeader =
      typeof req.headers['x-webhook-signature'] === 'string'
        ? req.headers['x-webhook-signature'].trim()
        : '';
    const rawBody = req.rawBody ?? JSON.stringify(req.body ?? {});
    if (!verifyWebhookSignature(rawBody, sigHeader)) {
      const store = ensureStore();
      appendAuditLog(store, {
        actorUserId: null,
        actorEmail: 'payment_webhook',
        actorRole: 'system',
        eventType: 'PAYMENT_WEBHOOK_INVALID_SIGNATURE',
        severity: 'critical',
        summary: 'Rejected payment webhook with invalid cryptographic signature',
        details: `Payment ID: ${String(req.body?.paymentId ?? 'unknown')}`,
      });
      saveStore(store);
      res.status(401).json({ error: 'Invalid payment webhook signature.' });
      return;
    }

    const paymentId = typeof req.body?.paymentId === 'string' ? req.body.paymentId : '';
    const eventStatus = req.body?.status === 'failed' ? 'failed' : 'confirmed';
    const providerTxId =
      typeof req.body?.providerTxId === 'string' ? req.body.providerTxId : undefined;

    const store = ensureStore();
    const payment = store.payments.find((p) => p.id === paymentId);
    if (!payment) {
      res.status(404).json({ error: 'Payment intent not found.' });
      return;
    }

    const user = store.users.find((u) => u.id === payment.userId);
    if (!user) {
      res.status(404).json({ error: 'Payment owner account not found.' });
      return;
    }

    if (payment.status === 'confirmed' && payment.webhookVerified) {
      res.json({ ok: true, idempotent: true, paymentStatus: payment.status });
      return;
    }

    if (eventStatus === 'failed') {
      payment.status = 'failed';
      payment.webhookVerified = true;
      dispatchNotification(store, {
        userId: user.id,
        recipientEmail: user.email,
        category: 'payment_failed',
        subject: 'Payment unsuccessful — No changes applied',
        bodyPreview: `Payment for "${payment.description}" (${payment.currency} ${payment.totalAmount.toFixed(2)}) failed. Existing devices and licences remain unchanged.`,
      });
      appendAuditLog(store, {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: getUserEffectiveRole(store, user),
        eventType: 'PAYMENT_FAILED_VERIFIED',
        severity: 'warning',
        summary: `Verified payment failure for ${payment.purpose}`,
        details: `${payment.description}; existing entitlements untouched.`,
      });
      saveStore(store);
      res.json({ ok: true, paymentStatus: 'failed' });
      return;
    }

    // Payment CONFIRMED -> create paid invoice & activate exact entitlement
    const now = new Date();
    const nowIso = now.toISOString();
    payment.status = 'confirmed';
    payment.webhookVerified = true;
    payment.confirmedAt = nowIso;
    if (providerTxId) payment.providerTxId = providerTxId;

    const invoiceNumber = generateInvoiceNumber(store);
    const invoice = {
      id: `inv_${crypto.randomUUID()}`,
      invoiceNumber,
      paymentId: payment.id,
      recipientName: user.company.organisationName || user.fullName,
      recipientEmail: user.email,
      description: payment.description,
      subtotal: payment.amount,
      taxAmount: payment.taxAmount,
      totalAmount: payment.totalAmount,
      currency: payment.currency,
      status: 'paid' as const,
      issuedAt: nowIso,
    };
    store.invoices.unshift(invoice);

    const cycle: BillingCycle = payment.metadata?.billingCycle === 'annual' ? 'annual' : 'monthly';
    const nextExpiry = new Date(now);
    if (cycle === 'annual') nextExpiry.setFullYear(nextExpiry.getFullYear() + 1);
    else nextExpiry.setMonth(nextExpiry.getMonth() + 1);

    if (payment.purpose === 'subscription' || payment.purpose === 'renewal') {
      user.subscription = {
        plan: cycle,
        status: 'active',
        renewedAt: nowIso,
        expiresAt: nextExpiry.toISOString(),
        lastExpiryNoticeFor: null,
      };
    } else if (payment.purpose === 'company_package') {
      const pkgType: CompanyPackageType =
        (payment.metadata?.packageType as CompanyPackageType) || 'pkg_5';
      const seatCount = Number(payment.metadata?.seatCount) || (pkgType === 'pkg_10' ? 10 : 5);
      const cmpName =
        typeof payment.metadata?.companyName === 'string' && payment.metadata.companyName
          ? payment.metadata.companyName
          : user.company.organisationName || `${user.fullName}'s Team`;

      user.accountType = 'company';
      user.role = 'company_admin';
      const roleRow = store.userRoles.find((r) => r.userId === user.id);
      if (roleRow) roleRow.role = 'company_admin';

      let company = user.companyId
        ? store.companies.find((c) => c.id === user.companyId)
        : undefined;
      if (!company) {
        company = {
          id: `cmp_${crypto.randomUUID()}`,
          name: cmpName,
          ownerUserId: user.id,
          packageType: pkgType,
          seatLimit: seatCount,
          billingCycle: cycle,
          subscription: {
            plan: cycle,
            status: 'active',
            renewedAt: nowIso,
            expiresAt: nextExpiry.toISOString(),
          },
          createdAt: nowIso,
        };
        store.companies.push(company);
        user.companyId = company.id;
        store.companyMembers.push({
          id: `mem_${crypto.randomUUID()}`,
          companyId: company.id,
          userId: user.id,
          email: user.email,
          fullName: user.fullName,
          companyRole: 'company_admin',
          status: 'active',
          inviteTokenHash: null,
          invitedAt: nowIso,
          joinedAt: nowIso,
          revokedAt: null,
          lastLoginAt: user.lastLoginAt,
        });
      } else {
        company.packageType = pkgType;
        company.billingCycle = cycle;
        company.subscription = {
          plan: cycle,
          status: 'active',
          renewedAt: nowIso,
          expiresAt: nextExpiry.toISOString(),
        };
      }
      syncCompanySeatsAndLicences(store, company, seatCount);
      // Ensure Seat #1 is assigned to the Company Admin
      const seat1 = store.companyLicences.find(
        (l) => l.companyId === company!.id && l.seatNumber === 1,
      );
      const adminMember = store.companyMembers.find(
        (m) => m.companyId === company!.id && m.userId === user.id,
      );
      if (seat1) {
        seat1.status = 'assigned';
        seat1.assignedUserId = user.id;
        seat1.assignedMemberId = adminMember?.id ?? null;
        seat1.assignedAt = seat1.assignedAt || nowIso;
      }
    } else if (payment.purpose === 'extra_seats') {
      const companyId = String(payment.metadata?.companyId ?? user.companyId ?? '');
      const company = store.companies.find((c) => c.id === companyId);
      const addSeats = Math.max(1, Number(payment.metadata?.addSeats) || 1);
      if (company) {
        if (company.seatLimit + addSeats > 10) {
          company.packageType = 'pkg_10_plus';
        }
        syncCompanySeatsAndLicences(store, company, company.seatLimit + addSeats);
      }
    } else if (payment.purpose === 'device_change') {
      const nd = payment.metadata?.newDevice as
        | { installationId: string; deviceName: string; platform: string; publicKeyJwk?: JsonWebKey | null }
        | undefined;
      if (nd?.installationId) {
        const oldDev =
          store.registeredDevices.find((d) => d.userId === user.id && d.status === 'active') ?? null;
        if (oldDev) {
          oldDev.status = 'revoked';
          oldDev.revokedAt = nowIso;
        }
        for (const s of store.sessions) {
          if (s.userId === user.id && s.active) {
            s.active = false;
            s.revokedReason = 'paid_device_change';
          }
        }
        const newDev: StoredDevice = {
          id: `dev_${crypto.randomUUID()}`,
          userId: user.id,
          installationId: nd.installationId,
          deviceName: nd.deviceName || 'Authorised Device',
          platformLabel: nd.platform || 'web',
          hasHardwareKey: Boolean(nd.publicKeyJwk),
          hasPasskey: false,
          publicKeyJwk: nd.publicKeyJwk ?? null,
          status: 'active',
          activatedAt: nowIso,
          lastActiveAt: nowIso,
        };
        store.registeredDevices.push(newDev);
        store.deviceChangeHistory.push({
          id: `dch_${crypto.randomUUID()}`,
          userId: user.id,
          previousDeviceId: oldDev?.id ?? null,
          previousDeviceName: oldDev?.deviceName ?? 'None',
          newDeviceId: newDev.id,
          newDeviceName: newDev.deviceName,
          changeDate: nowIso,
          billingMonthKey: getMonthKeyInTimezone(user.billingTimezone),
          reason: 'paid_change',
          isFree: false,
          feePaid: payment.totalAmount,
          currency: payment.currency,
          paymentReference: invoiceNumber,
          adminOverrideByUserId: null,
        });
        dispatchNotification(store, {
          userId: user.id,
          recipientEmail: user.email,
          category: 'security_alert',
          subject: 'Paid device transfer completed',
          bodyPreview: `Your registered device has been changed to "${newDev.deviceName}" following confirmed payment (${invoiceNumber}).`,
        });
      }
    }

    dispatchNotification(store, {
      userId: user.id,
      recipientEmail: user.email,
      category: 'payment_invoice',
      subject: `Payment confirmed — Invoice ${invoiceNumber}`,
      bodyPreview: `${payment.description}: ${payment.currency} ${payment.totalAmount.toFixed(2)} paid. Invoice ${invoiceNumber} issued.`,
    });
    appendAuditLog(store, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: getUserEffectiveRole(store, user),
      eventType: 'PAYMENT_CONFIRMED_AND_PROVISIONED',
      severity: 'info',
      summary: `Confirmed ${payment.purpose} via verified webhook`,
      details: `${invoiceNumber} · ${payment.currency} ${payment.totalAmount.toFixed(2)}`,
    });

    saveStore(store);
    res.json({ ok: true, paymentStatus: 'confirmed', invoice });
  });

  // Sandbox gateway settlement helper (only signs & triggers verified webhook handler in non-production preview)
  if (IS_NON_PROD) {
    app.post('/api/payments/sandbox-settle', (req, res) => {
      const paymentId = typeof req.body?.paymentId === 'string' ? req.body.paymentId : '';
      const outcome = req.body?.status === 'failed' ? 'failed' : 'confirmed';
      const payload = JSON.stringify({
        paymentId,
        status: outcome,
        providerTxId: `sbx_${crypto.randomUUID().slice(0, 10)}`,
      });
      const sig = signWebhookPayload(payload);

      // Forward internally through HTTP to our exact /api/payments/webhook verifier
      const webhookReq = http.request(
        {
          hostname: '127.0.0.1',
          port: PORT,
          path: '/api/payments/webhook',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(payload),
            'X-Webhook-Signature': sig,
          },
        },
        (webhookRes) => {
          let body = '';
          webhookRes.on('data', (chunk) => {
            body += chunk;
          });
          webhookRes.on('end', () => {
            try {
              res.status(webhookRes.statusCode || 200).json(JSON.parse(body));
            } catch {
              res.status(webhookRes.statusCode || 200).send(body);
            }
          });
        },
      );
      webhookReq.on('error', (err) => {
        res.status(500).json({ error: err.message });
      });
      webhookReq.write(payload);
      webhookReq.end();
    });
  }

  // Billing Summary, Payments & Invoices for logged-in user
  app.get('/api/billing/summary', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const user = store.users.find((u) => u.id === req.userId)!;
    const ownerIds = [user.id, ...(user.companyId ? [user.companyId] : [])];
    const payments = store.payments
      .filter((p) => p.userId === user.id || ownerIds.includes(p.ownerId))
      .map(({ metadata: _m, ...rest }) => rest);
    const paymentIds = new Set(payments.map((p) => p.id));
    const invoices = store.invoices.filter((inv) => paymentIds.has(inv.paymentId));
    res.json({
      subscription: getEffectiveSubscriptionForUser(store, user),
      pricing: store.pricingConfig,
      payments,
      invoices,
    });
  });

  // Company Admin Dashboard, Invites, Revocation & Seats (Part 3)
  app.get('/api/company/dashboard', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const user = store.users.find((u) => u.id === req.userId)!;
    if (!user.companyId) {
      res.status(404).json({ error: 'No company workspace associated with this account.' });
      return;
    }
    const summary = buildCompanySummary(store, user.companyId);
    if (!summary) {
      res.status(404).json({ error: 'Company record not found.' });
      return;
    }
    const companyPayments = store.payments
      .filter((p) => p.ownerId === user.companyId || p.userId === user.id)
      .map(({ metadata: _m, ...rest }) => rest);
    const pIds = new Set(companyPayments.map((p) => p.id));
    const companyInvoices = store.invoices.filter((i) => pIds.has(i.paymentId));
    res.json({
      company: summary,
      payments: companyPayments,
      invoices: companyInvoices,
      pricing: store.pricingConfig,
    });
  });

  app.post(
    '/api/company/invite',
    requireAuth,
    requireRole('company_admin', 'admin'),
    async (req: AuthedRequest, res) => {
      const store = ensureStore();
      const actor = store.users.find((u) => u.id === req.userId)!;
      const targetCompanyId =
        req.userRole === 'admin' && typeof req.body?.companyId === 'string'
          ? req.body.companyId
          : actor.companyId;
      if (!targetCompanyId) {
        res.status(400).json({ error: 'Company account is required.' });
        return;
      }
      const company = store.companies.find((c) => c.id === targetCompanyId);
      if (!company) {
        res.status(404).json({ error: 'Company not found.' });
        return;
      }

      const subState = evaluateSubscriptionState(
        company.subscription,
        store.pricingConfig.gracePeriodDays,
        0,
      );
      if (subState.status === 'expired' || subState.status === 'cancelled') {
        res.status(402).json({
          error: 'Company subscription has expired. Please renew before assigning new employee seats.',
        });
        return;
      }

      const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
      const companyRole: 'company_admin' | 'employee' =
        req.body?.companyRole === 'company_admin' ? 'company_admin' : 'employee';

      if (!emailRaw || !emailRaw.includes('@') || !fullName) {
        res.status(400).json({ error: 'Employee full name and valid email are required.' });
        return;
      }
      if (
        store.companyMembers.some(
          (m) =>
            m.companyId === company.id &&
            m.email === emailRaw &&
            (m.status === 'invited' || m.status === 'active'),
        )
      ) {
        res.status(409).json({ error: 'This employee email already holds an active or pending seat.' });
        return;
      }

      const availableSeat = store.companyLicences
        .filter((l) => l.companyId === company.id && l.status === 'available')
        .sort((a, b) => a.seatNumber - b.seatNumber)[0];

      if (!availableSeat) {
        res.status(402).json({
          code: 'COMPANY_SEAT_LIMIT_REACHED',
          error:
            'All paid user licences are currently occupied. Revoke an unused seat or purchase additional seats.',
        });
        return;
      }

      const now = new Date().toISOString();
      const inviteToken = crypto.randomBytes(20).toString('hex');
      const memberId = `mem_${crypto.randomUUID()}`;
      const member = {
        id: memberId,
        companyId: company.id,
        userId: null,
        email: emailRaw,
        fullName,
        companyRole,
        status: 'invited' as const,
        inviteTokenHash: hashOpaqueToken(inviteToken),
        invitedAt: now,
        joinedAt: null,
        revokedAt: null,
        lastLoginAt: null,
      };
      store.companyMembers.push(member);

      availableSeat.status = 'assigned';
      availableSeat.assignedMemberId = memberId;
      availableSeat.assignedAt = now;

      const baseAppUrl = resolvePublicAppUrl(req);
      const emailDelivery = await deliverAuthEmail(store, {
        userId: actor.id,
        recipientEmail: emailRaw,
        category: 'company_invite',
        subject: `Invitation to join ${company.name} on CABINETORA`,
        bodyPreview: `Hello ${fullName},\n\n${actor.fullName} invited you to join ${company.name} (Seat #${availableSeat.seatNumber}) on CABINETORA.\n\nOpen ${baseAppUrl}?inviteToken=${inviteToken} to set your own password and register your device.`,
      });

      appendAuditLog(store, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: getUserEffectiveRole(store, actor),
        eventType: 'COMPANY_EMPLOYEE_INVITED',
        severity: 'info',
        summary: `Invited ${emailRaw} to ${company.name} Seat #${availableSeat.seatNumber}`,
        details: `Role: ${companyRole}`,
      });

      saveStore(store);
      res.status(201).json({
        company: buildCompanySummary(store, company.id),
        inviteId: memberId,
        emailSent: emailDelivery.sent,
        ...(IS_NON_PROD && !emailDelivery.sent ? { sandboxInviteToken: inviteToken } : {}),
      });
    },
  );

  // Employee Invite Acceptance (Employee sets OWN password + verifies email + registers 1 device)
  app.post('/api/company/invites/accept', (req, res) => {
    const inviteToken = typeof req.body?.inviteToken === 'string' ? req.body.inviteToken.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const fullNameOverride =
      typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
    const phone = typeof req.body?.phone === 'string' ? req.body.phone.trim() : '';
    const devInfo = extractDeviceFromReq(req);

    if (!inviteToken) {
      res.status(400).json({ error: 'Invitation token is required.' });
      return;
    }
    const pwErr = validatePasswordStrength(password);
    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }
    if (!devInfo.installationId) {
      res.status(400).json({ error: 'Device installation identifier is required.' });
      return;
    }

    const store = ensureStore();
    const tokenHash = hashOpaqueToken(inviteToken);
    const member = store.companyMembers.find(
      (m) => m.inviteTokenHash === tokenHash && m.status === 'invited',
    );
    if (!member) {
      res.status(404).json({ error: 'Invitation token is invalid, already used, or revoked.' });
      return;
    }
    const company = store.companies.find((c) => c.id === member.companyId);
    if (!company) {
      res.status(404).json({ error: 'Company account not found.' });
      return;
    }

    if (store.users.some((u) => u.email === member.email)) {
      res.status(409).json({ error: 'An account with this employee email already exists.' });
      return;
    }

    const now = new Date().toISOString();
    const salt = crypto.randomBytes(16).toString('hex');
    const userId = `usr_${crypto.randomUUID()}`;
    const userRole: UserRole =
      member.companyRole === 'company_admin' ? 'company_admin' : 'client';

    const employeeUser: StoredUser = {
      id: userId,
      email: member.email,
      fullName: fullNameOverride || member.fullName,
      phone,
      role: userRole,
      accountType: 'company',
      companyId: company.id,
      emailVerified: true,
      verificationCodeHash: null,
      verificationExpiresAt: null,
      passwordResetTokenHash: null,
      passwordResetExpiresAt: null,
      mfaEnabled: false,
      mfaCodeHash: null,
      mfaExpiresAt: null,
      billingTimezone: 'UTC',
      status: 'active',
      failedLoginAttempts: 0,
      lockedUntil: null,
      passwordSalt: salt,
      passwordHash: hashPassword(password, salt),
      company: {
        organisationName: company.name,
        details: '',
        phone,
        email: member.email,
        logoDataUrl: null,
      },
      subscription: { ...company.subscription },
      createdAt: now,
      lastLoginAt: now,
    };

    store.users.push(employeeUser);
    store.userRoles.push({
      userId,
      role: userRole,
      assignedBy: `company:${company.id}`,
      assignedAt: now,
    });

    member.userId = userId;
    member.fullName = employeeUser.fullName;
    member.status = 'active';
    member.inviteTokenHash = null;
    member.joinedAt = now;
    member.lastLoginAt = now;

    const seat = store.companyLicences.find(
      (l) => l.companyId === company.id && l.assignedMemberId === member.id,
    );
    if (seat) {
      seat.assignedUserId = userId;
      seat.status = 'assigned';
    }

    const device: StoredDevice = {
      id: `dev_${crypto.randomUUID()}`,
      userId,
      installationId: devInfo.installationId,
      deviceName: devInfo.deviceName,
      platformLabel: devInfo.platform,
      hasHardwareKey: Boolean(devInfo.publicKeyJwk),
      hasPasskey: false,
      publicKeyJwk: devInfo.publicKeyJwk,
      status: 'active',
      activatedAt: now,
      lastActiveAt: now,
    };
    store.registeredDevices.push(device);
    store.deviceChangeHistory.push({
      id: `dch_${crypto.randomUUID()}`,
      userId,
      previousDeviceId: null,
      previousDeviceName: 'None',
      newDeviceId: device.id,
      newDeviceName: device.deviceName,
      changeDate: now,
      billingMonthKey: getMonthKeyInTimezone(employeeUser.billingTimezone),
      reason: 'initial_registration',
      isFree: true,
      feePaid: 0,
      currency: store.pricingConfig.currency,
      paymentReference: null,
      adminOverrideByUserId: null,
    });

    const { token } = createSingleActiveSession(store, employeeUser, userRole, device);
    dispatchNotification(store, {
      userId,
      recipientEmail: employeeUser.email,
      category: 'welcome',
      subject: `Welcome to ${company.name} on CABINETORA`,
      bodyPreview: `Your company employee account (${employeeUser.email}) is active on device "${device.deviceName}".`,
    });
    appendAuditLog(store, {
      actorUserId: userId,
      actorEmail: employeeUser.email,
      actorRole: userRole,
      eventType: 'COMPANY_INVITE_ACCEPTED',
      severity: 'info',
      summary: `Employee joined ${company.name} and registered single device`,
      details: `Device: ${device.deviceName}`,
    });

    saveStore(store);
    res.status(201).json({ token, user: buildPublicUser(store, employeeUser) });
  });

  app.post(
    '/api/company/members/:memberId/revoke',
    requireAuth,
    requireRole('company_admin', 'admin'),
    (req: AuthedRequest, res) => {
      const store = ensureStore();
      const actor = store.users.find((u) => u.id === req.userId)!;
      const member = store.companyMembers.find((m) => m.id === req.params.memberId);
      if (!member) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }
      if (req.userRole !== 'admin' && member.companyId !== actor.companyId) {
        res.status(403).json({ error: 'Cannot manage members of another company.' });
        return;
      }
      if (member.userId === actor.id) {
        res.status(400).json({ error: 'Cannot revoke your own company admin seat.' });
        return;
      }

      const now = new Date().toISOString();
      member.status = 'revoked';
      member.revokedAt = now;
      member.inviteTokenHash = null;

      // Free the company licence seat immediately
      for (const lic of store.companyLicences) {
        if (lic.companyId === member.companyId && lic.assignedMemberId === member.id) {
          lic.status = 'available';
          lic.assignedMemberId = null;
          lic.assignedUserId = null;
          lic.assignedAt = null;
        }
      }

      if (member.userId) {
        const empUser = store.users.find((u) => u.id === member.userId);
        if (empUser) empUser.status = 'suspended';
        for (const dev of store.registeredDevices) {
          if (dev.userId === member.userId && dev.status === 'active') {
            dev.status = 'revoked';
            dev.revokedAt = now;
          }
        }
        for (const sess of store.sessions) {
          if (sess.userId === member.userId && sess.active) {
            sess.active = false;
            sess.revokedReason = 'company_access_revoked';
          }
        }
        dispatchNotification(store, {
          userId: member.userId,
          recipientEmail: member.email,
          category: 'licence_revoked',
          subject: 'Company licence access revoked',
          bodyPreview: `Your company seat access was revoked on ${new Date().toUTCString()} and your active device session has been terminated.`,
        });
      }

      appendAuditLog(store, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: getUserEffectiveRole(store, actor),
        eventType: 'COMPANY_MEMBER_REVOKED_SEAT_FREED',
        severity: 'warning',
        summary: `Revoked employee ${member.email} and freed licence seat`,
        details: 'Device & sessions revoked; audit history preserved.',
      });

      saveStore(store);
      res.json({ company: buildCompanySummary(store, member.companyId) });
    },
  );

  app.post(
    '/api/company/members/:memberId/toggle-disable',
    requireAuth,
    requireRole('company_admin', 'admin'),
    (req: AuthedRequest, res) => {
      const store = ensureStore();
      const actor = store.users.find((u) => u.id === req.userId)!;
      const member = store.companyMembers.find((m) => m.id === req.params.memberId);
      if (!member) {
        res.status(404).json({ error: 'Member not found.' });
        return;
      }
      if (req.userRole !== 'admin' && member.companyId !== actor.companyId) {
        res.status(403).json({ error: 'Cannot manage members of another company.' });
        return;
      }
      if (member.status === 'revoked' || member.status === 'invited') {
        res.status(400).json({ error: 'Only active or disabled employees can be toggled.' });
        return;
      }

      const nextStatus = member.status === 'disabled' ? 'active' : 'disabled';
      member.status = nextStatus;
      if (member.userId) {
        const u = store.users.find((x) => x.id === member.userId);
        if (u) u.status = nextStatus === 'disabled' ? 'suspended' : 'active';
        if (nextStatus === 'disabled') {
          for (const s of store.sessions) {
            if (s.userId === member.userId && s.active) {
              s.active = false;
              s.revokedReason = 'company_member_disabled';
            }
          }
        }
      }
      saveStore(store);
      res.json({ company: buildCompanySummary(store, member.companyId) });
    },
  );

  // Notifications Inbox
  app.get('/api/notifications', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const list = store.notificationRecords
      .filter((n) => n.userId === req.userId)
      .slice(0, 60);
    res.json({ notifications: list });
  });

  app.post('/api/notifications/read', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const targetId = typeof req.body?.id === 'string' ? req.body.id : null;
    for (const n of store.notificationRecords) {
      if (n.userId === req.userId && (!targetId || n.id === targetId)) {
        n.read = true;
      }
    }
    saveStore(store);
    res.json({ ok: true });
  });

  // Takelight AI Support & Escalation (Part 6)
  function escalateConversationToHumanTicket(params: {
    store: StoreSchema;
    user: StoredUser;
    category: SupportCategory;
    reason: string;
    latestMessage: string;
    history: { senderRole: 'customer' | 'ai'; body: string; createdAt?: string }[];
    stepsAttempted: string[];
    errorContext?: string;
  }) {
    const { store, user } = params;
    const now = new Date().toISOString();
    const ticketId = `tkt_${crypto.randomUUID()}`;
    const ticketNumber = generateTicketNumber(store);
    const subState = getEffectiveSubscriptionForUser(store, user);
    const companyName = user.company.organisationName || 'Individual';

    const ticket = {
      id: ticketId,
      ticketNumber,
      userId: user.id,
      userEmail: user.email,
      userName: user.fullName,
      companyName,
      subscriptionSummary: `${subState.plan.toUpperCase()} (${subState.status})`,
      category: params.category,
      subject: params.latestMessage.slice(0, 80) || 'Support Escalation',
      status: 'Waiting for Agent' as SupportTicketStatus,
      assignedAgentId: null,
      assignedAgentName: null,
      aiEscalated: true,
      escalationReason: params.reason,
      stepsAttempted: params.stepsAttempted,
      errorContext: params.errorContext || '',
      createdAt: now,
      updatedAt: now,
      resolvedAt: null,
    };
    store.supportTickets.unshift(ticket);

    for (const item of params.history) {
      store.supportMessages.push({
        id: `msg_${crypto.randomUUID()}`,
        ticketId,
        senderRole: item.senderRole,
        senderId: item.senderRole === 'customer' ? user.id : null,
        senderName: item.senderRole === 'customer' ? user.fullName : 'Takelight AI Assistant',
        body: item.body,
        isInternalNote: false,
        createdAt: item.createdAt || now,
      });
    }

    store.supportMessages.push({
      id: `msg_${crypto.randomUUID()}`,
      ticketId,
      senderRole: 'customer',
      senderId: user.id,
      senderName: user.fullName,
      body: params.latestMessage,
      isInternalNote: false,
      createdAt: now,
    });

    const handoverBody = `I’m transferring your enquiry to our human support team. Your support reference number is ${ticketNumber}. Our team will continue from where the AI assistant left off.`;
    store.supportMessages.push({
      id: `msg_${crypto.randomUUID()}`,
      ticketId,
      senderRole: 'system',
      senderId: null,
      senderName: 'Takelight Support System',
      body: handoverBody,
      isInternalNote: false,
      createdAt: now,
    });

    dispatchNotification(store, {
      userId: user.id,
      recipientEmail: user.email,
      category: 'support_ticket',
      subject: `Support Ticket ${ticketNumber} Opened`,
      bodyPreview: `Your enquiry was transferred to Takelight human support (${ticketNumber}). Reason: ${params.reason}`,
    });
    appendAuditLog(store, {
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: getUserEffectiveRole(store, user),
      eventType: 'AI_SUPPORT_ESCALATED_TO_HUMAN',
      severity: params.category === 'security' ? 'warning' : 'info',
      summary: `Support ticket ${ticketNumber} created via AI handover`,
      details: `Category: ${params.category}; Reason: ${params.reason}`,
    });

    const ticketMsgs = store.supportMessages.filter(
      (m) => m.ticketId === ticketId && !m.isInternalNote,
    );
    return { ticket: { ...ticket, messages: ticketMsgs }, handoverBody };
  }

  app.get('/api/support/my-tickets', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const tickets = store.supportTickets
      .filter((t) => t.userId === req.userId)
      .map((t) => ({
        ...t,
        messages: store.supportMessages.filter(
          (m) => m.ticketId === t.id && !m.isInternalNote,
        ),
      }));
    const activeHumanTicket =
      tickets.find(
        (t) =>
          t.status === 'Waiting for Agent' ||
          t.status === 'Assigned' ||
          t.status === 'In Progress' ||
          t.status === 'Waiting for Customer' ||
          t.status === 'Escalated to Admin',
      ) ?? null;
    res.json({ tickets, activeHumanTicket });
  });

  app.post('/api/support/chat', requireAuth, async (req: AuthedRequest, res) => {
    const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
    const historyRaw = Array.isArray(req.body?.history) ? req.body.history : [];
    const errorContext =
      typeof req.body?.errorContext === 'string' ? req.body.errorContext.slice(0, 300) : '';

    if (!message) {
      res.status(400).json({ error: 'Support message cannot be empty.' });
      return;
    }

    const store = ensureStore();
    const user = store.users.find((u) => u.id === req.userId)!;

    // Anti-Loop Rule: If customer already has an open human-handled ticket, route straight to human ticket
    const openHumanTicket = store.supportTickets.find(
      (t) =>
        t.userId === user.id &&
        (t.status === 'Waiting for Agent' ||
          t.status === 'Assigned' ||
          t.status === 'In Progress' ||
          t.status === 'Waiting for Customer' ||
          t.status === 'Escalated to Admin'),
    );

    if (openHumanTicket) {
      const now = new Date().toISOString();
      const msgRecord = {
        id: `msg_${crypto.randomUUID()}`,
        ticketId: openHumanTicket.id,
        senderRole: 'customer' as const,
        senderId: user.id,
        senderName: user.fullName,
        body: message,
        isInternalNote: false,
        createdAt: now,
      };
      store.supportMessages.push(msgRecord);
      openHumanTicket.updatedAt = now;
      if (openHumanTicket.status === 'Waiting for Customer') {
        openHumanTicket.status = 'In Progress';
      }
      saveStore(store);
      const msgs = store.supportMessages.filter(
        (m) => m.ticketId === openHumanTicket.id && !m.isInternalNote,
      );
      res.json({
        mode: 'human_ticket',
        escalated: false,
        reply: `Your message has been added to open support ticket ${openHumanTicket.ticketNumber}. A Takelight support agent will continue from here.`,
        ticket: { ...openHumanTicket, messages: msgs },
      });
      return;
    }

    const sanitizedHistory: { senderRole: 'customer' | 'ai'; body: string; createdAt?: string }[] =
      historyRaw
        .filter(
          (h: unknown): h is { senderRole: string; body: string; createdAt?: string } =>
            Boolean(h) && typeof (h as { body?: unknown }).body === 'string',
        )
        .map((h: { senderRole: string; body: string; createdAt?: string }) => ({
          senderRole: (h.senderRole === 'ai' ? 'ai' : 'customer') as 'ai' | 'customer',
          body: String(h.body).slice(0, 1500),
          createdAt: typeof h.createdAt === 'string' ? h.createdAt : undefined,
        }));

    const subState = getEffectiveSubscriptionForUser(store, user);
    const activeDev = store.registeredDevices.find(
      (d) => d.userId === user.id && d.status === 'active',
    );

    const evalResult = await runAiFirstResponder({
      message,
      history: sanitizedHistory,
      customerContext: {
        fullName: user.fullName,
        accountType: user.accountType,
        subscriptionStatus: subState.status,
        subscriptionPlan: subState.plan,
        activeDeviceName: activeDev?.deviceName ?? null,
      },
    });

    if (!evalResult.ok && evalResult.aiUnavailable) {
      res.status(503).json({
        aiUnavailable: true,
        error: evalResult.errorMessage || 'AI assistant unavailable right now.',
      });
      return;
    }

    if (evalResult.shouldEscalate) {
      const { ticket, handoverBody } = escalateConversationToHumanTicket({
        store,
        user,
        category: evalResult.category,
        reason: evalResult.escalationReason || 'Transferred to human support',
        latestMessage: message,
        history: sanitizedHistory,
        stepsAttempted: evalResult.stepsSuggested,
        errorContext,
      });
      saveStore(store);
      res.json({
        mode: 'human_ticket',
        escalated: true,
        reply: handoverBody,
        ticket,
      });
      return;
    }

    res.json({
      mode: 'ai',
      escalated: false,
      reply: evalResult.reply,
      category: evalResult.category,
      stepsSuggested: evalResult.stepsSuggested,
    });
  });

  app.post('/api/support/escalate', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const user = store.users.find((u) => u.id === req.userId)!;
    const message =
      typeof req.body?.message === 'string' && req.body.message.trim()
        ? req.body.message.trim()
        : 'Customer requested direct transfer to a human support agent.';
    const category = sanitizeSupportCategory(req.body?.category);
    const reason =
      typeof req.body?.reason === 'string' && req.body.reason.trim()
        ? req.body.reason.trim()
        : 'Manual customer escalation to human support.';
    const historyRaw = Array.isArray(req.body?.history) ? req.body.history : [];
    const sanitizedHistory: { senderRole: 'customer' | 'ai'; body: string; createdAt?: string }[] =
      historyRaw
        .filter(
          (h: unknown): h is { senderRole: string; body: string; createdAt?: string } =>
            Boolean(h) && typeof (h as { body?: unknown }).body === 'string',
        )
        .map((h: { senderRole: string; body: string; createdAt?: string }) => ({
          senderRole: (h.senderRole === 'ai' ? 'ai' : 'customer') as 'ai' | 'customer',
          body: String(h.body).slice(0, 1500),
          createdAt: typeof h.createdAt === 'string' ? h.createdAt : undefined,
        }));

    const { ticket, handoverBody } = escalateConversationToHumanTicket({
      store,
      user,
      category,
      reason,
      latestMessage: message,
      history: sanitizedHistory,
      stepsAttempted: [],
      errorContext: typeof req.body?.errorContext === 'string' ? req.body.errorContext : '',
    });
    saveStore(store);
    res.status(201).json({ escalated: true, reply: handoverBody, ticket });
  });

  // Support Staff Agent Workspace APIs (Part 5 & 6)
  app.get(
    '/api/support/agent/tickets',
    requireAuth,
    requireRole('support_staff', 'admin'),
    (req: AuthedRequest, res) => {
      const store = ensureStore();
      const statusFilter = typeof req.query.status === 'string' ? req.query.status : '';
      const categoryFilter = typeof req.query.category === 'string' ? req.query.category : '';

      const tickets = store.supportTickets
        .filter((t) => (!statusFilter ? true : t.status === statusFilter))
        .filter((t) => (!categoryFilter ? true : t.category === categoryFilter))
        .map((t) => {
          const customer = store.users.find((u) => u.id === t.userId);
          return {
            ...t,
            customerAccountStatus: customer?.status ?? 'unknown',
            customerDeviceName:
              store.registeredDevices.find((d) => d.userId === t.userId && d.status === 'active')
                ?.deviceName ?? null,
            messages: store.supportMessages.filter((m) => m.ticketId === t.id),
          };
        });

      const agents = store.users
        .filter((u) => {
          const r = getUserEffectiveRole(store, u);
          return r === 'support_staff' || r === 'admin';
        })
        .map((u) => ({
          id: u.id,
          fullName: u.fullName,
          email: u.email,
          role: getUserEffectiveRole(store, u),
        }));

      res.json({ tickets, agents });
    },
  );

  app.post(
    '/api/support/agent/tickets/:id/accept',
    requireAuth,
    requireRole('support_staff', 'admin'),
    (req: AuthedRequest, res) => {
      const store = ensureStore();
      const agent = store.users.find((u) => u.id === req.userId)!;
      const ticket = store.supportTickets.find((t) => t.id === req.params.id);
      if (!ticket) {
        res.status(404).json({ error: 'Ticket not found.' });
        return;
      }
      const now = new Date().toISOString();
      ticket.assignedAgentId = agent.id;
      ticket.assignedAgentName = agent.fullName;
      ticket.status = 'Assigned';
      ticket.updatedAt = now;
      store.supportMessages.push({
        id: `msg_${crypto.randomUUID()}`,
        ticketId: ticket.id,
        senderRole: 'system',
        senderId: agent.id,
        senderName: 'Takelight Support System',
        body: `${agent.fullName} accepted ticket ${ticket.ticketNumber}.`,
        isInternalNote: false,
        createdAt: now,
      });
      saveStore(store);
      res.json({
        ticket: {
          ...ticket,
          messages: store.supportMessages.filter((m) => m.ticketId === ticket.id),
        },
      });
    },
  );

  app.post(
    '/api/support/agent/tickets/:id/reply',
    requireAuth,
    requireRole('support_staff', 'admin'),
    (req: AuthedRequest, res) => {
      const store = ensureStore();
      const agent = store.users.find((u) => u.id === req.userId)!;
      const ticket = store.supportTickets.find((t) => t.id === req.params.id);
      if (!ticket) {
        res.status(404).json({ error: 'Ticket not found.' });
        return;
      }
      const body = typeof req.body?.body === 'string' ? req.body.body.trim() : '';
      const isInternalNote = Boolean(req.body?.isInternalNote);
      if (!body) {
        res.status(400).json({ error: 'Reply message cannot be empty.' });
        return;
      }

      const now = new Date().toISOString();
      if (!ticket.assignedAgentId) {
        ticket.assignedAgentId = agent.id;
        ticket.assignedAgentName = agent.fullName;
      }
      if (!isInternalNote && (ticket.status === 'Waiting for Agent' || ticket.status === 'Assigned' || ticket.status === 'New')) {
        ticket.status = 'In Progress';
      }
      ticket.updatedAt = now;

      store.supportMessages.push({
        id: `msg_${crypto.randomUUID()}`,
        ticketId: ticket.id,
        senderRole: req.userRole === 'admin' ? 'admin' : 'agent',
        senderId: agent.id,
        senderName: agent.fullName,
        body,
        isInternalNote,
        createdAt: now,
      });

      if (!isInternalNote) {
        dispatchNotification(store, {
          userId: ticket.userId,
          recipientEmail: ticket.userEmail,
          category: 'support_reply',
          subject: `New reply on Ticket ${ticket.ticketNumber}`,
          bodyPreview: `${agent.fullName} replied to your support ticket ${ticket.ticketNumber}: "${body.slice(0, 140)}"`,
        });
      }

      saveStore(store);
      res.json({
        ticket: {
          ...ticket,
          messages: store.supportMessages.filter((m) => m.ticketId === ticket.id),
        },
      });
    },
  );

  app.post(
    '/api/support/agent/tickets/:id/status',
    requireAuth,
    requireRole('support_staff', 'admin'),
    (req: AuthedRequest, res) => {
      const allowed: SupportTicketStatus[] = [
        'New',
        'Waiting for Agent',
        'Assigned',
        'In Progress',
        'Waiting for Customer',
        'Escalated to Admin',
        'Resolved',
        'Closed',
      ];
      const nextStatus = req.body?.status as SupportTicketStatus;
      if (!allowed.includes(nextStatus)) {
        res.status(400).json({ error: 'Invalid ticket status.' });
        return;
      }
      const store = ensureStore();
      const agent = store.users.find((u) => u.id === req.userId)!;
      const ticket = store.supportTickets.find((t) => t.id === req.params.id);
      if (!ticket) {
        res.status(404).json({ error: 'Ticket not found.' });
        return;
      }
      const now = new Date().toISOString();
      ticket.status = nextStatus;
      ticket.updatedAt = now;
      if (nextStatus === 'Resolved' || nextStatus === 'Closed') {
        ticket.resolvedAt = now;
      } else {
        ticket.resolvedAt = null;
      }

      store.supportMessages.push({
        id: `msg_${crypto.randomUUID()}`,
        ticketId: ticket.id,
        senderRole: 'system',
        senderId: agent.id,
        senderName: 'Takelight Support System',
        body: `Ticket status changed to "${nextStatus}" by ${agent.fullName}.`,
        isInternalNote: false,
        createdAt: now,
      });

      if (nextStatus === 'Resolved' || nextStatus === 'Closed' || nextStatus === 'Escalated to Admin') {
        dispatchNotification(store, {
          userId: ticket.userId,
          recipientEmail: ticket.userEmail,
          category: 'support_status',
          subject: `Ticket ${ticket.ticketNumber} status: ${nextStatus}`,
          bodyPreview:
            nextStatus === 'Resolved'
              ? `Your support ticket ${ticket.ticketNumber} has been marked Resolved. Future chat questions will start with Takelight AI.`
              : `Your support ticket ${ticket.ticketNumber} is now ${nextStatus}.`,
        });
      }

      saveStore(store);
      res.json({
        ticket: {
          ...ticket,
          messages: store.supportMessages.filter((m) => m.ticketId === ticket.id),
        },
      });
    },
  );

  app.post(
    '/api/support/agent/tickets/:id/assign',
    requireAuth,
    requireRole('support_staff', 'admin'),
    (req: AuthedRequest, res) => {
      const targetAgentId = typeof req.body?.agentId === 'string' ? req.body.agentId : '';
      const store = ensureStore();
      const ticket = store.supportTickets.find((t) => t.id === req.params.id);
      const targetAgent = store.users.find((u) => u.id === targetAgentId);
      if (!ticket || !targetAgent) {
        res.status(404).json({ error: 'Ticket or agent not found.' });
        return;
      }
      ticket.assignedAgentId = targetAgent.id;
      ticket.assignedAgentName = targetAgent.fullName;
      ticket.status = 'Assigned';
      ticket.updatedAt = new Date().toISOString();
      saveStore(store);
      res.json({
        ticket: {
          ...ticket,
          messages: store.supportMessages.filter((m) => m.ticketId === ticket.id),
        },
      });
    },
  );

  // Admin Dashboard APIs (Strictly Admin Only + MFA step-up on sensitive mutations — Part 5 & 7)
  app.get('/api/admin/overview', requireAuth, requireRole('admin'), (_req, res) => {
    const store = ensureStore();
    const confirmedPayments = store.payments.filter((p) => p.status === 'confirmed');
    const totalRevenue = confirmedPayments.reduce((s, p) => s + p.totalAmount, 0);
    const activeSubs = store.users.filter(
      (u) => getEffectiveSubscriptionForUser(store, u).status === 'active',
    ).length;

    res.json({
      stats: {
        totalUsers: store.users.length,
        totalCompanies: store.companies.length,
        activeSubscriptions: activeSubs,
        registeredDevices: store.registeredDevices.filter((d) => d.status === 'active').length,
        openSupportTickets: store.supportTickets.filter(
          (t) => t.status !== 'Resolved' && t.status !== 'Closed',
        ).length,
        escalatedToAdminTickets: store.supportTickets.filter(
          (t) => t.status === 'Escalated to Admin',
        ).length,
        totalRevenue: Math.round(totalRevenue * 100) / 100,
        currency: store.pricingConfig.currency,
        criticalAlertsCount: store.securityAuditLogs.filter((l) => l.severity === 'critical').length,
      },
      pricing: store.pricingConfig,
      users: store.users.map((u) => buildPublicUser(store, u)),
      companies: store.companies
        .map((c) => buildCompanySummary(store, c.id))
        .filter((x): x is NonNullable<typeof x> => Boolean(x)),
      devices: store.registeredDevices.map(sanitizeDevice),
      deviceHistory: store.deviceChangeHistory.slice(0, 100),
      payments: store.payments.map(({ metadata: _m, ...rest }) => rest).slice(0, 100),
      invoices: store.invoices.slice(0, 100),
      notifications: store.notificationRecords.slice(0, 80),
    });
  });

  app.get('/api/admin/audit-logs', requireAuth, requireRole('admin'), (_req, res) => {
    const store = ensureStore();
    res.json({ auditLogs: store.securityAuditLogs.slice(0, 300) });
  });

  app.put(
    '/api/admin/pricing',
    requireAuth,
    requireRole('admin'),
    checkMfaStepUp,
    (req: AuthedRequest, res) => {
      const store = ensureStore();
      const actor = store.users.find((u) => u.id === req.userId)!;
      const incoming = req.body?.pricing ?? {};
      const next = {
        ...store.pricingConfig,
        ...(typeof incoming.currency === 'string' && incoming.currency.trim()
          ? { currency: incoming.currency.trim().toUpperCase().slice(0, 6) }
          : {}),
        ...(Number.isFinite(Number(incoming.taxPercent))
          ? { taxPercent: Math.max(0, Number(incoming.taxPercent)) }
          : {}),
        ...(Number.isFinite(Number(incoming.promoDiscountPercent))
          ? { promoDiscountPercent: Math.max(0, Math.min(90, Number(incoming.promoDiscountPercent))) }
          : {}),
        ...(Number.isFinite(Number(incoming.individualMonthlyPrice))
          ? { individualMonthlyPrice: Math.max(0, Number(incoming.individualMonthlyPrice)) }
          : {}),
        ...(Number.isFinite(Number(incoming.individualAnnualPrice))
          ? { individualAnnualPrice: Math.max(0, Number(incoming.individualAnnualPrice)) }
          : {}),
        ...(Number.isFinite(Number(incoming.company5MonthlyPrice))
          ? { company5MonthlyPrice: Math.max(0, Number(incoming.company5MonthlyPrice)) }
          : {}),
        ...(Number.isFinite(Number(incoming.company5AnnualPrice))
          ? { company5AnnualPrice: Math.max(0, Number(incoming.company5AnnualPrice)) }
          : {}),
        ...(Number.isFinite(Number(incoming.company10MonthlyPrice))
          ? { company10MonthlyPrice: Math.max(0, Number(incoming.company10MonthlyPrice)) }
          : {}),
        ...(Number.isFinite(Number(incoming.company10AnnualPrice))
          ? { company10AnnualPrice: Math.max(0, Number(incoming.company10AnnualPrice)) }
          : {}),
        ...(Number.isFinite(Number(incoming.company10PlusPerSeatMonthlyPrice))
          ? {
              company10PlusPerSeatMonthlyPrice: Math.max(
                0,
                Number(incoming.company10PlusPerSeatMonthlyPrice),
              ),
            }
          : {}),
        ...(Number.isFinite(Number(incoming.company10PlusPerSeatAnnualPrice))
          ? {
              company10PlusPerSeatAnnualPrice: Math.max(
                0,
                Number(incoming.company10PlusPerSeatAnnualPrice),
              ),
            }
          : {}),
        ...(Number.isFinite(Number(incoming.extraDeviceChangeFee))
          ? { extraDeviceChangeFee: Math.max(0, Number(incoming.extraDeviceChangeFee)) }
          : {}),
        ...(Number.isFinite(Number(incoming.deviceChangeSubscriptionDurationDays))
          ? {
              deviceChangeSubscriptionDurationDays: Math.max(
                1,
                Math.round(Number(incoming.deviceChangeSubscriptionDurationDays)),
              ),
            }
          : {}),
        ...(Number.isFinite(Number(incoming.gracePeriodDays))
          ? { gracePeriodDays: Math.max(0, Math.round(Number(incoming.gracePeriodDays))) }
          : {}),
      };
      store.pricingConfig = next;
      appendAuditLog(store, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: 'admin',
        eventType: 'ADMIN_PRICING_UPDATED',
        severity: 'warning',
        summary: 'Administrator updated subscription pricing configuration',
        details: `Currency ${next.currency}; Indiv Monthly ${next.individualMonthlyPrice}; Extra Device Fee ${next.extraDeviceChangeFee}`,
      });
      saveStore(store);
      res.json({ pricing: next });
    },
  );

  // Admin: Create Support Staff or Admin Account (MFA step-up required)
  app.post(
    '/api/admin/staff',
    requireAuth,
    requireRole('admin'),
    checkMfaStepUp,
    (req: AuthedRequest, res) => {
      const store = ensureStore();
      const actor = store.users.find((u) => u.id === req.userId)!;
      const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const fullName = typeof req.body?.fullName === 'string' ? req.body.fullName.trim() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const role: UserRole = req.body?.role === 'admin' ? 'admin' : 'support_staff';

      if (!emailRaw || !emailRaw.includes('@') || !fullName) {
        res.status(400).json({ error: 'Valid staff email and full name are required.' });
        return;
      }
      const pwErr = validatePasswordStrength(password);
      if (pwErr) {
        res.status(400).json({ error: pwErr });
        return;
      }
      if (store.users.some((u) => u.email === emailRaw)) {
        res.status(409).json({ error: 'Account with this email already exists.' });
        return;
      }

      const now = new Date().toISOString();
      const salt = crypto.randomBytes(16).toString('hex');
      const staffId = `usr_${crypto.randomUUID()}`;
      const staffUser: StoredUser = {
        id: staffId,
        email: emailRaw,
        fullName,
        phone: typeof req.body?.phone === 'string' ? req.body.phone.trim() : '',
        role,
        accountType: 'individual',
        companyId: null,
        emailVerified: true,
        verificationCodeHash: null,
        verificationExpiresAt: null,
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null,
        mfaEnabled: role === 'admin',
        mfaCodeHash: null,
        mfaExpiresAt: null,
        billingTimezone: 'UTC',
        status: 'active',
        failedLoginAttempts: 0,
        lockedUntil: null,
        passwordSalt: salt,
        passwordHash: hashPassword(password, salt),
        company: {
          organisationName: 'Takelight Support Team',
          details: '',
          phone: '',
          email: emailRaw,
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
      store.users.push(staffUser);
      store.userRoles.push({
        userId: staffId,
        role,
        assignedBy: actor.id,
        assignedAt: now,
      });
      if (role === 'support_staff') {
        store.supportAgents.push({ userId: staffId, email: emailRaw, fullName, active: true });
      }
      appendAuditLog(store, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: 'admin',
        eventType: 'ADMIN_CREATED_STAFF_ACCOUNT',
        severity: 'warning',
        summary: `Created ${role} account for ${emailRaw}`,
        details: `Assigned by admin ${actor.email}`,
      });
      saveStore(store);
      res.status(201).json({ user: buildPublicUser(store, staffUser) });
    },
  );

  // Admin: Override / Reset Registered Device (MFA step-up required)
  app.post(
    '/api/admin/devices/:userId/override-reset',
    requireAuth,
    requireRole('admin'),
    checkMfaStepUp,
    (req: AuthedRequest, res) => {
      const store = ensureStore();
      const actor = store.users.find((u) => u.id === req.userId)!;
      const targetUser = store.users.find((u) => u.id === req.params.userId);
      if (!targetUser) {
        res.status(404).json({ error: 'Target user not found.' });
        return;
      }
      const now = new Date().toISOString();
      const oldDev = store.registeredDevices.find(
        (d) => d.userId === targetUser.id && d.status === 'active',
      );
      if (oldDev) {
        oldDev.status = 'revoked';
        oldDev.revokedAt = now;
      }
      for (const s of store.sessions) {
        if (s.userId === targetUser.id && s.active) {
          s.active = false;
          s.revokedReason = 'admin_device_override';
        }
      }
      store.deviceChangeHistory.push({
        id: `dch_${crypto.randomUUID()}`,
        userId: targetUser.id,
        previousDeviceId: oldDev?.id ?? null,
        previousDeviceName: oldDev?.deviceName ?? 'None',
        newDeviceId: 'pending_user_re_registration',
        newDeviceName: 'Reset by Administrator (Ready for next registration)',
        changeDate: now,
        billingMonthKey: getMonthKeyInTimezone(targetUser.billingTimezone),
        reason: 'admin_override',
        isFree: true,
        feePaid: 0,
        currency: store.pricingConfig.currency,
        paymentReference: null,
        adminOverrideByUserId: actor.id,
      });
      dispatchNotification(store, {
        userId: targetUser.id,
        recipientEmail: targetUser.email,
        category: 'security_alert',
        subject: 'Administrator reset your registered device',
        bodyPreview: `An administrator cleared your registered device on ${new Date().toUTCString()}. You can register your next device on sign-in.`,
      });
      appendAuditLog(store, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: 'admin',
        eventType: 'ADMIN_DEVICE_OVERRIDE_RESET',
        severity: 'warning',
        summary: `Administrator reset registered device for ${targetUser.email}`,
        details: `Previous device: ${oldDev?.deviceName ?? 'None'}`,
      });
      saveStore(store);
      res.json({ ok: true, user: buildPublicUser(store, targetUser) });
    },
  );

  app.post(
    '/api/admin/users/:userId/status',
    requireAuth,
    requireRole('admin'),
    checkMfaStepUp,
    (req: AuthedRequest, res) => {
      const store = ensureStore();
      const actor = store.users.find((u) => u.id === req.userId)!;
      const targetUser = store.users.find((u) => u.id === req.params.userId);
      if (!targetUser) {
        res.status(404).json({ error: 'User not found.' });
        return;
      }
      const nextStatus = req.body?.status;
      if (nextStatus !== 'active' && nextStatus !== 'suspended' && nextStatus !== 'locked') {
        res.status(400).json({ error: 'Status must be active, suspended, or locked.' });
        return;
      }
      targetUser.status = nextStatus;
      if (nextStatus !== 'active') {
        for (const s of store.sessions) {
          if (s.userId === targetUser.id && s.active) {
            s.active = false;
            s.revokedReason = `admin_status_${nextStatus}`;
          }
        }
      }
      appendAuditLog(store, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: 'admin',
        eventType: 'ADMIN_USER_STATUS_CHANGED',
        severity: 'warning',
        summary: `Set ${targetUser.email} status to ${nextStatus}`,
        details: `Updated by ${actor.email}`,
      });
      saveStore(store);
      res.json({ user: buildPublicUser(store, targetUser) });
    },
  );

  // Admin: Adjust company seats directly (MFA step-up required)
  app.post(
    '/api/admin/companies/:companyId/seats',
    requireAuth,
    requireRole('admin'),
    checkMfaStepUp,
    (req: AuthedRequest, res) => {
      const store = ensureStore();
      const actor = store.users.find((u) => u.id === req.userId)!;
      const company = store.companies.find((c) => c.id === req.params.companyId);
      if (!company) {
        res.status(404).json({ error: 'Company not found.' });
        return;
      }
      const seatLimit = Math.max(1, Math.round(Number(req.body?.seatLimit) || company.seatLimit));
      syncCompanySeatsAndLicences(store, company, seatLimit);
      appendAuditLog(store, {
        actorUserId: actor.id,
        actorEmail: actor.email,
        actorRole: 'admin',
        eventType: 'ADMIN_COMPANY_SEATS_UPDATED',
        severity: 'warning',
        summary: `Updated ${company.name} seat limit to ${seatLimit}`,
        details: `Updated by ${actor.email}`,
      });
      saveStore(store);
      res.json({ company: buildCompanySummary(store, company.id) });
    },
  );

  // Existing Company Details, Palettes, Projects (Preserved + Expiry-Safe)
  app.put('/api/company', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const user = store.users.find((u) => u.id === req.userId);
    if (!user) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    try {
      const logoDataUrl =
        req.body?.logoDataUrl !== undefined
          ? validateLogoDataUrl(req.body.logoDataUrl)
          : user.company.logoDataUrl;

      user.company = {
        organisationName:
          typeof req.body?.organisationName === 'string'
            ? req.body.organisationName.trim().slice(0, 140)
            : user.company.organisationName,
        details:
          typeof req.body?.details === 'string'
            ? req.body.details.trim().slice(0, 500)
            : user.company.details,
        phone:
          typeof req.body?.phone === 'string'
            ? req.body.phone.trim().slice(0, 60)
            : user.company.phone,
        email:
          typeof req.body?.email === 'string'
            ? req.body.email.trim().slice(0, 120)
            : user.company.email,
        logoDataUrl,
      };
      saveStore(store);
      res.json({ company: user.company, user: buildPublicUser(store, user) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid company details' });
    }
  });

  app.get('/api/palettes', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const colors = store.customPalettes[req.userId!] ?? null;
    res.json({ colors });
  });

  app.put('/api/palettes', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const incoming = req.body?.colors;
    if (!Array.isArray(incoming)) {
      res.status(400).json({ error: 'Expected colors array' });
      return;
    }
    store.customPalettes[req.userId!] = incoming;
    saveStore(store);
    res.json({ ok: true, count: incoming.length });
  });

  app.get('/api/projects', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    // Always preserve & return customer's saved projects (even if subscription expired!)
    const list = store.projects
      .filter((p) => p.userId === req.userId)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map((p) => p.data);
    res.json({ projects: list });
  });

  app.post('/api/projects', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const user = store.users.find((u) => u.id === req.userId);
    if (!user) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }

    const projectData = req.body?.project;
    if (!projectData || typeof projectData !== 'object' || typeof projectData.id !== 'string') {
      res.status(400).json({ error: 'Invalid project payload.' });
      return;
    }

    const existingIdx = store.projects.findIndex(
      (p) => p.userId === user.id && p.id === projectData.id,
    );
    const existingCount = store.projects.filter((p) => p.userId === user.id).length;
    const subState = getEffectiveSubscriptionForUser(store, user);

    if (
      existingIdx === -1 &&
      (subState.plan === 'free' || subState.status === 'expired' || subState.status === 'cancelled') &&
      existingCount >= 1
    ) {
      res.status(402).json({
        code: subState.status === 'expired' ? 'SUBSCRIPTION_EXPIRED' : 'SUBSCRIPTION_REQUIRED',
        error:
          subState.status === 'expired'
            ? 'Your subscription has expired. All existing saved projects are preserved — please renew to save additional projects.'
            : 'Your 1 free trial project is already saved. Subscribe Monthly or Annually to create and save unlimited projects.',
      });
      return;
    }

    const nowIso = new Date().toISOString();
    const normalized = { ...projectData, updatedAt: nowIso };
    if (existingIdx >= 0) {
      store.projects[existingIdx] = {
        id: projectData.id,
        userId: user.id,
        companyId: user.companyId,
        data: normalized,
        updatedAt: nowIso,
      };
    } else {
      store.projects.push({
        id: projectData.id,
        userId: user.id,
        companyId: user.companyId,
        data: normalized,
        updatedAt: nowIso,
      });
    }

    saveStore(store);
    res.json({
      project: normalized,
      user: buildPublicUser(store, user),
    });
  });

  app.delete('/api/projects/:id', requireAuth, (req: AuthedRequest, res) => {
    const store = ensureStore();
    const user = store.users.find((u) => u.id === req.userId);
    if (!user) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    const targetId = req.params.id;
    store.projects = store.projects.filter(
      (p) => !(p.userId === user.id && p.id === targetId),
    );
    saveStore(store);
    res.json({ ok: true, user: buildPublicUser(store, user) });
  });

  // Backwards-compatible subscription activation route -> creates pending payment + requires webhook in real flow,
  // or returns payment checkout required message cleanly so unverified clicks never bypass billing.
  app.post('/api/subscription/activate', requireAuth, (_req: AuthedRequest, res) => {
    res.status(402).json({
      code: 'WEBHOOK_VERIFICATION_REQUIRED',
      error:
        'Please complete verified payment checkout via /api/payments/checkout and payment webhook confirmation.',
    });
  });

  // Admin utility for verifying expiry/grace simulation during QA (non-prod only or Admin MFA)
  if (IS_NON_PROD) {
    app.post('/api/admin/test/expire-subscription', requireAuth, requireRole('admin'), (req, res) => {
      const targetUserId = typeof req.body?.userId === 'string' ? req.body.userId : '';
      const daysPastExpiry = Number(req.body?.daysPastExpiry) || 10;
      const store = ensureStore();
      const targetUser = store.users.find((u) => u.id === targetUserId);
      if (!targetUser) {
        res.status(404).json({ error: 'Target user not found.' });
        return;
      }
      const pastIso = new Date(Date.now() - daysPastExpiry * 86_400_000).toISOString();
      targetUser.subscription = {
        plan: 'monthly',
        status: 'active',
        renewedAt: new Date(Date.now() - (30 + daysPastExpiry) * 86_400_000).toISOString(),
        expiresAt: pastIso,
        lastExpiryNoticeFor: null,
      };
      checkAndDispatchExpiryNotifications(store, targetUser);
      saveStore(store);
      res.json({ user: buildPublicUser(store, targetUser) });
    });
  }

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    app.use((req, _res, next) => {
      if (req.method === 'GET') {
        if (req.path === '/admin' || req.path.startsWith('/admin/')) {
          req.url = '/admin.html';
        } else if (req.path === '/support' || req.path.startsWith('/support/')) {
          req.url = '/support.html';
        } else if (req.path === '/client' || req.path.startsWith('/client/')) {
          req.url = '/index.html';
        }
      }
      next();
    });
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get(['/admin', '/admin/*'], (_req, res) => {
      res.sendFile(path.join(distDir, 'admin.html'));
    });
    app.get(['/support', '/support/*'], (_req, res) => {
      res.sendFile(path.join(distDir, 'support.html'));
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`CABINETORA running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
