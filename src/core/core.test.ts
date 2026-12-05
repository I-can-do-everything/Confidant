import { describe, expect, it } from 'vitest';
import { MAX_CELL, analyzeFile, extractTransactions, parseAmount, parseCsv, parseDate, inferDateFormat } from './csv';
import { normalizeMerchant } from './merchant';
import { calibrate, Categorizer } from './classifier';
import evaluation from './evaluation.json';
import { features } from './merchant';
import { detectRecurring } from './recurring';
import { detectAnomalies } from './anomalies';
import { monthlySummary, suggestBudgets, budgetStatus, fullMonths } from './insights';
import { generateDemoCsv } from './demo';
import { buildTxns, csvText, mergeTxns, recategorize, toCsv } from './pipeline';
import { MAX_DESCRIPTION, isoToDay, minMax, type Txn } from './types';
import { BACKUP_LIMITS, decryptBackup, encryptBackup, passphraseStrength } from './backup';
import { CATEGORY_MAP, isCategory } from './categories';
import { parseQuery, tokenize } from './search';

const END = isoToDay('2025-10-31');

function load(text: string) {
  const f = analyzeFile(text);
  return extractTransactions(f.rows, f.mapping);
}

describe('csv importer', () => {
  it('parses amounts in many formats', () => {
    expect(parseAmount('$1,234.56')).toBe(1234.56);
    expect(parseAmount('(45.00)')).toBe(-45);
    expect(parseAmount('45.00-')).toBe(-45);
    expect(parseAmount('12.50 DR')).toBe(-12.5);
    expect(parseAmount('12.50 CR')).toBe(12.5);
    expect(parseAmount('1.234,56', ',')).toBe(1234.56);
    expect(parseAmount('-€ 9,99', ',')).toBe(-9.99);
    expect(parseAmount('')).toBeNull();
  });

  it('parses and infers date formats', () => {
    expect(parseDate('2025-03-04', 'YMD')).toBe(isoToDay('2025-03-04'));
    expect(parseDate('03/04/2025', 'MDY')).toBe(isoToDay('2025-03-04'));
    expect(parseDate('04/03/2025', 'DMY')).toBe(isoToDay('2025-03-04'));
    expect(parseDate('4 Mar 2025', 'TEXT')).toBe(isoToDay('2025-03-04'));
    expect(inferDateFormat(['13/02/2025', '01/03/2025']).format).toBe('DMY');
    expect(inferDateFormat(['02/13/2025', '03/01/2025']).format).toBe('MDY');
    // ambiguous values: dotted dates are European
    expect(inferDateFormat(['01.09.2025', '02.09.2025', '05.09.2025']).format).toBe('DMY');
    // ambiguous values: the reading with day-sized steps wins
    expect(inferDateFormat(['01/09/2025', '02/09/2025', '03/09/2025', '07/09/2025']).format).toBe('DMY');
    expect(inferDateFormat(['09/01/2025', '09/02/2025', '09/03/2025', '09/07/2025']).format).toBe('MDY');
  });

  it('handles a signed-amount US export', () => {
    const { txns } = load('Date,Description,Amount\n01/15/2025,STARBUCKS #123,-5.25\n01/16/2025,PAYROLL ACME,2000.00\n');
    expect(txns).toHaveLength(2);
    expect(txns[0].amount).toBe(-5.25);
    expect(txns[1].amount).toBe(2000);
  });

  it('handles preamble rows, semicolons, EU numbers and debit/credit columns', () => {
    const text = [
      'Account statement;;;',
      'IBAN DE00 1234;;;',
      'Buchungstag;Beschreibung;Debit;Credit',
      '15.01.2025;REWE Markt;23,40;',
      '16.01.2025;Gehalt;;3.100,00',
    ].join('\n');
    const f = analyzeFile(text);
    expect(f.delimiter).toBe(';');
    expect(f.mapping.headerRow).toBe(2);
    const { txns } = extractTransactions(f.rows, f.mapping);
    expect(txns.map((t) => t.amount)).toEqual([-23.4, 3100]);
  });

  it('flips card statements where purchases are positive', () => {
    const rows = ['Transaction Date,Description,Amount'];
    for (let i = 1; i <= 9; i++) rows.push(`2025-02-0${i},SHOP ${i},${10 + i}.00`);
    rows.push('2025-02-10,PAYMENT THANK YOU,-200.00');
    const f = analyzeFile(rows.join('\n'));
    expect(f.mapping.flipSign).toBe(true);
    const { txns } = extractTransactions(f.rows, f.mapping);
    expect(txns[0].amount).toBe(-11);
    expect(txns[txns.length - 1].amount).toBe(200);
  });

  it('respects a type column', () => {
    const { txns } = load('Date,Description,Amount,Type\n2025-01-01,Coffee,4.50,DEBIT\n2025-01-02,Refund,4.50,CREDIT\n2025-01-03,Cash deposit,100,DEPOSIT\n');
    expect(txns.map((t) => t.amount)).toEqual([-4.5, 4.5, 100]);
  });
});

describe('merchant normalization', () => {
  it('strips processor noise', () => {
    expect(normalizeMerchant('POS DEBIT 0412 SQ *BLUE BOTTLE COFFEE #123 OAKLAND CA')).toBe('BLUE BOTTLE COFFEE');
    expect(normalizeMerchant('NETFLIX.COM 866-579-7172 CA')).toBe('NETFLIX');
    expect(normalizeMerchant('AMZN Mktp US*2K4L83JX2 Amzn.com/bill WA')).toBe('AMAZON');
    expect(normalizeMerchant('TST* ZACHARYS PIZZA OAKLAND CA')).toBe('ZACHARYS PIZZA OAKLAND');
    expect(normalizeMerchant('SHELL OIL 57444170900 OAKLAND CA')).toBe('SHELL');
    expect(normalizeMerchant('PURCHASE AUTHORIZED ON 07/19 APPLE STORE R788')).toBe('APPLE STORE');
    expect(normalizeMerchant('CARD PURCHASE 08/03 CANVA* QEZ437QU CARD 8919')).toBe('CANVA');
    expect(normalizeMerchant('CANVA* DDPAZXFZ')).toBe('CANVA');
    expect(normalizeMerchant('PAYPAL *ETSY BBCQXLDY')).toBe('ETSY');
  });
  it('maps variants of one merchant to the same key', () => {
    const a = normalizeMerchant('WHOLE FOODS MKT #10234 OAKLAND CA');
    const b = normalizeMerchant('POS DEBIT 03/14 WHOLEFOODS #10 BERKELEY CA');
    expect(a).toBe(b);
  });
});

describe('categorizer', () => {
  const model = new Categorizer();
  it('categorizes unseen merchant strings sensibly', () => {
    const cases: [string, number, string][] = [
      ['SQ *MOUNTAIN VIEW COFFEE ROASTERS', -5.5, 'dining'],
      ['RIVERSIDE PHARMACY #22', -18, 'health'],
      ['METRO GAS STATION FUEL', -45, 'transport'],
      ['ACME CORP PAYROLL DIRECT DEP', 2500, 'income'],
      ['SUNSET SUSHI BAR', -48, 'dining'],
      ['CITY ELECTRIC UTILITY', -88, 'utilities'],
      ['MONTHLY MAINTENANCE FEE', -12, 'fees'],
      ['ATM WITHDRAWAL 123 MAIN ST', -60, 'cash'],
    ];
    for (const [d, a, c] of cases) expect(model.predict(d, a).category, d).toBe(c);
  });
  it('learns from a correction', () => {
    const merchant = normalizeMerchant('ZORBLAX LLC');
    const before = new Categorizer().predict('ZORBLAX LLC', -30, merchant);
    const after = new Categorizer([{ merchant, category: 'education' }]).predict('ZORBLAX LLC', -30, merchant);
    expect(after.category).toBe('education');
    expect(after.source).toBe('rule');
    expect(before.source).toBe('model');
  });
  it('ships a measured accuracy well above chance (npm run eval)', () => {
    expect(evaluation.testRows).toBeGreaterThan(200);
    expect(evaluation.unseen.accuracy).toBeGreaterThan(evaluation.unseen.baseline);
    // The honest floor is not 5% (guessing) but always answering the most common category.
    expect(evaluation.unseen.accuracy).toBeGreaterThan(evaluation.majority * 2);
    expect(evaluation.bankFormat.accuracy).toBeLessThan(evaluation.unseen.accuracy);
    expect(evaluation.unseen.ci[0]).toBeLessThan(evaluation.unseen.accuracy);
  });
  it('gives calibrated confidences between 0 and 1 that keep their order', () => {
    expect(calibrate(0.9, { a: 0.6, b: -0.2 })).toBeLessThan(0.9);
    expect(calibrate(0.95, { a: 0.6, b: -0.2 })).toBeGreaterThan(calibrate(0.5, { a: 0.6, b: -0.2 }));
    const p = model.predict('SOMETHING NEW 123', -20);
    expect(p.confidence).toBeGreaterThan(0);
    expect(p.confidence).toBeLessThan(1);
  });
  it('uses money direction: money in is not filed as groceries', () => {
    expect(['income', 'transfer']).toContain(model.predict('ACME CORP DEPOSIT', 1200).category);
    expect(model.predict('PAYROLL ACME', -50).category).not.toBe('income');
  });
  it('drops bank wrappers and numbers from the features', () => {
    const f = features('PURCHASE AUTHORIZED ON 07/19 BLUE BOTTLE 1234', 'BLUE BOTTLE', -6).map(([k]) => k);
    expect(f).toContain('w:blue');
    expect(f).not.toContain('w:authorized');
    expect(f.some((k) => /\d/.test(k) && k.startsWith('w:'))).toBe(false);
    expect(features('X', 'X', null).some(([k]) => k.startsWith('sign:'))).toBe(false);
  });
});

describe('demo dataset end to end', () => {
  const csv = generateDemoCsv(END);
  const { txns: raw, skipped } = load(csv);
  const model = new Categorizer();
  const txns = buildTxns(raw, model);

  it('imports cleanly', () => {
    expect(skipped).toBe(0);
    expect(raw.length).toBeGreaterThan(400);
    expect(Math.max(...raw.map((t) => t.date))).toBeLessThanOrEqual(END);
  });

  it('categorizes most demo transactions correctly', () => {
    const expectCat = (re: RegExp, cat: string) => {
      const hits = txns.filter((t) => re.test(t.description));
      expect(hits.length, String(re)).toBeGreaterThan(0);
      const ok = hits.filter((t) => t.category === cat).length / hits.length;
      expect(ok, `${re} -> ${cat}: ${hits.map((h) => h.category).join(',')}`).toBeGreaterThan(0.9);
    };
    expectCat(/NORTHWIND/, 'income');
    expectCat(/MAPLE COURT/, 'housing');
    expectCat(/WHOLE FOODS|TRADER JOE|SAFEWAY/, 'groceries');
    expectCat(/NETFLIX|SPOTIFY|HULU/, 'subscriptions');
    expectCat(/SHELL|CHEVRON/, 'transport');
    expectCat(/STARBUCKS|BLUE BOTTLE/, 'dining');
    expectCat(/GEICO/, 'insurance');
    expectCat(/COMCAST|T-MOBILE/, 'utilities');
    expectCat(/ATM WITHDRAWAL/, 'cash');
  });

  it('finds subscriptions, the price increase and the cancelled one', () => {
    const rec = detectRecurring(txns, END);
    const by = (m: string) => rec.find((r) => r.merchant === m);
    expect(by('NETFLIX')?.cadence).toBe('monthly');
    expect(by('NETFLIX')?.priceChange?.to).toBeCloseTo(17.99);
    expect(by('SPOTIFY')?.status).toBe('active');
    expect(by('HULU')?.status).toBe('stopped');
    const pay = rec.find((r) => r.direction === 'in' && r.cadence === 'biweekly');
    expect(pay).toBeTruthy();
    // irregular shopping is not recurring
    expect(by('AMAZON')).toBeUndefined();
  });

  it('flags the planted anomalies', () => {
    const rec = detectRecurring(txns, END);
    const an = detectAnomalies(txns, rec);
    const kinds = new Set(an.map((a) => a.kind));
    expect(kinds.has('duplicate')).toBe(true);
    expect(kinds.has('fee')).toBe(true);
    expect(kinds.has('price-increase')).toBe(true);
    expect(an.some((a) => a.amount === -486.4)).toBe(true);
    expect(an.some((a) => a.amount === -1299.99)).toBe(true);
    // not a flood of false alarms
    expect(an.length).toBeLessThan(25);
  });

  it('summarizes months and budgets', () => {
    const months = monthlySummary(txns);
    expect(months.length).toBe(12);
    for (const m of months) {
      expect(m.income).toBeGreaterThan(5000);
      expect(m.spending).toBeGreaterThan(2000);
    }
    const full = fullMonths(months, txns);
    const budgets = suggestBudgets(full);
    expect(budgets.groceries).toBeGreaterThan(200);
    const st = budgetStatus(txns, budgets, months[months.length - 1].month, full);
    expect(st.length).toBeGreaterThan(3);
  });

  it('re-importing the same file adds nothing', () => {
    const again = buildTxns(raw, model);
    const merged = mergeTxns(txns, again);
    expect(merged.added).toBe(0);
    expect(merged.duplicates).toBe(txns.length);
  });

  it('keeps user edits when recategorizing and exports CSV', () => {
    const edited: Txn[] = txns.map((t, i) => (i === 0 ? { ...t, category: 'gifts', source: 'user' } : t));
    const re = recategorize(edited, new Categorizer());
    expect(re[0].category).toBe('gifts');
    const out = toCsv(re.slice(0, 3), (c) => c);
    expect(out.split('\n')[0]).toBe('date,description,merchant,amount,currency,category,confidence,source');
    expect(out.split('\n')).toHaveLength(5);
  });
});

describe('ofx import', () => {
  const sgml = `OFXHEADER:100
DATA:OFXSGML
VERSION:102
ENCODING:USASCII

<OFX>
<SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>20260302120000</SONRS></SIGNONMSGSRSV1>
<CREDITCARDMSGSRSV1><CCSTMTTRNRS><CCSTMTRS>
<CURDEF>USD
<CCACCTFROM><ACCTID>4111222233334444</CCACCTFROM>
<BANKTRANLIST>
<DTSTART>20260201<DTEND>20260228
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260203120000.000[-5:EST]
<TRNAMT>-42.17
<FITID>2026020301
<NAME>WHOLEFDS MKT #10234
<MEMO>WHOLEFDS MKT #10234 OAKLAND CA
</STMTTRN>
<STMTTRN>
<TRNTYPE>CREDIT
<DTPOSTED>20260210
<TRNAMT>15.00
<FITID>2026021001
<NAME>REFUND AT&amp;T
</STMTTRN>
<STMTTRN>
<TRNTYPE>DEBIT
<DTPOSTED>20260214
<TRNAMT>-1,234.50
<FITID>2026021401
<NAME>DELTA AIR
<MEMO>TICKET 0062345
</STMTTRN>
</BANKTRANLIST>
</CCSTMTRS></CCSTMTTRNRS></CREDITCARDMSGSRSV1>
</OFX>`;

  it('reads SGML (OFX 1.x) card statements', () => {
    const f = analyzeFile(sgml);
    expect(f.delimiter).toBe('ofx');
    expect(f.notes.join(' ')).toMatch(/Credit card statement.*3 transactions/);
    expect(f.notes.join(' ')).toMatch(/ending 4444, currency USD/);
    const { txns } = extractTransactions(f.rows, f.mapping);
    expect(txns.map((t) => [t.date, t.amount])).toEqual([
      [isoToDay('2026-02-03'), -42.17],
      [isoToDay('2026-02-10'), 15],
      [isoToDay('2026-02-14'), -1234.5],
    ]);
    expect(txns[0].description).toBe('WHOLEFDS MKT #10234 OAKLAND CA');
    expect(txns[1].description).toBe('REFUND AT&T');
    expect(txns[2].description).toBe('DELTA AIR TICKET 0062345');
  });

  it('reads XML (OFX 2.x) bank statements', () => {
    const xml = `<?xml version="1.0" encoding="UTF-8"?><?OFX OFXHEADER="200" VERSION="211"?>
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS><CURDEF>EUR</CURDEF><BANKACCTFROM><ACCTID>DE89370400440532013000</ACCTID></BANKACCTFROM>
<BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT</TRNTYPE><DTPOSTED>20260305</DTPOSTED><TRNAMT>-9,99</TRNAMT><NAME>SPOTIFY</NAME></STMTTRN>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20260301</DTPOSTED><TRNAMT>2500.00</TRNAMT><NAME>ACME GMBH GEHALT</NAME></STMTTRN></BANKTRANLIST>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    const f = analyzeFile(xml);
    expect(f.notes[0]).toMatch(/^Bank statement/);
    const { txns } = extractTransactions(f.rows, f.mapping);
    expect(txns.map((t) => [t.description, t.amount])).toEqual([
      ['ACME GMBH GEHALT', 2500],
      ['SPOTIFY', -9.99],
    ]);
  });

  it('rejects an OFX file without transactions', () => {
    expect(() => analyzeFile('OFXHEADER:100\n<OFX><BANKTRANLIST></BANKTRANLIST></OFX>')).toThrow(/no transactions/);
  });
});

describe('encrypted backup', () => {
  const payload = { version: 1, txns: [{ id: 'a1', date: 20500, description: 'CAFÉ ÉTOILE', amount: -4.5, category: 'dining' }], note: 'ünïcödé ✓' };
  const pass = 'correct horse battery staple';

  it('round-trips through AES-GCM with a passphrase', async () => {
    const file = await encryptBackup(payload, pass, { iterations: 2000, now: new Date('2026-08-01T00:00:00Z') });
    const env = JSON.parse(file);
    expect(env.format).toBe('confidant-backup');
    expect(env.kdf.iterations).toBe(2000);
    expect(file).not.toContain('CAF');
    const out = await decryptBackup(file, pass);
    expect(out.payload).toEqual(payload);
    expect(out.created).toBe('2026-08-01T00:00:00.000Z');
  });

  it('uses a fresh salt and IV every time', async () => {
    const [a, b] = await Promise.all([encryptBackup(payload, pass, { iterations: 2000 }), encryptBackup(payload, pass, { iterations: 2000 })]);
    expect(JSON.parse(a).kdf.salt).not.toBe(JSON.parse(b).kdf.salt);
    expect(JSON.parse(a).data).not.toBe(JSON.parse(b).data);
  });

  it('rejects a wrong passphrase, tampering and other files', async () => {
    const file = await encryptBackup(payload, pass, { iterations: 2000 });
    await expect(decryptBackup(file, 'correct horse battery stapler')).rejects.toThrow(/Wrong passphrase/);
    const env = JSON.parse(file);
    const bytes = atob(env.data);
    env.data = btoa(bytes.slice(0, 20) + String.fromCharCode(bytes.charCodeAt(20) ^ 1) + bytes.slice(21));
    await expect(decryptBackup(JSON.stringify(env), pass)).rejects.toThrow(/changed or damaged/);
    await expect(decryptBackup('date,amount\n', pass)).rejects.toThrow(/not a Confidant backup/);
    await expect(encryptBackup(payload, 'short')).rejects.toThrow(/at least 10/);
  });

  it('rates passphrase strength', () => {
    expect(passphraseStrength('hunter2')).toBe(0);
    expect(passphraseStrength('sunflowers')).toBe(1);
    expect(passphraseStrength('Sunfl0wers!')).toBe(2);
    expect(passphraseStrength(pass)).toBe(3);
  });
});

describe('transaction search', () => {
  const tx = (date: string, description: string, amount: number, category: string, account = 'Checking'): Txn => ({
    id: description + date,
    date: isoToDay(date),
    description,
    amount,
    merchant: description.toUpperCase(),
    category,
    confidence: 1,
    source: 'rule',
    account,
  });
  const txns = [
    tx('2026-03-02', 'Blue Bottle Coffee', -6.5, 'dining'),
    tx('2026-03-09', 'Whole Foods Market', -142.3, 'groceries', 'Visa card'),
    tx('2026-04-01', 'Amazon Mktplace', -59.99, 'shopping', 'Visa card'),
    tx('2026-04-15', 'ACME Payroll', 3200, 'income'),
    tx('2025-12-24', 'Amazon Mktplace', -220, 'shopping'),
  ];
  const find = (q: string) => txns.filter(parseQuery(q).match).map((t) => t.description + ' ' + t.date);
  const names = (q: string) => txns.filter(parseQuery(q).match).map((t) => t.description);

  it('keeps plain word search working', () => {
    expect(names('coffee')).toEqual(['Blue Bottle Coffee']);
    expect(names('amazon visa')).toEqual(['Amazon Mktplace']);
    expect(parseQuery('coffee').advanced).toBe(false);
  });

  it('filters by amount, category, account and period', () => {
    expect(names('>100')).toEqual(['Whole Foods Market', 'ACME Payroll', 'Amazon Mktplace']);
    expect(names('50..150')).toEqual(['Whole Foods Market', 'Amazon Mktplace']);
    expect(names('=59.99')).toEqual(['Amazon Mktplace']);
    expect(names('cat:coffee')).toEqual(['Blue Bottle Coffee']);
    expect(names('cat:shopping <100')).toEqual(['Amazon Mktplace']);
    expect(names('acct:visa')).toEqual(['Whole Foods Market', 'Amazon Mktplace']);
    expect(names('2026-03')).toEqual(['Blue Bottle Coffee', 'Whole Foods Market']);
    expect(find('amazon 2025')).toEqual([`Amazon Mktplace ${isoToDay('2025-12-24')}`]);
    expect(names('after:2026-03-31')).toEqual(['Amazon Mktplace', 'ACME Payroll']);
    expect(names('before:2026')).toEqual(['Amazon Mktplace']);
  });

  it('supports phrases, exclusion and readable labels', () => {
    expect(tokenize('"whole foods" -amazon acct:"visa card"')).toEqual(['"whole foods"', '-amazon', 'acct:"visa card"']);
    expect(names('"whole foods"')).toEqual(['Whole Foods Market']);
    expect(names('-amazon -payroll')).toEqual(['Blue Bottle Coffee', 'Whole Foods Market']);
    expect(names('acct:"visa card" -cat:groceries')).toEqual(['Amazon Mktplace']);
    expect(parseQuery('>=100 cat:dining -amazon').labels).toEqual(['amount ≥ $100', 'Dining & coffee', 'not “amazon”']);
    expect(names('foo:bar')).toEqual([]);
  });
});

describe('red-team regressions', () => {
  const txn = (over: Partial<Txn> = {}): Txn => ({ id: 'x', date: isoToDay('2026-01-03'), description: 'COFFEE', amount: -4.5, merchant: 'COFFEE', category: 'dining', confidence: 0.9, source: 'model', ...over });

  it('neutralises spreadsheet formulas in exported CSV cells', () => {
    for (const bad of ['=1+1', '+1', '-1+1', '@SUM(1)', '\t=1', '\r=1']) {
      const line = toCsv([txn({ description: bad, merchant: bad })], (c) => c).split('\n')[1];
      const cells = parseCsvLine(line);
      expect(cells[1], JSON.stringify(bad)).toBe(`'${bad}`);
      expect(cells[2]).toBe(`'${bad}`);
    }
    // a carriage return inside a cell stays inside the quoted cell
    expect(toCsv([txn({ description: 'a\rb' })], (c) => c).split('\n')).toHaveLength(3);
    // ordinary text and numbers are untouched apart from quoting
    const line = toCsv([txn({ description: 'Say "hi", ok', amount: -12.5 })], (c) => c).split('\n')[1];
    expect(line).toBe('2026-01-03,"Say ""hi"", ok","COFFEE",-12.50,,"dining",0.900,model');
    expect(csvText('-')).toBe(`"'-"`);
  });

  it('keeps merchant and date parsing linear on hostile input', () => {
    for (const tok of ['AMC ', 'AMZN ', 'GOOGLE ']) {
      const t0 = performance.now();
      normalizeMerchant(tok.repeat(40_000));
      expect(performance.now() - t0, tok).toBeLessThan(200);
    }
    const t0 = performance.now();
    parseDate('1' + ' '.repeat(40_000) + 'x', 'YMD');
    parseDate('2026-01-03' + ' 1'.repeat(20_000) + 'x', 'TEXT');
    expect(performance.now() - t0).toBeLessThan(100);
    // times after the date are still ignored
    expect(parseDate('2026-01-03 12:30:00', 'YMD')).toBe(isoToDay('2026-01-03'));
    expect(parseDate('4 Mar 2025 09:15', 'TEXT')).toBe(isoToDay('2025-03-04'));
    // bounded alias patterns still match the real descriptors
    expect(normalizeMerchant('AMC ONLINE 1234')).toBe('AMC THEATRES');
    expect(normalizeMerchant('AMZN PRIME*2K4L8 WA')).toBe('AMAZON PRIME');
    expect(normalizeMerchant('GOOGLE *YOUTUBE PREMIUM')).toBe('GOOGLE SERVICES');
  });

  it('caps description and cell length on import', () => {
    const long = 'AMC AMZN GOOGLE '.repeat(5000);
    const { txns } = load(`Date,Description,Amount\n2026-01-03,${long},-5\n2026-01-04,SHOP,-6\n`);
    expect(txns[0].description.length).toBeLessThanOrEqual(MAX_DESCRIPTION);
    expect(parseCsv('"' + 'a'.repeat(MAX_CELL * 3) + '",1\n')[0][0].length).toBe(MAX_CELL);
  });

  it('reads European headers and prefers day-first dates for European files', () => {
    const f = analyzeFile('Datum;Omschrijving;Bedrag\n01-03-2026;ALBERT HEIJN;-12,50\n02-03-2026;SALARIS;2.500,00\n');
    expect(f.mapping.headerRow).toBe(0);
    expect(f.headers).toEqual(['Datum', 'Omschrijving', 'Bedrag']);
    expect(f.mapping.dateFormat).toBe('DMY');
    expect(f.notes.join(' ')).toMatch(/day-first/);
    const { txns, skipped } = extractTransactions(f.rows, f.mapping);
    expect(skipped).toBe(0);
    expect(txns.map((t) => [t.date, t.amount])).toEqual([
      [isoToDay('2026-03-01'), -12.5],
      [isoToDay('2026-03-02'), 2500],
    ]);
    // the same values in a US-style file still default to month-first, with the note
    const us = analyzeFile('Date,Description,Amount\n01/03/2026,A,-1\n01/04/2026,B,-2\n');
    expect(us.mapping.dateFormat).toBe('MDY');
    expect(us.notes.join(' ')).toMatch(/month-first/);
    expect(inferDateFormat(['01/03/2026', '02/03/2026'], 'DMY').format).toBe('DMY');
  });

  it('explains empty files and unreadable OFX files', () => {
    expect(() => analyzeFile('')).toThrow(/This file is empty/);
    expect(() => analyzeFile('Date,Description,Amount\n')).toThrow(/only one row/);
    expect(() => analyzeFile('OFXHEADER:100\n<OFX><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<NAME>X</STMTTRN></BANKTRANLIST></OFX>')).toThrow(/none of them has a readable date and amount/);
  });

  it('handles very large transaction lists without overflowing the stack', () => {
    const n = 160_000;
    const big: Txn[] = Array.from({ length: n }, (_, i) => txn({ id: String(i), date: isoToDay('2024-01-01') + (i % 700), amount: -((i % 50) + 1) }));
    expect(minMax(big.map((t) => t.date))).toEqual({ min: isoToDay('2024-01-01'), max: isoToDay('2024-01-01') + 699 });
    const months = monthlySummary(big);
    expect(fullMonths(months, big).length).toBeGreaterThan(10);
    expect(budgetStatus(big, { dining: 100 }, months[months.length - 1].month, months)).toHaveLength(1);
    expect(detectRecurring(big.slice(0, 1000)).length).toBeGreaterThanOrEqual(0);
  });

  it('keeps unusual-charge detection fast for frequent merchants', () => {
    const txns: Txn[] = Array.from({ length: 20_000 }, (_, i) => txn({ id: String(i), date: isoToDay('2023-01-01') + Math.floor(i / 20), merchant: `M${i % 5}`, amount: -(10 + (i % 7)) }));
    const t0 = performance.now();
    detectAnomalies(txns);
    expect(performance.now() - t0).toBeLessThan(1500);
    // a spike against the recent median is still caught
    const spiky = [...txns.slice(0, 200), txn({ id: 'spike', date: isoToDay('2023-01-01') + 30, merchant: 'M0', amount: -400 })];
    expect(detectAnomalies(spiky).some((a) => a.txnId === 'spike' && a.kind === 'merchant-spike')).toBe(true);
  });

  it('looks up categories without falling through to Object.prototype', () => {
    expect(CATEGORY_MAP['constructor']).toBeUndefined();
    expect(CATEGORY_MAP['toString']).toBeUndefined();
    expect(isCategory('dining')).toBe(true);
    expect(isCategory('constructor')).toBe(false);
  });
});

describe('backup resource limits', () => {
  const pass = 'correct horse battery staple';
  const payload = { version: 1, txns: [] };

  it('refuses iteration counts and key material outside sane bounds before deriving a key', async () => {
    const file = JSON.parse(await encryptBackup(payload, pass, { iterations: 2000 }));
    for (const iterations of [4294967295, 2_000_001, 0, -1, 1.5, '600000']) {
      const t0 = performance.now();
      await expect(decryptBackup(JSON.stringify({ ...file, kdf: { ...file.kdf, iterations } }), pass)).rejects.toThrow(/could not be read/);
      expect(performance.now() - t0).toBeLessThan(500);
    }
    await expect(decryptBackup(JSON.stringify({ ...file, kdf: { ...file.kdf, salt: btoa('short') } }), pass)).rejects.toThrow(/could not be read/);
    await expect(decryptBackup(JSON.stringify({ ...file, cipher: { ...file.cipher, iv: 42 } }), pass)).rejects.toThrow(/could not be read/);
    await expect(decryptBackup(JSON.stringify({ ...file, data: '%%%' }), pass)).rejects.toThrow(/could not be read/);
  });

  it('stops decompressing a backup that inflates past the limit', async () => {
    const saved = BACKUP_LIMITS.maxPlainBytes;
    const file = await encryptBackup({ version: 1, pad: ' '.repeat(50_000) }, pass, { iterations: 2000 });
    BACKUP_LIMITS.maxPlainBytes = 10_000;
    try {
      await expect(decryptBackup(file, pass)).rejects.toThrow(/far larger/);
    } finally {
      BACKUP_LIMITS.maxPlainBytes = saved;
    }
    expect((await decryptBackup<{ pad: string }>(file, pass)).payload.pad).toHaveLength(50_000);
  });
});

/** Minimal RFC 4180 reader for checking exported lines. */
function parseCsvLine(line: string): string[] {
  return parseCsv(line, ',')[0];
}
