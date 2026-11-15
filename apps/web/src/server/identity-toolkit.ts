import 'server-only';

/**
 * Firebase Auth's REST API (Identity Toolkit), for the two things the Admin SDK cannot do:
 * checking a password, and asking Firebase to SEND a password-reset email. Uses the project's
 * public web API key. In production that key should be restricted to the app's own address
 * (docs/self-hosting.md), so requests carry the app URL as their Referer.
 */
function url(method: string): string {
  const key = process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? '';
  const emulator = process.env.FIREBASE_AUTH_EMULATOR_HOST;
  return emulator
    ? `http://${emulator}/identitytoolkit.googleapis.com/v1/accounts:${method}?key=${encodeURIComponent(key)}`
    : `https://identitytoolkit.googleapis.com/v1/accounts:${method}?key=${encodeURIComponent(key)}`;
}

async function call(method: string, body: unknown): Promise<{ ok: boolean; data: unknown }> {
  const res = await fetch(url(method), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Referer: process.env.APP_BASE_URL ?? 'http://localhost:3000',
    },
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(8000),
  });
  return { ok: res.ok, data: await res.json().catch(() => null) };
}

/** True when the email and password match an account. Never throws for a wrong password. */
export async function passwordMatches(email: string, password: string): Promise<boolean> {
  const r = await call('signInWithPassword', { email, password, returnSecureToken: false });
  return r.ok;
}

/** Ask Firebase to email a password-reset link. Silent: the outcome is never reported. */
export async function sendPasswordResetEmail(email: string, continueUrl?: string): Promise<void> {
  await call('sendOobCode', {
    requestType: 'PASSWORD_RESET',
    email,
    ...(continueUrl ? { continueUrl } : {}),
  }).catch(() => undefined);
}
