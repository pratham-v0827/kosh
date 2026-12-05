// The persona seed portfolios (scripts/persona-seed-data.mjs) are imported through the real API, so
// every file must pass the import rules: the per-import write budget, the row and size limits, no
// future dates, and no sale of more than is held at that point (checked here across files, in
// the order they are imported).
import { MAX_FILE_BYTES, MAX_IMPORT_ROWS, runImport } from '@kosh/parsers';
import { describe, expect, it } from 'vitest';
import {
  importCost,
  IMPORT_COST_LIMIT,
  seedPlan,
  unlistedCsv,
} from '../scripts/persona-seed-data.mjs';
import { IMPORT_ROWS_PER_DAY, IMPORT_WRITE_BUDGET } from '@/server/limits';

interface CsvFile {
  rows: number;
  newHoldings: number;
  csv: string;
}
interface Plan {
  csvFiles: CsvFile[];
  groww: { asOn: string; rows: { isin: string; quantity: number }[] } | null;
  indmoney: { asOn: string; rows: { symbol: string; quantity: number }[] } | null;
  manual: { qty: string; tradeDate: string }[];
}

const END = '2026-12-04';
const plan = (p: string) => seedPlan(p, END) as Plan | null;

/** Replays the files in order: quantity held per holding, rejecting any oversell. */
function replay(files: CsvFile[]) {
  const held = new Map<string, number>();
  for (const f of files) {
    const [header, ...lines] = f.csv.trimEnd().split('\n');
    const cols = header!.split(',');
    for (const line of lines) {
      // Names may be quoted and contain commas; the fields used here come after the name.
      const cells = line.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.map((c) => c.replace(/,$/, ''));
      const row = Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? '']));
      expect(row.date! <= END).toBe(true);
      const key = `${row.asset_class}:${row.symbol}`;
      const q = Number(row.quantity);
      const now = held.get(key) ?? 0;
      if (row.type === 'buy') held.set(key, now + q);
      if (row.type === 'sell') {
        expect(q, `${key} on ${row.date}`).toBeLessThan(now);
        held.set(key, now - q);
      }
      if (row.type === 'split' || row.type === 'bonus') {
        const [a, b] = row.ratio!.split(':').map(Number);
        held.set(key, row.type === 'split' ? (now * b!) / a! : now + (now * b!) / a!);
      }
      if (row.type === 'dividend') expect(now).toBeGreaterThan(0);
    }
  }
  return held;
}

describe('persona seed data', () => {
  it('is deterministic for a persona and end date', () => {
    expect(JSON.stringify(plan('hyperactive_user'))).toBe(JSON.stringify(plan('hyperactive_user')));
    expect(plan('hyperactive_user')!.csvFiles[0]!.csv).not.toBe(
      (seedPlan('hyperactive_user', '2026-12-03') as Plan).csvFiles[0]!.csv,
    );
  });

  it('keeps the write budget in step with the server', () => {
    expect(IMPORT_COST_LIMIT).toBeLessThanOrEqual(IMPORT_WRITE_BUDGET);
  });

  it('normal_user and google_user start empty', () => {
    expect(plan('normal_user')).toBeNull();
    expect(plan('google_user')).toBeNull();
  });

  for (const persona of ['hyperactive_user', 'security_auditor', 'ethical_hacker']) {
    it(`${persona}: every CSV file parses cleanly within the import limits`, () => {
      const p = plan(persona)!;
      let total = 0;
      for (const f of p.csvFiles) {
        const bytes = new TextEncoder().encode(f.csv);
        expect(bytes.length).toBeLessThanOrEqual(MAX_FILE_BYTES);
        expect(f.rows).toBeLessThanOrEqual(MAX_IMPORT_ROWS);
        expect(importCost(f.rows, f.newHoldings)).toBeLessThanOrEqual(IMPORT_COST_LIMIT);
        const parsed = runImport(
          { bytes, fileName: 'seed.csv' },
          { today: END, maxRows: MAX_IMPORT_ROWS },
        );
        expect(parsed.kind).toBe('transactions');
        expect(parsed.parser).toMatch(/^kosh.csv@1./);
        expect(parsed.issues).toEqual([]);
        if (parsed.kind === 'transactions') expect(parsed.rows).toHaveLength(f.rows);
        total += f.rows;
      }
      expect(total).toBeLessThanOrEqual(IMPORT_ROWS_PER_DAY);
      const held = replay(p.csvFiles);
      expect([...held.values()].every((q) => q > 0)).toBe(true);
    });
  }

  it('hyperactive_user has about 400 positions across four sources and three years', () => {
    const p = plan('hyperactive_user')!;
    const csvHoldings = replay(p.csvFiles).size;
    const total = csvHoldings + p.groww!.rows.length + p.indmoney!.rows.length + p.manual.length;
    expect(total).toBeGreaterThanOrEqual(370);
    expect(total).toBeLessThanOrEqual(450);
    expect(p.csvFiles.length).toBeGreaterThan(1);
    const firstDate = p.csvFiles[0]!.csv.split('\n')[1]!.slice(0, 10);
    expect(Date.parse(END) - Date.parse(firstDate)).toBeGreaterThan(2.8 * 365 * 86_400_000);
    expect(new Set(p.groww!.rows.map((r) => r.isin)).size).toBe(p.groww!.rows.length);
    expect(p.manual.every((m) => m.tradeDate <= END && Number(m.qty) > 0)).toBe(true);
  });

  // SEC-018: 30 manual adds re-read the whole 400-holding ledger 30 times (~45,000 reads). The
  // same holdings as one file cost one preview and one confirm.
  it('hyperactive_user unlisted holdings fit in one CSV import', () => {
    const p = plan('hyperactive_user')!;
    const manual = p.manual as unknown as {
      instrument: { name: string };
      qty: string;
      price: string;
      tradeDate: string;
    }[];
    const file = unlistedCsv(manual.slice(5)) as CsvFile;
    expect(file.rows).toBe(25);
    expect(importCost(file.rows, file.newHoldings)).toBeLessThanOrEqual(IMPORT_COST_LIMIT);
    const parsed = runImport(
      { bytes: new TextEncoder().encode(file.csv), fileName: 'unlisted.csv' },
      { today: END, maxRows: MAX_IMPORT_ROWS },
    );
    expect(parsed.issues).toEqual([]);
    expect(parsed.kind).toBe('transactions');
    if (parsed.kind !== 'transactions') return;
    expect(parsed.rows.map((r) => r.instrument.name)).toEqual(
      manual.slice(5).map((m) => m.instrument.name),
    );
    expect(parsed.rows.every((r) => r.instrument.assetClass === 'UNLISTED')).toBe(true);
    expect(parsed.rows.map((r) => r.qty)).toEqual(manual.slice(5).map((m) => m.qty));
  });
});
