import { CURRENCY_CODES } from '../core/currency';

export const CURRENCIES: readonly string[] = CURRENCY_CODES;

/** Digits after the decimal point for a currency: 2 for most, 0 for the yen, won and a few others, 3 for the dinars. */
const minorDigits = (c: string) => new Intl.NumberFormat('en-US', { style: 'currency', currency: c }).resolvedOptions().maximumFractionDigits ?? 2;
const formatters = new Map<string, [Intl.NumberFormat, Intl.NumberFormat]>();
function formattersFor(c: string): [Intl.NumberFormat, Intl.NumberFormat] {
  let f = formatters.get(c);
  if (!f) {
    const d = minorDigits(c);
    f = [new Intl.NumberFormat('en-US', { style: 'currency', currency: c, maximumFractionDigits: 0 }), new Intl.NumberFormat('en-US', { style: 'currency', currency: c, minimumFractionDigits: d, maximumFractionDigits: d })];
    formatters.set(c, f);
  }
  return f;
}

let currency = 'USD';
let [fmt0, fmt2] = formattersFor(currency);

export function setCurrency(c: string) {
  currency = c;
  [fmt0, fmt2] = formattersFor(c);
}
export const displayCurrency = () => currency;

/** Absolute amount with currency symbol. */
export const money = (x: number, cents = false) => (cents ? fmt2 : fmt0).format(Math.abs(x));
/** Absolute amount in a given currency, with its minor units: "£45.10". */
export const moneyIn = (x: number, code: string) => formattersFor(code)[1].format(Math.abs(x));
/** Signed amount in a given currency, such as an imported amount before conversion: "−£45.10". */
export const signedMoneyIn = (x: number, code: string) => `${x < 0 ? '−' : '+'}${moneyIn(x, code)}`;
/** Signed: "+$1,200" / "−$45.10". */
export const signedMoney = (x: number, cents = true) => `${x < 0 ? '−' : '+'}${money(x, cents)}`;
export const compactMoney = (x: number) => {
  const a = Math.abs(x);
  const sym = fmt0.formatToParts(0).find((p) => p.type === 'currency')?.value ?? '';
  const sign = x < 0 ? '−' : '';
  // Past a few digits the decimal adds nothing, and grouping keeps absurd values (a mis-mapped account number) readable.
  const unit = (v: number, suffix: string) => `${sign}${sym}${v >= 99.95 ? Math.round(v).toLocaleString('en-US') : v.toFixed(1).replace(/\.0$/, '')}${suffix}`;
  if (a >= 1e12) return unit(a / 1e12, 'T');
  if (a >= 1e9) return unit(a / 1e9, 'B');
  if (a >= 1e6) return unit(a / 1e6, 'M');
  if (a >= 1e4) return `${x < 0 ? '−' : ''}${sym}${(a / 1e3).toFixed(0)}k`;
  if (a >= 1e3) return `${x < 0 ? '−' : ''}${sym}${(a / 1e3).toFixed(1)}k`;
  return `${x < 0 ? '−' : ''}${sym}${a.toFixed(0)}`;
};
export const pct = (x: number, d = 0) => (Number.isFinite(x) ? `${(x * 100).toFixed(d)}%` : '–');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Nov 2026". A two-digit year ("Nov 26") reads like a day of the month, so text always spells the year out. */
export const monthLabel = (ym: string, withYear = true) => {
  const [y, m] = ym.split('-');
  return withYear ? `${MONTHS[Number(m) - 1]} ${y}` : MONTHS[Number(m) - 1];
};
/** "Nov ’26" for tight chart axes; the apostrophe keeps it from reading as a date. */
export const monthTick = (ym: string) => {
  const [y, m] = ym.split('-');
  return `${MONTHS[Number(m) - 1]} \u2019${y.slice(2)}`;
};
export const dateLabel = (day: number) => {
  const d = new Date(day * 86_400_000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
};
export const shortDate = (day: number) => {
  const d = new Date(day * 86_400_000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};

/* ---------- Display names ---------- */

/** Brands whose own casing a simple title case would get wrong. Keys are the upper-case form. */
const BRAND_CASE: Record<string, string> = {
  OPENAI: 'OpenAI',
  DOORDASH: 'DoorDash',
  YOUTUBE: 'YouTube',
  PAYPAL: 'PayPal',
  EBAY: 'eBay',
  ICLOUD: 'iCloud',
  ITUNES: 'iTunes',
  IPHONE: 'iPhone',
  GOFUNDME: 'GoFundMe',
  LINKEDIN: 'LinkedIn',
  GITHUB: 'GitHub',
  JETBLUE: 'JetBlue',
  WALMART: 'Walmart',
  MCDONALDS: 'McDonalds',
  AMPM: 'ampm',
  STEAMGAMES: 'Steam Games',
  HBO: 'HBO',
  BBC: 'BBC',
  ATT: 'AT&T',
  // Company suffixes with no vowel that are words, not initialisms.
  LTD: 'Ltd',
  PTY: 'Pty',
};
/** Short words kept lower case inside a name ("Trattoria da Romano", "GoFundMe for Marias"). */
const SMALL = new Set(['a', 'an', 'and', 'at', 'by', 'da', 'de', 'del', 'der', 'di', 'du', 'for', 'in', 'of', 'on', 'the', 'to', 'van', 'von', 'y']);
const VOWEL = /[AEIOUY]/;
/** Initialisms that contain a vowel, so the rule below would not catch them. */
const UPPER = new Set(['ATM', 'IRS', 'DMV', 'AMC', 'REI', 'BART', 'IKEA', 'USA', 'EU', 'UK', 'ABN', 'AMRO', 'ING', 'ANZ', 'SBI', 'ICICI', 'IDFC', 'UBL', 'USAA', 'BBVA', 'KFC', 'IHOP', 'UPS', 'USPS', 'AARP', 'AIG', 'APR', 'POS', 'ACH', 'ID', 'NA', 'LLC', 'INC']);
/** Two-letter words that are words; any other two-letter token is a code (CA, SF, EZ) and stays upper case. */
const TWO = new Set(['AN', 'AS', 'AT', 'BY', 'DA', 'DE', 'DI', 'DO', 'DU', 'EL', 'GO', 'IN', 'IS', 'IT', 'LA', 'LE', 'MY', 'NO', 'OF', 'ON', 'OR', 'TO', 'UP', 'WE']);

function caseWord(w: string, first: boolean): string {
  if (!w) return w;
  const brand = BRAND_CASE[w.replace(/[^A-Z0-9&]/g, '')];
  if (brand && /^[A-Z0-9&'.-]+$/.test(w)) return brand;
  // Initialisms and codes stay as they are: PG&E, CVS, ATM, IRS, store numbers.
  if (UPPER.has(w.replace(/[^A-Z]/g, '')) && /^[A-Z.]+$/.test(w)) return w;
  if (w.includes('&') || /\d/.test(w) || (w.length <= 4 && !VOWEL.test(w)) || (w.length === 2 && !TWO.has(w))) return w;
  if (w.includes('-')) return w.split('-').map((p, i) => caseWord(p, first && i === 0)).join('-');
  const lower = w.toLowerCase();
  if (!first && SMALL.has(lower)) return lower;
  if (/^MC[A-Z]{2,}/.test(w)) return `Mc${w[2]}${w.slice(3).toLowerCase()}`;
  // Capitalise after an apostrophe only for O'Name, not for possessives (Joe's).
  if (/^O'[A-Z]/.test(w)) return `O'${w[2]}${w.slice(3).toLowerCase()}`;
  return lower.replace(/^[a-zà-ÿ]/, (c) => c.toUpperCase());
}

/**
 * A merchant name as people write it, for display only: "BLUE BOTTLE COFFEE" becomes "Blue Bottle Coffee".
 * Names that already use lower case are shown exactly as imported, and the stored value never changes.
 */
export function displayName(name: string): string {
  if (!name || /[a-zß-ÿ]/.test(name)) return name;
  let i = 0;
  return name.replace(/\S+/g, (w) => caseWord(w, i++ === 0));
}

/** Text that quotes a merchant (an alert title) with the merchant written for display. */
export function withDisplayName(text: string, merchant: string): string {
  if (!merchant || !text.includes(merchant)) return text;
  return text.split(merchant).join(displayName(merchant));
}

/** A count with its noun: "1 alert", "8 alerts". */
export const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

/** The link from the overview to the Alerts tab, worded for the number of open alerts. */
export const allAlertsLabel = (n: number) => (n === 1 ? 'See the alert' : `All ${plural(n, 'alert')}`);

/** The message after a category is confirmed or changed, naming the merchant as it is shown on the row. */
export function correctionMessage(merchant: string, label: string, confirmOnly: boolean, followers: number): string {
  const head = `${displayName(merchant)} ${confirmOnly ? 'is confirmed as' : 'is now filed under'} ${label}.`;
  if (!followers) return head;
  return `${head} ${plural(followers, 'other transaction')} from this merchant ${followers === 1 ? 'follows' : 'follow'} it.`;
}
