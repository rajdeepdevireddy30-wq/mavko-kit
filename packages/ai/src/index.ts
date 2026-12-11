// Claude, with three safety habits built in:
// 1. Personal details (phones, emails, Aadhaar, PAN) are masked before leaving India,
//    because Claude has no India data region.
// 2. Cheap model for easy jobs ("fast"), strong model for the final answer ("smart").
// 3. No key = clearly "offline", never a fake answer.
import Anthropic from '@anthropic-ai/sdk';
import { config, log } from '@kit/core';

const PII: Array<[RegExp, string]> = [
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email]'],
  [/\b\d{4}\s?\d{4}\s?\d{4}\b/g, '[aadhaar]'],
  [/\b[A-Z]{5}\d{4}[A-Z]\b/g, '[pan]'],
  [/(?:\+?91[\s-]?)?\b[6-9]\d{4}[\s-]?\d{5}\b/g, '[phone]'],
];
export function redact(text: string): string {
  return PII.reduce((t, [re, label]) => t.replace(re, label), text);
}

export type Tier = 'fast' | 'smart';
export interface Tool<I = any> {
  name: string;
  description: string;
  input_schema: Record<string, unknown>;
  run: (input: I) => Promise<unknown>;
}
export interface AskResult { text: string; offline: boolean; refused: boolean; model?: string; toolCalls: Array<{ name: string; input: unknown }>; usage?: { input: number; output: number } }

let client: Anthropic | undefined;
export const aiEnabled = () => !!config().ANTHROPIC_API_KEY;

/**
 * Ask Claude. With tools, it runs a small loop: Claude asks for a tool, we run it, send the result back,
 * up to maxTurns. Tools should read data or draft; anything that sends or pays needs a human.
 */
export async function ask(opts: {
  system: string; messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  tier?: Tier; tools?: Tool[]; maxTurns?: number; maxTokens?: number; redactInput?: boolean;
}): Promise<AskResult> {
  const cfg = config();
  if (!cfg.ANTHROPIC_API_KEY) return { text: '', offline: true, refused: false, toolCalls: [] };
  client ??= new Anthropic({ apiKey: cfg.ANTHROPIC_API_KEY });
  const tier = opts.tier ?? 'fast';
  const model = tier === 'smart' ? cfg.AI_MODEL_SMART : cfg.AI_MODEL_FAST;
  const clean = (s: string) => (opts.redactInput === false ? s : redact(s));
  const messages: any[] = opts.messages.map((m) => ({ role: m.role, content: clean(m.content) }));
  const tools = opts.tools ?? [];
  const toolCalls: AskResult['toolCalls'] = [];
  // Server-side fallback when a strong model declines; Haiku has none.
  const fallback = /opus-5|sonnet-5-5|fable/.test(model);
  let usage = { input: 0, output: 0 };

  for (let turn = 0; turn < (opts.maxTurns ?? 5); turn++) {
    const res: any = await client.beta.messages.create({
      model,
      max_tokens: opts.maxTokens ?? 2048,
      system: [{ type: 'text', text: opts.system, cache_control: { type: 'ephemeral' } }],
      messages,
      output_config: { effort: tier === 'smart' ? 'medium' : 'low' },
      ...(tools.length ? { tools: tools.map(({ run: _run, ...t }) => t) as any } : {}),
      ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' } : {}),
    } as any);
    usage = { input: usage.input + (res.usage?.input_tokens ?? 0), output: usage.output + (res.usage?.output_tokens ?? 0) };
    if (res.stop_reason === 'refusal') return { text: '', offline: false, refused: true, model: res.model, toolCalls, usage };
    const text = res.content.filter((b: any) => b.type === 'text').map((b: any) => b.text).join('\n').trim();
    if (res.stop_reason !== 'tool_use') return { text, offline: false, refused: false, model: res.model, toolCalls, usage };

    messages.push({ role: 'assistant', content: res.content }); // keep thinking blocks unchanged
    const results = [];
    for (const block of res.content.filter((b: any) => b.type === 'tool_use')) {
      const tool = tools.find((t) => t.name === block.name);
      toolCalls.push({ name: block.name, input: block.input });
      let content: string; let is_error = false;
      try { content = JSON.stringify(tool ? await tool.run(block.input) : { error: 'unknown tool' }); }
      catch (e) { content = String(e instanceof Error ? e.message : e); is_error = true; log('warn', 'ai tool failed', { tool: block.name }); }
      results.push({ type: 'tool_result', tool_use_id: block.id, content: clean(content), is_error });
    }
    messages.push({ role: 'user', content: results });
  }
  return { text: '', offline: false, refused: false, model, toolCalls, usage };
}
