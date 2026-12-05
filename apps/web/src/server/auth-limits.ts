import { createHmac } from 'node:crypto';

/**
 * Limits on the unauthenticated account endpoints (docs/m3.5/auth-design.md §3, §5, §9). Keys
 * are HMAC'd (an IP address is personal data), counted in fixed windows, and nothing is ever
 * locked: going over only means waiting, so nobody can lock someone else out.
 */
export const AUTH_LIMITS = {
  /** Username sign-in, per username and per IP. */
  signInPerUser: { max: 10, windowMs: 15 * 60_000 },
  signInPerIp: { max: 30, windowMs: 15 * 60_000 },
  /** New accounts per IP. */
  signUpPerIp: { max: 5, windowMs: 60 * 60_000 },
  /** Username availability checks per IP. */
  availabilityPerIp: { max: 30, windowMs: 60_000 },
  /** Password-reset requests per identifier and per IP. */
  resetPerIdentifier: { max: 5, windowMs: 60 * 60_000 },
  resetPerIp: { max: 20, windowMs: 60 * 60_000 },
} as const;

export type LimitName = keyof typeof AUTH_LIMITS;

export interface LimitState {
  windowStart: number;
  count: number;
}

/** Count one attempt. `allowed` false means over the limit; `retryAfter` is in seconds. */
export function nextLimitState(
  prev: LimitState | undefined,
  now: number,
  limit: { max: number; windowMs: number },
): { state: LimitState; allowed: boolean; retryAfter: number } {
  const fresh = !prev || now - prev.windowStart >= limit.windowMs;
  const state = fresh ? { windowStart: now, count: 1 } : { ...prev, count: prev.count + 1 };
  const allowed = state.count <= limit.max;
  const retryAfter = allowed ? 0 : Math.ceil((state.windowStart + limit.windowMs - now) / 1000);
  return { state, allowed, retryAfter };
}

/** Document id for a limit counter: never the raw IP, username or email. */
export function limitKey(name: LimitName, key: string, pepper: string): string {
  const digest = createHmac('sha256', pepper).update(`${name}:${key}`).digest('hex').slice(0, 40);
  return `${name}_${digest}`;
}

/**
 * The caller's IP. On Vercel, `x-real-ip` / `x-forwarded-for` are set by Vercel's edge (whether
 * it overwrites a client-sent value is checked on staging by the security-auditor suite). Off
 * Vercel (local, CI) the header is trusted so tests can simulate several clients.
 */
export function clientIp(headers: Headers, env: Record<string, string | undefined> = process.env) {
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  const real = headers.get('x-real-ip')?.trim();
  const ip = env.VERCEL ? (real ?? forwarded) : (forwarded ?? real);
  return ip && ip.length <= 64 ? ip : 'unknown';
}
