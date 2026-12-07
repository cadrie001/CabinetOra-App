import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  LifeBuoy,
  LogOut,
  RefreshCw,
  Send,
  ShieldAlert,
  UserCheck,
} from 'lucide-react';
import {
  ApiError,
  apiAgentAcceptTicket,
  apiAgentAssignTicket,
  apiAgentGetTickets,
  apiAgentReplyTicket,
  apiAgentUpdateTicketStatus,
} from '../services/api';
import {
  AuthUser,
  SupportTicketRecord,
  SupportTicketStatus,
  UserRole,
} from '../types';
import { BrandLogo } from './BrandLogo';

interface SupportDashboardProps {
  user: AuthUser;
  embedded?: boolean;
  onLogout?: () => void;
}

const TICKET_STATUSES: SupportTicketStatus[] = [
  'New',
  'Waiting for Agent',
  'Assigned',
  'In Progress',
  'Waiting for Customer',
  'Escalated to Admin',
  'Resolved',
  'Closed',
];

type TicketWithCustomerMeta = SupportTicketRecord & {
  customerAccountStatus?: string;
  customerDeviceName?: string | null;
};

export const SupportDashboard: React.FC<SupportDashboardProps> = ({
  user,
  embedded = false,
  onLogout,
}) => {
  const [tickets, setTickets] = useState<TicketWithCustomerMeta[]>([]);
  const [agents, setAgents] = useState<
    { id: string; fullName: string; email: string; role: UserRole }[]
  >([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<string>('');
  const [replyText, setReplyText] = useState('');
  const [isInternalNote, setIsInternalNote] = useState(false);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiAgentGetTickets({
        status: statusFilter || undefined,
        category: categoryFilter || undefined,
      });
      setTickets(res.tickets);
      setAgents(res.agents);
      if (!selectedId && res.tickets[0]) {
        setSelectedId(res.tickets[0].id);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load support tickets.');
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, selectedId, statusFilter]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets]);

  const selectedTicket = tickets.find((t) => t.id === selectedId) ?? tickets[0] ?? null;

  const replaceUpdatedTicket = (updated: SupportTicketRecord) => {
    setTickets((prev) => prev.map((t) => (t.id === updated.id ? { ...t, ...updated } : t)));
  };

  const handleAccept = async (ticketId: string) => {
    setActionBusy(true);
    setError(null);
    try {
      const res = await apiAgentAcceptTicket(ticketId);
      replaceUpdatedTicket(res.ticket);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to accept ticket.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !replyText.trim()) return;
    setActionBusy(true);
    setError(null);
    try {
      const res = await apiAgentReplyTicket(selectedTicket.id, replyText.trim(), isInternalNote);
      replaceUpdatedTicket(res.ticket);
      setReplyText('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to send reply.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleStatusChange = async (nextStatus: SupportTicketStatus) => {
    if (!selectedTicket) return;
    setActionBusy(true);
    setError(null);
    try {
      const res = await apiAgentUpdateTicketStatus(selectedTicket.id, nextStatus);
      replaceUpdatedTicket(res.ticket);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update status.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleAssignAgent = async (agentId: string) => {
    if (!selectedTicket || !agentId) return;
    setActionBusy(true);
    setError(null);
    try {
      const res = await apiAgentAssignTicket(selectedTicket.id, agentId);
      replaceUpdatedTicket(res.ticket);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reassign ticket.');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div
      className={`${
        embedded ? 'h-full' : 'min-h-screen w-screen'
      } bg-[#F5F7FA] dark:bg-[#0B1320] text-[#172B45] dark:text-slate-100 flex flex-col`}
    >
      {!embedded && (
        <header className="h-14 px-4 sm:px-6 border-b-2 border-[#F36C0B] bg-[#082D5B] text-white flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <BrandLogo variant="compact" tone="dark" />
            <div className="hidden sm:block h-5 w-px bg-white/20 shrink-0" />
            <div className="flex items-center gap-2">
              <LifeBuoy className="w-4 h-4 text-[#F36C0B] shrink-0" />
              <div>
                <div className="font-display text-sm font-bold">
                  Support Staff Workspace
                </div>
                <div className="text-[11px] text-slate-300">
                  {user.fullName} · {user.email}
                </div>
              </div>
            </div>
          </div>
          {onLogout && (
            <button
              type="button"
              onClick={onLogout}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-white/20 text-slate-200 text-xs font-medium hover:bg-white/10 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          )}
        </header>
      )}

      {error && (
        <div className="mx-4 mt-3 px-3.5 py-2 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-4 p-4 min-h-0 overflow-hidden">
        {/* Left Queue */}
        <div className="lg:col-span-4 rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] flex flex-col overflow-hidden">
          <div className="p-3 border-b border-zinc-200 dark:border-zinc-800 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold">Customer Enquiries &amp; Escalations</span>
              <button
                type="button"
                onClick={() => void loadTickets()}
                className="p-1.5 rounded-lg border border-zinc-200 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 cursor-pointer"
                title="Refresh Queue"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
              >
                <option value="">All Statuses</option>
                {TICKET_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
              >
                <option value="">All Categories</option>
                <option value="general">General</option>
                <option value="design_help">Design Help</option>
                <option value="cutting_list">Cutting List</option>
                <option value="payment">Payment</option>
                <option value="security">Security</option>
                <option value="missing_data">Missing Data</option>
                <option value="bug">Bug / Malfunction</option>
              </select>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-zinc-100 dark:divide-zinc-800">
            {tickets.length === 0 ? (
              <div className="p-6 text-center text-xs text-zinc-500">
                No tickets match the current filters.
              </div>
            ) : (
              tickets.map((t) => {
                const active = selectedTicket?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setSelectedId(t.id)}
                    className={`w-full text-left p-3.5 space-y-1 hover:bg-[#F5F7FA] dark:hover:bg-[#1A2942] cursor-pointer ${
                      active ? 'bg-[#0756A5]/10 dark:bg-[#0756A5]/20 border-l-2 border-[#F36C0B]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#0756A5] dark:text-[#F36C0B]">
                        {t.ticketNumber}
                      </span>
                      <span className="text-[11px] font-medium text-zinc-500">{t.status}</span>
                    </div>
                    <div className="text-xs font-semibold truncate">{t.subject}</div>
                    <div className="text-[11px] text-zinc-500 flex items-center justify-between gap-2">
                      <span className="truncate">
                        {t.userName} ({t.category})
                      </span>
                      <span className="shrink-0 font-mono">
                        {new Date(t.updatedAt).toLocaleDateString()}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Detail Workspace */}
        <div className="lg:col-span-8 rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] flex flex-col overflow-hidden">
          {!selectedTicket ? (
            <div className="flex-1 flex items-center justify-center text-xs text-zinc-500 p-8">
              Select a support ticket from the queue to inspect AI handover history and reply.
            </div>
          ) : (
            <>
              <div className="p-4 border-b border-[#E2E8F0] dark:border-[#1E2E47] space-y-3">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#F36C0B]">
                        {selectedTicket.ticketNumber}
                      </span>
                      <span className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {selectedTicket.subject}
                      </span>
                    </div>
                    <div className="text-xs text-zinc-500 mt-0.5">
                      Customer: <strong>{selectedTicket.userName}</strong> ({selectedTicket.userEmail}) · {selectedTicket.companyName} · {selectedTicket.subscriptionSummary}
                    </div>
                    <div className="text-[11px] text-zinc-500 font-mono mt-0.5">
                      Escalation Reason: {selectedTicket.escalationReason} · Device: {selectedTicket.customerDeviceName ?? 'None'}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {selectedTicket.status === 'Waiting for Agent' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleAccept(selectedTicket.id)}
                        className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <UserCheck className="w-3.5 h-3.5" />
                        <span>Accept Ticket</span>
                      </button>
                    )}

                    <select
                      value={selectedTicket.status}
                      disabled={actionBusy}
                      onChange={(e) => void handleStatusChange(e.target.value as SupportTicketStatus)}
                      className="h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs font-medium"
                    >
                      {TICKET_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>

                    <select
                      value={selectedTicket.assignedAgentId ?? ''}
                      disabled={actionBusy}
                      onChange={(e) => void handleAssignAgent(e.target.value)}
                      className="h-8 px-2 rounded-lg border border-zinc-200 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-800 text-xs"
                    >
                      <option value="">Assign Agent...</option>
                      {agents.map((ag) => (
                        <option key={ag.id} value={ag.id}>
                          {ag.fullName} ({ag.role})
                        </option>
                      ))}
                    </select>

                    {selectedTicket.status !== 'Escalated to Admin' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleStatusChange('Escalated to Admin')}
                        className="h-8 px-2.5 rounded-lg border border-[#F36C0B]/50 text-[#F36C0B] hover:bg-[#F36C0B]/10 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>Escalate to Admin</span>
                      </button>
                    )}

                    {selectedTicket.status !== 'Resolved' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() => void handleStatusChange('Resolved')}
                        className="h-8 px-2.5 rounded-lg border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Resolve</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Conversation History */}
              <div className="flex-1 overflow-y-auto p-4 space-y-2.5 bg-[#F5F7FA] dark:bg-[#0B1320]">
                {(selectedTicket.messages ?? []).map((msg) => (
                  <div
                    key={msg.id}
                    className={`rounded-xl p-3 text-xs space-y-1 border ${
                      msg.isInternalNote
                        ? 'border-[#F36C0B]/40 bg-[#F36C0B]/10 dark:bg-[#F36C0B]/15'
                        : msg.senderRole === 'customer'
                          ? 'border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E]'
                          : msg.senderRole === 'system'
                            ? 'border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#1A2942]'
                            : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/20'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-zinc-600 dark:text-zinc-400">
                      <span>
                        {msg.senderName} ({msg.senderRole}
                        {msg.isInternalNote ? ' · INTERNAL NOTE — HIDDEN FROM CUSTOMER' : ''})
                      </span>
                      <span className="font-mono font-normal">
                        {new Date(msg.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <div className="text-[#172B45] dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                      {msg.body}
                    </div>
                  </div>
                ))}
              </div>

              {/* Reply Box */}
              <form
                onSubmit={handleSendReply}
                className="p-3.5 border-t border-[#E2E8F0] dark:border-[#1E2E47] space-y-2"
              >
                <div className="flex items-center justify-between text-xs">
                  <label className="inline-flex items-center gap-2 cursor-pointer text-zinc-600 dark:text-zinc-300">
                    <input
                      type="checkbox"
                      checked={isInternalNote}
                      onChange={(e) => setIsInternalNote(e.target.checked)}
                      className="rounded border-zinc-300 text-[#F36C0B]"
                    />
                    <AlertTriangle className="w-3.5 h-3.5 text-[#F36C0B]" />
                    <span>Save as internal staff note (hidden from customer)</span>
                  </label>
                </div>
                <div className="flex gap-2">
                  <textarea
                    rows={2}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={
                      isInternalNote
                        ? 'Write internal troubleshooting notes for staff/admin...'
                        : 'Write reply to customer (sends email & in-app notification)...'
                    }
                    className="flex-1 p-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0B1320] text-xs"
                  />
                  <button
                    type="submit"
                    disabled={actionBusy || !replyText.trim()}
                    className="px-4 rounded-xl bg-[#F36C0B] hover:bg-[#D95D04] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>{isInternalNote ? 'Save Note' : 'Send Reply'}</span>
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
