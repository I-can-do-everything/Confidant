/**
 * Turns noisy bank descriptions into a stable merchant key, e.g.
 *   "POS DEBIT 0412 SQ *BLUE BOTTLE COF #123 SAN FRANCISCO CA" -> "BLUE BOTTLE COF"
 *   "NETFLIX.COM 866-579-7172 CA"                              -> "NETFLIX"
 *   "AMZN Mktp US*2K4L83JX2"                                    -> "AMAZON"
 */
import { MAX_DESCRIPTION } from '../../../src/core/types';

const PREFIXES = [
  /^(pos|debit|credit|card|dep|visa|mc|mastercard|purchase|recurring|chkcard|checkcard|dbt|crd|pmt|payment|ach|eft|electronic|online|mobile|web|bill|preauthorized|pre-authorized|direct|withdrawal|deposit|transfer|xfer|trx|txn|ppd|ccd|web id|id)\b[\s:*#-]*/i,
  /^(sq|sqc|tst|sp|py|pp|paypal|apple pay|google pay|gpay|ext|in|dd|so|bp)\s*\*\s*/i,
  /^\d{2}[/-]\d{2}([/-]\d{2,4})?\s+/,
  /^\d{3,}\s+/,
];

// Patterns that look for two words in one description use a bounded gap
// (.{0,40}) rather than .*, which backtracks quadratically on long input.
const ALIASES: [RegExp, string][] = [
  [/\b(online |internal |mobile )?(transfer|xfer|trnsfr)\s+(to|from)\s+(sav|savings)\b/i, 'SAVINGS TRANSFER'],
  [/\b(online |internal |mobile )?(transfer|xfer|trnsfr)\s+(to|from)\s+(chk|checking)\b/i, 'CHECKING TRANSFER'],
  [/\boverdraft\b|\bnsf fee\b/i, 'OVERDRAFT FEE'],
  [/\bforeign (transaction|txn) fee\b|\bfx fee\b/i, 'FOREIGN TRANSACTION FEE'],
  [/\bbest\s*buy\b|\bbestbuy\b/i, 'BEST BUY'],
  [/\bamc\b.{0,40}?\b(theat|online|cinema)/i, 'AMC THEATRES'],
  [/\b(amzn|amazon)\b.{0,40}?prime/i, 'AMAZON PRIME'],
  [/\b(amzn|amazon)\b/i, 'AMAZON'],
  [/\bnetflix\b/i, 'NETFLIX'],
  [/\bspotify\b/i, 'SPOTIFY'],
  [/\b(uber\s*eats|ubereats)\b/i, 'UBER EATS'],
  [/\buber\b/i, 'UBER'],
  [/\blyft\b/i, 'LYFT'],
  [/\bdoordash\b/i, 'DOORDASH'],
  [/\bgrubhub\b/i, 'GRUBHUB'],
  [/\bstarbucks\b/i, 'STARBUCKS'],
  [/\bapple\.com\/bill|\bitunes\b|\bapple com bill\b/i, 'APPLE SERVICES'],
  [/\bgoogle\b.{0,40}?\b(storage|one|youtube)\b|\byoutube\b/i, 'GOOGLE SERVICES'],
  [/\bwal-?mart\b|\bwm supercenter\b/i, 'WALMART'],
  [/\btarget\b/i, 'TARGET'],
  [/\bcostco\b/i, 'COSTCO'],
  [/\bwhole\s*foods|\bwfm\b/i, 'WHOLE FOODS'],
  [/\btrader\s*joe/i, 'TRADER JOES'],
  [/\bshell\b/i, 'SHELL'],
  [/\bchevron\b/i, 'CHEVRON'],
  [/\bexxon|\bmobil\b/i, 'EXXONMOBIL'],
  [/\bvenmo\b/i, 'VENMO'],
  [/\bzelle\b/i, 'ZELLE'],
  [/\bcash\s*app\b|\bsquare cash\b/i, 'CASH APP'],
  [/\bmcdonald/i, 'MCDONALDS'],
  [/\bchipotle/i, 'CHIPOTLE'],
  [/\bcvs\b/i, 'CVS'],
  [/\bwalgreens\b/i, 'WALGREENS'],
  [/\bhome\s*depot\b/i, 'HOME DEPOT'],
  [/\bcomcast|\bxfinity\b/i, 'XFINITY'],
  [/\bverizon\b/i, 'VERIZON'],
  [/\bat\s*&\s*t\b|\batt\b\s*\*?\s*bill/i, 'AT&T'],
  [/\bt-?mobile\b/i, 'T-MOBILE'],
  [/\bplanet fitness\b/i, 'PLANET FITNESS'],
  [/\bopenai\b|\bchatgpt\b/i, 'OPENAI'],
  [/\bdisney\s*\+|\bdisneyplus\b|\bdisney plus\b/i, 'DISNEY+'],
  [/\bhulu\b/i, 'HULU'],
  [/\bhbo\s*max\b|\bmax\.com\b/i, 'MAX'],
  [/\badobe\b/i, 'ADOBE'],
  [/\bmicrosoft\b|\bmsft\b|\bxbox\b/i, 'MICROSOFT'],
  [/\bdropbox\b/i, 'DROPBOX'],
  [/\bairbnb\b/i, 'AIRBNB'],
  [/\bdelta air|\bdelta\.com\b/i, 'DELTA AIR LINES'],
  [/\bunited airlines|\bunited\.com\b/i, 'UNITED AIRLINES'],
  [/\bsouthwest\b/i, 'SOUTHWEST AIRLINES'],
];

const STATES =
  'AL|AK|AZ|AR|CA|CO|CT|DE|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY|DC|ON|BC|QC|AB|UK|GB';

export function normalizeMerchant(description: string): string {
  let s = description.slice(0, MAX_DESCRIPTION).toUpperCase().replace(/[“”"']/g, '').replace(/\s+/g, ' ').trim();
  for (const [re, name] of ALIASES) if (re.test(s)) return name;
  // strip common processor/bank prefixes repeatedly
  for (let k = 0; k < 4; k++) {
    const before = s;
    for (const re of PREFIXES) s = s.replace(re, '');
    if (s === before) break;
  }
  s = s
    .replace(/\bhttps?:\/\/\S+/gi, '')
    .replace(/\b(WWW\.)?([A-Z0-9-]+)\.(COM|NET|ORG|IO|CO|US)\b\S*/g, '$2')
    .replace(/\*\S*/g, ' ') // reference after asterisk: "SPOTIFY*P1234"
    .replace(/#\s*\d+/g, ' ') // store numbers
    .replace(/\b\d{1,2}[/-]\d{1,2}([/-]\d{2,4})?\b/g, ' ') // dates
    .replace(/\b\d{3}[-.\s]?\d{3}[-.\s]?\d{4}\b/g, ' ') // phone numbers
    .replace(/\b(X{2,}|\*{2,})\d+\b/g, ' ') // masked card numbers
    .replace(/\b[A-Z]*\d[A-Z\d]{5,}\b/g, ' ') // reference codes like 2K4L83JX2
    .replace(/\b[A-Z]*\d[A-Z\d]*\b/g, ' ') // anything else containing digits (4TH, F12345)
    .replace(/\b(REF|PPD|CCD|WEB|ID|PENDING|TRN|CONF|AUTH|PURCHASE|ONLINE)\b/g, ' ')
    .replace(new RegExp(`\\s(${STATES})\\s*$`), ' ')
    .replace(/[^A-Z&+ ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // drop a trailing city when there are still many words left
  let words = s.split(' ').filter(Boolean);
  words = words.filter((w, i) => w !== words[i - 1]); // "COURSERA COURSERA"
  if (words.length > 3) words = words.slice(0, 3);
  while (words.length > 1 && /^(OF|THE|DE|DA|DEL|LA|AND|FOR|&|AT|IN)$/.test(words[words.length - 1])) words.pop();
  s = words.join(' ');
  return s || description.slice(0, 24).toUpperCase().trim();
}

/** Tokens used as ML features: words of the merchant + char trigrams. */
export function featureTokens(description: string, merchant: string, amount: number): string[] {
  const words = (description + ' ' + merchant)
    .toLowerCase()
    .replace(/[^a-z& ]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
  const toks = new Set<string>();
  for (const w of words) toks.add(`w:${w}`);
  const m = ` ${merchant.toLowerCase()} `;
  for (let i = 0; i < m.length - 2; i++) toks.add(`c:${m.slice(i, i + 3)}`);
  toks.add(`merchant:${merchant}`);
  // amount buckets help separate e.g. rent from coffee
  const a = Math.abs(amount);
  toks.add(`sign:${amount >= 0 ? 'in' : 'out'}`);
  toks.add(`amt:${a < 10 ? 'xs' : a < 40 ? 's' : a < 150 ? 'm' : a < 600 ? 'l' : a < 2000 ? 'xl' : 'xxl'}`);
  if (Math.abs(a - Math.round(a)) < 0.001 && a >= 100) toks.add('amt:round');
  return [...toks];
}
