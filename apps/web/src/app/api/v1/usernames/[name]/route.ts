import { normaliseUsername } from '@kosh/contracts';
import { usernameAvailability } from '@/server/accounts';
import { clientIp } from '@/server/auth-limits';
import { HttpError, ok, route } from '@/server/http';

/** GET /api/v1/usernames/:name: is this username free? Rate limited; never says who has it. */
export const GET = route(async (req: Request, ctx: RouteContext<'/api/v1/usernames/[name]'>) => {
  const raw = (await ctx.params).name;
  if (raw.length > 64) throw new HttpError(400, 'BAD_REQUEST', 'That username is too long');
  return ok(await usernameAvailability(normaliseUsername(raw), clientIp(req.headers)));
});
