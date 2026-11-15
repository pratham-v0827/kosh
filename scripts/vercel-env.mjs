#!/usr/bin/env node
// Push Kosh's environment variables to Vercel and redeploy production, without showing any value.
// Run it yourself (it handles credentials):
//
//   1. Vercel → Account Settings → Tokens → Create (scope: your team, expiry: 1 day).
//   2. node scripts/vercel-env.mjs              (all variables, Production + Preview, then redeploy)
//      node scripts/vercel-env.mjs --no-redeploy
//      It asks for the token in a hidden prompt (nothing is shown or saved). Alternatively put it,
//      alone, in .secrets/vercel-token.txt (git-ignored) or VERCEL_TOKEN. Never paste it in chat.
//
// Reads the variables from .secrets/vercel-production.env (NAME=value lines). Prints only names
// and HTTP statuses. Uses Vercel's REST API: https://vercel.com/docs/rest-api
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const PROJECT = 'kosh';
const TEAM_SLUG = 'pratham-v-s-projects';
const API = 'https://api.vercel.com';

/** Read a line from the terminal without echoing it (the token never appears on screen). */
function askHidden(question) {
  return new Promise((resolveAnswer) => {
    const stdin = process.stdin;
    if (!stdin.isTTY) {
      resolveAnswer('');
      return;
    }
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    let answer = '';
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stdout.write('\n');
          resolveAnswer(answer);
          return;
        }
        if (ch === '\u0003') process.exit(130); // Ctrl+C
        if (ch === '\u007f' || ch === '\b') answer = answer.slice(0, -1);
        else answer += ch;
      }
    };
    stdin.on('data', onData);
  });
}

const tokenFile = resolve(ROOT, '.secrets/vercel-token.txt');
let token = (
  process.env.VERCEL_TOKEN ?? (existsSync(tokenFile) ? readFileSync(tokenFile, 'utf8') : '')
).trim();
if (!token) token = (await askHidden('Paste your Vercel token (hidden), then Enter: ')).trim();
if (!token) {
  console.error('No Vercel token given.');
  process.exit(2);
}
const envFile = resolve(ROOT, '.secrets/vercel-production.env');
if (!existsSync(envFile)) {
  console.error('Missing .secrets/vercel-production.env');
  process.exit(2);
}

const vars = readFileSync(envFile, 'utf8')
  .split(/\r?\n/)
  .filter((l) => l && !l.startsWith('#') && l.includes('='))
  .map((l) => {
    const i = l.indexOf('=');
    return { key: l.slice(0, i).trim(), value: l.slice(i + 1).trim() };
  })
  .filter((v) => /^[A-Z][A-Z0-9_]*$/.test(v.key) && v.value);

const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
const q = `slug=${encodeURIComponent(TEAM_SLUG)}`;

let failed = 0;
for (const { key, value } of vars) {
  // Public build-time values stay readable in the dashboard; everything else is encrypted.
  const type = key.startsWith('NEXT_PUBLIC_') ? 'plain' : 'encrypted';
  const r = await fetch(`${API}/v10/projects/${PROJECT}/env?upsert=true&${q}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ key, value, type, target: ['production', 'preview'] }),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) failed++;
  console.log(
    `${key.padEnd(38)} ${r.ok ? 'set' : `FAILED (HTTP ${r.status}: ${body.error?.code ?? ''})`}`,
  );
}
if (failed) {
  console.error(`\n${failed} variable(s) failed; nothing redeployed.`);
  process.exit(1);
}

if (!process.argv.includes('--no-redeploy')) {
  const list = await fetch(
    `${API}/v6/deployments?projectId=${PROJECT}&target=production&limit=1&${q}`,
    { headers },
  ).then((r) => r.json());
  const latest = list.deployments?.[0];
  if (!latest) {
    console.error('No production deployment found to redeploy.');
    process.exit(1);
  }
  const r = await fetch(`${API}/v13/deployments?forceNew=1&${q}`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ name: PROJECT, deploymentId: latest.uid, target: 'production' }),
  });
  const d = await r.json().catch(() => ({}));
  console.log(
    r.ok
      ? `\nRedeploy started: https://${d.url} (production alias updates when it is ready)`
      : `\nRedeploy FAILED (HTTP ${r.status}: ${d.error?.code ?? ''})`,
  );
}
