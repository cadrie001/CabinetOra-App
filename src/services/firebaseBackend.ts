import { User as FirebaseUser, signInWithPopup, signOut } from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { DEFAULT_PG_BISON_COLORS, normalizeProjectDoorSizing } from '../data/pgBisonColors';
import { OperationType, auth, db, googleProvider, handleFirestoreError } from '../firebase';
import {
  AuthUser,
  CompanyProfile,
  MelamineColor,
  NotificationRecord,
  Project,
  RegisteredDeviceRecord,
  SupportCategory,
  SupportMessageRecord,
  SupportTicketRecord,
  UserRole,
} from '../types';
import { getDeviceIdentityPayload } from './deviceIdentity';

// Mirror firebase-blueprint.json & firestore.rules bounds verbatim
const BOOTSTRAPPED_ADMIN_EMAIL = 'tafadzwabamusi@gmail.com';
const VALID_ID_REGEX = /^[a-zA-Z0-9_\-]+$/;
const MAX_DISPLAY_NAME = 120;
const MAX_EMAIL = 180;
const MAX_PHONE = 40;
const MAX_ORG_NAME = 160;
const MAX_COMPANY_DETAILS = 400;
const MAX_LOGO_DATA_URL = 200000;
const MAX_PROJECT_NAME = 160;
const MAX_CLIENT_NAME = 160;
const MAX_PROJECT_LOCATION = 200;
const MAX_NOTES = 4000;
const MAX_RUNS = 50;
const MAX_COLORS = 300;
const MAX_SUBJECT = 200;
const MAX_MESSAGE_BODY = 4000;

function sanitizeFirestoreId(raw: string, fallbackPrefix = 'doc'): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9_\-]/g, '_').slice(0, 120);
  if (cleaned && VALID_ID_REGEX.test(cleaned)) return cleaned;
  return `${fallbackPrefix}_${Date.now()}`;
}

function clampStr(val: string | undefined | null, maxLen: number): string {
  if (!val) return '';
  return String(val).trim().slice(0, maxLen);
}

function stripUndefinedDeep<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => stripUndefinedDeep(item)) as unknown as T;
  }
  if (value instanceof Timestamp || value instanceof Date) {
    return value;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val) return val;
  return new Date().toISOString();
}

export function isFirebaseSessionActive(): boolean {
  return Boolean(auth.currentUser);
}

async function resolveUserRole(fbUser: FirebaseUser, storedRole?: UserRole): Promise<UserRole> {
  const email = (fbUser.email ?? '').toLowerCase();
  if (fbUser.emailVerified && email === BOOTSTRAPPED_ADMIN_EMAIL) {
    return 'admin';
  }
  try {
    const adminSnap = await getDoc(doc(db, 'admins', fbUser.uid));
    if (adminSnap.exists()) return 'admin';
  } catch {
    // non-admin read can fail cleanly or return false
  }
  return storedRole ?? 'client';
}

export async function syncFirebaseUserRecord(fbUser: FirebaseUser): Promise<AuthUser> {
  const uid = sanitizeFirestoreId(fbUser.uid, 'usr');
  const userPath = `users/${uid}`;
  const privatePath = `users/${uid}/private/info`;
  const dev = await getDeviceIdentityPayload();
  const deviceId = sanitizeFirestoreId(dev.installationId, 'dev');
  const devicePath = `users/${uid}/devices/${deviceId}`;

  const fallbackName =
    clampStr(fbUser.displayName, MAX_DISPLAY_NAME) ||
    clampStr(fbUser.email?.split('@')[0], MAX_DISPLAY_NAME) ||
    'CABINETORA User';
  const email = clampStr(fbUser.email, MAX_EMAIL) || `${uid}@users.cabinetora.local`;
  const tz =
    clampStr(Intl.DateTimeFormat().resolvedOptions().timeZone, 80) || 'Africa/Johannesburg';

  let existingProfile: Record<string, unknown> | null = null;
  let existingPrivate: Record<string, unknown> | null = null;

  try {
    const [profileSnap, privateSnap] = await Promise.all([
      getDoc(doc(db, 'users', uid)),
      getDoc(doc(db, 'users', uid, 'private', 'info')),
    ]);
    existingProfile = profileSnap.exists() ? (profileSnap.data() as Record<string, unknown>) : null;
    existingPrivate = privateSnap.exists() ? (privateSnap.data() as Record<string, unknown>) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  if (!existingProfile || !existingPrivate) {
    const batch = writeBatch(db);
    if (!existingProfile) {
      batch.set(doc(db, 'users', uid), {
        uid,
        displayName: fallbackName,
        accountType: 'individual',
        role: 'client',
        status: 'active',
        activeDeviceId: deviceId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    if (!existingPrivate) {
      batch.set(doc(db, 'users', uid, 'private', 'info'), {
        uid,
        email,
        phone: '',
        fullName: fallbackName,
        billingTimezone: tz,
        organisationName: fallbackName,
        companyDetails: '',
        companyEmail: email,
        companyPhone: '',
        companyLogoDataUrl: null,
        subscriptionPlan: 'free',
        subscriptionStatus: 'free',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    try {
      await batch.commit();
      const [profileSnap, privateSnap] = await Promise.all([
        getDoc(doc(db, 'users', uid)),
        getDoc(doc(db, 'users', uid, 'private', 'info')),
      ]);
      existingProfile = profileSnap.data() as Record<string, unknown>;
      existingPrivate = privateSnap.data() as Record<string, unknown>;
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, privatePath);
    }
  }

  // Register or refresh active device document in Firestore
  let activeDevice: RegisteredDeviceRecord | null = null;
  try {
    const devRef = doc(db, 'users', uid, 'devices', deviceId);
    const devSnap = await getDoc(devRef);
    if (!devSnap.exists()) {
      await setDoc(devRef, {
        id: deviceId,
        ownerId: uid,
        installationId: clampStr(dev.installationId, 140),
        deviceName: clampStr(dev.deviceName, 140) || 'Web Browser',
        platformLabel: clampStr(dev.platform, 60) || 'web',
        hasHardwareKey: Boolean(dev.publicKeyJwk),
        status: 'active',
        activatedAt: serverTimestamp(),
        lastActiveAt: serverTimestamp(),
      });
    } else {
      const devData = devSnap.data() as Record<string, unknown>;
      if (devData.status !== 'revoked') {
        await updateDoc(devRef, {
          deviceName: clampStr(dev.deviceName, 140) || 'Web Browser',
          platformLabel: clampStr(dev.platform, 60) || 'web',
          hasHardwareKey: Boolean(dev.publicKeyJwk),
          status: 'active',
          lastActiveAt: serverTimestamp(),
        });
      }
    }
    const updatedDevSnap = await getDoc(devRef);
    if (updatedDevSnap.exists()) {
      const d = updatedDevSnap.data() as Record<string, unknown>;
      activeDevice = {
        id: String(d.id),
        userId: uid,
        installationId: String(d.installationId),
        deviceName: String(d.deviceName),
        platformLabel: String(d.platformLabel),
        hasHardwareKey: Boolean(d.hasHardwareKey),
        hasPasskey: false,
        status: d.status === 'revoked' ? 'revoked' : 'active',
        activatedAt: tsToIso(d.activatedAt),
        lastActiveAt: tsToIso(d.lastActiveAt),
      };
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, devicePath);
  }

  const effectiveRole: UserRole =
    (existingProfile?.role as UserRole | undefined) ?? 'client';
  const rawPlan = String(existingPrivate?.subscriptionPlan ?? 'free');
  const subPlan: AuthUser['subscription']['plan'] =
    rawPlan === 'monthly' || rawPlan === 'annual' ? rawPlan : 'free';
  const rawStatus = String(existingPrivate?.subscriptionStatus ?? 'free');
  const subStatus: AuthUser['subscription']['status'] =
    rawStatus === 'active' ||
    rawStatus === 'grace_period' ||
    rawStatus === 'expired'
      ? rawStatus
      : 'trial';

  let projectCount = 0;
  try {
    const q = query(
      collection(db, 'users', uid, 'projects'),
      where('ownerId', '==', uid),
      limit(50),
    );
    const snap = await getDocs(q);
    projectCount = snap.size;
  } catch {
    projectCount = 0;
  }

  return {
    id: uid,
    email: String(existingPrivate?.email ?? email),
    fullName: String(existingPrivate?.fullName ?? fallbackName),
    phone: existingPrivate?.phone ? String(existingPrivate.phone) : '',
    role: effectiveRole,
    accountType:
      existingProfile?.accountType === 'company' ? 'company' : 'individual',
    companyId: null,
    emailVerified: fbUser.emailVerified,
    mfaEnabled: false,
    billingTimezone: String(existingPrivate?.billingTimezone ?? tz),
    status:
      (existingProfile?.status as AuthUser['status']) ?? 'active',
    company: {
      organisationName: String(existingPrivate?.organisationName ?? fallbackName),
      details: String(existingPrivate?.companyDetails ?? ''),
      phone: String(existingPrivate?.companyPhone ?? ''),
      email: String(existingPrivate?.companyEmail ?? email),
      logoDataUrl: existingPrivate?.companyLogoDataUrl
        ? String(existingPrivate.companyLogoDataUrl)
        : null,
    },
    subscription: {
      plan: subPlan,
      status: subStatus,
      freeProjectsUsed: projectCount,
      freeProjectLimit: 1,
      renewedAt: tsToIso(existingPrivate?.createdAt),
      expiresAt: null,
      graceEndsAt: null,
    },
    activeDevice,
    deviceChangesThisMonth: 0,
    freeDeviceChangesRemaining: 1,
    createdAt: tsToIso(existingProfile?.createdAt),
  };
}

export async function firebaseGoogleLogin(): Promise<AuthUser> {
  const result = await signInWithPopup(auth, googleProvider);
  if (!result.user.emailVerified) {
    throw new Error('Your Google account email must be verified to sign in.');
  }
  return syncFirebaseUserRecord(result.user);
}

export async function firebaseLogout(): Promise<void> {
  await signOut(auth);
}

export async function fsListProjects(uid: string): Promise<Project[]> {
  const path = `users/${uid}/projects`;
  try {
    const q = query(
      collection(db, 'users', uid, 'projects'),
      where('ownerId', '==', uid),
      limit(50),
    );
    const snap = await getDocs(q);
    const projects: Project[] = snap.docs.map((docSnap) => {
      const data = docSnap.data() as Record<string, unknown>;
      return normalizeProjectDoorSizing({
        id: String(data.id ?? docSnap.id),
        name: String(data.name ?? 'Untitled Project'),
        clientName: String(data.clientName ?? ''),
        clientPhone: data.clientPhone ? String(data.clientPhone) : undefined,
        clientEmail: data.clientEmail ? String(data.clientEmail) : undefined,
        projectLocation: data.projectLocation ? String(data.projectLocation) : undefined,
        preferredBoardColorId: data.preferredBoardColorId
          ? String(data.preferredBoardColorId)
          : undefined,
        notes: String(data.notes ?? ''),
        updatedAt: tsToIso(data.updatedAt),
        runs: Array.isArray(data.runs) ? (data.runs as Project['runs']) : [],
        activeRunId: String(data.activeRunId ?? ''),
        sheetSettings: data.sheetSettings as Project['sheetSettings'],
        costing: data.costing as Project['costing'],
        hardwareOverrides: data.hardwareOverrides
          ? (data.hardwareOverrides as Project['hardwareOverrides'])
          : undefined,
        doorSizingStandard:
          (data.doorSizingStandard as Project['doorSizingStandard']) ?? 'edge1_side2',
      });
    });
    return projects.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fsSaveProject(uid: string, project: Project): Promise<AuthUser> {
  const projectId = sanitizeFirestoreId(project.id, 'proj');
  const path = `users/${uid}/projects/${projectId}`;
  const docRef = doc(db, 'users', uid, 'projects', projectId);

  const payload = stripUndefinedDeep({
    id: projectId,
    ownerId: uid,
    name: clampStr(project.name || 'Untitled Project', MAX_PROJECT_NAME),
    clientName: clampStr(project.clientName, MAX_CLIENT_NAME),
    clientPhone: project.clientPhone ? clampStr(project.clientPhone, MAX_PHONE) : null,
    clientEmail: project.clientEmail ? clampStr(project.clientEmail, MAX_EMAIL) : null,
    projectLocation: project.projectLocation
      ? clampStr(project.projectLocation, MAX_PROJECT_LOCATION)
      : null,
    preferredBoardColorId: project.preferredBoardColorId
      ? clampStr(project.preferredBoardColorId, 80)
      : null,
    notes: clampStr(project.notes, MAX_NOTES),
    doorSizingStandard: project.doorSizingStandard
      ? clampStr(project.doorSizingStandard, 40)
      : 'edge1_side2',
    activeRunId: clampStr(project.activeRunId || project.runs[0]?.id || 'run_1', 128),
    runs: (project.runs ?? []).slice(0, MAX_RUNS),
    sheetSettings: project.sheetSettings,
    costing: project.costing,
    hardwareOverrides: project.hardwareOverrides ?? null,
  });

  try {
    const existing = await getDoc(docRef);
    if (!existing.exists()) {
      await setDoc(docRef, {
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }

  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('Firebase user session expired.');
  }
  return syncFirebaseUserRecord(fbUser);
}

export async function fsDeleteProject(uid: string, projectId: string): Promise<AuthUser> {
  const safeId = sanitizeFirestoreId(projectId, 'proj');
  const path = `users/${uid}/projects/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'projects', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }
  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('Firebase user session expired.');
  }
  return syncFirebaseUserRecord(fbUser);
}

export async function fsGetPalettes(uid: string): Promise<MelamineColor[] | null> {
  const path = `users/${uid}/palettes/library`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'palettes', 'library'));
    if (!snap.exists()) return null;
    const data = snap.data() as Record<string, unknown>;
    return Array.isArray(data.colors) ? (data.colors as MelamineColor[]) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

export async function fsSavePalettes(uid: string, colors: MelamineColor[]): Promise<void> {
  const path = `users/${uid}/palettes/library`;
  const docRef = doc(db, 'users', uid, 'palettes', 'library');
  const safeColors = stripUndefinedDeep((colors ?? DEFAULT_PG_BISON_COLORS).slice(0, MAX_COLORS));
  try {
    const existing = await getDoc(docRef);
    if (!existing.exists()) {
      await setDoc(docRef, {
        id: 'library',
        ownerId: uid,
        colors: safeColors,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(docRef, {
        colors: safeColors,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function fsUpdateCompanyProfile(
  uid: string,
  patch: Partial<CompanyProfile>,
): Promise<AuthUser> {
  const path = `users/${uid}/private/info`;
  const privateRef = doc(db, 'users', uid, 'private', 'info');
  const updates: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };
  if (patch.organisationName !== undefined) {
    updates.organisationName = clampStr(patch.organisationName, MAX_ORG_NAME);
  }
  if (patch.details !== undefined) {
    updates.companyDetails = clampStr(patch.details, MAX_COMPANY_DETAILS);
  }
  if (patch.phone !== undefined) {
    updates.companyPhone = clampStr(patch.phone, MAX_PHONE);
  }
  if (patch.email !== undefined) {
    updates.companyEmail = clampStr(patch.email, MAX_EMAIL);
  }
  if (patch.logoDataUrl !== undefined) {
    updates.companyLogoDataUrl = patch.logoDataUrl
      ? patch.logoDataUrl.slice(0, MAX_LOGO_DATA_URL)
      : null;
  }

  try {
    await updateDoc(privateRef, updates);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }

  const fbUser = auth.currentUser;
  if (!fbUser) {
    throw new Error('Firebase user session expired.');
  }
  return syncFirebaseUserRecord(fbUser);
}

export async function fsGetDevices(uid: string): Promise<RegisteredDeviceRecord[]> {
  const path = `users/${uid}/devices`;
  try {
    const q = query(
      collection(db, 'users', uid, 'devices'),
      where('ownerId', '==', uid),
      limit(20),
    );
    const snap = await getDocs(q);
    return snap.docs.map((dSnap) => {
      const d = dSnap.data() as Record<string, unknown>;
      return {
        id: String(d.id ?? dSnap.id),
        userId: uid,
        installationId: String(d.installationId ?? ''),
        deviceName: String(d.deviceName ?? 'Device'),
        platformLabel: String(d.platformLabel ?? 'web'),
        hasHardwareKey: Boolean(d.hasHardwareKey),
        hasPasskey: false,
        status: d.status === 'revoked' ? 'revoked' : 'active',
        activatedAt: tsToIso(d.activatedAt),
        lastActiveAt: tsToIso(d.lastActiveAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fsGetNotifications(uid: string): Promise<NotificationRecord[]> {
  const path = `users/${uid}/notifications`;
  try {
    const q = query(
      collection(db, 'users', uid, 'notifications'),
      where('ownerId', '==', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((dSnap) => {
        const d = dSnap.data() as Record<string, unknown>;
        return {
          id: String(d.id ?? dSnap.id),
          userId: uid,
          recipientEmail: auth.currentUser?.email ?? '',
          channel: 'in_app' as const,
          category: String(d.category ?? 'system'),
          subject: String(d.subject ?? ''),
          bodyPreview: String(d.bodyPreview ?? ''),
          read: Boolean(d.read),
          createdAt: tsToIso(d.createdAt),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fsMarkNotificationRead(uid: string, id?: string): Promise<void> {
  const path = `users/${uid}/notifications`;
  try {
    if (id) {
      const safeId = sanitizeFirestoreId(id, 'ntf');
      await updateDoc(doc(db, 'users', uid, 'notifications', safeId), { read: true });
      return;
    }
    const q = query(
      collection(db, 'users', uid, 'notifications'),
      where('ownerId', '==', uid),
      limit(30),
    );
    const snap = await getDocs(q);
    const batch = writeBatch(db);
    let hasUpdates = false;
    snap.docs.forEach((docSnap) => {
      if (!docSnap.data().read) {
        batch.update(docSnap.ref, { read: true });
        hasUpdates = true;
      }
    });
    if (hasUpdates) await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, path);
  }
}

export async function fsGetMyTickets(uid: string): Promise<SupportTicketRecord[]> {
  const path = 'supportTickets';
  try {
    const q = query(
      collection(db, 'supportTickets'),
      where('ownerId', '==', uid),
      limit(20),
    );
    const snap = await getDocs(q);
    const tickets = await Promise.all(
      snap.docs.map(async (tSnap) => {
        const d = tSnap.data() as Record<string, unknown>;
        const msgSnap = await getDocs(
          query(
            collection(db, 'supportTickets', tSnap.id, 'messages'),
            where('ticketId', '==', tSnap.id),
            limit(50),
          ),
        );
        const messages: SupportMessageRecord[] = msgSnap.docs
          .map((mSnap) => {
            const m = mSnap.data() as Record<string, unknown>;
            return {
              id: String(m.id ?? mSnap.id),
              ticketId: tSnap.id,
              senderRole: (m.senderRole as SupportMessageRecord['senderRole']) ?? 'customer',
              senderId: m.ownerId ? String(m.ownerId) : uid,
              senderName: String(m.senderName ?? 'User'),
              body: String(m.body ?? ''),
              isInternalNote: false,
              createdAt: tsToIso(m.createdAt),
            };
          })
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

        const rawTicketStatus = String(d.status ?? 'open');
        const mappedStatus: SupportTicketRecord['status'] =
          rawTicketStatus === 'assigned'
            ? 'Assigned'
            : rawTicketStatus === 'in_progress'
              ? 'In Progress'
              : rawTicketStatus === 'resolved'
                ? 'Resolved'
                : rawTicketStatus === 'closed'
                  ? 'Closed'
                  : 'New';

        return {
          id: String(d.id ?? tSnap.id),
          ticketNumber: String(d.ticketNumber ?? tSnap.id),
          userId: uid,
          userEmail: String(d.ownerEmail ?? ''),
          userName: String(d.ownerName ?? ''),
          companyName: '',
          subscriptionSummary: 'Firebase Cloud Account',
          category: (d.category as SupportCategory) ?? 'general',
          subject: String(d.subject ?? 'Support Request'),
          status: mappedStatus,
          assignedAgentId: null,
          aiEscalated: true,
          escalationReason: String(d.escalationReason ?? ''),
          stepsAttempted: [],
          errorContext: String(d.errorContext ?? ''),
          createdAt: tsToIso(d.createdAt),
          updatedAt: tsToIso(d.updatedAt),
          resolvedAt: null,
          messages,
        };
      }),
    );
    return tickets.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fsCreateSupportTicket(params: {
  uid: string;
  email: string;
  name: string;
  category: SupportCategory;
  subject: string;
  message: string;
  reason?: string;
}): Promise<SupportTicketRecord> {
  const ticketId = `tkt_${Date.now()}`;
  const msgId = `msg_${Date.now()}`;
  const ticketNumber = `CBN-${String(Date.now()).slice(-6)}`;
  const path = `supportTickets/${ticketId}`;
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'supportTickets', ticketId), {
      id: ticketId,
      ticketNumber,
      ownerId: params.uid,
      ownerEmail: clampStr(params.email, MAX_EMAIL),
      ownerName: clampStr(params.name, MAX_DISPLAY_NAME) || 'Customer',
      category: params.category,
      subject: clampStr(params.subject, MAX_SUBJECT) || 'Support Request',
      status: 'open',
      escalationReason: clampStr(params.reason ?? 'Customer support request', 500),
      errorContext: '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'supportTickets', ticketId, 'messages', msgId), {
      id: msgId,
      ticketId,
      ownerId: params.uid,
      senderRole: 'customer',
      senderName: clampStr(params.name, MAX_DISPLAY_NAME) || 'Customer',
      body: clampStr(params.message, MAX_MESSAGE_BODY) || 'Support request',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }

  const tickets = await fsGetMyTickets(params.uid);
  return (
    tickets.find((t) => t.id === ticketId) ?? {
      id: ticketId,
      ticketNumber,
      userId: params.uid,
      userEmail: params.email,
      userName: params.name,
      companyName: '',
      subscriptionSummary: 'Firebase Cloud Account',
      category: params.category,
      subject: params.subject,
      status: 'New',
      assignedAgentId: null,
      aiEscalated: true,
      escalationReason: params.reason ?? '',
      stepsAttempted: [],
      errorContext: '',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      resolvedAt: null,
      messages: [],
    }
  );
}

export async function fsAppendTicketMessage(params: {
  uid: string;
  ticketId: string;
  senderName: string;
  body: string;
}): Promise<void> {
  const safeTicketId = sanitizeFirestoreId(params.ticketId, 'tkt');
  const msgId = `msg_${Date.now()}`;
  const path = `supportTickets/${safeTicketId}/messages/${msgId}`;
  try {
    await setDoc(doc(db, 'supportTickets', safeTicketId, 'messages', msgId), {
      id: msgId,
      ticketId: safeTicketId,
      ownerId: params.uid,
      senderRole: 'customer',
      senderName: clampStr(params.senderName, MAX_DISPLAY_NAME) || 'Customer',
      body: clampStr(params.body, MAX_MESSAGE_BODY),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, path);
  }
}
