import { useEffect, useState, type FormEvent } from 'react';
import { api } from './api.ts';

export function Team({ me }: { me: { role: string } }) {
  const [team, setTeam] = useState<Array<{ id: string; name: string; email: string; role: string }>>([]);
  const [msg, setMsg] = useState('');
  const load = () => api('/team').then(setTeam);
  useEffect(() => { load(); }, []);
  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    try { await api('/team', { body: Object.fromEntries(f) }); setMsg('Added. Share the password with them privately.'); e.currentTarget.reset(); load(); }
    catch (err: any) { setMsg(err.message); }
  }
  return (
    <div className="page">
      <h2>Team</h2>
      <table><thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead>
        <tbody>{team.map((t) => <tr key={t.id}><td>{t.name}</td><td>{t.email}</td><td>{t.role}</td></tr>)}</tbody></table>
      {['owner', 'admin'].includes(me.role) && (
        <form className="card inline-form" onSubmit={add}>
          <b>Add a teammate</b>
          <input name="name" placeholder="Name" required />
          <input name="email" type="email" placeholder="Email" required />
          <input name="password" type="password" placeholder="Starting password (10+)" minLength={10} required />
          <button className="primary">Add</button>
          {msg && <div className="muted small">{msg}</div>}
        </form>
      )}
    </div>
  );
}
