import 'server-only';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth, adminDb } from '@/lib/firebase/admin';
import { HttpError } from './http';

export interface AuthedAccount {
  uid: string;
  email: string | null;
  emailVerified: boolean;
  /** "password", "google.com", "custom" (username sign-in), "emailLink"… */
  provider: string;
  /** Seconds since the epoch when the user last signed in on this device. */
  authTime: number;
  name: string | null;
  picture: string | null;
  /** The Kosh profile (username, consent) is complete. */
  hasProfile: boolean;
}

export type AuthedUser = AuthedAccount;

async function verify(req: Request): Promise<DecodedIdToken> {
  const header = req.headers.get('authorization') ?? '';
  const match = /^Bearer ([A-Za-z0-9._-]+)$/.exec(header);
  if (!match) throw new HttpError(401, 'UNAUTHENTICATED', 'Please sign in');
  try {
    // checkRevoked: also rejects disabled (blocked) users and revoked refresh tokens.
    const decoded = await adminAuth().verifyIdToken(match[1]!, true);
    if (decoded.blocked === true) throw new HttpError(403, 'BLOCKED', 'This account is blocked');
    return decoded;
  } catch (e) {
    if (e instanceof HttpError) throw e;
    const code = (e as { code?: string }).code;
    if (code === 'auth/user-disabled') {
      throw new HttpError(403, 'BLOCKED', 'This account is blocked');
    }
    throw new HttpError(401, 'UNAUTHENTICATED', 'Your session has expired. Please sign in again');
  }
}

/**
 * A signed-in Firebase account whose session has not been ended by "Sign out of all devices"
 * or a password change. For onboarding routes: the profile may still be missing and the email
 * unverified.
 */
export async function requireAccount(req: Request): Promise<AuthedAccount> {
  const t = await verify(req);
  const user = await adminDb().doc(`users/${t.uid}`).get();
  const validAfter = user.get('sessionsValidAfter') as number | undefined;
  if (typeof validAfter === 'number' && t.auth_time < validAfter) {
    throw new HttpError(401, 'SESSION_ENDED', 'You were signed out. Please sign in again');
  }
  return {
    uid: t.uid,
    email: t.email ?? null,
    emailVerified: t.email_verified === true,
    provider: t.firebase.sign_in_provider,
    authTime: t.auth_time,
    name: typeof t.name === 'string' ? t.name : null,
    picture: typeof t.picture === 'string' ? t.picture : null,
    hasProfile: Boolean(user.get('profile.username')),
  };
}

/**
 * A member who may use the app: signed in, email verified (Google accounts always are), Kosh
 * profile complete (username + consent), session not ended. Every data route uses this.
 */
export async function requireUser(req: Request): Promise<AuthedUser> {
  const a = await requireAccount(req);
  if (!a.emailVerified) {
    throw new HttpError(403, 'EMAIL_NOT_VERIFIED', 'Verify your email address to continue');
  }
  if (!a.hasProfile) {
    throw new HttpError(403, 'PROFILE_REQUIRED', 'Finish setting up your account to continue');
  }
  return a;
}

/** Sensitive changes (password) need a sign-in within the last few minutes. */
export function requireRecentSignIn(a: AuthedAccount, nowSeconds: number, maxAgeSeconds = 300) {
  if (nowSeconds - a.authTime > maxAgeSeconds) {
    throw new HttpError(401, 'REAUTH_REQUIRED', 'Please sign in again to make this change');
  }
}
