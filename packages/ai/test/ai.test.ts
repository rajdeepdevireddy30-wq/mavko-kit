import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redact, ask } from '../src/index.ts';

test('personal details are masked before going to Claude', () => {
  const s = redact('Call me on +91 98123 45678 or 9812345678, mail asha@example.in, PAN ABCDE1234F, Aadhaar 1234 5678 9012. Budget 4 Cr, 2 BHK.');
  assert.ok(!/98123|9812345678|asha@|ABCDE1234F|1234 5678 9012/.test(s), s);
  assert.match(s, /Budget 4 Cr, 2 BHK/);
});

test('no key = offline, never a made-up answer', async () => {
  delete process.env.ANTHROPIC_API_KEY;
  const r = await ask({ system: 'x', messages: [{ role: 'user', content: 'hi' }] });
  assert.equal(r.offline, true);
  assert.equal(r.text, '');
});
