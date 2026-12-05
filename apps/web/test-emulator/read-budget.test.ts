// SEC-018 against the Firestore emulator: the real ledger, refresh and import-preview code count
// the documents they read for each user per day, and refuse more work once the budget is spent.
// Run with `pnpm test:rules` from the repo root (it starts the emulator).
import type { InstrumentMeta } from '@kosh/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { seedPlan } from '../scripts/persona-seed-data.mjs';
import { adminDb } from '@/lib/firebase/admin';
import { previewImport } from '@/server/imports';
import { applyLedgerChange, istToday, MANUAL_ACCOUNT } from '@/server/ledger';
import { refreshUser } from '@/server/refresh';

let n = 0;
let uid = '';
beforeEach(() => {
  uid = `sec018-${Date.now()}-${n++}`;
  process.env.KOSH_DAILY_READ_BUDGET = '1000';
});

const holding: InstrumentMeta = {
  id: 'unlisted-test',
  name: 'Invented Test Pvt Ltd',
  assetClass: 'UNLISTED',
  symbol: null,
  currency: 'INR',
};

const buy = (qty = '10') =>
  applyLedgerChange(uid, {
    instruments: [holding],
    add: [
      {
        fields: {
          accountId: MANUAL_ACCOUNT,
          instrumentId: holding.id,
          type: 'BUY',
          tradeDate: '2026-01-02',
          qty,
          price: '100',
          currency: 'INR',
        },
      },
    ],
  });

const meta = async () => (await adminDb().doc(`userMeta/${uid}`).get()).data() ?? {};
const readsToday = async () => Number((await meta()).readsToday ?? 0);
const activeCount = async () =>
  (await adminDb().collection(`users/${uid}/transactions`).where('status', '==', 'active').get())
    .size;
const setMeta = (data: Record<string, unknown>) =>
  adminDb().doc(`userMeta/${uid}`).set(data, { merge: true });
const errorOf = async (p: Promise<unknown>) => {
  try {
    await p;
    return null;
  } catch (e) {
    return e as { status?: number; code?: string };
  }
};

describe('SEC-018: per-user daily read budget', () => {
  it("adds each change's reads to the user's day total", async () => {
    await buy();
    const first = await readsToday();
    // empty ledger: 3 queries (1 read each), the new holding's price, FX, book, account, userMeta
    expect(first).toBe(8);
    expect((await meta()).readDay).toBe(istToday());
    await buy();
    // one transaction, one instrument and its price are now read as well
    expect(await readsToday()).toBe(first + 8);
  });

  it('refuses further changes with 429 once the budget is spent, and writes nothing', async () => {
    process.env.KOSH_DAILY_READ_BUDGET = '10';
    await buy(); // 0 → 8
    await buy(); // 8 → 16: the check is made before a change, so one change may run past it
    const e = await errorOf(buy());
    expect(e?.status).toBe(429);
    expect(e?.code).toBe('READ_DAILY_LIMIT');
    expect(await activeCount()).toBe(2);
    expect(await readsToday()).toBe(16);
  });

  it('counts the reads of a change that is rejected after reading the ledger', async () => {
    await buy('10');
    const before = await readsToday();
    const e = await errorOf(
      applyLedgerChange(uid, {
        add: [
          {
            fields: {
              accountId: MANUAL_ACCOUNT,
              instrumentId: holding.id,
              type: 'SELL',
              tradeDate: '2026-02-02',
              qty: '999',
              price: '100',
              currency: 'INR',
            },
          },
        ],
      }),
    );
    expect(e?.status).toBe(422);
    expect(await readsToday()).toBeGreaterThan(before);
  });

  it('checks the per-minute write limit before reading the ledger', async () => {
    await buy();
    const before = await readsToday();
    await setMeta({
      writeMinute: Math.floor(Date.now() / 60_000),
      writesThisMinute: 30,
      writeDay: istToday(),
    });
    const e = await errorOf(buy());
    expect(e?.code).toBe('WRITE_RATE_LIMIT');
    // only userMeta was read, and a refused change records nothing
    expect(await readsToday()).toBe(before);
  });

  it("still takes the daily snapshot of a user who spent their budget, and doesn't count it", async () => {
    await buy();
    await setMeta({ readDay: istToday(), readsToday: 5000 });
    const r = await applyLedgerChange(uid, { snapshot: { trigger: 'scheduled' } });
    expect(r.snapshotId).toBeTruthy();
    expect(await readsToday()).toBe(5000);
  });

  it('counts the price lookups of a refresh, and refuses a refresh over the budget', async () => {
    await buy();
    const before = await readsToday();
    await refreshUser(uid, 'import');
    const ledgerOnly = 1 + 1 + 1 + 1 + 1 + 3; // the ledger change inside the refresh
    expect(await readsToday()).toBeGreaterThan(before + ledgerOnly);

    await setMeta({ readDay: istToday(), readsToday: 1000 });
    const e = await errorOf(refreshUser(uid, 'import'));
    expect(e?.code).toBe('READ_DAILY_LIMIT');
    expect(await readsToday()).toBe(1000);
  });

  it('counts the ledger reads of a file preview, and refuses a preview over the budget', async () => {
    const csv = (seedPlan('security_auditor', '2026-12-04') as { csvFiles: { csv: string }[] })
      .csvFiles[0]!.csv;
    const file = () => ({ bytes: new TextEncoder().encode(csv), fileName: 'seed.csv' });
    await buy();
    const before = await readsToday();
    await previewImport(uid, file());
    expect(await readsToday()).toBeGreaterThan(before);

    await setMeta({ readDay: istToday(), readsToday: 1000 });
    const e = await errorOf(previewImport(uid, file()));
    expect(e?.code).toBe('READ_DAILY_LIMIT');
    const drafts = await adminDb()
      .collection(`users/${uid}/imports`)
      .where('status', '==', 'draft')
      .get();
    expect(drafts.size).toBe(1); // only the first preview's draft
    expect(await readsToday()).toBe(1000);
  });
});
