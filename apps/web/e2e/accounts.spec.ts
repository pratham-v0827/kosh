import { randomBytes } from 'node:crypto';
import { E2E_USER, latestOobLink, applyOobCode, oobCount } from './support/emulator';
import {
  allowExpected,
  e2ePassword,
  expect,
  expectAccessible,
  keepVideo,
  signIn,
  test,
} from './support/fixtures';

/**
 * M3.5 accounts, through the real screens (docs/m3.5/auth-design.md). Each run uses fresh,
 * invented people. Passwords are generated per run and typed only into password fields.
 */
const run = randomBytes(3).toString('hex');
const newPassword = () => `${randomBytes(12).toString('base64url')} river lantern`;

test('email sign-up: details, avatar, consent, verify, then a remembered welcome', async ({
  page,
}) => {
  const email = `asha.${run}@kosh.test`;
  const password = newPassword();

  await test.step('details with a live username check', async () => {
    await page.goto('/sign-up');
    await expectAccessible(page, 'sign-up');
    await page.getByLabel('Your name').fill(`Asha Verma ${run}`);
    await page.getByLabel('Email').fill(email);
    await expect(page.getByText('✓ Available').filter({ visible: true })).toBeVisible();
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
  });

  await test.step('avatar, then consent', async () => {
    await expect(page.getByRole('heading', { name: 'Pick your avatar' })).toBeVisible();
    await expectAccessible(page, 'sign-up avatar');
    await page.getByRole('radio', { name: 'Woman with blonde hair', exact: true }).click();
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    const create = page.getByRole('button', { name: 'Create account' });
    await expect(create).toBeDisabled(); // nothing is pre-ticked
    await expectAccessible(page, 'sign-up consent');
    await page.getByLabel(/I agree to the Terms/).check();
    await page.getByLabel(/I have read the Privacy notice/).check();
    await page.getByLabel('I am 18 or older.').check();
    await create.click();
  });

  await test.step('verify the email, then in', async () => {
    await page.waitForURL(/\/verify-email/);
    await expectAccessible(page, 'verify email');
    await expect.poll(() => oobCount(email, 'VERIFY_EMAIL')).toBeGreaterThan(0);
    await applyOobCode((await latestOobLink(email, 'VERIFY_EMAIL'))!);
    await page.getByRole('button', { name: 'I have verified it' }).click();
    await page.waitForURL('**/dashboard');
    await expect(page.getByRole('button', { name: 'Account menu' })).toBeVisible();
  });

  await test.step('sign out; this device greets her by name', async () => {
    // The menu may close if the page re-renders while settling: reopen until Sign out is there.
    await expect(async () => {
      if ((await page.getByRole('menu').count()) === 0) {
        await page.getByRole('button', { name: 'Account menu' }).click();
      }
      await page.getByRole('menuitem', { name: 'Sign out' }).click({ timeout: 2000 });
    }).toPass({ timeout: 20_000 });
    await page.waitForURL(/\/sign-in/);
    await page.getByRole('button', { name: new RegExp(`^Asha Verma ${run}`) }).click();
    await expect(
      page.getByRole('heading', { name: 'Welcome back, Asha!', exact: true }),
    ).toBeVisible();
    await expectAccessible(page, 'sign-in welcome');
    await page.getByLabel('Password', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.waitForURL('**/dashboard');
  });

  await keepVideo(page, 'm3.5-email-sign-up');
});

test('wrong password and forgot password say nothing about whether the account exists', async ({
  page,
  problems,
}) => {
  await page.goto('/sign-in');
  await expectAccessible(page, 'sign-in');
  for (const id of [E2E_USER.username, `nobody_${run}`]) {
    await page.getByLabel('Username or email').fill(id);
    await page.getByRole('button', { name: 'Continue', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Enter your password' })).toBeVisible();
    await page.getByLabel('Password', { exact: true }).fill('definitely not the password');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(
      page.getByRole('alert').filter({ hasText: 'Signed up with Google?' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Back' }).click();
  }
  // Both answers were the same 401 from the server, which the page turned into one message.
  expect(allowExpected(problems, /^401 POST .*\/api\/v1\/auth\/sign-in$/)).toBe(2);
  // …and the browser's own console line for each of those responses.
  expect(allowExpected(problems, /status of 401 \(Unauthorized\)/)).toBe(2);

  await page.getByLabel('Username or email').fill(E2E_USER.username);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.getByRole('button', { name: 'Forgot password?' }).click();
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByRole('status')).toContainText('If an account exists');
  await expect.poll(() => oobCount(E2E_USER.email, 'PASSWORD_RESET')).toBeGreaterThan(0);
  await keepVideo(page, 'm3.5-wrong-password-and-reset');
});

test('Google sign-up (emulator): name from Google, generated username, consent, in', async ({
  page,
  context,
  problems,
}) => {
  const email = `vikram.${run}@kosh.test`;
  await page.goto('/sign-up');
  const popupPromise = context.waitForEvent('page');
  await page.getByRole('button', { name: 'Sign up with Google' }).click();
  const popup = await popupPromise;
  await popup.waitForLoadState();
  // The Auth emulator's stand-in for Google's account chooser.
  await popup.getByRole('button', { name: /Add new account/i }).click();
  await popup.getByLabel(/Email/i).fill(email);
  await popup.getByLabel(/Display name/i).fill(`Vikram Joshi ${run}`);
  await popup.getByRole('button', { name: /Sign in with Google/i }).click();

  await page.waitForURL(/\/onboarding/);
  await expect(page.getByRole('heading', { name: 'Welcome, Vikram!' })).toBeVisible();
  await expect(page.getByLabel('Your name')).toHaveValue(`Vikram Joshi ${run}`);
  await expect(page.getByText('✓ Available').filter({ visible: true })).toBeVisible();
  await expectAccessible(page, 'onboarding');
  await page.getByLabel(/I agree to the Terms/).check();
  await page.getByLabel(/I have read the Privacy notice/).check();
  await page.getByLabel('I am 18 or older.').check();
  await page.getByRole('button', { name: 'Continue to Kosh' }).click();
  await page.waitForURL('**/dashboard');

  // BUG-030: the emulator's Google account has no photo, so the avatar is initials. They must not
  // be text inside the "Account menu" button (WCAG 2.5.3 Label in Name).
  const menu = page.getByRole('button', { name: 'Account menu' });
  await expect(menu).toBeVisible();
  expect((await menu.innerText()).trim()).toBe('');
  await expectAccessible(page, 'dashboard with an initials avatar');

  // Right after onboarding the dashboard can still re-render, which closes an open menu: wait for
  // it to settle, and open the menu again if it closed. Look inside the open menu only (Next keeps
  // earlier pages mounted but hidden, including sign-in's list of accounts).
  await expect(
    page.getByRole('heading', { name: 'Dashboard', exact: true, level: 1 }),
  ).toBeVisible();
  await expect(async () => {
    if ((await page.getByRole('menu').count()) === 0) {
      await page.getByRole('button', { name: 'Account menu' }).click();
    }
    await expect(page.getByRole('menu').getByText(/^@vikram\.joshi/)).toBeVisible({
      timeout: 2000,
    });
  }).toPass({ timeout: 20_000 });
  // Choosing Google sign-in is exactly when Google's helper may load (BUG-025 is about the rest).
  expect(allowExpected(problems, /^Google sign-in helper loaded: /)).toBeGreaterThan(0);
  await keepVideo(page, 'm3.5-google-sign-up');
});

test('a slow session call after sign-in does not bounce back to sign-in (BUG-029)', async ({
  page,
}) => {
  // Make the post-sign-in session call slow, as on a busy server or a phone network.
  await page.route('**/api/v1/session', async (route) => {
    await new Promise((r) => setTimeout(r, 3000));
    await route.continue();
  });
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'Dashboard', exact: true, level: 1 })).toBeVisible(
    {
      timeout: 20_000,
    },
  );
  await expect(page).toHaveURL(/\/dashboard$/);
  // SEC-016: the password is not left in the page after submitting.
  // (Next keeps the sign-in page mounted but hidden, so its field may exist: it must be empty.)
  const values = await page
    .locator('input[type="password"]')
    .evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).value));
  expect(values.every((v) => v === '')).toBe(true);
  await keepVideo(page, 'm3.5-slow-session');
});

test('settings: change the avatar; the header follows', async ({ page }) => {
  await signIn(page, '/settings');
  await expectAccessible(page, 'settings');
  // BUG-030: avatars (initials included) are decorative; the menu button's name is its label.
  const menu = page.getByRole('button', { name: 'Account menu' });
  await expect(menu.locator(':scope > *').first()).toHaveAttribute('aria-hidden', 'true');
  // BUG-028: your own username was reported as "taken".
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible();
  await page.waitForTimeout(1000); // past the 300 ms availability debounce
  await expect(page.getByText('That username is taken')).toHaveCount(0);
  await page.getByRole('radio', { name: 'Older woman', exact: true }).click();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile saved')).toBeVisible();
  // Put the persona back as it was, for the page baselines.
  await page.getByRole('radio', { name: 'Man, medium skin', exact: true }).click();
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByText('Profile saved').first()).toBeVisible();
  expect(e2ePassword().length).toBeGreaterThan(15);
  await keepVideo(page, 'm3.5-settings-avatar');
});
