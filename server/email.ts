import nodemailer from 'nodemailer';

export interface EmailSendResult {
  sent: boolean;
  configured: boolean;
  provider: 'resend' | 'smtp' | 'none';
  error?: string;
}

function getCleanEnv(name: string): string {
  const val = process.env[name]?.trim() || '';
  if (!val || val.startsWith('MY_')) return '';
  return val;
}

export function isEmailTransportConfigured(): boolean {
  const resendKey = getCleanEnv('RESEND_API_KEY');
  const smtpHost = getCleanEnv('SMTP_HOST');
  const smtpUser = getCleanEnv('SMTP_USER');
  const smtpPass = getCleanEnv('SMTP_PASS');
  return Boolean(resendKey || (smtpHost && smtpUser && smtpPass));
}

function resolveSenderAddress(): string {
  const explicitFrom = getCleanEnv('EMAIL_FROM');
  if (explicitFrom) return explicitFrom;
  const smtpUser = getCleanEnv('SMTP_USER');
  if (smtpUser) return `CABINETORA <${smtpUser}>`;
  return 'CABINETORA <onboarding@resend.dev>';
}

function buildBrandHtml(subject: string, textBody: string): string {
  const escapedSubject = subject
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const escapedBody = textBody
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/(https?:\/\/[^\s<]+)/g, '<a href="$1" style="color:#0756A5;font-weight:600;word-break:break-all;">$1</a>')
    .replace(/\n/g, '<br/>');

  return `<!doctype html>
<html>
  <body style="margin:0;padding:24px;background:#F5F7FA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#172B45;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:14px;overflow:hidden;">
      <tr>
        <td style="background:#082D5B;padding:20px 24px;border-bottom:4px solid #F36C0B;">
          <div style="font-size:20px;font-weight:800;letter-spacing:1.5px;color:#FFFFFF;">
            CABINET<span style="color:#F36C0B;">ORA</span>
          </div>
          <div style="margin-top:4px;font-size:11px;letter-spacing:1.6px;color:#CBD5E1;text-transform:uppercase;">
            DESIGN &bull; CALCULATE &bull; MANUFACTURE
          </div>
        </td>
      </tr>
      <tr>
        <td style="padding:24px;">
          <h2 style="margin:0 0 12px 0;font-size:16px;color:#082D5B;">${escapedSubject}</h2>
          <div style="font-size:14px;line-height:1.6;color:#172B45;">${escapedBody}</div>
        </td>
      </tr>
      <tr>
        <td style="padding:14px 24px;background:#F5F7FA;border-top:1px solid #E2E8F0;font-size:11px;color:#64748B;">
          CABINETORA &mdash; Cabinet Design &amp; Manufacturing Software
        </td>
      </tr>
    </table>
  </body>
</html>`;
}

export async function sendTransactionalEmail(params: {
  to: string;
  subject: string;
  text: string;
}): Promise<EmailSendResult> {
  const resendKey = getCleanEnv('RESEND_API_KEY');
  const from = resolveSenderAddress();
  const html = buildBrandHtml(params.subject, params.text);

  if (resendKey) {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        signal: AbortSignal.timeout(15_000),
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from,
          to: [params.to],
          subject: params.subject,
          text: params.text,
          html,
        }),
      });
      if (!resp.ok) {
        const errBody = await resp.text().catch(() => '');
        return {
          sent: false,
          configured: true,
          provider: 'resend',
          error: `Resend HTTP ${resp.status}: ${errBody.slice(0, 180)}`,
        };
      }
      return { sent: true, configured: true, provider: 'resend' };
    } catch (err) {
      return {
        sent: false,
        configured: true,
        provider: 'resend',
        error: err instanceof Error ? err.message : 'Resend request failed',
      };
    }
  }

  const smtpHost = getCleanEnv('SMTP_HOST');
  const smtpUser = getCleanEnv('SMTP_USER');
  const smtpPass = getCleanEnv('SMTP_PASS');

  if (smtpHost && smtpUser && smtpPass) {
    const port = Number(getCleanEnv('SMTP_PORT')) || 587;
    const secure = getCleanEnv('SMTP_SECURE') === 'true' || port === 465;
    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port,
        secure,
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 20_000,
        dnsTimeout: 10_000,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      await transporter.sendMail({
        from,
        to: params.to,
        subject: params.subject,
        text: params.text,
        html,
      });
      return { sent: true, configured: true, provider: 'smtp' };
    } catch (err) {
      return {
        sent: false,
        configured: true,
        provider: 'smtp',
        error: err instanceof Error ? err.message : 'SMTP delivery failed',
      };
    }
  }

  return {
    sent: false,
    configured: false,
    provider: 'none',
    error: 'No email transport configured (set RESEND_API_KEY or SMTP_HOST/SMTP_USER/SMTP_PASS).',
  };
}
