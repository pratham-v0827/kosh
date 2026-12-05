// CodeQL js/insecure-randomness (PR #28): Math.random fed generated usernames. Every random value
// in the app and its packages now comes from the platform CSPRNG (crypto.getRandomValues).
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { secureRandomInt, suggestUsernames, usernameFromName } from '@kosh/contracts';
import { afterEach, describe, expect, it, vi } from 'vitest';

const root = fileURLToPath(new URL('../../..', import.meta.url));

describe('secure randomness', () => {
  afterEach(() => vi.restoreAllMocks());

  it('secureRandomInt stays in [min, max) and comes from crypto.getRandomValues', () => {
    const spy = vi.spyOn(globalThis.crypto, 'getRandomValues');
    for (let i = 0; i < 1000; i++) {
      const r = secureRandomInt(1000, 10_000);
      expect(Number.isInteger(r) && r >= 1000 && r < 10_000).toBe(true);
    }
    expect(spy).toHaveBeenCalled();
  });

  // CodeQL js/biased-cryptographic-random (PR #28): scaling a 32-bit value to a range skews it.
  it('redraws values from the uneven top of the 32-bit range instead of skewing the result', () => {
    const draws = [0xffffffff, 5];
    const fake = (a: Uint32Array) => {
      a[0] = draws.shift()!;
      return a;
    };
    vi.spyOn(globalThis.crypto, 'getRandomValues').mockImplementation(
      fake as unknown as typeof globalThis.crypto.getRandomValues,
    );
    expect(secureRandomInt(0, 9000)).toBe(5);
    expect(draws).toEqual([]);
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
