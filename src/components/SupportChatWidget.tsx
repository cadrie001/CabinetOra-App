import React, { useEffect, useRef, useState } from 'react';
import { LifeBuoy, MessageSquare, Send, UserRoundCheck, X } from 'lucide-react';
import { auth } from '../firebase';
import {
  fsAppendTicketMessage,
  fsCreateSupportTicket,
  fsGetMyTickets,
  isFirebaseSessionActive,
} from '../services/firebaseBackend';
import {
  ApiError,
  apiEscalateToHuman,
  apiGetMyTickets,
  apiSendSupportChat,
} from '../services/api';
import { SupportTicketRecord } from '../types';

interface LocalChatEntry {
  id: string;
  senderRole: 'customer' | 'ai' | 'agent' | 'admin' | 'system';
  senderName: string;
  body: string;
  createdAt: string;
}

const WELCOME_GREETING: LocalChatEntry = {
  id: 'welcome_greeting',
  senderRole: 'ai',
  senderName: 'CABINETORA AI Assistant',
  body: 'Hello! Welcome to CABINETORA Support. How can I help you today?',
  createdAt: new Date().toISOString(),
};

interface SupportChatWidgetProps {
  open?: boolean;
  onOpenChange?: (nextOpen: boolean) => void;
}

export const SupportChatWidget: React.FC<SupportChatWidgetProps> = ({
  open: controlledOpen,
  onOpenChange,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const open = controlledOpen !== undefined ? controlledOpen : internalOpen;
  const setOpen = (next: boolean) => {
    setInternalOpen(next);
    onOpenChange?.(next);
  };
  const [messages, setMessages] = useState<LocalChatEntry[]>([WELCOME_GREETING]);
  const [activeTicket, setActiveTicket] = useState<SupportTicketRecord | null>(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const syncTickets = async () => {
    try {
      if (isFirebaseSessionActive() && auth.currentUser) {
        const list = await fsGetMyTickets(auth.currentUser.uid);
        const latest = list.find((t) => t.status !== 'Closed') ?? null;
        setActiveTicket(latest);
        if (latest?.messages && latest.messages.length > 0) {
          setMessages([
            WELCOME_GREETING,
            ...latest.messages.map((m) => ({
              id: m.id,
              senderRole: m.senderRole,
              senderName: m.senderName,
              body: m.body,
              createdAt: m.createdAt,
            })),
          ]);
        }
        return;
      }

      const res = await apiGetMyTickets();
      if (res.activeHumanTicket) {
        setActiveTicket(res.activeHumanTicket);
        const ticketMsgs: LocalChatEntry[] = (res.activeHumanTicket.messages ?? []).map((m) => ({
          id: m.id,
          senderRole: m.senderRole,
          senderName: m.senderName,
          body: m.body,
          createdAt: m.createdAt,
        }));
        if (ticketMsgs.length > 0) {
          setMessages([WELCOME_GREETING, ...ticketMsgs]);
        }
      } else {
        setActiveTicket(null);
      }
    } catch {
      // Ignore transient poll errors
    }
  };

  useEffect(() => {
    if (open) {
      void syncTickets();
    }
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, open]);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;
    setErrorBanner(null);

    const userMsg: LocalChatEntry = {
      id: `loc_${Date.now()}`,
      senderRole: 'customer',
      senderName: 'You',
      body: trimmed,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);

    try {
      if (isFirebaseSessionActive() && auth.currentUser) {
        if (activeTicket) {
          await fsAppendTicketMessage({
            uid: auth.currentUser.uid,
            ticketId: activeTicket.id,
            senderName: auth.currentUser.displayName || auth.currentUser.email || 'Customer',
            body: trimmed,
          });
        } else {
          const created = await fsCreateSupportTicket({
            uid: auth.currentUser.uid,
            email: auth.currentUser.email || 'user@cabinetora.local',
            name: auth.currentUser.displayName || 'Customer',
            category: 'general',
            subject: trimmed.slice(0, 80),
            message: trimmed,
            reason: 'Submitted from Firebase Cloud Support Chat.',
          });
          setActiveTicket(created);
        }
        await syncTickets();
        return;
      }

      const aiHistory = messages
        .filter((m) => m.id !== 'welcome_greeting' && (m.senderRole === 'customer' || m.senderRole === 'ai'))
        .map((m) => ({
          senderRole: m.senderRole === 'ai' ? ('ai' as const) : ('customer' as const),
          body: m.body,
          createdAt: m.createdAt,
        }));

      const res = await apiSendSupportChat({
        message: trimmed,
        history: aiHistory,
      });

      if (res.ticket) {
        setActiveTicket(res.ticket);
        const synced: LocalChatEntry[] = (res.ticket.messages ?? []).map((m) => ({
          id: m.id,
          senderRole: m.senderRole,
          senderName: m.senderName,
          body: m.body,
          createdAt: m.createdAt,
        }));
        setMessages([WELCOME_GREETING, ...synced]);
      } else {
        setMessages((prev) => [
          ...prev,
          {
            id: `ai_${Date.now()}`,
            senderRole: 'ai',
            senderName: 'CABINETORA AI Assistant',
            body: res.reply,
            createdAt: new Date().toISOString(),
          },
        ]);
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Unable to reach support right now.';
      setErrorBanner(msg);
    } finally {
      setSending(false);
    }
  };

  const handleTransferToHuman = async () => {
    if (sending) return;
    setErrorBanner(null);
    setSending(true);
    try {
      if (isFirebaseSessionActive() && auth.currentUser) {
        const created = await fsCreateSupportTicket({
          uid: auth.currentUser.uid,
          email: auth.currentUser.email || 'user@cabinetora.local',
          name: auth.currentUser.displayName || 'Customer',
          category: 'general',
          subject: 'Human Support Request',
          message: input.trim() || 'Customer requested a human support representative.',
          reason: 'Customer clicked Transfer to Human Agent.',
        });
        setInput('');
        setActiveTicket(created);
        await syncTickets();
        return;
      }

      const aiHistory = messages
        .filter((m) => m.id !== 'welcome_greeting' && (m.senderRole === 'customer' || m.senderRole === 'ai'))
        .map((m) => ({
          senderRole: m.senderRole === 'ai' ? ('ai' as const) : ('customer' as const),
          body: m.body,
          createdAt: m.createdAt,
        }));
      const res = await apiEscalateToHuman({
        message: input.trim() || 'Customer requested a human support representative.',
        category: 'general',
        reason: 'Customer clicked Transfer to Human Agent.',
        history: aiHistory,
      });
      setInput('');
      setActiveTicket(res.ticket);
      const synced: LocalChatEntry[] = (res.ticket.messages ?? []).map((m) => ({
        id: m.id,
        senderRole: m.senderRole,
        senderName: m.senderName,
        body: m.body,
        createdAt: m.createdAt,
      }));
      setMessages([WELCOME_GREETING, ...synced]);
    } catch (err) {
      setErrorBanner(err instanceof ApiError ? err.message : 'Escalation failed.');
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] right-4 md:bottom-6 md:right-6 z-40 h-12 px-4 rounded-2xl bg-[#082D5B] hover:bg-[#0756A5] text-white shadow-xl border border-[#0756A5] flex items-center gap-2 text-xs font-semibold transition-colors cursor-pointer no-print"
        >
          <LifeBuoy className="w-4 h-4 text-[#F36C0B]" />
          <span>CABINETORA Support</span>
        </button>
      )}

      {open && (
        <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] right-4 md:bottom-6 md:right-6 z-50 w-[min(400px,calc(100vw-2rem))] h-[min(520px,calc(100dvh-6rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)))] rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] shadow-2xl flex flex-col overflow-hidden no-print">
          <div className="px-4 py-3 bg-[#082D5B] text-white flex items-center justify-between gap-2 border-b-2 border-[#F36C0B] shrink-0">
            <div className="min-w-0">
              <div className="text-xs font-bold truncate">CABINETORA Support Desk</div>
              <div className="text-[11px] text-slate-300 truncate">
                {activeTicket
                  ? `Ticket ${activeTicket.ticketNumber} · ${activeTicket.status}`
                  : 'AI First-Responder · Human Handover Available'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="p-1.5 rounded-lg text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
              aria-label="Close Support"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-[#F5F7FA] dark:bg-[#0B1320]">
            {messages.map((m) => {
              const isCustomer = m.senderRole === 'customer';
              const isSystem = m.senderRole === 'system';
              if (isSystem) {
                return (
                  <div
                    key={m.id}
                    className="px-3 py-2 rounded-xl border border-[#F36C0B]/40 bg-[#F36C0B]/10 text-[11px] text-[#082D5B] dark:text-orange-200"
                  >
                    {m.body}
                  </div>
                );
              }
              return (
                <div
                  key={m.id}
                  className={`flex flex-col ${isCustomer ? 'items-end' : 'items-start'}`}
                >
                  <span className="text-[10px] text-[#64748B] mb-0.5 px-1">
                    {m.senderName}
                  </span>
                  <div
                    className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                      isCustomer
                        ? 'bg-[#082D5B] text-white'
                        : m.senderRole === 'agent' || m.senderRole === 'admin'
                          ? 'bg-[#0756A5] text-white'
                          : 'bg-white dark:bg-[#111C2E] border border-[#E2E8F0] dark:border-[#1E2E47] text-[#172B45] dark:text-slate-200'
                    }`}
                  >
                    {m.body}
                  </div>
                </div>
              );
            })}
            <div ref={endRef} />
          </div>

          {errorBanner && (
            <div className="px-3 py-2 bg-red-50 dark:bg-red-950/40 border-t border-red-200 dark:border-red-900 text-[11px] text-red-700 dark:text-red-300 flex items-center justify-between gap-2">
              <span className="truncate">{errorBanner}</span>
              {!activeTicket && (
                <button
                  type="button"
                  onClick={handleTransferToHuman}
                  className="text-[11px] font-semibold underline shrink-0 cursor-pointer"
                >
                  Open Human Ticket
                </button>
              )}
            </div>
          )}

          <div className="p-2.5 border-t border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] space-y-2 shrink-0">
            {!activeTicket && (
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] text-[#64748B] flex items-center gap-1">
                  <MessageSquare className="w-3 h-3" />
                  <span>Grounded in CABINETORA documentation</span>
                </span>
                <button
                  type="button"
                  disabled={sending}
                  onClick={handleTransferToHuman}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#F36C0B] hover:underline cursor-pointer"
                >
                  <UserRoundCheck className="w-3 h-3" />
                  <span>Speak to Human Agent</span>
                </button>
              </div>
            )}
            <form onSubmit={handleSend} className="flex items-center gap-2">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  activeTicket
                    ? `Reply on ${activeTicket.ticketNumber}...`
                    : 'Ask about cabinets, cutting lists, hardware, billing...'
                }
                className="flex-1 h-9 px-3 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0B1320] text-xs"
              />
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="h-9 px-3 rounded-xl bg-[#F36C0B] hover:bg-[#D95D04] disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
};
