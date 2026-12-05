import { SignUpInput } from '@kosh/contracts';
import { signUp } from '@/server/accounts';
import { clientIp } from '@/server/auth-limits';
import { ok, readJson, route } from '@/server/http';

/** POST /api/v1/auth/sign-up: email sign-up. The browser then signs in and verifies the email. */
export const POST = route(async (req: Request) => {
  const input = await readJson(req, SignUpInput);
  return ok(await signUp(input, clientIp(req.headers)), 201);
});
