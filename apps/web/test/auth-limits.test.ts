// M3.5: limits on the unauthenticated account endpoints, the client IP, and the breach check.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { AUTH_LIMITS, clientIp, limitKey, nextLimitState } from '@/server/auth-limits';
import { isBreachedPassword } from '@/server/breached';

describe('nextLimitState', () => {
  const limit = { max: 3, windowMs: 60_000 };

  it('allows up to the limit in a window, then gives a retry time', () => {
    let s = nextLimitState(undefined, 0, limit);
    expect(s.allowed).toBe(true);
    s = nextLimitState(s.state, 10_000, limit);
    s = nextLimitState(s.state, 20_000, limit);
    expect(s).toMatchObject({ allowed: true, state: { count: 3 } });
    s = nextLimitState(s.state, 30_000, limit);
    expect(s).toMatchObject({ allowed: false, retryAfter: 30 });
  });

  it('starts a new window once the old one has passed (nothing stays locked)', () => {
    const over = { windowStart: 0, count: 99 };
    expect(nextLimitState(over, 60_000, limit)).toMatchObject({
      allowed: true,
      state: { windowStart: 60_000, count: 1 },
    });
  });

  it('has sane limits', () => {
    expect(AUTH_LIMITS.signInPerUser.max).toBeLessThan(AUTH_LIMITS.signInPerIp.max);
  });
});

describe('limitKey', () => {
  it('never contains the raw value, and differs by limit and by pepper', () => {
    const k = limitKey('signInPerIp', '203.0.113.7', 'pepper');
    expect(k).toMatch(/^signInPerIp_[0-9a-f]{40}$/);
    expect(k).not.toContain('203.0.113.7');
    expect(limitKey('signUpPerIp', '203.0.113.7', 'pepper')).not.toBe(k);
    expect(limitKey('signInPerIp', '203.0.113.7', 'other')).not.toBe(k);
  });
});

describe('clientIp', () => {
  const h = (o: Record<string, string>) => new Headers(o);
  it('on Vercel prefers the edge-set x-real-ip', () => {
    expect(
      clientIp(h({ 'x-real-ip': '203.0.113.7', 'x-forwarded-for': '6.6.6.6' }), { VERCEL: '1' }),
    ).toBe('203.0.113.7');
  });
  it('elsewhere uses the first x-forwarded-for entry, else "unknown"', () => {
    expect(clientIp(h({ 'x-forwarded-for': '198.51.100.1, 10.0.0.1' }), {})).toBe('198.51.100.1');
    expect(clientIp(h({}), {})).toBe('unknown');
    expect(clientIp(h({ 'x-forwarded-for': 'x'.repeat(65) }), {})).toBe('unknown');
  });
});

describe('isBreachedPassword (k-anonymity)', () => {
  const sha1 = (s: string) => createHash('sha1').update(s).digest('hex').toUpperCase();
  const fakeRange =
    (breached: string[]) =>
    async (url: string | URL | Request): Promise<Response> => {
      const prefix = String(url).slice(-5);
      const lines = breached
        .map(sha1)
        .filter((h) => h.startsWith(prefix))
        .map((h) => `${h.slice(5)}:42`);
      return new Response([...lines, '0000000000000000000000000000000000A:0'].join('\r\n'));
    };

  it('sends only the 5-character prefix and finds a breached password', async () => {
    const urls: string[] = [];
    const f = (async (u: string | URL | Request) => {
      urls.push(String(u));
      return fakeRange(['correct horse battery staple'])(u);
    }) as typeof fetch;
    expect(await isBreachedPassword('correct horse battery staple', f)).toBe(true);
    expect(urls[0]).toBe(
      `https://api.pwnedpasswords.com/range/${sha1('correct horse battery staple').slice(0, 5)}`,
    );
    expect(
      await isBreachedPassword('violet tram kettle orbit', fakeRange([]) as typeof fetch),
    ).toBe(false);
  });

  it('ignores padding rows (count 0) and fails open on errors', async () => {
    const down = (async () => {
      throw new Error('offline');
    }) as typeof fetch;
    expect(await isBreachedPassword('anything at all here', down)).toBe(false);
    const http500 = (async () => new Response('', { status: 500 })) as typeof fetch;
    expect(await isBreachedPassword('anything at all here', http500)).toBe(false);
  });
});
