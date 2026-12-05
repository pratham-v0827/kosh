import { z } from 'zod';

/**
 * M3.5 account rules shared by the browser and the server (docs/m3.5/auth-design.md §5, §6, §9).
 * The server is the authority; the browser uses the same functions for instant feedback.
 */

// ---------- usernames ----------

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;

/** Lower case, NFKC (full-width → ASCII), no surrounding spaces or leading "@". */
export const normaliseUsername = (raw: string): string =>
  raw.normalize('NFKC').trim().replace(/^@+/, '').toLowerCase();

/** Exact names (after removing separators and undoing digit look-alikes) nobody may take. */
const RESERVED = [
  'admin',
  'administrator',
  'root',
  'support',
  'help',
  'helpdesk',
  'kosh',
  'security',
  'staff',
  'system',
  'sysadmin',
  'api',
  'www',
  'mail',
  'email',
  'billing',
  'official',
  'moderator',
  'mod',
  'owner',
  'team',
  'info',
  'contact',
  'abuse',
  'postmaster',
  'noreply',
  'null',
  'undefined',
  'anonymous',
  'test',
  'user',
  'me',
  'settings',
  'signin',
  'signup',
  'login',
  'logout',
  'dashboard',
];
/** "<reserved><suffix>" is reserved too: kosh_team, admin_hq, support2… */
const RESERVED_SUFFIXES = ['team', 'official', 'support', 'admin', 'help', 'staff', 'hq', 'app'];

/** Offensive roots (4+ letters, so ordinary words such as "classic" are never caught). */
const NOT_ALLOWED = [
  'fuck',
  'shit',
  'cunt',
  'bitch',
  'whore',
  'slut',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'rapist',
  'chutiya',
  'bhosdi',
  'madarchod',
  'behenchod',
  'bhenchod',
  'randi',
  'gandu',
];

/** Undo common digit look-alikes and drop separators, for the reserved and offensive checks. */
function skeleton(name: string): string {
  const leet: Record<string, string> = {
    '0': 'o',
    '1': 'i',
    '3': 'e',
    '4': 'a',
    '5': 's',
    '7': 't',
    '8': 'b',
  };
  return name.replace(/[._]/g, '').replace(/[0-9]/g, (d) => leet[d] ?? d);
}

export type UsernameProblem =
  'LENGTH' | 'CHARACTERS' | 'START' | 'EDGES' | 'REPEATED_SEPARATOR' | 'RESERVED' | 'NOT_ALLOWED';

export const USERNAME_MESSAGES: Record<UsernameProblem, string> = {
  LENGTH: `Use ${USERNAME_MIN} to ${USERNAME_MAX} characters`,
  CHARACTERS: 'Use only a–z, 0–9, dots and underscores',
  START: 'Start with a letter',
  EDGES: 'Do not end with a dot or underscore',
  REPEATED_SEPARATOR: 'Do not put two dots or underscores together',
  RESERVED: 'That name is reserved',
  NOT_ALLOWED: 'That name is not allowed',
};

/** Why a NORMALISED username cannot be used, or null when it can. */
export function usernameProblem(name: string): UsernameProblem | null {
  if (name.length < USERNAME_MIN || name.length > USERNAME_MAX) return 'LENGTH';
  // ASCII only: look-alike letters from other scripts (Cyrillic "а") cannot get in.
  if (!/^[a-z0-9._]+$/.test(name)) return 'CHARACTERS';
  if (!/^[a-z]/.test(name)) return 'START';
  if (/[._]$/.test(name)) return 'EDGES';
  if (/[._]{2}/.test(name)) return 'REPEATED_SEPARATOR';
  const s = skeleton(name);
  const bare = s.replace(/[0-9]+$/, '');
  if (
    RESERVED.includes(bare) ||
    RESERVED.some((r) => RESERVED_SUFFIXES.some((suffix) => bare === r + suffix))
  ) {
    return 'RESERVED';
  }
  if (NOT_ALLOWED.some((w) => s.includes(w))) return 'NOT_ALLOWED';
  return null;
}

export const UsernameSchema = z
  .string()
  .max(64)
  .transform(normaliseUsername)
  .superRefine((v, ctx) => {
    const p = usernameProblem(v);
    if (p) ctx.addIssue({ code: 'custom', message: USERNAME_MESSAGES[p] });
  });

type Crypto = { getRandomValues(a: Uint32Array): Uint32Array };
const SPAN = 2 ** 32;

/**
 * A uniform whole number in [min, max) from the platform CSPRNG (browsers and Node). Values from
 * the top of the 32-bit range that would make some results more likely are drawn again
 * (rejection sampling), so there is no bias (CodeQL js/biased-cryptographic-random).
 */
export function secureRandomInt(min: number, max: number): number {
  const range = max - min;
  if (!Number.isSafeInteger(range) || range <= 0 || range > SPAN) {
    throw new RangeError('secureRandomInt needs 0 < max - min <= 2^32');
  }
  const limit = SPAN - (SPAN % range);
  const buf = new Uint32Array(1);
  const crypto = (globalThis as unknown as { crypto: Crypto }).crypto;
  for (;;) {
    const v = crypto.getRandomValues(buf)[0]!;
    if (v < limit) return min + (v % range);
  }
}

/** A username from a display name: up to three name parts joined by dots, ASCII only. */
export function usernameFromName(
  name: string,
  randomInt: (min: number, max: number) => number = secureRandomInt,
): string {
  const parts = name
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  let out = '';
  for (const p of parts.slice(0, 3)) {
    const next = out ? `${out}.${p}` : p;
    if (next.length > USERNAME_MAX) break;
    out = next;
  }
  out = out.replace(/^[^a-z]+/, '');
  if (!out || usernameProblem(out) === 'LENGTH' || usernameProblem(out) === 'START') {
    return `user${randomInt(1000, 10_000)}`;
  }
  if (usernameProblem(out) !== null) return `user${randomInt(1000, 10_000)}`;
  return out;
}

/** Three valid alternatives to a taken name ("Taken — try ramesh_s24"). */
export function suggestUsernames(
  base: string,
  randomInt: (min: number, max: number) => number = secureRandomInt,
): string[] {
  const b = base.slice(0, USERNAME_MAX - 4).replace(/[._]+$/, '');
  const d = randomInt(10, 90);
  return [`${b}${d}`, `${b}_${d + 1}`, `${b}${d + 2}`].filter((n) => usernameProblem(n) === null);
}

// ---------- passwords (NIST SP 800-63B-4) ----------

/** Single-factor passwords: at least 15 characters, no composition rules. */
export const PASSWORD_MIN = 15;
/** Generous maximum so passphrases fit (NIST: accept at least 64). */
export const PASSWORD_MAX = 128;

export type PasswordProblem = 'TOO_SHORT' | 'TOO_LONG';
export const PASSWORD_MESSAGES: Record<PasswordProblem | 'BREACHED', string> = {
  TOO_SHORT: `Use at least ${PASSWORD_MIN} characters. A few unrelated words work well`,
  TOO_LONG: `Use at most ${PASSWORD_MAX} characters`,
  BREACHED: 'This password has appeared in a data breach. Choose another',
};

/** Characters, not UTF-16 units: an emoji counts once. */
const charLength = (s: string) => [...s].length;

export function passwordProblem(pw: string): PasswordProblem | null {
  const n = charLength(pw);
  if (n < PASSWORD_MIN) return 'TOO_SHORT';
  if (n > PASSWORD_MAX) return 'TOO_LONG';
  return null;
}

const COMMON = [
  'password',
  'qwerty',
  '123456',
  'letmein',
  'iloveyou',
  'admin',
  'welcome',
  'abc123',
  'kosh',
];

/** 0 (weak) … 4 (strong), for the meter only. Never used to refuse a password. */
export function passwordStrength(pw: string): 0 | 1 | 2 | 3 | 4 {
  const n = charLength(pw);
  const lower = pw.toLowerCase();
  if (n < PASSWORD_MIN) return 0;
  if (COMMON.some((c) => lower.includes(c))) return 1;
  if (new Set(pw).size / n < 0.3) return 1;
  if (n >= 30) return 4;
  if (n >= 20) return 3;
  return 2;
}

// ---------- names, consent, avatars ----------

/** Display name: 1–60 characters, no control or text-direction characters, no markup brackets. */
export const DisplayNameSchema = z
  .string()
  .trim()
  .min(1, 'Enter your name')
  .max(60, 'Use at most 60 characters')
  .refine((v) => !/[\p{Cc}‪-‮⁦-⁩<>]/u.test(v), 'Use letters, spaces and ordinary punctuation');

export const EmailSchema = z.string().trim().toLowerCase().max(254).email('Enter a valid email');

/** Version of the Terms + Privacy notice the user agrees to. Bump when either changes. */
export const CONSENT_VERSION = '2026-11-15';

export const ConsentInput = z.object({
  version: z.literal(CONSENT_VERSION),
  terms: z.literal(true),
  privacy: z.literal(true),
  /** "I am 18 or older": DPDP needs verifiable parental consent for children's data. */
  adult: z.literal(true),
  /** Optional summary emails (M7). Separate and unticked by default. */
  emails: z.boolean(),
});
export type ConsentInput = z.infer<typeof ConsentInput>;

export type AvatarGroup = 'women' | 'men' | 'neutral';
export interface Avatar {
  id: string;
  group: AvatarGroup;
  label: string;
}

const avatarSet = (group: AvatarGroup, prefix: string, labels: string[]): Avatar[] =>
  labels.map((label, i) => ({ id: `${prefix}${String(i + 1).padStart(2, '0')}`, group, label }));

/** The 30 built-in avatars (images in apps/web/public/avatars; licences in LICENSES.md there). */
export const AVATARS: readonly Avatar[] = [
  ...avatarSet('women', 'w', [
    'Woman, light skin',
    'Woman, medium-light skin',
    'Woman, medium skin',
    'Woman, medium-dark skin',
    'Woman, dark skin',
    'Woman with curly hair',
    'Woman with headscarf',
    'Woman with blonde hair',
    'Older woman',
    'Older woman, dark skin',
    'Woman wearing a turban',
    'Woman with red hair',
  ]),
  ...avatarSet('men', 'm', [
    'Man, light skin',
    'Man, medium-light skin',
    'Man, medium skin',
    'Man, medium-dark skin',
    'Man, dark skin',
    'Man with beard',
    'Man with turban',
    'Man with blonde hair',
    'Older man',
    'Older man, dark skin',
    'Bald man',
    'Man with curly hair',
  ]),
  ...avatarSet('neutral', 'n', [
    'Person, light skin',
    'Person, medium skin',
    'Person, dark skin',
    'Person with beard',
    'Older person',
    'Person with curly hair',
  ]),
];

export const AvatarId = z.enum(AVATARS.map((a) => a.id) as [string, ...string[]]);
/** A built-in avatar, the Google account photo, or initials. */
export const AvatarChoice = z.union([AvatarId, z.literal('google'), z.literal('initials')]);

// ---------- requests ----------

export const SignUpInput = z.object({
  displayName: DisplayNameSchema,
  email: EmailSchema,
  username: UsernameSchema,
  password: z
    .string()
    .max(PASSWORD_MAX * 4)
    .superRefine((v, ctx) => {
      const p = passwordProblem(v);
      if (p) ctx.addIssue({ code: 'custom', message: PASSWORD_MESSAGES[p] });
    }),
  consent: ConsentInput,
  avatar: AvatarId.optional(),
});
export type SignUpInput = z.infer<typeof SignUpInput>;

/** After Google sign-up (or for an account made before M3.5): username optional (generated). */
export const CompleteProfileInput = z.object({
  displayName: DisplayNameSchema.optional(),
  username: UsernameSchema.optional(),
  consent: ConsentInput,
  avatar: AvatarChoice.optional(),
});
export type CompleteProfileInput = z.infer<typeof CompleteProfileInput>;

export const ProfileUpdateInput = z
  .object({
    displayName: DisplayNameSchema.optional(),
    username: UsernameSchema.optional(),
    avatar: AvatarChoice.optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to change');
export type ProfileUpdateInput = z.infer<typeof ProfileUpdateInput>;

/** Username sign-in. Lenient on purpose: any failure is reported the same way. */
export const UsernameSignInInput = z.object({
  username: z.string().max(64).transform(normaliseUsername),
  password: z
    .string()
    .min(1)
    .max(PASSWORD_MAX * 4),
});

/** "Forgot password" by email or username. Always answered the same way. */
export const PasswordResetInput = z.object({ identifier: z.string().trim().min(1).max(254) });

/** Set or change the password (also adds one to a Google-only account). */
export const SetPasswordInput = z.object({
  password: z
    .string()
    .max(PASSWORD_MAX * 4)
    .superRefine((v, ctx) => {
      const p = passwordProblem(v);
      if (p) ctx.addIssue({ code: 'custom', message: PASSWORD_MESSAGES[p] });
    }),
});
