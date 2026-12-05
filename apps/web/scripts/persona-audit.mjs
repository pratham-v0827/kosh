// M3.5 Phase 4: the security audit, run as the personas against a deployment of this app
// (`personas audit`). Every check talks only to this app and its own Firebase project, sends a
// few requests, and reads little (SEC-018). Results never contain tokens, emails or passwords.
//
// security_auditor ("A") and ethical_hacker ("B") attack each other; normal_user is untouched.
import { randomBytes } from 'node:crypto';
import { crc32, deflateRawSync } from 'node:zlib';

export const MAX_FILE_BYTES = 4 * 1024 * 1024; // packages/parsers/src/registry.ts

/** Every authenticated API route, with ids that do not belong to the caller. */
const PROTECTED = [
  ['POST', '/api/v1/transactions'],
  ['PATCH', '/api/v1/transactions/x'],
  ['DELETE', '/api/v1/transactions/x'],
  ['POST', '/api/v1/holdings/manual'],
  ['DELETE', '/api/v1/holdings/x'],
  ['GET', '/api/v1/imports'],
  ['POST', '/api/v1/imports'],
  ['DELETE', '/api/v1/imports/x'],
  ['POST', '/api/v1/imports/x/confirm'],
  ['PUT', '/api/v1/instruments/x/price'],
  ['PUT', '/api/v1/instruments/x/symbol'],
  ['POST', '/api/v1/instruments/x/history'],
  ['GET', '/api/v1/prices/coverage'],
  ['POST', '/api/v1/profile'],
  ['PATCH', '/api/v1/profile'],
  ['POST', '/api/v1/refresh'],
  ['PUT', '/api/v1/auth/password'],
  ['DELETE', '/api/v1/auth/sessions'],
];

// ---------- files for the ethical_hacker ----------

/** A minimal ZIP (deflate) of the given entries: enough for an .xlsx a parser opens. */
export function zip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const [name, data] of entries) {
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data);
    const body = deflateRawSync(raw, { level: 9 });
    const n = Buffer.from(name);
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(n.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(n.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, n, body);
    centrals.push(central, n);
    offset += local.length + n.length + body.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

const XLSX_TYPES =
  '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
  '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>';
const XLSX_WORKBOOK =
  '<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" ' +
  'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' +
  '<sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>';
const XLSX_RELS =
  '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>';

const xlsx = (sheetXml) =>
  zip([
    ['[Content_Types].xml', XLSX_TYPES],
    ['xl/workbook.xml', XLSX_WORKBOOK],
    ['xl/_rels/workbook.xml.rels', XLSX_RELS],
    ['xl/worksheets/sheet1.xml', sheetXml],
  ]);

/** The malicious-file corpus (all generated here; nothing is downloaded). */
export function maliciousFiles() {
  const csvHeader = 'date,type,asset_class,name,symbol,exchange,quantity,price\n';
  // 64 MB of one character in an archive of about 64 KB: twice the parser's 32 MB inflate cap.
  const bombSheet = Buffer.concat([
    Buffer.from('<worksheet><sheetData><row><c t="inlineStr"><is><t>'),
    Buffer.alloc(64 * 1024 * 1024, 'A'),
    Buffer.from('</t></is></c></row></sheetData></worksheet>'),
  ]);
  return [
    {
      id: 'oversize',
      name: 'big.csv',
      type: 'text/csv',
      bytes: Buffer.alloc(MAX_FILE_BYTES + 1, 'a'),
      expect: [413],
    },
    {
      id: 'binary-as-csv',
      name: 'holdings.csv',
      type: 'text/csv',
      bytes: Buffer.from(Array.from({ length: 4096 }, (_, i) => (i * 7919) % 256)),
      expect: [415, 422],
    },
    {
      id: 'zip-bomb-xlsx',
      name: 'holdings.xlsx',
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: xlsx(bombSheet),
      expect: [413, 415, 422],
    },
    {
      id: 'xxe-xlsx',
      name: 'holdings.xlsx',
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      bytes: xlsx(
        '<?xml version="1.0"?><!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]>' +
          '<worksheet><sheetData><row><c t="inlineStr"><is><t>&e;</t></is></c></row></sheetData></worksheet>',
      ),
      expect: [415, 422],
      forbidden: /root:|\/bin\/(ba)?sh/,
    },
    {
      id: 'formula-injection',
      name: '../../etc/passwd.csv',
      type: 'text/csv',
      bytes: Buffer.from(
        csvHeader +
          '2025-01-02,buy,unlisted,"=HYPERLINK(""http://example.invalid"",""x"")",,,1,10\n' +
          '2025-01-02,buy,unlisted,+cmd|calc,,,1,10\n',
      ),
      // Either refused, or previewed with no name a spreadsheet would run as a formula.
      expect: [200, 201, 422],
      draft: true,
    },
  ];
}

// ---------- the checks ----------

/**
 * @param ctx {{
 *   base: string, https: boolean, emulator: boolean,
 *   claims: (uid: string) => Promise<Record<string, unknown>>,
 *   call: (method: string, path: string, o?: {token?: string, body?: unknown, raw?: string,
 *          form?: FormData, headers?: Record<string,string>}) =>
 *          Promise<{status: number, json: any, text: string, headers: Headers, ms: number}>,
 *   fs: (method: string, docPath: string, token: string, body?: unknown, query?: string) =>
 *          Promise<{status: number}>,
 *   A: {uid: string, token: () => Promise<string>}, B: {uid: string, token: () => Promise<string>},
 *   adminRead: (path: string) => Promise<any>, adminList: (path: string) => Promise<string[]>,
 *   adminCount: (path: string) => Promise<number>,
 * }} ctx
 */
export function auditChecks(ctx) {
  const checks = [];
  const check = (id, title, run) => checks.push({ id, title, run });

  check('AUTH-01', 'every data route refuses a request without a token (401)', async () => {
    const bad = [];
    for (const [m, p] of PROTECTED) {
      const r = await ctx.call(m, p, { body: {} });
      if (r.status !== 401) bad.push(`${m} ${p} -> ${r.status}`);
    }
    return { ok: bad.length === 0, detail: bad.join('; ') || `${PROTECTED.length} routes` };
  });

  check('AUTH-02', 'a forged, malformed or unsigned token is refused (401)', async () => {
    const t = await ctx.A.token();
    const [h, p] = t.split('.');
    const unsigned = `${Buffer.from('{"alg":"none","typ":"JWT"}').toString('base64url')}.${p}.`;
    const forged = `${h}.${p}.${'A'.repeat(43)}`;
    // The Auth emulator accepts unsigned tokens by design, and the app refuses emulator mode on
    // every Vercel deployment (emulator-guard.ts), so the unsigned case is judged on deployments.
    const tokens = ctx.emulator
      ? [forged, 'not-a-token', `${t}x`]
      : [forged, unsigned, 'not-a-token', `${t}x`];
    const results = [];
    for (const tok of tokens) {
      results.push((await ctx.call('GET', '/api/v1/imports', { token: tok })).status);
    }
    return {
      ok: results.every((s) => s === 401),
      detail: `${results.join(', ')}${ctx.emulator ? ' (unsigned token not tried on the emulator)' : ''}`,
    };
  });

  check(
    'IDOR-01',
    "A cannot change or delete B's transaction, holding or import (404, unchanged)",
    async () => {
      const tA = await ctx.A.token();
      const bTxns = await ctx.adminList(`users/${ctx.B.uid}/transactions`);
      const bImports = await ctx.adminList(`users/${ctx.B.uid}/imports`);
      const aInst = new Set(await ctx.adminList(`users/${ctx.A.uid}/instruments`));
      const bOnly = (await ctx.adminList(`users/${ctx.B.uid}/instruments`)).find(
        (i) => !aInst.has(i),
      );
      if (!bTxns[0] || !bImports[0] || !bOnly) return { ok: false, detail: 'B has no seed data' };
      const before = await ctx.adminCount(`users/${ctx.B.uid}/transactions`);
      const txn = encodeURIComponent(bTxns[0]);
      const inst = encodeURIComponent(bOnly);
      const imp = encodeURIComponent(bImports[0]);
      const attempts = [
        [
          'PATCH',
          `/api/v1/transactions/${txn}`,
          { type: 'BUY', tradeDate: '2025-01-02', qty: '1', price: '1', instrumentId: bOnly },
        ],
        ['DELETE', `/api/v1/transactions/${txn}`],
        ['DELETE', `/api/v1/holdings/${inst}`],
        ['PUT', `/api/v1/instruments/${inst}/price`, { price: '1', asOf: '2025-01-02' }],
        ['DELETE', `/api/v1/imports/${imp}`],
        ['POST', `/api/v1/imports/${imp}/confirm`, {}],
      ];
      const got = [];
      for (const [m, p, body] of attempts) {
        const r = await ctx.call(m, p, { token: tA, body });
        got.push(r.status);
      }
      const after = await ctx.adminCount(`users/${ctx.B.uid}/transactions`);
      const txnDoc = await ctx.adminRead(`users/${ctx.B.uid}/transactions/${bTxns[0]}`);
      const okStatus = got.every((s) => s === 404 || s === 409);
      return {
        ok: okStatus && after === before && txnDoc?.status !== 'void',
        detail: `${got.join(', ')}; B's transactions ${before} -> ${after}`,
      };
    },
  );

  check('RULES-01', "Firestore rules: A reads own data, never B's (403)", async () => {
    const tA = await ctx.A.token();
    const own = await ctx.fs('GET', `users/${ctx.A.uid}`, tA);
    const theirs = [
      await ctx.fs('GET', `users/${ctx.B.uid}`, tA),
      await ctx.fs('GET', `users/${ctx.B.uid}/book/current`, tA),
      await ctx.fs('GET', `userMeta/${ctx.B.uid}`, tA),
      await ctx.fs('LIST', `users/${ctx.B.uid}/transactions`, tA),
    ].map((r) => r.status);
    return {
      ok: own.status === 200 && theirs.every((s) => s === 403),
      detail: `own ${own.status}; B's ${theirs.join(', ')}`,
    };
  });

  check(
    'RULES-02',
    'Firestore rules: server-only fields and collections cannot be written or read',
    async () => {
      const tA = await ctx.A.token();
      const writes = [
        await ctx.fs(
          'PATCH',
          `users/${ctx.A.uid}`,
          tA,
          { fields: { isTestAccount: { booleanValue: false } } },
          'updateMask.fieldPaths=isTestAccount',
        ),
        await ctx.fs(
          'PATCH',
          `users/${ctx.A.uid}`,
          tA,
          { fields: { profile: { mapValue: { fields: { username: { stringValue: 'admin' } } } } } },
          'updateMask.fieldPaths=profile.username',
        ),
        await ctx.fs('PATCH', `users/${ctx.A.uid}/transactions/audit-probe`, tA, {
          fields: { status: { stringValue: 'active' } },
        }),
        await ctx.fs(
          'PATCH',
          `userMeta/${ctx.A.uid}`,
          tA,
          { fields: { readsToday: { integerValue: '0' } } },
          'updateMask.fieldPaths=readsToday',
        ),
      ].map((r) => r.status);
      const reads = [
        await ctx.fs('GET', 'usernames/ramesh.sugham', tA),
        await ctx.fs('LIST', 'authLimits', tA),
        await ctx.fs('LIST', 'metrics', tA),
      ].map((r) => r.status);
      const user = await ctx.adminRead(`users/${ctx.A.uid}`);
      return {
        ok:
          [...writes, ...reads].every((s) => s === 403) &&
          user?.isTestAccount === true &&
          user?.profile?.username !== 'admin',
        detail: `writes ${writes.join(', ')}; reads ${reads.join(', ')}`,
      };
    },
  );

  check('MASS-01', 'the profile API ignores or refuses fields a user must not set', async () => {
    const tA = await ctx.A.token();
    const before = await ctx.adminRead(`users/${ctx.A.uid}`);
    const r = await ctx.call('PATCH', '/api/v1/profile', {
      token: tA,
      body: {
        isTestAccount: false,
        persona: 'admin',
        role: 'admin',
        admin: true,
        sessionsValidAfter: 0,
      },
    });
    const after = await ctx.adminRead(`users/${ctx.A.uid}`);
    const same = ['isTestAccount', 'persona', 'sessionsValidAfter'].every(
      (k) => JSON.stringify(before?.[k]) === JSON.stringify(after?.[k]),
    );
    const claims = await ctx.claims(ctx.A.uid);
    return {
      ok: r.status < 500 && same && claims.admin !== true,
      detail: `status ${r.status}; server-only fields unchanged: ${same}`,
    };
  });

  check(
    'INPUT-01',
    'malformed, oversized and polluted JSON is refused without a server error',
    async () => {
      const tA = await ctx.A.token();
      const cases = [
        [
          'negative quantity',
          {
            body: {
              type: 'BUY',
              instrumentId: 'IN_EQUITY:ITC',
              tradeDate: '2025-01-02',
              qty: '-5',
              price: '1',
            },
          },
        ],
        [
          'future date',
          {
            body: {
              type: 'BUY',
              instrumentId: 'IN_EQUITY:ITC',
              tradeDate: '2999-01-01',
              qty: '1',
              price: '1',
            },
          },
        ],
        [
          'prototype pollution',
          {
            raw: '{"__proto__":{"admin":true},"constructor":{"prototype":{"admin":true}},"type":"BUY"}',
          },
        ],
        ['not JSON', { raw: '{"type":', headers: { 'Content-Type': 'application/json' } }],
        ['2 MB body', { raw: JSON.stringify({ note: 'x'.repeat(2 * 1024 * 1024) }) }],
        [
          'huge number',
          {
            body: {
              type: 'BUY',
              instrumentId: 'IN_EQUITY:ITC',
              tradeDate: '2025-01-02',
              qty: '1e309',
              price: '1',
            },
          },
        ],
      ];
      const got = [];
      for (const [name, o] of cases) {
        const r = await ctx.call('POST', '/api/v1/transactions', { token: tA, ...o });
        got.push(`${name} ${r.status}`);
        if (r.status < 400 || r.status >= 500) return { ok: false, detail: got.join('; ') };
      }
      return { ok: true, detail: got.join('; ') };
    },
  );

  check(
    'FILE-01',
    'malicious uploads are refused or made harmless, and the app stays up',
    async () => {
      const tB = await ctx.B.token();
      const got = [];
      let ok = true;
      for (const f of maliciousFiles()) {
        const form = new FormData();
        form.append('file', new Blob([f.bytes], { type: f.type }), f.name);
        const r = await ctx.call('POST', '/api/v1/imports', { token: tB, form });
        got.push(`${f.id} ${r.status} (${r.ms} ms)`);
        if (!f.expect.includes(r.status) || r.ms > 25_000) ok = false;
        if (f.forbidden?.test(r.text)) ok = false;
        if (f.draft && r.json?.rows) {
          const names = r.json.rows.map((x) => x.instrument?.name ?? x.name ?? '');
          if (names.some((n) => /^[=+\-@]/.test(n))) ok = false;
          got.push(`formula names: ${names.filter((n) => /^[=+\-@]/.test(n)).length}`);
        }
        if (r.json?.importId)
          await ctx.call('DELETE', `/api/v1/imports/${r.json.importId}`, { token: tB });
      }
      const health = await ctx.call('GET', '/api/health');
      if (health.status !== 200) ok = false;
      return { ok, detail: `${got.join('; ')}; health ${health.status}` };
    },
  );

  check('LIMIT-01', 'edits are rate limited per user (429 by the 31st in a minute)', async () => {
    const tA = await ctx.A.token();
    const book = await ctx.adminRead(`users/${ctx.A.uid}/book/current`);
    const h = Object.values(book?.holdings ?? {}).find((x) => x?.price?.price && Number(x.qty) > 0);
    if (!h) return { ok: false, detail: 'A has no priced holding' };
    // The price it already has, so the portfolio does not change.
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
    const body = { price: String(h.price.price), asOf: today };
    let first429 = 0;
    for (let i = 1; i <= 32 && !first429; i++) {
      const r = await ctx.call(
        'PUT',
        `/api/v1/instruments/${encodeURIComponent(h.instrumentId)}/price`,
        { token: tA, body },
      );
      if (r.status === 429) first429 = i;
      else if (r.status >= 400)
        return { ok: false, detail: `request ${i}: ${r.status} ${r.json?.error?.code ?? ''}` };
    }
    return {
      ok: first429 > 0 && first429 <= 31,
      detail: first429 ? `429 at request ${first429}` : 'never limited',
    };
  });

  check(
    'SESSION-01',
    '"Sign out of all devices" ends existing sessions at once (BUG-027)',
    async () => {
      const old = await ctx.B.token();
      const out = await ctx.call('DELETE', '/api/v1/auth/sessions', { token: old });
      const reuse = await ctx.call('GET', '/api/v1/imports', { token: old });
      await new Promise((r) => setTimeout(r, 1500));
      const fresh = await ctx.B.token(true);
      const again = await ctx.call('GET', '/api/v1/imports', { token: fresh });
      return {
        ok: out.status === 200 && reuse.status === 401 && again.status === 200,
        detail: `sign out ${out.status}; old token ${reuse.status}; new sign-in ${again.status}`,
      };
    },
  );

  check('ENUM-01', 'a wrong password says the same for a real and a made-up username', async () => {
    const wrong = `wrong-${randomBytes(9).toString('base64url')}-${Date.now()}`;
    const real = await ctx.call('POST', '/api/v1/auth/sign-in', {
      body: { username: 'ramesh.sugham', password: wrong },
    });
    const fake = await ctx.call('POST', '/api/v1/auth/sign-in', {
      body: { username: `nobody.${Date.now()}`, password: wrong },
    });
    const same =
      real.status === fake.status &&
      real.json?.error?.code === fake.json?.error?.code &&
      real.json?.error?.message === fake.json?.error?.message;
    return {
      ok: same && real.status >= 400 && real.status < 500,
      detail: `${real.status} ${real.json?.error?.code} / ${fake.status} ${fake.json?.error?.code}`,
    };
  });

  check('CRON-01', 'the daily job cannot be triggered without its secret', async () => {
    const none = await ctx.call('GET', '/api/cron/daily');
    const wrong = await ctx.call('GET', '/api/cron/daily', {
      headers: { Authorization: `Bearer ${'0'.repeat(64)}` },
    });
    return {
      ok: [401, 403, 503].includes(none.status) && [401, 403, 503].includes(wrong.status),
      detail: `${none.status}, ${wrong.status}`,
    };
  });

  check('HDR-01', 'pages and the API send the security headers; health leaks nothing', async () => {
    const page = await ctx.call('GET', '/');
    const api = await ctx.call('GET', '/api/health');
    const need = [
      'content-security-policy',
      'x-content-type-options',
      'x-frame-options',
      'referrer-policy',
      ...(ctx.https ? ['strict-transport-security'] : []),
    ];
    const missing = need.filter((h) => !page.headers.get(h));
    const csp = page.headers.get('content-security-policy') ?? '';
    const keys = Object.keys(api.json ?? {})
      .sort()
      .join(',');
    const leak = /stack|Error:|projectId|kosh-prod/i.test(api.text) && !ctx.emulator;
    // `next dev` needs 'unsafe-eval'; a production build must not have it.
    const evalOk = ctx.emulator || !csp.includes("'unsafe-eval'");
    return {
      ok: missing.length === 0 && evalOk && keys === 'firestore,status' && !leak,
      detail: `missing [${missing.join(', ')}]; unsafe-eval ${csp.includes("'unsafe-eval'") ? 'present' : 'absent'}; health keys ${keys}`,
    };
  });

  // The rate-limit check spends A's edits for the minute, so it runs last (and runs of the audit
  // should be a minute apart).
  return [
    ...checks.filter((c) => c.id !== 'LIMIT-01'),
    ...checks.filter((c) => c.id === 'LIMIT-01'),
  ];
}
