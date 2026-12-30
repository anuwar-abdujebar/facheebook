import type { Session } from '@supabase/supabase-js';

const LOCAL_DEMO_SESSION_KEY = 'fachee_local_demo_session';
const LOCAL_DEMO_EMAIL = 'demo@facheebook.local';

function createDemoUserId(): string {
  const secureCrypto = globalThis.crypto;
  if (typeof secureCrypto?.randomUUID === 'function') {
    return secureCrypto.randomUUID();
  }
  if (typeof secureCrypto?.getRandomValues === 'function') {
    const bytes = secureCrypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  throw new Error('Secure random UUID generation is unavailable.');
}

export function createLocalDemoSession(name = 'Demo Student'): Session {
  const now = new Date();
  const expiresAt = Math.floor(now.getTime() / 1000) + 60 * 60;

  return {
    access_token: 'local-demo-access-token',
    refresh_token: 'local-demo-refresh-token',
    expires_in: 60 * 60,
    expires_at: expiresAt,
    token_type: 'bearer',
    user: {
      id: createDemoUserId(),
      email: LOCAL_DEMO_EMAIL,
      app_metadata: { provider: 'local-demo', providers: ['local-demo'] },
      user_metadata: { first_name: name.trim() || 'Demo Student' },
      aud: 'authenticated',
      created_at: now.toISOString(),
    },
  } as Session;
}

export function isLocalDemoSession(session: Session | null | undefined): boolean {
  if (!session?.user) return false;
  return (
    session.user.email === LOCAL_DEMO_EMAIL &&
    session.user.app_metadata?.provider === 'local-demo'
  );
}

export function getStoredLocalDemoSession(): Session | null {
  try {
    const raw = localStorage.getItem(LOCAL_DEMO_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Session | null;
    return isLocalDemoSession(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function setStoredLocalDemoSession(session: Session): void {
  try {
    localStorage.setItem(LOCAL_DEMO_SESSION_KEY, JSON.stringify(session));
  } catch {
    // Ignore storage failures in private browsing or locked-down contexts.
  }
}

export function clearStoredLocalDemoSession(): void {
  try {
    localStorage.removeItem(LOCAL_DEMO_SESSION_KEY);
  } catch {
    // Ignore storage failures in private browsing or locked-down contexts.
  }
}
