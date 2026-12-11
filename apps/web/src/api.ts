// Tiny helper for calling the API. Errors come back as readable messages.
import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient({ baseURL: window.location.origin, basePath: '/api/auth' });

export async function api<T = any>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (init.body ? 'POST' : 'GET'),
    headers: init.body ? { 'Content-Type': 'application/json' } : {},
    body: init.body ? JSON.stringify(init.body) : undefined,
    credentials: 'include',
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}

/** Call `onChange` whenever the server says something changed (live inbox). */
export function subscribe(onChange: (what: string) => void) {
  const es = new EventSource('/api/stream', { withCredentials: true });
  es.addEventListener('change', (e) => onChange((e as MessageEvent).data));
  return () => es.close();
}
