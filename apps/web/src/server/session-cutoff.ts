/**
 * Was this sign-in ended by "Sign out of all devices" or a password change? Both store
 * `users/{uid}.sessionsValidAfter` in whole seconds, and a token's `auth_time` is whole seconds.
 *
 * BUG-027: a sign-in in the SAME second as the cut-off must count as ended (<=), otherwise a
 * token issued moments before "sign out everywhere" kept working. A sign-in that should survive
 * the cut-off (the device that changed its password) happens at least a second later.
 * The Firestore rules use the same comparison (auth_time > sessionsValidAfter to read).
 */
export function sessionEnded(authTime: number, validAfter: unknown): boolean {
  return typeof validAfter === 'number' && authTime <= validAfter;
}
