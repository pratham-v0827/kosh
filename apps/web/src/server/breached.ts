import { createHash } from 'node:crypto';

/**
 * Has this password appeared in a known breach? Uses Have I Been Pwned's free "range" API with
 * k-anonymity: only the first 5 hex characters of the password's SHA-1 leave the server, and the
 * service returns every suffix in that range (padded, so the response size reveals nothing).
 * NIST SP 800-63B-4 asks verifiers to refuse compromised passwords.
 *
 * Fails OPEN: if the service cannot be reached, the password is accepted (length rules still
 * apply) rather than blocking every sign-up during an outage.
 */
const RANGE_URL = 'https://api.pwnedpasswords.com/range/';

export async function isBreachedPassword(
  password: string,
  fetchImpl: typeof fetch,
  timeoutMs = 3000,
): Promise<boolean> {
  const sha1 = createHash('sha1').update(password, 'utf8').digest('hex').toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  try {
    const res = await fetchImpl(`${RANGE_URL}${prefix}`, {
      headers: { 'Add-Padding': 'true', 'User-Agent': 'Kosh (open-source; password check)' },
      redirect: 'error',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!res.ok) return false;
    const body = await res.text();
    for (const line of body.split('\n')) {
      const [s, count] = line.trim().split(':');
      if (s === suffix && Number(count) > 0) return true;
    }
    return false;
  } catch {
    return false;
  }
}
