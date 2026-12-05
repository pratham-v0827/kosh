// INVENTED seed portfolios for the M3.5 persona accounts (docs/m3.5/auth-design.md §14). Pure and
// deterministic: the same persona and end date always give the same files. Every quantity, price,
// date and unlisted company here is made up; tickers, ISINs and scheme codes are real public
// identifiers so the app can price them. Purchase prices of Indian shares are invented, so their
// P&L is not meaningful.
//
// Used by `personas seed` (scripts/personas.mjs) and tested in test/persona-seed-data.test.ts.
import { AMFI_MARKET_CAP } from '../../../packages/core/src/data/amfi-market-cap.ts';

/** Kosh's per-import write budget (apps/web/src/server/limits.ts), with a margin. */
export const IMPORT_COST_LIMIT = 450;
export const importCost = (rows, newHoldings) => rows + 2 * newHoldings + 10;

/** AMFI scheme codes (Direct Plan, Growth) with their NAV on 2026-12-04, from AMFI's NAV list. */
const MUTUAL_FUNDS = [
  ['135762', "Axis Children's Fund", 31.6725],
  ['150407', 'Union Gilt Fund', 12.392],
  ['120847', 'Quant ELSS Tax Saver Fund', 470.2707],
  ['151777', 'ITI Focused Fund', 17.7936],
  ['119018', 'HDFC Large Cap Fund', 1286.988],
  ['119178', 'Tata Mid Cap Fund', 540.5802],
  ['153225', 'Baroda BNP Paribas Energy Opportunities Fund', 11.4986],
  ['151458', 'HDFC MNC Fund', 15.049],
  ['152033', 'Nippon India Innovation Fund', 15.7007],
  ['148925', 'quant Quantamental Fund', 26.089],
  ['119243', 'Tata Infrastructure Fund', 192.7101],
  ['145206', 'Tata Small Cap Fund', 42.6002],
  ['119060', 'HDFC ELSS - Tax Saver Fund', 1590.956],
  ['120468', 'Axis Focused Fund', 68.65],
  ['150815', 'JM Mid Cap Fund', 22.9482],
  ['125354', 'Axis Small Cap Fund', 137.44],
  ['152059', 'HDFC Technology Fund', 12.873],
  ['152644', 'WhiteOak Capital Special Opportunities Fund', 15.742],
  ['153552', 'Baroda BNP Paribas Multi Asset Active Fund of Funds', 11.2918],
  ['119053', 'Tata Aggressive Hybrid Fund', 509.4798],
  ['151713', 'quant Dynamic Asset Allocation Fund', 17.0074],
  ['144394', 'Axis Aggressive Hybrid Fund', 24.34],
  ['145396', 'Baroda BNP Paribas Balanced Advantage Fund', 29.6205],
  ['153355', 'WhiteOak Capital Equity Savings Fund', 12.049],
  ['130314', 'Axis Credit Risk Fund', 26.7158],
  ['149007', 'Tata Floating Interest Rates Fund', 14.0713],
  ['118687', 'Nippon India Medium to Long Term Fund', 105.1817],
  ['144754', 'Axis Ultra Short Term Fund', 17.1395],
  ['118709', 'Nippon India Ultra Short to Short Term Fund', 4334.4625],
  ['152422', 'Axis BSE Sensex Index Fund', 11.811],
  ['153829', 'Axis Nifty500 Quality 50 Index Fund', 10.0287],
  ['153932', 'Zerodha CASE BSE SENSEX Index Fund', 10.1146],
  ['130543', 'HDFC Income Plus Arbitrage Active FOF', 46.1056],
  ['152287', 'Tata Gold ETF Fund of Fund', 19.1074],
  ['153000', 'Baroda BNP Paribas Nifty Midcap 150 Index Fund', 10.9131],
  ['150847', 'HDFC Nifty G-Sec July 2031 Index Fund', 13.3004],
  ['153405', 'HDFC Nifty Top 20 Equal Weight Index Fund', 11.0089],
  ['118791', 'Nippon India Index Fund - BSE Sensex Plan', 45.6314],
  ['151440', 'Nippon India Nifty G-Sec Oct 2028 Maturity Index Fund', 13.0386],
  ['152557', 'Tata Nifty Auto Index Fund', 12.7532],
];

/** US tickers with a rough price in US dollars (only a starting point for invented trades). */
const US_CSV = [
  ['AAPL', 'Apple Inc.', 190],
  ['MSFT', 'Microsoft Corp.', 380],
  ['GOOGL', 'Alphabet Inc. Class A', 140],
  ['AMZN', 'Amazon.com Inc.', 150],
  ['NVDA', 'NVIDIA Corp.', 90],
  ['META', 'Meta Platforms Inc.', 350],
  ['TSLA', 'Tesla Inc.', 220],
  ['NFLX', 'Netflix Inc.', 500],
  ['AMD', 'Advanced Micro Devices Inc.', 140],
  ['INTC', 'Intel Corp.', 35],
  ['CSCO', 'Cisco Systems Inc.', 50],
  ['PEP', 'PepsiCo Inc.', 170],
  ['KO', 'Coca-Cola Co.', 60],
  ['JPM', 'JPMorgan Chase & Co.', 170],
  ['V', 'Visa Inc.', 260],
  ['MA', 'Mastercard Inc.', 430],
  ['DIS', 'Walt Disney Co.', 95],
  ['NKE', 'Nike Inc.', 100],
  ['ORCL', 'Oracle Corp.', 120],
  ['CRM', 'Salesforce Inc.', 250],
];
const US_INDMONEY = [
  ['ADBE', 450],
  ['IBM', 160],
  ['QCOM', 160],
  ['TXN', 170],
  ['COST', 700],
  ['WMT', 60],
  ['HD', 350],
  ['MCD', 280],
  ['UNH', 500],
  ['JNJ', 160],
  ['PFE', 30],
  ['MRK', 110],
  ['ABBV', 160],
  ['LLY', 600],
  ['BAC', 33],
  ['WFC', 50],
  ['GS', 400],
  ['MS', 90],
  ['C', 55],
  ['T', 17],
  ['VZ', 40],
  ['XOM', 105],
  ['CVX', 150],
  ['BA', 200],
  ['CAT', 300],
  ['GE', 120],
  ['UBER', 65],
  ['SBUX', 95],
  ['PYPL', 65],
  ['AVGO', 900],
];
/** CoinDCX INR markets, rough price in rupees. */
const CRYPTO = [
  ['BTC', 'Bitcoin', 6_500_000],
  ['ETH', 'Ethereum', 280_000],
  ['SOL', 'Solana', 14_000],
  ['XRP', 'XRP', 50],
  ['ADA', 'Cardano', 40],
  ['DOGE', 'Dogecoin', 12],
  ['DOT', 'Polkadot', 600],
  ['LTC', 'Litecoin', 7_000],
];

// ---------- helpers ----------

/** mulberry32, seeded from a string. */
export function rng(seed) {
  let a = 0;
  for (const ch of seed) a = (Math.imul(a ^ ch.charCodeAt(0), 2654435761) + 1) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const DAY = 86_400_000;
const addDays = (iso, n) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const round = (n, dp) => Number(n.toFixed(dp));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const CSV_HEADER = [
  'date',
  'type',
  'asset_class',
  'name',
  'symbol',
  'exchange',
  'quantity',
  'price',
  'fees',
  'amount',
  'ratio',
  'fx_rate',
  'reference',
  'note',
];
const csvCell = (v) => {
  const s = v === undefined || v === null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
};
const TYPE_ORDER = { buy: 0, split: 1, bonus: 1, dividend: 2, fee: 2, sell: 3 };

/**
 * Manual unlisted holdings as one Kosh CSV file of purchases (no current price), in the given
 * order. SEC-018: one import reads the ledger a few times; a manual add per holding reads it once
 * per holding.
 */
export function unlistedCsv(holdings) {
  const rows = holdings.map((h) =>
    CSV_HEADER.map(
      (k) =>
        ({
          date: h.tradeDate,
          type: 'buy',
          asset_class: 'unlisted',
          name: h.instrument.name,
          quantity: h.qty,
          price: h.price,
        })[k],
    ),
  );
  return {
    rows: rows.length,
    newHoldings: new Set(holdings.map((h) => h.instrument.name)).size,
    csv: [CSV_HEADER, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n',
  };
}

/**
 * Split events into CSV files in date order (a sale's purchases always land in the same or an
 * earlier file), each within the import write budget.
 */
export function toCsvFiles(events) {
  const sorted = [...events].sort(
    (a, b) => a.date.localeCompare(b.date) || TYPE_ORDER[a.type] - TYPE_ORDER[b.type],
  );
  const files = [];
  const seen = new Set();
  let rows = [];
  let fresh = new Set();
  const flush = () => {
    if (!rows.length) return;
    files.push({
      rows: rows.length,
      newHoldings: fresh.size,
      csv: [CSV_HEADER, ...rows].map((r) => r.map(csvCell).join(',')).join('\n') + '\n',
    });
    for (const k of fresh) seen.add(k);
    rows = [];
    fresh = new Set();
  };
  for (const e of sorted) {
    const key = `${e.asset_class}:${e.symbol ?? e.name}`;
    const adds = !seen.has(key) && !fresh.has(key) ? 1 : 0;
    if (importCost(rows.length + 1, fresh.size + adds) > IMPORT_COST_LIMIT) flush();
    if (!seen.has(key)) fresh.add(key);
    rows.push(CSV_HEADER.map((h) => e[h]));
  }
  flush();
  return files;
}

/**
 * Trades for one holding: 1–`maxBuys` buys, sometimes a partial sale and a dividend. Prices drift
 * from `base` over time. Quantities stay positive, so every sale is covered by earlier buys.
 */
function holdingEvents(r, h, start, days, o) {
  const out = [];
  const nBuys = 1 + Math.floor(r() * o.maxBuys);
  const dates = Array.from({ length: nBuys }, () => Math.floor(r() * (days - 60))).sort(
    (a, b) => a - b,
  );
  let held = 0;
  const priceAt = (d) => h.base * (0.7 + 0.6 * (d / days)) * (0.95 + r() * 0.1);
  for (const d of dates) {
    const qty = o.qty(r);
    held += qty;
    out.push({
      ...h.row,
      date: addDays(start, d),
      type: 'buy',
      quantity: qty,
      price: round(priceAt(d), 2),
      fees: o.fees ? round(r() * o.fees, 2) : '',
      fx_rate: h.fx ? round(80 + r() * 8, 2) : '',
    });
  }
  const last = dates.at(-1);
  if (r() < 0.3) {
    const d = last + 1 + Math.floor(r() * (days - last - 2));
    const qty = o.sellQty(held, r);
    if (qty > 0 && qty < held) {
      held -= qty;
      out.push({
        ...h.row,
        date: addDays(start, d),
        type: 'sell',
        quantity: qty,
        price: round(priceAt(d), 2),
        fees: o.fees ? round(r() * o.fees, 2) : '',
        fx_rate: h.fx ? round(80 + r() * 8, 2) : '',
      });
    }
  }
  if (o.dividends && r() < 0.25) {
    const d = last + 1 + Math.floor(r() * (days - last - 2));
    out.push({
      ...h.row,
      date: addDays(start, d),
      type: 'dividend',
      amount: round(held * (1 + r() * 15), 2),
    });
  }
  return out;
}

const intQty = (lo, hi) => (r) => lo + Math.floor(r() * (hi - lo + 1));
const partOfInt = (held, r) => Math.max(1, Math.floor(held * (0.2 + r() * 0.3)));
const partOfDec = (dp) => (held, r) => round(held * (0.2 + r() * 0.3), dp);

// ---------- portfolios ----------

/**
 * `end`: the last trade date (YYYY-MM-DD, not in the future in India time).
 * Returns { csvFiles, groww, indmoney, manual } for the persona, or null when it starts empty.
 */
export function seedPlan(persona, end) {
  if (persona === 'hyperactive_user') return hyperactive(end);
  if (persona === 'security_auditor' || persona === 'ethical_hacker') return small(persona, end);
  return null;
}

function hyperactive(end) {
  const r = rng(`hyperactive_user:${end}`);
  const days = 3 * 365;
  const start = addDays(end, -days);
  const events = [];
  const top = AMFI_MARKET_CAP.top250.filter((c) => c[1]);

  // 200 Indian shares (AMFI ranks 1–200), 1–3 buys each over three years.
  for (const [, nse, , name] of top.slice(0, 200)) {
    const h = {
      base: 80 + r() ** 2 * 4000,
      row: {
        asset_class: 'in_equity',
        name: name.replace(/\s+/g, ' ').trim(),
        symbol: nse,
        exchange: 'NSE',
      },
    };
    events.push(
      ...holdingEvents(r, h, start, days, {
        maxBuys: 3,
        qty: intQty(1, 60),
        sellQty: partOfInt,
        fees: 40,
        dividends: true,
      }),
    );
  }
  // A split and a bonus on two long-held shares.
  for (const [i, type, ratio] of [
    [0, 'split', '1:2'],
    [1, 'bonus', '1:1'],
  ]) {
    const [, nse] = top[i];
    const firstBuy = events.find((e) => e.symbol === nse && e.type === 'buy');
    events.push({
      asset_class: 'in_equity',
      name: firstBuy.name,
      symbol: nse,
      exchange: 'NSE',
      date: addDays(firstBuy.date, 30),
      type,
      ratio,
    });
  }
  // 20 US shares with the rate paid.
  for (const [sym, name, usd] of US_CSV) {
    events.push(
      ...holdingEvents(
        r,
        { base: usd, fx: true, row: { asset_class: 'us_equity', name, symbol: sym } },
        start,
        days,
        { maxBuys: 2, qty: (rr) => round(0.5 + rr() * 12, 4), sellQty: partOfDec(4), fees: 2 },
      ),
    );
  }
  // 8 coins.
  for (const [sym, name, inr] of CRYPTO) {
    events.push(
      ...holdingEvents(
        r,
        { base: inr, row: { asset_class: 'crypto', name, symbol: sym } },
        start,
        days,
        {
          maxBuys: 2,
          qty: (rr) => round((20_000 + rr() * 80_000) / inr, 8),
          sellQty: partOfDec(8),
          fees: 50,
        },
      ),
    );
  }
  // 40 mutual funds: quarterly SIPs in the first 10, one lump sum in the rest. NAVs are scaled back
  // from the recent NAV at about 12% a year.
  MUTUAL_FUNDS.forEach(([code, name, nav], i) => {
    const row = { asset_class: 'mutual_fund', name: `${name} - Direct Growth`, symbol: code };
    const navAt = (d) => round(nav / 1.12 ** ((days - d) / 365), 4);
    const units = (amount, d) => round(amount / navAt(d), 3);
    if (i < 10) {
      for (let d = 30 + Math.floor(r() * 60); d < days - 5; d += 91) {
        const amount = 5000 + Math.floor(r() * 4) * 2500;
        events.push({
          ...row,
          date: addDays(start, d),
          type: 'buy',
          quantity: units(amount, d),
          price: navAt(d),
          note: 'SIP',
        });
      }
    } else {
      const d = Math.floor(r() * (days - 30));
      events.push({
        ...row,
        date: addDays(start, d),
        type: 'buy',
        quantity: units(25_000 + Math.floor(r() * 20) * 5000, d),
        price: navAt(d),
      });
    }
  });

  // Groww statement: AMFI ranks 201–250, plus 10 shares also held in the CSV account (ranks 1–10),
  // so the same share appears in two accounts.
  const growwRows = [...top.slice(200, 250), ...top.slice(0, 10)].map(([isin, , , name]) => {
    const avg = 80 + r() ** 2 * 4000;
    return {
      name: name.replace(/\s+/g, ' ').trim().toUpperCase(),
      isin,
      quantity: 1 + Math.floor(r() * 80),
      trueAverage: round(avg, 4),
      closingPrice: round(avg * (0.8 + r() * 0.5), 2),
    };
  });
  // INDmoney US holdings report: 30 more US shares.
  const indmoneyRows = US_INDMONEY.map(([symbol, usd]) => {
    const d = new Date(Date.parse(`${start}T00:00:00Z`) + Math.floor(r() * (days - 30)) * DAY);
    return {
      symbol,
      holdingSince: `${String(d.getUTCDate()).padStart(2, '0')} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}, 08:15 PM`,
      quantity: round(0.5 + r() * 15, 8),
      averagePrice: round(usd * (0.7 + r() * 0.4), 10),
    };
  });
  // 30 invented unlisted holdings entered by hand, with an indicative price.
  const manual = Array.from({ length: 30 }, (_, i) => {
    const price = round(50 + r() * 950, 2);
    return {
      instrument: {
        name: `Invented Unlisted ${String(i + 1).padStart(2, '0')} Pvt Ltd`,
        assetClass: 'UNLISTED',
      },
      qty: String(10 + Math.floor(r() * 490)),
      price: String(price),
      tradeDate: addDays(start, Math.floor(r() * (days - 30))),
      currentPrice: String(round(price * (0.7 + r() * 0.9), 2)),
    };
  });

  return {
    csvFiles: toCsvFiles(events),
    groww: { asOn: end.split('-').reverse().join('-'), rows: growwRows },
    indmoney: { asOn: end, rows: indmoneyRows },
    manual,
  };
}

/** About ten holdings over a year: six Indian shares, two funds, one US share, one coin. */
function small(persona, end) {
  const r = rng(`${persona}:${end}`);
  const days = 365;
  const start = addDays(end, -days);
  const top = AMFI_MARKET_CAP.top250.filter((c) => c[1]);
  const offset = persona === 'ethical_hacker' ? 20 : 0;
  const events = [];
  for (const [, nse, , name] of top.slice(offset, offset + 6)) {
    const h = {
      base: 100 + r() * 3000,
      row: {
        asset_class: 'in_equity',
        name: name.replace(/\s+/g, ' ').trim(),
        symbol: nse,
        exchange: 'NSE',
      },
    };
    events.push(
      ...holdingEvents(r, h, start, days, {
        maxBuys: 2,
        qty: intQty(1, 25),
        sellQty: partOfInt,
        fees: 20,
        dividends: true,
      }),
    );
  }
  for (const [code, name, nav] of MUTUAL_FUNDS.slice(offset / 2, offset / 2 + 2)) {
    const d = Math.floor(r() * (days - 30));
    const price = round(nav * 0.9, 4);
    events.push({
      asset_class: 'mutual_fund',
      name: `${name} - Direct Growth`,
      symbol: code,
      date: addDays(start, d),
      type: 'buy',
      quantity: round(20_000 / price, 3),
      price,
    });
  }
  const [sym, name, usd] = US_CSV[offset / 4];
  events.push(
    ...holdingEvents(
      r,
      { base: usd, fx: true, row: { asset_class: 'us_equity', name, symbol: sym } },
      start,
      days,
      { maxBuys: 1, qty: () => 3, sellQty: () => 0 },
    ),
  );
  const [csym, cname, inr] = CRYPTO[offset / 20];
  events.push(
    ...holdingEvents(
      r,
      { base: inr, row: { asset_class: 'crypto', name: cname, symbol: csym } },
      start,
      days,
      { maxBuys: 1, qty: () => round(15_000 / inr, 8), sellQty: () => 0, fees: 20 },
    ),
  );
  return { csvFiles: toCsvFiles(events), groww: null, indmoney: null, manual: [] };
}
