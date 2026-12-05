// CodeQL js/insecure-randomness (PR #28): Math.random fed generated usernames. Every random value
// in the app and its packages now comes from the platform CSPRNG (crypto.getRandomValues).
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { secureRandom, suggestUsernames, usernameFromName } from '@kosh/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));

describe('secure randomness', () => {
  afterEach(() => vi.restoreAllMocks());

  it('secureRandom is in [0, 1) and comes from crypto.getRandomValues', () => {
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues');
    for (let i = 0; i < 1000; i++) {
      const r = secureRandom();
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(1);
    }
    expect(spy).toHaveBeenCalled();
  });

  it('generated usernames do not use Math.random', () => {
    const math = vi.spyOn(Math, 'random');
    expect(suggestUsernames('asha')).toHaveLength(3);
    expect(usernameFromName('!!!')).toMatch(/^user\d{4}$/);
    expect(math).not.toHaveBeenCalled();
  });

  it('no source file uses Math.random, except retry jitter', () => {
    const files = execFileSync(
      'git',
      [
        'ls-files',
        '--',
        ':(glob)apps/*/src/**',
        ':(glob)packages/*/src/**',
        'scripts/*.mjs',
        'apps/web/scripts/*.mjs',
      ],
      { cwd: root, encoding: 'utf8' },
    )
      .split('\n')
      .filter((f) => /\.(m?[jt]sx?)$/.test(f));
    const hits = files.flatMap((f) =>
      readFileSync(`${root}/${f}`, 'utf8')
        .split('\n')
        .map((line, i) => ({ f, i: i + 1, line }))
        .filter((x) => x.line.includes('Math.random') && !x.line.includes('jitter')),
    );
    expect(hits.map((h) => `${h.f}:${h.i}`)).toEqual([]);
  });
});
