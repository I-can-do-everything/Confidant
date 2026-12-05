/**
 * Statement layouts from banks and card issuers in the US, UK, the euro area,
 * India, Pakistan and Australia, used to measure how many exports Confidant
 * reads correctly with no manual mapping.
 *
 * The column names, column order, date and number formats and the extra rows
 * (preambles, opening balances, footers) follow each bank's documented or
 * commonly published export, as listed in `reference`. Where the Firefly III
 * import-configurations project (CC BY-SA 4.0) has a configuration for the bank,
 * it was used to check the column order and date format; nothing from it is
 * copied here. The content is synthetic: every name, account number and amount
 * is invented, and each file says so in its first transaction lines' payees.
 */
import { DAY_MS } from '../../../src/core/types';

export interface Truth {
  date: number;
  /** Text that must appear in the imported description (the payee or merchant). */
  description: string;
  /** Signed from the account holder's side: negative is money out. */
  amount: number;
}

export interface Layout {
  id: string;
  bank: string;
  country: 'US' | 'UK' | 'NL' | 'DE' | 'BE' | 'ES' | 'FR' | 'IN' | 'PK' | 'AU';
  product: 'current account' | 'credit card' | 'savings';
  currency: string;
  /** Whether the file itself names its currency (a column, a header or the format), so the importer should find it. */
  statesCurrency: boolean;
  reference: string;
  file: string;
  render: (t: Truth[]) => string;
}

// ---------------------------------------------------------------------------
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = (n: number) => String(n).padStart(2, '0');
export function fmtDate(day: number, pattern: string): string {
  const d = new Date(day * DAY_MS);
  const Y = d.getUTCFullYear();
  const M = d.getUTCMonth() + 1;
  const D = d.getUTCDate();
  return pattern
    .replace('YYYY', String(Y))
    .replace('YY', String(Y).slice(2))
    .replace('MMM', MON[M - 1])
    .replace('MM', p2(M))
    .replace('DD', p2(D))
    .replace('D!', String(D))
    .replace('M!', String(M));
}

interface NumOpts {
  decimal?: '.' | ',';
  thousands?: string;
  plus?: boolean;
  symbol?: string;
  /** Write the absolute value (for debit and credit columns). */
  abs?: boolean;
  suffix?: string;
}
export function fmtNum(x: number, o: NumOpts = {}): string {
  const dec = o.decimal ?? '.';
  const v = o.abs ? Math.abs(x) : x;
  const [i, f] = Math.abs(v).toFixed(2).split('.');
  const int = o.thousands ? i.replace(/\B(?=(\d{3})+(?!\d))/g, o.thousands) : i;
  const sign = v < 0 ? '-' : o.plus ? '+' : '';
  return `${sign}${o.symbol ?? ''}${int}${dec}${f}${o.suffix ?? ''}`;
}

export const q = (s: string) => `"${s.replace(/"/g, '""')}"`;
export const row = (cells: string[], delim = ',', quote: 'all' | 'needed' | 'none' = 'needed') =>
  cells.map((c) => (quote === 'all' ? q(c) : quote === 'needed' && (c.includes(delim) || c.includes('"')) ? q(c) : c)).join(delim);
export const lines = (xs: string[], eol = '\n') => xs.join(eol) + eol;
export const debit = (x: number, o: NumOpts = {}) => (x < 0 ? fmtNum(x, { ...o, abs: true }) : '');
export const credit = (x: number, o: NumOpts = {}) => (x > 0 ? fmtNum(x, { ...o, abs: true }) : '');

/** Running balance, newest last. */
export function balances(t: Truth[], start = 2450): number[] {
  let b = start;
  return t.map((x) => (b = Math.round((b + x.amount) * 100) / 100));
}
export const newestFirst = <T>(xs: T[]) => [...xs].reverse();

// ---------------------------------------------------------------------------
export const LAYOUTS: Layout[] = [
  // ---------------- United States
  {
    id: 'us-chase-checking',
    bank: 'Chase',
    country: 'US',
    product: 'current account',
    currency: 'USD',
    statesCurrency: false,
    reference: 'Chase "Download account activity" CSV; Firefly III us/chase',
    file: 'chase-checking.csv',
    render: (t) => {
      const bal = balances(t);
      const r = t.map((x, i) => row([x.amount < 0 ? 'DEBIT' : 'CREDIT', fmtDate(x.date, 'MM/DD/YYYY'), x.description, fmtNum(x.amount), x.amount < 0 ? 'DEBIT_CARD' : 'ACH_CREDIT', fmtNum(bal[i]), '']) + ',');
      return lines(['Details,Posting Date,Description,Amount,Type,Balance,Check or Slip #', ...newestFirst(r)]);
    },
  },
  {
    id: 'us-chase-card',
    bank: 'Chase',
    country: 'US',
    product: 'credit card',
    currency: 'USD',
    statesCurrency: false,
    reference: 'Chase credit card activity CSV',
    file: 'chase-card.csv',
    render: (t) => lines(['Transaction Date,Post Date,Description,Category,Type,Amount,Memo', ...newestFirst(t.map((x) => row([fmtDate(x.date, 'MM/DD/YYYY'), fmtDate(x.date + 1, 'MM/DD/YYYY'), x.description, 'Shopping', x.amount < 0 ? 'Sale' : 'Payment', fmtNum(x.amount), ''])))]),
  },
  {
    id: 'us-bofa-checking',
    bank: 'Bank of America',
    country: 'US',
    product: 'current account',
    currency: 'USD',
    statesCurrency: false,
    reference: 'Bank of America checking CSV with its summary block',
    file: 'bofa-checking.csv',
    render: (t) => {
      const bal = balances(t);
      const start = fmtDate(t[0].date - 1, 'MM/DD/YYYY');
      return lines([
        'Description,,Summary Amt.',
        `Beginning balance as of ${start},,"2,450.00"`,
        `Total credits,,"${fmtNum(t.filter((x) => x.amount > 0).reduce((s, x) => s + x.amount, 0), { thousands: ',' })}"`,
        `Total debits,,"${fmtNum(t.filter((x) => x.amount < 0).reduce((s, x) => s + x.amount, 0), { thousands: ',' })}"`,
        `Ending balance as of ${fmtDate(t[t.length - 1].date, 'MM/DD/YYYY')},,"${fmtNum(bal[bal.length - 1], { thousands: ',' })}"`,
        '',
        'Date,Description,Amount,Running Bal.',
        `${start},Beginning balance as of ${start},,"2,450.00"`,
        ...t.map((x, i) => row([fmtDate(x.date, 'MM/DD/YYYY'), x.description, fmtNum(x.amount, { thousands: ',' }), fmtNum(bal[i], { thousands: ',' })], ',', 'all').replace(/^"([^"]*)"/, '$1')),
      ]);
    },
  },
  {
    id: 'us-wellsfargo',
    bank: 'Wells Fargo',
    country: 'US',
    product: 'current account',
    currency: 'USD',
    statesCurrency: false,
    reference: 'Wells Fargo headerless CSV (date, amount, *, check number, description); Firefly III us/wellsfargo',
    file: 'wellsfargo.csv',
    render: (t) => lines(t.map((x) => row([fmtDate(x.date, 'MM/DD/YYYY'), fmtNum(x.amount), '*', '', x.description], ',', 'all'))),
  },
  {
    id: 'us-citi-card',
    bank: 'Citi',
    country: 'US',
    product: 'credit card',
    currency: 'USD',
    statesCurrency: false,
    reference: 'Citi card CSV (Status, Date, Description, Debit, Credit; credits written as negative numbers); Firefly III us/citi',
    file: 'citi-card.csv',
    render: (t) => lines(['Status,Date,Description,Debit,Credit', ...newestFirst(t.map((x) => row(['Cleared', fmtDate(x.date, 'MM/DD/YYYY'), x.description, x.amount < 0 ? fmtNum(-x.amount) : '', x.amount > 0 ? fmtNum(-x.amount) : ''], ',', 'all')))]),
  },
  {
    id: 'us-capitalone-card',
    bank: 'Capital One',
    country: 'US',
    product: 'credit card',
    currency: 'USD',
    statesCurrency: false,
    reference: 'Capital One card CSV (Transaction Date, Posted Date, Card No., Description, Category, Debit, Credit)',
    file: 'capitalone-card.csv',
    render: (t) => lines(['Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit', ...newestFirst(t.map((x) => row([fmtDate(x.date, 'YYYY-MM-DD'), fmtDate(x.date + 1, 'YYYY-MM-DD'), '4821', x.description, 'Merchandise', debit(x.amount), credit(x.amount)])))]),
  },
  {
    id: 'us-amex',
    bank: 'American Express',
    country: 'US',
    product: 'credit card',
    currency: 'USD',
    statesCurrency: false,
    reference: 'American Express CSV (charges positive, credits negative)',
    file: 'amex.csv',
    render: (t) => lines(['Date,Description,Card Member,Account #,Amount', ...newestFirst(t.map((x) => row([fmtDate(x.date, 'MM/DD/YYYY'), x.description, 'A SAMPLE', '-41008', fmtNum(-x.amount)])))]),
  },
  {
    id: 'us-discover',
    bank: 'Discover',
    country: 'US',
    product: 'credit card',
    currency: 'USD',
    statesCurrency: false,
    reference: 'Discover card CSV (Trans. Date, Post Date, Description, Amount, Category; purchases positive)',
    file: 'discover.csv',
    render: (t) => lines(['Trans. Date,Post Date,Description,Amount,Category', ...t.map((x) => row([fmtDate(x.date, 'MM/DD/YYYY'), fmtDate(x.date + 1, 'MM/DD/YYYY'), x.description, fmtNum(-x.amount), x.amount > 0 ? 'Payments and Credits' : 'Merchandise']))]),
  },
  {
    id: 'us-usbank',
    bank: 'U.S. Bank',
    country: 'US',
    product: 'current account',
    currency: 'USD',
    statesCurrency: false,
    reference: 'U.S. Bank CSV (Date, Transaction, Name, Memo, Amount)',
    file: 'usbank.csv',
    render: (t) => lines(['"Date","Transaction","Name","Memo","Amount"', ...t.map((x) => row([fmtDate(x.date, 'YYYY-MM-DD'), x.amount < 0 ? 'DEBIT' : 'CREDIT', x.description, `Download from usbank.com. ${x.amount < 0 ? 'Card purchase' : 'Deposit'}`, fmtNum(x.amount)], ',', 'all'))]),
  },

  // ---------------- United Kingdom
  {
    id: 'uk-barclays',
    bank: 'Barclays',
    country: 'UK',
    product: 'current account',
    currency: 'GBP',
    statesCurrency: false,
    reference: 'Barclays CSV (Number, Date, Account, Amount, Subcategory, Memo); Firefly III gb/barclays',
    file: 'barclays.csv',
    render: (t) => lines(['Number,Date,Account,Amount,Subcategory,Memo', ...t.map((x) => row(['', fmtDate(x.date, 'DD/MM/YYYY'), '20-32-06 13152170', fmtNum(x.amount), x.amount < 0 ? 'PAYMENT' : 'DIRECTDEP', `${x.description}\tON ${fmtDate(x.date, 'DD MMM')} BCC`]))]),
  },
  {
    id: 'uk-hsbc',
    bank: 'HSBC UK',
    country: 'UK',
    product: 'current account',
    currency: 'GBP',
    statesCurrency: false,
    reference: 'HSBC UK headerless CSV (date, description, amount with thousands separators)',
    file: 'hsbc-uk.csv',
    render: (t) => lines(newestFirst(t.map((x) => row([fmtDate(x.date, 'DD/MM/YYYY'), x.description, fmtNum(x.amount, { thousands: ',' })])))),
  },
  {
    id: 'uk-lloyds',
    bank: 'Lloyds',
    country: 'UK',
    product: 'current account',
    currency: 'GBP',
    statesCurrency: false,
    reference: 'Lloyds and Halifax CSV (Transaction Date, Type, Sort Code, Account Number, Description, Debit Amount, Credit Amount, Balance); Firefly III gb/lloyds',
    file: 'lloyds.csv',
    render: (t) => {
      const bal = balances(t);
      return lines(['Transaction Date,Transaction Type,Sort Code,Account Number,Transaction Description,Debit Amount,Credit Amount,Balance', ...newestFirst(t.map((x, i) => row([fmtDate(x.date, 'DD/MM/YYYY'), x.amount < 0 ? 'DEB' : 'BGC', "'30-94-57", '12345678', x.description, debit(x.amount), credit(x.amount), fmtNum(bal[i])])))]);
    },
  },
  {
    id: 'uk-nationwide',
    bank: 'Nationwide',
    country: 'UK',
    product: 'current account',
    currency: 'GBP',
    statesCurrency: true,
    reference: 'Nationwide CSV with account preamble, text-month dates and pound signs',
    file: 'nationwide.csv',
    render: (t) => {
      const bal = balances(t);
      const g = (x: number) => fmtNum(x, { symbol: '£', thousands: ',', abs: true });
      return lines([
        '"Account Name:","FlexAccount ****01234"',
        `"Account Balance:","${g(bal[bal.length - 1])}"`,
        `"Available Balance: ","${g(bal[bal.length - 1])}"`,
        '',
        '"Date","Transaction type","Description","Paid out","Paid in","Balance"',
        ...t.map((x, i) => row([fmtDate(x.date, 'DD MMM YYYY'), x.amount < 0 ? 'Visa purchase' : 'Bank credit', x.description, x.amount < 0 ? g(x.amount) : '', x.amount > 0 ? g(x.amount) : '', g(bal[i])], ',', 'all')),
      ]);
    },
  },
  {
    id: 'uk-monzo',
    bank: 'Monzo',
    country: 'UK',
    product: 'current account',
    currency: 'GBP',
    statesCurrency: true,
    reference: 'Monzo CSV export (Transaction ID, Date, Time, Type, Name, Emoji, Category, Amount, Currency, Local amount, ...); Firefly III gb/monzo',
    file: 'monzo.csv',
    render: (t) =>
      lines([
        'Transaction ID,Date,Time,Type,Name,Emoji,Category,Amount,Currency,Local amount,Local currency,Notes and #tags,Address,Receipt,Description,Category split,Money Out,Money In',
        ...t.map((x, i) => row([`tx_0000A${1000 + i}`, fmtDate(x.date, 'DD/MM/YYYY'), `${p2(8 + (i % 12))}:${p2((i * 7) % 60)}:00`, x.amount < 0 ? 'Card payment' : 'Faster payment', x.description, '', x.amount < 0 ? 'Shopping' : 'Income', fmtNum(x.amount), 'GBP', fmtNum(x.amount), 'GBP', '', '', '', x.description.toUpperCase(), '', debit(x.amount), credit(x.amount)])),
      ]),
  },
  {
    id: 'uk-starling',
    bank: 'Starling',
    country: 'UK',
    product: 'current account',
    currency: 'GBP',
    statesCurrency: true,
    reference: 'Starling CSV (Date, Counter Party, Reference, Type, Amount (GBP), Balance (GBP), Spending Category, Notes); Firefly III gb/starling',
    file: 'starling.csv',
    render: (t) => {
      const bal = balances(t);
      return lines(['Date,Counter Party,Reference,Type,Amount (GBP),Balance (GBP),Spending Category,Notes', ...t.map((x, i) => row([fmtDate(x.date, 'DD/MM/YYYY'), x.description, x.amount < 0 ? 'CARD PAYMENT' : 'SALARY', x.amount < 0 ? 'CARD' : 'FASTER PAYMENT', fmtNum(x.amount), fmtNum(bal[i]), 'SHOPPING', '']))]);
    },
  },
  {
    id: 'uk-revolut',
    bank: 'Revolut',
    country: 'UK',
    product: 'current account',
    currency: 'GBP',
    statesCurrency: true,
    reference: 'Revolut account statement CSV (Type, Product, Started Date, Completed Date, Description, Amount, Fee, Currency, State, Balance)',
    file: 'revolut.csv',
    render: (t) => {
      const bal = balances(t);
      const rows = t.map((x, i) => row([x.amount < 0 ? 'CARD_PAYMENT' : 'TOPUP', 'Current', `${fmtDate(x.date, 'YYYY-MM-DD')} 1${i % 10}:2${i % 6}:11`, `${fmtDate(x.date, 'YYYY-MM-DD')} 1${i % 10}:3${i % 6}:40`, x.description, fmtNum(x.amount), '0.00', 'GBP', 'COMPLETED', fmtNum(bal[i])]));
      // a card payment that was declined and reverted is not a transaction
      rows.splice(5, 0, row(['CARD_PAYMENT', 'Current', `${fmtDate(t[5].date, 'YYYY-MM-DD')} 09:01:02`, '', 'Example Reverted Shop', '-49.99', '0.00', 'GBP', 'REVERTED', '']));
      return lines(['Type,Product,Started Date,Completed Date,Description,Amount,Fee,Currency,State,Balance', ...rows]);
    },
  },
  {
    id: 'uk-natwest',
    bank: 'NatWest',
    country: 'UK',
    product: 'current account',
    currency: 'GBP',
    statesCurrency: false,
    reference: 'NatWest and RBS CSV (Date, Type, Description, Value, Balance, Account Name, Account Number), blank first line and spaces after commas',
    file: 'natwest.csv',
    render: (t) => {
      const bal = balances(t);
      return lines(['', 'Date, Type, Description, Value, Balance, Account Name, Account Number', ...t.map((x, i) => [fmtDate(x.date, 'DD MMM YYYY'), x.amount < 0 ? 'POS' : 'BAC', q(`'${x.description}`), fmtNum(x.amount), fmtNum(bal[i]), q("'SAMPLE A"), q("'600000-12345678")].join(', '))], '\r\n');
    },
  },
  {
    id: 'uk-barclaycard',
    bank: 'Barclaycard',
    country: 'UK',
    product: 'credit card',
    currency: 'GBP',
    statesCurrency: false,
    reference: 'Barclaycard headerless CSV (date as 02 Jan 25, description, card holder, card, category, credit, debit); Firefly III gb/barclaycard',
    file: 'barclaycard.csv',
    render: (t) => lines(t.map((x) => row([fmtDate(x.date, 'DD MMM YY'), x.description, 'MR A SAMPLE', 'Visa', 'Shopping', credit(x.amount), debit(x.amount)]))),
  },

  // ---------------- Euro area
  {
    id: 'nl-ing',
    bank: 'ING Netherlands',
    country: 'NL',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'ING NL CSV (Datum; Naam / Omschrijving; Rekening; Tegenrekening; Code; Af Bij; Bedrag (EUR); Mutatiesoort; Mededelingen); Firefly III nl/ing',
    file: 'ing-nl.csv',
    render: (t) => lines(['"Datum";"Naam / Omschrijving";"Rekening";"Tegenrekening";"Code";"Af Bij";"Bedrag (EUR)";"Mutatiesoort";"Mededelingen"', ...newestFirst(t.map((x) => row([fmtDate(x.date, 'YYYYMMDD'), x.description, 'NL00INGB0001234567', 'NL00RABO0123456789', x.amount < 0 ? 'BA' : 'GT', x.amount < 0 ? 'Af' : 'Bij', fmtNum(x.amount, { decimal: ',', abs: true }), x.amount < 0 ? 'Betaalautomaat' : 'Online bankieren', `Pasvolgnr: 008 ${fmtDate(x.date, 'DD-MM-YYYY')} 12:30 Transactie: A1B2C3`], ';', 'all')))]),
  },
  {
    id: 'nl-rabobank',
    bank: 'Rabobank',
    country: 'NL',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'Rabobank CSV (IBAN/BBAN, Munt, BIC, Volgnr, Datum, Rentedatum, Bedrag, Saldo na trn, ..., Omschrijving-1, -2, -3); Firefly III nl/rabobank',
    file: 'rabobank.csv',
    render: (t) => {
      const bal = balances(t);
      const head = ['IBAN/BBAN', 'Munt', 'BIC', 'Volgnr', 'Datum', 'Rentedatum', 'Bedrag', 'Saldo na trn', 'Tegenrekening IBAN/BBAN', 'Naam tegenpartij', 'Naam uiteindelijke partij', 'Naam initiërende partij', 'BIC tegenpartij', 'Code', 'Batch ID', 'Transactiereferentie', 'Machtigingskenmerk', 'Incassant ID', 'Betalingskenmerk', 'Omschrijving-1', 'Omschrijving-2', 'Omschrijving-3', 'Reden retour', 'Oorspr bedrag', 'Oorspr munt', 'Koers'];
      return lines([
        row(head, ',', 'all'),
        ...t.map((x, i) => row(['NL00RABO0123456789', 'EUR', 'RABONL2U', String(1000 + i).padStart(18, '0'), fmtDate(x.date, 'YYYY-MM-DD'), fmtDate(x.date, 'YYYY-MM-DD'), fmtNum(x.amount, { decimal: ',', plus: true }), fmtNum(bal[i], { decimal: ',', plus: true }), 'NL00INGB0001234567', x.description, '', '', 'INGBNL2A', x.amount < 0 ? 'bc' : 'cb', '', '', '', '', '', x.amount < 0 ? 'Betaalpas' : 'Salaris januari', '', '', '', '', '', ''], ',', 'all')),
      ]);
    },
  },
  {
    id: 'nl-abnamro',
    bank: 'ABN AMRO',
    country: 'NL',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'ABN AMRO tab-separated TXT, no header (account, currency, date, start balance, end balance, interest date, amount, description); Firefly III nl/abnamro',
    file: 'abnamro.txt',
    render: (t) => {
      const bal = balances(t);
      return lines(t.map((x, i) => [ '123456789', 'EUR', fmtDate(x.date, 'YYYYMMDD'), fmtNum(bal[i] - x.amount, { decimal: ',' }), fmtNum(bal[i], { decimal: ',' }), fmtDate(x.date, 'YYYYMMDD'), fmtNum(x.amount, { decimal: ',' }), `BEA   NR:XX123   ${fmtDate(x.date, 'DD.MM.YY')}/12.30 ${x.description},PAS123`].join('\t')));
    },
  },
  {
    id: 'de-deutschebank',
    bank: 'Deutsche Bank',
    country: 'DE',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'Deutsche Bank CSV with preamble, separate Soll and Haben columns and a closing balance row; Firefly III de/deutschebank',
    file: 'deutschebank.csv',
    render: (t) => {
      const head = 'Buchungstag;Wert;Umsatzart;Begünstigter / Auftraggeber;Verwendungszweck;IBAN;BIC;Kundenreferenz;Mandatsreferenz ;Gläubiger ID;Fremde Gebühren;Betrag;Abweichender Empfänger;Anzahl der Aufträge;Anzahl der Schecks;Soll;Haben;Währung';
      const bal = balances(t);
      const n = (x: number) => fmtNum(x, { decimal: ',', thousands: '.' });
      return lines([
        'Umsätze Girokonto;Zeitraum: 01.01.2025 - 28.02.2025;',
        `Neuester Kontostand;;;;${n(bal[bal.length - 1])};EUR`,
        '',
        head,
        ...newestFirst(t.map((x) => [fmtDate(x.date, 'DD.MM.YYYY'), fmtDate(x.date, 'DD.MM.YYYY'), x.amount < 0 ? 'Kartenzahlung' : 'SEPA-Gutschrift', x.description, x.amount < 0 ? 'Kartenzahlung girocard' : 'Lohn/Gehalt', 'DE00500700100123456789', 'DEUTDEFFXXX', '', '', '', '', '', '', '', '', x.amount < 0 ? n(x.amount) : '', x.amount > 0 ? n(x.amount) : '', 'EUR'].join(';'))),
        `Kontostand;${fmtDate(t[t.length - 1].date, 'DD.MM.YYYY')};;;${n(bal[bal.length - 1])};EUR`,
      ]);
    },
  },
  {
    id: 'de-sparkasse',
    bank: 'Sparkasse',
    country: 'DE',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'Sparkasse "CSV-CAMT V2" export (Auftragskonto; Buchungstag; Valutadatum; Buchungstext; Verwendungszweck; ...; Beguenstigter/Zahlungspflichtiger; Kontonummer/IBAN; BIC; Betrag; Waehrung; Info); Firefly III de/sparkasse',
    file: 'sparkasse.csv',
    render: (t) => {
      const head = ['Auftragskonto', 'Buchungstag', 'Valutadatum', 'Buchungstext', 'Verwendungszweck', 'Glaeubiger ID', 'Mandatsreferenz', 'Kundenreferenz (End-to-End)', 'Sammlerreferenz', 'Lastschrift Ursprungsbetrag', 'Auslagenersatz Ruecklastschrift', 'Beguenstigter/Zahlungspflichtiger', 'Kontonummer/IBAN', 'BIC (SWIFT-Code)', 'Betrag', 'Waehrung', 'Info'];
      return lines([row(head, ';', 'all'), ...newestFirst(t.map((x, i) => row(['DE00100500000123456789', fmtDate(x.date, 'DD.MM.YY'), fmtDate(x.date, 'DD.MM.YY'), x.amount < 0 ? 'KARTENZAHLUNG' : 'GUTSCHR. UEBERWEISUNG', x.amount < 0 ? `${fmtDate(x.date, 'YYYY-MM-DD')}T12:1${i % 10} Debitk.1 2027-12` : 'LOHN GEHALT 01/2025', '', '', 'NOTPROVIDED', '', '', '', x.description, 'DE00200400600123456700', 'COBADEFFXXX', fmtNum(x.amount, { decimal: ',' }), 'EUR', 'Umsatz gebucht'], ';', 'all')))]);
    },
  },
  {
    id: 'de-n26',
    bank: 'N26',
    country: 'DE',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'N26 CSV (Date, Payee, Account number, Transaction type, Payment reference, Amount (EUR), Amount (Foreign Currency), Type Foreign Currency, Exchange Rate); Firefly III de/n26',
    file: 'n26.csv',
    render: (t) => lines(['"Date","Payee","Account number","Transaction type","Payment reference","Amount (EUR)","Amount (Foreign Currency)","Type Foreign Currency","Exchange Rate"', ...t.map((x) => row([fmtDate(x.date, 'YYYY-MM-DD'), x.description, '', x.amount < 0 ? 'MasterCard Payment' : 'Income', '', fmtNum(x.amount), '', '', ''], ',', 'all'))]),
  },
  {
    id: 'de-dkb',
    bank: 'DKB',
    country: 'DE',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'DKB Girokonto CSV, 2023 format, with preamble and payer and payee columns; Firefly III de/dkb',
    file: 'dkb.csv',
    render: (t) =>
      lines([
        '"Girokonto";"DE00120300000123456789"',
        '"Zeitraum:";"01.01.2025 - 28.02.2025"',
        '"Kontostand vom 28.02.2025:";"2.450,00 €"',
        '""',
        '"Buchungsdatum";"Wertstellung";"Status";"Zahlungspflichtige*r";"Zahlungsempfänger*in";"Verwendungszweck";"Umsatztyp";"IBAN";"Betrag (€)";"Gläubiger-ID";"Mandatsreferenz";"Kundenreferenz"',
        ...newestFirst(t.map((x) => row([fmtDate(x.date, 'DD.MM.YY'), fmtDate(x.date, 'DD.MM.YY'), 'Gebucht', x.amount < 0 ? 'Alex Sample' : x.description, x.amount < 0 ? x.description : 'Alex Sample', x.amount < 0 ? 'Einkauf' : 'Gehalt', x.amount < 0 ? 'Ausgang' : 'Eingang', 'DE00700202700123456789', fmtNum(x.amount, { decimal: ',', thousands: '.' }).replace(/,00$/, ''), '', '', ''], ';', 'all'))),
      ]),
  },
  {
    id: 'be-bnpparibasfortis',
    bank: 'BNP Paribas Fortis',
    country: 'BE',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'BNP Paribas Fortis CSV (sequence, execution date, value date, amount, account currency, counterparty account, details, account); Firefly III be/bnp-paribas-fortis',
    file: 'bnpparibasfortis.csv',
    render: (t) => lines(['Nº de séquence;Date d\'exécution;Date valeur;Montant;Devise du compte;Numéro de compte de la contrepartie;Détails;Numéro de compte', ...newestFirst(t.map((x, i) => [`2025-${String(100 + i).padStart(5, '0')}`, fmtDate(x.date, 'DD/MM/YYYY'), fmtDate(x.date, 'DD/MM/YYYY'), fmtNum(x.amount, { decimal: ',' }), 'EUR', 'BE00001234567890', `PAIEMENT AVEC LA CARTE DE DEBIT ${x.description} DATE VALEUR ${fmtDate(x.date, 'DD/MM/YYYY')}`, 'BE00999999999999'].join(';')))]),
  },
  {
    id: 'es-bbva',
    bank: 'BBVA',
    country: 'ES',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'BBVA movements export saved as CSV (Fecha, Fecha valor, Concepto, Movimiento, Importe, Divisa, Disponible, Divisa, Observaciones)',
    file: 'bbva.csv',
    render: (t) => {
      const bal = balances(t);
      return lines(['Fecha;Fecha valor;Concepto;Movimiento;Importe;Divisa;Disponible;Divisa;Observaciones', ...newestFirst(t.map((x, i) => [fmtDate(x.date, 'DD/MM/YYYY'), fmtDate(x.date, 'DD/MM/YYYY'), x.description, x.amount < 0 ? 'Pago con tarjeta' : 'Abono de nómina', fmtNum(x.amount, { decimal: ',', thousands: '.' }), 'EUR', fmtNum(bal[i], { decimal: ',', thousands: '.' }), 'EUR', ''].join(';')))]);
    },
  },
  {
    id: 'fr-boursorama',
    bank: 'Boursorama',
    country: 'FR',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: false,
    reference: 'Boursorama Banque CSV (dateOp; dateVal; label; category; categoryParent; supplierFound; amount; comment; accountNum; accountLabel; accountbalance); Firefly III fr/boursorama',
    file: 'boursorama.csv',
    render: (t) => lines(['dateOp;dateVal;label;category;categoryParent;supplierFound;amount;comment;accountNum;accountLabel;accountbalance', ...newestFirst(t.map((x) => row([fmtDate(x.date, 'DD/MM/YYYY'), fmtDate(x.date, 'DD/MM/YYYY'), `CARTE ${fmtDate(x.date, 'DD/MM/YY')} ${x.description}`, 'Divers', 'Divers', x.description.toLowerCase(), fmtNum(x.amount, { decimal: ',', thousands: ' ' }), '', '00040000000', 'BOURSORAMA BANQUE', '2450,00'], ';', 'all')))]),
  },

  // ---------------- India
  {
    id: 'in-hdfc',
    bank: 'HDFC Bank',
    country: 'IN',
    product: 'current account',
    currency: 'INR',
    statesCurrency: false,
    reference: 'HDFC Bank net banking statement saved as delimited text (Date, Narration, Chq./Ref.No., Value Dt, Withdrawal Amt., Deposit Amt., Closing Balance; two-digit years); Firefly III in/hdfc',
    file: 'hdfc.csv',
    render: (t) => {
      const bal = balances(t, 84500);
      return lines([
        'HDFC BANK Ltd.,,,,,,',
        'Statement of account,,,,,,',
        ' Date     ,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance',
        '********,********,********,********,********,********,********',
        ...t.map((x, i) => row([fmtDate(x.date, 'DD/MM/YY'), x.description, `0000${400000 + i}`, fmtDate(x.date, 'DD/MM/YY'), x.amount < 0 ? fmtNum(-x.amount) : '', x.amount > 0 ? fmtNum(x.amount) : '', fmtNum(bal[i])])),
        '********,********,********,********,********,********,********',
        'STATEMENT SUMMARY :-,,,,,,',
      ]);
    },
  },
  {
    id: 'in-icici',
    bank: 'ICICI Bank',
    country: 'IN',
    product: 'current account',
    currency: 'INR',
    statesCurrency: true,
    reference: 'ICICI Bank statement CSV (S No., Value Date, Transaction Date, Cheque Number, Transaction Remarks, Withdrawal Amount (INR ), Deposit Amount (INR ), Balance (INR )); Firefly III in/icici',
    file: 'icici.csv',
    render: (t) => {
      const bal = balances(t, 84500);
      return lines([
        ',DETAILED STATEMENT,,,,,,,',
        ',Transactions List - SAMPLE A (INR) - 000000000000,,,,,,,',
        ',S No.,Value Date,Transaction Date,Cheque Number,Transaction Remarks,Withdrawal Amount (INR ),Deposit Amount (INR ),Balance (INR )',
        ...t.map((x, i) => row(['', String(i + 1), fmtDate(x.date, 'DD/MM/YYYY'), fmtDate(x.date, 'DD/MM/YYYY'), '-', x.description, fmtNum(x.amount < 0 ? -x.amount : 0, { thousands: ',' }), fmtNum(x.amount > 0 ? x.amount : 0, { thousands: ',' }), fmtNum(bal[i], { thousands: ',' })])),
      ]);
    },
  },
  {
    id: 'in-sbi',
    bank: 'State Bank of India',
    country: 'IN',
    product: 'current account',
    currency: 'INR',
    statesCurrency: false,
    reference: 'SBI account statement export, tab-separated with an account preamble, dates like 2 Jan 2025 and a closing note',
    file: 'sbi.txt',
    render: (t) => {
      const bal = balances(t, 84500);
      return lines([
        'Account Name\t:\tMr. A Sample',
        'Account Number\t:\t_00000000000',
        'Branch\t:\tSAMPLE BRANCH',
        'Balance as on 1 Jan 2025\t:\t84,500.00',
        '',
        'Txn Date\tValue Date\tDescription\tRef No./Cheque No.\tDebit\tCredit\tBalance',
        ...t.map((x, i) => [fmtDate(x.date, 'D! MMM YYYY'), fmtDate(x.date, 'D! MMM YYYY'), x.description, `TRANSFER ${300000 + i}`, x.amount < 0 ? fmtNum(-x.amount, { thousands: ',' }) : ' ', x.amount > 0 ? fmtNum(x.amount, { thousands: ',' }) : ' ', fmtNum(bal[i], { thousands: ',' })].join('\t')),
        '**This is a computer generated statement and does not require a signature.',
      ]);
    },
  },
  {
    id: 'in-axis',
    bank: 'Axis Bank',
    country: 'IN',
    product: 'current account',
    currency: 'INR',
    statesCurrency: false,
    reference: 'Axis Bank statement CSV (Tran Date, CHQNO, PARTICULARS, DR, CR, BAL, SOL)',
    file: 'axis.csv',
    render: (t) => {
      const bal = balances(t, 84500);
      return lines(['Tran Date,CHQNO,PARTICULARS,DR,CR,BAL,SOL', ...t.map((x, i) => row([fmtDate(x.date, 'DD-MM-YYYY'), '', x.description, x.amount < 0 ? fmtNum(-x.amount) : '', x.amount > 0 ? fmtNum(x.amount) : '', fmtNum(bal[i]), '1234']))]);
    },
  },
  {
    id: 'in-kotak',
    bank: 'Kotak Mahindra Bank',
    country: 'IN',
    product: 'current account',
    currency: 'INR',
    statesCurrency: false,
    reference: 'Kotak statement CSV (Sl. No., Transaction Date, Value Date, Description, Chq / Ref No., Amount, Dr / Cr, Balance, Dr / Cr)',
    file: 'kotak.csv',
    render: (t) => {
      const bal = balances(t, 84500);
      return lines(['Sl. No.,Transaction Date,Value Date,Description,Chq / Ref No.,Amount,Dr / Cr,Balance,Dr / Cr', ...t.map((x, i) => row([String(i + 1), fmtDate(x.date, 'DD-MM-YYYY'), fmtDate(x.date, 'DD-MM-YYYY'), x.description, `UPI-${500000 + i}`, fmtNum(Math.abs(x.amount), { thousands: ',' }), x.amount < 0 ? 'DR' : 'CR', fmtNum(bal[i], { thousands: ',' }), 'CR']))]);
    },
  },

  // ---------------- Pakistan
  {
    id: 'pk-hbl',
    bank: 'HBL',
    country: 'PK',
    product: 'current account',
    currency: 'PKR',
    statesCurrency: false,
    reference: 'HBL internet banking statement CSV (Transaction Date, Value Date, Description, Cheque No, Debit, Credit, Balance) with an opening balance row',
    file: 'hbl.csv',
    render: (t) => {
      const bal = balances(t, 250000);
      return lines(['Transaction Date,Value Date,Description,Cheque No,Debit,Credit,Balance', row([fmtDate(t[0].date - 1, 'DD/MM/YYYY'), '', 'Opening Balance', '', '', '', '250,000.00']), ...t.map((x, i) => row([fmtDate(x.date, 'DD/MM/YYYY'), fmtDate(x.date, 'DD/MM/YYYY'), x.description, '', debit(x.amount, { thousands: ',' }), credit(x.amount, { thousands: ',' }), fmtNum(bal[i], { thousands: ',' })]))]);
    },
  },
  {
    id: 'pk-meezan',
    bank: 'Meezan Bank',
    country: 'PK',
    product: 'current account',
    currency: 'PKR',
    statesCurrency: false,
    reference: 'Meezan Bank statement CSV (Date, Description, Cheque No., Debit, Credit, Balance) with dates like 02-Jan-2025',
    file: 'meezan.csv',
    render: (t) => {
      const bal = balances(t, 250000);
      return lines(['Date,Description,Cheque No.,Debit,Credit,Balance', ...t.map((x, i) => row([fmtDate(x.date, 'DD-MMM-YYYY'), x.description, '', debit(x.amount, { thousands: ',' }), credit(x.amount, { thousands: ',' }), fmtNum(bal[i], { thousands: ',' })]))]);
    },
  },
  {
    id: 'pk-ubl',
    bank: 'UBL',
    country: 'PK',
    product: 'current account',
    currency: 'PKR',
    statesCurrency: true,
    reference: 'UBL Digital statement CSV (Txn Date, Particulars, Ref/Chq #, Withdrawal, Deposit, Balance) with PKR in the amounts',
    file: 'ubl.csv',
    render: (t) => {
      const bal = balances(t, 250000);
      const r = (x: number) => fmtNum(x, { thousands: ',', symbol: 'PKR ', abs: true });
      return lines(['"Txn Date","Particulars","Ref/Chq #","Withdrawal","Deposit","Balance"', ...t.map((x, i) => row([fmtDate(x.date, 'DD/MM/YYYY'), x.description, `FT${700000 + i}`, x.amount < 0 ? r(x.amount) : '', x.amount > 0 ? r(x.amount) : '', r(bal[i])], ',', 'all'))]);
    },
  },
  {
    id: 'pk-alfalah',
    bank: 'Bank Alfalah',
    country: 'PK',
    product: 'current account',
    currency: 'PKR',
    statesCurrency: false,
    reference: 'Bank Alfalah statement CSV (Posting Date, Transaction Date, Description, Debit, Credit, Available Balance)',
    file: 'alfalah.csv',
    render: (t) => {
      const bal = balances(t, 250000);
      return lines(['Posting Date,Transaction Date,Description,Debit,Credit,Available Balance', ...newestFirst(t.map((x, i) => row([fmtDate(x.date + 1, 'DD/MM/YYYY'), fmtDate(x.date, 'DD/MM/YYYY'), x.description, debit(x.amount, { thousands: ',' }), credit(x.amount, { thousands: ',' }), fmtNum(bal[i], { thousands: ',' })])))]);
    },
  },

  // ---------------- Australia
  {
    id: 'au-commbank',
    bank: 'Commonwealth Bank',
    country: 'AU',
    product: 'current account',
    currency: 'AUD',
    statesCurrency: false,
    reference: 'CommBank headerless CSV (date, signed amount with a plus sign for credits, description, balance); Firefly III au/commonwealth-bank',
    file: 'commbank.csv',
    render: (t) => {
      const bal = balances(t);
      return lines(newestFirst(t.map((x, i) => row([fmtDate(x.date, 'DD/MM/YYYY'), fmtNum(x.amount, { plus: true }), x.description, fmtNum(bal[i], { plus: true })], ',', 'all'))));
    },
  },
  {
    id: 'au-anz',
    bank: 'ANZ',
    country: 'AU',
    product: 'current account',
    currency: 'AUD',
    statesCurrency: false,
    reference: 'ANZ headerless CSV (date, amount, description); Firefly III au/anz',
    file: 'anz.csv',
    render: (t) => lines(newestFirst(t.map((x) => row([fmtDate(x.date, 'DD/MM/YYYY'), fmtNum(x.amount), x.description], ',', 'all')))),
  },
  {
    id: 'au-westpac',
    bank: 'Westpac',
    country: 'AU',
    product: 'current account',
    currency: 'AUD',
    statesCurrency: false,
    reference: 'Westpac CSV (Bank Account, Date, Narrative, Debit Amount, Credit Amount, Balance, Categories, Serial)',
    file: 'westpac.csv',
    render: (t) => {
      const bal = balances(t);
      return lines(['Bank Account,Date,Narrative,Debit Amount,Credit Amount,Balance,Categories,Serial', ...newestFirst(t.map((x, i) => row(['032000123456', fmtDate(x.date, 'DD/MM/YYYY'), x.description, debit(x.amount), credit(x.amount), fmtNum(bal[i]), x.amount < 0 ? 'POS' : 'DEP', ''])))]);
    },
  },
  {
    id: 'au-nab',
    bank: 'NAB',
    country: 'AU',
    product: 'current account',
    currency: 'AUD',
    statesCurrency: false,
    reference: 'NAB transaction CSV (Date, Amount, Account Number, blank, Transaction Type, Transaction Details, Balance, Category, Merchant Name) with dates like 02 Jan 25',
    file: 'nab.csv',
    render: (t) => {
      const bal = balances(t);
      return lines(['Date,Amount,Account Number,,Transaction Type,Transaction Details,Balance,Category,Merchant Name', ...newestFirst(t.map((x, i) => row([fmtDate(x.date, 'DD MMM YY'), fmtNum(x.amount), '083000123456789', '', x.amount < 0 ? 'EFTPOS DEBIT' : 'SALARY', x.description, fmtNum(bal[i]), x.amount < 0 ? 'Shopping' : 'Income', ''])))]);
    },
  },

  // ---------------- Structured formats: CAMT.053, MT940 and QIF
  {
    id: 'de-commerzbank-camt053',
    bank: 'Commerzbank',
    country: 'DE',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'ISO 20022 camt.053.001.02 as offered by German banks (DFÜ-Abkommen Anlage 3), one Stmt with Ntry elements and RltdPties',
    file: 'commerzbank-camt053.xml',
    render: (t) => camt(t, { version: '02', prefix: '', iban: 'DE00200400000123456789' }),
  },
  {
    id: 'fr-societegenerale-camt053',
    bank: 'Société Générale',
    country: 'FR',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'ISO 20022 camt.053.001.08 with a namespace prefix, status as <Sts><Cd>, card payments described only in AddtlNtryInf',
    file: 'societegenerale-camt053.xml',
    render: (t) => camt(t, { version: '08', prefix: 'ns2:', iban: 'FR0030003000000000000000000', cardInfo: true }),
  },
  {
    id: 'nl-ing-mt940',
    bank: 'ING',
    country: 'NL',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'ING Netherlands MT940 (Mijn ING "MT940 Structured"): :86: with /TRTP/ /NAME/ /REMI/ keys, lines wrapped at 65 characters',
    file: 'ing-nl.sta',
    render: (t) => {
      const out = [':20:P250301000000001', ':25:NL00INGB0001234567EUR', ':28C:00000', ':60F:C250102EUR2450,00'];
      for (const x of t) {
        const v = fmtDate(x.date, 'YYMMDD');
        out.push(`:61:${v}${fmtDate(x.date, 'MMDD')}${x.amount < 0 ? 'D' : 'C'}${Math.abs(x.amount).toFixed(2).replace('.', ',')}N${x.amount < 0 ? 'BA ' : 'TRF'}NONREF//0000000000000`);
        const info = `/TRTP/${x.amount < 0 ? 'BEA Betaalautomaat' : 'SEPA OVERBOEKING'}/IBAN/NL00RABO0123456789/BIC/RABONL2U/NAME/${x.description}/REMI/${x.amount < 0 ? 'Pasvolgnr 008 ' + fmtDate(x.date, 'DD-MM-YYYY') + ' 12:30' : 'Salaris ' + fmtDate(x.date, 'MM-YYYY')}/EREF/NOTPROVIDED`;
        out.push(`:86:${info.slice(0, 65)}`);
        for (let i = 65; i < info.length; i += 65) out.push(info.slice(i, i + 65));
      }
      const end = Math.round((2450 + t.reduce((s, x) => s + x.amount, 0)) * 100) / 100;
      out.push(`:62F:${end < 0 ? 'D' : 'C'}${fmtDate(t[t.length - 1].date, 'YYMMDD')}EUR${Math.abs(end).toFixed(2).replace('.', ',')}`, '-');
      return lines(out, '\r\n');
    },
  },
  {
    id: 'de-postbank-mt940',
    bank: 'Postbank',
    country: 'DE',
    product: 'current account',
    currency: 'EUR',
    statesCurrency: true,
    reference: 'German MT940 in a SWIFT {1:}{2:}{4: envelope, :86: with ?00 posting text, ?20-?29 SEPA purpose (EREF+, SVWZ+) and ?32 name',
    file: 'postbank.mt940',
    render: (t) => {
      const out = ['{1:F01PBNKDEFFAXXX0000000000}{2:I940PBNKDEFFXXXXN}{4:', ':20:STARTUMS', ':25:10010010/0123456789', ':28C:1/1', ':60F:C250102EUR2450,00'];
      for (const x of t) {
        const card = x.amount < 0;
        out.push(`:61:${fmtDate(x.date, 'YYMMDD')}${fmtDate(x.date, 'MMDD')}${card ? 'D' : 'C'}R${Math.abs(x.amount).toFixed(2).replace('.', ',')}N${card ? '005' : '166'}NONREF`);
        out.push(`:86:${card ? '005?00KARTENZAHLUNG?20EREF+0000000000000000?21SVWZ+' + fmtDate(x.date, 'YYYY-MM-DD') + 'T12.30 Debit?22k.1 2027-12' : '166?00GUTSCHR. UEBERWEISUNG?20EREF+NOTPROVIDED?21SVWZ+Gehalt ' + fmtDate(x.date, 'MM YYYY')}?30DEUTDEFFXXX?31DE00500700100123456789?32${x.description.slice(0, 27)}?33${x.description.slice(27)}?34000`);
      }
      out.push(':62F:C250301EUR1000,00', '-}');
      return lines(out, '\r\n');
    },
  },
  {
    id: 'us-quicken-qif',
    bank: 'Quicken (US bank download)',
    country: 'US',
    product: 'current account',
    currency: 'USD',
    statesCurrency: false,
    reference: "QIF bank account as written by Quicken for US banks: !Type:Bank, dates like 1/ 5'25, T, P, M, N and L lines, ^ separators",
    file: 'quicken-bank.qif',
    render: (t) =>
      lines(['!Type:Bank', ...t.flatMap((x, i) => {
        const d = new Date(x.date * DAY_MS);
        return [`D${d.getUTCMonth() + 1}/${String(d.getUTCDate()).padStart(2, ' ')}'${String(d.getUTCFullYear()).slice(2)}`, `T${fmtNum(x.amount, { thousands: ',' })}`, 'C*', `N${1000 + i}`, `P${x.description}`, `M${x.amount < 0 ? 'Card purchase' : 'Direct deposit'}`, `L${x.amount < 0 ? 'Household' : 'Salary'}`, '^'];
      })]),
  },
  {
    id: 'au-commbank-qif',
    bank: 'Commonwealth Bank',
    country: 'AU',
    product: 'current account',
    currency: 'AUD',
    statesCurrency: false,
    reference: 'CommBank NetBank QIF export: !Type:Bank, day-first dates (DD/MM/YYYY), T and P lines',
    file: 'commbank.qif',
    render: (t) => lines(['!Type:Bank', ...newestFirst(t).flatMap((x) => [`D${fmtDate(x.date, 'DD/MM/YYYY')}`, `T${fmtNum(x.amount)}`, `P${x.description}`, '^'])], '\r\n'),
  },
  {
    id: 'uk-halifax-card-qif',
    bank: 'Halifax credit card',
    country: 'UK',
    product: 'credit card',
    currency: 'GBP',
    statesCurrency: false,
    reference: 'QIF credit card account (!Account header then !Type:CCard), day-first dates, charges negative',
    file: 'halifax-card.qif',
    render: (t) => lines(['!Account', 'NHalifax Clarity', 'TCCard', '^', '!Type:CCard', ...t.flatMap((x) => [`D${fmtDate(x.date, 'DD/MM/YYYY')}`, `U${fmtNum(x.amount, { thousands: ',' })}`, `T${fmtNum(x.amount, { thousands: ',' })}`, `P${x.description}`, '^'])]),
  },
];

function camt(t: Truth[], o: { version: '02' | '08'; prefix: string; iban: string; cardInfo?: boolean }): string {
  const p = o.prefix;
  const ns = `urn:iso:std:iso:20022:tech:xsd:camt.053.001.${o.version}`;
  const sts = (s: string) => (o.version === '08' ? `<${p}Sts><${p}Cd>${s}</${p}Cd></${p}Sts>` : `<${p}Sts>${s}</${p}Sts>`);
  const el = (name: string, inner: string) => `<${p}${name}>${inner}</${p}${name}>`;
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const entries = t.map((x, i) => {
    const out = x.amount < 0;
    const party = out ? 'Cdtr' : 'Dbtr';
    const card = out && o.cardInfo;
    const details = card
      ? ''
      : el('NtryDtls', el('TxDtls', el('Refs', el('EndToEndId', 'NOTPROVIDED')) + el('RltdPties', el(party, o.version === '08' ? el('Pty', el('Nm', esc(x.description))) : el('Nm', esc(x.description))) + el(`${party}Acct`, el('Id', el('IBAN', 'DE00500700100123456789')))) + el('RmtInf', el('Ustrd', out ? `Rechnung ${1000 + i}` : `Gehalt ${fmtDate(x.date, 'MM/YYYY')}`))));
    return el(
      'Ntry',
      `<${p}Amt Ccy="EUR">${Math.abs(x.amount).toFixed(2)}</${p}Amt>` +
        el('CdtDbtInd', out ? 'DBIT' : 'CRDT') +
        sts('BOOK') +
        el('BookgDt', el('Dt', fmtDate(x.date, 'YYYY-MM-DD'))) +
        el('ValDt', el('Dt', fmtDate(x.date + 1, 'YYYY-MM-DD'))) +
        el('BkTxCd', el('Prtry', el('Cd', out ? 'NMSC+005' : 'NTRF+166'))) +
        details +
        el('AddtlNtryInf', esc(card ? `CARTE X1234 ${fmtDate(x.date, 'DD/MM')} ${x.description}` : out ? 'SEPA-Ueberweisung' : 'Gutschrift')),
    );
  });
  const bal = (cd: string, amt: number, day: number) => el('Bal', el('Tp', el('CdOrPrtry', el('Cd', cd))) + `<${p}Amt Ccy="EUR">${Math.abs(amt).toFixed(2)}</${p}Amt>` + el('CdtDbtInd', amt < 0 ? 'DBIT' : 'CRDT') + el('Dt', el('Dt', fmtDate(day, 'YYYY-MM-DD'))));
  const end = Math.round((2450 + t.reduce((s, x) => s + x.amount, 0)) * 100) / 100;
  const stmt = el('Stmt', el('Id', 'STMT-2025-001') + el('CreDtTm', '2025-03-01T06:00:00') + el('Acct', el('Id', el('IBAN', o.iban)) + el('Ccy', 'EUR')) + bal('PRCD', 2450, t[0].date - 1) + bal('CLBD', end, t[t.length - 1].date) + entries.join('\n'));
  const xmlns = p ? `xmlns:${p.slice(0, -1)}="${ns}"` : `xmlns="${ns}"`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<${p}Document ${xmlns}>\n${el('BkToCstmrStmt', el('GrpHdr', el('MsgId', 'MSG-0001') + el('CreDtTm', '2025-03-01T06:00:00')) + '\n' + stmt)}\n</${p}Document>\n`;
}

// ---------------------------------------------------------------------------
// Synthetic transactions per country. Every payee is invented or generic.
const PAYEES: Record<Layout['country'], { out: string[]; income: string }> = {
  US: { out: ['SAMPLE GROCER 0412', 'EXAMPLE COFFEE CO', 'DEMO FUEL STATION 77', 'STREAMFLIX.EXAMPLE', 'PLACEHOLDER PHARMACY', 'TESTVILLE WATER DEPT', 'MOCK MART 2231', 'FICTIONAL DINER'], income: 'PAYROLL EXAMPLE CORP' },
  UK: { out: ['SAMPLE STORES 3241', 'EXAMPLE COFFEE LTD', 'DEMO TRAVEL CHARGE', 'STREAMFLIX EXAMPLE', 'MOCK CHEMIST', 'TESTSHIRE COUNCIL TAX', 'PLACEHOLDER PUB', 'FICTIONAL GARAGE'], income: 'EXAMPLE EMPLOYER LTD SALARY' },
  NL: { out: ['Voorbeeld Supermarkt 1021', 'Demo Koffiebar', 'Fictief Tankstation', 'Streamflix Voorbeeld', 'Test Apotheek', 'Proef Energie BV', 'Monster Bakkerij', 'Schijn Fietsen'], income: 'Voorbeeld Werkgever BV Salaris' },
  DE: { out: ['Beispiel Markt GmbH', 'Demo Baeckerei', 'Muster Tankstelle', 'Streamflix Beispiel', 'Test Apotheke', 'Probe Stadtwerke', 'Fiktiv Drogerie', 'Platzhalter Kiosk'], income: 'Beispiel Arbeitgeber AG Gehalt' },
  BE: { out: ['EXEMPLE SUPERMARCHE', 'DEMO BOULANGERIE', 'FICTIF CARBURANT', 'STREAMFLIX EXEMPLE', 'TEST PHARMACIE', 'ESSAI ENERGIE', 'MODELE LIBRAIRIE', 'FACTICE CAFE'], income: 'EXEMPLE EMPLOYEUR SA SALAIRE' },
  ES: { out: ['EJEMPLO SUPERMERCADO', 'DEMO CAFETERIA', 'FICTICIA GASOLINERA', 'STREAMFLIX EJEMPLO', 'PRUEBA FARMACIA', 'MUESTRA ELECTRICA', 'MODELO LIBRERIA', 'SIMULADO BAR'], income: 'EJEMPLO EMPRESA SL NOMINA' },
  FR: { out: ['EXEMPLE MARCHE', 'DEMO BOULANGERIE', 'FICTIF STATION', 'STREAMFLIX EXEMPLE', 'TEST PHARMACIE', 'ESSAI ELECTRICITE', 'MODELE LIBRAIRIE', 'FACTICE BRASSERIE'], income: 'EXEMPLE EMPLOYEUR SALAIRE' },
  IN: { out: ['UPI/SAMPLEMART/412300', 'UPI/DEMO TEA STALL/889', 'POS FICTIONAL FUELS', 'STREAMFLIX EXAMPLE', 'NEFT-TEST PHARMA', 'BILLPAY MOCK ELECTRICITY', 'UPI/PLACEHOLDER KIRANA', 'ATW-EXAMPLE ATM'], income: 'NEFT-EXAMPLE EMPLOYER PVT SALARY' },
  PK: { out: ['IBFT TO SAMPLE TRADERS', 'POS DEMO SUPERSTORE', 'FICTIONAL PETROLEUM', 'STREAMFLIX EXAMPLE', 'TEST MEDICAL STORE', 'MOCK ELECTRIC SUPPLY', 'BILL PAY EXAMPLE GAS', 'ATM CASH PLACEHOLDER'], income: 'SALARY EXAMPLE PVT LTD' },
  AU: { out: ['SAMPLEWORTHS 1234 SYDNEY', 'EXAMPLE CAFE', 'DEMO PETROL 88', 'STREAMFLIX EXAMPLE', 'MOCK CHEMIST WAREHOUSE', 'TEST ENERGY AUSTRALIA', 'PLACEHOLDER BOTTLESHOP', 'FICTIONAL BURGERS'], income: 'SALARY EXAMPLE PTY LTD' },
};

/** Twenty-four transactions over two months, with dates past the 12th so day-first and month-first can be told apart. */
export function truthFor(l: Layout, seed = 1): Truth[] {
  let a = (seed * 2654435761 + l.id.length * 97) >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const p = PAYEES[l.country];
  const scale = l.currency === 'INR' ? 60 : l.currency === 'PKR' ? 200 : 1;
  const start = Math.floor(Date.UTC(2025, 0, 3) / DAY_MS);
  const out: Truth[] = [];
  let d = start;
  for (let i = 0; i < 24; i++) {
    d += Math.floor(r() * 3) + 1;
    const income = i === 4 || i === 18;
    const amt = income ? 2875.4 * scale : -Math.round((4 + r() * (i % 7 === 0 ? 900 : 120)) * scale * 100) / 100;
    out.push({ date: d, description: income ? p.income : p.out[Math.floor(r() * p.out.length)], amount: Math.round(amt * 100) / 100 });
  }
  return out;
}
