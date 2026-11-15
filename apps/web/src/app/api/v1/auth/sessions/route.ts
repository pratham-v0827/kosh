import { endAllSessions } from '@/server/accounts';
import { requireAccount } from '@/server/auth';
import { ok, route } from '@/server/http';

/** DELETE /api/v1/auth/sessions: sign out of all devices, this one included. */
export const DELETE = route(async (req: Request) => {
  const { uid } = await requireAccount(req);
  await endAllSessions(uid);
  return ok({ signedOut: true });
});
