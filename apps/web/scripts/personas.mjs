#!/usr/bin/env node
// Persona test accounts (M3.5, docs/m3.5/auth-design.md §14), kept for the whole milestone.
//
//   pnpm --filter @kosh/web personas status  --project kosh-prod-ae53
//   pnpm --filter @kosh/web personas create  --project kosh-prod-ae53
//   pnpm --filter @kosh/web personas reset   --project kosh-prod-ae53 [--persona normal_user]
//   pnpm --filter @kosh/web personas flag-google --project kosh-prod-ae53   (after the manual
//       Google sign-up of the google_user persona)
//   ... --emulator --project demo-kosh                                      (local emulators)
//
// Every persona is a real account flagged as a TEST account on the server only: custom claim
// { test: true, persona } and users/{uid}.isTestAccount / .persona (never shown in the app,
// excluded from future analytics). Display names are ordinary fictional names.
//
// Credentials: passwords are random (24 characters), generated here, and written ONLY to
// .secrets/test-users.local.json (git-ignored). This script never prints a password.
// Inbox: .secrets/personas.config.json = { "inbox": "you@gmail.com", "googleEmail": "..." };
// each persona gets a plus-address of that inbox, so its emails reach only you.
//
// Admin credentials for a real project: .secrets/<project>-service-account.json, or
// FIREBASE_SERVICE_ACCOUNT_JSON_BASE64 / GOOGLE_APPLICATION_CREDENTIALS.
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cert, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const SECRETS = resolve(ROOT, '.secrets');
/** Only these projects may hold personas. */
const ALLOWED_PROJECTS = ['kosh-prod-ae53', 'demo-kosh'];
const CONSENT_VERSION = '2026-11-15';
const DEFAULT_SETTINGS = {
  baseCurrency: 'INR',
  numberFormat: 'indian',
  theme: 'system',
  email: { enabled: false, frequency: 'weekly', weekday: 1 },
};

export const PERSONAS = [
  {
    persona: 'security_auditor',
    displayName: 'Ramesh Sugham',
    username: 'ramesh.sugham',
    tag: 'ramesh',
    avatar: 'm03',
  },
  {
    persona: 'ethical_hacker',
    displayName: 'Ananya Rao',
    username: 'ananya.rao',
    tag: 'ananya',
    avatar: 'w04',
  },
  {
    persona: 'normal_user',
    displayName: 'Karthik Iyer',
    username: 'karthik.iyer',
    tag: 'karthik',
    avatar: 'm06',
  },
  {
    persona: 'hyperactive_user',
    displayName: 'Sneha Kulkarni',
    username: 'sneha.k',
    tag: 'sneha',
    avatar: 'w06',
  },
];
const GOOGLE_PERSONA = { persona: 'google_user', displayName: 'Vikram Joshi' };
/** Data a reset removes (the account, profile and consent records stay). */
const DATA_COLLECTIONS = [
  'transactions',
  'instruments',
  'manualPrices',
  'book',
  'snapshots',
  'series',
  'imports',
  'accounts',
  'corporateActions',
];

const args = process.argv.slice(2);
const command = args[0];
const opt = (name) =>
  args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : undefined;
const emulator = args.includes('--emulator');
const project = opt('project');

function fail(message) {
  console.error(message);
  process.exit(2);
}

if (!['status', 'create', 'reset', 'flag-google'].includes(command ?? '')) {
  fail(
    'Usage: personas <status|create|reset|flag-google> --project <id> [--persona <name>] [--emulator]',
  );
}
if (!project || !ALLOWED_PROJECTS.includes(project)) {
  fail(`Refusing: --project must be one of ${ALLOWED_PROJECTS.join(', ')}`);
}
if (emulator !== (project === 'demo-kosh')) fail('Use --emulator with demo-kosh, and only then.');

function adminApp() {
  if (emulator) {
    process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
    process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
    return initializeApp({ projectId: project });
  }
  if (process.env.FIREBASE_AUTH_EMULATOR_HOST || process.env.FIRESTORE_EMULATOR_HOST) {
    fail('Emulator variables are set; unset them to work on a real project.');
  }
  const file = resolve(SECRETS, `${project}-service-account.json`);
  const b64 = process.env.FIREBASE_SERVICE_ACCOUNT_JSON_BASE64;
  const sa = existsSync(file)
    ? JSON.parse(readFileSync(file, 'utf8'))
    : b64
      ? JSON.parse(Buffer.from(b64, 'base64').toString('utf8'))
      : null;
  if (!sa)
    fail(
      `No admin credentials: put the service-account key at .secrets/${project}-service-account.json`,
    );
  if (sa.project_id !== project) fail('That service-account key belongs to another project.');
  return initializeApp({ credential: cert(sa), projectId: project });
}

function readConfig() {
  const file = resolve(SECRETS, 'personas.config.json');
  if (!existsSync(file))
    fail('Missing .secrets/personas.config.json ({ "inbox": "...", "googleEmail": "..." })');
  const c = JSON.parse(readFileSync(file, 'utf8'));
  if (!/^[^@+\s]+@[^@\s]+\.[^@\s]+$/.test(c.inbox ?? ''))
    fail('personas.config.json: "inbox" must be a plain email address');
  return c;
}

const plusAddress = (inbox, tag) => {
  const [local, domain] = inbox.split('@');
  return `${local}+${tag}@${domain}`.toLowerCase();
};

const credentialsFile = resolve(SECRETS, 'test-users.local.json');
function readCredentials() {
  return existsSync(credentialsFile) ? JSON.parse(readFileSync(credentialsFile, 'utf8')) : {};
}
function writeCredentials(all) {
  writeFileSync(credentialsFile, `${JSON.stringify(all, null, 2)}\n`, { mode: 0o600 });
}

const app = adminApp();
const auth = getAuth(app);
const db = getFirestore(app);

/** Profile, consent and username exactly as the app's own sign-up writes them. */
async function ensureProfile(uid, p, persona) {
  await db.runTransaction(async (tx) => {
    const userRef = db.doc(`users/${uid}`);
    const nameRef = db.doc(`usernames/${p.username}`);
    const [user, name] = await Promise.all([tx.get(userRef), tx.get(nameRef)]);
    if (name.exists && name.get('uid') !== uid)
      throw new Error(`username ${p.username} belongs to another account`);
    const now = FieldValue.serverTimestamp();
    if (!name.exists) tx.set(nameRef, { uid, createdAt: now });
    const fields = {
      profile: {
        displayName: p.displayName,
        username: p.username,
        avatar: p.avatar,
        adult: true,
        createdAt: now,
      },
      isTestAccount: true,
      persona,
      updatedAt: now,
    };
    if (user.exists) tx.set(userRef, fields, { merge: true });
    else tx.set(userRef, { ...fields, settings: DEFAULT_SETTINGS, createdAt: now });
    if (!user.exists || !user.get('profile.username')) {
      for (const [type, accepted] of [
        ['terms', true],
        ['privacy', true],
        ['adult', true],
        ['emails', false],
      ]) {
        tx.set(db.collection(`users/${uid}/consents`).doc(), {
          type,
          version: CONSENT_VERSION,
          accepted,
          at: now,
          method: 'signup',
        });
      }
    }
  });
}

async function wipeData(uid) {
  for (const c of DATA_COLLECTIONS) await db.recursiveDelete(db.collection(`users/${uid}/${c}`));
  await db
    .doc(`users/${uid}`)
    .update({ sessionsValidAfter: FieldValue.delete(), updatedAt: FieldValue.serverTimestamp() });
}

const config = readConfig();
const creds = readCredentials();
creds[project] ??= {};
const only = opt('persona');
const chosen = PERSONAS.filter((p) => !only || p.persona === only);

if (command === 'status') {
  for (const p of [...PERSONAS, GOOGLE_PERSONA]) {
    const email = p.tag ? plusAddress(config.inbox, p.tag) : config.googleEmail;
    const u = email ? await auth.getUserByEmail(email).catch(() => null) : null;
    const claims = u?.customClaims ?? {};
    console.log(
      `${p.persona.padEnd(17)} ${u ? 'exists' : 'missing'}${u ? `  test-flag=${claims.test === true}  verified=${u.emailVerified}` : ''}  saved-credentials=${Boolean(creds[project][p.persona])}`,
    );
  }
} else if (command === 'create') {
  for (const p of chosen) {
    const email = plusAddress(config.inbox, p.tag);
    let u = await auth.getUserByEmail(email).catch(() => null);
    if (!u) {
      const password = randomBytes(18).toString('base64url'); // 24 characters, never printed
      u = await auth.createUser({
        email,
        password,
        displayName: p.displayName,
        emailVerified: true,
      });
      creds[project][p.persona] = {
        email,
        username: p.username,
        displayName: p.displayName,
        password,
      };
      writeCredentials(creds);
    } else if (!creds[project][p.persona]) {
      console.warn(
        `${p.persona}: exists but its password is not in .secrets; use "Forgot password" for its inbox.`,
      );
    }
    await auth.setCustomUserClaims(u.uid, { test: true, persona: p.persona });
    await ensureProfile(u.uid, p, p.persona);
    console.log(`${p.persona.padEnd(17)} ready (@${p.username})`);
  }
} else if (command === 'reset') {
  for (const p of chosen) {
    const u = await auth.getUserByEmail(plusAddress(config.inbox, p.tag)).catch(() => null);
    if (!u) {
      console.log(`${p.persona.padEnd(17)} missing (run create)`);
      continue;
    }
    if (u.customClaims?.test !== true)
      fail(`${p.persona}: not flagged as a test account; refusing to reset it.`);
    await wipeData(u.uid);
    await ensureProfile(u.uid, p, p.persona);
    await auth.revokeRefreshTokens(u.uid);
    console.log(`${p.persona.padEnd(17)} reset (data cleared; account, profile and consent kept)`);
  }
} else if (command === 'flag-google') {
  if (!config.googleEmail)
    fail('personas.config.json: add "googleEmail" for the google_user persona.');
  const u = await auth.getUserByEmail(config.googleEmail).catch(() => null);
  if (!u) fail('google_user: sign up with Google on the deployed app first.');
  if (!u.providerData.some((x) => x.providerId === 'google.com'))
    fail('google_user: that account has no Google sign-in.');
  await auth.setCustomUserClaims(u.uid, { test: true, persona: GOOGLE_PERSONA.persona });
  await db
    .doc(`users/${u.uid}`)
    .set({ isTestAccount: true, persona: GOOGLE_PERSONA.persona }, { merge: true });
  creds[project][GOOGLE_PERSONA.persona] = { email: config.googleEmail, signIn: 'google' };
  writeCredentials(creds);
  console.log('google_user       flagged as a test account');
}
process.exit(0);
