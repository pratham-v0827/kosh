/**
 * Accounts remembered on THIS device for the identifier-first sign-in (docs/m3.5/auth-design.md
 * §3, D1): only these get "Welcome back, <name>!" with their avatar. Stored in localStorage after
 * a successful sign-in with "Remember me" ticked. Nothing secret is kept here: Firebase keeps
 * the session itself.
 */
export interface RememberedAccount {
  uid: string;
  username: string;
  displayName: string;
  /** Built-in avatar id, "google" or "initials". */
  avatar: string;
  /** Google photo URL, when avatar is "google". */
  photoUrl?: string;
  /** How the account signs in: "password" or "google.com". */
  provider: 'password' | 'google.com';
}

export const REMEMBERED_KEY = 'kosh.accounts';
export const MAX_REMEMBERED = 5;

function isAccount(v: unknown): v is RememberedAccount {
  const a = v as RememberedAccount;
  return (
    typeof a === 'object' &&
    a !== null &&
    typeof a.uid === 'string' &&
    typeof a.username === 'string' &&
    typeof a.displayName === 'string' &&
    typeof a.avatar === 'string' &&
    (a.provider === 'password' || a.provider === 'google.com') &&
    (a.photoUrl === undefined ||
      (typeof a.photoUrl === 'string' && a.photoUrl.startsWith('https://')))
  );
}

/** Parse what is stored; anything malformed is dropped (it is per-device convenience only). */
export function parseRemembered(raw: string | null): RememberedAccount[] {
  try {
    const list = JSON.parse(raw ?? '[]') as unknown;
    return Array.isArray(list) ? list.filter(isAccount).slice(0, MAX_REMEMBERED) : [];
  } catch {
    return [];
  }
}

/** Add or move an account to the top; at most five are kept. */
export function rememberAccount(
  list: readonly RememberedAccount[],
  account: RememberedAccount,
): RememberedAccount[] {
  return [account, ...list.filter((a) => a.uid !== account.uid)].slice(0, MAX_REMEMBERED);
}

export const forgetAccount = (list: readonly RememberedAccount[], uid: string) =>
  list.filter((a) => a.uid !== uid);

/** The remembered account an identifier refers to (username or email local part is not used). */
export function findRemembered(
  list: readonly RememberedAccount[],
  identifier: string,
): RememberedAccount | null {
  const id = identifier.trim().toLowerCase().replace(/^@/, '');
  return list.find((a) => a.username === id) ?? null;
}

// ---------- storage (never throws: private windows can refuse it) ----------

const listeners = new Set<() => void>();

function readRaw(): string | null {
  try {
    return window.localStorage.getItem(REMEMBERED_KEY);
  } catch {
    return null;
  }
}

export const loadRemembered = (): RememberedAccount[] => parseRemembered(readRaw());

export function saveRemembered(list: readonly RememberedAccount[]) {
  try {
    window.localStorage.setItem(REMEMBERED_KEY, JSON.stringify(list));
  } catch {
    // per-device convenience only
  }
  listeners.forEach((l) => l());
}

/** For useSyncExternalStore: this tab's saves and other tabs' storage events. */
export function subscribeRemembered(onChange: () => void) {
  listeners.add(onChange);
  const onStorage = (e: StorageEvent) => e.key === REMEMBERED_KEY && onChange();
  window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onStorage);
  };
}

/** The raw stored string: a stable snapshot (parsed by the caller). */
export const rememberedSnapshot = (): string | null => readRaw();
