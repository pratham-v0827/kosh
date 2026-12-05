import { UsernameSignInInput } from '@kosh/contracts';
import { usernameSignIn } from '@/server/accounts';
import { clientIp } from '@/server/auth-limits';
import { ok, readJson, route } from '@/server/http';

/**
 * POST /api/v1/auth/sign-in: username + password → one-time custom token. Email sign-in goes
 * straight to Firebase from the browser; only usernames need the server.
 */
export const POST = route(async (req: Request) => {
  const { username, password } = await readJson(req, UsernameSignInInput);
  return ok(await usernameSignIn(username, password, clientIp(req.headers)));
});
