import 'server-only';
import {
  type CompleteProfileInput,
  CONSENT_VERSION,
  type ConsentInput,
  DEFAULT_SETTINGS,
  PASSWORD_MESSAGES,
  secureRandom,
  type ProfileUpdateInput,
  type SignUpInput,
  suggestUsernames,
  usernameFromName,
  usernameProblem,
  USERNAME_MESSAGES,
} from '@kosh/contracts';
import { FieldValue, type Transaction } from 'firebase-admin/firestore';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { type AuthedAccount, requireRecentSignIn } from './auth';
import { AUTH_LIMITS, limitKey, type LimitName, nextLimitState } from './auth-limits';
import { isBreachedPassword } from './breached';
import { HttpError } from './http';
import { passwordMatches, sendPasswordResetEmail } from './identity-toolkit';
import { providerContext } from './market';

/**
 * Accounts (docs/m3.5/auth-design.md): sign-up, profile completion, usernames, username sign-in,
 * password reset, password changes and "sign out of all devices".
 *
 *   users/{uid}.profile         { displayName, username, avatar, adult, createdAt }
 *   users/{uid}/consents/{id}   append-only consent records
 *   usernames/{name}            { uid, createdAt }     server-only
 *   usernameHolds/{name}        { uid, until }         server-only, 30 days after a rename
 *   authLimits/{key}            rate-limit counters    server-only
 */

const HOLD_MS = 30 * 24 * 60 * 60_000;
const pepper = () => process.env.AUTH_LIMIT_PEPPER || process.env.CRON_SECRET || 'kosh-local';

// ---------- limits ----------

/** Count one attempt against a limit; throws 429 once over it. */
export async function hitLimit(name: LimitName, key: string, now = Date.now()): Promise<void> {
  const db = adminDb();
  const ref = db.doc(`authLimits/${limitKey(name, key, pepper())}`);
  const limit = AUTH_LIMITS[name];
  const result = await db.runTransaction(async (tx) => {
    const prev = (await tx.get(ref)).data() as { windowStart: number; count: number } | undefined;
    const next = nextLimitState(prev, now, limit);
    // expiresAt: a Firestore TTL policy removes old counters (docs/self-hosting.md).
    tx.set(ref, { ...next.state, expiresAt: new Date(next.state.windowStart + limit.windowMs) });
    return next;
  });
  if (!result.allowed) {
    throw new HttpError(429, 'TOO_MANY_ATTEMPTS', 'Too many attempts. Try again a little later', {
      retryAfter: result.retryAfter,
    });
  }
}

// ---------- usernames ----------

async function usernameFree(tx: Transaction | null, name: string, uid: string | null) {
  const db = adminDb();
  const [taken, hold] = tx
    ? await Promise.all([
        tx.get(db.doc(`usernames/${name}`)),
        tx.get(db.doc(`usernameHolds/${name}`)),
      ])
    : await db.getAll(db.doc(`usernames/${name}`), db.doc(`usernameHolds/${name}`));
  if (taken!.exists && taken!.get('uid') !== uid) return false;
  const until = hold!.get('until') as number | undefined;
  if (hold!.exists && hold!.get('uid') !== uid && until && until > Date.now()) return false;
  return true;
}

export interface Availability {
  username: string;
  available: boolean;
  reason?: string;
  suggestions?: string[];
}

/** "✓ Available" / "Taken — try ramesh_s24". Never says who owns a name. */
export async function usernameAvailability(name: string, ip: string): Promise<Availability> {
  await hitLimit('availabilityPerIp', ip);
  const problem = usernameProblem(name);
  if (problem) return { username: name, available: false, reason: USERNAME_MESSAGES[problem] };
  if (await usernameFree(null, name, null)) return { username: name, available: true };
  const suggestions: string[] = [];
  for (const s of suggestUsernames(name)) {
    if (await usernameFree(null, s, null)) suggestions.push(s);
  }
  return { username: name, available: false, reason: 'That username is taken', suggestions };
}

/** First free name in base, base2, base3…, base + random digits. */
async function generateUsername(base: string): Promise<string> {
  const b = base.slice(0, 16);
  const candidates = [b, ...Array.from({ length: 8 }, (_, i) => `${b}${i + 2}`)].filter(
    (n) => usernameProblem(n) === null,
  );
  for (const c of candidates) if (await usernameFree(null, c, null)) return c;
  for (let i = 0; i < 20; i++) {
    const c = `${b}${1000 + Math.floor(secureRandom() * 9000)}`;
    if (usernameProblem(c) === null && (await usernameFree(null, c, null))) return c;
  }
  throw new HttpError(503, 'TRY_AGAIN', 'Could not pick a username. Please try again');
}

// ---------- profile + consent ----------

function writeProfileAndConsent(
  tx: Transaction,
  uid: string,
  profile: { displayName: string; username: string; avatar: string },
  consent: ConsentInput,
  method: 'signup' | 'google' | 'onboarding',
  userDocExists: boolean,
) {
  const db = adminDb();
  const now = FieldValue.serverTimestamp();
  tx.set(db.doc(`usernames/${profile.username}`), { uid, createdAt: now });
  const fields = { profile: { ...profile, adult: true, createdAt: now }, updatedAt: now };
  if (userDocExists) tx.set(db.doc(`users/${uid}`), fields, { merge: true });
  else tx.set(db.doc(`users/${uid}`), { ...fields, settings: DEFAULT_SETTINGS, createdAt: now });
  for (const [type, accepted] of [
    ['terms', consent.terms],
    ['privacy', consent.privacy],
    ['adult', consent.adult],
    ['emails', consent.emails],
  ] as const) {
    tx.set(db.collection(`users/${uid}/consents`).doc(), {
      type,
      version: CONSENT_VERSION,
      accepted,
      at: now,
      method,
    });
  }
}

/** Email sign-up: validate, create the Auth user, then claim the username atomically. */
export async function signUp(input: SignUpInput, ip: string): Promise<{ uid: string }> {
  await hitLimit('signUpPerIp', ip);
  if (await isBreachedPassword(input.password, providerContext().fetch)) {
    throw new HttpError(422, 'VALIDATION_FAILED', PASSWORD_MESSAGES.BREACHED, {
      fields: { password: PASSWORD_MESSAGES.BREACHED },
    });
  }
  if (!(await usernameFree(null, input.username, null))) {
    throw new HttpError(409, 'USERNAME_TAKEN', 'That username is taken', {
      suggestions: suggestUsernames(input.username),
    });
  }

  let uid: string;
  try {
    uid = (
      await adminAuth().createUser({
        email: input.email,
        password: input.password,
        displayName: input.displayName,
        emailVerified: false,
      })
    ).uid;
  } catch (e) {
    if ((e as { code?: string }).code === 'auth/email-already-exists') {
      // Firebase's own public sign-up endpoint reveals this too; said plainly, rate limited.
      throw new HttpError(
        409,
        'EMAIL_IN_USE',
        'An account with this email already exists. Sign in, or use Forgot password',
      );
    }
    throw e;
  }

  try {
    await adminDb().runTransaction(async (tx) => {
      if (!(await usernameFree(tx, input.username, uid))) {
        throw new HttpError(409, 'USERNAME_TAKEN', 'That username was just taken', {
          suggestions: suggestUsernames(input.username),
        });
      }
      writeProfileAndConsent(
        tx,
        uid,
        {
          displayName: input.displayName,
          username: input.username,
          avatar: input.avatar ?? 'initials',
        },
        input.consent,
        'signup',
        false,
      );
    });
  } catch (e) {
    await adminAuth()
      .deleteUser(uid)
      .catch(() => undefined); // no half-made accounts
    throw e;
  }
  return { uid };
}

/** Google sign-up (or an account from before M3.5): username generated unless one is given. */
export async function completeProfile(
  a: AuthedAccount,
  input: CompleteProfileInput,
): Promise<{ username: string }> {
  if (a.hasProfile) throw new HttpError(409, 'PROFILE_EXISTS', 'Your account is already set up');
  const displayName =
    input.displayName ?? a.name ?? (a.email ? a.email.split('@')[0]! : 'Kosh user');
  const username = input.username ?? (await generateUsername(usernameFromName(displayName)));
  const avatar = input.avatar ?? (a.provider === 'google.com' && a.picture ? 'google' : 'initials');

  await adminDb().runTransaction(async (tx) => {
    const user = await tx.get(adminDb().doc(`users/${a.uid}`));
    if (user.get('profile.username')) {
      throw new HttpError(409, 'PROFILE_EXISTS', 'Your account is already set up');
    }
    if (!(await usernameFree(tx, username, a.uid))) {
      throw new HttpError(409, 'USERNAME_TAKEN', 'That username is taken', {
        suggestions: suggestUsernames(username),
      });
    }
    writeProfileAndConsent(
      tx,
      a.uid,
      { displayName, username, avatar },
      input.consent,
      a.provider === 'google.com' ? 'google' : 'onboarding',
      user.exists,
    );
  });
  return { username };
}

/** Change name, avatar or username. A released username is held for 30 days. */
export async function updateProfile(uid: string, input: ProfileUpdateInput) {
  const db = adminDb();
  await db.runTransaction(async (tx) => {
    const user = await tx.get(db.doc(`users/${uid}`));
    const current = user.get('profile.username') as string | undefined;
    if (!current) throw new HttpError(403, 'PROFILE_REQUIRED', 'Finish setting up your account');
    const changes: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
    if (input.username && input.username !== current) {
      if (!(await usernameFree(tx, input.username, uid))) {
        throw new HttpError(409, 'USERNAME_TAKEN', 'That username is taken', {
          suggestions: suggestUsernames(input.username),
        });
      }
      tx.delete(db.doc(`usernames/${current}`));
      tx.set(db.doc(`usernameHolds/${current}`), { uid, until: Date.now() + HOLD_MS });
      tx.set(db.doc(`usernames/${input.username}`), {
        uid,
        createdAt: FieldValue.serverTimestamp(),
      });
      changes['profile.username'] = input.username;
    }
    if (input.displayName) changes['profile.displayName'] = input.displayName;
    if (input.avatar) changes['profile.avatar'] = input.avatar;
    tx.update(db.doc(`users/${uid}`), changes);
  });
}

// ---------- sign-in, reset, passwords, sessions ----------

const MIN_REPLY_MS = 400;
const settle = async (started: number) => {
  const wait = MIN_REPLY_MS - (Date.now() - started);
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
};
const INVALID = () =>
  new HttpError(401, 'INVALID_CREDENTIALS', 'That username or password is not right');

/**
 * Username + password sign-in. Returns a one-time custom token. Every failure (unknown name,
 * wrong password, Google-only or disabled account) gives the same answer after a similar delay,
 * and the email is never returned.
 */
export async function usernameSignIn(
  username: string,
  password: string,
  ip: string,
): Promise<{ token: string }> {
  const started = Date.now();
  await hitLimit('signInPerIp', ip);
  await hitLimit('signInPerUser', username);
  try {
    const owner = await adminDb().doc(`usernames/${username}`).get();
    const uid = owner.get('uid') as string | undefined;
    const user = uid
      ? await adminAuth()
          .getUser(uid)
          .catch(() => null)
      : null;
    if (!user || user.disabled || !user.email || !(await passwordMatches(user.email, password))) {
      throw INVALID();
    }
    return { token: await adminAuth().createCustomToken(user.uid) };
  } finally {
    await settle(started);
  }
}

/** "Forgot password" by email or username. Always the same answer, whatever happened. */
export async function requestPasswordReset(identifier: string, ip: string, continueUrl: string) {
  await hitLimit('resetPerIp', ip);
  const id = identifier.trim().toLowerCase();
  await hitLimit('resetPerIdentifier', id);
  let email: string | null = id.includes('@') ? id : null;
  if (!email) {
    const uid = (
      await adminDb()
        .doc(`usernames/${id.replace(/^@/, '')}`)
        .get()
    ).get('uid') as string | undefined;
    email = uid
      ? ((
          await adminAuth()
            .getUser(uid)
            .catch(() => null)
        )?.email ?? null)
      : null;
  }
  if (email) await sendPasswordResetEmail(email, continueUrl);
}

/** End every session: refresh tokens revoked, and ID tokens issued before now stop working. */
export async function endAllSessions(uid: string, nowSeconds = Math.floor(Date.now() / 1000)) {
  await adminAuth().revokeRefreshTokens(uid);
  await adminDb().doc(`users/${uid}`).set({ sessionsValidAfter: nowSeconds }, { merge: true });
}

/**
 * Set or change the password (also adds one to a Google-only account). Needs a recent sign-in;
 * ends every other session and returns a token so this device stays signed in.
 */
export async function setPassword(a: AuthedAccount, password: string): Promise<{ token: string }> {
  const now = Math.floor(Date.now() / 1000);
  requireRecentSignIn(a, now);
  if (!a.email) throw new HttpError(409, 'NO_EMAIL', 'This account has no email address');
  if (await isBreachedPassword(password, providerContext().fetch)) {
    throw new HttpError(422, 'VALIDATION_FAILED', PASSWORD_MESSAGES.BREACHED, {
      fields: { password: PASSWORD_MESSAGES.BREACHED },
    });
  }
  await adminAuth().updateUser(a.uid, { password });
  await endAllSessions(a.uid, now);
  // A token minted after the cut-off keeps THIS device signed in.
  await new Promise((r) => setTimeout(r, 1100));
  return { token: await adminAuth().createCustomToken(a.uid) };
}
