import crypto from 'node:crypto';
import { adminDb, adminAuth } from './firebaseAdmin.ts';
import { firestoreRefs as refs, runFirestoreTransaction, emailIndexDocumentId,
  splitStoredUser } from './firestoreRepository.ts';
import { hashPassword, verifyPassword } from './store.ts';
import type { StoredUser } from './store.ts';
import type { UserRole } from '../src/types.ts';

export class GoogleLoginError extends Error {
  readonly status: number;
  readonly code: string;
  readonly failedUser?: { id: string; email: string; role: UserRole };
  constructor(status: number, code: string, message: string, failedUser?: { id: string; email: string; role: UserRole }) {
    super(message); this.status = status; this.code = code; this.failedUser = failedUser;
  }
}
export async function verifyGoogleIdentity(idToken: string) {
  if (!idToken || idToken.length > 16000) throw new GoogleLoginError(400, 'GOOGLE_TOKEN_REQUIRED', 'A Google sign-in token is required.');
  let token;
  try {
    token = await adminAuth.verifyIdToken(idToken, true);
  } catch (error) {
    // Do not log the credential or token.
    const code = (error as {code?: string})?.code;
    if (code === 'auth/insufficient-permission' || code === 'auth/internal-error' || code === 'app/invalid-credential') {
      throw new GoogleLoginError(503, 'GOOGLE_VERIFICATION_UNAVAILABLE', 'Google sign-in verification is temporarily unavailable.');
    }
    throw new GoogleLoginError(401, 'GOOGLE_TOKEN_INVALID', 'Google sign-in could not be verified. Please sign in again.');
  }
  const email = (token.email ?? '').trim().toLowerCase();
  if (token.firebase.sign_in_provider !== 'google.com' || token.email_verified !== true ||
      !email || email.length > 254 || !email.includes('@') || !token.uid ||
      typeof token.auth_time !== 'number' || Date.now() / 1000 - token.auth_time > 300 || token.auth_time > Date.now()/1000 + 60) {
    throw new GoogleLoginError(403, 'GOOGLE_VERIFIED_EMAIL_REQUIRED', 'Please sign in with a recently authenticated, verified Google account.');
  }
  return { email, uid: token.uid, name: typeof token.name === 'string' ? token.name.trim().slice(0, 140) : email.split('@')[0].slice(0,140) };
}
type Identity = Awaited<ReturnType<typeof verifyGoogleIdentity>>;
export async function resolveGoogleAccount(params: { identity: Identity; portal: 'client'|'support_staff'; existingPassword: string; acceptedTerms: boolean }): Promise<{user: StoredUser; role: UserRole; linked: boolean}> {
  const { identity, portal, existingPassword, acceptedTerms } = params;
  const key = crypto.createHash('sha256').update(identity.uid).digest('hex');
  const identityRef = adminDb.collection('googleIdentities').doc(key);
  const emailRef = refs.emailIndex(emailIndexDocumentId(identity.email));
  const auditRef = refs.securityAuditLogs().doc();
  const uid = 'usr_' + crypto.randomUUID();
  const now = new Date().toISOString();
  return runFirestoreTransaction(async tx => {
    const [identitySnap, emailSnap] = await Promise.all([tx.get(identityRef), tx.get(emailRef)]);
    const indexedId = emailSnap.get('uid');
    const linkedId = identitySnap.get('userId');
    if (identitySnap.exists && (!emailSnap.exists || linkedId !== indexedId ||
        identitySnap.get('email') !== identity.email || typeof linkedId !== 'string')) {
      throw new GoogleLoginError(409, 'GOOGLE_IDENTITY_CONFLICT', 'The linked Google account requires support review.');
    }
    if (emailSnap.exists) {
      if (typeof indexedId !== 'string' || !indexedId || indexedId.includes('/')) throw new Error('Invalid email index.');
      const ref = refs.user(indexedId);
      const [publicSnap, privateSnap, roleSnap] = await Promise.all([
        tx.get(ref), tx.get(refs.userPrivateInfo(indexedId)), tx.get(refs.userRole(indexedId))
      ]);
      if (!publicSnap.exists || !privateSnap.exists || publicSnap.get('id') !== indexedId) throw new Error('Incomplete indexed account.');
      const user = {...publicSnap.data(), ...privateSnap.data()} as StoredUser;
      const role = (roleSnap.exists ? roleSnap.get('role') : user.role) as UserRole;
      if (user.email.trim().toLowerCase() !== identity.email ||
          role === 'admin' || user.mfaEnabled || user.totpEnabled ||
          (portal === 'support_staff' ? role !== 'support_staff' : !['client','company_admin'].includes(role))) {
        throw new GoogleLoginError(403, 'GOOGLE_ROLE_ACCESS_DENIED', 'This account must use its authorized portal and sign-in method.');
      }
      if (user.status !== 'active' || !user.emailVerified) {
        throw new GoogleLoginError(403, 'GOOGLE_ACCOUNT_NOT_ACTIVE', 'This account is not active or verified. Use your existing account recovery process.');
      }
      const current = publicSnap.get('googleIdentityKey');
      if (current && current !== key || identitySnap.exists && current !== key) {
        throw new GoogleLoginError(409, 'GOOGLE_IDENTITY_CONFLICT', 'This account has a different linked Google identity. Contact support.');
      }
      if (!identitySnap.exists) {
        if (!existingPassword) throw new GoogleLoginError(409, 'GOOGLE_LINK_PASSWORD_REQUIRED', 'Enter your existing CabinetOra password in the password field, then click Continue with Google again to link your account.');
        if (!verifyPassword(existingPassword, user.passwordSalt, user.passwordHash)) {
          throw new GoogleLoginError(401, 'GOOGLE_LINK_PASSWORD_INVALID', 'The existing CabinetOra password is incorrect.', { id: user.id, email: user.email, role });
        }
        tx.create(identityRef, {userId: user.id, email: identity.email, createdAt: now});
        tx.update(ref, {googleIdentityKey: key});
        tx.create(auditRef, {id:auditRef.id,timestamp:now,actorUserId:user.id,actorEmail:user.email,actorRole:role,
          eventType:'GOOGLE_IDENTITY_LINKED',severity:'info',summary:'Google identity linked after matching verified email and existing password',details:'Administrator accounts cannot use Google sign-in.'});
      }
      return {user, role, linked: !identitySnap.exists};
    }
    if (portal !== 'client' || identity.email === (process.env.ADMIN_BOOTSTRAP_EMAIL || 'tafadzwabamusi@gmail.com').trim().toLowerCase() ||
        identity.email === 'tafadzwabamusi@gmail.com') {
      throw new GoogleLoginError(403, 'GOOGLE_ROLE_ACCESS_DENIED', 'A staff account must be created and approved by an administrator before Google sign-in.');
    }
    if (!acceptedTerms) throw new GoogleLoginError(400,'TERMS_REQUIRED','Accept the terms before creating an account.');
    const salt = crypto.randomBytes(16).toString('hex');
    // Social accounts have an unknown high-entropy password; normal email reset can establish a password.
    const user: StoredUser = {
      id:uid,email:identity.email,fullName:identity.name || 'CabinetOra User',phone:'',role:'client',
      accountType:'individual',companyId:null,emailVerified:true,status:'active',
      verificationCodeHash:null,verificationExpiresAt:null,passwordResetTokenHash:null,passwordResetExpiresAt:null,
      mfaEnabled:false,mfaCodeHash:null,mfaExpiresAt:null,totpEnabled:false,totpSecret:null,totpPendingSecret:null,
      billingTimezone:'UTC',failedLoginAttempts:0,lockedUntil:null,passwordSalt:salt,passwordHash:hashPassword(crypto.randomBytes(48).toString('hex'),salt),
      company:{organisationName:identity.name || 'CabinetOra User',details:'',phone:'',email:identity.email,logoDataUrl:null},
      subscription:{plan:'free',status:'trial',renewedAt:null,expiresAt:null},createdAt:now,lastLoginAt:null
    };
    const {publicData, privateData} = splitStoredUser(user);
    tx.create(refs.user(uid), {...publicData,googleIdentityKey:key});
    tx.create(refs.userPrivateInfo(uid), privateData);
    tx.create(refs.userRole(uid), {userId:uid,role:'client',assignedBy:'google_registration',assignedAt:now});
    tx.create(emailRef,{uid,normalisedEmail:identity.email,createdAt:now});
    tx.create(identityRef,{userId:uid,email:identity.email,createdAt:now});
    tx.create(auditRef,{id:auditRef.id,timestamp:now,actorUserId:uid,actorEmail:identity.email,actorRole:'client',
      eventType:'GOOGLE_USER_REGISTERED',severity:'info',summary:'Verified Google customer account created',details:'Standard backend account and email index created.'});
    return {user,role:'client' as const,linked:true};
  });
}
