import { PasswordResetInput } from '@kosh/contracts';
import { requestPasswordReset } from '@/server/accounts';
import { clientIp } from '@/server/auth-limits';
import { ok, readJson, route } from '@/server/http';

/** POST /api/v1/auth/password-reset: by email or username. Same answer whether or not it exists. */
export const POST = route(async (req: Request) => {
  const { identifier } = await readJson(req, PasswordResetInput);
  const base = process.env.APP_BASE_URL ?? new URL(req.url).origin;
  await requestPasswordReset(identifier, clientIp(req.headers), `${base}/sign-in`);
  return ok({ sent: true });
});
