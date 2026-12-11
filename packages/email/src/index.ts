// Transactional email through Resend (free for 3,000/month). No key = printed to the log instead.
import { config, log } from '@kit/core';

export async function sendEmail(to: string, subject: string, text: string): Promise<{ status: 'sent' | 'dry_run' | 'failed'; id?: string }> {
  const cfg = config();
  if (!cfg.RESEND_API_KEY) { log('info', 'email dry run', { subject }); return { status: 'dry_run' }; }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: cfg.EMAIL_FROM, to: [to], subject, text }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) { log('warn', 'email failed', { subject, error: json?.message }); return { status: 'failed' }; }
  return { status: 'sent', id: json.id };
}
