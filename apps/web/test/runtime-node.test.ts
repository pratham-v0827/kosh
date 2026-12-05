// BUG-031: on Vercel every API route answered an empty HTTP 500. firebase-admin/auth failed to
// load: jwks-rsa 4 require()s jose, and jose 6 is ESM-only. Node 24 can require() an ES module,
// but Vercel's functions run with that turned off, the same as `--no-experimental-require-module`
// (seen on both its Node 26 and Node 24 runtimes). Fix: jwks-rsa uses jose 5, which ships a
// CommonJS build (pnpm-workspace.yaml override). The app also pins the .nvmrc Node major.
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const webDir = `${root}/apps/web`;
const nvmrc = readFileSync(`${root}/.nvmrc`, 'utf8').trim();
const web = JSON.parse(readFileSync(`${webDir}/package.json`, 'utf8')) as {
  engines?: { node?: string };
};
const requireFromWeb = createRequire(`${webDir}/package.json`);

describe('server runtime (BUG-031)', () => {
  it('apps/web pins the .nvmrc major (Vercel reads engines from the Root Directory)', () => {
    expect(nvmrc).toMatch(/^\d+$/);
    expect(web.engines?.node).toBe(`${nvmrc}.x`);
  });

  it('this Node is that major', () => {
    expect(process.versions.node.split('.')[0]).toBe(nvmrc);
  });

  it('firebase-admin loads with require(esm) turned off, as on Vercel', () => {
    const script = [
      "require('firebase-admin/app')",
      "require('firebase-admin/auth')",
      "require('firebase-admin/firestore')",
      "process.stdout.write('ok')",
    ].join(';');
    const out = execFileSync(process.execPath, ['--no-experimental-require-module', '-e', script], {
      cwd: webDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    expect(out).toBe('ok');
  }, 60_000); // a cold start of a separate Node process with firebase-admin takes several seconds

  it('jwks-rsa still turns a JWK into the right public key with the jose it gets', async () => {
    // Resolved the way firebase-admin resolves it (it is not a direct dependency of the app).
    const admin = requireFromWeb.resolve('firebase-admin');
    const jwksRsa = createRequire(admin).resolve('jwks-rsa');
    const utils = createRequire(jwksRsa)('./utils') as {
      retrieveSigningKeys: (
        keys: object[],
      ) => Promise<{ kid: string; getPublicKey: () => string }[]>;
    };
    const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk = { ...publicKey.export({ format: 'jwk' }), kid: 'k1', use: 'sig', alg: 'RS256' };
    const [key] = await utils.retrieveSigningKeys([jwk]);
    expect(key?.kid).toBe('k1');
    expect(key?.getPublicKey().trim()).toBe(
      (publicKey.export({ format: 'pem', type: 'spki' }) as string).trim(),
    );
  });
});
