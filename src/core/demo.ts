/**
 * Synthetic sample statement: 12 months of a fictional person's checking
 * account, written as a messy bank-style CSV so it exercises the real importer.
 * Every name and amount here is made up.
 */
import { DAY_MS, dayISO } from './types';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Row {
  date: number;
  desc: string;
  amount: number;
}

/** @param endDay last day covered (days since epoch). Defaults to the end of last month. */
export function generateDemoCsv(endDay?: number, seed = 7): string {
  const now = new Date();
  const end = endDay ?? Math.floor(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 0) / DAY_MS);
  const endDate = new Date(end * DAY_MS);
  const start = Math.floor(Date.UTC(endDate.getUTCFullYear() - 1, endDate.getUTCMonth() + 1, 1) / DAY_MS);
  const r = rng(seed);
  const pick = <T,>(xs: T[]) => xs[Math.floor(r() * xs.length)];
  const between = (lo: number, hi: number) => Math.round((lo + r() * (hi - lo)) * 100) / 100;
  const rows: Row[] = [];
  const add = (date: number, desc: string, amount: number) => {
    if (date >= start && date <= end) rows.push({ date, desc, amount: Math.round(amount * 100) / 100 });
  };
  const ymd = (d: number) => {
    const x = new Date(d * DAY_MS);
    return { y: x.getUTCFullYear(), m: x.getUTCMonth(), day: x.getUTCDate(), dow: x.getUTCDay() };
  };
  const dayOf = (y: number, m: number, day: number) => Math.floor(Date.UTC(y, m, day) / DAY_MS);
  const mmdd = (d: number) => {
    const { m, day } = ymd(d);
    return `${String(m + 1).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
  };
  const businessDay = (d: number) => {
    const { dow } = ymd(d);
    return dow === 6 ? d - 1 : dow === 0 ? d - 2 : d;
  };

  // Paycheck every other Friday
  let pay = start + ((5 - ymd(start).dow + 7) % 7);
  for (; pay <= end; pay += 14) add(pay, 'DIRECT DEP NORTHWIND LABS PAYROLL PPD ID: 9100045', 2874.32);
  // a raise in the last 4 months
  for (const row of rows) if (row.desc.includes('NORTHWIND') && row.date > end - 120) row.amount = 3031.18;

  for (let d = start; d <= end; d++) {
    const { y, m, day, dow } = ymd(d);
    const mi = (y - ymd(start).y) * 12 + m - ymd(start).m; // month index 0..11
    if (day === 1) {
      add(businessDay(d), 'ONLINE PMT MAPLE COURT APTS RENT WEB ID: 4412398', -1725);
      add(dayOf(y, m, 3), 'GEICO *AUTO 800-841-3000 DC', -128.4);
      add(dayOf(y, m, 5), `PG&E/EZ-PAY ${String(m + 1).padStart(2, '0')}${y % 100} WEB ONLINE`, -(48 + 42 * Math.cos(((m - 0.5) / 12) * 2 * Math.PI) ** 2 + r() * 12));
      add(dayOf(y, m, 7), 'COMCAST CABLE COMM 800-COMCAST CA', -79.99);
      add(dayOf(y, m, 11), 'T-MOBILE*AUTO PAY 800-937-8997 WA', -65);
      add(dayOf(y, m, 9), `NETFLIX.COM 866-579-7172 CA`, mi < 7 ? -15.49 : -17.99);
      add(dayOf(y, m, 14), 'SPOTIFY USA P2C8F1E36A NY', -11.99);
      if (mi < 6) add(dayOf(y, m, 19), 'HULU 877-8244858 CA', -17.99);
      add(dayOf(y, m, 2), 'PLANET FITNESS CLUB FEE NH', -24.99);
      add(dayOf(y, m, 22), 'APPLE.COM/BILL 866-712-7753 CA', -2.99);
      add(dayOf(y, m, 17), 'OPENAI *CHATGPT SUBSCR OPENAI.COM CA', -20);
      add(dayOf(y, m, 25), 'LEMONADE I* RENTERS INS NY', -14.25);
      add(dayOf(y, m, 15), 'ONLINE TRANSFER TO SAV ...4471 REF #IB0H7KL2', -400);
      add(dayOf(y, m, 26), 'CHASE CREDIT CRD AUTOPAY PPD ID: 4760039224', -between(180, 420));
      add(dayOf(y, m, 28), 'NELNET STUDENT LN PAYMENT', -212.5);
      add(dayOf(y, m, 28), 'INTEREST PAYMENT', 0.83 + mi * 0.04);
    }
    // groceries ~ weekly
    if (dow === 0 || (dow === 3 && r() < 0.45)) {
      const store = pick(['WHOLE FOODS MKT #10234 OAKLAND CA', 'TRADER JOE S #128 QPS OAKLAND CA', 'SAFEWAY #1784 BERKELEY CA', 'COSTCO WHSE #0145 RICHMOND CA']);
      add(d, `POS DEBIT ${mmdd(d)} ${store}`, -(store.startsWith('COSTCO') ? between(120, 260) : between(38, 135)));
    }
    // coffee on weekdays
    if (dow >= 1 && dow <= 5 && r() < 0.42) add(d, pick([`SQ *BLUE BOTTLE COFFEE Oakland CA`, `STARBUCKS STORE 05521 OAKLAND CA`, `TST* HIDDEN GROUNDS CAFE Berkeley CA`]), -between(4.5, 8.75));
    // dining out
    if ((dow === 5 || dow === 6) && r() < 0.65)
      add(d, pick(['TST* ZACHARYS PIZZA OAKLAND CA', 'SQ *SOBA ICHI Oakland CA', 'CHIPOTLE 1924 BERKELEY CA', 'DOORDASH*THAI HOUSE SAN FRANCISCO CA', 'UBER *EATS PENDING help.uber.com CA', 'THE TRAPPIST OAKLAND CA', 'SWEETGREEN BERKELEY CA']), -between(16, 68));
    if (dow >= 1 && dow <= 4 && r() < 0.12) add(d, pick(['MCDONALD S F12345 EMERYVILLE CA', 'SUBWAY 04431 OAKLAND CA', 'SQ *TACO TRUCK OAKLAND CA']), -between(8, 15));
    // fuel and transport
    if (dow === 2 && r() < 0.55) add(d, pick(['SHELL OIL 57444170900 OAKLAND CA', 'CHEVRON 0206719 BERKELEY CA', 'ARCO#82354 AMPM EMERYVILLE CA']), -between(38, 66));
    if (r() < 0.06) add(d, pick(['UBER *TRIP HELP.UBER.COM CA', 'LYFT *RIDE THU 8PM', 'BART-CLIPPER CARD SF CA']), -between(9, 34));
    if (r() < 0.04) add(d, 'PARKMOBILE 877-727-5718 GA', -between(3, 14));
    // shopping
    if (r() < 0.09) add(d, `AMZN Mktp US*${Math.floor(r() * 1e9).toString(36).toUpperCase()} Amzn.com/bill WA`, -between(11, 95));
    if (r() < 0.035) add(d, pick(['TARGET 00027541 OAKLAND CA', 'IKEA EAST PALO ALTO CA', 'REI #91 BERKELEY CA', 'UNIQLO SF CA', 'HOME DEPOT #0628 EMERYVILLE CA']), -between(25, 140));
    // pharmacy / personal
    if (r() < 0.03) add(d, pick(['CVS/PHARMACY #09112 OAKLAND CA', 'WALGREENS #4431 BERKELEY CA']), -between(8, 42));
    if (day === 12 && mi % 2 === 0) add(d, 'SQ *ROCKRIDGE BARBER Oakland CA', -38);
    // entertainment
    if (r() < 0.02) add(d, pick(['AMC ONLINE 1124 KANSAS CITY MO', 'STEAMGAMES.COM 4259522985 WA', 'TICKETMASTER* EVENT 800-653-8000 CA']), -between(14, 85));
    // ATM
    if (day === 20 && mi % 3 === 1) add(d, 'ATM WITHDRAWAL 004412 4TH ST & BROADWAY OAKLAND CA', -100);
    // Venmo
    if (r() < 0.035) add(d, pick(['VENMO PAYMENT 1031827364 WEB ID: 3264681992', 'ZELLE TO JORDAN K ON 0312 REF # PP0FWRX4']), -between(15, 90));
    if (r() < 0.015) add(d, 'VENMO CASHOUT PPD ID: 5264681991', between(20, 120));
  }

  const s = ymd(start);
  const at = (mi: number, day: number) => dayOf(s.y, s.m + mi, day);
  // annual and quarterly charges
  add(at(1, 8), 'Amazon Prime*2K4L83JX2 Amzn.com/bill WA', -139);
  add(at(2, 3), 'DROPBOX*1K8QG2 DROPBOX.COM CA', -119.88);
  add(at(0, 21), 'CALIFORNIA DMV REGISTRATION SACRAMENTO CA', -278);
  // travel trip
  add(at(5, 2), 'UNITED 0162334471829 UNITED.COM TX', -412.6);
  add(at(5, 18), 'AIRBNB * HMQ8RZ5W2J AIRBNB.COM CA', -684.2);
  add(at(5, 19), 'FOREIGN TRANSACTION FEE', -3.12);
  add(at(5, 20), 'POS DEBIT TRATTORIA DA ROMANO LISBOA PT', -104.15);
  add(at(5, 20), 'FOREIGN TRANSACTION FEE', -3.12);
  // anomalies baked in so the demo shows them
  add(at(8, 11), 'TST* LA COCINA DE MARIA OAKLAND CA', -486.4); // unusually large dinner
  add(at(9, 4), 'SQ *ROCKRIDGE BARBER Oakland CA', -38); // regular
  add(at(9, 23), 'AMZN Mktp US*7H2P11QK0 Amzn.com/bill WA', -64.99);
  add(at(9, 23), 'AMZN Mktp US*7H2P11QK0 Amzn.com/bill WA', -64.99); // duplicate
  add(at(10, 6), 'BESTBUY.COM 807742218 MN', -1299.99); // big new purchase
  add(at(10, 14), 'OVERDRAFT FEE FOR A $18.40 ITEM', -34);
  add(at(7, 9), 'AMZN Mktp US REFUND*R72JD0 Amzn.com/bill WA', 42.18);
  add(at(3, 15), 'IRS TREAS 310 TAX REF', 1186);
  add(at(6, 28), 'SALE OF OLD BIKE VENMO CASHOUT', 250);
  add(at(4, 10), 'GOFUNDME *HELP FOR MARIAS FAMILY', -50);
  add(at(11, 2), 'RED CROSS DONATION 800-733-2767 DC', -75);
  add(at(2, 27), 'KAISER PERMANENTE COPAY OAKLAND CA', -45);
  add(at(7, 13), 'DENTAL CARE OF OAKLAND CA', -180);
  add(at(1, 25), 'COURSERA *SUBSCRIPTION COURSERA.ORG CA', -59);
  add(at(2, 25), 'COURSERA *SUBSCRIPTION COURSERA.ORG CA', -59);
  add(at(3, 25), 'COURSERA *SUBSCRIPTION COURSERA.ORG CA', -59);
  add(at(4, 25), 'COURSERA *SUBSCRIPTION COURSERA.ORG CA', -59);

  const kept = rows.filter((x) => x.amount !== 0).sort((a, b) => a.date - b.date || a.amount - b.amount);
  let bal = 4210.55;
  const lines = ['Details,Posting Date,Description,Amount,Type,Balance'];
  for (const x of kept) {
    bal += x.amount;
    const iso = dayISO(x.date);
    const us = `${iso.slice(5, 7)}/${iso.slice(8, 10)}/${iso.slice(0, 4)}`;
    const type = x.amount > 0 ? (x.desc.includes('PAYROLL') || x.desc.includes('PPD') ? 'ACH_CREDIT' : 'CREDIT') : x.desc.startsWith('ONLINE') ? 'ACH_DEBIT' : x.desc.includes('ATM') ? 'ATM' : 'DEBIT_CARD';
    const desc = x.desc.includes(',') ? `"${x.desc}"` : x.desc;
    lines.push(`${x.amount > 0 ? 'CREDIT' : 'DEBIT'},${us},${desc},${x.amount.toFixed(2)},${type},${bal.toFixed(2)}`);
  }
  return lines.join('\n') + '\n';
}
