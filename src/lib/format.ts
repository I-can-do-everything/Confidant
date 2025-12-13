let currency = 'USD';
let fmt0 = new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 });
let fmt2 = new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const CURRENCIES = ['USD', 'EUR', 'GBP', 'CAD', 'AUD', 'NZD', 'CHF', 'INR', 'JPY', 'SGD', 'ZAR', 'BRL', 'MXN'];

export function setCurrency(c: string) {
  currency = c;
  fmt0 = new Intl.NumberFormat('en-US', { style: 'currency', currency, maximumFractionDigits: 0 });
  fmt2 = new Intl.NumberFormat('en-US', { style: 'currency', currency, minimumFractionDigits: c === 'JPY' ? 0 : 2, maximumFractionDigits: c === 'JPY' ? 0 : 2 });
}

/** Absolute amount with currency symbol. */
export const money = (x: number, cents = false) => (cents ? fmt2 : fmt0).format(Math.abs(x));
/** Signed: "+$1,200" / "−$45.10". */
export const signedMoney = (x: number, cents = true) => `${x < 0 ? '−' : '+'}${money(x, cents)}`;
export const compactMoney = (x: number) => {
  const a = Math.abs(x);
  const sym = fmt0.formatToParts(0).find((p) => p.type === 'currency')?.value ?? '';
  if (a >= 1e6) return `${x < 0 ? '−' : ''}${sym}${(a / 1e6).toFixed(1)}M`;
  if (a >= 1e4) return `${x < 0 ? '−' : ''}${sym}${(a / 1e3).toFixed(0)}k`;
  if (a >= 1e3) return `${x < 0 ? '−' : ''}${sym}${(a / 1e3).toFixed(1)}k`;
  return `${x < 0 ? '−' : ''}${sym}${a.toFixed(0)}`;
};
export const pct = (x: number, d = 0) => (Number.isFinite(x) ? `${(x * 100).toFixed(d)}%` : '–');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const monthLabel = (ym: string, withYear = true) => {
  const [y, m] = ym.split('-');
  return withYear ? `${MONTHS[Number(m) - 1]} ${y.slice(2)}` : MONTHS[Number(m) - 1];
};
export const dateLabel = (day: number) => {
  const d = new Date(day * 86_400_000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
};
export const shortDate = (day: number) => {
  const d = new Date(day * 86_400_000);
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
};
