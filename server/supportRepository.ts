import crypto from 'node:crypto';
import { adminDb } from './firebaseAdmin.ts';
import {
  firestoreRefs,
  runFirestoreTransaction,
  getActiveStoredDevice,
} from './firestoreRepository.ts';

import type { StoredUser } from './store.ts';
import type {
  NotificationRecord,
  SupportTicketRecord,
  SupportMessageRecord,
  SupportTicketStatus,
  SupportCategory,
  UserRole,
} from '../src/types.ts';

const OPEN_STATUSES: SupportTicketStatus[] = [
  'Waiting for Agent',
  'Assigned',
  'In Progress',
  'Waiting for Customer',
  'Escalated to Admin',
];

export class SupportRepositoryError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function validId(id: string): boolean {
  return Boolean(id && !id.includes('/') && id !== '.' && id !== '..');
}

function isHumanTicketOpen(ticket: SupportTicketRecord): boolean {
  return OPEN_STATUSES.includes(ticket.status);
}

function newestFirst(a: SupportTicketRecord, b: SupportTicketRecord) {
  return b.createdAt.localeCompare(a.createdAt);
}

function supportGuard(uid: string) {
  return firestoreRefs.user(uid).collection('private').doc('supportState');
}

function queueNotification(
  tx: FirebaseFirestore.Transaction,
  params: Omit<NotificationRecord, 'id' | 'channel' | 'read' | 'createdAt'>,
  now: string,
) {
  for (const channel of ['email', 'in_app'] as const) {
    const ref = firestoreRefs.userNotifications(params.userId).doc();

    tx.create(ref, {
      ...params,
      id: ref.id,
      channel,
      createdAt: now,
      read: channel === 'email',
    });
  }
}

async function readTicketMessages(
  ticketId: string,
  includeInternal: boolean,
): Promise<SupportMessageRecord[]> {
  const snapshot = await firestoreRefs.supportMessages(ticketId).get();

  return snapshot.docs
    .map(doc => doc.data() as SupportMessageRecord & {
      supportOrder?: number;
    })
    .filter(message => includeInternal || message.isInternalNote === false)
    .sort((a, b) =>
      a.createdAt.localeCompare(b.createdAt) ||
      (a.supportOrder ?? Number.MAX_SAFE_INTEGER) -
      (b.supportOrder ?? Number.MAX_SAFE_INTEGER) ||
      a.id.localeCompare(b.id)
    )
    .map(({ supportOrder, ...message }) => message);
}

async function hydrateTicket(
  ticket: SupportTicketRecord,
  includeInternal: boolean,
): Promise<SupportTicketRecord> {
  return {
    ...ticket,
    messages: await readTicketMessages(ticket.id, includeInternal),
  };
}

export async function listStoredNotifications(uid: string) {
  const snapshot = await firestoreRefs.userNotifications(uid)
    .orderBy('createdAt', 'desc')
    .limit(60)
    .get();

  return snapshot.docs.map(doc => doc.data() as NotificationRecord);
}

export async function markStoredNotificationsRead(
  uid: string,
  targetId: string | null,
): Promise<void> {
  const collection = firestoreRefs.userNotifications(uid);

  if (targetId) {
    if (!validId(targetId)) return;

    const ref = collection.doc(targetId);

    await runFirestoreTransaction(async tx => {
      const snapshot = await tx.get(ref);

      if (snapshot.exists && snapshot.get('userId') === uid) {
        tx.update(ref, { read: true });
      }
    });

    return;
  }

  const snapshot = await collection.where('read', '==', false).get();

  for (let offset = 0; offset < snapshot.docs.length; offset += 400) {
    const batch = adminDb.batch();

    for (const doc of snapshot.docs.slice(offset, offset + 400)) {
      if (doc.get('userId') === uid) {
        batch.update(doc.ref, { read: true });
      }
    }

    await batch.commit();
  }
}

export async function listStoredCustomerTickets(uid: string) {
  const snapshot = await firestoreRefs.supportTickets()
    .where('userId', '==', uid)
    .get();

  const tickets = await Promise.all(
    snapshot.docs
      .map(doc => doc.data() as SupportTicketRecord)
      .sort(newestFirst)
      .map(ticket => hydrateTicket(ticket, false)),
  );

  return {
    tickets,
    activeHumanTicket: tickets.find(isHumanTicketOpen) ?? null,
  };
}

async function readOpenTicketInTransaction(
  tx: FirebaseFirestore.Transaction,
  uid: string,
  excludeId?: string,
): Promise<SupportTicketRecord | null> {
  const [, snapshot] = await Promise.all([
    tx.get(supportGuard(uid)),
    tx.get(
      firestoreRefs.supportTickets().where('userId', '==', uid),
    ),
  ]);

  return snapshot.docs
    .map(doc => doc.data() as SupportTicketRecord)
    .filter(ticket =>
      ticket.id !== excludeId && isHumanTicketOpen(ticket),
    )
    .sort(newestFirst)[0] ?? null;
}

function appendCustomerMessage(
  tx: FirebaseFirestore.Transaction,
  ticket: SupportTicketRecord,
  user: StoredUser,
  body: string,
  now: string,
): SupportTicketRecord {
  const message: SupportMessageRecord = {
    id: `msg_${crypto.randomUUID()}`,
    ticketId: ticket.id,
    senderRole: 'customer',
    senderId: user.id,
    senderName: user.fullName,
    body,
    isInternalNote: false,
    createdAt: now,
  };

  const nextStatus: SupportTicketStatus =
    ticket.status === 'Waiting for Customer'
      ? 'In Progress'
      : ticket.status;

  tx.create(
    firestoreRefs.supportMessage(ticket.id, message.id),
    message,
  );

  tx.update(firestoreRefs.supportTicket(ticket.id), {
    status: nextStatus,
    updatedAt: now,
  });

  tx.set(supportGuard(user.id), { updatedAt: now }, { merge: true });

  return {
    ...ticket,
    status: nextStatus,
    updatedAt: now,
  };
}

export async function appendToStoredOpenTicket(
  user: StoredUser,
  body: string,
): Promise<SupportTicketRecord | null> {
  const result = await runFirestoreTransaction(async tx => {
    const ticket = await readOpenTicketInTransaction(tx, user.id);

    if (!ticket) return null;

    return appendCustomerMessage(
      tx,
      ticket,
      user,
      body,
      new Date().toISOString(),
    );
  });

  return result ? hydrateTicket(result, false) : null;
}

async function allocateTicketNumber(
  tx: FirebaseFirestore.Transaction,
  now: string,
): Promise<string> {
  const ref = firestoreRefs.counter('supportTickets');
  const snapshot = await tx.get(ref);
  let current = Number(snapshot.get('value') ?? 0);

  if (!Number.isSafeInteger(current) || current < 0) {
    throw new Error('Invalid support ticket counter.');
  }

  // Initialise safely against previously migrated ticket references.
  if (snapshot.get('supportSequenceInitialised') !== true) {
    const existing = await tx.get(firestoreRefs.supportTickets());

    current = Math.max(current, existing.size);

    for (const doc of existing.docs) {
      const match = /^TL-\d{4}-(\d+)$/.exec(
        String(doc.get('ticketNumber') ?? ''),
      );

      if (match) {
        const value = Number(match[1]);

        if (Number.isSafeInteger(value)) {
          current = Math.max(current, value);
        }
      }
    }
  }

  const next = current + 1;

  if (!Number.isSafeInteger(next)) {
    throw new Error('Support ticket counter exhausted.');
  }

  tx.set(ref, {
    value: next,
    supportSequenceInitialised: true,
    updatedAt: now,
  }, { merge: true });

  return `TL-${new Date(now).getFullYear()}-${String(next).padStart(4, '0')}`;
}

export async function createOrReuseStoredSupportTicket(params: {
  user: StoredUser;
  role: UserRole;
  subscriptionSummary: string;
  category: SupportCategory;
  reason: string;
  latestMessage: string;
  history: {
    senderRole: 'customer' | 'ai';
    body: string;
    createdAt?: string;
  }[];
  stepsAttempted: string[];
  errorContext?: string;
}) {
  const result = await runFirestoreTransaction(async tx => {
    const existing = await readOpenTicketInTransaction(
      tx,
      params.user.id,
    );

    const now = new Date().toISOString();

    if (existing) {
      const ticket = appendCustomerMessage(
        tx,
        existing,
        params.user,
        params.latestMessage,
        now,
      );

      return {
        created: false,
        ticket,
        handoverBody: `Your message has been added to open support ticket ${ticket.ticketNumber}. A Takelight support agent will continue from here.`,
      };
    }

    const ticketNumber = await allocateTicketNumber(tx, now);
    const ticketId = `tkt_${crypto.randomUUID()}`;
    const user = params.user;

    const ticket: SupportTicketRecord = {
      id: ticketId,
      ticketNumber,
      userId: user.id,
      userEmail: user.email,
      userName: user.fullName,
      companyName: user.company.organisationName || 'Individual',
      subscriptionSummary: params.subscriptionSummary,
      category: params.category,
      subject: params.latestMessage.slice(0, 80) || 'Support Escalation',
      status: 'Waiting for Agent',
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

    tx.create(firestoreRefs.supportTicket(ticketId), ticket);

    let supportOrder = 0;

    for (const item of params.history.slice(-100)) {
      const id = `msg_${crypto.randomUUID()}`;

      tx.create(firestoreRefs.supportMessage(ticketId, id), {
        id,
        ticketId,
        senderRole: item.senderRole,
        senderId: item.senderRole === 'customer' ? user.id : null,
        senderName: item.senderRole === 'customer'
          ? user.fullName
          : 'Takelight AI Assistant',
        body: item.body,
        isInternalNote: false,
        createdAt: item.createdAt || now,
        supportOrder: supportOrder++,
      });
    }

    const customerMessageId = `msg_${crypto.randomUUID()}`;

    tx.create(
      firestoreRefs.supportMessage(ticketId, customerMessageId),
      {
        id: customerMessageId,
        ticketId,
        senderRole: 'customer',
        senderId: user.id,
        senderName: user.fullName,
        body: params.latestMessage,
        isInternalNote: false,
        createdAt: now,
        supportOrder: supportOrder++,
      },
    );

    const handoverBody =
      `I’m transferring your enquiry to our human support team. Your support reference number is ${ticketNumber}. Our team will continue from where the AI assistant left off.`;

    const systemMessageId = `msg_${crypto.randomUUID()}`;

    tx.create(
      firestoreRefs.supportMessage(ticketId, systemMessageId),
      {
        id: systemMessageId,
        ticketId,
        senderRole: 'system',
        senderId: null,
        senderName: 'Takelight Support System',
        body: handoverBody,
        isInternalNote: false,
        createdAt: now,
        supportOrder: supportOrder++,
      },
    );

    queueNotification(tx, {
      userId: user.id,
      recipientEmail: user.email,
      category: 'support_ticket',
      subject: `Support Ticket ${ticketNumber} Opened`,
      bodyPreview: `Your enquiry was transferred to Takelight human support (${ticketNumber}). Reason: ${params.reason}`,
    }, now);

    const auditRef = firestoreRefs.securityAuditLogs().doc();

    tx.create(auditRef, {
      id: auditRef.id,
      timestamp: now,
      actorUserId: user.id,
      actorEmail: user.email,
      actorRole: params.role,
      eventType: 'AI_SUPPORT_ESCALATED_TO_HUMAN',
      severity: params.category === 'security' ? 'warning' : 'info',
      summary: `Support ticket ${ticketNumber} created via AI handover`,
      details: `Category: ${params.category}; Reason: ${params.reason}`,
    });

    tx.set(supportGuard(user.id), {
      updatedAt: now,
    }, { merge: true });

    return {
      created: true,
      ticket,
      handoverBody,
    };
  });

  return {
    ...result,
    ticket: await hydrateTicket(result.ticket, false),
  };
}

export async function listStoredAgentWorkspace(
  statusFilter: string,
  categoryFilter: string,
) {
  const [ticketSnapshot, userSnapshot, roleSnapshot] =
    await Promise.all([
      firestoreRefs.supportTickets().get(),
      firestoreRefs.users().get(),
      firestoreRefs.userRoles().get(),
    ]);

  const users = new Map(
    userSnapshot.docs.map(doc => [doc.id, doc.data()]),
  );

  const roles = new Map(
    roleSnapshot.docs.map(doc => [doc.id, doc.get('role')]),
  );

  const tickets = await Promise.all(
    ticketSnapshot.docs
      // Direct Firebase social-login tickets have a different owner/status schema.
      .filter(doc => typeof doc.get('userId') === 'string' && typeof doc.get('createdAt') === 'string' && !doc.get('ownerId'))
      .map(doc => doc.data() as SupportTicketRecord)
      .filter(ticket => !statusFilter || ticket.status === statusFilter)
      .filter(ticket => !categoryFilter || ticket.category === categoryFilter)
      .sort(newestFirst)
      .map(async ticket => {
        const customer = users.get(ticket.userId);
        const device = await getActiveStoredDevice(ticket.userId, roles.get(ticket.userId) === 'admin' || (!roles.has(ticket.userId) && customer?.role === 'admin') ? 'admin' : undefined);

        return {
          ...ticket,
          customerAccountStatus: customer?.status ?? 'unknown',
          customerDeviceName: device?.deviceName ?? null,
          messages: await readTicketMessages(ticket.id, true),
        };
      }),
  );

  const agents = userSnapshot.docs
    .filter(doc => doc.get('id') === doc.id)
    .map(doc => ({
      id: doc.id,
      fullName: String(doc.get('fullName') ?? ''),
      email: String(doc.get('email') ?? ''),
      role: roles.get(doc.id) ?? doc.get('role'),
      status: doc.get('status'),
    }))
    .filter(agent =>
      agent.status === 'active' &&
      (agent.role === 'support_staff' || agent.role === 'admin'),
    )
    .map(({ status, ...agent }) => agent);

  return { tickets, agents };
}

type TicketAction =
  | { type: 'accept' }
  | { type: 'reply'; body: string; isInternalNote: boolean }
  | { type: 'status'; status: SupportTicketStatus }
  | { type: 'assign'; agentId: string };

export async function mutateStoredSupportTicket(params: {
  ticketId: string;
  actorId: string;
  action: TicketAction;
}): Promise<SupportTicketRecord> {
  if (!validId(params.ticketId)) {
    throw new SupportRepositoryError(404, 'Ticket not found.');
  }

  const result = await runFirestoreTransaction(async tx => {
    const ref = firestoreRefs.supportTicket(params.ticketId);
    const [ticketSnapshot, actorSnapshot, roleSnapshot] =
      await Promise.all([
        tx.get(ref),
        tx.get(firestoreRefs.user(params.actorId)),
        tx.get(firestoreRefs.userRole(params.actorId)),
      ]);

    if (!ticketSnapshot.exists) {
      throw new SupportRepositoryError(404, 'Ticket not found.');
    }

    const actorRole = roleSnapshot.exists
      ? roleSnapshot.get('role')
      : actorSnapshot.get('role');

    if (
      !actorSnapshot.exists ||
      actorSnapshot.get('status') !== 'active' ||
      !['support_staff', 'admin'].includes(actorRole)
    ) {
      throw new SupportRepositoryError(403, 'Support access required.');
    }

    if (ticketSnapshot.get('ownerId') || typeof ticketSnapshot.get('userId') !== 'string' || typeof ticketSnapshot.get('createdAt') !== 'string') {
      throw new SupportRepositoryError(409, 'This ticket uses the direct Firebase support schema.');
    }
    const ticket = ticketSnapshot.data() as SupportTicketRecord;
    const actorName = String(actorSnapshot.get('fullName') ?? '');
    const now = new Date().toISOString();
    const action = params.action;

    let targetName = '';

    if (action.type === 'assign') {
      if (!validId(action.agentId)) {
        throw new SupportRepositoryError(404, 'Agent not found.');
      }

      const [target, targetRoleSnapshot] = await Promise.all([
        tx.get(firestoreRefs.user(action.agentId)),
        tx.get(firestoreRefs.userRole(action.agentId)),
      ]);

      const targetRole = targetRoleSnapshot.exists
        ? targetRoleSnapshot.get('role')
        : target.get('role');

      if (
        !target.exists ||
        target.get('status') !== 'active' ||
        !['support_staff', 'admin'].includes(targetRole)
      ) {
        throw new SupportRepositoryError(
          400,
          'Target must be an active support agent or administrator.',
        );
      }

      targetName = String(target.get('fullName') ?? '');
    }

    const patch: Partial<SupportTicketRecord> = {
      updatedAt: now,
    };

    let message: Omit<
      SupportMessageRecord,
      'id' | 'ticketId' | 'createdAt'
    > | null = null;

    let notification: Omit<
      NotificationRecord,
      'id' | 'channel' | 'read' | 'createdAt'
    > | null = null;

    if (action.type === 'accept') {
      patch.assignedAgentId = params.actorId;
      patch.assignedAgentName = actorName;
      patch.status = 'Assigned';

      message = {
        senderRole: 'system',
        senderId: params.actorId,
        senderName: 'Takelight Support System',
        body: `${actorName} accepted ticket ${ticket.ticketNumber}.`,
        isInternalNote: false,
      };
    }

    if (action.type === 'reply') {
      if (!ticket.assignedAgentId) {
        patch.assignedAgentId = params.actorId;
        patch.assignedAgentName = actorName;
      }

      if (
        !action.isInternalNote &&
        ['Waiting for Agent', 'Assigned', 'New'].includes(ticket.status)
      ) {
        patch.status = 'In Progress';
      }

      message = {
        senderRole: actorRole === 'admin' ? 'admin' : 'agent',
        senderId: params.actorId,
        senderName: actorName,
        body: action.body,
        isInternalNote: action.isInternalNote,
      };

      if (!action.isInternalNote) {
        notification = {
          userId: ticket.userId,
          recipientEmail: ticket.userEmail,
          category: 'support_reply',
          subject: `New reply on Ticket ${ticket.ticketNumber}`,
          bodyPreview: `${actorName} replied to your support ticket ${ticket.ticketNumber}: "${action.body.slice(0, 140)}"`,
        };
      }
    }

    if (action.type === 'status') {
      patch.status = action.status;
      patch.resolvedAt =
        ['Resolved', 'Closed'].includes(action.status) ? now : null;

      message = {
        senderRole: 'system',
        senderId: params.actorId,
        senderName: 'Takelight Support System',
        body: `Ticket status changed to "${action.status}" by ${actorName}.`,
        isInternalNote: false,
      };

      if (
        ['Resolved', 'Closed', 'Escalated to Admin'].includes(action.status)
      ) {
        notification = {
          userId: ticket.userId,
          recipientEmail: ticket.userEmail,
          category: 'support_status',
          subject: `Ticket ${ticket.ticketNumber} status: ${action.status}`,
          bodyPreview: action.status === 'Resolved'
            ? `Your support ticket ${ticket.ticketNumber} has been marked Resolved. Future chat questions will start with Takelight AI.`
            : `Your support ticket ${ticket.ticketNumber} is now ${action.status}.`,
        };
      }
    }

    if (action.type === 'assign') {
      patch.assignedAgentId = action.agentId;
      patch.assignedAgentName = targetName;
      patch.status = 'Assigned';
    }

    const nextStatus = patch.status ?? ticket.status;

    if (!isHumanTicketOpen(ticket) && OPEN_STATUSES.includes(nextStatus)) {
      const existing = await readOpenTicketInTransaction(
        tx,
        ticket.userId,
        ticket.id,
      );

      if (existing) {
        throw new SupportRepositoryError(
          409,
          'This customer already has another open human support ticket.',
        );
      }
    } else {
      await tx.get(supportGuard(ticket.userId));
    }

    // All reads are completed before writes.
    tx.update(ref, patch);

    tx.set(supportGuard(ticket.userId), {
      updatedAt: now,
    }, { merge: true });

    if (message) {
      const id = `msg_${crypto.randomUUID()}`;

      tx.create(firestoreRefs.supportMessage(ticket.id, id), {
        ...message,
        id,
        ticketId: ticket.id,
        createdAt: now,
      });
    }

    if (notification) {
      queueNotification(tx, notification, now);
    }

    return { ...ticket, ...patch };
  });

  return hydrateTicket(result, true);
}
