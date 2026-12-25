import crypto from 'node:crypto';
import { firestoreRefs as refs, runFirestoreTransaction as transact,
  splitStoredUser, emailIndexDocumentId, getStoredUser,
  buildStoredPublicUser } from './firestoreRepository.ts';
import { defaultPricingConfig, evaluateSubscriptionState, getMonthKeyInTimezone,
  hashPassword, hashOpaqueToken, signSessionToken, verifyPassword, sanitizeDevice } from './store.ts';
import type { StoredCompany, StoredCompanyMember, StoredCompanyLicence, StoredUser,
  StoredDevice, StoredSession, StoredPayment, StoredCompanyProfile } from './store.ts';
import type { CompanySummary, DeviceChangeRecord, InvoiceRecord, NotificationRecord,
  SecurityAuditLogRecord, SubscriptionPricingConfig, UserRole } from '../src/types.ts';

export class BackendMigrationError extends Error {
  readonly status: number; readonly code?: string;
  constructor(status: number, message: string, code?: string) {
    super(message); this.status = status; this.code = code;
  }
}
const error = (status: number, message: string, code?: string): never => {
  throw new BackendMigrationError(status, message, code);
};
export function safeDocumentId(id: string): string {
  if (!id || id === '.' || id === '..' || id.includes('/') || Buffer.byteLength(id) > 1500) {
    return error(400, 'Invalid document identifier.');
  }
  return id;
}
const id = (prefix: string) => prefix + '_' + crypto.randomUUID();
const nowIso = () => new Date().toISOString();
const data = <T>(snapshot: FirebaseFirestore.QuerySnapshot): T[] =>
  snapshot.docs.map(doc => doc.data() as T);
const newest = (values: unknown): number => {
  if (typeof values === 'string') return Date.parse(values) || 0;
  if (values && typeof values === 'object' && 'toMillis' in values &&
      typeof values.toMillis === 'function') return Number(values.toMillis()) || 0;
  return 0;
};
const sorted = <T>(items: T[], date: (item: T) => unknown) =>
  items.sort((a,b) => newest(date(b)) - newest(date(a)));
const pricingFrom = (value: FirebaseFirestore.DocumentData | undefined): SubscriptionPricingConfig => ({
  ...defaultPricingConfig(), ...value,
  notificationTiming: { ...defaultPricingConfig().notificationTiming, ...value?.notificationTiming },
});
export async function getStoredPricing(): Promise<SubscriptionPricingConfig> {
  return pricingFrom((await refs.pricingConfig().get()).data());
}
type Audit = Omit<SecurityAuditLogRecord, 'id' | 'timestamp'>;
function audit(tx: FirebaseFirestore.Transaction, record: Audit, timestamp = nowIso()) {
  const ref = refs.securityAuditLogs().doc();
  tx.create(ref, { ...record, id: ref.id, timestamp });
}
type Notice = Omit<NotificationRecord, 'id' | 'channel' | 'read' | 'createdAt'>;
function notify(tx: FirebaseFirestore.Transaction, user: Notice, now: string) {
  for (const channel of ['email','in_app'] as const) {
    const ref = refs.userNotifications(user.userId).doc();
    tx.create(ref, { ...user, id: ref.id, channel, read: channel === 'email', createdAt: now });
  }
}
function effectiveRole(user: FirebaseFirestore.DocumentData, role: FirebaseFirestore.DocumentSnapshot): UserRole {
  const value = role.exists ? role.get('role') : user.role;
  if (value === 'admin' || value === 'support_staff' || value === 'company_admin' || value === 'client') return value;
  return error(403, 'Account role is invalid.');
}
async function activeActor(tx: FirebaseFirestore.Transaction, uid: string, allowed?: UserRole[]) {
  const [u,r] = await Promise.all([tx.get(refs.user(safeDocumentId(uid))), tx.get(refs.userRole(uid))]);
  if (!u.exists || u.get('status') !== 'active' || u.get('emailVerified') !== true) return error(403,'Account is not active or verified.');
  const user = u.data() as StoredUser;
  const role = effectiveRole(user,r);
  if (allowed && !allowed.includes(role)) return error(403,'Insufficient permissions.');
  return { user, role };
}
async function targetUser(tx: FirebaseFirestore.Transaction, uid: string) {
  const ref = refs.user(safeDocumentId(uid)); const snapshot = await tx.get(ref);
  if (!snapshot.exists || snapshot.get('id') !== uid) return error(404,'User not found.');
  return { ref, user: snapshot.data() as StoredUser, statusReason: snapshot.get('statusReason') };
}
async function activeSessions(tx: FirebaseFirestore.Transaction, uid: string) {
  const snapshot = await tx.get(refs.sessions().where('userId','==',uid).where('active','==',true).limit(401));
  if (snapshot.size > 400) return error(409,'Too many active sessions; administrator cleanup required.');
  return snapshot;
}
async function activeDevices(tx: FirebaseFirestore.Transaction, uid: string) {
  const snapshot = await tx.get(refs.userDevices(uid).where('status','==','active').limit(41));
  if (snapshot.size > 40) return error(409,'Too many active devices; administrator cleanup required.');
  return snapshot;
}
function revokeSessions(tx: FirebaseFirestore.Transaction, snapshot: FirebaseFirestore.QuerySnapshot, reason: string) {
  for (const doc of snapshot.docs) tx.update(doc.ref,{ active:false, revokedReason:reason });
}
function revokeDevices(tx: FirebaseFirestore.Transaction, snapshot: FirebaseFirestore.QuerySnapshot, reason: string, now: string) {
  for (const doc of snapshot.docs) tx.update(doc.ref,{ status:'revoked', revokedAt:now, revokedReason:reason });
}
async function refreshed(uid: string) {
  const user = await getStoredUser(uid);
  if (!user) return error(404,'Account not found.');
  return buildStoredPublicUser(user);
}

// Initialisation never resets or promotes an existing account.
export async function initializeStoredBackend(): Promise<void> {
  await transact(async tx => {
    const pricing = await tx.get(refs.pricingConfig());
    if (!pricing.exists) tx.create(refs.pricingConfig(),defaultPricingConfig());
  });
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD?.trim();
  if (!password) return;
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/[0-9]/.test(password))
    throw new Error('ADMIN_BOOTSTRAP_PASSWORD must contain at least 8 characters, letters and numbers.');
  const email = (process.env.ADMIN_BOOTSTRAP_EMAIL || 'tafadzwabamusi@gmail.com').trim().toLowerCase();
  if (!email.includes('@')) throw new Error('Invalid ADMIN_BOOTSTRAP_EMAIL.');
  const uid = id('usr'), now = nowIso(), salt = crypto.randomBytes(16).toString('hex');
  const user: StoredUser = {
    id:uid,email,fullName:'CABINETORA Platform Admin',phone:'',role:'admin',accountType:'individual',
    companyId:null,emailVerified:true,verificationCodeHash:null,verificationExpiresAt:null,
    passwordResetTokenHash:null,passwordResetExpiresAt:null,mfaEnabled:true,mfaCodeHash:null,mfaExpiresAt:null,
    totpEnabled:false,totpSecret:null,totpPendingSecret:null,billingTimezone:'Africa/Johannesburg',
    status:'active',failedLoginAttempts:0,lockedUntil:null,passwordSalt:salt,passwordHash:hashPassword(password,salt),
    company:{ organisationName:'CABINETORA Administration',details:'Platform Administration',phone:'',email,logoDataUrl:null },
    subscription:{ plan:'annual',status:'active',renewedAt:now,expiresAt:new Date(Date.now()+3650*86400000).toISOString() },
    createdAt:now,lastLoginAt:null,
  };
  await transact(async tx => {
    const emailRef=refs.emailIndex(emailIndexDocumentId(email));
    const guard=refs.counter('administratorBootstrap');
    const [guardSnap,roles,users,index]=await Promise.all([
      tx.get(guard),tx.get(refs.userRoles().where('role','==','admin').limit(1)),
      tx.get(refs.users().where('role','==','admin')),
      tx.get(emailRef),
    ]);
    if (guardSnap.exists || !roles.empty || users.docs.some(doc=>doc.get('id')===doc.id)) return;
    if (index.exists) throw new Error('Bootstrap email is already assigned; refusing automatic elevation.');
    const {publicData,privateData}=splitStoredUser(user);
    tx.create(refs.user(uid),publicData); tx.create(refs.userPrivateInfo(uid),privateData);
    tx.create(emailRef,{ uid,normalisedEmail:email,createdAt:now });
    tx.create(refs.userRole(uid),{userId:uid,role:'admin',assignedBy:'bootstrap_env',assignedAt:now});
    tx.create(guard,{uid,createdAt:now});
    audit(tx,{actorUserId:uid,actorEmail:email,actorRole:'admin',eventType:'ADMIN_BOOTSTRAP_CREATED',
      severity:'info',summary:'Administrator created from configured bootstrap credentials',details:'MFA enabled; no existing account modified.'},now);
  });
}

// Company workspace and licence management
export async function buildStoredCompanySummary(companyId: string): Promise<CompanySummary | null> {
  const [companyDoc,membersDoc,licencesDoc,pricing]=await Promise.all([
    refs.company(safeDocumentId(companyId)).get(),refs.companyMembers(companyId).get(),
    refs.companyLicences(companyId).get(),getStoredPricing(),
  ]);
  if (!companyDoc.exists) return null;
  const company=companyDoc.data() as StoredCompany;
  const members=await Promise.all(data<StoredCompanyMember>(membersDoc).map(async m=>{
    const devices=m.userId ? await refs.userDevices(m.userId).where('status','==','active').limit(1).get() : null;
    const device=devices?.docs[0]?.data();
    const {inviteTokenHash,...publicMember}=m;
    return {...publicMember,activeDeviceName:device?.deviceName??null,activeDeviceActivatedAt:device?.activatedAt??null};
  }));
  const licences=data<StoredCompanyLicence>(licencesDoc).sort((a,b)=>a.seatNumber-b.seatNumber);
  const seatsUsed=licences.filter(l=>l.status==='assigned').length;
  return {id:company.id,name:company.name,packageType:company.packageType,seatLimit:company.seatLimit,
    seatsUsed,seatsAvailable:Math.max(0,company.seatLimit-seatsUsed),members,licences,
    subscription:evaluateSubscriptionState(company.subscription,pricing.gracePeriodDays,0)};
}
export async function storedCompanyDashboard(user: StoredUser, role: UserRole) {
  if (!user.companyId) return error(404,'No company workspace associated with this account.');
  const companyId=user.companyId;
  const [company,own,org,pricing]=await Promise.all([
    buildStoredCompanySummary(companyId),
    refs.payments().where('userId','==',user.id).get(),
    role==='company_admin' || role==='admin' ? refs.payments().where('ownerId','==',companyId).get() : Promise.resolve(null),
    getStoredPricing(),
  ]);
  if (!company) return error(404,'Company record not found.');
  const paymentMap=new Map<string,StoredPayment>();
  for (const doc of [...own.docs,...(org?.docs??[])]) paymentMap.set(doc.id,doc.data() as StoredPayment);
  const payments=sorted([...paymentMap.values()],p=>p.createdAt).map(({metadata,...payment})=>payment);
  const invoiceGroups=await Promise.all(payments.map(p=>refs.invoices().where('paymentId','==',p.id).get()));
  const invoices=sorted(invoiceGroups.flatMap(s=>data<InvoiceRecord>(s)),i=>i.issuedAt);
  return {company,payments,invoices,pricing};
}
export async function inviteStoredEmployee(params:{ actorId:string; targetCompanyId?:string; email:string; fullName:string; companyRole:StoredCompanyMember['companyRole']; tokenHash:string }) {
  return transact(async tx=>{
    const {user:actor,role}=await activeActor(tx,params.actorId,['admin','company_admin']);
    const companyId=role==='admin' && params.targetCompanyId ? params.targetCompanyId : actor.companyId;
    if (!companyId) return error(400,'Company account is required.');
    const companyRef=refs.company(safeDocumentId(companyId));
    const [c,members,licences,pricing,index,tokenIndex]=await Promise.all([
      tx.get(companyRef),tx.get(refs.companyMembers(companyId).where('email','==',params.email)),
      tx.get(refs.companyLicences(companyId)),tx.get(refs.pricingConfig()),
      tx.get(refs.emailIndex(emailIndexDocumentId(params.email))),
      tx.get(refs.companyInviteToken(params.tokenHash)),
    ]);
    if (!c.exists) return error(404,'Company not found.');
    const company=c.data() as StoredCompany;
    const sub=evaluateSubscriptionState(company.subscription,pricingFrom(pricing.data()).gracePeriodDays,0);
    if (sub.status==='expired'||sub.status==='cancelled') return error(402,'Company subscription has expired. Please renew before assigning new employee seats.');
    if (index.exists || members.docs.some(d=>['active','invited','disabled'].includes(d.get('status'))))
      return error(409,'This employee email already holds an account or an active or pending seat.');
    if (tokenIndex.exists) throw new Error('Invitation token collision.');
    const lic=licences.docs.filter(d=>d.get('status')==='available' && d.get('assignedMemberId')==null &&
      d.get('assignedUserId')==null && d.get('seatNumber')<=company.seatLimit)
      .sort((a,b)=>Number(a.get('seatNumber'))-Number(b.get('seatNumber')))[0];
    if (!lic || licences.docs.filter(d=>d.get('status')==='assigned').length>=company.seatLimit)
      return error(402,'All paid user licences are currently occupied. Revoke an unused seat or purchase additional seats.','COMPANY_SEAT_LIMIT_REACHED');
    const now=nowIso(), memberId=id('mem'), seatNumber=Number(lic.get('seatNumber'));
    const member: StoredCompanyMember={id:memberId,companyId,userId:null,email:params.email,fullName:params.fullName,
      companyRole:params.companyRole,status:'invited',inviteTokenHash:params.tokenHash,invitedAt:now,joinedAt:null,revokedAt:null,lastLoginAt:null};
    tx.create(refs.companyMember(companyId,memberId),member);
    tx.create(refs.companyInviteToken(params.tokenHash),{companyId,memberId,createdAt:now});
    tx.update(lic.ref,{status:'assigned',assignedMemberId:memberId,assignedUserId:null,assignedAt:now});
    audit(tx,{actorUserId:actor.id,actorEmail:actor.email,actorRole:role,eventType:'COMPANY_EMPLOYEE_INVITED',
      severity:'info',summary:`Invited ${params.email} to ${company.name} Seat #${seatNumber}`,details:`Role: ${params.companyRole}`},now);
    return {company,actor,memberId,seatNumber};
  });
}
async function memberReference(actor:StoredUser,role:UserRole,memberId:string) {
  safeDocumentId(memberId);
  if (role!=='admin') {
    if (!actor.companyId) return error(403,'Company account is required.');
    return refs.companyMember(actor.companyId,memberId);
  }
  const companies=await refs.companies().get();
  const matches=await Promise.all(companies.docs.map(c=>refs.companyMember(c.id,memberId).get()));
  const found=matches.filter(m=>m.exists);
  if(found.length!==1) return error(404,'Member not found.');
  return found[0].ref;
}
export async function changeStoredCompanyMember(actor:StoredUser, role:UserRole,memberId:string,action:'revoke'|'toggle') {
  const memberRef=await memberReference(actor,role,memberId);
  const companyId=memberRef.parent.parent!.id;
  await transact(async tx=>{
    const {user:currentActor,role:currentRole}=await activeActor(tx,actor.id,['admin','company_admin']);
    if(currentRole!=='admin' && currentActor.companyId!==companyId) return error(403,'Cannot manage members of another company.');
    const [memberSnap,companySnap,licences]=await Promise.all([
      tx.get(memberRef),tx.get(refs.company(companyId)),tx.get(refs.companyLicences(companyId).where('assignedMemberId','==',memberId)),
    ]);
    if(!memberSnap.exists || !companySnap.exists) return error(404,'Member not found.');
    const member=memberSnap.data() as StoredCompanyMember;
    if(member.companyId!==companyId || member.id!==memberId) return error(409,'Inconsistent company member record.');
    if(member.userId && (member.userId===currentActor.id || member.userId===companySnap.get('ownerUserId')))
      return error(400,'Cannot revoke or disable the company owner or your own seat.');
    if(member.status==='revoked') return error(400,'Member is already revoked.');
    if(action==='toggle' && !['active','disabled'].includes(member.status)) return error(400,'Only active or disabled employees can be toggled.');
    if(licences.size>40) return error(409,'Inconsistent licence assignments; administrator cleanup required.');
    const target=member.userId?await targetUser(tx,member.userId):null;
    if(target && target.user.companyId!==companyId) return error(409,'Employee account is not associated with this company.');
    const next=action==='revoke'?'revoked':member.status==='disabled'?'active':'disabled';
    if(next==='active' && (!target || licences.size!==1 || licences.docs[0].get('status')!=='assigned' || licences.docs[0].get('assignedUserId')!==target.user.id)) return error(409,'Employee does not have a valid reserved licence.');
    const sessions=target && next!=='active'?await activeSessions(tx,target.user.id):null;
    const devices=target && action==='revoke'?await activeDevices(tx,target.user.id):null;
    const now=nowIso();
    tx.update(memberRef,action==='revoke'?{status:next,revokedAt:now,inviteTokenHash:null}:{status:next});
    if(action==='revoke'){
      if(member.inviteTokenHash) tx.delete(refs.companyInviteToken(member.inviteTokenHash));
      for(const lic of licences.docs) tx.update(lic.ref,{status:'available',assignedMemberId:null,assignedUserId:null,assignedAt:null});
    }
    if(target){
      if(next==='revoked') tx.update(target.ref,{status:'suspended',statusReason:'company_access_revoked'});
      else if(next==='disabled' && target.user.status==='active') tx.update(target.ref,{status:'suspended',statusReason:'company_member_disabled'});
      else if(next==='active' && target.user.status==='suspended' && target.statusReason==='company_member_disabled' && target.user.emailVerified) tx.update(target.ref,{status:'active',statusReason:null});
      if(sessions) revokeSessions(tx,sessions,action==='revoke'?'company_access_revoked':'company_member_disabled');
      if(devices) revokeDevices(tx,devices,'company_access_revoked',now);
      if(action==='revoke') notify(tx,{userId:target.user.id,recipientEmail:member.email,category:'licence_revoked',
        subject:'Company licence access revoked',bodyPreview:`Your company seat access was revoked on ${new Date(now).toUTCString()} and your active device session has been terminated.`},now);
    }
    audit(tx,{actorUserId:currentActor.id,actorEmail:currentActor.email,actorRole:currentRole,
      eventType:action==='revoke'?'COMPANY_MEMBER_REVOKED_SEAT_FREED':'COMPANY_MEMBER_STATUS_CHANGED',
      severity:'warning',summary:`Company member ${member.email} changed to ${next}`,details:'Company licence and access updated.'},now);
  });
  return buildStoredCompanySummary(companyId);
}

// Device status and free transfers. Password and membership are checked inside the transaction.
export async function storedDeviceStatus(user:StoredUser,currentDeviceId?:string,role?:UserRole){
  const [devicesDoc,historyDoc,pricing]=await Promise.all([
    refs.userDevices(user.id).get(),refs.deviceChangeHistory().where('userId','==',user.id).get(),getStoredPricing(),
  ]);
  const devices=data<StoredDevice>(devicesDoc).map(sanitizeDevice);
  const history=sorted(data<DeviceChangeRecord>(historyDoc),h=>h.changeDate);
  const monthKey=getMonthKeyInTimezone(user.billingTimezone);
  const changes=history.filter(h=>h.billingMonthKey===monthKey && !h.adminOverrideByUserId && h.reason!=='initial_registration');
  return {activeDevice:devices.find(d=>d.status==='active' && (role!=='admin' || !currentDeviceId || d.id===currentDeviceId))??null,devices,history,monthKey,deviceChangesThisMonth:changes.length,
    freeDeviceChangesRemaining:changes.some(h=>h.isFree)?0:1,extraDeviceChangeFee:role==='admin'?0:pricing.extraDeviceChangeFee,
    currency:pricing.currency,taxPercent:pricing.taxPercent};
}
export async function transferStoredDevice(params:{uid:string;password:string;device:{installationId:string;deviceName:string;platform:string;publicKeyJwk:JsonWebKey|null}}){
  const {uid,password,device:incoming}=params;
  const result=await transact(async tx=>{
    const [publicDoc,privateDoc,roleDoc,devices,sessions,history,pricingDoc]=await Promise.all([
      tx.get(refs.user(uid)),tx.get(refs.userPrivateInfo(uid)),tx.get(refs.userRole(uid)),activeDevices(tx,uid),activeSessions(tx,uid),
      tx.get(refs.deviceChangeHistory().where('userId','==',uid)),tx.get(refs.pricingConfig()),
    ]);
    if(!publicDoc.exists||!privateDoc.exists) return error(401,'Invalid credentials.');
    const user={...publicDoc.data(),...privateDoc.data()} as StoredUser;
    if(!user.passwordSalt||!user.passwordHash||!verifyPassword(password,user.passwordSalt,user.passwordHash)) return error(401,'Invalid credentials.');
    if(!user.emailVerified||user.status!=='active') return error(403,'Account is not active or verified.');
    const role=effectiveRole(user,roleDoc);
    if(role==='admin') return error(403,'Administrator device changes require the administrator recovery or MFA workflow.');
    const membership=user.companyId?await tx.get(refs.companyMembers(user.companyId).where('userId','==',uid).limit(2)):null;
    if(membership && (membership.size!==1 || membership.docs[0].get('status')!=='active')) return error(403,'Company access is not active.');
    if(devices.size>1) return error(409,'Multiple active devices require administrator support.');
    const old=devices.docs[0]?.data() as StoredDevice|undefined;
    const pricing=pricingFrom(pricingDoc.data()), now=nowIso(), monthKey=getMonthKeyInTimezone(user.billingTimezone);
    const changes=data<DeviceChangeRecord>(history).filter(h=>h.billingMonthKey===monthKey&&!h.adminOverrideByUserId&&h.reason!=='initial_registration');
    const same=old?.installationId===incoming.installationId;
    if(!same && changes.some(h=>h.isFree)){
      audit(tx,{actorUserId:uid,actorEmail:user.email,actorRole:role,eventType:'EXTRA_DEVICE_CHANGE_FEE_REQUIRED',severity:'info',
        summary:'Additional monthly device change gated behind payment',details:`Month ${monthKey}; attempted device ${incoming.deviceName}`},now);
      const fee=pricing.extraDeviceChangeFee,tax=Math.round(fee*pricing.taxPercent)/100;
      return {kind:'payment' as const,feeAmount:fee,taxAmount:tax,totalAmount:Math.round((fee+tax)*100)/100,currency:pricing.currency,durationDays:pricing.deviceChangeSubscriptionDurationDays};
    }
    const device:StoredDevice=same&&old?old:{id:id('dev'),userId:uid,installationId:incoming.installationId,deviceName:incoming.deviceName,
      platformLabel:incoming.platform,hasHardwareKey:Boolean(incoming.publicKeyJwk),hasPasskey:false,publicKeyJwk:incoming.publicKeyJwk,
      status:'active',activatedAt:now,lastActiveAt:now};
    const sessionId=id('sess'), token=signSessionToken(sessionId,uid,role);
    const session:StoredSession={id:sessionId,userId:uid,role,deviceId:device.id,installationId:device.installationId,
      tokenHash:hashOpaqueToken(token),active:true,createdAt:now,lastSeenAt:now,expiresAt:new Date(Date.now()+30*86400000).toISOString()};
    if(!same){
      revokeDevices(tx,devices,'free_monthly_device_change',now);
      tx.create(refs.userDevice(uid,device.id),device);
      const historyId=id('dch');
      const entry:DeviceChangeRecord={id:historyId,userId:uid,previousDeviceId:old?.id??null,previousDeviceName:old?.deviceName??'None',
        newDeviceId:device.id,newDeviceName:device.deviceName,changeDate:now,billingMonthKey:monthKey,
        reason:'free_monthly_change',isFree:true,feePaid:0,currency:pricing.currency,paymentReference:null,adminOverrideByUserId:null};
      tx.create(refs.deviceChangeHistory().doc(historyId),entry);
      notify(tx,{userId:uid,recipientEmail:user.email,category:'security_alert',subject:'Device registration changed (Free monthly change used)',
        bodyPreview:`Your device was transferred from "${old?.deviceName??'None'}" to "${device.deviceName}". Your free monthly change for ${monthKey} has been used.`},now);
    }else tx.update(refs.userDevice(uid,device.id),{lastActiveAt:now});
    revokeSessions(tx,sessions,same?'replaced_by_new_login':'free_monthly_device_change');
    tx.create(refs.session(session.id),session);
    tx.update(refs.user(uid),{lastLoginAt:now});
    tx.update(refs.userPrivateInfo(uid),{failedLoginAttempts:0,lockedUntil:null});
    if(membership) tx.update(membership.docs[0].ref,{lastLoginAt:now});
    audit(tx,{actorUserId:uid,actorEmail:user.email,actorRole:role,eventType:same?'DEVICE_SESSION_RENEWED':'FREE_MONTHLY_DEVICE_CHANGE_COMPLETED',
      severity:'info',summary:same?'Session renewed on registered device':'Completed free monthly device transfer',
      details:`${old?.deviceName??'None'} -> ${device.deviceName}`},now);
    return {kind:'success' as const,token};
  });
  if(result.kind==='payment') return result;
  return {...result,user:await refreshed(uid)};
}

// Administrative mutations all revalidate the actor and record audit data atomically.
export async function updateStoredPricing(actorId:string, apply:(pricing:SubscriptionPricingConfig)=>SubscriptionPricingConfig){
  return transact(async tx=>{
    const {user:actor}=await activeActor(tx,actorId,['admin']);
    const ref=refs.pricingConfig(), snap=await tx.get(ref);
    const next=apply(pricingFrom(snap.data()));
    tx.set(ref,next);
    audit(tx,{actorUserId:actor.id,actorEmail:actor.email,actorRole:'admin',eventType:'ADMIN_PRICING_UPDATED',severity:'warning',
      summary:'Administrator updated subscription pricing configuration',details:`Currency ${next.currency}; Indiv Monthly ${next.individualMonthlyPrice}; Extra Device Fee ${next.extraDeviceChangeFee}`});
    return next;
  });
}
export async function createStoredStaff(actorId:string,staff:StoredUser){
  await transact(async tx=>{
    const {user:actor}=await activeActor(tx,actorId,['admin']);
    if(staff.role!=='admin' && staff.role!=='support_staff') return error(400,'Invalid staff role.');
    const emailRef=refs.emailIndex(emailIndexDocumentId(staff.email)), index=await tx.get(emailRef);
    if(index.exists) return error(409,'Account with this email already exists.');
    const {publicData,privateData}=splitStoredUser(staff);
    tx.create(refs.user(staff.id),publicData); tx.create(refs.userPrivateInfo(staff.id),privateData);
    tx.create(emailRef,{uid:staff.id,normalisedEmail:staff.email,createdAt:staff.createdAt});
    tx.create(refs.userRole(staff.id),{userId:staff.id,role:staff.role,assignedBy:actor.id,assignedAt:staff.createdAt});
    if(staff.role==='support_staff') tx.create(refs.supportAgent(staff.id),{userId:staff.id,email:staff.email,fullName:staff.fullName,active:true});
    audit(tx,{actorUserId:actor.id,actorEmail:actor.email,actorRole:'admin',eventType:'ADMIN_CREATED_STAFF_ACCOUNT',
      severity:'warning',summary:`Created ${staff.role} account for ${staff.email}`,details:`Assigned by admin ${actor.email}`});
  });
  return refreshed(staff.id);
}
// Revoke exactly one of the current administrator's other registered devices.
export async function revokeOwnStoredAdminDevice(actorId:string,deviceId:string,currentDeviceId:string,sessionId:string){
  safeDocumentId(deviceId);
  if (!currentDeviceId || currentDeviceId===deviceId) return error(400,'Use logout on your current device.');
  await transact(async tx=>{
    const {user:actor}=await activeActor(tx,actorId,['admin']);
    const deviceRef=refs.userDevice(actorId,deviceId);
    const [device,currentSession,currentDevice,sessions]=await Promise.all([
      tx.get(deviceRef),tx.get(refs.session(safeDocumentId(sessionId))),
      tx.get(refs.userDevice(actorId,safeDocumentId(currentDeviceId))),
      tx.get(refs.sessions().where('userId','==',actorId).where('deviceId','==',deviceId).where('active','==',true).limit(401)),
    ]);
    if (!currentSession.exists || currentSession.get('active')!==true ||
        currentSession.get('userId')!==actorId || currentSession.get('role')!=='admin' ||
        currentSession.get('deviceId')!==currentDeviceId || !currentDevice.exists ||
        currentDevice.get('userId')!==actorId || currentDevice.get('status')!=='active' ||
        currentDevice.get('installationId')!==currentSession.get('installationId')) {
      return error(401,'Administrator session is no longer active.');
    }
    if (!device.exists || device.get('userId')!==actorId || device.get('id')!==deviceId) return error(404,'Device not found.');
    if (device.get('status')!=='active') return error(409,'Device is already revoked.');
    if (sessions.size>400) return error(409,'Too many active sessions; administrator cleanup required.');
    const now=nowIso();
    tx.update(deviceRef,{status:'revoked',revokedAt:now,revokedReason:'admin_own_device_revoked'});
    revokeSessions(tx,sessions,'admin_own_device_revoked');
    audit(tx,{actorUserId:actorId,actorEmail:actor.email,actorRole:'admin',eventType:'ADMIN_OWN_DEVICE_REVOKED',
      severity:'warning',summary:'Administrator revoked one of their own devices',details:String(device.get('deviceName')||deviceId)},now);
    notify(tx,{userId:actorId,recipientEmail:actor.email,category:'security_alert',subject:'Administrator device revoked',
      bodyPreview:'An administrator device was revoked. Other authorised devices remain signed in.'},now);
  });
}
export async function resetStoredDevice(actorId:string,uid:string){
  await transact(async tx=>{
    const {user:actor}=await activeActor(tx,actorId,['admin']);
    if (actorId===uid) return error(400,'Use individual device revocation for your administrator account.');
    const target=await targetUser(tx,uid);
    const [devices,sessions,pricing]=await Promise.all([activeDevices(tx,uid),activeSessions(tx,uid),tx.get(refs.pricingConfig())]);
    const old=devices.docs[0]?.data() as StoredDevice|undefined, now=nowIso(), historyId=id('dch');
    revokeDevices(tx,devices,'admin_device_override',now);
    revokeSessions(tx,sessions,'admin_device_override');
    tx.update(target.ref,{lastLoginAt:target.user.lastLoginAt??null});
    const history:DeviceChangeRecord={id:historyId,userId:uid,previousDeviceId:old?.id??null,previousDeviceName:old?.deviceName??'None',
      newDeviceId:'pending_user_re_registration',newDeviceName:'Reset by Administrator (Ready for next registration)',changeDate:now,
      billingMonthKey:getMonthKeyInTimezone(target.user.billingTimezone),reason:'admin_override',isFree:true,feePaid:0,currency:pricingFrom(pricing.data()).currency,
      paymentReference:null,adminOverrideByUserId:actor.id};
    tx.create(refs.deviceChangeHistory().doc(historyId),history);
    notify(tx,{userId:uid,recipientEmail:target.user.email,category:'security_alert',subject:'Administrator reset your registered device',
      bodyPreview:'An administrator cleared your registered device. You can register your next device on sign-in.'},now);
    audit(tx,{actorUserId:actor.id,actorEmail:actor.email,actorRole:'admin',eventType:'ADMIN_DEVICE_OVERRIDE_RESET',severity:'warning',
      summary:`Administrator reset registered device for ${target.user.email}`,details:`Previous device: ${old?.deviceName??'None'}`},now);
  });
  return refreshed(uid);
}
export async function setStoredUserStatus(actorId:string,uid:string,status:'active'|'suspended'|'locked'){
  await transact(async tx=>{
    const {user:actor}=await activeActor(tx,actorId,['admin']);
    if(uid===actorId && status!=='active') return error(400,'Cannot suspend or lock your own administrator account.');
    const target=await targetUser(tx,uid);
    const membership=target.user.companyId?await tx.get(refs.companyMembers(target.user.companyId).where('userId','==',uid).limit(2)):null;
    if(status==='active' && (!target.user.emailVerified || (membership && (membership.size!==1 || membership.docs[0].get('status')!=='active'))))
      return error(409,'Account verification or company access must be restored first.');
    const sessions=status!=='active'?await activeSessions(tx,uid):null;
    tx.update(target.ref,{status,statusReason:status==='active'?null:`admin_status_${status}`});
    if(status==='active') tx.update(refs.userPrivateInfo(uid),{failedLoginAttempts:0,lockedUntil:null});
    if(sessions) revokeSessions(tx,sessions,`admin_status_${status}`);
    audit(tx,{actorUserId:actor.id,actorEmail:actor.email,actorRole:'admin',eventType:'ADMIN_USER_STATUS_CHANGED',
      severity:'warning',summary:`Set ${target.user.email} status to ${status}`,details:`Updated by ${actor.email}`});
  });
  return refreshed(uid);
}
export async function adjustStoredCompanySeats(actorId:string,companyId:string,requested:number){
  safeDocumentId(companyId);
  await transact(async tx=>{
    const {user:actor}=await activeActor(tx,actorId,['admin']);
    const ref=refs.company(companyId),[snapshot,licences]=await Promise.all([tx.get(ref),tx.get(refs.companyLicences(companyId))]);
    if(!snapshot.exists) return error(404,'Company not found.');
    const company=snapshot.data() as StoredCompany;
    const seatLimit=Math.round(requested||company.seatLimit);
    if(!Number.isSafeInteger(seatLimit)||seatLimit<1) return error(400,'Invalid seat limit.');
    const byNumber=new Map<number,FirebaseFirestore.QueryDocumentSnapshot>();
    for(const doc of licences.docs){
      const number=Number(doc.get('seatNumber'));
      if(!Number.isSafeInteger(number)||number<1||byNumber.has(number)) return error(409,'Inconsistent licence numbering.');
      byNumber.set(number,doc);
      if(number>seatLimit && doc.get('status')==='assigned') return error(409,'Revoke occupied seats above the requested limit before reducing seats.');
    }
    const retire=licences.docs.filter(d=>Number(d.get('seatNumber'))>seatLimit);
    const createCount=seatLimit-[...byNumber.keys()].filter(n=>n<=seatLimit).length;
    if(retire.length+createCount>400) return error(400,'Seat adjustment too large for one atomic operation; use smaller changes.');
    for(const doc of retire){
      if(doc.get('status')!=='available') return error(409,'Cannot remove a non-available seat.');
      tx.delete(doc.ref);
    }
    for(let n=1;n<=seatLimit;n++){
      if(byNumber.has(n))continue;
      const licenceId=id('lic');
      const licence:StoredCompanyLicence={id:licenceId,companyId,seatNumber:n,assignedMemberId:null,assignedUserId:null,status:'available',assignedAt:null};
      tx.create(refs.companyLicence(companyId,licenceId),licence);
    }
    tx.update(ref,{seatLimit});
    audit(tx,{actorUserId:actor.id,actorEmail:actor.email,actorRole:'admin',eventType:'ADMIN_COMPANY_SEATS_UPDATED',
      severity:'warning',summary:`Updated ${company.name} seat limit to ${seatLimit}`,details:`Updated by ${actor.email}`});
  });
  return buildStoredCompanySummary(companyId);
}

/**
 * Administrator-granted service entitlement. Does not fabricate payment,
 * webhook, revenue, or invoice records. Company subscriptions cover existing seats.
 */
export async function manuallyActivateStoredSubscription(actorId: string, params: {
  targetType: 'user' | 'company';
  targetId: string;
  plan: 'monthly' | 'annual';
  expiresOn: string;
  reason: string;
}): Promise<void> {
  const {targetType, targetId, plan, expiresOn} = params;
  const reason = params.reason.trim();
  safeDocumentId(targetId);
  if (targetType !== 'user' && targetType !== 'company') return error(400,'Invalid subscription target.');
  if (plan !== 'monthly' && plan !== 'annual') return error(400,'Select Monthly or Annual.');
  if (reason.length < 5 || reason.length > 300) return error(400,'Enter a reason or offline reference (5–300 characters).');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresOn)) return error(400,'Select a valid expiry date.');
  const expiry = new Date(expiresOn + 'T23:59:59.999Z');
  if (!Number.isFinite(expiry.getTime()) || expiry.toISOString().slice(0,10) !== expiresOn ||
      expiry.getTime() <= Date.now() || expiry.getTime() > Date.now() + 5*366*86400000) {
    return error(400,'Expiry must be in the future and within five years.');
  }
  await transact(async tx => {
    const {user:actor} = await activeActor(tx,actorId,['admin']);
    const companyRef = targetType === 'company' ? refs.company(targetId) : null;
    const companySnapshot = companyRef ? await tx.get(companyRef) : null;
    if (companyRef && !companySnapshot?.exists) return error(404,'Company not found.');
    const company = companySnapshot?.exists ? companySnapshot.data() as StoredCompany : null;
    if (company && (company.id !== targetId || !company.ownerUserId)) return error(409,'Invalid company ownership record.');
    const uid = company ? company.ownerUserId : targetId;
    const target = await targetUser(tx,uid);
    const [roleSnapshot, privateSnapshot] = await Promise.all([
      tx.get(refs.userRole(uid)), tx.get(refs.userPrivateInfo(uid))
    ]);
    if (!privateSnapshot.exists) return error(409,'Incomplete server-managed customer account.');
    const targetRole = effectiveRole(target.user,roleSnapshot);
    if (targetRole !== 'client' && targetRole !== 'company_admin') return error(403,'Only customer subscriptions can be activated.');
    if (target.user.status !== 'active' || target.user.emailVerified !== true) return error(409,'Customer account must be active and verified.');
    if (company ? target.user.companyId !== company.id : !!target.user.companyId || target.user.accountType !== 'individual')
      return error(409,'Use the company subscription action for company accounts.');
    const existing = company ? company.subscription : target.user.subscription;
    if (!existing) return error(409,'Subscription data is missing.');
    const previousExpiry = Date.parse(existing.expiresAt || '');
    if (existing.plan !== 'free' && Number.isFinite(previousExpiry) &&
        previousExpiry > expiry.getTime()) return error(409,'The selected date would shorten an existing paid subscription.');
    const now = nowIso();
    const expiresAt = expiry.toISOString();
    const subscription = {plan,status:'active',renewedAt:now,expiresAt,graceEndsAt:null,lastExpiryNoticeFor:null};
    if (companyRef) tx.update(companyRef,{subscription,billingCycle:plan});
    else tx.update(target.ref,{subscription});
    const notification = refs.userNotifications(uid).doc();
    tx.create(notification,{
      id:notification.id,userId:uid,recipientEmail:target.user.email,channel:'in_app',
      category:'subscription_manual',subject:'Subscription activated by administrator',
      bodyPreview:`Your ${plan} subscription is active through ${expiresOn} (UTC).`,read:false,createdAt:now,
    });
    audit(tx,{actorUserId:actor.id,actorEmail:actor.email,actorRole:'admin',
      eventType:'ADMIN_MANUAL_SUBSCRIPTION_ACTIVATED',severity:'warning',
      summary:`Manually activated ${targetType} ${targetId}: ${plan} until ${expiresOn} UTC`,
      details:`Previous: ${existing.plan}; expiry: ${existing.expiresAt ?? 'none'}. Reason/reference: ${reason}. No payment or invoice recorded.`},now);
  });
}

// Server-managed account dashboard; direct Firebase Auth documents are deliberately not treated as password accounts.
export async function storedAdminOverview(){
  const [usersDoc,companiesDoc,paymentsDoc,invoicesDoc,ticketsDoc,auditDoc,historyDoc,pricing]=await Promise.all([
    refs.users().get(),refs.companies().get(),refs.payments().get(),refs.invoices().get(),
    refs.supportTickets().get(),refs.securityAuditLogs().get(),refs.deviceChangeHistory().get(),getStoredPricing(),
  ]);
  const serverUsers=usersDoc.docs.filter(d=>d.get('id')===d.id && typeof d.get('email')==='string' && d.get('subscription') && d.get('company'));
  const bundles:Array<{user:Awaited<ReturnType<typeof buildStoredPublicUser>>;devices:StoredDevice[];notifications:NotificationRecord[]}>= [];
  for(let i=0;i<serverUsers.length;i+=10){
    bundles.push(...await Promise.all(serverUsers.slice(i,i+10).map(async d=>{
      const u=await getStoredUser(d.id);
      if(!u) throw new Error('User document disappeared.');
      const [user,devices,notifications]=await Promise.all([
        buildStoredPublicUser(u),refs.userDevices(d.id).get(),refs.userNotifications(d.id).orderBy('createdAt','desc').limit(80).get(),
      ]);
      return {user,devices:data<StoredDevice>(devices),notifications:data<NotificationRecord>(notifications)};
    })));
  }
  const companies:(CompanySummary|null)[]=[];
  for(let i=0;i<companiesDoc.docs.length;i+=10) companies.push(...await Promise.all(companiesDoc.docs.slice(i,i+10).map(d=>buildStoredCompanySummary(d.id))));
  const payments=sorted(data<StoredPayment>(paymentsDoc),p=>p.createdAt);
  const devices=bundles.flatMap(bundle=>bundle.devices).map(sanitizeDevice);
  const tickets=ticketsDoc.docs.map(d=>String(d.get('status')??'')).filter(Boolean);
  return {stats:{
    totalUsers:bundles.length,totalCompanies:companies.filter(Boolean).length,
    activeSubscriptions:bundles.filter(b=>b.user.subscription.status==='active').length,
    registeredDevices:devices.filter(d=>d.status==='active').length,
    openSupportTickets:tickets.filter(s=>!['Resolved','Closed','resolved','closed'].includes(s)).length,
    escalatedToAdminTickets:tickets.filter(s=>s==='Escalated to Admin').length,
    totalRevenue:Math.round(payments.filter(p=>p.status==='confirmed').reduce((s,p)=>s+p.totalAmount,0)*100)/100,
    currency:pricing.currency,criticalAlertsCount:auditDoc.docs.filter(d=>d.get('severity')==='critical').length,
  },pricing,users:bundles.map(b=>b.user),companies:companies.filter((c):c is CompanySummary=>c!==null),devices,
  deviceHistory:sorted(data<DeviceChangeRecord>(historyDoc),h=>h.changeDate).slice(0,100),
  payments:payments.slice(0,100).map(({metadata,...p})=>p),invoices:sorted(data<InvoiceRecord>(invoicesDoc),i=>i.issuedAt).slice(0,100),
  notifications:sorted(bundles.flatMap(b=>b.notifications),n=>n.createdAt).slice(0,80)};
}
export async function listStoredAuditLogs(){
  return data<SecurityAuditLogRecord>(await refs.securityAuditLogs().orderBy('timestamp','desc').limit(300).get());
}

// Per-user profile, palette and project operations.
export async function updateStoredCompanyProfile(uid:string,apply:(profile:StoredCompanyProfile)=>StoredCompanyProfile){
  const company=await transact(async tx=>{
    const {user}=await activeActor(tx,uid);
    const company=apply(user.company);
    if(Buffer.byteLength(JSON.stringify(company))>800000) return error(413,'Company logo/details are too large for Firestore. Please use a smaller logo.');
    tx.update(refs.user(uid),{company});
    return company;
  });
  return {company,user:await refreshed(uid)};
}
export async function readStoredPalette(uid:string){
  const snapshot=await refs.userPaletteLibrary(uid).get();
  return snapshot.exists && Array.isArray(snapshot.get('colors'))?snapshot.get('colors'):null;
}
export async function writeStoredPalette(uid:string,colors:unknown[]){
  if(Buffer.byteLength(JSON.stringify(colors))>800000) return error(413,'Palette library is too large for Firestore.');
  await transact(async tx=>{
    await activeActor(tx,uid);
    tx.set(refs.userPaletteLibrary(uid),{id:'library',userId:uid,colors,updatedAt:nowIso()});
  });
}
function projectGuard(uid:string){return refs.user(uid).collection('private').doc('projectState');}
function projectChunks(ref:FirebaseFirestore.DocumentReference){return ref.collection('chunks');}
function encodeProject(value:Record<string,unknown>){
  const json=JSON.stringify(value);
  const chunks:string[]=[];
  // Each chunk is < 600 KB UTF-8; no surrogate pair is split.
  for(let i=0;i<json.length;){
    let end=Math.min(i+180000,json.length);
    if(end<json.length && /[\uD800-\uDBFF]/.test(json[end-1])) end--;
    chunks.push(json.slice(i,end));i=end;
  }
  return {json,chunks};
}
async function loadProject(uid:string,projectId:string){
  return transact(async tx=>{
    const ref=refs.userProject(uid,projectId), snap=await tx.get(ref);
    if(!snap.exists)return null;
    const row=snap.data()!;
    if(typeof row.dataJson==='string')return JSON.parse(row.dataJson) as Record<string,unknown>;
    if(Number.isSafeInteger(row.chunkCount)&&row.chunkCount>0){
      const snapshot=await tx.get(projectChunks(ref));
      const docs=snapshot.docs.sort((a,b)=>Number(a.get('index'))-Number(b.get('index')));
      if(docs.length!==row.chunkCount||docs.some((d,n)=>d.get('index')!==n||typeof d.get('json')!=='string')) throw new Error('Incomplete project chunks.');
      return JSON.parse(docs.map(d=>d.get('json')).join('')) as Record<string,unknown>;
    }
    if(row.data && typeof row.data==='object')return row.data as Record<string,unknown>;
    // Older direct Firestore project format: preserve project content if found.
    if(Array.isArray(row.runs))return {...row,id:row.id??snap.id,updatedAt:typeof row.updatedAt==='string'?row.updatedAt:new Date(newest(row.updatedAt)).toISOString()};
    throw new Error('Unrecognised saved project format.');
  });
}
export async function listStoredProjects(uid:string){
  const snapshot=await refs.userProjects(uid).select('updatedAt').get();
  const list=await Promise.all(snapshot.docs.sort((a,b)=>newest(b.get('updatedAt'))-newest(a.get('updatedAt'))).map(d=>loadProject(uid,d.id)));
  return list.filter(p=>p!==null);
}
export async function saveStoredProject(uid:string,project:Record<string,unknown>){
  const projectId=safeDocumentId(String(project.id)), now=nowIso();
  const normalized={...project,id:projectId,updatedAt:now};
  const encoded=encodeProject(normalized);
  if(Buffer.byteLength(encoded.json)>8_000_000)return error(413,'Project exceeds the 8 MB atomic save limit.');
  await transact(async tx=>{
    const {user}=await activeActor(tx,uid);
    const ref=refs.userProject(uid,projectId), guard=projectGuard(uid);
    const [existing,projects,company,pricing,guardSnapshot,oldChunks]=await Promise.all([
      tx.get(ref),tx.get(refs.userProjects(uid).limit(1).select()),
      user.companyId?tx.get(refs.company(user.companyId)):Promise.resolve(null),
      tx.get(refs.pricingConfig()),tx.get(guard),tx.get(projectChunks(ref)),
    ]);
    if(user.companyId&&!company?.exists)return error(409,'Company account not found.');
    const sub=evaluateSubscriptionState((company?.get('subscription')??user.subscription),pricingFrom(pricing.data()).gracePeriodDays,projects.size);
    if(!existing.exists && !projects.empty && (sub.plan==='free'||sub.status==='expired'||sub.status==='cancelled'))
      return error(402,sub.status==='expired'?'Your subscription has expired. All existing saved projects are preserved — please renew to save additional projects.':'Your 1 free trial project is already saved. Subscribe Monthly or Annually to create and save unlimited projects.',sub.status==='expired'?'SUBSCRIPTION_EXPIRED':'SUBSCRIPTION_REQUIRED');
    const chunked=Buffer.byteLength(encoded.json)>700000;
    const record={id:projectId,userId:uid,companyId:user.companyId,updatedAt:now,
      ...(chunked?{chunkCount:encoded.chunks.length}:{dataJson:encoded.json})};
    tx.set(ref,record);
    const needed=new Set<string>();
    if(chunked)encoded.chunks.forEach((json,index)=>{
      const key=String(index).padStart(6,'0');needed.add(key);
      tx.set(projectChunks(ref).doc(key),{index,json});
    });
    for(const old of oldChunks.docs)if(!needed.has(old.id))tx.delete(old.ref);
    tx.set(guard,{updatedAt:now,revision:Number(guardSnapshot.get('revision')??0)+1},{merge:true});
  });
  return {project:normalized,user:await refreshed(uid)};
}
export async function deleteStoredProject(uid:string,projectId:string){
  safeDocumentId(projectId);
  await transact(async tx=>{
    await activeActor(tx,uid);
    const ref=refs.userProject(uid,projectId),guard=projectGuard(uid);
    const [snap,chunks,g]=await Promise.all([tx.get(ref),tx.get(projectChunks(ref)),tx.get(guard)]);
    if(snap.exists)tx.delete(ref);
    for(const doc of chunks.docs)tx.delete(doc.ref);
    tx.set(guard,{updatedAt:nowIso(),revision:Number(g.get('revision')??0)+1},{merge:true});
  });
  return refreshed(uid);
}
export async function simulateStoredExpiry(actorId:string,uid:string,days:number){
  await transact(async tx=>{
    const {user:actor}=await activeActor(tx,actorId,['admin']);
    const target=await targetUser(tx,uid);
    const subscription={plan:'monthly',status:'active',renewedAt:new Date(Date.now()-(30+days)*86400000).toISOString(),
      expiresAt:new Date(Date.now()-days*86400000).toISOString(),lastExpiryNoticeFor:null};
    // Company subscription is authoritative for company members.
    const ref=target.user.companyId?refs.company(target.user.companyId):target.ref;
    const source=await tx.get(ref);
    if(!source.exists)return error(404,'Subscription owner not found.');
    tx.update(ref,{subscription});
    audit(tx,{actorUserId:actor.id,actorEmail:actor.email,actorRole:'admin',eventType:'ADMIN_TEST_EXPIRE_SUBSCRIPTION',
      severity:'warning',summary:'Non-production subscription expiry simulation',details:`Target ${uid}; days past expiry ${days}`});
  });
  return getStoredUser(uid);
}
