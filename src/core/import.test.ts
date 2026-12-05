import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeFile, extractTransactions } from './csv';
import { mt940Description } from './formats';
import { isoToDay } from './types';

const DIR = new URL('./fixtures/statements/', import.meta.url);
const truth = JSON.parse(readFileSync(new URL('truth.json', DIR), 'utf8')) as Record<string, { bank: string; currency: string; statesCurrency: boolean; transactions: { date: number; description: string; amount: number }[] }>;
const read = (text: string) => {
  const f = analyzeFile(text);
  return { f, ...extractTransactions(f.rows, f.mapping, f.currency) };
};

describe('statement corpus: every bank file reads correctly with no manual mapping', () => {
  for (const [file, t] of Object.entries(truth))
    it(`${t.bank} (${file})`, () => {
      const { txns } = read(readFileSync(new URL(file, DIR), 'utf8'));
      const key = (x: { date: number; amount: number }) => `${x.date}|${x.amount.toFixed(2)}`;
      expect(txns.map(key).sort()).toEqual(t.transactions.map(key).sort());
      const byKey = new Map(txns.map((x) => [key(x), x.description.toUpperCase()]));
      for (const w of t.transactions) expect(byKey.get(key(w))).toContain(w.description.toUpperCase());
      if (t.statesCurrency) expect(txns.every((x) => x.currency === t.currency)).toBe(true);
    });
});

describe('CAMT.053', () => {
  const doc = (entries: string, ns = 'camt.053.001.02') =>
    `<?xml version="1.0"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:${ns}"><BkToCstmrStmt><Stmt><Acct><Id><IBAN>DE00</IBAN></Id><Ccy>EUR</Ccy></Acct>${entries}</Stmt></BkToCstmrStmt></Document>`;
  const ntry = (amt: string, dir: string, extra = '', sts = '<Sts>BOOK</Sts>', ccy = 'EUR') => `<Ntry><Amt Ccy="${ccy}">${amt}</Amt><CdtDbtInd>${dir}</CdtDbtInd>${sts}<BookgDt><Dt>2025-03-04</Dt></BookgDt><ValDt><Dt>2025-03-05</Dt></ValDt>${extra}</Ntry>`;

  it('signs entries by CdtDbtInd, names the counterparty and keeps each amount in its own currency', () => {
    const { txns, f } = read(
      doc(
        ntry('12.50', 'DBIT', '<NtryDtls><TxDtls><RltdPties><Dbtr><Nm>Me</Nm></Dbtr><Cdtr><Nm>Stadtwerke &amp; Co</Nm></Cdtr></RltdPties><RmtInf><Ustrd>Abschlag</Ustrd></RmtInf></TxDtls></NtryDtls>') +
          ntry('2000.00', 'CRDT', '<NtryDtls><TxDtls><RltdPties><Dbtr><Nm>Employer GmbH</Nm></Dbtr></RltdPties></TxDtls></NtryDtls>') +
          ntry('30.00', 'DBIT', '<AddtlNtryInf>CARD 1234 LONDON SHOP</AddtlNtryInf>', '<Sts>BOOK</Sts>', 'GBP'),
      ),
    );
    expect(f.delimiter).toBe('camt');
    expect(txns.map((t) => [t.description, t.amount, t.currency, t.date])).toEqual([
      ['Stadtwerke & Co', -12.5, 'EUR', isoToDay('2025-03-04')],
      ['Employer GmbH', 2000, 'EUR', isoToDay('2025-03-04')],
      ['CARD 1234 LONDON SHOP', -30, 'GBP', isoToDay('2025-03-04')],
    ]);
  });

  it('reads prefixed namespaces and version 8 status codes, and leaves out pending entries', () => {
    const xml = doc(ntry('5.00', 'DBIT', '<AddtlNtryInf>A</AddtlNtryInf>', '<Sts><Cd>BOOK</Cd></Sts>') + ntry('7.00', 'DBIT', '<AddtlNtryInf>B</AddtlNtryInf>', '<Sts><Cd>PDNG</Cd></Sts>'), 'camt.052.001.08')
      .replace(/<(\/?)(?!\?)/g, '<$1ns:')
      .replace('xmlns=', 'xmlns:ns=');
    const { txns, f } = read(xml);
    expect(txns.map((t) => t.description)).toEqual(['A']);
    expect(f.notes.join(' ')).toMatch(/1 pending entry was left out/);
  });
});

describe('MT940', () => {
  const file = (body: string) => `:20:STMT\r\n:25:12345678/0001\r\n:28C:1\r\n:60F:C250301EUR100,00\r\n${body}:62F:C250331EUR50,00\r\n-\r\n`;

  it('reads :61: amounts, reversals and booking dates across a year end', () => {
    const { txns } = read(file(':61:2501021231D10,00NMSCNONREF\r\n:86:Year end\r\n:61:250303C5,50NTRFNONREF\r\n:86:In\r\n:61:250304RC2,00NMSCNONREF\r\n:86:Reversed credit\r\n'));
    expect(txns.map((t) => [t.date, t.amount, t.description, t.currency])).toEqual([
      [isoToDay('2024-12-31'), -10, 'Year end', 'EUR'],
      [isoToDay('2025-03-03'), 5.5, 'In', 'EUR'],
      [isoToDay('2025-03-04'), -2, 'Reversed credit', 'EUR'],
    ]);
  });

  it('takes the name, else the SEPA purpose, from structured :86: fields', () => {
    expect(mt940Description('166?00GUTSCHRIFT?20EREF+123?21SVWZ+Miete Maerz?30DEUTDEFF?32Max ?33Mustermann')).toBe('Max Mustermann');
    expect(mt940Description('005?00KARTENZAHLUNG?20EREF+1?21SVWZ+Bakery Example 2025?22-03-01')).toBe('Bakery Example 2025-03-01');
    expect(mt940Description('/TRTP/SEPA OVERBOEKING/IBAN/NL00/BIC/X/NAME/Voorbeeld BV/REMI/Factuur 12/EREF/NOTPROVIDED')).toBe('Voorbeeld BV');
    expect(mt940Description('/TRTP/SEPA/REMI/Only a note/EREF/X')).toBe('Only a note');
  });

  it('accepts the SWIFT envelope', () => {
    const { txns } = read(`{1:F01BANKDEFFAXXX0000000000}{2:I940BANKDEFFXXXXN}{4:\r\n${file(':61:250305D1,00NMSCNONREF\r\n:86:X\r\n').replace(/-\r\n$/, '-}\r\n')}`);
    expect(txns).toHaveLength(1);
  });
});

describe('QIF', () => {
  it("reads Quicken's apostrophe years and month-first dates, with payee before memo", () => {
    const { txns, f } = read("!Type:Bank\nD1/13'25\nT-1,234.56\nPRent Example\nMJanuary\n^\nD2/ 1'25\nT2,000.00\nMSalary only in memo\n^\n");
    expect(f.delimiter).toBe('qif');
    expect(txns.map((t) => [t.date, t.amount, t.description])).toEqual([
      [isoToDay('2025-01-13'), -1234.56, 'Rent Example'],
      [isoToDay('2025-02-01'), 2000, 'Salary only in memo'],
    ]);
  });

  it('reads day-first dates and decimal commas, and skips category and investment lists', () => {
    const { txns } = read('!Type:Cat\nNGroceries\n^\n!Type:CCard\nD25.03.2025\nT-12,50\nPBakery\n^\nD02.04.2025\nT-1.000,00\nPShop\n^\n!Type:Invst\nD03.04.2025\nT-99,00\nPBuy\n^\n');
    expect(txns.map((t) => [t.date, t.amount])).toEqual([
      [isoToDay('2025-03-25'), -12.5],
      [isoToDay('2025-04-02'), -1000],
    ]);
  });

  it('refuses a QIF file with only investment records', () => {
    expect(() => analyzeFile('!Type:Invst\nD1/1/25\nT-1\n^\n')).toThrow(/no bank, cash or card transactions/);
  });
});

describe('CSV inference', () => {
  it('does not take a value-date column for the amount', () => {
    const { txns } = read('Date,Narration,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance\n15/01/25,UPI/TEA,15/01/25,100.00,,900.00\n16/01/25,SALARY,16/01/25,,500.00,1400.00\n');
    expect(txns.map((t) => t.amount)).toEqual([-100, 500]);
  });

  it('skips reverted rows and balance lines, and finds the currency column', () => {
    const { txns } = read('Started Date,Description,Amount,Currency,State\n2025-01-02 10:00:00,Shop,-5.00,EUR,COMPLETED\n2025-01-03 10:00:00,Shop,-6.00,EUR,REVERTED\n2025-01-04 10:00:00,Opening balance,100.00,EUR,COMPLETED\n');
    expect(txns.map((t) => [t.amount, t.currency])).toEqual([[-5, 'EUR']]);
  });

  it('splits money out and money in in a headerless file, and ignores a running balance', () => {
    const { txns } = read('05 Jan 25,SHOP A,,12.00,988.00\n06 Jan 25,SHOP B,,8.00,980.00\n07 Jan 25,PAYMENT,500.00,,1480.00\n09 Jan 25,SHOP C,,20.00,1460.00\n');
    expect(txns.map((t) => t.amount)).toEqual([-12, -8, 500, -20]);
  });

  it('prefers the payee over a reference column and reads the currency from the header', () => {
    const { txns } = read('Date,Counter Party,Reference,Type,Amount (GBP),Balance (GBP)\n05/01/2025,MOCK CHEMIST,CARD PAYMENT,CARD,-38.17,100.00\n13/01/2025,EMPLOYER,SALARY,FASTER PAYMENT,2875.40,2975.40\n');
    expect(txns.map((t) => [t.description, t.currency])).toEqual([
      ['MOCK CHEMIST', 'GBP'],
      ['EMPLOYER', 'GBP'],
    ]);
  });

  it('does not count dotted dates as decimal points', () => {
    const { f } = read('Buchungstag;Verwendungszweck;Betrag\n20.02.25;Markt;-88,21\n19.02.25;Kiosk;-68,30\n18.02.25;Lohn;1.200,00\n');
    expect(f.mapping.decimal).toBe(',');
  });
});
