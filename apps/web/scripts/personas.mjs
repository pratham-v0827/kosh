#!/usr/bin/env node
// Persona test accounts (M3.5, docs/m3.5/auth-design.md §14), kept for the whole milestone.
//
//   pnpm --filter @kosh/web personas status  --project kosh-prod-ae53
//   pnpm --filter @kosh/web personas create  --project kosh-prod-ae53
//   pnpm --filter @kosh/web personas reset   --project kosh-prod-ae53 [--persona normal_user]
//   pnpm --filter @kosh/web personas flag-google --project kosh-prod-ae53   (after the manual
//       Google sign-up of the google_user persona)
//   pnpm --filter @kosh/web personas seed --project kosh-prod-ae53 --base-url https://kosh-lime.vercel.app
//       (INVENTED portfolios from scripts/persona-seed-data.mjs, imported through the app's own
//       API as the persona; refuses an account that already has data: reset it first)
//   pnpm --filter @kosh/web personas seed-unlisted --project kosh-prod-ae53 --persona hyperactive_user --base-url https://kosh-lime.vercel.app
//       (finishes a seed that stopped during the unlisted holdings: the missing ones, as one import)
//   pnpm --filter @kosh/web personas audit --project kosh-prod-ae53 --base-url https://kosh-lime.vercel.app [--only AUTH-01,IDOR-01]
//       (Phase 4 security audit as security_auditor and ethical_hacker: scripts/persona-audit.mjs)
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
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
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

if (
  !['status', 'create', 'reset', 'flag-google', 'seed', 'seed-unlisted', 'audit'].includes(
    command ?? '',
  )
) {
  fail(
    'Usage: personas <status|create|reset|flag-google|seed|seed-unlisted|audit> --project <id> [--persona <name>] [--emulator] [--base-url <url>]',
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
} else if (command === 'seed') {
  await seed();
} else if (command === 'seed-unlisted') {
  await seedUnlisted();
} else if (command === 'audit') {
  process.exit(await audit());
}
process.exit(0);

/**
 * Phase 4 security audit (scripts/persona-audit.mjs) as security_auditor (A) and ethical_hacker
 * (B). Prints PASS/FAIL per check and writes artifacts/m3.5-audit/<target>-<time>.json. No token,
 * email or password is printed or saved. Returns the exit code.
 */
async function audit() {
  const base = seedTarget();
  const { auditChecks } = await import('./persona-audit.mjs');
  const persona = (name) => PERSONAS.find((p) => p.persona === name);
  const [ua, ub] = [
    await seedableUser(persona('security_auditor')),
    await seedableUser(persona('ethical_hacker')),
  ];
  const tokens = new Map();
  const tokenOf = (uid) => async (fresh) => {
    if (fresh || !tokens.has(uid)) tokens.set(uid, await idTokenFor(uid));
    return tokens.get(uid);
  };
  const fsBase = emulator
    ? `http://${process.env.FIRESTORE_EMULATOR_HOST}/v1/projects/${project}/databases/(default)/documents`
    : `https://firestore.googleapis.com/v1/projects/${project}/databases/(default)/documents`;
  const ctx = {
    base,
    https: base.startsWith('https://'),
    emulator,
    A: { uid: ua.uid, token: tokenOf(ua.uid) },
    B: { uid: ub.uid, token: tokenOf(ub.uid) },
    async call(method, path, o = {}) {
      const headers = { ...(o.token ? { Authorization: `Bearer ${o.token}` } : {}) };
      let body;
      if (o.form) body = o.form;
      else if (o.raw !== undefined) {
        body = o.raw;
        headers['Content-Type'] = 'application/json';
      } else if (o.body !== undefined && method !== 'GET') {
        body = JSON.stringify(o.body);
        headers['Content-Type'] = 'application/json';
      }
      Object.assign(headers, o.headers ?? {});
      const started = Date.now();
      const res = await fetch(`${base}${path}`, { method, headers, body, redirect: 'manual' });
      const text = await res.text();
      let json = null;
      try {
        json = JSON.parse(text);
      } catch {
        // not JSON
      }
      return { status: res.status, json, text, headers: res.headers, ms: Date.now() - started };
    },
    async fs(method, docPath, token, body, query) {
      const list = method === 'LIST';
      const url = `${fsBase}/${docPath}${list ? '?pageSize=1' : query ? `?${query}` : ''}`;
      const res = await fetch(url, {
        method: list ? 'GET' : method,
        headers: {
          Authorization: `Bearer ${token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      await res.arrayBuffer();
      return { status: res.status };
    },
    adminRead: async (path) => (await db.doc(path).get()).data(),
    adminList: async (path) =>
      (await db.collection(path).select().limit(50).get()).docs.map((d) => d.id),
    adminCount: async (path) => (await db.collection(path).count().get()).data().count,
    claims: async (uid) => (await auth.getUser(uid)).customClaims ?? {},
  };

  const onlyIds = opt('only')?.split(',');
  const results = [];
  for (const c of auditChecks(ctx)) {
    if (onlyIds && !onlyIds.includes(c.id)) continue;
    let r;
    try {
      r = await c.run();
    } catch (e) {
      r = { ok: false, detail: `threw: ${e.message}` };
    }
    results.push({ id: c.id, title: c.title, ok: r.ok, detail: r.detail });
    console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${c.id.padEnd(10)} ${c.title}\n        ${r.detail}`);
  }
  const failed = results.filter((r) => !r.ok).length;
  const target = emulator ? 'emulator' : new URL(base).host;
  const dir = resolve(ROOT, 'artifacts/m3.5-audit');
  mkdirSync(dir, { recursive: true });
  const file = resolve(dir, `${target}-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  writeFileSync(file, JSON.stringify({ target, at: new Date().toISOString(), results }, null, 2));
  console.log(`\n${results.length - failed} passed, ${failed} failed. Report: ${file}`);
  return failed === 0 ? 0 : 1;
}

/** Where each project's app may be seeded. Nothing else is ever called with a persona's token. */
function seedTarget() {
  const allowed = emulator
    ? ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://127.0.0.1:3100']
    : ['https://kosh-lime.vercel.app'];
  const base = (opt('base-url') ?? '').replace(/\/$/, '');
  if (!allowed.includes(base)) fail(`--base-url must be one of ${allowed.join(', ')}`);
  return base;
}

function webApiKey() {
  if (emulator) return 'demo-api-key';
  if (process.env.NEXT_PUBLIC_FIREBASE_API_KEY) return process.env.NEXT_PUBLIC_FIREBASE_API_KEY;
  const file = resolve(SECRETS, 'vercel-production.env');
  const line = existsSync(file)
    ? readFileSync(file, 'utf8')
        .split(/\r?\n/)
        .find((l) => l.startsWith('NEXT_PUBLIC_FIREBASE_API_KEY='))
    : undefined;
  if (!line)
    fail('No web API key: set NEXT_PUBLIC_FIREBASE_API_KEY or .secrets/vercel-production.env');
  return line.slice(line.indexOf('=') + 1);
}

/** An ID token for the persona from a custom token: no password is used or needed. */
async function idTokenFor(uid) {
  const host = emulator
    ? `http://${process.env.FIREBASE_AUTH_EMULATOR_HOST}/identitytoolkit.googleapis.com`
    : 'https://identitytoolkit.googleapis.com';
  const res = await fetch(`${host}/v1/accounts:signInWithCustomToken?key=${webApiKey()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token: await auth.createCustomToken(uid), returnSecureToken: true }),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.idToken)
    fail(`Could not sign in as the persona (${res.status} ${j.error?.message ?? ''})`);
  return j.idToken;
}

async function seed() {
  const base = seedTarget();
  const { seedPlan } = await import('./persona-seed-data.mjs');
  const support = '../../../packages/parsers/test/support';
  const { growwSheet, GROWW_SHEET_NAME, indmoneySheet, INDMONEY_SHEET_NAME } = await import(
    `${support}/fixture-data.ts`
  );
  const { writeXlsx } = await import(`${support}/write-xlsx.ts`);
  const { writeXls } = await import(`${support}/write-xls.ts`);
  // Yesterday in India, so no trade is ever in the future.
  const end = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date(Date.now() - 86_400_000),
  );
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  for (const p of chosen) {
    const plan = seedPlan(p.persona, end);
    if (!plan) {
      console.log(`${p.persona.padEnd(17)} starts empty (nothing to seed)`);
      continue;
    }
    const u = await seedableUser(p);
    const existing = await Promise.all(
      ['transactions', 'accounts', 'imports'].map((c) =>
        db.collection(`users/${u.uid}/${c}`).limit(1).get(),
      ),
    );
    if (existing.some((q) => !q.empty)) {
      console.log(`${p.persona.padEnd(17)} already has data; run reset first to seed it again`);
      continue;
    }
    const { call, importFile } = apiAs(base, await idTokenFor(u.uid));

    console.log(`${p.persona.padEnd(17)} seeding (trades up to ${end})`);
    for (const [i, f] of plan.csvFiles.entries()) {
      console.log(
        `  csv ${i + 1}/${plan.csvFiles.length}: ${await importFile(new TextEncoder().encode(f.csv), `seed-${i + 1}.csv`, 'text/csv')}`,
      );
    }
    if (plan.groww) {
      const bytes = writeXlsx([
        {
          name: GROWW_SHEET_NAME,
          rows: growwSheet({ rows: plan.groww.rows, asOn: plan.groww.asOn }),
        },
      ]);
      console.log(
        `  groww statement: ${await importFile(bytes, 'holdings.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')}`,
      );
    }
    if (plan.indmoney) {
      const bytes = writeXls([
        {
          name: INDMONEY_SHEET_NAME,
          rows: indmoneySheet({ rows: plan.indmoney.rows, asOn: plan.indmoney.asOn }),
        },
      ]);
      console.log(
        `  indmoney report: ${await importFile(bytes, 'holdings.xls', 'application/vnd.ms-excel')}`,
      );
    }
    for (const [i, h] of plan.manual.entries()) {
      // Manual edits are limited to 30 a minute per user.
      if (i) await sleep(4_500);
      await call('POST', '/api/v1/holdings/manual', h);
    }
    if (plan.manual.length) console.log(`  manual: ${plan.manual.length} unlisted holdings`);
    console.log(`${p.persona.padEnd(17)} seeded`);
  }
}

/** A persona's account, only if it exists and carries the server-side test flag. */
async function seedableUser(p) {
  const u = await auth.getUserByEmail(plusAddress(config.inbox, p.tag)).catch(() => null);
  if (!u) fail(`${p.persona}: missing (run create)`);
  if (u.customClaims?.test !== true) fail(`${p.persona}: not flagged as a test account; refusing.`);
  return u;
}

/** The app's API, called as one persona. */
function apiAs(base, token) {
  const call = async (method, path, body, form) => {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${token}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: form ?? (body ? JSON.stringify(body) : undefined),
    });
    const j = await res.json().catch(() => null);
    if (!res.ok)
      throw new Error(
        `${method} ${path} -> ${res.status} ${j?.error?.code ?? ''} ${j?.error?.message ?? ''}`,
      );
    return j;
  };
  const importFile = async (bytes, fileName, type) => {
    const form = new FormData();
    form.append('file', new Blob([bytes], { type }), fileName);
    const preview = await call('POST', '/api/v1/imports', undefined, form);
    if (preview.alreadyImported) return 'already imported';
    if (preview.counts.needsAttention > 0) {
      const reasons = [...new Set(preview.issues.map((i) => i.message))].slice(0, 5).join('; ');
      throw new Error(
        `${fileName}: ${preview.counts.needsAttention} rows need attention (${reasons})`,
      );
    }
    await call('POST', `/api/v1/imports/${preview.importId}/confirm`, {});
    const added = preview.counts.new ?? preview.counts.added;
    return `${added} new, ${preview.counts.newHoldings} new holdings${preview.counts.unresolved ? `, ${preview.counts.unresolved} unmatched` : ''}`;
  };
  return { call, importFile };
}

/**
 * Finish a seed that stopped during the manual unlisted holdings: the missing ones (by name) go in
 * as ONE CSV import, without a current price. SEC-018: a manual add per holding re-reads the
 * whole ledger each time; one import reads it about three times.
 */
async function seedUnlisted() {
  const base = seedTarget();
  const { seedPlan, unlistedCsv } = await import('./persona-seed-data.mjs');
  const end = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(
    new Date(Date.now() - 86_400_000),
  );
  for (const p of chosen) {
    const manual = seedPlan(p.persona, end)?.manual ?? [];
    if (manual.length === 0) {
      console.log(`${p.persona.padEnd(17)} has no unlisted holdings to seed`);
      continue;
    }
    const u = await seedableUser(p);
    const have = await db
      .collection(`users/${u.uid}/instruments`)
      .where('assetClass', '==', 'UNLISTED')
      .select('name')
      .get();
    const names = new Set(have.docs.map((d) => d.get('name')));
    const missing = manual.filter((h) => !names.has(h.instrument.name));
    if (missing.length === 0) {
      console.log(`${p.persona.padEnd(17)} already has all ${manual.length} unlisted holdings`);
      continue;
    }
    const { importFile } = apiAs(base, await idTokenFor(u.uid));
    const file = unlistedCsv(missing);
    console.log(
      `${p.persona.padEnd(17)} unlisted (${names.size} already there): ${await importFile(new TextEncoder().encode(file.csv), 'unlisted.csv', 'text/csv')}`,
    );
  }
}
