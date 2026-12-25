import 'dotenv/config';
import crypto from 'node:crypto';
import http from 'node:http';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import type {
  BillingCycle,
  DeviceChangeRecord,
  CompanyPackageType,
  SupportCategory,
  SupportTicketStatus,
  UserRole,
} from './src/types.ts';
import {
  acceptStoredCompanyInvitation,
  getStoredCompanyInvitation,
  createFirestoreNotification,
  setStoredTotpPendingSecret,
  enableStoredTotp,
  disableStoredTotp,
  runFirestoreTransaction,
  nextSequenceNumberInTransaction,
  createStoredLoginSession,
  createStoredBootstrapAdmin,
  createStoredSecurityAuditLog,
  clearStoredLoginFailures,
  recordStoredLoginFailure,
  storeLoginMfaCode,
  consumeStoredLoginMfaCode,
  getStoredDeviceTransferQuota,
  buildStoredPublicUser,
  registerStoredDevice,
  createStoredPasswordResetToken,
  completeStoredPasswordReset,
  createStoredUserWithCompany,
  firestoreRefs,
  getActiveStoredDevice,
  getStoredActiveDeviceById,
  getStoredSession,
  getStoredUser,
  getStoredUserByEmail,
  getStoredUserRole,
  splitStoredUser,
  rotateStoredVerificationCode,
  verifyStoredUserEmail,
  revokeStoredSessionWithAudit,
} from './server/firestoreRepository.ts';
import {
  SupportRepositoryError,
  listStoredNotifications,
  markStoredNotificationsRead,
  listStoredCustomerTickets,
  appendToStoredOpenTicket,
  createOrReuseStoredSupportTicket,
  listStoredAgentWorkspace,
  mutateStoredSupportTicket,
} from './server/supportRepository.ts';
import {
  BackendMigrationError, initializeStoredBackend, getStoredPricing, storedDeviceStatus, transferStoredDevice,
  storedCompanyDashboard, inviteStoredEmployee, buildStoredCompanySummary, changeStoredCompanyMember,
  storedAdminOverview, listStoredAuditLogs, updateStoredPricing, createStoredStaff, resetStoredDevice, revokeOwnStoredAdminDevice,
  setStoredUserStatus, adjustStoredCompanySeats, manuallyActivateStoredSubscription, updateStoredCompanyProfile, readStoredPalette, writeStoredPalette,
  listStoredProjects, saveStoredProject, deleteStoredProject, simulateStoredExpiry,
} from './server/remainingRepository.ts';
import { GoogleLoginError, verifyGoogleIdentity, resolveGoogleAccount } from './server/googleAuthRepository.ts';
import { runAiFirstResponder } from './server/aiSupport.ts';
import { isEmailTransportConfigured, sendTransactionalEmail } from './server/email.ts';
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from './server/totp.ts';
import {
  SESSION_SECRET,
  MAX_LOGO_CHARS,
  calculateCompanyPricingBreakdown,
  evaluateSubscriptionState,
  generateNumericCode,
  getMonthKeyInTimezone,
  hashOpaqueToken,
  hashPassword,
  sanitizeDevice,
  sanitizeSupportCategory,
  signSessionToken,
  signWebhookPayload,
  verifyPassword,
  verifySessionToken,
  verifyWebhookSignature,
  type StoreSchema,
  type StoredCompany,
  type StoredCompanyMember,
  type StoredCompanyLicence,
  type StoredDevice,
  type StoredSession,
  type StoredUser,
} from './server/store.ts';

const PORT = Number(process.env.PORT) || 3000;
const IS_NON_PROD = process.env.NODE_ENV !== 'production';
const IS_PAYMENT_SANDBOX_ENABLED =
  IS_NON_PROD && process.env.ENABLE_PAYMENT_SANDBOX === 'true';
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

async function deliverStoredAuthEmail(params: {
  userId: string;
  recipientEmail: string;
  category: string;
  subject: string;
  bodyPreview: string;
  channels?: ('email' | 'in_app')[];
}) {
  await createFirestoreNotification(params);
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

async function checkAndDispatchStoredExpiryNotifications(user: StoredUser): Promise<void> {
  const userSnapshot = await firestoreRefs.user(user.id).get();
  if (!userSnapshot.exists) return;
  const storedUser = userSnapshot.data() as StoredUser;
  const companySnapshot = storedUser.companyId
    ? await firestoreRefs.company(storedUser.companyId).get()
    : null;
  const company = companySnapshot?.exists ? companySnapshot.data() : undefined;
  const subscription = (company?.subscription ?? storedUser.subscription) as StoredUser["subscription"];
  if (subscription.plan === "free" || !subscription.expiresAt) return;
  const pricingSnapshot = await firestoreRefs.pricingConfig().get();
  const pricing = pricingSnapshot.data() as StoreSchema["pricingConfig"] | undefined;
  const graceDays = pricing?.gracePeriodDays ?? 0;
  const state = evaluateSubscriptionState(subscription, graceDays, 0);
  const reminderDays = Math.max(1, ...(pricing?.notificationTiming?.expiryReminderDaysBefore?.length ? pricing.notificationTiming.expiryReminderDaysBefore : [7]));
  const expiryMs = new Date(subscription.expiresAt).getTime();
  const now = Date.now();
  let marker: string | null = null;
  let category = "";
  let subject = "";
  let bodyPreview = "";
  if (state.status === "active" && expiryMs - now <= reminderDays * 86400000 && subscription.lastExpiryNoticeFor !== `soon:${subscription.expiresAt}`) {
    marker = `soon:${subscription.expiresAt}`;
    category = "subscription_reminder";
    subject = "Your CABINETORA subscription renews soon";
    bodyPreview = `Your ${subscription.plan} subscription expires on ${new Date(subscription.expiresAt).toLocaleDateString()}. Renew early to avoid interruption.`;
  } else if (state.status === "grace_period" && subscription.lastExpiryNoticeFor !== `grace:${subscription.expiresAt}`) {
    marker = `grace:${subscription.expiresAt}`;
    category = "subscription_grace";
    subject = "Subscription expired — Grace period active (Projects preserved)";
    bodyPreview = `Your subscription expired and is in a ${graceDays}-day grace period. All saved projects remain intact.`;
  } else if (state.status === "expired" && subscription.lastExpiryNoticeFor !== `expired:${subscription.expiresAt}`) {
    marker = `expired:${subscription.expiresAt}`;
    category = "subscription_expired";
    subject = "Subscription expired — Paid features paused (Projects preserved)";
    bodyPreview = "Your subscription has expired. All saved cupboard designs remain safely preserved, and you can renew anytime.";
  }
  if (!marker) return;
  const target = companySnapshot?.exists && company?.subscription
    ? firestoreRefs.company(storedUser.companyId!)
    : firestoreRefs.user(user.id);
  await runFirestoreTransaction(async (transaction) => {
    const latest = await transaction.get(target);
    if (!latest.exists) return;
    const latestSubscription = latest.get("subscription") as StoredUser["subscription"];
    if (latestSubscription?.lastExpiryNoticeFor === marker) return;
    transaction.update(target, { "subscription.lastExpiryNoticeFor": marker });
    for (const channel of ["email", "in_app"] as const) {
      const reference = firestoreRefs.userNotifications(user.id).doc();
      transaction.create(reference, { id: reference.id, userId: user.id, recipientEmail: user.email, channel, category, subject, bodyPreview, read: channel === "email", createdAt: new Date().toISOString() });
    }
  });
}

// Cloud Shell preview authentication compatibility.
function readCabinetOraAuthorization(req: Request): string | undefined {
  if (process.env.ENABLE_CLOUD_SHELL_PREVIEW_AUTH === 'true') {
    const previewAuthorization = req.get('X-CabinetOra-Session');
    if (previewAuthorization) return previewAuthorization;
  }
  return req.headers.authorization;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  void (async () => {
    const auth = readCabinetOraAuthorization(req);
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

    const session = await getStoredSession(decoded.sid);
    if (
      !session ||
      session.id !== decoded.sid ||
      session.userId !== decoded.uid ||
      !session.active ||
      session.tokenHash !== hashOpaqueToken(token)
    ) {
      res.status(401).json({
        error: 'Session has been revoked or replaced. Please sign in again.',
      });
      return;
    }

    const user = await getStoredUser(decoded.uid);
    if (!user) {
      res.status(401).json({ error: 'Account not found.' });
      return;
    }
    if (!user.emailVerified) {
      res.status(403).json({
        error: 'Email verification required before accessing the platform.',
      });
      return;
    }
    if (user.status !== 'active') {
      res.status(403).json({
        error: `Account is ${user.status}. Please contact support.`,
      });
      return;
    }

    const effectiveRole = await getStoredUserRole(user.id, user.role);
    const incomingDevice = extractDeviceFromReq(req);
    if (effectiveRole === 'admin' && (session.role !== 'admin' || decoded.role !== 'admin' ||
        !session.deviceId || !session.installationId || !incomingDevice.installationId)) {
      res.status(401).json({ error: 'Administrator device authentication required. Please sign in again.' });
      return;
    }
    const activeDevice = effectiveRole === 'admin'
      ? await getStoredActiveDeviceById(user.id, session.deviceId!)
      : await getActiveStoredDevice(user.id, effectiveRole);

    if (
      activeDevice &&
      (activeDevice.userId !== user.id || activeDevice.status !== 'active')
    ) {
      throw new Error('Invalid active device record returned by Firestore.');
    }

    if (session.installationId) {
      if (
        !activeDevice ||
        activeDevice.installationId !== session.installationId
      ) {
        const revoked = await revokeStoredSessionWithAudit(
          session.id,
          'device_no_longer_active',
          {
            actorUserId: user.id,
            actorEmail: user.email,
            actorRole: effectiveRole,
            eventType: 'SESSION_REVOKED_DEVICE_MISMATCH',
            severity: 'warning',
            summary: 'Session revoked because registered device changed or was revoked',
            details: `Session device ${session.installationId} no longer matches the active device.`,
          },
        );

        if (revoked) {
          try {
            await createFirestoreNotification({
              userId: user.id,
              recipientEmail: user.email,
              category: 'security_alert',
              subject: 'Security Alert: Session revoked after device change',
              bodyPreview: `An older session was automatically revoked on ${new Date().toUTCString()} because your active registered device changed.`,
            });
          } catch (notificationError) {
            console.error('Could not create device-revocation notification:', notificationError);
          }
        }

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
        const revoked = await revokeStoredSessionWithAudit(
          session.id,
          'spoofed_or_mismatched_device_header',
          {
            actorUserId: user.id,
            actorEmail: user.email,
            actorRole: effectiveRole,
            eventType: 'SUSPICIOUS_SESSION_DEVICE_MISMATCH',
            severity: 'critical',
            summary: 'Session token presented from a different installation identifier',
            details: `Token bound to ${activeDevice.installationId} presented from ${incomingDevice.installationId}.`,
          },
        );

        if (revoked) {
          try {
            await createFirestoreNotification({
              userId: user.id,
              recipientEmail: user.email,
              category: 'security_alert',
              subject: 'Security Alert: Suspicious session access blocked',
              bodyPreview: `A session token presented from an unregistered device (${incomingDevice.deviceName}) was blocked and revoked on ${new Date().toUTCString()}.`,
            });
          } catch (notificationError) {
            console.error('Could not create device-mismatch notification:', notificationError);
          }
        }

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
  })().catch((error: unknown) => {
    console.error('Firestore authentication check failed:', error);
    if (!res.headersSent) {
      res.status(503).json({
        error: 'Authentication service temporarily unavailable. Please try again.',
      });
    }
  });
}

function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    void (async () => {
      if (!req.userRole || !allowedRoles.includes(req.userRole)) {
        let actorEmail = 'unknown';

        if (req.userId) {
          const user = await getStoredUser(req.userId);
          actorEmail = user?.email ?? 'unknown';
        }

        const auditRef = firestoreRefs.securityAuditLogs().doc();
        await auditRef.create({
          id: auditRef.id,
          timestamp: new Date().toISOString(),
          actorUserId: req.userId ?? null,
          actorEmail,
          actorRole: req.userRole ?? 'unknown',
          eventType: 'UNAUTHORISED_ROLE_ENDPOINT_ACCESS',
          severity: 'critical',
          summary: `Blocked access to restricted endpoint ${req.originalUrl}`,
          details: `User role ${req.userRole} attempted endpoint requiring [${allowedRoles.join(', ')}].`,
        });

        res.status(403).json({ error: 'Access denied for your account role.' });
        return;
      }

      next();
    })().catch((error: unknown) => {
      console.error('Firestore role authorisation check failed:', error);
      if (!res.headersSent) {
        res.status(503).json({
          error: 'Authentication service temporarily unavailable. Please try again.',
        });
      }
    });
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

function storedBackendRoute(handler: (req: AuthedRequest, res: Response) => Promise<void>) {
  return (req: AuthedRequest, res: Response) => {
    void handler(req,res).catch(error => {
      if (res.headersSent) return;
      if (error instanceof BackendMigrationError) {
        res.status(error.status).json({ error: error.message, ...(error.code ? { code: error.code } : {}) });
        return;
      }
      console.error('Firestore backend operation failed:',error);
      res.status(500).json({error:'Unable to complete the request. Please try again.'});
    });
  };
}
async function requireStoredAccount(req: AuthedRequest) {
  const user=await getStoredUser(req.userId!);
  if (!user) throw new BackendMigrationError(401,'Account not found.');
  return user;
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

  // Initialize pricing and optionally seed the first administrator in Firestore.
  await initializeStoredBackend();

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Read all public prices from the authoritative Firestore configuration.
  app.get('/api/pricing', storedBackendRoute(async (_req,res)=>{
    const pricing=await getStoredPricing();
    res.json({pricing,packages:{
      pkg_5:{monthly:calculateCompanyPricingBreakdown(pricing,'pkg_5',5,'monthly'),annual:calculateCompanyPricingBreakdown(pricing,'pkg_5',5,'annual')},
      pkg_10:{monthly:calculateCompanyPricingBreakdown(pricing,'pkg_10',10,'monthly'),annual:calculateCompanyPricingBreakdown(pricing,'pkg_10',10,'annual')},
    }});
  }));
  app.get('/api/pricing/calculate-company',storedBackendRoute(async(req,res)=>{
    const pricing=await getStoredPricing();
    const raw=req.query.packageType;
    const packageType:CompanyPackageType=raw==='pkg_10'||raw==='pkg_10_plus'?raw:'pkg_5';
    const cycle:BillingCycle=req.query.cycle==='annual'?'annual':'monthly';
    const seats=Number(req.query.seats)||(packageType==='pkg_10'?10:5);
    if (!Number.isFinite(seats) || seats<1 || seats>400) throw new BackendMigrationError(400,'Invalid seat count.');
    res.json({breakdown:calculateCompanyPricingBreakdown(pricing,packageType,seats,cycle)});
  }));

  // First-Run Admin bootstrap status & claim (Firestore-backed)
  app.get('/api/auth/admin/bootstrap-status', async (_req, res) => {
    try {
      const [adminRoles, adminUsers] = await Promise.all([
        firestoreRefs.userRoles().where('role', '==', 'admin').limit(1).get(),
        firestoreRefs.users().where('role', '==', 'admin').get(),
      ]);
      const hasAdmin = !adminRoles.empty || adminUsers.docs.some(d => d.get('id') === d.id);
      const envConfigured = Boolean(process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim());
      res.json({ needsBootstrap: IS_NON_PROD && !hasAdmin && !envConfigured, hasAdmin });
    } catch (error) {
      console.error('Admin bootstrap status lookup failed:', error);
      res.status(500).json({ error: 'Unable to check administrator setup status.' });
    }
  });

  app.post('/api/auth/admin/bootstrap-claim', async (req, res) => {
    if (!IS_NON_PROD || process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim()) {
      res.status(403).json({ error: 'Administrator account is already configured.' });
      return;
    }

    const emailRaw = typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';
    const fullName = typeof req.body?.fullName === 'string'
      ? req.body.fullName.trim()
      : '';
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

    let activeDevice: StoredDevice | null = null;
    let deviceChange = null;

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

      deviceChange = {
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
        currency: 'ZAR',
        paymentReference: null,
        adminOverrideByUserId: null,
      };
    }

    const sessionId = `sess_${crypto.randomUUID()}`;
    const token = signSessionToken(sessionId, adminId, 'admin');
    const session: StoredSession = {
      id: sessionId,
      userId: adminId,
      role: 'admin',
      deviceId: activeDevice?.id ?? null,
      installationId: activeDevice?.installationId ?? null,
      tokenHash: hashOpaqueToken(token),
      active: true,
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
    };

    try {
      await createStoredBootstrapAdmin({
        user: adminUser,
        roleAssignment: {
          userId: adminId,
          role: 'admin',
          assignedBy: 'first_run_bootstrap',
          assignedAt: now,
        },
        device: activeDevice,
        deviceChange,
        session,
        audit: {
          actorUserId: adminId,
          actorEmail: emailRaw,
          actorRole: 'admin',
          eventType: 'ADMIN_BOOTSTRAP_CLAIMED',
          severity: 'info',
          summary: 'First-run administrator account created with MFA enabled',
          details: `Device: ${activeDevice?.deviceName ?? 'None'}`,
        },
      });

      const publicUser = await buildStoredPublicUser(adminUser);
      res.status(201).json({ token, user: publicUser });
    } catch (error) {
      const code = error instanceof Error ? error.message : '';

      if (code === 'ADMINISTRATOR_ALREADY_CONFIGURED') {
        res.status(403).json({ error: 'Administrator account is already configured.' });
        return;
      }
      if (code === 'EMAIL_ALREADY_REGISTERED') {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      console.error('Admin bootstrap claim failed:', error);
      res.status(500).json({ error: 'Unable to create administrator account.' });
    }
  });

  // Registration with Firestore-backed Email Verification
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

    const now = new Date().toISOString();
    const salt = crypto.randomBytes(16).toString('hex');
    const code = generateNumericCode(6);
    const userId = `usr_${crypto.randomUUID()}`;
    const assignedRole: UserRole = accountType === 'company' ? 'company_admin' : 'client';

    let company: StoredCompany | undefined;
    let companyMember: StoredCompanyMember | undefined;
    let companyLicence: StoredCompanyLicence | undefined;
    let companyId: string | null = null;

    if (accountType === 'company') {
      companyId = `cmp_${crypto.randomUUID()}`;
      company = {
        id: companyId,
        name: companyName,
        ownerUserId: userId,
        packageType: 'pkg_5',
        seatLimit: 1,
        billingCycle: 'monthly',
        subscription: {
          plan: 'free',
          status: 'trial',
          renewedAt: null,
          expiresAt: null,
        },
        createdAt: now,
      };
      companyMember = {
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
      };
      companyLicence = {
        id: `lic_${crypto.randomUUID()}`,
        companyId,
        seatNumber: 1,
        assignedMemberId: null,
        assignedUserId: userId,
        status: 'assigned',
        assignedAt: now,
      };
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

    try {
      await createStoredUserWithCompany({
        user: newUser,
        roleAssignment: {
          userId,
          role: assignedRole,
          assignedBy: 'self_registration',
          assignedAt: now,
        },
        company,
        companyMember,
        companyLicence,
        audit: {
          actorUserId: userId,
          actorEmail: emailRaw,
          actorRole: assignedRole,
          eventType: 'USER_REGISTERED_PENDING_VERIFICATION',
          severity: 'info',
          summary: 'New account registered; awaiting email verification',
          details: `Account type: ${accountType}. Verification email delivery attempted after account creation.`,
        },
      });
    } catch (error) {
      if (error instanceof Error && error.message === 'EMAIL_ALREADY_REGISTERED') {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }
      console.error('Firestore registration failed:', error);
      res.status(503).json({ error: 'Registration is temporarily unavailable. Please try again.' });
      return;
    }

    const emailDelivery = await sendTransactionalEmail({
      to: emailRaw,
      subject: 'Verify your email for CABINETORA',
      text: `Hello ${fullName},\n\nEnter this 6-digit verification code (expires in 30 minutes) to verify your CABINETORA email and register your device:\n\n${code}`,
    });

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
    if (!emailRaw) {
      res.status(400).json({ error: 'Email is required.' });
      return;
    }

    try {
      const user = await getStoredUserByEmail(emailRaw);
      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if (user.emailVerified) {
        res.json({ alreadyVerified: true });
        return;
      }

      const code = generateNumericCode(6);
      const rotation = await rotateStoredVerificationCode(
        user.id,
        hashOpaqueToken(code),
        new Date(Date.now() + 30 * 60_000).toISOString(),
      );

      if (rotation === 'not_found') {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if (rotation === 'already_verified') {
        res.json({ alreadyVerified: true });
        return;
      }

      const emailDelivery = await sendTransactionalEmail({
        to: user.email,
        subject: 'New verification code for CABINETORA',
        text: `Your new CABINETORA verification code is:\n\n${code}\n\nThis code is valid for 30 minutes.`,
      });

      res.json({
        ok: true,
        emailConfigured: emailDelivery.configured,
        emailSent: emailDelivery.sent,
        ...(IS_NON_PROD && !emailDelivery.sent ? { sandboxVerificationCode: code } : {}),
      });
    } catch (error) {
      console.error('Firestore verification-code resend failed:', error);
      res.status(503).json({ error: 'Unable to resend the verification code right now.' });
    }
  });

  // Email verification activates the account and issues a one-time password setup link.
  app.post('/api/auth/verify-email', async (req, res) => {
    const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';

    if (!emailRaw || !code) {
      res.status(400).json({ error: 'Email and verification code are required.' });
      return;
    }

    try {
      const user = await getStoredUserByEmail(emailRaw);
      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      if (user.emailVerified && user.status === 'active') {
        const activeDevice = await getActiveStoredDevice(user.id, await getStoredUserRole(user.id, user.role));
        res.json({ verified: true, requiresDeviceRegistration: !activeDevice });
        return;
      }

      const now = new Date().toISOString();
      const oneTimeResetToken = crypto.randomBytes(24).toString('hex');
      const resetTokenExpiresAt = new Date(Date.now() + 24 * 60 * 60_000).toISOString();
      const effectiveRole = await getStoredUserRole(user.id, user.role);

      const result = await verifyStoredUserEmail(
        user.id,
        hashOpaqueToken(code),
        now,
        hashOpaqueToken(oneTimeResetToken),
        resetTokenExpiresAt,
        {
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: effectiveRole,
          eventType: 'EMAIL_VERIFIED',
          severity: 'info',
          summary: 'Account email verified; welcome notification dispatched',
          details: 'Password excluded from notification payload; one-time expiring reset link issued.',
        },
      );

      if (result === 'not_found') {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }
      if (result === 'invalid_code') {
        res.status(400).json({ error: 'Verification code is invalid or expired.' });
        return;
      }
      if (result === 'already_verified') {
        const activeDevice = await getActiveStoredDevice(user.id, await getStoredUserRole(user.id, user.role));
        res.json({ verified: true, requiresDeviceRegistration: !activeDevice });
        return;
      }

      const pkgLabel =
        user.accountType === 'company'
          ? 'Company Trial / Pending Package Selection'
          : 'Individual Free Trial (1 Project)';
      const baseAppUrl = resolvePublicAppUrl(req);

      await sendTransactionalEmail({
        to: user.email,
        subject: 'Welcome to CABINETORA — Account Verified',
        text: `Welcome ${user.fullName}!\n\nEmail: ${user.email}\nAccount Type: ${user.accountType}\nPlan: ${pkgLabel}\nLogin: ${baseAppUrl}\n\nOne-time password setup/reset link (expires in 24h): ${baseAppUrl}?resetToken=${oneTimeResetToken}\n\nNote: Passwords are never transmitted by email.`,
      });

      const activeDevice = await getActiveStoredDevice(user.id, await getStoredUserRole(user.id, user.role));
      res.json({
        verified: true,
        requiresDeviceRegistration: !activeDevice,
        message: 'Email verified. Please register your authorised device to enter the workspace.',
      });
    } catch (error) {
      console.error('Firestore email verification failed:', error);
      res.status(503).json({ error: 'Email verification is temporarily unavailable. Please try again.' });
    }
  });

  // Password reset request & confirmation (one-time expiring link sent exclusively to registered email)
  app.post('/api/auth/password-reset/request', async (req, res) => {
    const emailRaw = typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';
    const baseAppUrl = resolvePublicAppUrl(req);
    let emailConfigured = isEmailTransportConfigured();
    let emailSent = false;

    try {
      const user = emailRaw ? await getStoredUserByEmail(emailRaw) : null;

      if (user) {
        const token = crypto.randomBytes(24).toString('hex');
        const tokenHash = hashOpaqueToken(token);
        const expiresAt = new Date(Date.now() + 60 * 60_000).toISOString();
        const stored = await createStoredPasswordResetToken(
          user.id,
          tokenHash,
          expiresAt,
        );

        if (stored) {
          const resetUrl = `${baseAppUrl}?resetToken=${token}`;
          const result = await sendTransactionalEmail({
            to: user.email,
            subject: 'Password reset link for CABINETORA',
            text: `Hello ${user.fullName},\n\nUse this one-time password reset link (expires in 1 hour):\n\n${resetUrl}\n\nIf you did not request this reset, you can safely ignore this email.`,
          });
          emailConfigured = result.configured;
          emailSent = result.sent;

          if (!result.sent && IS_NON_PROD) {
            console.log(`[DEV ONLY] Password reset link for ${user.email}: ${resetUrl}`);
          }
        }
      }

      res.json({
        ok: true,
        emailConfigured,
        emailSent,
        message: emailConfigured
          ? 'If an account matches that email, a one-time password reset link has been sent to your registered inbox.'
          : 'Email transport (RESEND_API_KEY or SMTP settings) is not configured on the server yet. Configure email credentials in Secrets to receive password reset emails.',
      });
    } catch (error) {
      console.error('Firestore password-reset request failed:', error);
      res.status(503).json({
        error: 'Password reset is temporarily unavailable. Please try again.',
      });
    }
  });

  app.post('/api/auth/password-reset/confirm', async (req, res) => {
    const token = typeof req.body?.resetToken === 'string'
      ? req.body.resetToken.trim()
      : '';
    const newPassword = typeof req.body?.newPassword === 'string'
      ? req.body.newPassword
      : '';
    const pwErr = validatePasswordStrength(newPassword);

    if (pwErr) {
      res.status(400).json({ error: pwErr });
      return;
    }

    if (!token) {
      res.status(400).json({ error: 'Password reset token is invalid or expired.' });
      return;
    }

    try {
      const tokenHash = hashOpaqueToken(token);
      const tokenSnapshot = await firestoreRefs.passwordResetToken(tokenHash).get();

      if (!tokenSnapshot.exists) {
        res.status(400).json({ error: 'Password reset token is invalid or expired.' });
        return;
      }

      const tokenData = tokenSnapshot.data() as { userId?: string };
      if (!tokenData.userId) {
        res.status(400).json({ error: 'Password reset token is invalid or expired.' });
        return;
      }

      const user = await getStoredUser(tokenData.userId);
      if (!user) {
        res.status(400).json({ error: 'Password reset token is invalid or expired.' });
        return;
      }

      const effectiveRole = await getStoredUserRole(user.id, user.role);
      const salt = crypto.randomBytes(16).toString('hex');
      const result = await completeStoredPasswordReset(
        tokenHash,
        salt,
        hashPassword(newPassword, salt),
        new Date().toISOString(),
        {
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: effectiveRole,
          eventType: 'PASSWORD_RESET_COMPLETED',
          severity: 'info',
          summary: 'User completed password reset via one-time link',
          details: 'Existing active sessions revoked.',
        },
      );

      if (result === 'invalid_token') {
        res.status(400).json({ error: 'Password reset token is invalid or expired.' });
        return;
      }

      if (result === 'too_many_sessions') {
        res.status(503).json({
          error: 'Password reset cannot be completed automatically because this account has too many active sessions. Please contact support.',
        });
        return;
      }

      res.json({ ok: true });
    } catch (error) {
      console.error('Firestore password-reset confirmation failed:', error);
      res.status(503).json({
        error: 'Password reset is temporarily unavailable. Please try again.',
      });
    }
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
  app.post('/api/devices/register', async (req, res) => {
    const emailRaw = typeof req.body?.email === 'string'
      ? req.body.email.trim().toLowerCase()
      : '';
    const password = typeof req.body?.password === 'string'
      ? req.body.password
      : '';
    const devInfo = extractDeviceFromReq(req);

    if (!emailRaw || !password) {
      res.status(400).json({ error: 'Email and password are required to register your device.' });
      return;
    }
    if (!devInfo.installationId) {
      res.status(400).json({ error: 'Device installation identifier is required.' });
      return;
    }

    try {
      const user = await getStoredUserByEmail(emailRaw);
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
        res.status(403).json({
          error: `Account is ${user.status}. Please contact support.`,
        });
        return;
      }

      const now = new Date().toISOString();
      const role = await getStoredUserRole(user.id, user.role);
      if (role === 'admin') {
        res.status(403).json({ error: 'Administrator device registration requires MFA sign-in.' });
        return;
      }
      const device = {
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
        status: 'active' as const,
        activatedAt: now,
        lastActiveAt: now,
      };

      const sessionId = `sess_${crypto.randomUUID()}`;
      const token = signSessionToken(sessionId, user.id, role);
      const session = {
        id: sessionId,
        userId: user.id,
        role,
        deviceId: device.id,
        installationId: device.installationId,
        tokenHash: hashOpaqueToken(token),
        active: true,
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      };

      const registration = await registerStoredDevice({
        uid: user.id,
        role,
        device,
        session,
      });

      if (registration.status === 'device_mismatch') {
        res.status(403).json({
          code: 'DEVICE_MISMATCH',
          error:
            'This account is already registered to another device. Please complete the device-change verification process or contact support.',
        });
        return;
      }

      const refreshedUser = await getStoredUser(user.id);
      if (!refreshedUser) {
        res.status(503).json({ error: 'Account data could not be loaded. Please try again.' });
        return;
      }

      const publicUser = await buildStoredPublicUser(refreshedUser);
      res.status(201).json({ token, user: publicUser });
    } catch (error) {
      console.error('Firestore device registration failed:', error);
      if (
        error instanceof Error &&
        error.message === 'DEVICE_REGISTRATION_ACCOUNT_NOT_ELIGIBLE'
      ) {
        res.status(403).json({
          error: 'Account is not eligible for device registration. Please contact support.',
        });
        return;
      }
      res.status(503).json({
        error: 'Device registration is temporarily unavailable. Please try again.',
      });
    }
  });

  // Google OAuth is only proof of identity; all sessions and device enforcement stay on the backend.
  app.post('/api/auth/google', async (req, res) => {
    try {
      if (!checkRateLimit(`google-ip|${req.ip}`, 30, 15 * 60_000)) {
        res.status(429).json({error:'Too many Google sign-in attempts.'}); return;
      }
      if (req.body?.loginRole !== 'client' && req.body?.loginRole !== 'support_staff') {
        res.status(403).json({error:'Administrator sign-in requires password and MFA.'}); return;
      }
      const dev = extractDeviceFromReq(req);
      if (!dev.installationId) { res.status(400).json({error:'Device installation identifier is required.'}); return; }
      const identity = await verifyGoogleIdentity(typeof req.body?.idToken === 'string' ? req.body.idToken : '');
      const rateKey = `google|${identity.email}|${req.ip}`;
      if (!checkRateLimit(rateKey, 10, 15 * 60_000)) {
        res.status(429).json({error:'Too many Google sign-in attempts.'}); return;
      }
      const {user,role} = await resolveGoogleAccount({identity,portal:req.body.loginRole,
        existingPassword:typeof req.body?.existingPassword === 'string' ? req.body.existingPassword : '',
        acceptedTerms:req.body?.acceptedTerms === true});
      const now = new Date().toISOString();
      const device: StoredDevice = {
        id:`dev_${crypto.randomUUID()}`,userId:user.id,installationId:dev.installationId,deviceName:dev.deviceName,
        platformLabel:dev.platform,hasHardwareKey:Boolean(dev.publicKeyJwk),hasPasskey:false,
        publicKeyJwk:dev.publicKeyJwk,status:'active',activatedAt:now,lastActiveAt:now
      };
      const sessionId = `sess_${crypto.randomUUID()}`;
      const token = signSessionToken(sessionId,user.id,role);
      const session: StoredSession = {id:sessionId,userId:user.id,role,deviceId:device.id,
        installationId:device.installationId,tokenHash:hashOpaqueToken(token),active:true,createdAt:now,lastSeenAt:now,
        expiresAt:new Date(Date.now()+30*86400000).toISOString()};
      const registration = await registerStoredDevice({uid:user.id,role,device,session,
        googleIdentityKey:crypto.createHash('sha256').update(identity.uid).digest('hex')});
      if (registration.status === 'device_mismatch') {
        res.status(403).json({code:'DEVICE_MISMATCH',error:'This Google account already has an authorized device. Use email password recovery and device transfer, or contact support.'}); return;
      }
      await clearStoredLoginFailures(user.id);
      clearRateLimit(rateKey);
      const refreshed = await getStoredUser(user.id);
      if (!refreshed) throw new Error('Google account unavailable after login.');
      await createStoredSecurityAuditLog({actorUserId:user.id,actorEmail:user.email,actorRole:role,
        eventType:'GOOGLE_LOGIN_SUCCESS',severity:'info',summary:'Verified Google sign-in through CabinetOra server',details:'Single-device session enforcement applied.'});
      res.json({token,user:await buildStoredPublicUser(refreshed)});
    } catch (error) {
      if (error instanceof GoogleLoginError) {
        if (error.failedUser) {
          const failed=error.failedUser;
          try {
            await recordStoredLoginFailure({uid:failed.id,now:new Date().toISOString(),maxAttempts:6,lockDurationMs:30*60000,
              audit:{actorUserId:failed.id,actorEmail:failed.email,actorRole:failed.role,eventType:'GOOGLE_LINK_PASSWORD_FAILED',severity:'warning',
                summary:'Incorrect existing password submitted for Google linking',details:'Google identity was not linked.'}});
          } catch { /* deny even if audit storage fails */ }
        }
        res.status(error.status).json({code:error.code,error:error.message}); return;
      }
      console.error('Google login repository failure:', error instanceof Error ? error.message : 'unknown error');
      res.status(503).json({error:'Google sign-in is temporarily unavailable.'});
    }
  });

  // Unified Login with Role Toggle Check, Admin MFA, 1-Device + 1-Session Enforcement
  app.post('/api/auth/login', async (req, res) => {
    try {
      const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const requestedRoleToggle: 'client' | 'admin' | 'support_staff' =
        req.body?.loginRole === 'admin' ? 'admin' :
        req.body?.loginRole === 'support_staff' ? 'support_staff' : 'client';
      const mfaCodeInput = typeof req.body?.mfaCode === 'string' ? req.body.mfaCode.trim() : '';
      const devInfo = extractDeviceFromReq(req);

      if (!emailRaw || !password) {
        res.status(400).json({ error: 'Email and password are required.' });
        return;
      }

      const rateKey = `${emailRaw}|${req.ip}`;
      if (!checkRateLimit(rateKey, 15, 15 * 60_000)) {
        await createStoredSecurityAuditLog({
          actorUserId: null, actorEmail: emailRaw, actorRole: requestedRoleToggle,
          eventType: 'LOGIN_RATE_LIMIT_TRIGGERED', severity: 'critical',
          summary: 'Excessive login attempts blocked by rate limiter',
          details: `Target email: ${emailRaw}`,
        });
        res.status(429).json({
          error: 'Too many login attempts detected. Please wait 15 minutes or contact support.',
        });
        return;
      }

      const user = await getStoredUserByEmail(emailRaw);
      if (!user) {
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      if (user.status === 'locked' && user.lockedUntil &&
          new Date(user.lockedUntil).getTime() > Date.now()) {
        res.status(423).json({
          error: 'Account temporarily locked due to repeated suspicious attempts. Contact support or reset your password.',
        });
        return;
      }

      if (!verifyPassword(password, user.passwordSalt, user.passwordHash)) {
        const now = new Date().toISOString();
        const actualRole = await getStoredUserRole(user.id, 'client');
        const failure = await recordStoredLoginFailure({
          uid: user.id, now, maxAttempts: 6, lockDurationMs: 30 * 60_000,
          audit: {
            actorUserId: user.id, actorEmail: user.email, actorRole: actualRole,
            eventType: 'LOGIN_FAILED', severity: 'warning',
            summary: 'Invalid password submitted',
            details: `Device: ${devInfo.deviceName}`,
          },
        });
        if (failure.status === 'locked') {
          await createFirestoreNotification({
            userId: user.id, recipientEmail: user.email,
            category: 'security_alert',
            subject: 'Security Alert: Your account was temporarily locked',
            bodyPreview: `Your account was locked for 30 minutes on ${new Date().toUTCString()} after multiple failed sign-in attempts from ${devInfo.deviceName}.`,
          });
        }
        res.status(401).json({ error: 'Invalid email or password.' });
        return;
      }

      await clearStoredLoginFailures(user.id);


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

      const actualRole = await getStoredUserRole(user.id, 'client');
      if (requestedRoleToggle === 'admin' && actualRole !== 'admin') {
        await createStoredSecurityAuditLog({
          actorUserId: user.id, actorEmail: user.email, actorRole: actualRole,
          eventType: 'SUSPICIOUS_ADMIN_TOGGLE_LOGIN_DENIED', severity: 'critical',
          summary: 'Client or non-admin user attempted to sign in using Admin role toggle',
          details: `Actual role: ${actualRole}; Device: ${devInfo.deviceName}`,
        });
        await createFirestoreNotification({
          userId: user.id, recipientEmail: user.email, category: 'security_alert',
          subject: 'Security Alert: Unauthorised Admin role login attempt',
          bodyPreview: `An attempt to access the Administrator portal using your credentials was denied on ${new Date().toUTCString()}.`,
        });
        res.status(403).json({
          code: 'ROLE_ACCESS_DENIED',
          error: 'Access denied. Your account is not authorised for Administrator access.',
        });
        return;
      }

      if (requestedRoleToggle === 'support_staff' &&
          actualRole !== 'support_staff' && actualRole !== 'admin') {
        await createStoredSecurityAuditLog({
          actorUserId: user.id, actorEmail: user.email, actorRole: actualRole,
          eventType: 'SUSPICIOUS_SUPPORT_TOGGLE_LOGIN_DENIED', severity: 'warning',
          summary: 'Non-staff user attempted to sign in using Support Staff role toggle',
          details: `Actual role: ${actualRole}; Device: ${devInfo.deviceName}`,
        });
        res.status(403).json({
          code: 'ROLE_ACCESS_DENIED',
          error: 'Access denied. Your account is not authorised for Support Staff access.',
        });
        return;
      }

      if (actualRole === 'admin') {
        const hasTotp = Boolean(user.totpEnabled && user.totpSecret);
        if (!mfaCodeInput) {
          if (hasTotp) {
            res.json({
              requiresMfa: true, totpEnabled: true,
              emailConfigured: isEmailTransportConfigured(), emailSent: false,
              message: 'Enter the 6-digit code from your Authenticator app.',
            });
            return;
          }
          const mfaCode = generateNumericCode(6);
          const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
          const stored = await storeLoginMfaCode({
            uid: user.id, codeHash: hashOpaqueToken(mfaCode), expiresAt,
          });
          if (!stored) throw new Error('Unable to store administrator MFA code.');
          await createFirestoreNotification({
            userId: user.id, recipientEmail: user.email, category: 'admin_mfa',
            subject: 'CABINETORA Administrator MFA Sign-In Verification Code',
            bodyPreview: 'A single-use administrator MFA verification code was requested. It expires in 10 minutes.',
            channels: ['email'],
          });
          const emailDelivery = await sendTransactionalEmail({
            to: user.email,
            subject: 'CABINETORA Administrator MFA Sign-In Verification Code',
            text: `Your single-use CABINETORA administrator MFA verification code is:\n\n${mfaCode}\n\nThis code expires in 10 minutes.`,
          });
          res.json({
            requiresMfa: true, totpEnabled: false,
            emailConfigured: emailDelivery.configured,
            emailSent: emailDelivery.sent,
            message: emailDelivery.sent
              ? `A 6-digit administrator MFA verification code has been sent to ${user.email}.`
              : 'Enter the 6-digit administrator MFA verification code.',
            ...(IS_NON_PROD && !emailDelivery.sent ? { sandboxMfaCode: mfaCode } : {}),
          });
          return;
        }

        const totpMatch = hasTotp && user.totpSecret
          ? verifyTotpCode(user.totpSecret, mfaCodeInput) : false;
        const emailOtpMatch = !totpMatch &&
          await consumeStoredLoginMfaCode({
            uid: user.id, expectedCodeHash: hashOpaqueToken(mfaCodeInput),
            now: new Date().toISOString(),
          });

        if (!totpMatch && !emailOtpMatch) {
          await createStoredSecurityAuditLog({
            actorUserId: user.id, actorEmail: user.email, actorRole: actualRole,
            eventType: 'ADMIN_MFA_FAILED', severity: 'critical',
            summary: 'Invalid or expired MFA code submitted on Admin login',
            details: `Device: ${devInfo.deviceName}`,
          });
          res.status(401).json({ error: 'Invalid or expired MFA verification code.' });
          return;
        }
      }

      clearRateLimit(rateKey);
      if (!devInfo.installationId) {
        res.status(400).json({ error: 'Device installation identifier is required.' });
        return;
      }

      if (actualRole === 'admin') {
        const now = new Date().toISOString();
        const device: StoredDevice = {
          id: `dev_${crypto.randomUUID()}`, userId: user.id,
          installationId: devInfo.installationId, deviceName: devInfo.deviceName,
          platformLabel: devInfo.platform, hasHardwareKey: Boolean(devInfo.publicKeyJwk),
          hasPasskey: false, publicKeyJwk: devInfo.publicKeyJwk,
          status: 'active', activatedAt: now, lastActiveAt: now,
        };
        const sessionId = `sess_${crypto.randomUUID()}`;
        const token = signSessionToken(sessionId, user.id, actualRole);
        const session: StoredSession = {
          id: sessionId, userId: user.id, role: actualRole, deviceId: device.id,
          installationId: device.installationId, tokenHash: hashOpaqueToken(token),
          active: true, createdAt: now, lastSeenAt: now,
          expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        };
        const registration = await registerStoredDevice({
          uid: user.id, role: actualRole, device, session,
          verifiedAdminLogin: { passwordHash: user.passwordHash },
        });
        if (registration.status === 'device_mismatch') {
          res.status(403).json({
            code: 'DEVICE_MISMATCH',
            error: 'This account is already registered to another device.',
          });
          return;
        }
        const refreshedUser = await getStoredUser(user.id);
        if (!refreshedUser) throw new Error('User disappeared after device registration.');
        await checkAndDispatchStoredExpiryNotifications(refreshedUser);
        res.json({ token, user: await buildStoredPublicUser(refreshedUser, registration.device.id) });
        return;
      }

      const activeDevice = await getActiveStoredDevice(user.id, actualRole);
      if (!activeDevice) {
        res.status(403).json({
          code: 'DEVICE_REGISTRATION_REQUIRED',
          error: 'Please register this device to complete account setup.',
          email: user.email,
        });
        return;
      }

      if (activeDevice.installationId !== devInfo.installationId) {
        const quota = await getStoredDeviceTransferQuota(
          user.id, user.billingTimezone || 'UTC',
        );
        await createStoredSecurityAuditLog({
          actorUserId: user.id, actorEmail: user.email, actorRole: actualRole,
          eventType: 'SUSPICIOUS_SECOND_DEVICE_LOGIN_BLOCKED', severity: 'warning',
          summary: 'Blocked login attempt from an unregistered second device',
          details: `Active device: ${activeDevice.deviceName}; Attempted: ${devInfo.deviceName} (${devInfo.installationId})`,
        });
        await createFirestoreNotification({
          userId: user.id, recipientEmail: user.email, category: 'security_alert',
          subject: 'Security Alert: Unauthorised device login attempt blocked',
          bodyPreview: `Someone attempted to sign in from "${devInfo.deviceName}" (${devInfo.platform}) on ${new Date().toUTCString()}. Your active device remains "${activeDevice.deviceName}".`,
        });
        const pricingSnapshot = await firestoreRefs.pricingConfig().get();
        const pricing = pricingSnapshot.data();
        res.status(403).json({
          code: 'DEVICE_MISMATCH',
          error: 'This account is already registered to another device. Please complete the device-change verification process or contact support.',
          currentDeviceName: activeDevice.deviceName,
          freeDeviceChangesRemaining: quota.freeDeviceChangesRemaining,
          extraDeviceChangeFee: pricing?.extraDeviceChangeFee ?? 0,
          currency: pricing?.currency ?? 'USD',
        });
        return;
      }

      const now = new Date().toISOString();
      const sessionId = `sess_${crypto.randomUUID()}`;
      const token = signSessionToken(sessionId, user.id, actualRole);
      const session: StoredSession = {
        id: sessionId, userId: user.id, role: actualRole,
        deviceId: activeDevice.id, installationId: activeDevice.installationId,
        tokenHash: hashOpaqueToken(token), active: true, createdAt: now,
        lastSeenAt: now, expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      };
      await checkAndDispatchStoredExpiryNotifications(user);
      await createStoredLoginSession({
        userId: user.id, role: actualRole, deviceId: activeDevice.id,
        installationId: activeDevice.installationId, session,
        companyId: user.companyId ?? null,
        audit: {
          actorUserId: user.id, actorEmail: user.email, actorRole: actualRole,
          eventType: 'USER_LOGIN_SUCCESS', severity: 'info',
          summary: `Authenticated as ${actualRole} on registered device`,
          details: `${activeDevice.deviceName} (${activeDevice.installationId})`,
        },
      });
      const refreshedUser = await getStoredUser(user.id);
      if (!refreshedUser) throw new Error('User disappeared after login.');
      res.json({ token, user: await buildStoredPublicUser(refreshedUser) });
    } catch (error) {
      console.error('Firestore login failed:', error);
      res.status(500).json({ error: 'Unable to sign in at this time. Please try again.' });
    }
  });

  app.post('/api/auth/logout', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const user = await getStoredUser(req.userId!);
      if (!user) {
        res.status(401).json({ error: 'Account not found.' });
        return;
      }
      await revokeStoredSessionWithAudit(req.sessionId!, 'user_logout', {
        actorUserId: user.id,
        actorEmail: user.email,
        actorRole: req.userRole ?? user.role,
        eventType: 'USER_LOGOUT',
        severity: 'info',
        summary: 'User logged out',
        details: 'The authenticated session was revoked by the user.',
      });
      res.json({ ok: true });
    } catch (error) {
      console.error('Firestore logout failed:', error);
      res.status(500).json({ error: 'Unable to log out at this time. Please try again.' });
    }
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthedRequest, res) => {
    try {
      const user = await getStoredUser(req.userId!);
      if (!user) {
        res.status(401).json({ error: 'Account not found.' });
        return;
      }
      await checkAndDispatchStoredExpiryNotifications(user);
      res.json({ user: await buildStoredPublicUser(user, req.deviceId) });
    } catch (error) {
      console.error('Firestore current-user lookup failed:', error);
      res.status(500).json({ error: 'Unable to load your account at this time. Please try again.' });
    }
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

    try {
      const user = await getStoredUserByEmail(email);
      const effectiveRole = user ? await getStoredUserRole(user.id, user.role) : null;

      if (
        !user ||
        effectiveRole !== 'admin' ||
        !verifyPassword(password, user.passwordSalt, user.passwordHash)
      ) {
        res.status(401).json({ error: 'Invalid administrator credentials.' });
        return;
      }

      const code = generateNumericCode(6);
      const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();

      await storeLoginMfaCode({
        uid: user.id,
        codeHash: hashOpaqueToken(code),
        expiresAt,
      });

      const emailDelivery = await deliverStoredAuthEmail({
        userId: user.id,
        recipientEmail: user.email,
        category: 'admin_mfa',
        subject: 'CABINETORA Administrator Backup MFA Code',
        bodyPreview: `Your single-use CABINETORA administrator MFA backup code is:\n\n${code}\n\nThis code expires in 10 minutes.`,
        channels: ['email'],
      });

      res.json({
        ok: true,
        emailConfigured: emailDelivery.configured,
        emailSent: emailDelivery.sent,
        message: emailDelivery.sent
          ? `Backup 6-digit MFA code sent to ${user.email}.`
          : 'Backup 6-digit MFA code generated.',
        ...(IS_NON_PROD && !emailDelivery.sent ? { sandboxMfaCode: code } : {}),
      });
    } catch (error) {
      console.error('Firestore login MFA fallback failed:', error);
      res.status(500).json({ error: 'Unable to generate an MFA code at this time. Please try again.' });
    }
  });

  // Admin MFA step-up challenge & verify for sensitive actions
  app.post(
    '/api/auth/mfa/stepup/request',
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res) => {
      try {
        const user = await getStoredUser(req.userId!);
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
        const expiresAt = new Date(Date.now() + 5 * 60_000).toISOString();

        await storeLoginMfaCode({
          uid: user.id,
          codeHash: hashOpaqueToken(code),
          expiresAt,
        });

        const emailDelivery = await deliverStoredAuthEmail({
          userId: user.id,
          recipientEmail: user.email,
          category: 'admin_mfa',
          subject: 'CABINETORA Administrator Action MFA Confirmation Code',
          bodyPreview: `Your sensitive-action MFA code is:\n\n${code}\n\nValid for 5 minutes.`,
          channels: ['email'],
        });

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
      } catch (error) {
        console.error('Firestore MFA step-up request failed:', error);
        res.status(500).json({ error: 'Unable to request MFA verification at this time. Please try again.' });
      }
    },
  );

  app.post(
    '/api/auth/mfa/stepup/verify',
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res) => {
      try {
        const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
        const user = await getStoredUser(req.userId!);

        if (!user) {
          res.status(401).json({ error: 'Account not found.' });
          return;
        }

        const totpMatch = Boolean(
          user.totpEnabled && user.totpSecret && verifyTotpCode(user.totpSecret, code),
        );

        let emailOtpMatch = false;
        if (!totpMatch && code) {
          emailOtpMatch = await consumeStoredLoginMfaCode({
            uid: user.id,
            expectedCodeHash: hashOpaqueToken(code),
            now: new Date().toISOString(),
          });
        }

        if (!totpMatch && !emailOtpMatch) {
          res.status(401).json({ error: 'Invalid or expired MFA code.' });
          return;
        }

        const mfaToken = signMfaStepUp(user.id, req.sessionId!);
        res.json({ mfaToken, expiresInSeconds: 300 });
      } catch (error) {
        console.error('Firestore MFA step-up verification failed:', error);
        res.status(500).json({ error: 'Unable to verify MFA code at this time. Please try again.' });
      }
    },
  );

  // Admin Authenticator App (TOTP 2FA) Enrollment Routes
  app.post(
    '/api/auth/mfa/totp/setup',
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res) => {
      try {
        const user = await getStoredUser(req.userId!);
        if (!user) {
          res.status(401).json({ error: 'Account not found.' });
          return;
        }

        const secret = generateTotpSecret(20);
        const stored = await setStoredTotpPendingSecret(user.id, secret);
        if (!stored) {
          res.status(401).json({ error: 'Account not found.' });
          return;
        }

        res.json({
          secret,
          otpauthUrl: buildOtpAuthUri({
            email: user.email,
            secret,
            issuer: 'CABINETORA Admin',
          }),
        });
      } catch (error) {
        console.error('Firestore TOTP setup failed:', error);
        res.status(500).json({ error: 'Unable to start Authenticator setup at this time. Please try again.' });
      }
    },
  );

  app.post(
    '/api/auth/mfa/totp/enable',
    requireAuth,
    requireRole('admin'),
    async (req: AuthedRequest, res) => {
      try {
        const code = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
        const user = await getStoredUser(req.userId!);

        if (!user || !user.totpPendingSecret) {
          res.status(400).json({ error: 'Start Authenticator setup before verifying a code.' });
          return;
        }

        if (!verifyTotpCode(user.totpPendingSecret, code)) {
          res.status(401).json({ error: 'Invalid 6-digit Authenticator code. Check device clock and try again.' });
          return;
        }

        const enabled = await enableStoredTotp({
          uid: user.id,
          audit: {
            actorUserId: user.id,
            actorEmail: user.email,
            actorRole: 'admin',
            eventType: 'ADMIN_TOTP_ENABLED',
            severity: 'info',
            summary: 'Administrator Authenticator App (TOTP 2FA) enabled',
            details: 'RFC 6238 Authenticator App verification activated on admin account.',
          },
        });

        if (!enabled) {
          res.status(400).json({ error: 'Start Authenticator setup before verifying a code.' });
          return;
        }

        const updatedUser = await getStoredUser(user.id);
        if (!updatedUser) {
          res.status(401).json({ error: 'Account not found.' });
          return;
        }

        const mfaToken = signMfaStepUp(updatedUser.id, req.sessionId!);
        res.json({
          ok: true,
          mfaToken,
          user: await buildStoredPublicUser(updatedUser, req.deviceId),
        });
      } catch (error) {
        console.error('Firestore TOTP enable failed:', error);
        res.status(500).json({ error: 'Unable to enable Authenticator at this time. Please try again.' });
      }
    },
  );

  app.post(
    '/api/auth/mfa/totp/disable',
    requireAuth,
    requireRole('admin'),
    checkMfaStepUp,
    async (req: AuthedRequest, res) => {
      try {
        const user = await getStoredUser(req.userId!);
        if (!user) {
          res.status(401).json({ error: 'Account not found.' });
          return;
        }

        const disabled = await disableStoredTotp({
          uid: user.id,
          audit: {
            actorUserId: user.id,
            actorEmail: user.email,
            actorRole: 'admin',
            eventType: 'ADMIN_TOTP_DISABLED',
            severity: 'warning',
            summary: 'Administrator Authenticator App (TOTP 2FA) removed',
            details: 'Account reverted to single-use Email OTP MFA.',
          },
        });

        if (!disabled) {
          res.status(401).json({ error: 'Account not found.' });
          return;
        }

        const updatedUser = await getStoredUser(user.id);
        if (!updatedUser) {
          res.status(401).json({ error: 'Account not found.' });
          return;
        }

        res.json({
          ok: true,
          user: await buildStoredPublicUser(updatedUser, req.deviceId),
        });
      } catch (error) {
        console.error('Firestore TOTP disable failed:', error);
        res.status(500).json({ error: 'Unable to disable Authenticator at this time. Please try again.' });
      }
    },
  );

  // Firestore device status and monthly transfer
  app.get('/api/devices/status',requireAuth,storedBackendRoute(async(req,res)=>{
    res.json(await storedDeviceStatus(await requireStoredAccount(req), req.deviceId, req.userRole));
  }));

  app.post('/api/devices/change/request',storedBackendRoute(async(req,res)=>{
    const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
    const password=typeof req.body?.password==='string'?req.body.password:'';
    const device=extractDeviceFromReq(req);
    if(!email||!password||!device.installationId) throw new BackendMigrationError(400,'Email, password, and new device identifier are required.');
    if(!checkRateLimit(`device-change:${email}:${req.ip}`,12,15*60000)) throw new BackendMigrationError(429,'Too many device change attempts. Try again later.');
    const user=await getStoredUserByEmail(email);
    if(!user) throw new BackendMigrationError(401,'Invalid credentials.');
    const result=await transferStoredDevice({uid:user.id,password,device});
    if(result.kind==='payment'){
      const {kind,...payment}=result;
      res.status(402).json({code:'DEVICE_CHANGE_PAYMENT_REQUIRED',
        error:'You have already used your free device change this month. An additional device change requires payment of the device-change subscription fee.',...payment});
      return;
    }
    res.json({transferred:true,token:result.token,user:result.user});
  }));

  app.post('/api/devices/change/complete', (req, res) => {
    void (async () => {
      const emailRaw = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const password = typeof req.body?.password === 'string' ? req.body.password : '';
      const paymentId = typeof req.body?.paymentId === 'string' ? req.body.paymentId.trim() : '';
      const devInfo = extractDeviceFromReq(req);

      if (!emailRaw || !password || !paymentId || !devInfo.installationId) {
        res.status(400).json({ error: 'Email, password, paymentId, and deviceId are required.' });
        return;
      }

      const user = await getStoredUserByEmail(emailRaw);
      if (!user || !verifyPassword(password, user.passwordSalt, user.passwordHash)) {
        res.status(401).json({ error: 'Invalid credentials.' });
        return;
      }

      if (!user.emailVerified || user.status !== 'active' || await getStoredUserRole(user.id,user.role) === 'admin') {
        res.status(403).json({error:'Account is not eligible for password-only device transfer.'});
        return;
      }

      const paymentSnapshot = await firestoreRefs.payment(paymentId).get();
      const payment = paymentSnapshot.exists ? paymentSnapshot.data() : null;
      if (
        !payment ||
        payment.userId !== user.id ||
        payment.purpose !== 'device_change' ||
        payment.status !== 'confirmed' ||
        payment.webhookVerified !== true
      ) {
        res.status(402).json({
          error: 'Payment confirmation is not yet verified. Your previous device remains active.',
        });
        return;
      }

      const deviceSnapshot = await firestoreRefs.userDevices(user.id)
        .where('status', '==', 'active')
        .where('installationId', '==', devInfo.installationId)
        .limit(2)
        .get();

      if (deviceSnapshot.size !== 1) {
        res.status(403).json({ error: 'Paid device transfer target does not match this device.' });
        return;
      }

      const activeDevice = deviceSnapshot.docs[0].data() as StoredDevice;
      const role = await getStoredUserRole(user.id, user.role);
      const now = new Date().toISOString();
      const sessionId = `sess_${crypto.randomUUID()}`;
      const token = signSessionToken(sessionId, user.id, role);
      const session: StoredSession = {
        id: sessionId,
        userId: user.id,
        role,
        deviceId: activeDevice.id,
        installationId: activeDevice.installationId,
        tokenHash: hashOpaqueToken(token),
        active: true,
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(Date.now() + 30 * 86_400_000).toISOString(),
      };

      await createStoredLoginSession({
        userId: user.id,
        role,
        deviceId: activeDevice.id,
        installationId: activeDevice.installationId,
        session,
        companyId: user.companyId,
        revokeReason: 'paid_device_change',
        audit: {
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: role,
          eventType: 'PAID_DEVICE_CHANGE_SESSION_CREATED',
          severity: 'info',
          summary: 'Created session after verified paid device transfer',
          details: `Payment ${paymentId}; device ${activeDevice.id}.`,
        },
      });

      const publicUser = await buildStoredPublicUser(user);
      res.json({ transferred: true, token, user: publicUser });
    })().catch((error) => {
      console.error('Paid device completion failed:', error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Unable to complete the paid device transfer.' });
      }
    });
  });

  // Payment Checkout + Cryptographically Signed Webhook Verification (Part 8)
  // Payment Checkout + Cryptographically Signed Webhook Verification (Part 8)
  app.post('/api/payments/checkout', (req, res) => {
    void (async () => {
      let user: StoredUser | null = null;

      const auth = readCabinetOraAuthorization(req);
      if (auth?.startsWith('Bearer ')) {
        const token = auth.slice(7).trim();
        const decoded = verifySessionToken(token);
        if (decoded) {
          const session = await getStoredSession(decoded.sid);
          if (
            session &&
            session.active &&
            session.userId === decoded.uid &&
            session.tokenHash === hashOpaqueToken(token)
          ) {
            user = await getStoredUser(decoded.uid);
          }
        }
      }

      // Credential fallback is retained for users whose old device is blocked.
      if (!user) {
        const emailRaw = typeof req.body?.email === 'string'
          ? req.body.email.trim().toLowerCase()
          : '';
        const password = typeof req.body?.password === 'string' ? req.body.password : '';
        const candidate = emailRaw ? await getStoredUserByEmail(emailRaw) : null;
        if (
          candidate &&
          verifyPassword(password, candidate.passwordSalt, candidate.passwordHash)
        ) {
          user = candidate;
        }
      }

      if (!user) {
        res.status(401).json({ error: 'Authentication required to create payment checkout.' });
        return;
      }

      const allowedPurposes = [
        'subscription',
        'company_package',
        'extra_seats',
        'device_change',
        'renewal',
      ] as const;
      const purpose = req.body?.purpose;
      if (!allowedPurposes.includes(purpose)) {
        res.status(400).json({ error: 'Invalid payment purpose.' });
        return;
      }

      const checkoutRole = await getStoredUserRole(user.id,user.role);
      if(!user.emailVerified || user.status !== 'active' ||
        (purpose==='device_change' && checkoutRole==='admin') ||
        (user.companyId && ['company_package','extra_seats','renewal'].includes(purpose) && !['company_admin','admin'].includes(checkoutRole))) {
        res.status(403).json({error:'Account is not eligible for this checkout.'});
        return;
      }
      const pricingSnapshot = await firestoreRefs.pricingConfig().get();
      if (!pricingSnapshot.exists) {
        res.status(503).json({ error: 'Billing configuration is not available.' });
        return;
      }
      const pricing = pricingSnapshot.data() as StoreSchema['pricingConfig'];
      const enabledPaymentMethods = Array.isArray(pricing.enabledPaymentMethods)
        ? pricing.enabledPaymentMethods
        : [];
      const provider = typeof req.body?.provider === 'string' &&
        req.body.provider.trim()
        ? req.body.provider.trim()
        : 'card_gateway';

      if (
        !enabledPaymentMethods.includes(provider) ||
        !['card_gateway', 'eft_instant'].includes(provider)
      ) {
        res.status(400).json({ error: 'Selected payment method is not enabled.' });
        return;
      }

      const billingCycle: BillingCycle =
        req.body?.billingCycle === 'annual' ? 'annual' : 'monthly';

      let amount = 0;
      let taxAmount = 0;
      let totalAmount = 0;
      let description = '';
      const metadata: Record<string, unknown> = { billingCycle };

      if (purpose === 'subscription' || purpose === 'renewal') {
        amount = billingCycle === 'annual'
          ? pricing.individualAnnualPrice
          : pricing.individualMonthlyPrice;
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
        const breakdown = calculateCompanyPricingBreakdown(
          pricing,
          packageType,
          seats,
          billingCycle,
        );
        if (!Number.isSafeInteger(breakdown.seatCount) || breakdown.seatCount > 400) {
          res.status(400).json({error:'Company seat count is too large for one payment operation.'}); return;
        }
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
        const companySnapshot = await firestoreRefs.company(user.companyId).get();
        if (!companySnapshot.exists) {
          res.status(404).json({ error: 'Company account not found.' });
          return;
        }
        const company = companySnapshot.data() as StoredCompany;
        const addSeats = Math.max(1, Math.round(Number(req.body?.addSeats) || 1));
        const newTotalSeats = Math.max(company.seatLimit + addSeats, addSeats);
        if (!Number.isSafeInteger(newTotalSeats) || newTotalSeats > 400) {
          res.status(400).json({error:'Company seat count is too large for one payment operation.'}); return;
        }
        const perSeat = company.billingCycle === 'annual'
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
      }

      // Validate the calculated checkout values before storing a payment intent.
      const validMoney = (value: number) =>
        Number.isFinite(value) && value >= 0 &&
        Math.abs(Math.round(value * 100) - value * 100) < 1e-6;

      if (
        !validMoney(amount) ||
        !validMoney(taxAmount) ||
        !validMoney(totalAmount) ||
        Math.round((amount + taxAmount) * 100) !== Math.round(totalAmount * 100) ||
        !pricing.currency ||
        typeof pricing.currency !== 'string'
      ) {
        res.status(400).json({ error: 'Invalid payment amount or billing configuration.' });
        return;
      }

      const paymentId = `pay_${crypto.randomUUID()}`;
      const payment = {
        id: paymentId,
        ownerType: purpose === 'company_package' || purpose === 'extra_seats'
          ? 'company' as const
          : 'individual' as const,
        ownerId: user.companyId ?? user.id,
        userId: user.id,
        purpose,
        provider,
        amount,
        taxAmount,
        totalAmount,
        currency: pricing.currency,
        status: 'pending' as const,
        providerTxId: `tx_${crypto.randomUUID().slice(0, 12)}`,
        webhookVerified: false,
        description,
        createdAt: new Date().toISOString(),
        confirmedAt: null,
        metadata,
      };

      await firestoreRefs.payment(paymentId).create(payment);
      const { metadata: _metadata, ...publicPayment } = payment;
      res.status(201).json({
        payment: publicPayment,
        webhookUrl: '/api/payments/webhook',
      });
    })().catch((error) => {
      console.error('Payment checkout failed:', error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Unable to create payment checkout.' });
      }
    });
  });

  // Verified Payment Webhook Endpoint (HMAC-SHA256)
  app.post('/api/payments/webhook', (req: AuthedRequest, res) => {
    void (async () => {
      const sigHeader =
        typeof req.headers['x-webhook-signature'] === 'string'
          ? req.headers['x-webhook-signature'].trim()
          : '';
      const rawBody = req.rawBody ?? '';

      if (!verifyWebhookSignature(rawBody, sigHeader)) {
        await firestoreRefs.securityAuditLogs().add({
          id: `audit_${crypto.randomUUID()}`,
          timestamp: new Date().toISOString(),
          actorUserId: null,
          actorEmail: 'payment_webhook',
          actorRole: 'system',
          eventType: 'PAYMENT_WEBHOOK_INVALID_SIGNATURE',
          severity: 'critical',
          summary: 'Rejected payment webhook with invalid cryptographic signature',
          details: `Payment ID: ${String(req.body?.paymentId ?? 'unknown')}`,
        });
        res.status(401).json({ error: 'Invalid payment webhook signature.' });
        return;
      }

      const paymentId =
        typeof req.body?.paymentId === 'string' ? req.body.paymentId.trim() : '';
      if (!paymentId) {
        res.status(400).json({ error: 'Payment ID is required.' });
        return;
      }

      if (req.body?.status !== 'failed' && req.body?.status !== 'confirmed') {
        res.status(400).json({ error: 'Invalid payment webhook status.' });
        return;
      }

      const eventStatus = req.body.status;
      const providerTxId =
        typeof req.body?.providerTxId === 'string' ? req.body.providerTxId : undefined;

      const result = await runFirestoreTransaction(async (transaction) => {
        const paymentRef = firestoreRefs.payment(paymentId);
        const paymentSnapshot = await transaction.get(paymentRef);

        if (!paymentSnapshot.exists) {
          return { kind: 'missing_payment' as const };
        }

        const payment = paymentSnapshot.data() as any;
        const userId = String(payment.userId ?? '');
        if (!userId) {
          return { kind: 'missing_user' as const };
        }

        const userRef = firestoreRefs.user(userId);
        const privateUserRef = firestoreRefs.userPrivateInfo(userId);
        const roleRef = firestoreRefs.userRole(userId);

        const [publicUserSnapshot, privateUserSnapshot, roleSnapshot] = await Promise.all([
          transaction.get(userRef),
          transaction.get(privateUserRef),
          transaction.get(roleRef),
        ]);

        if (!publicUserSnapshot.exists || !privateUserSnapshot.exists) {
          return { kind: 'missing_user' as const };
        }

        const user = {
          ...publicUserSnapshot.data(),
          ...privateUserSnapshot.data(),
        } as StoredUser;

        const allowedPurposes = [
          'subscription',
          'company_package',
          'extra_seats',
          'device_change',
          'renewal',
        ];
        const expectedOwnerType =
          payment.purpose === 'company_package' || payment.purpose === 'extra_seats'
            ? 'company'
            : 'individual';
        const validMoney = (value: unknown) =>
          typeof value === 'number' &&
          Number.isFinite(value) &&
          value >= 0 &&
          Math.abs(value * 100 - Math.round(value * 100)) < 1e-7;
        const metadata =
          payment.metadata && typeof payment.metadata === 'object' &&
          !Array.isArray(payment.metadata)
            ? payment.metadata as Record<string, unknown>
            : {};

        const validBasePayment =
          payment.id === paymentId &&
          payment.userId === user.id &&
          typeof payment.ownerId === 'string' &&
          payment.ownerId === (user.companyId || user.id) &&
          payment.ownerType === expectedOwnerType &&
          allowedPurposes.includes(payment.purpose) &&
          ['card_gateway', 'eft_instant'].includes(payment.provider) &&
          validMoney(payment.amount) &&
          validMoney(payment.taxAmount) &&
          validMoney(payment.totalAmount) &&
          Math.round((payment.amount + payment.taxAmount) * 100) ===
            Math.round(payment.totalAmount * 100) &&
          typeof payment.currency === 'string' &&
          /^[A-Z]{3}$/.test(payment.currency) &&
          typeof payment.description === 'string' &&
          payment.description.trim().length > 0 &&
          typeof payment.createdAt === 'string' &&
          typeof payment.webhookVerified === 'boolean' &&
          ['pending', 'confirmed', 'failed'].includes(payment.status);

        const validPurposeMetadata =
          ['monthly', 'annual'].includes(metadata.billingCycle as string) &&
          (payment.purpose === 'company_package'
            ? (
                (metadata.packageType === 'pkg_5' && metadata.seatCount === 5) ||
                (metadata.packageType === 'pkg_10' && metadata.seatCount === 10) ||
                (metadata.packageType === 'pkg_10_plus' &&
                  Number.isInteger(metadata.seatCount) &&
                  Number(metadata.seatCount) >= 10)
              )
            : true) &&
          (payment.purpose === 'extra_seats'
            ? typeof metadata.companyId === 'string' &&
              metadata.companyId === user.companyId &&
              Number.isInteger(metadata.addSeats) &&
              Number(metadata.addSeats) >= 1
            : true) &&
          (payment.purpose === 'device_change'
            ? typeof metadata.newDevice === 'object' &&
              metadata.newDevice !== null &&
              typeof (metadata.newDevice as Record<string, unknown>).installationId === 'string' &&
              Boolean(((metadata.newDevice as Record<string, unknown>).installationId as string).trim())
            : true);

        if (!validBasePayment || !validPurposeMetadata) {
          return {
            kind: 'invalid_payment' as const,
            message: 'The stored payment record failed integrity validation.',
          };
        }

        if (payment.status !== 'pending' &&
            !(payment.status === eventStatus && payment.webhookVerified === true)) {
          return {
            kind: 'invalid_payment' as const,
            message: 'The payment is no longer pending and cannot be changed by this webhook.',
          };
        }

        if (
          payment.status === eventStatus &&
          payment.webhookVerified === true
        ) {
          return {
            kind: 'idempotent' as const,
            paymentStatus: payment.status,
          };
        }

        const now = new Date();
        const nowIso = now.toISOString();
        const effectiveRole = roleSnapshot.exists
          ? (roleSnapshot.get('role') as UserRole)
          : user.role;

        const notificationRef = firestoreRefs.userNotifications(user.id);
        const auditCollection = firestoreRefs.securityAuditLogs();

        const addNotification = (
          category: string,
          subject: string,
          bodyPreview: string,
        ) => {
          const notificationId = `ntf_${crypto.randomUUID()}`;
          transaction.set(notificationRef.doc(notificationId), {
            id: notificationId,
            userId: user.id,
            recipientEmail: user.email,
            channel: 'in_app',
            category,
            subject,
            bodyPreview,
            read: false,
            createdAt: nowIso,
          });
        };

        const addAudit = (
          eventType: string,
          severity: 'info' | 'warning' | 'critical',
          summary: string,
          details: string,
        ) => {
          const auditId = `audit_${crypto.randomUUID()}`;
          transaction.set(auditCollection.doc(auditId), {
            id: auditId,
            timestamp: nowIso,
            actorUserId: user.id,
            actorEmail: user.email,
            actorRole: effectiveRole,
            eventType,
            severity,
            summary,
            details,
          });
        };

        if (eventStatus === 'failed') {
          transaction.update(paymentRef, {
            status: 'failed',
            webhookVerified: true,
          });

          addNotification(
            'payment_failed',
            'Payment unsuccessful — No changes applied',
            `Payment for "${payment.description}" (${payment.currency} ${Number(payment.totalAmount).toFixed(2)}) failed. Existing devices and licences remain unchanged.`,
          );
          addAudit(
            'PAYMENT_FAILED_VERIFIED',
            'warning',
            `Verified payment failure for ${payment.purpose}`,
            `${payment.description}; existing entitlements untouched.`,
          );

          return { kind: 'failed' as const };
        }

        // Read every purpose-specific document before allocating the invoice counter
        // or performing any transaction writes.
        let companyId = '';
        let companyRef: FirebaseFirestore.DocumentReference | null = null;
        let companySnapshot: FirebaseFirestore.DocumentSnapshot | null = null;
        let memberSnapshots: FirebaseFirestore.QuerySnapshot | null = null;
        let licenceSnapshots: FirebaseFirestore.QuerySnapshot | null = null;
        let activeDeviceSnapshots: FirebaseFirestore.QuerySnapshot | null = null;
        let activeSessionSnapshots: FirebaseFirestore.QuerySnapshot | null = null;

        if (payment.purpose === 'company_package') {
          companyId = user.companyId || `cmp_${crypto.randomUUID()}`;
          companyRef = firestoreRefs.company(companyId);
          companySnapshot = await transaction.get(companyRef);

          if (companySnapshot.exists) {
            memberSnapshots = await transaction.get(
              firestoreRefs.companyMembers(companyId),
            );
          }
          licenceSnapshots = await transaction.get(
            firestoreRefs.companyLicences(companyId),
          );
        } else if (payment.purpose === 'extra_seats') {
          companyId = String(payment.metadata?.companyId ?? user.companyId ?? '');
          if (companyId) {
            companyRef = firestoreRefs.company(companyId);
            companySnapshot = await transaction.get(companyRef);
            licenceSnapshots = await transaction.get(
              firestoreRefs.companyLicences(companyId),
            );
          }
        } else if (payment.purpose === 'device_change') {
          const transferRole = await transaction.get(firestoreRefs.userRole(user.id));
          if ((transferRole.exists ? transferRole.get('role') : user.role) === 'admin') {
            return { kind: 'invalid_entitlement' as const, message: 'Administrator devices must be registered using MFA sign-in.' };
          }
          activeDeviceSnapshots = await transaction.get(
            firestoreRefs.userDevices(user.id)
              .where('status', '==', 'active'),
          );
          activeSessionSnapshots = await transaction.get(
            firestoreRefs.sessions()
              .where('userId', '==', user.id)
              .where('active', '==', true),
          );
        }

        // Do not confirm a payment when its purchased entitlement cannot
        // be provisioned. Returning here keeps the transaction write-free.
        if (
          payment.purpose === 'extra_seats' &&
          (!companyId || !companySnapshot?.exists || !licenceSnapshots)
        ) {
          return {
            kind: 'invalid_entitlement' as const,
            message: 'The company account for this extra-seat payment no longer exists.',
          };
        }

        if (payment.purpose === 'device_change') {
          const targetDevice = payment.metadata?.newDevice as
            | { installationId?: unknown }
            | undefined;

          if (
            !targetDevice ||
            typeof targetDevice.installationId !== 'string' ||
            !targetDevice.installationId.trim()
          ) {
            return {
              kind: 'invalid_entitlement' as const,
              message: 'The target device installation ID is missing from this payment.',
            };
          }
        }

        // This helper reads and writes the counter. All other transaction reads
        // are deliberately complete before it is called.
        const invoiceYear = now.getFullYear();
        const invoiceSequence = await nextSequenceNumberInTransaction(
          transaction,
          `invoice-${invoiceYear}`,
        );
        const invoiceNumber =
          `INV-${invoiceYear}-${String(invoiceSequence).padStart(5, '0')}`;

        const invoiceId = `inv_${crypto.randomUUID()}`;
        const invoice = {
          id: invoiceId,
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

        const cycle: BillingCycle =
          payment.metadata?.billingCycle === 'annual' ? 'annual' : 'monthly';
        const nextExpiry = new Date(now);
        if (cycle === 'annual') {
          nextExpiry.setFullYear(nextExpiry.getFullYear() + 1);
        } else {
          nextExpiry.setMonth(nextExpiry.getMonth() + 1);
        }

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
          const seatCount =
            Number(payment.metadata?.seatCount) || (pkgType === 'pkg_10' ? 10 : 5);
          const companyName =
            typeof payment.metadata?.companyName === 'string' &&
            payment.metadata.companyName
              ? payment.metadata.companyName
              : user.company.organisationName || `${user.fullName}'s Team`;

          user.accountType = 'company';
          user.role = 'company_admin';
          user.companyId = companyId;

          if (roleSnapshot.exists) {
            transaction.set(roleRef, { role: 'company_admin' }, { merge: true });
          }

          const company = companySnapshot?.exists
            ? (companySnapshot.data() as StoredCompany)
            : {
                id: companyId,
                name: companyName,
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

          company.packageType = pkgType;
          company.seatLimit = seatCount;
          company.billingCycle = cycle;
          company.subscription = {
            plan: cycle,
            status: 'active',
            renewedAt: nowIso,
            expiresAt: nextExpiry.toISOString(),
          };
          transaction.set(companyRef!, company);

          const existingMembers = memberSnapshots?.docs ?? [];
          let adminMember = existingMembers
            .map((doc) => doc.data() as StoredCompanyMember)
            .find((member) => member.userId === user.id);

          if (!adminMember) {
            const memberId = `mem_${crypto.randomUUID()}`;
            adminMember = {
              id: memberId,
              companyId,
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
            };
            transaction.set(
              firestoreRefs.companyMember(companyId, memberId),
              adminMember,
            );
          }

          const existingLicences = licenceSnapshots?.docs ?? [];
          const licencesBySeat = new Map(
            existingLicences.map((doc) => [
              Number(doc.get('seatNumber')),
              { ref: doc.ref, data: doc.data() as StoredCompanyLicence },
            ]),
          );

          for (let seatNumber = 1; seatNumber <= seatCount; seatNumber += 1) {
            const existing = licencesBySeat.get(seatNumber);
            if (seatNumber === 1) {
              const seatOne = existing?.data ?? {
                id: `lic_${crypto.randomUUID()}`,
                companyId,
                seatNumber: 1,
                assignedMemberId: null,
                assignedUserId: null,
                status: 'available' as const,
                assignedAt: null,
              };
              seatOne.status = 'assigned';
              seatOne.assignedUserId = user.id;
              seatOne.assignedMemberId = adminMember.id;
              seatOne.assignedAt = seatOne.assignedAt || nowIso;
              transaction.set(
                existing?.ref ?? firestoreRefs.companyLicence(companyId, seatOne.id),
                seatOne,
              );
            } else if (!existing) {
              const licenceId = `lic_${crypto.randomUUID()}`;
              transaction.set(
                firestoreRefs.companyLicence(companyId, licenceId),
                {
                  id: licenceId,
                  companyId,
                  seatNumber,
                  assignedMemberId: null,
                  assignedUserId: null,
                  status: 'available',
                  assignedAt: null,
                } satisfies StoredCompanyLicence,
              );
            }
          }
        } else if (payment.purpose === 'extra_seats') {
          const company = companySnapshot?.exists
            ? (companySnapshot.data() as StoredCompany)
            : null;
          if (company && companyRef && licenceSnapshots) {
            const addSeats = Math.max(1, Number(payment.metadata?.addSeats) || 1);
            const newSeatLimit = company.seatLimit + addSeats;
            if (newSeatLimit > 10) company.packageType = 'pkg_10_plus';
            company.seatLimit = newSeatLimit;
            transaction.set(companyRef, company);

            const existingSeatNumbers = new Set(
              licenceSnapshots.docs.map((doc) => Number(doc.get('seatNumber'))),
            );
            for (
              let seatNumber = 1;
              seatNumber <= newSeatLimit;
              seatNumber += 1
            ) {
              if (existingSeatNumbers.has(seatNumber)) continue;
              const licenceId = `lic_${crypto.randomUUID()}`;
              transaction.set(
                firestoreRefs.companyLicence(companyId, licenceId),
                {
                  id: licenceId,
                  companyId,
                  seatNumber,
                  assignedMemberId: null,
                  assignedUserId: null,
                  status: 'available',
                  assignedAt: null,
                } satisfies StoredCompanyLicence,
              );
            }
          }
        } else if (payment.purpose === 'device_change') {
          const newDeviceInfo = payment.metadata?.newDevice as
            | {
                installationId: string;
                deviceName?: string;
                platform?: string;
                publicKeyJwk?: JsonWebKey | null;
              }
            | undefined;

          if (newDeviceInfo?.installationId) {
            const oldDeviceSnapshot = activeDeviceSnapshots?.docs[0] ?? null;
            const oldDevice = oldDeviceSnapshot
              ? (oldDeviceSnapshot.data() as StoredDevice)
              : null;

            // Revoke every active device to restore the one-device invariant,
            // including any duplicate active records from earlier sessions.
            for (const deviceDoc of activeDeviceSnapshots?.docs ?? []) {
              transaction.update(deviceDoc.ref, {
                status: 'revoked',
                revokedAt: nowIso,
                revokedReason: 'paid_device_change',
              });
            }

            for (const sessionDoc of activeSessionSnapshots?.docs ?? []) {
              transaction.update(sessionDoc.ref, {
                active: false,
                revokedReason: 'paid_device_change',
              });
            }

            const newDeviceId = `dev_${crypto.randomUUID()}`;
            const newDevice: StoredDevice = {
              id: newDeviceId,
              userId: user.id,
              installationId: newDeviceInfo.installationId,
              deviceName: newDeviceInfo.deviceName || 'Authorised Device',
              platformLabel: newDeviceInfo.platform || 'web',
              hasHardwareKey: Boolean(newDeviceInfo.publicKeyJwk),
              hasPasskey: false,
              publicKeyJwk: newDeviceInfo.publicKeyJwk ?? null,
              status: 'active',
              activatedAt: nowIso,
              lastActiveAt: nowIso,
            };

            transaction.set(
              firestoreRefs.userDevice(user.id, newDeviceId),
              newDevice,
            );

            const historyId = `dch_${crypto.randomUUID()}`;
            const history: DeviceChangeRecord = {
              id: historyId,
              userId: user.id,
              previousDeviceId: oldDevice?.id ?? null,
              previousDeviceName: oldDevice?.deviceName ?? 'None',
              newDeviceId,
              newDeviceName: newDevice.deviceName,
              changeDate: nowIso,
              billingMonthKey: getMonthKeyInTimezone(user.billingTimezone),
              reason: 'paid_change',
              isFree: false,
              feePaid: payment.totalAmount,
              currency: payment.currency,
              paymentReference: invoiceNumber,
              adminOverrideByUserId: null,
            };
            transaction.set(
              firestoreRefs.deviceChangeHistory().doc(historyId),
              history,
            );

            addNotification(
              'security_alert',
              'Paid device transfer completed',
              `Your registered device has been changed to "${newDevice.deviceName}" following confirmed payment (${invoiceNumber}).`,
            );
          }
        }

        const updatedPayment = {
          status: 'confirmed',
          webhookVerified: true,
          confirmedAt: nowIso,
          ...(providerTxId ? { providerTxId } : {}),
        };
        transaction.update(paymentRef, updatedPayment);

        const { publicData, privateData } = splitStoredUser(user);
        transaction.set(userRef, publicData);
        transaction.set(privateUserRef, privateData);

        transaction.set(firestoreRefs.invoice(invoiceId), invoice);

        addNotification(
          'payment_invoice',
          `Payment confirmed — Invoice ${invoiceNumber}`,
          `${payment.description}: ${payment.currency} ${Number(payment.totalAmount).toFixed(2)} paid. Invoice ${invoiceNumber} issued.`,
        );
        addAudit(
          'PAYMENT_CONFIRMED_AND_PROVISIONED',
          'info',
          `Confirmed ${payment.purpose} via verified webhook`,
          `${invoiceNumber} · ${payment.currency} ${Number(payment.totalAmount).toFixed(2)}`,
        );

        return {
          kind: 'confirmed' as const,
          invoice,
        };
      });

      if (result.kind === 'missing_payment') {
        res.status(404).json({ error: 'Payment intent not found.' });
        return;
      }
      if (result.kind === 'missing_user') {
        res.status(404).json({ error: 'Payment owner account not found.' });
        return;
      }
      if (result.kind === 'invalid_payment') {
        res.status(409).json({ error: result.message });
        return;
      }
      if (result.kind === 'invalid_entitlement') {
        res.status(409).json({
          error: result.message,
          paymentStatus: 'pending',
        });
        return;
      }
      if (result.kind === 'idempotent') {
        res.json({
          ok: true,
          idempotent: true,
          paymentStatus: result.paymentStatus,
        });
        return;
      }
      if (result.kind === 'failed') {
        res.json({ ok: true, paymentStatus: 'failed' });
        return;
      }

      res.json({
        ok: true,
        paymentStatus: 'confirmed',
        invoice: result.invoice,
      });
    })().catch((error) => {
      console.error('Payment webhook processing failed:', error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Unable to process payment webhook.' });
      }
    });
  });

  // Sandbox gateway settlement helper (explicit opt-in; never registered in production)
  if (IS_PAYMENT_SANDBOX_ENABLED) {
    app.post('/api/payments/sandbox-settle', (req, res) => {
      const paymentId = typeof req.body?.paymentId === 'string' ? req.body.paymentId.trim() : '';
      const outcome = req.body?.status;

      if (!paymentId) {
        res.status(400).json({ error: 'A valid payment ID is required.' });
        return;
      }

      if (outcome !== 'failed' && outcome !== 'confirmed') {
        res.status(400).json({ error: 'Payment status must be failed or confirmed.' });
        return;
      }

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
    void (async () => {
      if (!req.userId) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      const user = await getStoredUser(req.userId);
      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const pricingSnapshot = await firestoreRefs.pricingConfig().get();
      if (!pricingSnapshot.exists) {
        res.status(503).json({ error: 'Billing configuration is not available.' });
        return;
      }
      const pricing = pricingSnapshot.data() as StoreSchema['pricingConfig'];

      const paymentQueries = [
        firestoreRefs.payments().where('userId', '==', user.id).get(),
        firestoreRefs.payments().where('ownerId', '==', user.id).get(),
      ];
      if (user.companyId) {
        paymentQueries.push(
          firestoreRefs.payments().where('ownerId', '==', user.companyId).get(),
        );
      }

      const paymentSnapshots = await Promise.all(paymentQueries);
      const paymentMap = new Map<string, Record<string, unknown>>();
      for (const snapshot of paymentSnapshots) {
        for (const doc of snapshot.docs) {
          const data = doc.data();
          const { metadata: _metadata, ...publicPayment } = data;
          paymentMap.set(doc.id, publicPayment);
        }
      }
      const payments = Array.from(paymentMap.values());
      const paymentIds = Array.from(paymentMap.keys());

      const invoiceSnapshots = await Promise.all(
        Array.from({ length: Math.ceil(paymentIds.length / 30) }, (_, index) => {
          const ids = paymentIds.slice(index * 30, (index + 1) * 30);
          return firestoreRefs.invoices().where('paymentId', 'in', ids).get();
        }),
      );
      const invoices = invoiceSnapshots.flatMap((snapshot) =>
        snapshot.docs.map((doc) => doc.data()),
      );

      let subscriptionSource = user.subscription;
      if (user.companyId) {
        const companySnapshot = await firestoreRefs.company(user.companyId).get();
        if (companySnapshot.exists) {
          const company = companySnapshot.data() as StoredCompany;
          subscriptionSource = company.subscription;
        }
      }

      const projectsSnapshot = await firestoreRefs.userProjects(user.id).get();
      const subscription = evaluateSubscriptionState(
        subscriptionSource,
        pricing.gracePeriodDays,
        projectsSnapshot.size,
      );

      res.json({ subscription, pricing, payments, invoices });
    })().catch((error) => {
      console.error('Billing summary failed:', error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Unable to load billing summary.' });
      }
    });
  });

  // Company Admin Dashboard, Invites, Revocation & Seats (Part 3)
  // Company Admin Dashboard, Invites, Revocation & Seats (Part 3)
  // Firestore company dashboard and invitations
  app.get('/api/company/dashboard',requireAuth,storedBackendRoute(async(req,res)=>{
    res.json(await storedCompanyDashboard(await requireStoredAccount(req),req.userRole!));
  }));
  app.post('/api/company/invite',requireAuth,requireRole('company_admin','admin'),storedBackendRoute(async(req,res)=>{
    const email=typeof req.body?.email==='string'?req.body.email.trim().toLowerCase():'';
    const fullName=typeof req.body?.fullName==='string'?req.body.fullName.trim().slice(0,140):'';
    const companyRole=req.body?.companyRole==='company_admin'?'company_admin':'employee';
    if(!email.includes('@')||!fullName||email.length>254)throw new BackendMigrationError(400,'Employee full name and valid email are required.');
    const inviteToken=crypto.randomBytes(20).toString('hex');
    const result=await inviteStoredEmployee({actorId:req.userId!,targetCompanyId:typeof req.body?.companyId==='string'?req.body.companyId:undefined,
      email,fullName,companyRole,tokenHash:hashOpaqueToken(inviteToken)});
    const subject=`Invitation to join ${result.company.name} on CABINETORA`;
    // Do not persist the raw invitation token in the notification inbox.
    let emailSent=false;
    try {
      const delivery=await sendTransactionalEmail({to:email,subject,
        text:`Hello ${fullName},\n\n${result.actor.fullName} invited you to join ${result.company.name} (Seat #${result.seatNumber}) on CABINETORA.\n\nOpen ${resolvePublicAppUrl(req)}?inviteToken=${inviteToken} to set your own password and register your device.`});
      emailSent=delivery.sent;
    } catch (err) { console.error('Invitation email delivery failed:',err); }
    try {
      await createFirestoreNotification({userId:result.actor.id,recipientEmail:email,category:'company_invite',subject,
        bodyPreview:`Invitation created for ${email}. Email delivery ${emailSent?'succeeded':'was not confirmed'}.`,channels:['in_app']});
    } catch(err){console.error('Invitation notification write failed:',err);}
    res.status(201).json({company:await buildStoredCompanySummary(result.company.id),inviteId:result.memberId,emailSent,
      ...(IS_NON_PROD&&!emailSent?{sandboxInviteToken:inviteToken}:{})});
  }));

  // Employee Invite Acceptance (Firestore transaction; one registered device)
  app.post('/api/company/invites/accept', async (req, res) => {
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

    const tokenHash = hashOpaqueToken(inviteToken);

    try {
      const invitation = await getStoredCompanyInvitation(tokenHash);
      if (!invitation || invitation.member.status !== 'invited') {
        res.status(404).json({
          error: 'Invitation token is invalid, already used, or revoked.',
        });
        return;
      }

      const { member, company } = invitation;
      const now = new Date().toISOString();
      const salt = crypto.randomBytes(16).toString('hex');
      const userId = `usr_${crypto.randomUUID()}`;
      const userRole: UserRole =
        member.companyRole === 'company_admin' ? 'company_admin' : 'client';
      const email = member.email.trim().toLowerCase();

      const employeeUser: StoredUser = {
        id: userId,
        email,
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
          email,
          logoDataUrl: null,
        },
        subscription: { ...company.subscription },
        createdAt: now,
        lastLoginAt: now,
      };

      const roleAssignment = {
        userId,
        role: userRole,
        assignedBy: `company:${company.id}`,
        assignedAt: now,
      };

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

      const deviceChange: DeviceChangeRecord = {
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
        currency: 'ZAR',
        paymentReference: null,
        adminOverrideByUserId: null,
      };

      const sessionId = `sess_${crypto.randomUUID()}`;
      const token = signSessionToken(sessionId, userId, userRole);
      const session: StoredSession = {
        id: sessionId,
        userId,
        role: userRole,
        deviceId: device.id,
        installationId: device.installationId,
        tokenHash: hashOpaqueToken(token),
        active: true,
        createdAt: now,
        lastSeenAt: now,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString(),
      };

      await acceptStoredCompanyInvitation({
        companyId: company.id,
        memberId: member.id,
        tokenHash,
        user: employeeUser,
        roleAssignment,
        device,
        deviceChange,
        session,
        audit: {
          actorUserId: userId,
          actorEmail: email,
          actorRole: userRole,
          eventType: 'COMPANY_INVITE_ACCEPTED',
          severity: 'info',
          summary: `Employee joined ${company.name} and registered single device`,
          details: `Device: ${device.deviceName}`,
        },
      });

      const publicUser = await buildStoredPublicUser(employeeUser);
      res.status(201).json({ token, user: publicUser });
    } catch (error) {
      const code = error instanceof Error ? error.message : '';

      if (code === 'EMAIL_ALREADY_REGISTERED') {
        res.status(409).json({
          error: 'An account with this employee email already exists.',
        });
        return;
      }

      if (
        code === 'INVITATION_NOT_FOUND' ||
        code === 'INVITATION_COMPANY_NOT_FOUND' ||
        code === 'INVITATION_INVALID_OR_ALREADY_USED'
      ) {
        res.status(404).json({
          error: 'Invitation token is invalid, already used, or revoked.',
        });
        return;
      }

      if (code === 'INVITATION_LICENCE_NOT_RESERVED') {
        res.status(409).json({
          error: 'The reserved company licence is no longer available. Contact your company administrator.',
        });
        return;
      }

      if (
        code === 'INVITATION_EMAIL_MISMATCH' ||
        code === 'INVITATION_ROLE_MISMATCH' ||
        code === 'INVALID_INVITATION_ACCEPTANCE' ||
        code === 'INVITATION_ACCEPTANCE_USER_MISMATCH' ||
        code === 'INVITATION_ACCEPTANCE_DEVICE_OR_ROLE_INVALID'
      ) {
        res.status(400).json({ error: 'Invitation details are invalid.' });
        return;
      }

      console.error('Company invitation acceptance failed:', error);
      if (!res.headersSent) {
        res.status(500).json({ error: 'Unable to accept company invitation.' });
      }
    }
  });

  app.post('/api/company/members/:memberId/revoke',requireAuth,requireRole('company_admin','admin'),
    storedBackendRoute(async(req,res)=>{
      const company=await changeStoredCompanyMember(await requireStoredAccount(req),req.userRole!,String(req.params.memberId),'revoke');
      res.json({company});
    }));
  app.post('/api/company/members/:memberId/toggle-disable',requireAuth,requireRole('company_admin','admin'),
    storedBackendRoute(async(req,res)=>{
      const company=await changeStoredCompanyMember(await requireStoredAccount(req),req.userRole!,String(req.params.memberId),'toggle');
      res.json({company});
    }));

  // Firestore notifications and support
  const storedSupportRoute = (
    handler: (req: AuthedRequest, res: Response) => Promise<void>,
  ) => (req: AuthedRequest, res: Response) => {
    void handler(req, res).catch((error) => {
      if (res.headersSent) return;

      if (error instanceof SupportRepositoryError) {
        res.status(error.status).json({ error: error.message });
        return;
      }

      console.error('Firestore support operation failed:', error);

      res.status(500).json({
        error: 'Unable to complete the support operation.',
      });
    });
  };

  function storedSupportHistory(raw: unknown) {
    const list = Array.isArray(raw) ? raw : [];

    return list
      .filter(item => item && typeof item.body === 'string')
      .slice(-100)
      .map(item => ({
        senderRole: (item.senderRole === 'ai' ? 'ai' : 'customer') as 'ai' | 'customer',
        body: String(item.body).slice(0, 1500),
        createdAt: typeof item.createdAt === 'string' &&
          Number.isFinite(Date.parse(item.createdAt))
          ? new Date(item.createdAt).toISOString()
          : undefined,
      }));
  }

  app.get(
    '/api/notifications',
    requireAuth,
    storedSupportRoute(async (req, res) => {
      const notifications = await listStoredNotifications(req.userId!);
      res.json({ notifications });
    }),
  );

  app.post(
    '/api/notifications/read',
    requireAuth,
    storedSupportRoute(async (req, res) => {
      const targetId = typeof req.body?.id === 'string'
        ? req.body.id
        : null;

      await markStoredNotificationsRead(req.userId!, targetId);

      res.json({ ok: true });
    }),
  );

  app.get(
    '/api/support/my-tickets',
    requireAuth,
    storedSupportRoute(async (req, res) => {
      res.json(await listStoredCustomerTickets(req.userId!));
    }),
  );

  app.post(
    '/api/support/chat',
    requireAuth,
    storedSupportRoute(async (req, res) => {
      const message = typeof req.body?.message === 'string'
        ? req.body.message.trim()
        : '';

      if (!message) {
        res.status(400).json({ error: 'Support message cannot be empty.' });
        return;
      }

      const user = await getStoredUser(req.userId!);

      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const existing = await appendToStoredOpenTicket(user, message);

      if (existing) {
        res.json({
          mode: 'human_ticket',
          escalated: false,
          reply: `Your message has been added to open support ticket ${existing.ticketNumber}. A Takelight support agent will continue from here.`,
          ticket: existing,
        });

        return;
      }

      const history = storedSupportHistory(req.body?.history);
      const publicUser = await buildStoredPublicUser(user);

      const evaluation = await runAiFirstResponder({
        message,
        history,
        customerContext: {
          fullName: user.fullName,
          accountType: user.accountType,
          subscriptionStatus: publicUser.subscription.status,
          subscriptionPlan: publicUser.subscription.plan,
          activeDeviceName: publicUser.activeDevice?.deviceName ?? null,
        },
      });

      if (!evaluation.ok && evaluation.aiUnavailable) {
        res.status(503).json({
          aiUnavailable: true,
          error: evaluation.errorMessage || 'AI assistant unavailable right now.',
        });
        return;
      }

      if (evaluation.shouldEscalate) {
        const result = await createOrReuseStoredSupportTicket({
          user,
          role: publicUser.role,
          subscriptionSummary: `${publicUser.subscription.plan.toUpperCase()} (${publicUser.subscription.status})`,
          category: evaluation.category,
          reason: evaluation.escalationReason || 'Transferred to human support',
          latestMessage: message,
          history,
          stepsAttempted: evaluation.stepsSuggested,
          errorContext: typeof req.body?.errorContext === 'string'
            ? req.body.errorContext.slice(0, 300)
            : '',
        });

        res.json({
          mode: 'human_ticket',
          escalated: result.created,
          reply: result.handoverBody,
          ticket: result.ticket,
        });

        return;
      }

      // Recheck after AI processing in case another request opened a ticket.
      const concurrentTicket = await appendToStoredOpenTicket(user, message);

      if (concurrentTicket) {
        res.json({
          mode: 'human_ticket',
          escalated: false,
          reply: `Your message has been added to open support ticket ${concurrentTicket.ticketNumber}.`,
          ticket: concurrentTicket,
        });
        return;
      }

      res.json({
        mode: 'ai',
        escalated: false,
        reply: evaluation.reply,
        category: evaluation.category,
        stepsSuggested: evaluation.stepsSuggested,
      });
    }),
  );

  app.post(
    '/api/support/escalate',
    requireAuth,
    storedSupportRoute(async (req, res) => {
      const user = await getStoredUser(req.userId!);

      if (!user) {
        res.status(404).json({ error: 'Account not found.' });
        return;
      }

      const publicUser = await buildStoredPublicUser(user);

      const message =
        typeof req.body?.message === 'string' && req.body.message.trim()
          ? req.body.message.trim()
          : 'Customer requested direct transfer to a human support agent.';

      const result = await createOrReuseStoredSupportTicket({
        user,
        role: publicUser.role,
        subscriptionSummary: `${publicUser.subscription.plan.toUpperCase()} (${publicUser.subscription.status})`,
        category: sanitizeSupportCategory(req.body?.category),
        reason:
          typeof req.body?.reason === 'string' && req.body.reason.trim()
            ? req.body.reason.trim()
            : 'Manual customer escalation to human support.',
        latestMessage: message,
        history: storedSupportHistory(req.body?.history),
        stepsAttempted: [],
        errorContext: typeof req.body?.errorContext === 'string'
          ? req.body.errorContext.slice(0, 1000)
          : '',
      });

      res.status(result.created ? 201 : 200).json({
        escalated: true,
        reply: result.handoverBody,
        ticket: result.ticket,
      });
    }),
  );

  app.get(
    '/api/support/agent/tickets',
    requireAuth,
    requireRole('support_staff', 'admin'),
    storedSupportRoute(async (req, res) => {
      const statusFilter = typeof req.query.status === 'string'
        ? req.query.status
        : '';

      const categoryFilter = typeof req.query.category === 'string'
        ? req.query.category
        : '';

      res.json(
        await listStoredAgentWorkspace(statusFilter, categoryFilter),
      );
    }),
  );

  app.post(
    '/api/support/agent/tickets/:id/accept',
    requireAuth,
    requireRole('support_staff', 'admin'),
    storedSupportRoute(async (req, res) => {
      const ticket = await mutateStoredSupportTicket({
        ticketId: String(req.params.id),
        actorId: req.userId!,
        action: { type: 'accept' },
      });

      res.json({ ticket });
    }),
  );

  app.post(
    '/api/support/agent/tickets/:id/reply',
    requireAuth,
    requireRole('support_staff', 'admin'),
    storedSupportRoute(async (req, res) => {
      const body = typeof req.body?.body === 'string'
        ? req.body.body.trim()
        : '';

      if (!body) {
        res.status(400).json({ error: 'Reply message cannot be empty.' });
        return;
      }

      const ticket = await mutateStoredSupportTicket({
        ticketId: String(req.params.id),
        actorId: req.userId!,
        action: {
          type: 'reply',
          body,
          isInternalNote: Boolean(req.body?.isInternalNote),
        },
      });

      res.json({ ticket });
    }),
  );

  app.post(
    '/api/support/agent/tickets/:id/status',
    requireAuth,
    requireRole('support_staff', 'admin'),
    storedSupportRoute(async (req, res) => {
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

      const status = req.body?.status as SupportTicketStatus;

      if (!allowed.includes(status)) {
        res.status(400).json({ error: 'Invalid ticket status.' });
        return;
      }

      const ticket = await mutateStoredSupportTicket({
        ticketId: String(req.params.id),
        actorId: req.userId!,
        action: { type: 'status', status },
      });

      res.json({ ticket });
    }),
  );

  app.post(
    '/api/support/agent/tickets/:id/assign',
    requireAuth,
    requireRole('support_staff', 'admin'),
    storedSupportRoute(async (req, res) => {
      const agentId = typeof req.body?.agentId === 'string'
        ? req.body.agentId
        : '';

      const ticket = await mutateStoredSupportTicket({
        ticketId: String(req.params.id),
        actorId: req.userId!,
        action: { type: 'assign', agentId },
      });

      res.json({ ticket });
    }),
  );

  // Firestore administration; MFA step-up retained on sensitive mutations.
  app.get('/api/admin/overview',requireAuth,requireRole('admin'),
    storedBackendRoute(async(_req,res)=>{res.json(await storedAdminOverview());}));
  app.get('/api/admin/audit-logs',requireAuth,requireRole('admin'),
    storedBackendRoute(async(_req,res)=>{res.json({auditLogs:await listStoredAuditLogs()});}));
  app.put('/api/admin/pricing',requireAuth,requireRole('admin'),checkMfaStepUp,
    storedBackendRoute(async(req,res)=>{
      const pricing=await updateStoredPricing(req.userId!,current=>{
      const incoming = req.body?.pricing ?? {};
      const next = {
        ...current,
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
        return next;
      });
      res.json({pricing});
    }));
  app.post('/api/admin/staff',requireAuth,requireRole('admin'),checkMfaStepUp,
    storedBackendRoute(async(req,res)=>{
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
      const user=await createStoredStaff(req.userId!,staffUser);
      res.status(201).json({user});
    }));
  app.post('/api/admin/devices/self/:deviceId/revoke',requireAuth,requireRole('admin'),checkMfaStepUp,
    storedBackendRoute(async(req,res)=>{
      await revokeOwnStoredAdminDevice(req.userId!,String(req.params.deviceId),req.deviceId!,req.sessionId!);
      res.json({ok:true});
    }));
  app.post('/api/admin/devices/:userId/override-reset',requireAuth,requireRole('admin'),checkMfaStepUp,
    storedBackendRoute(async(req,res)=>{
      res.json({ok:true,user:await resetStoredDevice(req.userId!,String(req.params.userId))});
    }));
  app.post('/api/admin/users/:userId/status',requireAuth,requireRole('admin'),checkMfaStepUp,
    storedBackendRoute(async(req,res)=>{
      const status=req.body?.status;
      if(status!=='active'&&status!=='suspended'&&status!=='locked')throw new BackendMigrationError(400,'Status must be active, suspended, or locked.');
      res.json({user:await setStoredUserStatus(req.userId!,String(req.params.userId),status)});
    }));
  app.post('/api/admin/companies/:companyId/seats',requireAuth,requireRole('admin'),checkMfaStepUp,
    storedBackendRoute(async(req,res)=>{
      res.json({company:await adjustStoredCompanySeats(req.userId!,String(req.params.companyId),Number(req.body?.seatLimit))});
    }));

  app.post('/api/admin/subscriptions/manual-activate', requireAuth, requireRole('admin'), checkMfaStepUp,
    storedBackendRoute(async (req,res) => {
      const { targetType, targetId, plan, expiresOn, reason } = req.body ?? {};
      if ((targetType !== 'user' && targetType !== 'company') ||
          typeof targetId !== 'string' || (plan !== 'monthly' && plan !== 'annual') ||
          typeof expiresOn !== 'string' || typeof reason !== 'string') {
        throw new BackendMigrationError(400,'Invalid manual subscription details.');
      }
      await manuallyActivateStoredSubscription(req.userId!,{targetType,targetId,plan,expiresOn,reason});
      res.json({ok:true});
    }));

  // Per-user Firestore profile, palettes and projects; expired projects remain readable.
  app.put('/api/company',requireAuth,storedBackendRoute(async(req,res)=>{
    const input=req.body??{};
    let validatedLogo:string|null|undefined;
    try { if(input.logoDataUrl!==undefined)validatedLogo=validateLogoDataUrl(input.logoDataUrl); }
    catch(err){throw new BackendMigrationError(400,err instanceof Error?err.message:'Invalid logo format');}
    const result=await updateStoredCompanyProfile(req.userId!,profile=>({
      organisationName:typeof input.organisationName==='string'?input.organisationName.trim().slice(0,140):profile.organisationName,
      details:typeof input.details==='string'?input.details.trim().slice(0,500):profile.details,
      phone:typeof input.phone==='string'?input.phone.trim().slice(0,60):profile.phone,
      email:typeof input.email==='string'?input.email.trim().slice(0,120):profile.email,
      logoDataUrl:validatedLogo===undefined?profile.logoDataUrl:validatedLogo,
    }));
    res.json(result);
  }));
  app.get('/api/palettes',requireAuth,storedBackendRoute(async(req,res)=>{
    res.json({colors:await readStoredPalette(req.userId!)});
  }));
  app.put('/api/palettes',requireAuth,storedBackendRoute(async(req,res)=>{
    const colors=req.body?.colors;
    if(!Array.isArray(colors))throw new BackendMigrationError(400,'Expected colors array');
    await writeStoredPalette(req.userId!,colors);
    res.json({ok:true,count:colors.length});
  }));
  app.get('/api/projects',requireAuth,storedBackendRoute(async(req,res)=>{
    res.json({projects:await listStoredProjects(req.userId!)});
  }));
  app.post('/api/projects',requireAuth,storedBackendRoute(async(req,res)=>{
    const project=req.body?.project;
    if(!project||typeof project!=='object'||Array.isArray(project)||typeof project.id!=='string')
      throw new BackendMigrationError(400,'Invalid project payload.');
    res.json(await saveStoredProject(req.userId!,project));
  }));
  app.delete('/api/projects/:id',requireAuth,storedBackendRoute(async(req,res)=>{
    res.json({ok:true,user:await deleteStoredProject(req.userId!,String(req.params.id))});
  }));

  // Backwards-compatible subscription activation route -> creates pending payment + requires webhook in real flow,
  // or returns payment checkout required message cleanly so unverified clicks never bypass billing.
  app.post('/api/subscription/activate', requireAuth, (_req: AuthedRequest, res) => {
    res.status(402).json({
      code: 'WEBHOOK_VERIFICATION_REQUIRED',
      error:
        'Please complete verified payment checkout via /api/payments/checkout and payment webhook confirmation.',
    });
  });

  // Non-production expiry simulation; MFA step-up required.
  if(IS_NON_PROD){
    app.post('/api/admin/test/expire-subscription',requireAuth,requireRole('admin'),checkMfaStepUp,
      storedBackendRoute(async(req,res)=>{
        const targetUserId=typeof req.body?.userId==='string'?req.body.userId:'';
        const days=Number(req.body?.daysPastExpiry)||10;
        if(!Number.isFinite(days)||days<0||days>36500)throw new BackendMigrationError(400,'Invalid expiry simulation interval.');
        const user=await simulateStoredExpiry(req.userId!,targetUserId,days);
        if(!user)throw new BackendMigrationError(404,'Target user not found.');
        await checkAndDispatchStoredExpiryNotifications(user);
        res.json({user:await buildStoredPublicUser(user)});
      }));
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
