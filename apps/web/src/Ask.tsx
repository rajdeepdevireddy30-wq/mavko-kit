import { useState } from 'react';
import { api } from './api.ts';

export function Ask() {
  const [q, setQ] = useState('');
  const [a, setA] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <div className="page">
      <h2>Ask</h2>
      <p className="muted">Ask Claude a question in plain words.</p>
      <textarea value={q} onChange={(e) => setQ(e.target.value)} placeholder="e.g. Write a polite follow-up for a buyer who went quiet" />
      <button className="primary" disabled={busy || !q.trim()} onClick={async () => {
        setBusy(true); try { setA((await api('/ask', { body: { question: q } })).answer); } catch (e: any) { setA(e.message); } setBusy(false);
      }}>{busy ? 'Thinking…' : 'Ask'}</button>
      {a && <div className="card answer">{a}</div>}
    </div>
  );
}
