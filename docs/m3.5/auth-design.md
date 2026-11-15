# M3.5, Phase 1: sign-in, onboarding and test-user design

Status: **DRAFT for approval** (2026-11-15). Nothing here is built yet. Claims about Firebase,
Google, NIST, DPDP and Vercel are cited at the end with the date checked, or marked
**unverified** where the sources disagree or no official page was found. Each unverified point
has a test or manual check planned before we rely on it.

## 0. Decisions at a glance

| #   | Your request                                           | Conflict                                                                                                                                                                                                                                              | Recommendation                                                                                                                                                                                                                                                                                   |
| --- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| D1  | "Welcome, <Name>!" with avatar after typing an ID      | Showing a name and avatar for **any** typed identifier tells anyone which accounts exist and leaks profile data (user enumeration, OWASP ASVS V2/V6).                                                                                                 | **Option (a)**, a personal welcome only for accounts **remembered on this device**, like Google's account chooser. Unknown devices get a neutral step 2 ("Enter your password"). No server lookup returns names or avatars.                                                                      |
| D2  | Tell Google-only users to use Google / reset           | Saying "this email signed up with Google" to anyone who types it reveals the account exists and how it signs in. Firebase's email-enumeration protection (on by default since Sept 2023) also hides sign-in methods from the browser.                 | A **generic** wrong-password message that always includes the Google hint. On a **remembered device**, where we already know the account is Google-only, show your exact message.                                                                                                                |
| D3  | Sign in with username + password                       | Firebase has no username sign-in, and resolving a username in the browser would expose the account's email.                                                                                                                                           | A **server endpoint** checks the password itself and returns a one-time Firebase custom token. It never returns the email, gives one generic error for every failure, and is rate-limited per IP and per username.                                                                               |
| D4  | Auto-fill DOB, age and gender from Google              | Birthday and gender need extra People API scopes beyond basic sign-in. Google likely classes these as sensitive, which means app verification, and birthday is often empty unless the user made it public. Kosh also does not **need** DOB or gender. | Fill **name, email and photo** from basic scopes. Ask **"I am 18 or older"** (needed for DPDP's rules on children's data) instead of a date of birth. **Do not collect gender.** Data minimisation keeps DPDP risk and Google verification out of the way.                                       |
| D5  | A password for Google-only users via "Forgot password" | Whether Firebase's reset adds a password to a Google-only account is **unverified** (community reports conflict). Account linking also has known takeover traps.                                                                                      | Main path: **Settings → Add a password** while signed in with Google (`linkWithCredential` after a fresh sign-in). "Forgot password" is also offered, and its behaviour is tested on staging before we promise it in the UI.                                                                     |
| D6  | 30 animated 3D avatars, male and female                | No animated, open-licensed 3D people-avatar set was found. Lottie marketplace packs carry their own terms.                                                                                                                                            | **Microsoft Fluent Emoji 3D people** (MIT, to be confirmed in the repo's LICENSE before download), with **subtle CSS animation** (float and tilt) and a still image under reduced motion. Fallback if the licence check fails: DiceBear **CC0** styles (Notionists, Lorelei), animated with CSS. |
| D7  | All tests with real test users in deployed Firebase    | Automated sign-in against **real Google** is unreliable and against Google's automation norms. Unit and rules tests also need to be fast and isolated.                                                                                                | **E2E and regression** run against the **staging** deployment with persona accounts. **Unit and rules tests** stay on the emulator. The **Google flow** is automated on the emulator, plus a manual checklist that you run on staging with a real Google account.                                |
| D8  | Minimum password length                                | NIST SP 800-63B-4 (final 2025): **15 characters** when the password is the only factor, 8 only with MFA. No composition rules, at least 64 characters allowed, and a blocklist of breached or common passwords.                                       | **15 or more**, no composition rules, up to 128, strength meter, and a check against breached passwords via HIBP's free k-anonymity range API. Only the first 5 characters of a SHA-1 hash ever leave the server.                                                                                |

## 1. Environments

> **Decision (2026-11-16): production only.** The owner chose not to run a separate staging
> project. The production project `kosh-prod-ae53` (Firestore in `asia-south1`, Mumbai) holds the
> persona accounts, flagged as test accounts on the server and kept for the whole of M3.5. Unit and
> rules tests stay on the emulator. Consequences:
>
> - Mock prices stay emulator-only, since they would pollute production's shared price cache.
>   Persona runs on the deployment use live prices, and do not compare screenshots.
> - Every test against the deployment touches only persona accounts.
> - The ethical-hacker checks there are kept small, so they do not trip Firebase's own throttling.
>
> An empty project `kosh-staging-40ea` was created before this decision; it is unused.
> The table below is the original plan.

| Environment       | Firebase project                               | Vercel                    | Who uses it                                                                                          |
| ----------------- | ---------------------------------------------- | ------------------------- | ---------------------------------------------------------------------------------------------------- |
| Local             | `demo-kosh` (emulator)                         | `pnpm dev`                | Unit tests, rules tests, Google-flow automation                                                      |
| **Staging** (new) | e.g. `kosh-staging`, **you name or create it** | **Preview** deployments   | Persona accounts, all E2E and regression runs, mock prices allowed (see §11)                         |
| **Production**    | Your existing project                          | **Production** deployment | Real users only. No test users and no automated writes. One read-only smoke check after each deploy. |

Spark (free) plan for both projects. Email/password and Google sign-in are free on Spark. The
features needing Identity Platform (turning off client sign-up, blocking functions, TOTP MFA)
are **not** used. This design works without them (see §9.4).

## 2. Sign-in methods

- **Email + password**, **username + password**, and **Continue with Google**, all on one page.
- **Sign-up**: email + password (you choose a username), or Google (a username is assigned and you
  can change it later).
- Email-link sign-in, the current method, stays available as "Email me a sign-in link" under the
  password step. It costs nothing and helps people who forget their password.

## 3. Identifier-first sign-in (D1, D3)

**Step 1, "Sign in to Kosh":** one field, "Username or email" (`autocomplete="username"`), then a
**Continue** button and **Continue with Google**. Accounts this device remembers appear above it
as cards (avatar, name, @username). Tapping one skips step 1.

**Step 2, password:**

- **Remembered account:** the avatar animates in on top, then **"Welcome back, Ramesh!"**, then
  "Please enter your password", with a "Not you?" link.
- **Anything else:** "Enter your password for **r\*\*\*\*@gmail.com**" (or **@ramesh_s**). We echo
  only what the user typed, never anything the server knows.

**What "remembered" means:** after a successful sign-in with **Remember me** checked, the device
stores `{ uid, username, displayName, avatarId, provider }` in `localStorage` under
`kosh.accounts`, up to 5 accounts. "Remove account from this device" deletes the entry. Nothing
secret is stored: Firebase keeps the session itself in IndexedDB.

**Username sign-in:** `POST /api/v1/auth/sign-in` with `{ identifier, password }`. Email
identifiers can use the Firebase SDK directly; the server path exists only for usernames.

1. Normalise the username, then read `usernames/{normalised}` → `uid` → the email (Admin SDK).
2. Verify the password with Firebase's REST `accounts:signInWithPassword` call.
3. On success, `createCustomToken(uid)`; the browser calls `signInWithCustomToken`.
4. **Every** failure (unknown username, wrong password, Google-only account, disabled account)
   returns the same `401 { code: 'INVALID_CREDENTIALS' }` after a similar delay.
5. Limits: 10 attempts per username per 15 minutes, and 30 per IP per 15 minutes, stored in
   Firestore like the current edit limits. Going over returns `429` with `retryAfter`. Accounts
   are never locked, so nobody can lock someone else out.

**Unverified:** Firebase may throttle many password checks from Vercel's shared IPs
(`TOO_MANY_ATTEMPTS_TRY_LATER`). The hyperactive and ethical-hacker suites measure this on
staging. If it bites, email sign-in through the SDK still works, and username sign-in shows
"Try again in a minute".

## 4. Google-only account tries a password (D2, D5)

- **Wrong password, any device:** "That username or password is not right. **Signed up with
  Google?** Use Continue with Google, or **Forgot password** to set one." This text is the same
  for everyone, so it reveals nothing.
- **Remembered device whose saved provider is Google:** step 2 shows your exact message instead of
  the password field: "You signed up with Google. Continue with Google, or use Forgot password to
  set a password for this account."
- **Adding a password safely** (Settings → Security → Add a password):
  1. A fresh Google sign-in, `reauthenticateWithPopup`, within the last 5 minutes.
  2. `linkWithCredential(EmailAuthProvider.credential(email, newPassword))`, using the Google
     account's own verified email only.
  3. Revoke other sessions (§8).
- **Takeover traps and how they are closed:**
  - **Pre-hijacking:** someone creates an email/password account with _your_ address before you
    sign up with Google. With "one account per email" (the default), Firebase treats Google as
    the trusted provider for Gmail addresses and removes the **unverified** password when you
    sign in with Google (community reports; **unverified** in official docs). Kosh adds its own
    defence: a password account cannot use the app until its email is **verified**. The API
    refuses unverified password tokens, and the rules check `email_verified`.
  - **Linking another person's email:** linking only uses the email already on the signed-in
    Google account.
  - **Reset behaviour:** whether "Forgot password" on a Google-only account sends an email and
    adds a password is **unverified**. A staging test case decides it. If it doesn't work, the
    message will only say "Continue with Google, then add a password in Settings".

## 5. Usernames

- **Format:** 3 to 20 characters from `a-z 0-9 _ .`; starts with a letter; no `..`, and no `.` or
  `_` at either end. Lower-cased and NFKC-normalised. Because only ASCII is allowed, look-alike
  characters (homoglyphs such as Cyrillic "а") cannot get in.
- **Reserved names:** admin, administrator, root, support, help, kosh, security, staff, system,
  api, www, mail, billing, official, moderator, and their look-alikes after normalising
  (adm1n…). The list is in code and tested.
- **Profanity filter:** a short list written for this project (so no licence questions), applied
  as a substring check on the normalised name.
- **Uniqueness:** `usernames/{normalised}` = `{ uid, createdAt }`, created in the **same Firestore
  transaction** as the profile. Two people claiming the same name at once means one wins and the
  other gets `409 USERNAME_TAKEN`; a unit test runs them concurrently. Renaming releases the old
  name after 30 days, so nobody can grab it immediately and impersonate.
- **Availability check:** `GET /api/v1/usernames/{name}` returns `{ available, reason?,
suggestions? }`. The browser waits 300 ms after typing stops before asking. Limit: 30 a minute
  per IP. A public username is a handle, so revealing that one is taken is acceptable, as on
  every platform. The endpoint never returns who owns it.
- **Google sign-ups:** the username is generated from the Google name, `ramesh.sugham`, then
  `ramesh.sugham7`… until one is free. The user can change it during onboarding or later.

## 6. Google sign-up, profile and consent (D4)

- **Scopes:** `openid email profile` only (Firebase's default for Google). That gives the name,
  the email (verified by Google) and the photo.
- **Not requested:** `user.birthday.read` and `user.gender.read` (People API). These need extra
  consent, may trigger Google's sensitive-scope verification, and often come back empty.
- **What Kosh asks for, and why:**

| Field          | Needed?                                                                                    | Collected as                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Name           | Yes: greeting and display                                                                  | From Google, or typed; editable                                                                      |
| Email          | Yes: sign-in and recovery                                                                  | From Google, or typed (must be verified)                                                             |
| Username       | Yes: sign-in and handle                                                                    | Generated or chosen                                                                                  |
| Photo / avatar | No, optional                                                                               | Google photo, a built-in avatar, or initials                                                         |
| **Age**        | Only to confirm the user is an adult: DPDP needs verifiable parental consent for under-18s | **"I am 18 or older"**, required. No date of birth is stored.                                        |
| Date of birth  | No                                                                                         | **Not collected**                                                                                    |
| Gender         | No                                                                                         | **Not collected.** It is only used to pick a default avatar, and the user picks the avatar themself. |

- **Consent screen** (both sign-up paths, before the account is usable):
  1. What we keep: name, email, username, avatar, your holdings and the files' normalised rows
     (never the files).
  2. Why: to show your portfolio. Not sold, no ads.
  3. Links to the **Privacy notice** and **Terms**, plus the required "I am 18 or older" and "I
     agree to the Terms and Privacy notice" boxes.
  4. A **separate, unticked** box for summary emails (M7).
  5. Stored as `users/{uid}/consents/{id}` = `{ type, version, accepted, at, method: 'signup' |
'settings' }`. These records are append-only: nothing changes or deletes them except
     account deletion. They are readable by the owner and written only by the server.
- **DPDP:** the Rules were notified in November 2025, with notice and consent duties applying
  after an 18-month phase-in (about May 2027; sources differ on the exact date, so **unverified**).
  This design already meets the notice basics: an itemised description in plain language, a
  separate opt-in, and a record of consent.

## 7. Avatars (D6)

- **30 avatars:** 12 female, 12 male and 6 gender-neutral. A mix of skin tones (Fitzpatrick 1–6),
  ages (young, adult, older), and hair, beards, glasses, turban or headscarf.
- **Source:** Microsoft **Fluent Emoji**, 3D style, people faces. MIT-licensed according to
  several secondary sources. **Before downloading, I read the official repository's LICENSE**
  (downloading needs your yes), then record the source, licence, commit and file list for each
  asset in `apps/web/public/avatars/LICENSES.md`.
- **Format:** each one a 256 px **WebP** (about 15–30 KB) plus a 96 px version for lists. Under
  1 MB in total, lazy-loaded in the picker.
- **"Animated":** the Fluent 3D renders are still images, so motion comes from CSS: a slow float
  and slight tilt, a pop when selected, and the welcome animation on sign-in. All of it is off
  under `prefers-reduced-motion`. If you want real frame-by-frame animation, that needs an
  original Lottie or Rive set (made by us, or commissioned), which I'd treat as later polish.
- **Where it's used:** onboarding (pick one, default by name initial), Settings → Profile (change
  it any time), the header avatar, the account chooser. Google users can keep their Google photo.

## 8. Remember me and sessions

- **Remember me checked:** `browserLocalPersistence`, so the sign-in survives closing the browser
  and the account is added to the device's chooser. **Unchecked:**
  `browserSessionPersistence`, so the session ends when the tab or window closes, and the
  account is not remembered.
- **Sign out of all devices** (Settings → Security):
  1. Admin `revokeRefreshTokens(uid)`.
  2. Write `users/{uid}.sessionsValidAfter = now`.
  3. API routes verify tokens with `checkRevoked: true`.
  4. The rules reject Firestore reads whose `auth_time` is earlier than `sessionsValidAfter`, so
     old tokens also stop reading data within seconds, not an hour.
  5. The same happens automatically after a **password change** or a **password added**.
- The `revokeRefreshTokens` behaviour above follows the Admin SDK docs from memory; I'm marking it
  **unverified** until the security-auditor suite proves it on staging.

## 9. Other production essentials

1. **Email verification** for email sign-ups: Firebase `sendEmailVerification`, free, sent by
   Firebase. Until verified: a banner, read-only access, and no imports.
2. **Passwords (D8):**
   - 15 to 128 characters, no composition rules;
   - a live strength meter (`zxcvbn-ts`, MIT) that only advises;
   - a breached-password check (HIBP range API) at sign-up and on change;
   - show/hide toggle (`aria-pressed`);
   - `autocomplete="new-password"` or `current-password`.
3. **Forgot password:** `sendPasswordResetEmail`. The screen always says "If an account exists,
   we've sent a link", so it reveals nothing.
4. **Sign-up goes through our server** (`POST /api/v1/auth/sign-up`), which checks the password
   policy, the username and consent, then creates the user with the Admin SDK. Blocking client
   sign-up needs Identity Platform, and the community reports conflict (**unverified**). So instead:
   - an Auth user created directly with the public API key has **no profile**;
   - every API call and every rule requires a profile;
   - such a user is sent to onboarding, which enforces the same checks.
5. **Brute force:** Firebase's own throttling, plus the limits in §3. Every error is generic, and
   accounts are never locked.
6. **Accessibility:** errors linked to fields (`aria-describedby`) and announced (`role="alert"`),
   focus moved to the next step's field, at least 24 px targets, WCAG 2.2 AA checked by axe in
   every E2E run.
7. **Mobile:** the same steps on a single column, tested at 360 px.

## 10. UX quality bar

- **Motion:** step transitions use a 200 ms slide and fade (`transform` and `opacity` only);
  skeletons while the session restores; a gentle bounce on "✓ Available"; the avatar
  "welcome" pop.
- **Keyboard and focus:** autofocus on each step's field; Enter submits; Esc goes back; full
  keyboard use.
- **Password managers:** one `<form>` with a hidden `username` field on step 2, so 1Password,
  Bitwarden and Chrome fill both steps.
- **Reduced motion:** every animation off, nothing hidden behind motion.
- **Look:** shadcn/Tailwind tokens already in Kosh, light and dark.

## 11. Flows

### Sign-up with email

```mermaid
flowchart TD
  A[Sign up] --> B[Name, email, username, live check]
  B --> C[Password 15+ with meter + breach check]
  C --> D[Consent: Terms, Privacy, 18+, optional emails]
  D --> E[POST /auth/sign-up: validate, claim username in a transaction, Admin createUser, consents]
  E -->|409 taken| B
  E --> F[Sign in, then sendEmailVerification]
  F --> G[Choose avatar]
  G --> H[Dashboard, read-only until verified]
```

### Sign-up with Google

```mermaid
flowchart TD
  A[Continue with Google] --> B{Kosh profile exists?}
  B -- yes --> Z[Dashboard]
  B -- no --> C[Prefill name, email, photo; generated username, editable]
  C --> D[Consent: Terms, Privacy, 18+, optional emails]
  D --> E[POST /auth/complete-profile: claim username, consents]
  E --> F[Avatar: keep Google photo or choose]
  F --> Z
```

### Sign-in with email or username

```mermaid
flowchart TD
  A[Username or email] --> B{Remembered on this device?}
  B -- yes --> C[Avatar + Welcome back, Name! + password]
  B -- no --> D[Enter your password for the typed id]
  C --> E{Typed id has @?}
  D --> E
  E -- email --> F[Firebase signInWithEmailAndPassword]
  E -- username --> G[POST /auth/sign-in, rate limited, then custom token]
  F --> H{OK?}
  G --> H
  H -- no --> I[Generic error + Google hint + Forgot password]
  H -- yes --> J{Remember me?}
  J -- yes --> K[Local persistence + remember account]
  J -- no --> L[Session persistence]
```

### Google-only account tries a password

```mermaid
flowchart TD
  A[Password step] --> B{Device remembers this account as Google?}
  B -- yes --> C[You signed up with Google. Continue with Google, or Forgot password]
  B -- no --> D[Password tried, fails] --> E[Generic error incl. Google hint]
  C --> F[Continue with Google] --> G[Settings, Add a password, fresh re-auth, linkWithCredential]
```

### Forgot password

```mermaid
flowchart TD
  A[Forgot password] --> B[Email or username]
  B --> C[Server: username to email, sendPasswordResetEmail]
  C --> D[Always: If an account exists, we sent a link]
  D --> E[User sets a new password on Firebase's page]
  E --> F[Next sign-in: sessionsValidAfter bumped, other devices signed out]
```

### Remember me

```mermaid
flowchart LR
  A[Checked] --> B[browserLocalPersistence + kosh.accounts entry] --> C[Next visit: signed in, no prompt]
  D[Unchecked] --> E[browserSessionPersistence, nothing remembered] --> F[Browser closed: signed out]
```

## 12. Screens

| Screen                | Contents                                                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| Sign in: step 1       | Logo; remembered-account cards; "Username or email"; Continue; divider; Continue with Google; "Create an account"; email-link option |
| Sign in: step 2       | Avatar + "Welcome back, Name!" or a neutral title; password with show/hide; Remember me; Sign in; Forgot password; Not you?          |
| Create account        | Name; email; username with live ✓/✗ and suggestions; password with meter; Continue                                                   |
| Consent               | Itemised notice; the 18+ and Terms boxes (required); emails (optional, unticked); Create account                                     |
| Choose avatar         | A 6×5 grid of 30 with filters (All, Women, Men, Neutral), Google photo option, Continue                                              |
| Verify email (banner) | "We sent a link to …", Resend (60 s cooldown), Change email                                                                          |
| Settings → Profile    | Avatar, name, username (rename with live check)                                                                                      |
| Settings → Security   | Add or change password; sign-in methods; Sign out of all devices; consent history                                                    |

## 13. Data model and rules

```text
users/{uid}                     (existing; new fields)
  profile: { displayName, username, avatar: { kind: 'builtin'|'google'|'initials', id? },
             adult: true, createdAt }
  sessionsValidAfter: Timestamp?
  isTestAccount?: true, persona?: 'security_auditor'|…  (server-only; never shown)
users/{uid}/consents/{id}       { type: 'terms'|'privacy'|'adult'|'emails', version, accepted, at, method }
usernames/{normalised}          { uid, createdAt }      (server-only)
usernameHolds/{normalised}      { uid, until }          (30-day hold after a rename; server-only)
authLimits/{key}                rate-limit counters      (server-only)
```

- **`users/{uid}`:** the owner can read it. The client may update only `settings` (as today) plus
  `profile.avatar` and `profile.displayName`, validated in the rules. `username`, `adult`,
  `isTestAccount`, `persona` and `sessionsValidAfter` are **server-only**.
- **`consents`:** the owner can read them; no client writes.
- **`usernames`, `usernameHolds`, `authLimits`:** no client access at all. Availability goes
  through the API.
- **Every user read** additionally requires `request.auth.token.email_verified == true` and an
  `auth_time` later than `sessionsValidAfter`. Google accounts are always verified. The check
  does not exempt "non-password" sign-ins, because username sign-ins arrive as `custom` tokens
  and must not skip verification. The API applies the same two checks.
- Test accounts carry a custom claim `test: true` **and** the profile fields above, so analytics
  can exclude them. The flag is server-only, so a user cannot mark themself as a test account.

## 14. Personas (Phase 3 preview)

| Persona (backend)          | Display name (frontend) | Username        | Seed data                                                                                      |
| -------------------------- | ----------------------- | --------------- | ---------------------------------------------------------------------------------------------- |
| `security_auditor`         | Ramesh Sugham           | ramesh.sugham   | Small portfolio                                                                                |
| `ethical_hacker`           | Ananya Rao              | ananya.rao      | Small portfolio + the malicious-file corpus                                                    |
| `normal_user`              | Karthik Iyer            | karthik.iyer    | Starts empty; the suite imports Groww + INDmoney                                               |
| `hyperactive_user`         | Sneha Kulkarni          | sneha.k         | Large: about 400 positions across 4 brokers, 3 years of history                                |
| `google_user`              | Vikram Joshi            | (auto-assigned) | Emulator: automated. Staging: **your own Google test account**, used manually with a checklist |
| `admin_user`, for M6 later | Meera Nair              | meera.nair      | None until M6                                                                                  |

- **Emails:** plus-addressing on an inbox **you** own, such as `<you>+ramesh@gmail.com`, so
  verification and reset emails reach you and nobody else. **Needs your inbox.**
- **Passwords:** 24 random characters each, generated by a script.
- **Where credentials live:**
  - only `.secrets/test-users.local.json`, git-ignored (checked before writing) and readable by
    your Windows user only;
  - GitHub Actions secrets for CI;
  - never in chat, logs, test output or videos. Password fields are masked, and the suites type
    into `type=password` inputs only.
- **Reset scripts:** `pnpm personas:reset [persona]` restores each account to a known state
  (staging only; it refuses any project not on an allow-list).

## 15. What happens in later phases, and what needs your yes

- **Phase 2:** implement on this branch with unit, integration and rules tests.
- **Phase 3:** create the staging project, the personas and the seed data.
- **Phase 4:** persona suites against the staging preview, then the security audit.
- **Phase 5:** the CI/CD pipeline and deployments.
- **Phase 6:** the exit report, then I stop.

**Your yes is needed before each of these:**

- creating the staging Firebase project, and turning on email/password + Google in it;
- adding authorised domains;
- changing anything in the production Firebase project;
- creating or linking the Vercel project and its per-environment variables;
- adding GitHub secrets and the Vercel bypass secret;
- downloading the avatar assets;
- every merge, production deploy and repository-settings change.

## 16. Decisions needed from you

1. Approve D1–D8 as recommended, or tell me which to change.
2. **Staging project:** create `kosh-staging` (you, or me with the Firebase CLI after your yes), or
   use an existing one? And which **production** project ID?
3. **Vercel:** is the repository already connected to a Vercel project? (Nothing is deployed yet,
   as far as I know.)
4. **Persona inbox:** which address to use for plus-addressing.
5. **Google persona:** a dedicated test Google account you create, or your own?
6. Persona display names: keep the ones in §14, or give your own.

## Sources (checked 2026-11-15)

- Email enumeration protection, on by default for projects since 15 Sept 2023; sign-in method
  lookups return empty:
  [Identity Platform docs](https://docs.cloud.google.com/identity-platform/docs/admin/email-enumeration-protection),
  [pub.dev reference](https://pub.dev/documentation/firebase_auth/latest/firebase_auth/FirebaseAuth/fetchSignInMethodsForEmail.html),
  [DEV post](https://dev.to/coawazie/firebase-email-enumeration-rules-a-workaround-for-fetchsigninmethodsforemail-1d51).
  Whether the client throws or returns empty: **unverified** (sources conflict).
- Sensitive scopes need verification; birthday needs `user.birthday.read`:
  [Google sensitive-scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification),
  [Google Health profile](https://developers.google.com/health/profile). Whether birthday and
  gender are classed as sensitive: **unverified** (the FAQ list was not in the results).
- NIST SP 800-63B-4:
  [pages.nist.gov passwords](https://pages.nist.gov/800-63-4/sp800-63b/passwords),
  [Enzoic summary](https://www.enzoic.com/blog/nist-sp-800-63b-rev4/). 15 characters
  single-factor, no composition rules, a blocklist.
- DPDP Rules 2025:
  [Mondaq](https://www.mondaq.com/india/data-protection/1708164/digital-personal-data-protection-rules-2025-notified),
  [SCC Online](https://www.scconline.com/blog/post/2025/12/26/digital-personal-data-protection-rules-2025-key-highlights/),
  [PIB backgrounder](https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf).
  Exact enforcement date **unverified**.
- Account linking, trusted providers, unverified-email takeover (community sources; official docs
  **unverified**):
  [Stack Overflow 45011955](https://kaweah.freedombox.rocks/kiwix/stackoverflow.com_en_all_2023-11/questions/45011955/why-firebase-does-overwrite-previous-authentication-provider-when-we-sign-up-u),
  [firebase-talk](https://groups.google.com/g/firebase-talk/c/ms_NVQem_Cw/m/8g7BFk1IAAAJ),
  [linking providers](https://www.rapidevelopers.com/md/firebase-tutorial/how-to-link-multiple-auth-providers-in-firebase).
- Persistence modes:
  [Firebase auth state persistence](https://firebase.google.com/docs/auth/web/auth-state-persistence).
  The revoke-token flow is **unverified** (no source in the results).
- Fluent Emoji (MIT per secondary sources; LICENSE to be read before download):
  [npm wrapper](https://npmjs.com/package/fluentui-emoji-js),
  [Eleven Forum](https://www.elevenforum.com/t/microsoft-open-sources-its-3d-fluent-emoji-library.8243/latest).
  DiceBear CC0 styles: [Notionists](https://www.dicebear.com/styles/notionists),
  [Lorelei](https://npmjs.com/package/@dicebear/lorelei).
  No animated, open-licensed 3D people set found:
  [LottieFiles packs](https://lottiefiles.com/marketplace/avatars-animation-pack_286261).
- Vercel Protection Bypass for Automation, all plans:
  [Vercel docs](https://vercel.com/docs/deployment-protection/methods-to-bypass-deployment-protection/protection-bypass-automation),
  [changelog](https://vercel.com/changelog/improved-security-with-automation-testing-now-available-on-all-plans).
- Turning off client sign-up needs Identity Platform (community, **unverified**):
  [Stack Overflow](https://kaweah.freedombox.rocks/kiwix/content/stackoverflow.com_en_all_2023-11/questions/75959392/restrict-firebase-auth-signup-api),
  [blocking functions](https://firebase.google.com/docs/auth/extend-with-blocking-functions).
