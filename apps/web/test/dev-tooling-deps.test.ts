// SEC-017: tar (and ws) are overridden for firebase-tools, the emulator and deploy CLI. The tar
// fixes exist only in tar 8, a major version. firebase-tools calls tar only as
// `require("tar").create({ gzip, cwd, file }, files)`; prove that still works, resolved exactly as
// firebase-tools resolves it. (The emulators themselves are exercised by the e2e suite.)
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const fromTools = createRequire(createRequire(`${root}/package.json`).resolve('firebase-tools'));
const dir = mkdtempSync(join(tmpdir(), 'kosh-tar-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe('firebase-tools dependencies after the SEC-017 overrides', () => {
  it('uses a tar without the extraction advisories (8.0.2 or later)', () => {
    const { version } = fromTools('tar/package.json') as { version: string };
    const [major, minor, patch] = version.split('.').map(Number);
    expect(major! > 8 || (major === 8 && (minor! > 0 || patch! >= 2))).toBe(true);
  });

  it('tar.create still makes a gzipped archive the way firebase-tools calls it', async () => {
    const tar = fromTools('tar') as {
      create: (opts: object, files: string[]) => Promise<void>;
      list: (opts: object) => Promise<void>;
    };
    writeFileSync(join(dir, 'a.txt'), 'hello');
    const file = join(dir, 'out.tar.gz');
    await tar.create({ gzip: true, portable: true, cwd: dir, file }, ['a.txt']);
    expect(statSync(file).size).toBeGreaterThan(0);
    const names: string[] = [];
    await tar.list({ file, onReadEntry: (e: { path: string }) => names.push(e.path) });
    expect(names).toEqual(['a.txt']);
  });

  it('ws loads with the fixed version (8.23 or later)', () => {
    const { version } = fromTools('ws/package.json') as { version: string };
    const [major, minor] = version.split('.').map(Number);
    expect(major === 8 && minor! >= 23).toBe(true);
    expect(typeof (fromTools('ws') as { WebSocketServer: unknown }).WebSocketServer).toBe(
      'function',
    );
  });
});
