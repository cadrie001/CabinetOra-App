import crypto from 'node:crypto';
import { adminDb } from './firebaseAdmin.ts';

/**
 * Canonical Firestore references for CabinetOra.
 *
 * This module only defines document and collection references.
 * It performs no reads or writes by itself.
 */

export const firestoreRefs = {
  // User identity and private account information
  user: (uid: string) =>
    adminDb.collection('users').doc(uid),

  userPrivateInfo: (uid: string) =>
    adminDb.collection('users').doc(uid).collection('private').doc('info'),

  userDevices: (uid: string) =>
    adminDb.collection('users').doc(uid).collection('devices'),

  userDevice: (uid: string, deviceId: string) =>
    adminDb.collection('users').doc(uid).collection('devices').doc(deviceId),

  userProjects: (uid: string) =>
    adminDb.collection('users').doc(uid).collection('projects'),

  userProject: (uid: string, projectId: string) =>
    adminDb.collection('users').doc(uid).collection('projects').doc(projectId),

  userPaletteLibrary: (uid: string) =>
    adminDb.collection('users').doc(uid).collection('palettes').doc('library'),

  userNotifications: (uid: string) =>
    adminDb.collection('users').doc(uid).collection('notifications'),

  // Authentication and security
  userRole: (uid: string) =>
    adminDb.collection('userRoles').doc(uid),

  userRoles: () =>
    adminDb.collection('userRoles'),

  users: () =>
    adminDb.collection('users'),

  // Normalised email address index for transactional uniqueness checks
  emailIndex: (documentId: string) =>
    adminDb.collection('emailIndex').doc(documentId),

  passwordResetToken: (tokenHash: string) =>
    adminDb.collection('passwordResetTokens').doc(tokenHash),

  session: (sessionId: string) =>
    adminDb.collection('sessions').doc(sessionId),

  sessions: () =>
    adminDb.collection('sessions'),

  deviceChangeHistory: () =>
    adminDb.collection('deviceChangeHistory'),

  // Companies and licences
  company: (companyId: string) =>
    adminDb.collection('companies').doc(companyId),

  companies: () =>
    adminDb.collection('companies'),

  companyMembers: (companyId: string) =>
    adminDb.collection('companies').doc(companyId).collection('members'),

  companyMember: (companyId: string, memberId: string) =>
    adminDb.collection('companies').doc(companyId).collection('members').doc(memberId),

  companyLicences: (companyId: string) =>
    adminDb.collection('companies').doc(companyId).collection('licences'),

  companyLicence: (companyId: string, licenceId: string) =>
    adminDb.collection('companies').doc(companyId).collection('licences').doc(licenceId),

  companyInviteToken: (tokenHash: string) =>
    adminDb.collection('companyInviteTokens').doc(tokenHash),

  // Pricing and billing
  pricingConfig: () =>
    adminDb.collection('systemConfig').doc('pricing'),

  payment: (paymentId: string) =>
    adminDb.collection('payments').doc(paymentId),

  payments: () =>
    adminDb.collection('payments'),

  invoice: (invoiceId: string) =>
    adminDb.collection('invoices').doc(invoiceId),

  invoices: () =>
    adminDb.collection('invoices'),

  // Customer support
  supportTicket: (ticketId: string) =>
    adminDb.collection('supportTickets').doc(ticketId),

  supportTickets: () =>
    adminDb.collection('supportTickets'),

  supportMessages: (ticketId: string) =>
    adminDb.collection('supportTickets').doc(ticketId).collection('messages'),

  supportMessage: (ticketId: string, messageId: string) =>
    adminDb.collection('supportTickets').doc(ticketId).collection('messages').doc(messageId),

  supportAgent: (uid: string) =>
    adminDb.collection('supportAgents').doc(uid),

  // Audit and system counters
  securityAuditLogs: () =>
    adminDb.collection('securityAuditLogs'),

  counter: (counterId: string) =>
    adminDb.collection('counters').doc(counterId),
};

/**
 * Generic Firestore document operations.
 * Callers remain responsible for authentication and authorisation.
 */

export async function readDocument<T>(
  reference: FirebaseFirestore.DocumentReference,
): Promise<T | null> {
  const snapshot = await reference.get();
  return snapshot.exists ? (snapshot.data() as T) : null;
}

export async function writeDocument<T extends Record<string, unknown>>(
  reference: FirebaseFirestore.DocumentReference,
  data: T,
  merge = false,
): Promise<void> {
  await reference.set(data, { merge });
}

export async function deleteDocument(
  reference: FirebaseFirestore.DocumentReference,
): Promise<void> {
  await reference.delete();
}

/**
 * Execute related reads and writes atomically.
 */
export async function runFirestoreTransaction<T>(
  operation: (
    transaction: FirebaseFirestore.Transaction,
  ) => Promise<T>,
): Promise<T> {
  return adminDb.runTransaction(operation);
}

/**
 * Generate a sequential number safely under concurrent requests.
 * The returned number is unique within its counter.
 */
export async function nextSequenceNumberInTransaction(
  transaction: FirebaseFirestore.Transaction,
  counterId: string,
): Promise<number> {
  const reference = firestoreRefs.counter(counterId);
  const snapshot = await transaction.get(reference);
  const current = Number(snapshot.data()?.value ?? 0);

  if (!Number.isSafeInteger(current) || current < 0) {
    throw new Error(`Invalid Firestore counter value: ${counterId}`);
  }

  const next = current + 1;

  transaction.set(reference, {
    value: next,
    updatedAt: new Date().toISOString(),
  });

  return next;
}

export async function nextSequenceNumber(
  counterId: string,
): Promise<number> {
  return adminDb.runTransaction((transaction) =>
    nextSequenceNumberInTransaction(transaction, counterId),
  );
}

// -----------------------------------------------------------------------------
// Authentication repository
// -----------------------------------------------------------------------------

import { evaluateSubscriptionState, getMonthKeyInTimezone, sanitizeDevice } from './store.ts';
import type {
  StoredCompany,
  StoredCompanyLicence,
  StoredCompanyMember,
  StoredDevice,
  StoredSession,
  StoredUser,
  StoredUserRoleAssignment,
} from './store.ts';
import type { AuthUser, DeviceChangeRecord, SecurityAuditLogRecord, UserRole } from '../src/types.ts';

type PrivateUserFields = Pick<
  StoredUser,
  | 'verificationCodeHash'
  | 'verificationExpiresAt'
  | 'passwordResetTokenHash'
  | 'passwordResetExpiresAt'
  | 'mfaCodeHash'
  | 'mfaExpiresAt'
  | 'totpSecret'
  | 'totpPendingSecret'
  | 'failedLoginAttempts'
  | 'lockedUntil'
  | 'passwordSalt'
  | 'passwordHash'
>;

type PublicUserDocument = Omit<StoredUser, keyof PrivateUserFields>;

const privateUserFieldNames: (keyof PrivateUserFields)[] = [
  'verificationCodeHash',
  'verificationExpiresAt',
  'passwordResetTokenHash',
  'passwordResetExpiresAt',
  'mfaCodeHash',
  'mfaExpiresAt',
  'totpSecret',
  'totpPendingSecret',
  'failedLoginAttempts',
  'lockedUntil',
  'passwordSalt',
  'passwordHash',
];

export function splitStoredUser(user: StoredUser): {
  publicData: PublicUserDocument;
  privateData: PrivateUserFields;
} {
  const publicData = { ...user } as StoredUser;
  const privateData = {} as PrivateUserFields;

  for (const field of privateUserFieldNames) {
    (privateData as Record<string, unknown>)[field] = publicData[field] === undefined ? null : publicData[field];
    delete (publicData as Partial<StoredUser>)[field];
  }

  return {
    publicData: publicData as PublicUserDocument,
    privateData,
  };
}

export async function getStoredUser(uid: string): Promise<StoredUser | null> {
  const [publicSnapshot, privateSnapshot] = await Promise.all([
    firestoreRefs.user(uid).get(),
    firestoreRefs.userPrivateInfo(uid).get(),
  ]);

  if (!publicSnapshot.exists && !privateSnapshot.exists) return null;

  if (publicSnapshot.exists && publicSnapshot.get('id') !== uid) return null;

  if (!publicSnapshot.exists || !privateSnapshot.exists) {
    throw new Error(`Incomplete Firestore user record for account: ${uid}`);
  }

  return {
    ...(publicSnapshot.data() as PublicUserDocument),
    ...(privateSnapshot.data() as PrivateUserFields),
  } as StoredUser;
}

export function emailIndexDocumentId(email: string): string {
  const normalisedEmail = email.trim().toLowerCase();
  return crypto.createHash('sha256').update(normalisedEmail).digest('hex');
}

export async function createStoredUserWithCompany(params: {
  user: StoredUser;
  roleAssignment: StoredUserRoleAssignment;
  audit: Omit<SecurityAuditLogRecord, 'id' | 'timestamp'>;
  company?: StoredCompany;
  companyMember?: StoredCompanyMember;
  companyLicence?: StoredCompanyLicence;
}): Promise<void> {
  const normalisedEmail = params.user.email.trim().toLowerCase();
  if (!normalisedEmail) throw new Error('INVALID_REGISTRATION_EMAIL');

  const emailRef = firestoreRefs.emailIndex(emailIndexDocumentId(normalisedEmail));
  const userRef = firestoreRefs.user(params.user.id);
  const privateRef = firestoreRefs.userPrivateInfo(params.user.id);
  const roleRef = firestoreRefs.userRole(params.user.id);
  const auditRef = firestoreRefs.securityAuditLogs().doc();

  const { publicData, privateData } = splitStoredUser(params.user);

  await runFirestoreTransaction(async (transaction) => {
    // All reads happen before any writes so Firestore can safely retry.
    const emailSnapshot = await transaction.get(emailRef);

    if (emailSnapshot.exists) {
      throw new Error('EMAIL_ALREADY_REGISTERED');
    }

    transaction.create(userRef, publicData);
    transaction.create(privateRef, privateData);
    transaction.create(emailRef, {
      uid: params.user.id,
      normalisedEmail,
      createdAt: params.user.createdAt,
    });
    transaction.create(roleRef, params.roleAssignment);

    if (params.company) {
      transaction.create(firestoreRefs.company(params.company.id), params.company);
    }

    if (params.companyMember) {
      transaction.create(
        firestoreRefs.companyMember(
          params.companyMember.companyId,
          params.companyMember.id,
        ),
        params.companyMember,
      );
    }

    if (params.companyLicence) {
      transaction.create(
        firestoreRefs.companyLicence(
          params.companyLicence.companyId,
          params.companyLicence.id,
        ),
        params.companyLicence,
      );
    }

    transaction.create(auditRef, {
      ...params.audit,
      id: auditRef.id,
      timestamp: params.user.createdAt,
    });
  });
}


/**
 * Resolves an invitation token to its nested company member and company.
 * The acceptance transaction re-reads and validates both documents before writing.
 */
export async function getStoredCompanyInvitation(tokenHash: string): Promise<{
  member: StoredCompanyMember;
  company: StoredCompany;
} | null> {
  if (!tokenHash) return null;

  const indexed = await firestoreRefs.companyInviteToken(tokenHash).get();
  if (indexed.exists) {
    const companyId = indexed.get('companyId');
    const memberId = indexed.get('memberId');
    if (typeof companyId !== 'string' || typeof memberId !== 'string') return null;
    const [member,company] = await Promise.all([
      firestoreRefs.companyMember(companyId,memberId).get(),
      firestoreRefs.company(companyId).get(),
    ]);
    if (!member.exists || !company.exists || member.get('inviteTokenHash') !== tokenHash) return null;
    return { member: member.data() as StoredCompanyMember, company: company.data() as StoredCompany };
  }

  // Backwards-compatible lookup for unindexed pre-existing invitations.
  // A scan of company-local indexes avoids requiring a new collection-group index.
  const companies = await firestoreRefs.companies().get();
  const matches: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  for (const company of companies.docs) {
    const candidates = await firestoreRefs.companyMembers(company.id)
      .where('inviteTokenHash','==',tokenHash).limit(2).get();
    matches.push(...candidates.docs);
    if (matches.length > 1) return null;
  }
  if (matches.length !== 1) return null;
  const memberSnapshot = matches[0];
  const companyId = memberSnapshot.ref.parent.parent?.id;
  const company = companies.docs.find(doc => doc.id === companyId);
  return company ? {member:memberSnapshot.data() as StoredCompanyMember,company:company.data() as StoredCompany} : null;
}

/**
 * Accepts a company invitation atomically. The member and reserved licence
 * are revalidated inside the transaction to prevent stale or reused invites.
 */
export async function acceptStoredCompanyInvitation(params: {
  companyId: string;
  memberId: string;
  tokenHash: string;
  user: StoredUser;
  roleAssignment: StoredUserRoleAssignment;
  device: StoredDevice;
  deviceChange: DeviceChangeRecord;
  session: StoredSession;
  audit: Omit<SecurityAuditLogRecord, 'id' | 'timestamp'>;
}): Promise<{ companyName: string }> {
  const { user, roleAssignment, device, deviceChange, session } = params;
  const normalisedEmail = user.email.trim().toLowerCase();

  if (!normalisedEmail || !params.tokenHash) {
    throw new Error('INVALID_INVITATION_ACCEPTANCE');
  }
  if (
    user.companyId !== params.companyId ||
    roleAssignment.userId !== user.id ||
    session.userId !== user.id ||
    device.userId !== user.id ||
    deviceChange.userId !== user.id ||
    deviceChange.newDeviceId !== device.id
  ) {
    throw new Error('INVITATION_ACCEPTANCE_USER_MISMATCH');
  }
  if (
    roleAssignment.role !== user.role ||
    session.role !== user.role ||
    !device.installationId
  ) {
    throw new Error('INVITATION_ACCEPTANCE_DEVICE_OR_ROLE_INVALID');
  }

  const memberRef = firestoreRefs.companyMember(params.companyId, params.memberId);
  const companyRef = firestoreRefs.company(params.companyId);
  const emailRef = firestoreRefs.emailIndex(emailIndexDocumentId(normalisedEmail));
  const userRef = firestoreRefs.user(user.id);
  const privateRef = firestoreRefs.userPrivateInfo(user.id);
  const roleRef = firestoreRefs.userRole(user.id);
  const deviceRef = firestoreRefs.userDevice(user.id, device.id);
  const sessionRef = firestoreRefs.session(session.id);
  const historyRef = firestoreRefs.deviceChangeHistory().doc(deviceChange.id);
  const auditRef = firestoreRefs.securityAuditLogs().doc();
  const licenceQuery = firestoreRefs.companyLicences(params.companyId)
    .where('assignedMemberId', '==', params.memberId)
    .limit(2);
  const welcomeInAppRef = firestoreRefs.userNotifications(user.id).doc();
  const welcomeEmailRef = firestoreRefs.userNotifications(user.id).doc();

  const { publicData, privateData } = splitStoredUser({
    ...user,
    email: normalisedEmail,
  });

  return runFirestoreTransaction(async (transaction) => {
    const [
      memberSnapshot,
      companySnapshot,
      emailSnapshot,
      licenceSnapshots,
      pricingSnapshot,
    ] = await Promise.all([
      transaction.get(memberRef),
      transaction.get(companyRef),
      transaction.get(emailRef),
      transaction.get(licenceQuery),
      transaction.get(firestoreRefs.pricingConfig()),
    ]);

    if (!memberSnapshot.exists) throw new Error('INVITATION_NOT_FOUND');
    if (!companySnapshot.exists) throw new Error('INVITATION_COMPANY_NOT_FOUND');

    const member = memberSnapshot.data() as StoredCompanyMember;
    const company = companySnapshot.data() as StoredCompany;

    if (
      member.status !== 'invited' ||
      member.inviteTokenHash !== params.tokenHash ||
      member.userId !== null ||
      member.companyId !== params.companyId ||
      member.id !== params.memberId
    ) {
      throw new Error('INVITATION_INVALID_OR_ALREADY_USED');
    }

    if (member.email.trim().toLowerCase() !== normalisedEmail) {
      throw new Error('INVITATION_EMAIL_MISMATCH');
    }

    const expectedRole: UserRole =
      member.companyRole === 'company_admin' ? 'company_admin' : 'client';

    if (user.role !== expectedRole || user.accountType !== 'company') {
      throw new Error('INVITATION_ROLE_MISMATCH');
    }

    if (emailSnapshot.exists) {
      throw new Error('EMAIL_ALREADY_REGISTERED');
    }

    const reservedLicences = licenceSnapshots.docs;
    if (reservedLicences.length !== 1) {
      throw new Error('INVITATION_LICENCE_NOT_RESERVED');
    }

    const licenceSnapshot = reservedLicences[0];
    const licence = licenceSnapshot.data() as StoredCompanyLicence;

    if (
      licence.companyId !== params.companyId ||
      licence.assignedMemberId !== params.memberId ||
      licence.assignedUserId !== null ||
      licence.status !== 'assigned'
    ) {
      throw new Error('INVITATION_LICENCE_NOT_RESERVED');
    }

    const subState = evaluateSubscriptionState(company.subscription, Number(pricingSnapshot.get('gracePeriodDays') ?? 7), 0);
    if (subState.status === 'expired' || subState.status === 'cancelled' ||
        licence.seatNumber > company.seatLimit || licence.seatNumber < 1) {
      throw new Error('INVITATION_LICENCE_NOT_RESERVED');
    }

    const now = session.createdAt;
    const companyName = company.name;

    transaction.create(userRef, {
      ...publicData,
      company: {...publicData.company, organisationName: company.name},
      subscription: company.subscription,
    });
    transaction.create(privateRef, privateData);
    transaction.create(emailRef, {
      uid: user.id,
      normalisedEmail,
      createdAt: user.createdAt,
    });
    transaction.create(roleRef, roleAssignment);
    transaction.delete(firestoreRefs.companyInviteToken(params.tokenHash));
    transaction.create(deviceRef, device);
    transaction.create(sessionRef, session);
    transaction.create(historyRef, {
      ...deviceChange,
      currency: pricingSnapshot.get('currency') || deviceChange.currency || 'ZAR',
    });

    transaction.update(memberRef, {
      userId: user.id,
      fullName: user.fullName,
      status: 'active',
      inviteTokenHash: null,
      joinedAt: now,
      lastLoginAt: now,
    });

    transaction.update(licenceSnapshot.ref, {
      assignedUserId: user.id,
      status: 'assigned',
    });

    transaction.create(welcomeInAppRef, {
      id: welcomeInAppRef.id,
      userId: user.id,
      recipientEmail: normalisedEmail,
      channel: 'in_app',
      category: 'welcome',
      subject: `Welcome to ${companyName} on CABINETORA`,
      bodyPreview: `Your company employee account (${normalisedEmail}) is active on device "${device.deviceName}".`,
      read: false,
      createdAt: now,
    });

    transaction.create(welcomeEmailRef, {
      id: welcomeEmailRef.id,
      userId: user.id,
      recipientEmail: normalisedEmail,
      channel: 'email',
      category: 'welcome',
      subject: `Welcome to ${companyName} on CABINETORA`,
      bodyPreview: `Your company employee account (${normalisedEmail}) is active on device "${device.deviceName}".`,
      read: true,
      createdAt: now,
    });

    transaction.create(auditRef, {
      ...params.audit,
      id: auditRef.id,
      timestamp: now,
    });

    return { companyName };
  });
}


/**
 * Atomically claims the first administrator account.
 * User credentials remain in the private document; the public document
 * contains only the fields returned by splitStoredUser().
 */
export async function createStoredBootstrapAdmin(params: {
  user: StoredUser;
  roleAssignment: StoredUserRoleAssignment;
  device: StoredDevice | null;
  deviceChange: DeviceChangeRecord | null;
  session: StoredSession;
  audit: Omit<SecurityAuditLogRecord, 'id' | 'timestamp'>;
}): Promise<void> {
  const { user, roleAssignment, device, deviceChange, session } = params;
  const normalisedEmail = user.email.trim().toLowerCase();

  if (!normalisedEmail) throw new Error('INVALID_REGISTRATION_EMAIL');
  if (user.role !== 'admin' || roleAssignment.role !== 'admin' || session.role !== 'admin') {
    throw new Error('BOOTSTRAP_ROLE_MUST_BE_ADMIN');
  }
  if (session.userId !== user.id || roleAssignment.userId !== user.id) {
    throw new Error('BOOTSTRAP_USER_ID_MISMATCH');
  }
  if (device && (device.userId !== user.id || !device.installationId)) {
    throw new Error('BOOTSTRAP_DEVICE_INVALID');
  }
  if (deviceChange && (!device || deviceChange.userId !== user.id ||
      deviceChange.newDeviceId !== device.id)) {
    throw new Error('BOOTSTRAP_DEVICE_HISTORY_INVALID');
  }

  const emailRef = firestoreRefs.emailIndex(emailIndexDocumentId(normalisedEmail));
  const userRef = firestoreRefs.user(user.id);
  const privateRef = firestoreRefs.userPrivateInfo(user.id);
  const roleRef = firestoreRefs.userRole(user.id);
  const sessionRef = firestoreRefs.session(session.id);
  const auditRef = firestoreRefs.securityAuditLogs().doc();
  const pricingRef = firestoreRefs.pricingConfig();
  const deviceRef = device ? firestoreRefs.userDevice(user.id, device.id) : null;
  const deviceHistoryRef = deviceChange
    ? firestoreRefs.deviceChangeHistory().doc(deviceChange.id)
    : null;

  const { publicData, privateData } = splitStoredUser({
    ...user,
    email: normalisedEmail,
  });

  await runFirestoreTransaction(async (transaction) => {
    // Read every document/query before performing any writes.
    const bootstrapGuard = firestoreRefs.counter('administratorBootstrap');
    const [adminRoles, adminUsers, emailSnapshot, pricingSnapshot, guardSnapshot] = await Promise.all([
      transaction.get(firestoreRefs.userRoles().where('role', '==', 'admin').limit(1)),
      transaction.get(firestoreRefs.users().where('role', '==', 'admin')),
      transaction.get(emailRef),
      transaction.get(pricingRef),
      transaction.get(bootstrapGuard),
    ]);

    if (guardSnapshot.exists || !adminRoles.empty || adminUsers.docs.some(doc => doc.get('id') === doc.id)) {
      throw new Error('ADMINISTRATOR_ALREADY_CONFIGURED');
    }
    if (emailSnapshot.exists) {
      throw new Error('EMAIL_ALREADY_REGISTERED');
    }

    if (deviceHistoryRef) {
      const existingHistory = await transaction.get(deviceHistoryRef);
      if (existingHistory.exists) throw new Error('BOOTSTRAP_DEVICE_HISTORY_EXISTS');
    }

    transaction.create(userRef, publicData);
    transaction.create(privateRef, privateData);
    transaction.create(emailRef, {
      uid: user.id,
      normalisedEmail,
      createdAt: user.createdAt,
    });
    transaction.create(roleRef, roleAssignment);
    transaction.create(sessionRef, session);
    transaction.create(bootstrapGuard, {uid:user.id,createdAt:user.createdAt});

    if (device && deviceRef) {
      transaction.create(deviceRef, device);
    }
    if (deviceChange && deviceHistoryRef) {
      transaction.create(deviceHistoryRef, {
        ...deviceChange,
        currency: pricingSnapshot.get('currency') || deviceChange.currency || 'ZAR',
      });
    }

    transaction.create(auditRef, {
      ...params.audit,
      id: auditRef.id,
      timestamp: session.createdAt,
    });
  });
}

export async function getStoredUserByEmail(email: string): Promise<StoredUser | null> {
  const normalisedEmail = email.trim().toLowerCase();
  if (!normalisedEmail) return null;

  const indexSnapshot = await firestoreRefs.emailIndex(emailIndexDocumentId(normalisedEmail)).get();
  if (!indexSnapshot.exists) return null;

  const uid = indexSnapshot.get('uid');
  if (typeof uid !== 'string' || !uid) return null;

  return getStoredUser(uid);
}

export async function rotateStoredVerificationCode(
  uid: string,
  codeHash: string,
  expiresAt: string,
): Promise<'updated' | 'already_verified' | 'not_found'> {
  const userRef = firestoreRefs.user(uid);
  const privateRef = firestoreRefs.userPrivateInfo(uid);

  return runFirestoreTransaction(async (transaction) => {
    const [userSnapshot, privateSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(privateRef),
    ]);

    if (!userSnapshot.exists || !privateSnapshot.exists) {
      if (userSnapshot.exists !== privateSnapshot.exists) {
        throw new Error(`Incomplete Firestore user record for account: ${uid}`);
      }
      return 'not_found';
    }

    const user = userSnapshot.data() as PublicUserDocument;
    if (user.emailVerified || user.status === 'active') {
      return 'already_verified';
    }

    transaction.update(privateRef, {
      verificationCodeHash: codeHash,
      verificationExpiresAt: expiresAt,
    });

    return 'updated';
  });
}

export async function verifyStoredUserEmail(
  uid: string,
  expectedCodeHash: string,
  now: string,
  resetTokenHash: string,
  resetTokenExpiresAt: string,
  audit: Omit<SecurityAuditLogRecord, 'id' | 'timestamp'>,
): Promise<'activated' | 'already_verified' | 'not_found' | 'invalid_code'> {
  const userRef = firestoreRefs.user(uid);
  const privateRef = firestoreRefs.userPrivateInfo(uid);
  const resetTokenRef = firestoreRefs.passwordResetToken(resetTokenHash);
  const auditRef = firestoreRefs.securityAuditLogs().doc();

  return runFirestoreTransaction(async (transaction) => {
    const [userSnapshot, privateSnapshot, resetTokenSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(privateRef),
      transaction.get(resetTokenRef),
    ]);

    if (!userSnapshot.exists || !privateSnapshot.exists) {
      if (userSnapshot.exists !== privateSnapshot.exists) {
        throw new Error(`Incomplete Firestore user record for account: ${uid}`);
      }
      return 'not_found';
    }

    const user = userSnapshot.data() as PublicUserDocument;
    const privateInfo = privateSnapshot.data() as PrivateUserFields;

    if (user.emailVerified && user.status === 'active') {
      return 'already_verified';
    }

    const expiresAt = privateInfo.verificationExpiresAt
      ? new Date(privateInfo.verificationExpiresAt).getTime()
      : 0;

    if (
      !privateInfo.verificationCodeHash ||
      privateInfo.verificationCodeHash !== expectedCodeHash ||
      !Number.isFinite(expiresAt) ||
      new Date(now).getTime() > expiresAt
    ) {
      return 'invalid_code';
    }

    transaction.update(userRef, {
      emailVerified: true,
      status: 'active',
    });

    if (resetTokenSnapshot.exists) {
      throw new Error('Password reset token collision; generate a new token.');
    }

    transaction.update(privateRef, {
      verificationCodeHash: null,
      verificationExpiresAt: null,
      passwordResetTokenHash: resetTokenHash,
      passwordResetExpiresAt: resetTokenExpiresAt,
    });

    transaction.create(resetTokenRef, {
      userId: uid,
      tokenHash: resetTokenHash,
      expiresAt: resetTokenExpiresAt,
      createdAt: now,
    });

    transaction.create(auditRef, {
      ...audit,
      id: auditRef.id,
      timestamp: now,
    });

    return 'activated';
  });
}

export async function getStoredUserRole(
  uid: string,
  fallbackRole: UserRole,
): Promise<UserRole> {
  const snapshot = await firestoreRefs.userRole(uid).get();
  if (!snapshot.exists) return fallbackRole;

  const role = snapshot.get('role');
  const allowedRoles: UserRole[] = [
    'client',
    'company_admin',
    'admin',
    'support_staff',
  ];

  return allowedRoles.includes(role) ? role : fallbackRole;
}

export async function getActiveStoredDevice(
  uid: string,
  role?: UserRole,
): Promise<StoredDevice | null> {
  const snapshot = await firestoreRefs.userDevices(uid)
    .where('status', '==', 'active')
    .limit(2)
    .get();

  if (snapshot.empty) return null;

  if (snapshot.size > 1 && role !== 'admin') {
    throw new Error(`Account ${uid} has multiple active registered devices.`);
  }

  return snapshot.docs[0].data() as StoredDevice;
}

// A privileged session is bound to its own active device, not an arbitrary device.
export async function getStoredActiveDeviceById(uid: string, deviceId: string): Promise<StoredDevice | null> {
  if (!deviceId || deviceId.includes('/') || deviceId === '.' || deviceId === '..') return null;
  const snapshot = await firestoreRefs.userDevice(uid, deviceId).get();
  if (!snapshot.exists) return null;
  const device = snapshot.data() as StoredDevice;
  return device.id === deviceId && device.userId === uid && device.status === 'active'
    ? device : null;
}

export async function getStoredSession(
  sessionId: string,
): Promise<StoredSession | null> {
  const snapshot = await firestoreRefs.session(sessionId).get();
  return snapshot.exists ? snapshot.data() as StoredSession : null;
}

export async function revokeStoredSessionWithAudit(
  sessionId: string,
  reason: string,
  audit: Omit<SecurityAuditLogRecord, 'id' | 'timestamp'>,
): Promise<boolean> {
  return adminDb.runTransaction(async (transaction) => {
    const sessionRef = firestoreRefs.session(sessionId);
    const sessionSnapshot = await transaction.get(sessionRef);

    if (!sessionSnapshot.exists) return false;

    const session = sessionSnapshot.data() as StoredSession;
    if (!session.active) return false;

    const now = new Date().toISOString();

    transaction.update(sessionRef, {
      active: false,
      revokedReason: reason,
    });

    const auditRef = firestoreRefs.securityAuditLogs().doc();
    transaction.create(auditRef, {
      ...audit,
      id: auditRef.id,
      timestamp: now,
    });

    return true;
  });
}

// -----------------------------------------------------------------------------
// Firestore notifications
// -----------------------------------------------------------------------------

export async function createFirestoreNotification(params: {
  userId: string;
  recipientEmail: string;
  category: string;
  subject: string;
  bodyPreview: string;
  channels?: ('email' | 'in_app')[];
}): Promise<void> {
  const channels = params.channels ?? ['email', 'in_app'];
  const now = new Date().toISOString();
  const batch = adminDb.batch();

  for (const channel of channels) {
    const reference = firestoreRefs.userNotifications(params.userId).doc();

    batch.create(reference, {
      id: reference.id,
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

  await batch.commit();
}


// -----------------------------------------------------------------------------
// Firestore password reset
// -----------------------------------------------------------------------------

export async function createStoredPasswordResetToken(
  uid: string,
  tokenHash: string,
  expiresAt: string,
): Promise<boolean> {
  const userRef = firestoreRefs.user(uid);
  const privateRef = firestoreRefs.userPrivateInfo(uid);
  const tokenRef = firestoreRefs.passwordResetToken(tokenHash);

  return runFirestoreTransaction(async (transaction) => {
    const [userSnapshot, privateSnapshot, newTokenSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(privateRef),
      transaction.get(tokenRef),
    ]);

    if (!userSnapshot.exists || !privateSnapshot.exists) {
      if (userSnapshot.exists !== privateSnapshot.exists) {
        throw new Error(`Incomplete Firestore user record for account: ${uid}`);
      }
      return false;
    }

    if (newTokenSnapshot.exists) return false;

    const privateInfo = privateSnapshot.data() as PrivateUserFields;
    const oldTokenHash = privateInfo.passwordResetTokenHash;
    const oldTokenRef = oldTokenHash
      ? firestoreRefs.passwordResetToken(oldTokenHash)
      : null;

    if (oldTokenRef) {
      await transaction.get(oldTokenRef);
    }

    if (oldTokenRef && oldTokenHash !== tokenHash) {
      transaction.delete(oldTokenRef);
    }

    transaction.set(tokenRef, {
      userId: uid,
      tokenHash,
      expiresAt,
      createdAt: new Date().toISOString(),
    });

    transaction.update(privateRef, {
      passwordResetTokenHash: tokenHash,
      passwordResetExpiresAt: expiresAt,
    });

    return true;
  });
}

export async function completeStoredPasswordReset(
  tokenHash: string,
  passwordSalt: string,
  passwordHash: string,
  now: string,
  audit: Omit<SecurityAuditLogRecord, 'id' | 'timestamp'>,
): Promise<'completed' | 'invalid_token' | 'too_many_sessions'> {
  const tokenRef = firestoreRefs.passwordResetToken(tokenHash);
  const tokenSnapshot = await tokenRef.get();

  if (!tokenSnapshot.exists) return 'invalid_token';

  const tokenData = tokenSnapshot.data() as {
    userId: string;
    tokenHash: string;
    expiresAt: string;
  };
  const uid = tokenData.userId;

  if (!uid) return 'invalid_token';

  const userRef = firestoreRefs.user(uid);
  const privateRef = firestoreRefs.userPrivateInfo(uid);
  const sessionsQuery = firestoreRefs.sessions()
    .where('userId', '==', uid)
    .where('active', '==', true)
    .limit(451);
  const auditRef = firestoreRefs.securityAuditLogs().doc();

  return runFirestoreTransaction(async (transaction) => {
    const [currentToken, userSnapshot, privateSnapshot, sessionsSnapshot] =
      await Promise.all([
        transaction.get(tokenRef),
        transaction.get(userRef),
        transaction.get(privateRef),
        transaction.get(sessionsQuery),
      ]);

    if (
      !currentToken.exists ||
      !userSnapshot.exists ||
      !privateSnapshot.exists
    ) {
      return 'invalid_token';
    }

    const currentTokenData = currentToken.data() as {
      userId: string;
      tokenHash: string;
      expiresAt: string;
    };
    const privateInfo = privateSnapshot.data() as PrivateUserFields;
    const expiresAt = new Date(currentTokenData.expiresAt).getTime();
    const nowTime = new Date(now).getTime();

    if (
      currentTokenData.userId !== uid ||
      currentTokenData.tokenHash !== tokenHash ||
      privateInfo.passwordResetTokenHash !== tokenHash ||
      privateInfo.passwordResetExpiresAt !== currentTokenData.expiresAt ||
      !Number.isFinite(expiresAt) ||
      !Number.isFinite(nowTime) ||
      nowTime >= expiresAt
    ) {
      return 'invalid_token';
    }

    if (sessionsSnapshot.size > 450) {
      return 'too_many_sessions';
    }

    transaction.update(privateRef, {
      passwordSalt,
      passwordHash,
      passwordResetTokenHash: null,
      passwordResetExpiresAt: null,
    });

    for (const sessionDocument of sessionsSnapshot.docs) {
      transaction.update(sessionDocument.ref, {
        active: false,
        revokedReason: 'password_reset',
      });
    }

    transaction.delete(tokenRef);

    transaction.create(auditRef, {
      ...audit,
      id: auditRef.id,
      timestamp: now,
    });

    return 'completed';
  });
}

/**
 * Register the first authorised device and replace previous active sessions.
 * All security-sensitive reads and writes are performed in one transaction.
 */
export async function registerStoredDevice(params: {
  uid: string;
  role: UserRole;
  device: StoredDevice;
  session: StoredSession;
  googleIdentityKey?: string;
  // Internal-only proof: supplied exclusively after password and MFA verification.
  verifiedAdminLogin?: { passwordHash: string };
}): Promise<{ status: 'registered' | 'existing_device' | 'device_mismatch'; device: StoredDevice }> {
  return runFirestoreTransaction(async (transaction) => {
    const userRef = firestoreRefs.user(params.uid);
    const privateRef = firestoreRefs.userPrivateInfo(params.uid);
    const roleRef = firestoreRefs.userRole(params.uid);
    const adminMultiDevice = params.role === 'admin';
    const activeDevices = firestoreRefs.userDevices(params.uid).where('status', '==', 'active');
    const activeSessions = firestoreRefs.sessions()
      .where('userId', '==', params.uid).where('active', '==', true);
    // The administrator queries are scoped to this installation only.
    const activeDevicesQuery = (adminMultiDevice
      ? activeDevices.where('installationId', '==', params.device.installationId)
      : activeDevices).limit(2);
    const activeSessionsQuery = (adminMultiDevice
      ? activeSessions.where('installationId', '==', params.device.installationId)
      : activeSessions).limit(451);
    const pricingRef = firestoreRefs.pricingConfig();

    const [
      userSnapshot,
      privateSnapshot,
      roleSnapshot,
      devicesSnapshot,
      sessionsSnapshot,
      pricingSnapshot,
    ] = await Promise.all([
      transaction.get(userRef),
      transaction.get(privateRef),
      transaction.get(roleRef),
      transaction.get(activeDevicesQuery),
      transaction.get(activeSessionsQuery),
      transaction.get(pricingRef),
    ]);

    if (!userSnapshot.exists || !privateSnapshot.exists) {
      throw new Error('DEVICE_REGISTRATION_USER_NOT_FOUND');
    }

    const user = userSnapshot.data()!;
    if (user.emailVerified !== true || user.status !== 'active') {
      throw new Error('DEVICE_REGISTRATION_ACCOUNT_NOT_ELIGIBLE');
    }
    if ((roleSnapshot.exists ? roleSnapshot.get('role') : user.role) !== params.role) {
      throw new Error('DEVICE_REGISTRATION_ROLE_CHANGED');
    }
    if (adminMultiDevice && (!params.verifiedAdminLogin ||
        !params.verifiedAdminLogin.passwordHash ||
        privateSnapshot.get('passwordHash') !== params.verifiedAdminLogin.passwordHash ||
        params.googleIdentityKey)) {
      throw new Error('ADMIN_PASSWORD_AND_MFA_REQUIRED');
    }
    if (params.device.userId !== params.uid || !params.device.installationId ||
        params.device.status !== 'active' || params.session.userId !== params.uid ||
        params.session.role !== params.role || params.session.installationId !== params.device.installationId ||
        !params.session.active) {
      throw new Error('DEVICE_REGISTRATION_INVALID_SESSION');
    }
    if (params.googleIdentityKey && (params.role === 'admin' || user.mfaEnabled || user.totpEnabled ||
        userSnapshot.get('googleIdentityKey') !== params.googleIdentityKey)) {
      throw new Error('GOOGLE_ACCOUNT_SECURITY_CHANGED');
    }
    if (user.companyId) {
      const memberships = await transaction.get(firestoreRefs.companyMembers(user.companyId).where('userId','==',params.uid).limit(2));
      if (memberships.size !== 1 || memberships.docs[0].get('status') !== 'active') {
        throw new Error('DEVICE_REGISTRATION_COMPANY_ACCESS_INACTIVE');
      }
    }

    if (devicesSnapshot.size > 1) {
      throw new Error('MULTIPLE_ACTIVE_DEVICES_REQUIRE_SUPPORT');
    }

    if (sessionsSnapshot.size > 450) {
      throw new Error('TOO_MANY_ACTIVE_SESSIONS');
    }

    const now = new Date().toISOString();
    const existing = devicesSnapshot.empty
      ? null
      : devicesSnapshot.docs[0].data() as StoredDevice;

    const auditRef = firestoreRefs.securityAuditLogs().doc();

    if (existing && existing.installationId !== params.device.installationId) {
      transaction.create(auditRef, {
        id: auditRef.id,
        timestamp: now,
        actorUserId: params.uid,
        actorEmail: user.email,
        actorRole: params.role,
        eventType: 'UNAUTHORISED_DEVICE_REGISTRATION_BLOCKED',
        severity: 'warning',
        summary: 'Blocked attempt to register a second device without transfer process',
        details: `Existing: ${existing.deviceName}; Attempted: ${params.device.deviceName} (${params.device.installationId})`,
      });

      for (const channel of ['email', 'in_app'] as const) {
        const notificationRef = firestoreRefs.userNotifications(params.uid).doc();
        transaction.create(notificationRef, {
          id: notificationRef.id,
          userId: params.uid,
          recipientEmail: user.email,
          channel,
          category: 'security_alert',
          subject: 'Security Alert: New device registration blocked',
          bodyPreview: `An attempt to register "${params.device.deviceName}" was blocked because your account already has an active registered device.`,
          read: channel === 'email',
          createdAt: now,
        });
      }

      return { status: 'device_mismatch', device: existing };
    }

    if (existing && (existing.userId !== params.uid || existing.status !== 'active' ||
        existing.id !== devicesSnapshot.docs[0].id)) {
      throw new Error('INVALID_REGISTERED_DEVICE');
    }
    const activeDevice = existing ?? params.device;

    if (!existing) {
      if (!pricingSnapshot.exists || typeof pricingSnapshot.get('currency') !== 'string') {
        throw new Error('FIRESTORE_PRICING_CONFIG_MISSING_OR_INVALID');
      }

      const deviceRef = firestoreRefs.userDevice(params.uid, activeDevice.id);
      const historyRef = firestoreRefs.deviceChangeHistory().doc();

      transaction.create(deviceRef, activeDevice);
      transaction.create(historyRef, {
        id: historyRef.id,
        userId: params.uid,
        previousDeviceId: null,
        previousDeviceName: 'None',
        newDeviceId: activeDevice.id,
        newDeviceName: activeDevice.deviceName,
        changeDate: now,
        billingMonthKey: getMonthKeyInTimezone(user.billingTimezone || 'UTC'),
        reason: 'initial_registration',
        isFree: true,
        feePaid: 0,
        currency: pricingSnapshot.get('currency'),
        paymentReference: null,
        adminOverrideByUserId: null,
      });

      for (const channel of ['email', 'in_app'] as const) {
        const notificationRef = firestoreRefs.userNotifications(params.uid).doc();
        transaction.create(notificationRef, {
          id: notificationRef.id,
          userId: params.uid,
          recipientEmail: user.email,
          channel,
          category: 'security_alert',
          subject: 'Device registered on your CABINETORA account',
          bodyPreview: `Device "${activeDevice.deviceName}" (${activeDevice.platformLabel}) was registered as ${adminMultiDevice ? 'an authorised administrator device' : 'your single authorised device'} on ${new Date(now).toUTCString()}.`,
          read: channel === 'email',
          createdAt: now,
        });
      }

      transaction.create(auditRef, {
        id: auditRef.id,
        timestamp: now,
        actorUserId: params.uid,
        actorEmail: user.email,
        actorRole: params.role,
        eventType: 'DEVICE_REGISTERED',
        severity: 'info',
        summary: adminMultiDevice ? 'Administrator device registered after MFA' : 'Primary device registered for account',
        details: `${activeDevice.deviceName} (${activeDevice.installationId})`,
      });
    } else {
      transaction.update(
        firestoreRefs.userDevice(params.uid, existing.id),
        { lastActiveAt: now },
      );
      activeDevice.lastActiveAt = now;
      if (adminMultiDevice) {
        transaction.create(auditRef, {
          id: auditRef.id, timestamp: now,
          actorUserId: params.uid, actorEmail: user.email, actorRole: 'admin',
          eventType: 'ADMIN_LOGIN_SUCCESS', severity: 'info',
          summary: 'Administrator signed in on an authorised device after MFA',
          details: activeDevice.deviceName,
        });
      }
    }

    for (const sessionDoc of sessionsSnapshot.docs) {
      transaction.update(sessionDoc.ref, {
        active: false,
        revokedReason: 'replaced_by_new_login',
      });
    }

    transaction.create(firestoreRefs.session(params.session.id), { ...params.session, deviceId: activeDevice.id, installationId: activeDevice.installationId });
    transaction.update(userRef, { lastLoginAt: now });

    return {
      status: existing ? 'existing_device' : 'registered',
      device: activeDevice,
    };
  });
}


export async function buildStoredPublicUser(
  user: StoredUser,
  currentDeviceId?: string,
): Promise<AuthUser> {
  const uid = user.id;
  const monthKey = getMonthKeyInTimezone(user.billingTimezone || 'UTC');

  const role = await getStoredUserRole(uid, user.role);
  const [
    device,
    projectSnapshot,
    companySnapshot,
    pricingSnapshot,
    historySnapshot,
  ] = await Promise.all([
    role === 'admin' && currentDeviceId
      ? getStoredActiveDeviceById(uid, currentDeviceId)
      : getActiveStoredDevice(uid, role),
    firestoreRefs.userProjects(uid).get(),
    user.companyId
      ? firestoreRefs.company(user.companyId).get()
      : Promise.resolve(null),
    firestoreRefs.pricingConfig().get(),
    firestoreRefs.deviceChangeHistory()
      .where('userId', '==', uid)
      .get(),
  ]);

  const companyData = companySnapshot?.exists
    ? companySnapshot.data()
    : undefined;
  const subscriptionSource = companyData?.subscription ?? user.subscription;
  const gracePeriodDays =
    typeof pricingSnapshot.get('gracePeriodDays') === 'number'
      ? pricingSnapshot.get('gracePeriodDays')
      : 0;

  const qualifyingChanges = historySnapshot.docs
    .map((doc) => doc.data())
    .filter((entry) =>
      entry.billingMonthKey === monthKey &&
      !entry.adminOverrideByUserId &&
      entry.reason !== 'initial_registration',
    );

  const freeChangeAlreadyUsed = qualifyingChanges.some(
    (entry) => entry.isFree === true,
  );

  return {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    role,
    accountType: user.accountType,
    companyId: user.companyId,
    emailVerified: user.emailVerified,
    mfaEnabled: user.mfaEnabled,
    totpEnabled: Boolean(user.totpEnabled && user.totpSecret),
    billingTimezone: user.billingTimezone || 'UTC',
    status: user.status,
    company: user.company,
    subscription: evaluateSubscriptionState(
      subscriptionSource,
      gracePeriodDays,
      projectSnapshot.size,
    ),
    activeDevice: device ? sanitizeDevice(device) : null,
    deviceChangesThisMonth: qualifyingChanges.length,
    freeDeviceChangesRemaining: freeChangeAlreadyUsed ? 0 : 1,
    createdAt: user.createdAt,
  };
}

// -----------------------------------------------------------------------------
// Firestore login security
// -----------------------------------------------------------------------------

export async function createStoredLoginSession(params: {
  userId: string;
  role: UserRole;
  deviceId: string;
  installationId: string;
  session: StoredSession;
  companyId?: string | null;
  revokeReason?: string;
  audit: Omit<SecurityAuditLogRecord, "id" | "timestamp">;
}): Promise<void> {
  await runFirestoreTransaction(async (transaction) => {
    const userRef = firestoreRefs.user(params.userId);
    const privateRef = firestoreRefs.userPrivateInfo(params.userId);
    const roleRef = firestoreRefs.userRole(params.userId);
    const deviceRef = firestoreRefs.userDevice(params.userId, params.deviceId);
    const sessionQuery = firestoreRefs.sessions()
      .where("userId", "==", params.userId)
      .where("active", "==", true)
      .limit(451);
    const memberQuery = params.companyId
      ? firestoreRefs.companyMembers(params.companyId)
          .where("userId", "==", params.userId).limit(2)
      : null;
    const [userSnapshot, privateSnapshot, deviceSnapshot, sessionsSnapshot, membersSnapshot, roleSnapshot] =
      await Promise.all([
        transaction.get(userRef),
        transaction.get(privateRef),
        transaction.get(deviceRef),
        transaction.get(sessionQuery),
        memberQuery ? transaction.get(memberQuery) : Promise.resolve(null),
        transaction.get(roleRef),
      ]);
    if (!userSnapshot.exists) throw new Error("login_user_not_found");
    const storedRole = roleSnapshot.exists ? roleSnapshot.get('role') : userSnapshot.get('role');
    if (storedRole === 'admin' || storedRole !== params.role) {
      throw new Error('LOGIN_ROLE_CHANGED_OR_ADMIN_MFA_REQUIRED');
    }
    if (userSnapshot.get("status") !== "active" || userSnapshot.get("emailVerified") !== true) {
      throw new Error("login_account_not_active");
    }
    if (!privateSnapshot.exists) throw new Error("login_private_info_not_found");
    if (!deviceSnapshot.exists || deviceSnapshot.get("status") !== "active") {
      throw new Error("login_device_not_active");
    }
    if (deviceSnapshot.get("installationId") !== params.installationId) {
      throw new Error("login_device_installation_mismatch");
    }
    if (sessionsSnapshot.size > 450) throw new Error("too_many_active_sessions");
    if (membersSnapshot && (membersSnapshot.size !== 1 || membersSnapshot.docs[0].get("status") !== "active")) {
      throw new Error("company_membership_not_active");
    }
    const now = params.session.createdAt;
    for (const doc of sessionsSnapshot.docs) {
      transaction.update(doc.ref, {
        active: false,
        revokedReason: params.revokeReason ?? "replaced_by_new_login",
      });
    }
    transaction.update(userRef, { lastLoginAt: now });
    transaction.update(privateRef, { failedLoginAttempts: 0, lockedUntil: null });
    transaction.update(deviceRef, { lastActiveAt: now });
    if (membersSnapshot && !membersSnapshot.empty) {
      transaction.update(membersSnapshot.docs[0].ref, { lastLoginAt: now });
    }
    transaction.create(firestoreRefs.session(params.session.id), {
      ...params.session,
      deviceId: params.deviceId,
      installationId: params.installationId,
    });
    const auditRef = firestoreRefs.securityAuditLogs().doc();
    transaction.create(auditRef, {
      ...params.audit,
      id: auditRef.id,
      timestamp: now,
    });
  });
}

export async function clearStoredLoginFailures(uid: string): Promise<void> { await firestoreRefs.userPrivateInfo(uid).update({ failedLoginAttempts: 0, lockedUntil: null }); }

export async function createStoredSecurityAuditLog(audit: Omit<SecurityAuditLogRecord, "id" | "timestamp">, timestamp = new Date().toISOString()): Promise<void> { const ref = firestoreRefs.securityAuditLogs().doc(); await ref.create({ ...audit, id: ref.id, timestamp }); }

export async function recordStoredLoginFailure(params: {
  uid: string;
  now: string;
  maxAttempts: number;
  lockDurationMs: number;
  audit: Omit<SecurityAuditLogRecord, 'id' | 'timestamp'>;
}): Promise<{ status: 'recorded' | 'locked' | 'not_found'; attempts: number }> {
  return runFirestoreTransaction(async (transaction) => {
    const userRef = firestoreRefs.user(params.uid);
    const privateRef = firestoreRefs.userPrivateInfo(params.uid);
    const auditRef = firestoreRefs.securityAuditLogs().doc();

    const [userSnapshot, privateSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(privateRef),
    ]);

    if (!userSnapshot.exists || !privateSnapshot.exists) {
      if (userSnapshot.exists !== privateSnapshot.exists) {
        throw new Error(`Incomplete Firestore user record for account: ${params.uid}`);
      }
      return { status: 'not_found', attempts: 0 };
    }

    const user = userSnapshot.data() as PublicUserDocument;
    const privateInfo = privateSnapshot.data() as PrivateUserFields;
    const attempts = Math.max(0, Number(privateInfo.failedLoginAttempts) || 0) + 1;
    const locked = attempts >= params.maxAttempts;
    const lockedUntil = locked
      ? new Date(new Date(params.now).getTime() + params.lockDurationMs).toISOString()
      : privateInfo.lockedUntil ?? null;

    transaction.update(privateRef, {
      failedLoginAttempts: attempts,
      lockedUntil,
    });

    if (locked) {
      transaction.update(userRef, { status: 'locked' });
    }

    transaction.create(auditRef, {
      ...params.audit,
      id: auditRef.id,
      timestamp: params.now,
    });

    return {
      status: locked ? 'locked' : 'recorded',
      attempts,
    };
  });
}

// -----------------------------------------------------------------------------
// Firestore login MFA
// -----------------------------------------------------------------------------

export async function storeLoginMfaCode(params: {
  uid: string;
  codeHash: string;
  expiresAt: string;
}): Promise<boolean> {
  return runFirestoreTransaction(async (transaction) => {
    const userRef = firestoreRefs.user(params.uid);
    const privateRef = firestoreRefs.userPrivateInfo(params.uid);
    const [userSnapshot, privateSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(privateRef),
    ]);

    if (!userSnapshot.exists || !privateSnapshot.exists) {
      if (userSnapshot.exists !== privateSnapshot.exists) {
        throw new Error(`Incomplete Firestore user record for account: ${params.uid}`);
      }
      return false;
    }

    transaction.update(privateRef, {
      mfaCodeHash: params.codeHash,
      mfaExpiresAt: params.expiresAt,
    });
    return true;
  });
}

export async function consumeStoredLoginMfaCode(params: {
  uid: string;
  expectedCodeHash: string;
  now: string;
}): Promise<boolean> {
  return runFirestoreTransaction(async (transaction) => {
    const userRef = firestoreRefs.user(params.uid);
    const privateRef = firestoreRefs.userPrivateInfo(params.uid);
    const [userSnapshot, privateSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(privateRef),
    ]);

    if (!userSnapshot.exists || !privateSnapshot.exists) {
      if (userSnapshot.exists !== privateSnapshot.exists) {
        throw new Error(`Incomplete Firestore user record for account: ${params.uid}`);
      }
      return false;
    }

    const privateInfo = privateSnapshot.data() as PrivateUserFields;
    const expiry = privateInfo.mfaExpiresAt
      ? new Date(privateInfo.mfaExpiresAt).getTime()
      : 0;
    const now = new Date(params.now).getTime();

    if (
      !privateInfo.mfaCodeHash ||
      privateInfo.mfaCodeHash !== params.expectedCodeHash ||
      !Number.isFinite(expiry) ||
      !Number.isFinite(now) ||
      now >= expiry
    ) {
      return false;
    }

    transaction.update(privateRef, {
      mfaCodeHash: null,
      mfaExpiresAt: null,
    });
    return true;
  });
}


// -----------------------------------------------------------------------------
// Firestore administrator TOTP management
// -----------------------------------------------------------------------------

export async function setStoredTotpPendingSecret(
  uid: string,
  secret: string,
): Promise<boolean> {
  const userRef = firestoreRefs.user(uid);
  const privateRef = firestoreRefs.userPrivateInfo(uid);

  return runFirestoreTransaction(async (transaction) => {
    const [userSnapshot, privateSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(privateRef),
    ]);

    if (!userSnapshot.exists || !privateSnapshot.exists) {
      if (userSnapshot.exists !== privateSnapshot.exists) {
        throw new Error(`Incomplete Firestore user record for account: ${uid}`);
      }
      return false;
    }

    transaction.update(privateRef, { totpPendingSecret: secret });
    return true;
  });
}

export async function enableStoredTotp(params: {
  uid: string;
  audit: Omit<SecurityAuditLogRecord, 'id' | 'timestamp'>;
}): Promise<boolean> {
  const userRef = firestoreRefs.user(params.uid);
  const privateRef = firestoreRefs.userPrivateInfo(params.uid);
  const auditRef = firestoreRefs.securityAuditLogs().doc();
  const now = new Date().toISOString();

  return runFirestoreTransaction(async (transaction) => {
    const [userSnapshot, privateSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(privateRef),
    ]);

    if (!userSnapshot.exists || !privateSnapshot.exists) {
      if (userSnapshot.exists !== privateSnapshot.exists) {
        throw new Error(`Incomplete Firestore user record for account: ${params.uid}`);
      }
      return false;
    }

    const privateInfo = privateSnapshot.data() as PrivateUserFields;
    if (!privateInfo.totpPendingSecret) return false;

    transaction.update(privateRef, {
      totpSecret: privateInfo.totpPendingSecret,
      totpPendingSecret: null,
    });
    transaction.update(userRef, {
      totpEnabled: true,
      mfaEnabled: true,
    });
    transaction.create(auditRef, {
      ...params.audit,
      id: auditRef.id,
      timestamp: now,
    });

    return true;
  });
}

export async function disableStoredTotp(params: {
  uid: string;
  audit: Omit<SecurityAuditLogRecord, 'id' | 'timestamp'>;
}): Promise<boolean> {
  const userRef = firestoreRefs.user(params.uid);
  const privateRef = firestoreRefs.userPrivateInfo(params.uid);
  const auditRef = firestoreRefs.securityAuditLogs().doc();
  const now = new Date().toISOString();

  return runFirestoreTransaction(async (transaction) => {
    const [userSnapshot, privateSnapshot] = await Promise.all([
      transaction.get(userRef),
      transaction.get(privateRef),
    ]);

    if (!userSnapshot.exists || !privateSnapshot.exists) {
      if (userSnapshot.exists !== privateSnapshot.exists) {
        throw new Error(`Incomplete Firestore user record for account: ${params.uid}`);
      }
      return false;
    }

    transaction.update(privateRef, {
      totpSecret: null,
      totpPendingSecret: null,
    });
    transaction.update(userRef, {
      totpEnabled: false,
      mfaEnabled: true,
    });
    transaction.create(auditRef, {
      ...params.audit,
      id: auditRef.id,
      timestamp: now,
    });

    return true;
  });
}

export async function getStoredDeviceTransferQuota(
  uid: string,
  billingTimezone: string,
) {
  const monthKey = getMonthKeyInTimezone(billingTimezone || 'UTC');
  const snapshot = await firestoreRefs.deviceChangeHistory()
    .where('userId', '==', uid)
    .where('billingMonthKey', '==', monthKey)
    .get();
  const changes = snapshot.docs
    .map((doc) => doc.data())
    .filter((change) => !change.adminOverrideByUserId && change.reason !== 'initial_registration');

  return {
    monthKey,
    totalChangesThisMonth: changes.length,
    freeDeviceChangesRemaining: changes.some((change) => change.isFree) ? 0 : 1,
  };
}
