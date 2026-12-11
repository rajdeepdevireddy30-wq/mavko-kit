import { useEffect, useState, type FormEvent } from 'react';
import { api, authClient } from './api.ts';
import { Inbox } from './Inbox.tsx';
import { Team } from './Team.tsx';
import { Ask } from './Ask.tsx';

type Me = { id: string; name: string; email: string; role: string };
const PAGES = { inbox: 'Inbox', ask: 'Ask', team: 'Team' } as const;
type Page = keyof typeof PAGES;

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [setup, setSetup] = useState<{ appName: string; signupOpen: boolean }>({ appName: '', signupOpen: false });
  const [page, setPage] = useState<Page>('inbox');

  const load = () => api<Me>('/me').then(setMe).catch(() => setMe(null));
  useEffect(() => { api('/setup').then((s) => { setSetup(s); document.title = s.appName; }); load(); }, []);

  if (me === undefined) return <div className="center muted">Loading…</div>;
  if (!me) return <Login setup={setup} onDone={load} />;
  return (
    <div className="shell">
      <nav className="nav">
        <div className="brand">{setup.appName}</div>
        {(Object.keys(PAGES) as Page[]).map((p) => (
          <button key={p} className={page === p ? 'active' : ''} onClick={() => setPage(p)}>{PAGES[p]}</button>
        ))}
        <div className="spacer" />
        <div className="muted small">{me.name} · {me.role}</div>
        <button onClick={async () => { await authClient.signOut(); setMe(null); }}>Log out</button>
      </nav>
      <main className="main">
        {page === 'inbox' && <Inbox />}
        {page === 'ask' && <Ask />}
        {page === 'team' && <Team me={me} />}
      </main>
    </div>
  );
}

function Login({ setup, onDone }: { setup: { appName: string; signupOpen: boolean }; onDone: () => void }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email')); const password = String(f.get('password'));
    setBusy(true); setError('');
    const r = setup.signupOpen
      ? await authClient.signUp.email({ name: String(f.get('name')), email, password })
      : await authClient.signIn.email({ email, password });
    setBusy(false);
    if (r.error) setError(r.error.message ?? 'Could not log in.'); else onDone();
  }
  return (
    <div className="center">
      <form className="card login" onSubmit={submit}>
        <h1>{setup.appName || 'Dashboard'}</h1>
        <p className="muted">{setup.signupOpen ? 'First time here: create the owner account.' : 'For the team only.'}</p>
        {setup.signupOpen && <label>Your name<input name="name" required /></label>}
        <label>Email<input name="email" type="email" required autoComplete="username" /></label>
        <label>Password<input name="password" type="password" required minLength={10} autoComplete={setup.signupOpen ? 'new-password' : 'current-password'} /></label>
        {error && <div className="error">{error}</div>}
        <button className="primary" disabled={busy}>{setup.signupOpen ? 'Create owner account' : 'Log in'}</button>
      </form>
    </div>
  );
}
