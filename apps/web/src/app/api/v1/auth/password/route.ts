import { SetPasswordInput } from '@kosh/contracts';
import { setPassword } from '@/server/accounts';
import { requireAccount } from '@/server/auth';
import { ok, readJson, route } from '@/server/http';

/**
 * PUT /api/v1/auth/password: set or change the password (adds one to a Google-only account).
 * Needs a sign-in in the last 5 minutes; signs out every other device.
 */
export const PUT = route(async (req: Request) => {
  const account = await requireAccount(req);
  const { password } = await readJson(req, SetPasswordInput);
  return ok(await setPassword(account, password));
});
