// Login for the team dashboard (Better Auth, stored in our own Postgres; no per-user fee).
// Rule: the first person to sign up becomes "owner". After that, public sign-up is closed
// and the owner adds teammates from the dashboard (see apps/api team routes).
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { config } from '@kit/core';
import { schema, sql, type Database } from '@kit/db';

export function createAuth(database: Database) {
  const cfg = config();
  return betterAuth({
    appName: cfg.APP_NAME,
    baseURL: cfg.API_URL,
    basePath: '/api/auth',
    secret: cfg.AUTH_SECRET ?? 'dev-only-secret-change-me-please-0123456789',
    trustedOrigins: [cfg.APP_URL],
    database: drizzleAdapter(database.db, {
      provider: 'pg',
      schema: { user: schema.user, session: schema.session, account: schema.account, verification: schema.verification },
    }),
    emailAndPassword: { enabled: true, minPasswordLength: 10 },
    session: { expiresIn: 60 * 60 * 24 * 14, updateAge: 60 * 60 * 24 },
    user: { additionalFields: { role: { type: 'string', defaultValue: 'member', input: false } } },
    databaseHooks: {
      user: {
        create: {
          before: async (u) => {
            const [{ n }] = await database.query<{ n: number }>(sql`SELECT count(*)::int AS n FROM "user"`);
            return { data: { ...u, role: n === 0 ? 'owner' : 'member' } };
          },
        },
      },
    },
    advanced: { cookiePrefix: 'kit', useSecureCookies: cfg.NODE_ENV === 'production' },
  });
}
export type Auth = ReturnType<typeof createAuth>;

export interface SessionUser { id: string; name: string; email: string; role: string }

/** Who is calling? Returns null when not logged in. */
export async function currentUser(auth: Auth, headers: Headers): Promise<SessionUser | null> {
  const s = await auth.api.getSession({ headers });
  if (!s) return null;
  const u = s.user as typeof s.user & { role?: string };
  return { id: u.id, name: u.name, email: u.email, role: u.role ?? 'member' };
}

/** Is public sign-up still open? Only until the first user (the owner) exists. */
export async function signupOpen(database: Database): Promise<boolean> {
  const [{ n }] = await database.query<{ n: number }>(sql`SELECT count(*)::int AS n FROM "user"`);
  return n === 0;
}
