// M3.5 account rules shared by the browser and the server: usernames, passwords, consent, avatars.
import { describe, expect, it } from 'vitest';
import {
  AVATARS,
  CompleteProfileInput,
  CONSENT_VERSION,
  normaliseUsername,
  PASSWORD_MAX,
  PASSWORD_MIN,
  passwordProblem,
  passwordStrength,
  SignUpInput,
  suggestUsernames,
  usernameFromName,
  usernameProblem,
} from '../src';

describe('usernames', () => {
  it('normalises case, width and a leading @', () => {
    expect(normaliseUsername('  @Ramesh.Sugham ')).toBe('ramesh.sugham');
    expect(normaliseUsername('ＲＡＭＥＳＨ')).toBe('ramesh'); // full-width letters (NFKC)
  });

  it('accepts 3–20 of a-z 0-9 . _, starting with a letter', () => {
    for (const ok of ['ram', 'ramesh_s24', 'r.sugham', 'a2345678901234567890'.slice(0, 20)]) {
      expect(usernameProblem(ok)).toBeNull();
    }
  });

  it('refuses bad shapes with a reason', () => {
    expect(usernameProblem('ab')).toBe('LENGTH');
    expect(usernameProblem('a'.repeat(21))).toBe('LENGTH');
    expect(usernameProblem('ram esh')).toBe('CHARACTERS');
    expect(usernameProblem('ramésh')).toBe('CHARACTERS');
    expect(usernameProblem('rаmesh')).toBe('CHARACTERS'); // Cyrillic а: homoglyph
    expect(usernameProblem('1ramesh')).toBe('START');
    expect(usernameProblem('ramesh.')).toBe('EDGES');
    expect(usernameProblem('ramesh_')).toBe('EDGES');
    expect(usernameProblem('ram..esh')).toBe('REPEATED_SEPARATOR');
  });

  it('refuses reserved names, also disguised with digits or separators', () => {
    for (const name of [
      'admin',
      'adm1n',
      'ad_min',
      'support',
      'kosh',
      'root',
      'sec.urity',
      'k0sh_team',
    ]) {
      expect(usernameProblem(normaliseUsername(name)), name).toBe('RESERVED');
    }
  });

  it('allows real names that only start like a reserved word', () => {
    for (const name of ['koshy', 'rootsh', 'adminta.rao', 'teamwork_raj']) {
      expect(usernameProblem(name), name).toBeNull();
    }
  });

  it('refuses offensive words inside a name', () => {
    expect(usernameProblem('bigfuckr')).toBe('NOT_ALLOWED');
    expect(usernameProblem('sh1thead')).toBe('NOT_ALLOWED');
    expect(usernameProblem('classic')).toBeNull(); // short roots are not banned as substrings
  });

  it('makes a username from a name, and suggestions that are valid', () => {
    expect(usernameFromName('Ramesh Sugham')).toBe('ramesh.sugham');
    expect(usernameFromName('  Ṝāmesh  S. Sugham-Iyer ')).toBe('ramesh.s.sugham');
    expect(usernameFromName('李')).toMatch(/^user[0-9]{4}$/); // nothing usable: a neutral handle
    const s = suggestUsernames('ramesh.sugham', (min, max) => min + Math.floor((max - min) / 2));
    expect(s).toHaveLength(3);
    for (const n of s) expect(usernameProblem(n)).toBeNull();
    expect(new Set(s).size).toBe(3);
  });
});

describe('passwords (NIST SP 800-63B-4: length, no composition rules)', () => {
  it('requires 15 to 128 characters and nothing else', () => {
    expect(PASSWORD_MIN).toBe(15);
    expect(PASSWORD_MAX).toBe(128);
    expect(passwordProblem('a'.repeat(14))).toBe('TOO_SHORT');
    expect(passwordProblem('correct horse battery')).toBeNull(); // no digit or symbol needed
    expect(passwordProblem('x'.repeat(129))).toBe('TOO_LONG');
    expect(passwordProblem('🙂'.repeat(15))).toBeNull(); // counted in characters, not bytes
  });

  it('rates strength for the meter (advice only)', () => {
    expect(passwordStrength('aaaaaaaaaaaaaaa')).toBeLessThanOrEqual(1);
    expect(passwordStrength('password12345678')).toBeLessThanOrEqual(1);
    expect(passwordStrength('violet tram kettle orbit')).toBeGreaterThanOrEqual(3);
  });
});

describe('sign-up and profile input', () => {
  const valid = {
    displayName: 'Ramesh Sugham',
    email: 'ramesh@example.test',
    username: 'Ramesh.Sugham',
    password: 'violet tram kettle orbit',
    consent: { version: CONSENT_VERSION, terms: true, privacy: true, adult: true, emails: false },
    avatar: 'w01',
  };

  it('accepts a complete sign-up and normalises the username', () => {
    const r = SignUpInput.safeParse(valid);
    expect(r.success && r.data.username).toBe('ramesh.sugham');
  });

  it('requires terms, privacy and the 18+ confirmation, on the current version', () => {
    for (const key of ['terms', 'privacy', 'adult'] as const) {
      expect(
        SignUpInput.safeParse({ ...valid, consent: { ...valid.consent, [key]: false } }).success,
      ).toBe(false);
    }
    expect(
      SignUpInput.safeParse({ ...valid, consent: { ...valid.consent, version: '2020-01-01' } })
        .success,
    ).toBe(false);
  });

  it('refuses markup and control characters in names, and unknown avatars', () => {
    expect(
      SignUpInput.safeParse({ ...valid, displayName: '<img src=x onerror=alert(1)>' }).success,
    ).toBe(false);
    expect(SignUpInput.safeParse({ ...valid, displayName: 'Ramesh\u0000' }).success).toBe(false);
    expect(SignUpInput.safeParse({ ...valid, avatar: '../../etc' }).success).toBe(false);
  });

  it('lets a Google sign-up leave the username out (one is generated)', () => {
    const r = CompleteProfileInput.safeParse({ consent: valid.consent });
    expect(r.success).toBe(true);
  });
});

describe('avatars', () => {
  it('has 30: 12 women, 12 men, 6 neutral, with unique ids', () => {
    expect(AVATARS).toHaveLength(30);
    expect(new Set(AVATARS.map((a) => a.id)).size).toBe(30);
    const count = (g: string) => AVATARS.filter((a) => a.group === g).length;
    expect([count('women'), count('men'), count('neutral')]).toEqual([12, 12, 6]);
  });
});
