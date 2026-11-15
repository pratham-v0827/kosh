import { randomBytes } from 'node:crypto';
import { type App, deleteApp, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';

/**
 * The end-to-end user lives ONLY in the local Auth emulator (offline project demo-kosh). Every
 * helper here refuses to run against anything else, so these tests can never create or delete a
 * real account.
 */
export const PROJECT_ID = 'demo-kosh';
export const AUTH_HOST = '127.0.0.1:9099';
export const FIRESTORE_HOST = '127.0.0.1:8080';
export const E2E_USER = {
  name: 'pratham_test',
  displayName: 'Pratham Test',
  username: 'pratham_test',
  email: 'pratham_test@kosh.test',
  avatar: 'm03',
} as const;

function assertEmulatorOnly() {
  if (!PROJECT_ID.startsWith('demo-')) throw new Error('E2E runs only on a demo- project');
  for (const host of [AUTH_HOST, FIRESTORE_HOST]) {
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) {
      throw new Error(`E2E refuses a non-local emulator host: ${host}`);
    }
  }
  process.env.FIREBASE_AUTH_EMULATOR_HOST = AUTH_HOST;
  process.env.FIRESTORE_EMULATOR_HOST = FIRESTORE_HOST;
  process.env.GCLOUD_PROJECT = PROJECT_ID;
}

async function withAdmin<T>(fn: (app: App) => Promise<T>): Promise<T> {
  assertEmulatorOnly();
  const app = initializeApp({ projectId: PROJECT_ID }, `e2e-${randomBytes(4).toString('hex')}`);
  try {
    return await fn(app);
  } finally {
    await deleteApp(app);
  }
}

/**
 * Start each run from nothing: delete pratham_test and everything stored under it, then create it
 * again as a member (M3.5): verified email, password, then profile and consent through the app's
 * own API, exactly as onboarding does. The password is E2E_PASSWORD from the local environment,
 * else random for this run. It is handed to the tests in E2E_RUNTIME_PASSWORD (this process's
 * environment, which the test workers inherit) and is never printed, stored or committed.
 */
export async function resetE2EUser(appUrl: string): Promise<string> {
  const password = process.env.E2E_PASSWORD || `${randomBytes(18).toString('base64url')} e2e`;
  const uid = await withAdmin(async (app) => {
    const auth = getAuth(app);
    const db = getFirestore(app);
    const existing = await auth.getUserByEmail(E2E_USER.email).catch(() => null);
    if (existing) {
      await db.recursiveDelete(db.doc(`users/${existing.uid}`));
      await db.doc(`userMeta/${existing.uid}`).delete();
      await auth.deleteUser(existing.uid);
    }
    // Rate-limit counters from earlier runs (emulator only) would otherwise carry over.
    await db.recursiveDelete(db.collection('authLimits'));
    // Usernames and holds point at uids: release the old account's name too.
    await db.doc(`usernames/${E2E_USER.username}`).delete();
    await db.doc(`usernameHolds/${E2E_USER.username}`).delete();
    const user = await auth.createUser({
      email: E2E_USER.email,
      emailVerified: true,
      displayName: E2E_USER.displayName,
      password,
    });
    return user.uid;
  });
  const token = await emulatorIdToken(E2E_USER.email, password);
  for (const [path, body] of [
    ['/api/v1/session', undefined],
    [
      '/api/v1/profile',
      { username: E2E_USER.username, avatar: E2E_USER.avatar, consent: E2E_CONSENT },
    ],
  ] as const) {
    const r = await fetch(`${appUrl}${path}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (!r.ok) throw new Error(`E2E user setup: ${path} → HTTP ${r.status}`);
  }
  process.env.E2E_RUNTIME_PASSWORD = password;
  return uid;
}

/** The consent the E2E user gives (the current notice version). */
export const E2E_CONSENT = {
  version: '2026-11-15',
  terms: true,
  privacy: true,
  adult: true,
  emails: false,
};

/** Sign in against the Auth emulator's REST API (setup only; tests use the real UI). */
export async function emulatorIdToken(email: string, password: string): Promise<string> {
  assertEmulatorOnly();
  const r = await fetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    },
  );
  const j = (await r.json()) as { idToken?: string };
  if (!j.idToken) throw new Error('E2E: emulator sign-in failed');
  return j.idToken;
}

/** Apply an emailed action code (verify email), as the link's page would. */
export async function applyOobCode(oobLink: string): Promise<void> {
  assertEmulatorOnly();
  const oobCode = new URL(oobLink).searchParams.get('oobCode');
  const r = await fetch(
    `http://${AUTH_HOST}/identitytoolkit.googleapis.com/v1/accounts:update?key=demo-api-key`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oobCode }),
    },
  );
  if (!r.ok) throw new Error(`E2E: applying the action code failed (HTTP ${r.status})`);
}

/**
 * Shared market data (no user data) that a run must not inherit: the emulator is shared with
 * `pnpm dev`, whose real prices, exchange rate and histories would otherwise mix with the mock
 * ones. Cleared before a mock run and again after it, so the dev server never shows mock prices.
 */
const MARKET_COLLECTIONS = [
  'prices',
  'fx',
  'fxHistory',
  'indices',
  'priceHistory',
  'isinMap',
  'trackedInstruments',
  'providerBudgets',
];

export async function clearMarketData(): Promise<void> {
  await withAdmin(async (app) => {
    const db = getFirestore(app);
    for (const name of MARKET_COLLECTIONS) await db.recursiveDelete(db.collection(name));
  });
}

interface OobCode {
  email: string;
  requestType: string;
  oobLink: string;
}

type OobType = 'EMAIL_SIGNIN' | 'VERIFY_EMAIL' | 'PASSWORD_RESET';

async function oobCodes(email: string, type: OobType): Promise<OobCode[]> {
  assertEmulatorOnly();
  const r = await fetch(`http://${AUTH_HOST}/emulator/v1/projects/${PROJECT_ID}/oobCodes`);
  if (!r.ok) throw new Error(`Auth emulator: HTTP ${r.status}`);
  const { oobCodes: all = [] } = (await r.json()) as { oobCodes?: OobCode[] };
  return all.filter((c) => c.email === email && c.requestType === type);
}

/** The newest email of this kind the Auth emulator "sent" to an address. */
export async function latestOobLink(email: string, type: OobType): Promise<string | null> {
  return (await oobCodes(email, type)).at(-1)?.oobLink ?? null;
}

/** How many emails of this kind exist for an address (to wait for a new one). */
export async function oobCount(email: string, type: OobType): Promise<number> {
  return (await oobCodes(email, type)).length;
}
