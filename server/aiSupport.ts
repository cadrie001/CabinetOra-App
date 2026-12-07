import { GoogleGenAI, Type } from '@google/genai';
import type { SupportCategory } from '../src/types.ts';
import { SUPPORT_KNOWLEDGE_BASE } from './supportKnowledgeBase.ts';

export interface AiSupportEvaluation {
  ok: boolean;
  reply: string;
  category: SupportCategory;
  confidence: number;
  shouldEscalate: boolean;
  escalationReason: string;
  stepsSuggested: string[];
  aiUnavailable?: boolean;
  errorMessage?: string;
}

const HUMAN_REQUEST_PATTERNS = [
  /\bhuman\b/i,
  /\bagent\b/i,
  /\breal person\b/i,
  /\bspeak to someone\b/i,
  /\btalk to (a |an )?(person|support|representative|staff|manager|admin)\b/i,
  /\bescalate\b/i,
  /\btransfer me\b/i,
];

const PAYMENT_ESCALATION_PATTERNS = [
  /\bpayment fail/i,
  /\bdouble charg/i,
  /\bcharged twice\b/i,
  /\brefund\b/i,
  /\bcard declined\b/i,
  /\bwebhook\b/i,
  /\bpaid but (not|never|still)\b/i,
  /\bsubscription not active\b/i,
  /\binvoice error\b/i,
];

const SECURITY_ESCALATION_PATTERNS = [
  /\bhacked\b/i,
  /\bunauthori[sz]ed\b/i,
  /\baccount locked\b/i,
  /\bsuspicious\b/i,
  /\bdevice stolen\b/i,
  /\blocked out\b/i,
  /\bsomeone else logged in\b/i,
  /\bdevice override\b/i,
];

const MISSING_DATA_OR_BUG_PATTERNS = [
  /\bmissing project/i,
  /\bprojects? disappeared\b/i,
  /\blost (my |all )?(projects?|data|designs?)\b/i,
  /\bdata loss\b/i,
  /\bcrash(ed|ing)?\b/i,
  /\bfatal error\b/i,
  /\bbug\b/i,
  /\bmalfunction\b/i,
  /\bcorrupted\b/i,
];

export function detectDeterministicEscalation(
  message: string,
  history: { senderRole: string; body: string }[],
): {
  shouldEscalate: boolean;
  category: SupportCategory;
  reason: string;
} | null {
  const trimmed = message.trim();
  if (HUMAN_REQUEST_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      shouldEscalate: true,
      category: 'general',
      reason: 'Customer explicitly requested human support assistance.',
    };
  }
  if (PAYMENT_ESCALATION_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      shouldEscalate: true,
      category: 'payment',
      reason: 'Payment verification, billing discrepancy, or refund issue detected.',
    };
  }
  if (SECURITY_ESCALATION_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      shouldEscalate: true,
      category: 'security',
      reason: 'Account security, lockout, or unauthorised access concern detected.',
    };
  }
  if (MISSING_DATA_OR_BUG_PATTERNS.some((re) => re.test(trimmed))) {
    return {
      shouldEscalate: true,
      category: /\bmissing|lost|disappeared|data\b/i.test(trimmed) ? 'missing_data' : 'bug',
      reason: 'Missing project/data report or serious software malfunction detected.',
    };
  }
  if (
    /\bstill not working\b|\bdidn'?t work\b|\bunresolved\b|\btried that\b|\bdoes not help\b/i.test(
      trimmed,
    ) &&
    history.filter((h) => h.senderRole === 'customer').length >= 1
  ) {
    return {
      shouldEscalate: true,
      category: 'general',
      reason: 'Customer reported issue remained unresolved after initial troubleshooting.',
    };
  }
  return null;
}

export async function runAiFirstResponder(params: {
  message: string;
  history: { senderRole: string; body: string }[];
  customerContext: {
    fullName: string;
    accountType: string;
    subscriptionStatus: string;
    subscriptionPlan: string;
    activeDeviceName: string | null;
  };
}): Promise<AiSupportEvaluation> {
  const deterministic = detectDeterministicEscalation(params.message, params.history);
  if (deterministic) {
    return {
      ok: true,
      reply: '',
      category: deterministic.category,
      confidence: 1,
      shouldEscalate: true,
      escalationReason: deterministic.reason,
      stepsSuggested: [],
    };
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    return {
      ok: false,
      aiUnavailable: true,
      reply: '',
      category: 'general',
      confidence: 0,
      shouldEscalate: false,
      escalationReason: '',
      stepsSuggested: [],
      errorMessage:
        'GEMINI_API_KEY is not configured on the server. Use "Transfer to Human Agent" to open a support ticket directly.',
    };
  }

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const conversationSnippet = params.history
    .slice(-8)
    .map((m) => `${m.senderRole.toUpperCase()}: ${m.body}`)
    .join('\n');

  const systemInstruction = `You are Takelight Cabinet Software Support, the AI first-responder for CABINETORA.
Strictly ground every answer ONLY in the Approved Knowledge Base below.
Rules:
1. Never invent features, undocumented keyboard shortcuts, or custom prices not found in the Knowledge Base.
2. Give concise, practical workshop/software troubleshooting steps.
3. Set shouldEscalate = true whenever:
   - the question falls outside the Knowledge Base or your confidence < 0.72,
   - the customer reports missing projects/data, a payment failure, billing dispute, refund, security breach/lockout, or serious bug,
   - the customer asks for a human agent or says previous steps failed.
4. Keep "reply" clear, polite, and concise (under 140 words). Do not output markdown code fences inside JSON strings.

Customer Context:
- Name: ${params.customerContext.fullName}
- Account Type: ${params.customerContext.accountType}
- Subscription: ${params.customerContext.subscriptionPlan} (${params.customerContext.subscriptionStatus})
- Active Device: ${params.customerContext.activeDeviceName ?? 'None registered'}

${SUPPORT_KNOWLEDGE_BASE}`;

  const userPrompt = conversationSnippet
    ? `Previous conversation:\n${conversationSnippet}\n\nLatest customer enquiry:\n${params.message}`
    : `Customer enquiry:\n${params.message}`;

  try {
    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: userPrompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: {
              type: Type.STRING,
              description: 'Helpful grounded answer for the customer.',
            },
            category: {
              type: Type.STRING,
              description:
                'One of: general, design_help, cutting_list, payment, security, missing_data, bug',
            },
            confidence: {
              type: Type.NUMBER,
              description: 'Confidence from 0.0 to 1.0 that the Knowledge Base answers this fully.',
            },
            shouldEscalate: {
              type: Type.BOOLEAN,
              description: 'True if human support handover is needed.',
            },
            escalationReason: {
              type: Type.STRING,
              description: 'Short internal summary of why escalation is needed, or empty string.',
            },
            stepsSuggested: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'List of troubleshooting steps suggested so far.',
            },
          },
          required: ['reply', 'category', 'confidence', 'shouldEscalate'],
        },
      },
    });

    const rawText = response.text?.trim() ?? '';
    if (!rawText) {
      throw new Error('Empty response from Gemini model');
    }
    const parsed = JSON.parse(rawText) as {
      reply?: string;
      category?: string;
      confidence?: number;
      shouldEscalate?: boolean;
      escalationReason?: string;
      stepsSuggested?: string[];
    };

    const allowedCats: SupportCategory[] = [
      'general',
      'design_help',
      'cutting_list',
      'payment',
      'security',
      'missing_data',
      'bug',
    ];
    const category: SupportCategory = allowedCats.includes(parsed.category as SupportCategory)
      ? (parsed.category as SupportCategory)
      : 'general';
    const confidence = typeof parsed.confidence === 'number' ? parsed.confidence : 0.5;
    const shouldEscalate = Boolean(parsed.shouldEscalate) || confidence < 0.7;

    return {
      ok: true,
      reply: parsed.reply || 'Let me connect you with our human support team.',
      category,
      confidence,
      shouldEscalate,
      escalationReason:
        parsed.escalationReason ||
        (shouldEscalate ? 'Low AI confidence or complex technical enquiry.' : ''),
      stepsSuggested: Array.isArray(parsed.stepsSuggested) ? parsed.stepsSuggested : [],
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'AI support call failed';
    return {
      ok: false,
      aiUnavailable: true,
      reply: '',
      category: 'general',
      confidence: 0,
      shouldEscalate: false,
      escalationReason: '',
      stepsSuggested: [],
      errorMessage: `AI support unavailable: ${msg}`,
    };
  }
}
