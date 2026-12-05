import { requireAccount } from '@/server/auth';
import { ok, route } from '@/server/http';
import { recordSignIn } from '@/server/session';

/**
 * POST /api/v1/session: call once after sign-in. Creates the account's documents on first
 * sign-in and says what is still needed (email verification, profile and consent).
 */
export const POST = route(async (req: Request) => {
  const account = await requireAccount(req);
  const { created } = await recordSignIn(account.uid);
  return ok(
    {
      uid: account.uid,
      created,
      emailVerified: account.emailVerified,
      hasProfile: account.hasProfile,
    },
    created ? 201 : 200,
  );
});
