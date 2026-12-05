import 'server-only';
import type { Firestore } from 'firebase-admin/firestore';
import { adminDb } from '@/lib/firebase/admin';
import { nextReadCounters, type ReadCounters } from './limits';

/**
 * SEC-018: record reads made outside a ledger transaction (file previews, refresh price lookups,
 * and changes refused after they read the ledger) against the user's daily read budget. The
 * userMeta read this needs is counted too.
 */
export async function chargeReads(
  uid: string,
  today: string,
  reads: number,
  db: Firestore = adminDb(),
) {
  if (reads <= 0) return;
  const ref = db.doc(`userMeta/${uid}`);
  await db.runTransaction(async (tx) => {
    const meta = (await tx.get(ref)).data() as Partial<ReadCounters> | undefined;
    tx.set(ref, nextReadCounters(meta, today, reads + 1), { merge: true });
  });
}
