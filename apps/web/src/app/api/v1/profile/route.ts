import { CompleteProfileInput, ProfileUpdateInput } from '@kosh/contracts';
import { completeProfile, updateProfile } from '@/server/accounts';
import { requireAccount } from '@/server/auth';
import { ok, readJson, route } from '@/server/http';

/** POST /api/v1/profile: finish a Google sign-up (or an older account): consent + username. */
export const POST = route(async (req: Request) => {
  const account = await requireAccount(req);
  const input = await readJson(req, CompleteProfileInput);
  return ok(await completeProfile(account, input), 201);
});

/** PATCH /api/v1/profile: change name, avatar or username. */
export const PATCH = route(async (req: Request) => {
  const { uid } = await requireAccount(req);
  await updateProfile(uid, await readJson(req, ProfileUpdateInput));
  return ok({ updated: true });
});
