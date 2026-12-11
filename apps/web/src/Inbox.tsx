import { useCallback, useEffect, useRef, useState } from 'react';
import { api, subscribe } from './api.ts';

type Conv = { id: string; name: string | null; phone: string; unread: number; lastMessage: string | null; lastMessageAt: string | null; botEnabled: boolean; consent: string; contactId: string };
type Msg = { id: string; direction: 'in' | 'out'; author: string; body: string; status: string; createdAt: string };
const time = (s: string | null) => (s ? new Date(s).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');

export function Inbox() {
  const [convs, setConvs] = useState<Conv[]>([]);
  const [openId, setOpenId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  const open = convs.find((c) => c.id === openId);

  const loadConvs = useCallback(() => api<Conv[]>('/conversations').then(setConvs).catch((e) => setError(e.message)), []);
  const loadMsgs = useCallback((id: string) => api<Msg[]>(`/conversations/${id}/messages`).then(setMsgs), []);

  useEffect(() => { loadConvs(); }, [loadConvs]);
  useEffect(() => subscribe(() => { loadConvs(); if (openId) loadMsgs(openId); }), [openId, loadConvs, loadMsgs]);
  useEffect(() => { if (openId) { loadMsgs(openId); api(`/conversations/${openId}/read`, { method: 'POST' }).then(loadConvs); } }, [openId, loadMsgs, loadConvs]);
  useEffect(() => { bottom.current?.scrollIntoView(); }, [msgs]);

  async function send() {
    if (!openId || !draft.trim()) return;
    try { await api(`/conversations/${openId}/reply`, { body: { body: draft } }); setDraft(''); loadMsgs(openId); }
    catch (e: any) { setError(e.message); }
  }
  async function simulate() {
    const text = prompt('Pretend a WhatsApp message arrives. Text:', 'Hi, is this available?');
    if (text) await api('/dev/simulate-whatsapp', { body: { from: '9800000001', name: 'Test Buyer', text } }).catch((e) => setError(e.message));
  }

  return (
    <div className="inbox">
      <aside className="list">
        <div className="list-head"><b>Inbox</b><button className="small" onClick={simulate} title="Development only">+ Test message</button></div>
        {convs.length === 0 && <p className="muted pad">No chats yet. Messages from WhatsApp appear here live.</p>}
        {convs.map((c) => (
          <button key={c.id} className={`row ${c.id === openId ? 'active' : ''}`} onClick={() => setOpenId(c.id)}>
            <div className="row-top"><b>{c.name ?? c.phone}</b><span className="muted small">{time(c.lastMessageAt)}</span></div>
            <div className="row-bottom"><span className="muted ellipsis">{c.lastMessage}</span>{c.unread > 0 && <span className="badge">{c.unread}</span>}</div>
          </button>
        ))}
      </aside>
      <section className="chat">
        {!open && <div className="center muted">Pick a chat</div>}
        {open && <>
          <header className="chat-head">
            <div><b>{open.name ?? open.phone}</b> <span className="muted small">{open.phone}{open.consent === 'opted_out' ? ' · said STOP' : ''}</span></div>
            <label className="small"><input type="checkbox" checked={open.botEnabled}
              onChange={(e) => api(`/conversations/${open.id}`, { method: 'PATCH', body: { botEnabled: e.target.checked } }).then(loadConvs)} /> Bot replies</label>
          </header>
          <div className="msgs">
            {msgs.map((m) => (
              <div key={m.id} className={`bubble ${m.direction}`}>
                {m.direction === 'out' && <div className="who">{m.author === 'team' ? 'Team' : m.author === 'bot' ? 'Bot' : 'Auto'}</div>}
                <div>{m.body}</div>
                <div className="meta">{time(m.createdAt)}{m.direction === 'out' ? ` · ${m.status === 'dry_run' ? 'not sent (dry run)' : m.status}` : ''}</div>
              </div>
            ))}
            <div ref={bottom} />
          </div>
          {error && <div className="error pad">{error}</div>}
          <footer className="composer">
            <textarea value={draft} placeholder={open.consent === 'opted_out' ? 'This person said STOP. Messages will not be sent.' : 'Reply as team…'}
              onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
            <button className="primary" onClick={send} disabled={!draft.trim()}>Send</button>
          </footer>
        </>}
      </section>
    </div>
  );
}
