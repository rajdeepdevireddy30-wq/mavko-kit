// ============================================================================
// THIS IS THE FILE EACH PRODUCT CHANGES. Everything else in the worker is shared.
// It decides what the bot does with a new WhatsApp message.
// ============================================================================
import { config } from '@kit/core';
import { ask, aiEnabled } from '@kit/ai';
import type { Database } from '@kit/db';

export interface InboundContext {
  database: Database;
  conversationId: string;
  contactName: string | null;
  text: string;
  /** The last few messages in this chat, oldest first. */
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
}

/** Return the reply text, or null to stay quiet and leave it to the team. */
export async function onInboundMessage(ctx: InboundContext): Promise<string | null> {
  if (!aiEnabled()) return null; // no Claude key: humans answer from the inbox
  const cfg = config();
  const result = await ask({
    tier: 'fast',
    system: [
      `You are the WhatsApp assistant for ${cfg.APP_NAME}.`,
      'Reply in the language the person writes in (Hindi or English), in 1 to 3 short sentences.',
      'If you are not sure, say a teammate will reply soon. Never invent prices, addresses or promises.',
    ].join(' '),
    messages: [...ctx.history, { role: 'user', content: ctx.text }],
    // tools: [...]  <- add read-only product tools here (search listings, check slots, ...)
  });
  if (result.refused || !result.text) return null;
  return result.text;
}
