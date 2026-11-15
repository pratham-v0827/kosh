# M3.5 findings

Every bug or vulnerability found while building and testing M3.5 has a failing test first, then
the fix, then the same test passing. Phase 4 (persona suites on staging, ethical-hacker pass) adds
to this table.

| ID      | Persona          | Title                                                                                         | OWASP / ASVS ref                          | Severity                 | Proof (safe)                                                                                                                          | Fix                                                                                     | Regression test                                                                                             | Status |
| ------- | ---------------- | --------------------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ------ |
| BUG-027 | security_auditor | A sign-in in the same second as "sign out of all devices" (or a password change) kept working | ASVS V3.3.1 (logout invalidates sessions) | Medium                   | Second smoke run: a token issued in the cut-off second still read data. Cut-off and `auth_time` are whole seconds; the check used `<` | Ended if `auth_time <= cut-off`, in the API (`sessionEnded`) and in the Firestore rules | `apps/web/test/session-cutoff.test.ts`; `firebase/tests/rules.test.ts` ("after sign out everywhere"); smoke | Fixed  |
| BUG-028 | normal_user      | Settings said the user's own username was "taken" and suggested others                        | —                                         | Low (UX)                 | Settings screenshot: "@pratham_test … That username is taken"                                                                         | The username field takes the account's current name and does not check it               | `apps/web/e2e/accounts.spec.ts` ("settings: change the avatar")                                             | Fixed  |
| —       | hyperactive_user | The suite's own 17 username sign-ins in 15 minutes hit the per-username limit (10)            | ASVS V2.2.1 (anti-automation)             | Not a bug: limit working | 429 on the 11th username sign-in                                                                                                      | Kept. Page checks sign in by email; the walkthrough keeps the username path             | smoke ("brute force on one username … 429 after 10 tries")                                                  | —      |

Also fixed while building, each test-first: a 403 for an unverified email or a missing profile
signed the user out as if blocked (`apps/web/test/auth-errors.test.ts`).

## Changes from the approved design

- **Unverified email: no access to data at all, not read-only.** The API and the rules can only
  open data to members. An unverified account sees the "Verify your email" screen (with resend)
  and its own settings document, nothing else.
- **Avatars:** 30 original, generated portraits stand in for the Fluent Emoji 3D set until its
  download is approved (`AVATAR_IMAGES_READY` in `components/account/avatar.tsx`). They need no
  licence, since they are drawn in code here.
- **Google helper:** loads only when Google sign-in is chosen (BUG-025 still holds). The end-to-end
  Google test declares that load as expected.
