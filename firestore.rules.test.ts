/**
 * Phase 0: Payload-First Security Test Suite Specification for CABINETORA Firestore Rules
 * Verifies the 12 "Dirty Dozen" adversarial payloads defined in security_spec.md.
 */

export interface DirtyPayloadCase {
  id: number;
  name: string;
  collectionPath: string;
  operation: 'create' | 'update' | 'get' | 'list';
  actor: {
    uid: string;
    email: string;
    emailVerified: boolean;
  };
  payload?: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedByRule: string;
}

export const DIRTY_DOZEN_PAYLOADS: DirtyPayloadCase[] = [
  {
    id: 1,
    name: 'Privilege escalation on user creation (self-assigned admin role)',
    collectionPath: '/users/user_a',
    operation: 'create',
    actor: { uid: 'user_a', email: 'attacker@example.com', emailVerified: true },
    payload: {
      uid: 'user_a',
      displayName: 'Attacker',
      accountType: 'individual',
      role: 'admin',
      status: 'active',
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "data.role == 'client'",
  },
  {
    id: 2,
    name: 'Shadow Update adding ghost field isAdmin',
    collectionPath: '/users/user_a',
    operation: 'update',
    actor: { uid: 'user_a', email: 'user@example.com', emailVerified: true },
    payload: {
      displayName: 'Legit User',
      isAdmin: true,
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'hasOnly([...]) and affectedKeys().hasOnly([...])',
  },
  {
    id: 3,
    name: 'PII blanket read across tenant boundary',
    collectionPath: '/users/victim_b/private/info',
    operation: 'get',
    actor: { uid: 'user_a', email: 'user@example.com', emailVerified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isOwner(userId) || isAdmin()',
  },
  {
    id: 4,
    name: 'Client attempts to self-upgrade subscriptionPlan to annual',
    collectionPath: '/users/user_a/private/info',
    operation: 'update',
    actor: { uid: 'user_a', email: 'user@example.com', emailVerified: true },
    payload: {
      subscriptionPlan: 'annual',
      subscriptionStatus: 'active',
    },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().subscriptionPlan == existing().subscriptionPlan',
  },
  {
    id: 5,
    name: 'Path ID poisoning exceeding 128 characters',
    collectionPath: `/users/user_a/projects/${'x'.repeat(200)}`,
    operation: 'create',
    actor: { uid: 'user_a', email: 'user@example.com', emailVerified: true },
    payload: { id: 'x'.repeat(200), ownerId: 'user_a', name: 'Overflow' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidId(projectId)',
  },
  {
    id: 6,
    name: 'Project identity spoofing (ownerId mismatch)',
    collectionPath: '/users/user_a/projects/proj_1',
    operation: 'create',
    actor: { uid: 'user_a', email: 'user@example.com', emailVerified: true },
    payload: { id: 'proj_1', ownerId: 'victim_b', name: 'Spoofed' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'data.ownerId == userId',
  },
  {
    id: 7,
    name: 'Total Array Guarding violation (runs list > 50 or invalid element type)',
    collectionPath: '/users/user_a/projects/proj_2',
    operation: 'create',
    actor: { uid: 'user_a', email: 'user@example.com', emailVerified: true },
    payload: { id: 'proj_2', ownerId: 'user_a', runs: ['malformed_string'] },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'data.runs.size() <= 50 && (data.runs.size() == 0 || data.runs[0] is map)',
  },
  {
    id: 8,
    name: 'Timestamp forgery (createdAt != request.time)',
    collectionPath: '/users/user_a/projects/proj_3',
    operation: 'create',
    actor: { uid: 'user_a', email: 'user@example.com', emailVerified: true },
    payload: { id: 'proj_3', ownerId: 'user_a', createdAt: '1999-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'data.createdAt == request.time && data.updatedAt == request.time',
  },
  {
    id: 9,
    name: 'Email spoofing attack with unverified email claim',
    collectionPath: '/admins/user_spoof',
    operation: 'create',
    actor: { uid: 'user_spoof', email: 'tafadzwabamusi@gmail.com', emailVerified: false },
    payload: { uid: 'user_spoof', email: 'tafadzwabamusi@gmail.com' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
  {
    id: 10,
    name: 'Unscoped list query on supportTickets collection',
    collectionPath: '/supportTickets',
    operation: 'list',
    actor: { uid: 'user_a', email: 'user@example.com', emailVerified: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isAdmin() || resource.data.ownerId == request.auth.uid',
  },
  {
    id: 11,
    name: 'Terminal state mutation on closed support ticket by non-admin',
    collectionPath: '/supportTickets/tkt_closed',
    operation: 'update',
    actor: { uid: 'user_a', email: 'user@example.com', emailVerified: true },
    payload: { status: 'open' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "existing().status != 'closed'",
  },
  {
    id: 12,
    name: 'Reactivating a revoked device without admin privileges',
    collectionPath: '/users/user_a/devices/dev_revoked',
    operation: 'update',
    actor: { uid: 'user_a', email: 'user@example.com', emailVerified: true },
    payload: { status: 'active' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "existing().status != 'revoked'",
  },
];
