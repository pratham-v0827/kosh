// SEC-002 / SEC-004: per-user write limits and bounded document growth.
import { describe, expect, it } from 'vitest';
import {
  appendHistory,
  assertLedgerSize,
  assertReadBudget,
  dailyReadBudget,
  DEFAULT_DAILY_READ_BUDGET,
  ledgerReads,
  marketReads,
  MAX_ACTIVE_TRANSACTIONS,
  MAX_INSTRUMENTS,
  nextReadCounters,
  nextWriteCounters,
  WRITE_LIMIT_PER_DAY,
  WRITE_LIMIT_PER_MINUTE,
} from '@/server/limits';

const now = new Date('2026-11-09T10:00:30Z');
const minute = Math.floor(now.getTime() / 60_000);
const today = '2026-11-09';

const status = (fn: () => unknown) => {
  try {
    fn();
    return 200;
  } catch (e) {
    return (e as { status?: number; code?: string }).status;
  }
};

describe('nextWriteCounters', () => {
  it('starts fresh and counts up', () => {
    expect(nextWriteCounters(undefined, now, today)).toEqual({
      writeMinute: minute,
      writesThisMinute: 1,
      writeDay: today,
      writesToday: 1,
    });
    expect(
      nextWriteCounters(
        { writeMinute: minute, writesThisMinute: 4, writeDay: today, writesToday: 9 },
        now,
        today,
      ),
    ).toMatchObject({ writesThisMinute: 5, writesToday: 10 });
  });

  it('rejects the write over the per-minute limit with 429', () => {
    const meta = {
      writeMinute: minute,
      writesThisMinute: WRITE_LIMIT_PER_MINUTE,
      writeDay: today,
      writesToday: WRITE_LIMIT_PER_MINUTE,
    };
    expect(status(() => nextWriteCounters(meta, now, today))).toBe(429);
    // a new minute resets the window
    expect(status(() => nextWriteCounters(meta, new Date(now.getTime() + 60_000), today))).toBe(
      200,
    );
  });

  it('rejects the write over the daily limit; a new day resets it', () => {
    const meta = {
      writeMinute: minute - 5,
      writesThisMinute: 1,
      writeDay: today,
      writesToday: WRITE_LIMIT_PER_DAY,
    };
    expect(status(() => nextWriteCounters(meta, now, today))).toBe(429);
    expect(status(() => nextWriteCounters(meta, now, '2026-11-10'))).toBe(200);
  });
});

describe('assertLedgerSize', () => {
  it('allows up to the ceilings and rejects beyond them', () => {
    expect(status(() => assertLedgerSize(MAX_ACTIVE_TRANSACTIONS, MAX_INSTRUMENTS))).toBe(200);
    expect(status(() => assertLedgerSize(MAX_ACTIVE_TRANSACTIONS + 1, 1))).toBe(422);
    expect(status(() => assertLedgerSize(1, MAX_INSTRUMENTS + 1))).toBe(422);
  });
});

// SEC-018: every ledger change re-reads the user's whole ledger, so one large portfolio could use
// the whole project's free daily read quota. Each user gets a daily read budget instead.
describe('daily read budget', () => {
  const code = (fn: () => unknown) => {
    try {
      fn();
      return 'ok';
    } catch (e) {
      return (e as { code?: string }).code;
    }
  };

  it('defaults to a fifth of the free tier and can be set per deployment', () => {
    expect(DEFAULT_DAILY_READ_BUDGET).toBe(10_000);
    expect(dailyReadBudget({})).toBe(DEFAULT_DAILY_READ_BUDGET);
    expect(dailyReadBudget({ KOSH_DAILY_READ_BUDGET: '2500' })).toBe(2500);
  });

  it('falls back to the default for a value that is not a positive whole number', () => {
    for (const bad of ['', '0', '-5', '1.5', 'lots', '1e400', 'Infinity']) {
      expect(dailyReadBudget({ KOSH_DAILY_READ_BUDGET: bad }), bad).toBe(DEFAULT_DAILY_READ_BUDGET);
    }
  });

  it('allows work while under the budget and refuses it with 429 at the budget', () => {
    expect(code(() => assertReadBudget(undefined, today, 100))).toBe('ok');
    expect(code(() => assertReadBudget({ readDay: today, readsToday: 99 }, today, 100))).toBe('ok');
    expect(status(() => assertReadBudget({ readDay: today, readsToday: 100 }, today, 100))).toBe(
      429,
    );
    expect(code(() => assertReadBudget({ readDay: today, readsToday: 5000 }, today, 100))).toBe(
      'READ_DAILY_LIMIT',
    );
  });

  it('starts again on a new day', () => {
    const spent = { readDay: today, readsToday: 5000 };
    expect(code(() => assertReadBudget(spent, '2026-11-10', 100))).toBe('ok');
    expect(nextReadCounters(spent, '2026-11-10', 7)).toEqual({
      readDay: '2026-11-10',
      readsToday: 7,
    });
  });

  it('adds the reads of each piece of work to the day total', () => {
    expect(nextReadCounters(undefined, today, 7)).toEqual({ readDay: today, readsToday: 7 });
    expect(nextReadCounters({ readDay: today, readsToday: 40 }, today, 7)).toEqual({
      readDay: today,
      readsToday: 47,
    });
  });

  it('counts the documents a ledger change reads', () => {
    // An empty ledger still bills one read per query, plus the book, account and userMeta.
    expect(ledgerReads({ transactions: 0, instruments: 0, manualPrices: 0 })).toBe(6);
    expect(ledgerReads({ transactions: 0, instruments: 0, manualPrices: 0, importDoc: true })).toBe(
      7,
    );
    expect(ledgerReads({ transactions: 3, instruments: 2, manualPrices: 1 })).toBe(3 + 2 + 1 + 3);
    // Pricing reads each holding's cached price, and the FX rate.
    expect(marketReads(0)).toBe(1);
    expect(marketReads(2)).toBe(3);
    // The 400-holding persona that used up the free tier (SEC-018): about 1,500 reads a change,
    // so the default budget allows it a handful of changes a day.
    const big =
      ledgerReads({ transactions: 600, instruments: 400, manualPrices: 90 }) + marketReads(400);
    expect(big).toBeGreaterThan(1000);
    expect(Math.floor(DEFAULT_DAILY_READ_BUDGET / big)).toBeGreaterThanOrEqual(5);
  });
});

describe('appendHistory', () => {
  it('keeps only the newest entries', () => {
    const h = Array.from({ length: 60 }, (_, i) => i).reduce<number[]>(
      (acc, i) => appendHistory(acc, i, 50),
      [],
    );
    expect(h).toHaveLength(50);
    expect(h[0]).toBe(10);
    expect(h.at(-1)).toBe(59);
  });
});
