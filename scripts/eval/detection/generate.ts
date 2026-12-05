/**
 * Ground-truth ledgers for the recurring-payment and alert detectors.
 *
 * Each seed draws one fictional household and writes 6 to 24 months of bank
 * lines for it, the way a bank export would show them, together with the truth:
 * which lines belong to which recurring series (and on what schedule), and which
 * lines are planted problems that an alert should catch.
 *
 * The noise model is written down here so it can be argued with:
 *  - Posting dates drift 0 to 3 days after the charge, and banks that do not
 *    post on weekends or public holidays (US or UK calendar) move them to the
 *    next business day; payroll moves to the business day before.
 *  - A charge on the 29th to 31st falls on the last day of shorter months.
 *  - Recurring charges are sometimes skipped (a failed card, a paused plan),
 *    start part-way through with a free or cheap trial, stop part-way through,
 *    and change price once or twice.
 *  - Several subscriptions can share one merchant (Apple, Google, Amazon),
 *    and Amazon subscriptions share the merchant with ordinary shopping.
 *  - Utility bills vary with the season and with usage; phone bills move by
 *    small taxes; card payments vary a lot.
 *  - Ordinary spending includes habits on a fixed weekday (a Saturday grocery
 *    shop), identical small repeat purchases (two transit fares, two coffees),
 *    refunds, holiday-season shopping, and large legitimate one-offs.
 *
 * Planted problems: duplicate charges (some refunded later), a charge several
 * times what a merchant usually takes, a large charge at a merchant never seen
 * before, bank fees, and subscription price increases. Large legitimate
 * one-offs and trial conversions are marked neutral: an alert on them is
 * reasonable but is not counted as a catch.
 *
 * Every name is invented or generic, every amount is random, and nothing here
 * describes a real person.
 */
import { DAY_MS } from '../../../src/core/types';

export type TruthCadence = 'weekly' | 'biweekly' | 'semimonthly' | 'fourweekly' | 'monthly' | 'quarterly' | 'semiannual' | 'annual';
export const TRUTH_CADENCES: TruthCadence[] = ['weekly', 'biweekly', 'semimonthly', 'fourweekly', 'monthly', 'quarterly', 'semiannual', 'annual'];
export const PERIOD_DAYS: Record<TruthCadence, number> = { weekly: 7, biweekly: 14, semimonthly: 15.22, fourweekly: 28, monthly: 30.44, quarterly: 91.31, semiannual: 182.62, annual: 365.25 };
/** Fewest charges from which a schedule can be recognised at all; shorter series are not counted against recall. */
export const MIN_EVENTS: Record<TruthCadence, number> = { weekly: 4, biweekly: 3, semimonthly: 4, fourweekly: 3, monthly: 3, quarterly: 2, semiannual: 2, annual: 2 };

export type TruthAnomaly = 'duplicate' | 'overcharge' | 'unfamiliar' | 'fee';

export interface GenRow {
  date: number;
  description: string;
  amount: number;
  series?: string;
  anomaly?: TruthAnomaly;
  /** A legitimate charge that an alert may reasonably mention (a large one-off, a trial ending). */
  neutral?: string;
}

export interface TruthSeries {
  id: string;
  label: string;
  cadence: TruthCadence;
  direction: 'in' | 'out';
  kind: 'subscription' | 'bill' | 'income' | 'transfer';
  /** Amounts move a lot from charge to charge (card payments): finding it is fine, missing it is not counted. */
  optional: boolean;
  variable: boolean;
  /** Price now (fixed series) or typical amount (variable series). */
  amount: number;
  stopped: boolean;
  /** Price rises in a fixed-price series with at least two charges in the window at the old price. */
  increases: { date: number; from: number; to: number }[];
  /** True when the most recent price change in the window is one of `increases` (a later cut cancels it). */
  lastStepIsIncrease: boolean;
}

export interface Ledger {
  seed: number;
  region: 'US' | 'UK';
  start: number;
  end: number;
  rows: GenRow[];
  series: TruthSeries[];
}

// ---------------------------------------------------------------------------
type Rng = () => number;
function mulberry(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ymd = (d: number) => {
  const x = new Date(d * DAY_MS);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth(), day: x.getUTCDate(), dow: x.getUTCDay() };
};
const dayOf = (y: number, m: number, d: number) => Math.floor(Date.UTC(y, m, d) / DAY_MS);
const lastOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
/** Day `d` of month `m`, clamped to the month's length (a charge on the 31st lands on the 30th or 28th). */
const clampDay = (y: number, m: number, d: number) => {
  const yy = y + Math.floor(m / 12);
  const mm = ((m % 12) + 12) % 12;
  return dayOf(yy, mm, Math.min(d, lastOfMonth(yy, mm)));
};
const nthWeekday = (y: number, m: number, dow: number, n: number) => {
  const first = dayOf(y, m, 1);
  const off = (dow - ymd(first).dow + 7) % 7;
  if (n > 0) return first + off + (n - 1) * 7;
  const last = dayOf(y, m, lastOfMonth(y, m));
  return last - ((ymd(last).dow - dow + 7) % 7);
};
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return dayOf(y, month - 1, day);
}
const observed = (d: number) => (ymd(d).dow === 6 ? d - 1 : ymd(d).dow === 0 ? d + 1 : d);
function holidays(region: 'US' | 'UK', y: number): number[] {
  if (region === 'US')
    return [observed(dayOf(y, 0, 1)), nthWeekday(y, 0, 1, 3), nthWeekday(y, 1, 1, 3), nthWeekday(y, 4, 1, -1), observed(dayOf(y, 5, 19)), observed(dayOf(y, 6, 4)), nthWeekday(y, 8, 1, 1), nthWeekday(y, 9, 1, 2), observed(dayOf(y, 10, 11)), nthWeekday(y, 10, 4, 4), observed(dayOf(y, 11, 25))];
  const e = easter(y);
  const xmas = dayOf(y, 11, 25);
  const xd = ymd(xmas).dow;
  return [observed(dayOf(y, 0, 1)), e - 2, e + 1, nthWeekday(y, 4, 1, 1), nthWeekday(y, 4, 1, -1), nthWeekday(y, 7, 1, -1), xd === 6 ? xmas + 2 : xd === 0 ? xmas + 1 : xmas, xd === 5 ? xmas + 3 : xd === 6 ? xmas + 3 : xd === 0 ? xmas + 2 : xmas + 1];
}

// ---------------------------------------------------------------------------
// Catalogue. Names are generic or invented; descriptors imitate how banks print card and ACH lines.
const ref = (r: Rng, n = 8) => Array.from({ length: n }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(r() * 32)]).join('');
const digits = (r: Rng, n: number) => Array.from({ length: n }, () => Math.floor(r() * 10)).join('');

interface SubSpec {
  label: string;
  price: number;
  cadence: TruthCadence;
  desc: (r: Rng) => string;
  group?: string;
}
const SUBS: SubSpec[] = [
  { label: 'Video streaming', price: 15.49, cadence: 'monthly', desc: () => 'NETFLIX.COM 866-579-7172 CA' },
  { label: 'Music streaming', price: 10.99, cadence: 'monthly', desc: (r) => `SPOTIFY USA ${ref(r, 10)}` },
  { label: 'Family streaming', price: 13.99, cadence: 'monthly', desc: () => 'DISNEY PLUS 888-905-7888 CA' },
  { label: 'TV streaming', price: 17.99, cadence: 'monthly', desc: (r) => `HULU ${digits(r, 6)} HULU.COM/BILLCA` },
  { label: 'Cloud storage', price: 2.99, cadence: 'monthly', desc: () => 'APPLE.COM/BILL 866-712-7753 CA', group: 'apple' },
  { label: 'Apple music', price: 10.99, cadence: 'monthly', desc: () => 'APPLE.COM/BILL 866-712-7753 CA', group: 'apple' },
  { label: 'Apple TV', price: 9.99, cadence: 'monthly', desc: () => 'APPLE.COM/BILL 866-712-7753 CA', group: 'apple' },
  { label: 'Video premium', price: 13.99, cadence: 'monthly', desc: () => 'GOOGLE *YouTubePremium g.co/helppay#', group: 'google' },
  { label: 'Google storage', price: 1.99, cadence: 'monthly', desc: () => 'GOOGLE *Google One g.co/helppay#', group: 'google' },
  { label: 'Shopping membership', price: 14.99, cadence: 'monthly', desc: (r) => `AMAZON PRIME*${ref(r, 9)} AMZN.COM/BILL WA` },
  { label: 'Ebook plan', price: 11.99, cadence: 'monthly', desc: (r) => `AMAZON DIGITAL SVCS ${ref(r, 9)} KINDLE UNLTD`, group: 'amazon' },
  { label: 'Design software', price: 22.99, cadence: 'monthly', desc: (r) => `ADOBE *CREATIVE CLD ${ref(r, 6)} SAN JOSE CA` },
  { label: 'Office suite', price: 99.99, cadence: 'annual', desc: (r) => `MICROSOFT*365 FAMILY ${ref(r, 7)} MSBILL.INFO WA` },
  { label: 'File sync', price: 119.88, cadence: 'annual', desc: () => 'DROPBOX*PLUS DROPBOX.COM CA' },
  { label: 'AI assistant', price: 20, cadence: 'monthly', desc: (r) => `OPENAI *CHATGPT SUBSCR ${ref(r, 6)} SAN FRANCISCO` },
  { label: 'News', price: 4.25, cadence: 'weekly', desc: () => 'NYTIMES*DIGITAL SUBSCR NEW YORK NY' },
  { label: 'Language app', price: 84.99, cadence: 'annual', desc: () => 'DUOLINGO*PLUS PITTSBURGH PA' },
  { label: 'Audiobooks', price: 14.95, cadence: 'monthly', desc: (r) => `AUDIBLE*${ref(r, 9)} AMZN.COM/BILL NJ` },
  { label: 'Game pass', price: 16.99, cadence: 'monthly', desc: (r) => `MICROSOFT*XBOX ${ref(r, 8)} MSBILL.INFO` },
  { label: 'Console online', price: 24.99, cadence: 'quarterly', desc: () => 'PLAYSTATION NETWORK 877-971-7669 CA' },
  { label: 'VPN', price: 59.88, cadence: 'semiannual', desc: () => 'NORDSEC*VPN SERVICE 2063127690 NV' },
  { label: 'Web domain', price: 15.98, cadence: 'annual', desc: (r) => `NAMECHEAP.COM* ${ref(r, 7)} PHOENIX AZ` },
  { label: 'Warehouse membership', price: 65, cadence: 'annual', desc: () => 'COSTCO *ANNUAL RENEWAL 800-774-2678 WA' },
  { label: 'Meal kit', price: 69.93, cadence: 'weekly', desc: (r) => `HELLOFRESH ${ref(r, 8)} NEW YORK NY` },
  { label: 'Gym', price: 24.99, cadence: 'monthly', desc: () => 'PLANET FITNESS CLUB FEES 603-750-0001 NH' },
  { label: 'Creator support', price: 5, cadence: 'monthly', desc: (r) => `PATREON* MEMBERSHIP ${ref(r, 6)} INTERNET` },
  { label: 'Fitness app', price: 79.99, cadence: 'annual', desc: () => 'STRAVA INC SAN FRANCISCO CA' },
  { label: 'Photo storage', price: 9.99, cadence: 'fourweekly', desc: (r) => `PHOTOVAULT*PLAN ${ref(r, 6)} LONDON` },
  { label: 'Lawn care', price: 45, cadence: 'biweekly', desc: () => 'GREENSWARD LAWN SERVICE' },
  { label: 'Cleaner', price: 120, cadence: 'biweekly', desc: () => 'SPARKLE HOME CLEANING LLC' },
];

interface Habit {
  desc: (r: Rng) => string;
  median: number;
  sigma: number;
  /** Average days between visits. */
  every: number;
  /** Visits on one weekday, like a Saturday grocery shop. */
  weekday?: number;
  /** The same price every time (a set coffee order, a fare). */
  fixed?: boolean;
  /** Sometimes two identical purchases on one day. */
  pairs?: number;
}
const HABITS: Habit[] = [
  { desc: (r) => `TRADER JOE S #${digits(r, 3)} PORTLAND OR`, median: 68, sigma: 0.45, every: 9 },
  { desc: (r) => `SAFEWAY #${digits(r, 4)} SEATTLE WA`, median: 85, sigma: 0.5, every: 8 },
  { desc: (r) => `KROGER #${digits(r, 3)}`, median: 112, sigma: 0.32, every: 7, weekday: 6 },
  { desc: (r) => `SQ *BLUE KETTLE COFFEE ${digits(r, 4)}`, median: 5.75, sigma: 0, every: 2.2, fixed: true, pairs: 0.06 },
  { desc: () => 'METRO TRANSIT FARE', median: 2.75, sigma: 0, every: 2, fixed: true, pairs: 0.5 },
  { desc: (r) => `TST* LUNA TAQUERIA ${digits(r, 3)}`, median: 18, sigma: 0.35, every: 11 },
  { desc: (r) => `PIZZERIA ROMA ${digits(r, 4)}`, median: 32, sigma: 0.3, every: 16 },
  { desc: (r) => `SHELL OIL ${digits(r, 11)}`, median: 46, sigma: 0.25, every: 9 },
  { desc: (r) => `CHEVRON ${digits(r, 7)}`, median: 41, sigma: 0.25, every: 12 },
  { desc: (r) => `UBER *TRIP ${ref(r, 6)} HELP.UBER.COM`, median: 17, sigma: 0.5, every: 10 },
  { desc: (r) => `AMZN Mktp US*${ref(r, 9)}`, median: 31, sigma: 0.8, every: 6 },
  { desc: (r) => `TARGET T-${digits(r, 4)}`, median: 48, sigma: 0.6, every: 14 },
  { desc: (r) => `CVS/PHARMACY #${digits(r, 5)}`, median: 19, sigma: 0.55, every: 17 },
  { desc: (r) => `CINEMARK THEATRES ${digits(r, 4)}`, median: 28, sigma: 0.3, every: 30 },
  { desc: (r) => `PAPERLEAF BOOKS ${digits(r, 3)}`, median: 24, sigma: 0.4, every: 35 },
  { desc: (r) => `ATM WITHDRAWAL ${digits(r, 6)} MAIN ST`, median: 80, sigma: 0.4, every: 20 },
];

const ONE_OFFS = [
  { desc: (r: Rng) => `DELTA AIR LINES ${digits(r, 13)} ATLANTA`, lo: 280, hi: 980 },
  { desc: (r: Rng) => `IKEA ${digits(r, 3)} RENTON WA`, lo: 350, hi: 1400 },
  { desc: (r: Rng) => `BEST BUY ${digits(r, 8)}`, lo: 300, hi: 1500 },
  { desc: () => 'NORTHSIDE VETERINARY CLINIC', lo: 220, hi: 900 },
  { desc: (r: Rng) => `MARRIOTT HOTELS ${digits(r, 6)}`, lo: 300, hi: 1100 },
  { desc: () => 'CITY AUTO REPAIR', lo: 250, hi: 1300 },
];

const UNFAMILIAR = ['WWW.GADGETRIX-SHOP.XYZ', 'INTL TXN ZHONGSHAN ELEC CO', 'PAYSAFE*DIGITAL GOODS LT', 'SP * LUXEWATCH OUTLET', 'MERCH*QWIKBUY 4421 NL', 'CRYPTOFLASH EXCHANGE MT', 'GLOBAL TICKETS LTD RO'];

// ---------------------------------------------------------------------------
export function generateLedger(seed: number): Ledger {
  const r = mulberry(seed * 7919 + 17);
  const pick = <T>(xs: readonly T[]) => xs[Math.floor(r() * xs.length)];
  const chance = (p: number) => r() < p;
  const between = (lo: number, hi: number) => lo + r() * (hi - lo);
  const cents = (x: number) => Math.round(x * 100) / 100;
  const normal = () => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

  const region: 'US' | 'UK' = chance(0.75) ? 'US' : 'UK';
  const months = pick([6, 9, 12, 12, 12, 18, 24]);
  const end = dayOf(2025, 0, 1) + Math.floor(r() * 540);
  const e = ymd(end);
  const start = dayOf(e.y, e.m - months, e.day) + 1;
  const postsWeekends = chance(0.4);
  const skipRate = pick([0, 0.01, 0.02, 0.04]);
  const hol = new Set<number>();
  for (let y = ymd(start).y - 1; y <= e.y + 1; y++) for (const h of holidays(region, y)) hol.add(h);
  const business = (d: number) => ymd(d).dow !== 0 && ymd(d).dow !== 6 && !hol.has(d);
  const nextBusiness = (d: number) => {
    while (!business(d)) d++;
    return d;
  };
  const prevBusiness = (d: number) => {
    while (!business(d)) d--;
    return d;
  };
  const cardPost = (d: number) => {
    const u = r();
    let p = d + (u < 0.6 ? 0 : u < 0.85 ? 1 : u < 0.95 ? 2 : 3);
    if (!postsWeekends) p = nextBusiness(p);
    return p;
  };

  const rows: GenRow[] = [];
  const series: TruthSeries[] = [];
  const add = (row: GenRow) => {
    if (row.date >= start && row.date <= end && Math.abs(row.amount) >= 0.01) rows.push({ ...row, amount: cents(row.amount) });
  };

  /** Scheduled dates of a cadence from `from` to `to`, before posting rules. */
  const schedule = (c: TruthCadence, from: number, to: number, anchorDay: number): number[] => {
    const out: number[] = [];
    const f = ymd(from);
    if (c === 'weekly' || c === 'biweekly' || c === 'fourweekly') {
      const step = c === 'weekly' ? 7 : c === 'biweekly' ? 14 : 28;
      for (let d = from + Math.floor(r() * step); d <= to; d += step) out.push(d);
    } else if (c === 'semimonthly') {
      for (let k = 0; ; k++) {
        const a = clampDay(f.y, f.m + k, 15);
        const b = clampDay(f.y, f.m + k, 31);
        if (a > to) break;
        if (a >= from) out.push(a);
        if (b >= from && b <= to) out.push(b);
      }
    } else {
      const step = c === 'monthly' ? 1 : c === 'quarterly' ? 3 : c === 'semiannual' ? 6 : 12;
      const offset = Math.floor(r() * step);
      for (let k = offset - step; ; k += step) {
        const d = clampDay(f.y, f.m + k, anchorDay);
        if (d > to) break;
        if (d >= from) out.push(d);
      }
    }
    return out;
  };

  let sid = 0;
  /** One recurring series with trials, skips, pauses, a stop and price changes. */
  const addSeries = (o: {
    label: string;
    cadence: TruthCadence;
    direction: 'in' | 'out';
    kind: TruthSeries['kind'];
    price: number;
    desc: (r: Rng) => string;
    posting: 'card' | 'ach' | 'payroll';
    variable?: (date: number, base: number) => number;
    optional?: boolean;
    canStop?: boolean;
    canStartLate?: boolean;
    priceChanges?: boolean;
    trial?: boolean;
  }) => {
    const id = `s${sid++}`;
    const anchor = 1 + Math.floor(r() * 28) + (chance(0.08) ? 3 : 0);
    const lateStart = o.canStartLate && chance(0.2);
    const from = lateStart ? start + Math.floor(r() * (end - start) * 0.5) : start - Math.floor(PERIOD_DAYS[o.cadence]);
    const stopped = o.canStop !== false && chance(0.12);
    const to = stopped ? from + Math.max(PERIOD_DAYS[o.cadence] * 2, Math.floor((end - from) * between(0.4, 0.8))) : end + 1;
    let dates = schedule(o.cadence, Math.max(from, start - 400), Math.min(to, end), anchor);
    // a paused plan: a few periods missing in a row
    if (o.kind === 'subscription' && chance(0.06) && dates.length > 8) {
      const at = 2 + Math.floor(r() * (dates.length - 6));
      dates.splice(at, 2 + Math.floor(r() * 2));
    }
    dates = dates.filter((_, i) => i === 0 || !chance(skipRate));
    let price = o.price * between(0.9, 1.1);
    price = o.variable ? price : Math.floor(price) + (price % 1 < 0.5 ? 0.49 : 0.99);
    // price steps: decide them up front, on the scheduled dates
    const steps = new Map<number, number>();
    if (o.priceChanges && !o.variable && dates.length >= 4 && chance(0.3)) steps.set(2 + Math.floor(r() * (dates.length - 3)), between(1.06, 1.25));
    if (o.priceChanges && !o.variable && dates.length >= 10 && chance(0.08)) steps.set(2 + Math.floor(r() * (dates.length - 3)), between(0.8, 0.95));
    const trial = o.trial && lateStart && chance(0.5) ? (chance(0.5) ? 'free' : 'intro') : null;
    const truth: TruthSeries = { id, label: o.label, cadence: o.cadence, direction: o.direction, kind: o.kind, optional: !!o.optional, variable: !!o.variable, amount: 0, stopped: false, increases: [], lastStepIsIncrease: false };
    let current = price;
    let fixedRun = 0; // charges in the window at the current price
    const changes: { date: number; up: boolean; counted: boolean }[] = [];
    let stepPending: { from: number; to: number } | null = null;
    const desc = o.desc;
    dates.forEach((d, i) => {
      if (steps.has(i)) {
        const next = cents(Math.floor(current * steps.get(i)!) + 0.99);
        stepPending = { from: current, to: next };
        current = next;
      }
      let amount = current;
      let neutral: string | undefined;
      if (trial === 'free' && i === 0) return; // a free first period never shows on the statement
      if (trial === 'intro' && i === 0) amount = cents(Math.min(1, current / 4) < 0.99 ? 0.99 : current / 2);
      if (trial && i === 1) neutral = 'trial-conversion';
      if (o.variable) amount = o.variable(d, current);
      const posted = o.posting === 'card' ? cardPost(d) : o.posting === 'payroll' ? prevBusiness(d) : nextBusiness(d);
      add({ date: posted, description: desc(r), amount: o.direction === 'out' ? -amount : amount, series: id, neutral });
      const inWindow = posted >= start && posted <= end;
      if (stepPending && inWindow) {
        const up = stepPending.to > stepPending.from;
        const counted = up && fixedRun >= 2;
        if (counted) truth.increases.push({ date: posted, ...stepPending });
        changes.push({ date: posted, up, counted });
        stepPending = null;
        fixedRun = 0;
      } else if (stepPending) {
        stepPending = null;
        fixedRun = 0;
      }
      if (inWindow && amount === current) fixedRun++;
    });
    truth.lastStepIsIncrease = changes.length > 0 && changes[changes.length - 1].counted;
    const inWindow = rows.filter((x) => x.series === id);
    if (!inWindow.length) return;
    // The first bill of a yearly or half-yearly plan seen in the window is a large charge from a
    // merchant not seen before: an alert on it is reasonable, so it is neutral.
    if (PERIOD_DAYS[o.cadence] >= 180) inWindow[0].neutral ??= 'first-bill';
    const last = inWindow[inWindow.length - 1];
    truth.stopped = stopped && end - last.date > PERIOD_DAYS[o.cadence] * 1.5 + 7;
    // What a person would call the bill's amount: the current price, or for a bill that varies, the typical recent bill.
    truth.amount = o.variable ? median(inWindow.slice(-6).map((x) => Math.abs(x.amount))) : Math.abs(last.amount);
    series.push(truth);
  };

  // ---- income
  const payCadence = region === 'UK' ? pick<TruthCadence>(['monthly', 'monthly', 'fourweekly']) : pick<TruthCadence>(['biweekly', 'biweekly', 'semimonthly', 'monthly']);
  const salary = between(1400, 4200) * (payCadence === 'monthly' ? 2.1 : payCadence === 'fourweekly' ? 1.95 : payCadence === 'semimonthly' ? 1.05 : 1);
  const employer = pick(['NORTHWIND LABS', 'ACME LOGISTICS', 'BLUE HARBOR HEALTH', 'CEDAR & PINE LTD']);
  addSeries({ label: 'Salary', cadence: payCadence, direction: 'in', kind: 'income', price: salary, desc: (rr) => `${employer} PAYROLL PPD ID: ${digits(rr, 7)}`, posting: 'payroll', canStop: false, priceChanges: false, variable: chance(0.3) ? (_d, b) => b * (1 + 0.04 * normal()) : undefined });
  if (chance(0.25)) addSeries({ label: 'Child benefit', cadence: 'fourweekly', direction: 'in', kind: 'income', price: between(90, 200), desc: () => 'HMRC CHILD BENEFIT', posting: 'ach', canStop: false });

  // ---- housing and transfers
  const rent = between(900, 2600);
  addSeries({ label: 'Rent', cadence: 'monthly', direction: 'out', kind: 'bill', price: rent, desc: () => (region === 'UK' ? 'STANDING ORDER LANDLORD RENT' : 'ONLINE TRANSFER TO OAKWOOD PROPERTY MGMT RENT'), posting: 'ach', canStop: false });
  if (chance(0.6)) addSeries({ label: 'Savings', cadence: pick<TruthCadence>(['monthly', 'biweekly']), direction: 'out', kind: 'transfer', price: pick([100, 150, 200, 250, 500]), desc: (rr) => `ONLINE TRANSFER TO SAV XXXXXX${digits(rr, 4)}`, posting: 'ach' });
  if (chance(0.5)) addSeries({ label: 'Card payment', cadence: 'monthly', direction: 'out', kind: 'transfer', price: between(400, 2000), desc: (rr) => `CREDIT CARD AUTOPAY ${digits(rr, 6)}`, posting: 'ach', optional: true, canStop: false, variable: (_d, b) => b * Math.exp(0.6 * normal()) });
  if (chance(0.4)) addSeries({ label: 'Car loan', cadence: 'monthly', direction: 'out', kind: 'bill', price: between(250, 560), desc: () => 'MOTORCREDIT AUTO LOAN PMT', posting: 'ach' });

  // ---- utilities and insurance
  const season = (d: number) => Math.cos((2 * Math.PI * (ymd(d).m - 0.5)) / 12); // +1 in mid-winter, -1 in mid-summer
  addSeries({ label: 'Electricity', cadence: 'monthly', direction: 'out', kind: 'bill', price: between(60, 160), desc: (rr) => `CITY POWER & LIGHT ${digits(rr, 8)}`, posting: 'ach', canStop: false, variable: (d, b) => b * (1 + 0.35 * season(d)) * Math.exp(0.1 * normal()) });
  if (chance(0.6)) addSeries({ label: 'Gas', cadence: 'monthly', direction: 'out', kind: 'bill', price: between(30, 90), desc: () => 'METRO GAS UTILITY', posting: 'ach', canStop: false, variable: (d, b) => b * Math.max(0.3, 1 + 0.6 * season(d)) * Math.exp(0.08 * normal()) });
  addSeries({ label: 'Internet', cadence: 'monthly', direction: 'out', kind: 'bill', price: between(45, 90), desc: () => 'FIBERLINE INTERNET SVC', posting: 'card', priceChanges: true });
  addSeries({ label: 'Phone', cadence: 'monthly', direction: 'out', kind: 'bill', price: between(35, 95), desc: (rr) => `WAVECELL WIRELESS ${digits(rr, 9)}`, posting: 'card', variable: chance(0.5) ? (_d, b) => b + Math.round(normal() * 120) / 100 : undefined, priceChanges: true });
  if (chance(0.5)) addSeries({ label: 'Water', cadence: 'quarterly', direction: 'out', kind: 'bill', price: between(60, 140), desc: () => 'CITY WATER & SEWER', posting: 'ach', variable: (_d, b) => b * Math.exp(0.12 * normal()), canStop: false });
  const insCadence = pick<TruthCadence>(['monthly', 'monthly', 'semiannual', 'annual']);
  addSeries({ label: 'Car insurance', cadence: insCadence, direction: 'out', kind: 'bill', price: between(80, 160) * (insCadence === 'semiannual' ? 6 : insCadence === 'annual' ? 12 : 1), desc: () => 'SAFEROAD INSURANCE PREMIUM', posting: 'ach', priceChanges: true });
  if (chance(0.3)) addSeries({ label: 'HOA dues', cadence: 'quarterly', direction: 'out', kind: 'bill', price: between(150, 450), desc: () => 'LAKEVIEW HOA DUES', posting: 'ach' });
  if (chance(0.3)) addSeries({ label: 'Bank fee', cadence: 'monthly', direction: 'out', kind: 'bill', price: 12, desc: () => 'MONTHLY MAINTENANCE FEE', posting: 'ach', canStop: false });

  // ---- subscriptions
  const nSubs = 3 + Math.floor(r() * 9);
  const chosen = new Set<SubSpec>();
  // households with one Apple or Google plan often have two
  if (chance(0.35)) for (const s of SUBS.filter((x) => x.group === 'apple')) if (chance(0.75)) chosen.add(s);
  if (chance(0.25)) for (const s of SUBS.filter((x) => x.group === 'google')) chosen.add(s);
  while (chosen.size < nSubs) chosen.add(pick(SUBS));
  for (const s of chosen) addSeries({ label: s.label, cadence: s.cadence, direction: 'out', kind: 'subscription', price: s.price, desc: s.desc, posting: 'card', canStartLate: true, priceChanges: true, trial: true });

  // ---- ordinary spending
  const habits = HABITS.filter(() => chance(0.55));
  for (const h of habits) {
    const desc = h.desc(r); // one store per household
    const price = h.fixed ? h.median * between(0.9, 1.2) : h.median;
    if (h.weekday !== undefined) {
      for (let d = start + ((h.weekday - ymd(start).dow + 7) % 7); d <= end; d += 7) if (!chance(0.12)) add({ date: cardPost(d), description: desc, amount: -cents(price * Math.exp(h.sigma * normal())) });
      continue;
    }
    for (let d = start + Math.floor(r() * h.every); d <= end; d += Math.max(1, Math.round(-Math.log(1 - r()) * h.every))) {
      const holiday = ymd(d).m === 11 && /TARGET|AMZN|BOOKS/.test(desc) ? 2.2 : 1; // December shopping
      const amount = h.fixed ? cents(price) : cents(price * holiday * Math.exp(h.sigma * normal()));
      const posted = cardPost(d);
      add({ date: posted, description: desc, amount: -amount });
      if (h.pairs && chance(h.pairs)) add({ date: posted, description: desc, amount: -amount });
      // refunds of shop purchases
      if (/AMZN|TARGET/.test(desc) && amount > 15 && chance(0.06)) add({ date: posted + 3 + Math.floor(r() * 12), description: `${desc} REFUND`, amount });
    }
  }
  // irregular income and transfers
  for (let d = start + 10; d <= end; d += 20 + Math.floor(r() * 50)) add({ date: d, description: `VENMO CASHOUT ${digits(r, 10)}`, amount: cents(between(20, 300)) });
  // large legitimate one-offs
  const nOne = Math.floor(between(0, 3) * (months / 12)) + (chance(0.5) ? 1 : 0);
  for (let k = 0; k < nOne; k++) {
    const o = pick(ONE_OFFS);
    add({ date: cardPost(start + 20 + Math.floor(r() * (end - start - 20))), description: o.desc(r), amount: -cents(between(o.lo, o.hi)), neutral: 'large-one-off' });
  }

  // ---- planted problems
  const spendRows = () => rows.filter((x) => x.amount < -8 && !x.anomaly && !x.neutral && !/TRANSFER|AUTOPAY|PAYROLL|STANDING ORDER|ATM/.test(x.description));
  const nDup = Math.floor(between(0, 3));
  for (let k = 0; k < nDup; k++) {
    const base = pick(spendRows());
    if (!base) break;
    const date = base.date + pick([0, 0, 1, 2]);
    add({ date, description: base.description, amount: base.amount, anomaly: 'duplicate' });
    if (chance(0.4)) add({ date: date + 3 + Math.floor(r() * 8), description: `${base.description} REFUND`, amount: -base.amount });
  }
  // a charge several times what a merchant usually takes (a billing error, a mis-keyed amount)
  if (chance(0.6)) {
    const byDesc = new Map<string, GenRow[]>();
    for (const x of spendRows()) {
      const key = x.description.replace(/[\d#*]+.*$/, '').trim();
      let g = byDesc.get(key);
      if (!g) byDesc.set(key, (g = []));
      g.push(x);
    }
    const pool = [...byDesc.values()].filter((g) => g.length >= 6 && Math.abs(median(g.map((x) => x.amount))) >= 10);
    if (pool.length) {
      const g = pick(pool);
      const at = pick(g.slice(4));
      // Unusual for this merchant: 4 to 9 times its typical charge, and further out for
      // merchants whose charges already vary a lot (where 4 times the median is a normal basket).
      const logs = g.map((x) => Math.log(Math.abs(x.amount)));
      const spread = 1.4826 * median(logs.map((v) => Math.abs(v - median(logs))));
      const times = Math.max(between(4, 9), Math.exp(between(3.5, 4.5) * spread));
      add({ date: at.date + 1, description: at.description, amount: cents(median(g.map((x) => x.amount)) * times), anomaly: 'overcharge' });
    }
  }
  if (chance(0.5)) add({ date: cardPost(start + 45 + Math.floor(r() * Math.max(1, end - start - 45))), description: pick(UNFAMILIAR), amount: -cents(between(180, 1400)), anomaly: 'unfamiliar' });
  const nFee = Math.floor(between(0, 2.5));
  for (let k = 0; k < nFee; k++) {
    const f = pick([
      ['OVERDRAFT FEE FOR A TRANSACTION', 35],
      ['FOREIGN TRANSACTION FEE', between(1, 9)],
      ['LATE FEE PAYMENT', 29],
      ['NSF RETURNED ITEM FEE', 34],
    ] as [string, number][]);
    add({ date: nextBusiness(start + Math.floor(r() * (end - start))), description: f[0], amount: -f[1], anomaly: 'fee' });
  }

  // A monthly account fee is both a recurring charge and a fee worth an alert.
  const feeSeries = new Set(series.filter((x) => x.label === 'Bank fee').map((x) => x.id));
  for (const x of rows) if (x.series && feeSeries.has(x.series)) x.anomaly = 'fee';

  rows.sort((a, b) => a.date - b.date);
  // A series with no line left in the window is dropped.
  const present = new Set(rows.map((x) => x.series).filter(Boolean));
  return { seed, region, start, end, rows, series: series.filter((s) => present.has(s.id)) };
}

function median(xs: number[]) {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
