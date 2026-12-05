/** The models compared by npm run eval. */
import { Categorizer, seedExamples, type Calibration } from '../../src/core/classifier';
import { features, normalizeMerchant } from '../../src/core/merchant';
import { Categorizer as CategorizerV1 } from './baseline/classifier';
import type { Row } from './dataset';
import type { Candidate } from './protocol';

const toExample = (r: Row) => ({ description: r.text, amount: r.amount, category: r.label, weight: r.kind === 'txn' ? 2 : 1 });

/** Confidant 1.0 as shipped: Naive Bayes on the seed list only. */
export const v1: Candidate = {
  name: 'v1: Naive Bayes, seed list only (shipped baseline)',
  fit(_train, allow) {
    const m = new CategorizerV1([], [], allow);
    return (t, a) => m.predict(t, a);
  },
};

/** The same 1.0 model and features, given the new training data. Shows how much comes from data alone. */
export const v1Data: Candidate = {
  name: 'v1 model + new training data',
  fit(train, allow) {
    const m = new CategorizerV1([], train.map((r) => ({ description: r.text, amount: r.amount ?? 0, category: r.label })), allow);
    return (t, a) => m.predict(t, a);
  },
};

/** The 2.0 model (src/core/classifier.ts): new features, weighting, direction rule, more data. */
export function v2(calibration: Calibration | null): Candidate {
  return {
    name: calibration ? 'v2: Naive Bayes, new features and data, calibrated' : 'v2: Naive Bayes, new features and data (raw confidence)',
    fit(train, allow) {
      const m = new Categorizer([], { corpus: train.map(toExample), keepSeed: allow, calibration });
      return (t, a) => m.predict(t, a);
    },
  };
}

const softmax = (z: number[]) => {
  const m = Math.max(...z);
  const e = z.map((x) => Math.exp(x - m));
  const s = e.reduce((a, b) => a + b, 0);
  return e.map((x) => x / s);
};

/**
 * Multinomial logistic regression on the same features plus character 4-grams
 * of each word, L2-normalised, trained with AdaGrad. Measured as a candidate; see
 * EVALUATION.md for why it was not shipped.
 */
export const logreg: Candidate = {
  name: 'logistic regression, same features + word 4-grams',
  fit(train, allow) {
    const rows = [...seedRows(allow), ...train.map(toExample)];
    const labels = [...new Set(rows.map((r) => r.category))].sort();
    const C = labels.length;
    const vec = (text: string, amount: number | null): [string, number][] => {
      const f = features(text, normalizeMerchant(text), amount);
      for (const [k] of f.filter(([k]) => k.startsWith('w:'))) {
        const w = k.slice(2);
        if (w.length < 5) continue;
        const s = `<${w}>`;
        for (let i = 0; i + 4 <= s.length; i++) f.push([`q:${s.slice(i, i + 4)}`, 0.3]);
      }
      const n = Math.sqrt(f.reduce((s, [, w]) => s + w * w, 0)) || 1;
      return f.map(([k, w]) => [k, w / n]);
    };
    const X = rows.map((r) => vec(r.description, r.amount));
    const y = rows.map((r) => labels.indexOf(r.category));
    const W = new Map<string, Float64Array>();
    const G = new Map<string, Float64Array>();
    const b = new Float64Array(C);
    const gb = new Float64Array(C).fill(1e-8);
    const lr = 0.3;
    const l2 = 1e-4;
    const idx = X.map((_, i) => i);
    let s = 1;
    const rand = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let ep = 0; ep < 10; ep++) {
      for (let i = idx.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [idx[i], idx[j]] = [idx[j], idx[i]];
      }
      for (const i of idx) {
        const z = Array.from(b);
        for (const [k, v] of X[i]) {
          const w = W.get(k);
          if (w) for (let c = 0; c < C; c++) z[c] += w[c] * v;
        }
        const p = softmax(z);
        p[y[i]] -= 1;
        const wt = rows[i].weight ?? 1;
        for (let c = 0; c < C; c++) {
          const g = p[c] * wt;
          gb[c] += g * g;
          b[c] -= (lr * g) / Math.sqrt(gb[c]);
        }
        for (const [k, v] of X[i]) {
          let w = W.get(k);
          let gg = G.get(k);
          if (!w || !gg) {
            W.set(k, (w = new Float64Array(C)));
            G.set(k, (gg = new Float64Array(C).fill(1e-8)));
          }
          for (let c = 0; c < C; c++) {
            const g = p[c] * v * wt + l2 * w[c];
            gg[c] += g * g;
            w[c] -= (lr * g) / Math.sqrt(gg[c]);
          }
        }
      }
    }
    const ii = labels.indexOf('income');
    const it = labels.indexOf('transfer');
    return (text, amount) => {
      const z = Array.from(b);
      for (const [k, v] of vec(text, amount)) {
        const w = W.get(k);
        if (w) for (let c = 0; c < C; c++) z[c] += w[c] * v;
      }
      let p = softmax(z);
      if (amount !== null && amount !== 0) {
        const refund = /\b(refund|return|reversal|credit adj|adjustment|chargeback|cashback)\b/i.test(text);
        p = p.map((x, c) => (amount > 0 && !refund && c !== ii && c !== it ? x * 0.05 : amount < 0 && c === ii ? x * 0.02 : x));
        const t = p.reduce((a, q) => a + q, 0);
        p = p.map((x) => x / t);
      }
      let best = 0;
      for (let c = 1; c < C; c++) if (p[c] > p[best]) best = c;
      return { category: labels[best], confidence: p[best] };
    };
  },
};

const seedRows = (allow: (n: string) => boolean) => seedExamples(allow).map((e) => ({ ...e, weight: 1 }));
