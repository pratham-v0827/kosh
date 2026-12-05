// GitHub Actions workflows: least privilege, actions pinned to commits, and the Firestore rules
// deploy (M3.5 Phase 5) gated on the rules tests, with its key never printed or left on disk.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dir = fileURLToPath(new URL('../../../.github/workflows/', import.meta.url));
const workflows = readdirSync(dir)
  .filter((f) => f.endsWith('.yml'))
  .map((f) => ({ name: f, text: readFileSync(dir + f, 'utf8') }));

/** The only write permissions any workflow may ask for. */
const ALLOWED_WRITES: Record<string, string[]> = {
  'codeql.yml': ['security-events'], // uploads its results
};

describe('workflows', () => {
  it.each(workflows.map((w) => [w.name, w.text]))(
    '%s: read-only token and actions pinned to a commit',
    (name, text) => {
      expect(text).toMatch(/^permissions:\n {2}contents: read$/m);
      expect(text).not.toMatch(/write-all/);
      const writes = [...text.matchAll(/^\s+([\w-]+):\s*write\b/gm)].map((m) => m[1]);
      expect(writes).toEqual(ALLOWED_WRITES[name] ?? []);
      for (const [, ref] of text.matchAll(/uses: [^@\s]+@(\S+)/g)) {
        expect(ref).toMatch(/^[0-9a-f]{40}$/);
      }
      expect(text).not.toMatch(/pull_request_target/);
    },
  );

  it('the rules deploy runs from main only, after the rules tests, behind the production environment', () => {
    const w = workflows.find((x) => x.name === 'deploy-firebase.yml')!.text;
    expect(w).toMatch(/push:\n {4}branches: \[main\]/);
    expect(w).not.toMatch(/pull_request/);
    expect(w).toMatch(/environment: production/);
    // Off until the owner sets it up: a skipped job neither fails nor creates the environment.
    expect(w).toMatch(/^ {4}if: vars\.KOSH_DEPLOY_RULES == 'true'$/m);
    expect(w.indexOf('pnpm test:rules')).toBeGreaterThan(0);
    expect(w.indexOf('pnpm test:rules')).toBeLessThan(w.indexOf('firebase deploy'));
    expect(w).toMatch(/--only firestore:rules,firestore:indexes/);
  });

  // CodeQL alert 5 (PR #28): js/insufficient-password-hash matched the breached-password check,
  // which must send the SHA-1 prefix the Have I Been Pwned range API requires. Kosh never stores
  // or verifies password hashes (Firebase Authentication does), so the rule is off, and these
  // tests keep that exclusion from hiding anything else.
  it('CodeQL skips only the password-hash rule, through a reviewed config file', () => {
    const w = workflows.find((x) => x.name === 'codeql.yml')!.text;
    expect(w).toMatch(/config-file: \.\/\.github\/codeql\/codeql-config\.yml/);
    expect(w).toMatch(/queries: security-extended/);
    const config = readFileSync(
      fileURLToPath(new URL('../../../.github/codeql/codeql-config.yml', import.meta.url)),
      'utf8',
    );
    expect([...config.matchAll(/^\s+id: (\S+)$/gm)].map((m) => m[1])).toEqual([
      'js/insufficient-password-hash',
    ]);
    expect(config).not.toMatch(/paths-ignore|paths:/);
  });

  it('the breached-password check is the only code that hashes a password', () => {
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const files = execFileSync(
      'git',
      [
        'ls-files',
        '--',
        ':(glob)apps/*/src/**',
        ':(glob)packages/*/src/**',
        'scripts',
        'apps/web/scripts',
      ],
      { cwd: root, encoding: 'utf8' },
    )
      .split('\n')
      .filter((f) => /\.(m?[jt]sx?)$/.test(f));
    const hashing = files.filter((f) => {
      const text = readFileSync(root + f, 'utf8');
      return /createHash\(|subtle\.digest\(/.test(text) && /password/i.test(text);
    });
    // The check itself, and the mock range service the emulator tests use (same protocol).
    expect(hashing).toEqual(['apps/web/src/server/breached.ts', 'packages/prices/src/mock.ts']);
  });

  it('the deploy key is never echoed and is removed when the step ends', () => {
    const w = workflows.find((x) => x.name === 'deploy-firebase.yml')!.text;
    expect(w).not.toMatch(/echo[^\n]*SERVICE_ACCOUNT"?\s*$/m);
    expect(w).not.toMatch(/set -x/);
    expect(w).toMatch(/trap 'rm -f "\$key"' EXIT/);
    expect(w).toMatch(/umask 077/);
    expect(w).toMatch(/persist-credentials: false/);
  });
});
