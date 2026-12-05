/**
 * FROZEN COPY of src/core/classifier.ts as shipped in Confidant 1.0 (commit 584a601),
 * kept so the baseline in npm run eval never changes when the live model does.
 * The only edits: imports point at this folder, seedExamples and the constructor
 * take an optional filter so the evaluation can drop seed merchants that are in
 * the test set, and predict accepts amount = null (no amount or sign evidence).
 *
 * On-device transaction categorizer.
 *
 * Model: multinomial Naive Bayes with Laplace smoothing over sparse features
 * (description words, merchant char-trigrams, amount bucket, direction).
 * Trained on the built-in seed set plus the user's own corrections, which carry
 * a higher weight so the model adapts quickly. Exact merchant rules learned from
 * corrections take precedence over the statistical prediction.
 *
 * Confidence is the softmax-normalized posterior of the top class.
 */
import { CATEGORIES } from '../../../src/core/categories';
import { featureTokens, normalizeMerchant } from './merchant';
import { SEED } from './seed';

export interface TrainingExample {
  description: string;
  amount: number;
  category: string;
  weight?: number;
}

export interface Prediction {
  category: string;
  confidence: number;
  /** 'rule' when a user correction for this merchant decided it. */
  source: 'rule' | 'model';
  /** Top alternatives with probabilities. */
  alternatives: { category: string; p: number }[];
}

export class NaiveBayes {
  private classCount = new Map<string, number>();
  private tokenCount = new Map<string, Map<string, number>>();
  private totalTokens = new Map<string, number>();
  private vocab = new Set<string>();
  private total = 0;
  alpha = 0.5;

  add(tokens: string[], label: string, weight = 1) {
    this.total += weight;
    this.classCount.set(label, (this.classCount.get(label) ?? 0) + weight);
    let tc = this.tokenCount.get(label);
    if (!tc) this.tokenCount.set(label, (tc = new Map()));
    for (const t of tokens) {
      tc.set(t, (tc.get(t) ?? 0) + weight);
      this.vocab.add(t);
    }
    this.totalTokens.set(label, (this.totalTokens.get(label) ?? 0) + tokens.length * weight);
  }

  /** Returns classes sorted by posterior probability. */
  predict(tokens: string[]): { category: string; p: number }[] {
    const V = this.vocab.size + 1;
    const labels = [...this.classCount.keys()];
    const known = tokens.filter((t) => this.vocab.has(t));
    // Words carry most signal; trigrams help with spelling variants but are
    // numerous and correlated, so they are down-weighted.
    const w = (t: string) => (t.startsWith('c:') ? 0.3 : t.startsWith('merchant:') ? 2 : t.startsWith('sign:') ? 1.5 : t.startsWith('amt:') ? 0.6 : 1);
    const totalW = known.reduce((s, t) => s + w(t), 0);
    // Naive Bayes is notoriously overconfident because features are not
    // independent; temper the evidence so probabilities are usable as confidence.
    const temper = totalW > 0 ? Math.min(1, 2.5 / Math.sqrt(totalW)) : 1;
    const logs = labels.map((c) => {
      // flattened prior: categories with many seed names shouldn't dominate
      let lp = 0.3 * Math.log(this.classCount.get(c)! / this.total);
      const tc = this.tokenCount.get(c)!;
      const denom = this.totalTokens.get(c)! + this.alpha * V;
      let ll = 0;
      for (const t of known) ll += w(t) * Math.log(((tc.get(t) ?? 0) + this.alpha) / denom);
      return lp + temper * ll;
    });
    const mx = Math.max(...logs);
    const ex = logs.map((l) => Math.exp(l - mx));
    const s = ex.reduce((a, b) => a + b, 0);
    return labels.map((c, i) => ({ category: c, p: ex[i] / s })).sort((a, b) => b.p - a.p);
  }
}

export function seedExamples(keep: (name: string) => boolean = () => true): TrainingExample[] {
  const out: TrainingExample[] = [];
  for (const [category, { amount, names }] of Object.entries(SEED)) {
    for (const name of names.filter(keep)) {
      // light augmentation: how the same merchant shows up on real statements,
      // at a spread of amounts so the amount feature isn't over-trusted
      out.push({ description: name, amount, category });
      out.push({ description: `POS PURCHASE ${name} #${100 + ((name.length * 37) % 900)}`, amount: amount * 0.45, category });
      out.push({ description: `${name} ${['CA', 'NY', 'TX', 'WA', 'IL'][name.length % 5]}`, amount: amount * 2.2, category });
    }
  }
  return out;
}

export interface Correction {
  merchant: string;
  category: string;
}

export class Categorizer {
  private nb = new NaiveBayes();
  private rules = new Map<string, string>();

  constructor(corrections: Correction[] = [], extra: TrainingExample[] = [], keep?: (name: string) => boolean) {
    for (const ex of seedExamples(keep)) this.learn(ex);
    for (const ex of extra) this.learn(ex);
    for (const c of corrections) {
      this.rules.set(c.merchant, c.category);
      // user knowledge weighs 4x a seed example
      this.learn({ description: c.merchant, amount: 0, category: c.category, weight: 4 });
    }
  }

  private learn(ex: TrainingExample) {
    const m = normalizeMerchant(ex.description);
    const toks = featureTokens(ex.description, m, ex.amount).filter((t) => ex.amount !== 0 || (!t.startsWith('amt:') && !t.startsWith('sign:')));
    this.nb.add(toks, ex.category, ex.weight ?? 1);
  }

  predict(description: string, amount: number | null, merchant = normalizeMerchant(description)): Prediction {
    const rule = this.rules.get(merchant);
    if (rule) return { category: rule, confidence: 1, source: 'rule', alternatives: [{ category: rule, p: 1 }] };
    if (amount === null) {
      const r = this.nb.predict(featureTokens(description, merchant, 0).filter((t) => !t.startsWith('amt:') && !t.startsWith('sign:')));
      return { category: r[0].category, confidence: r[0].p, source: 'model', alternatives: r.slice(0, 3) };
    }
    const ranked = this.nb.predict(featureTokens(description, merchant, amount));
    let top = ranked[0];
    // sanity: money in is almost never groceries; money out is not income
    const refund = /\b(refund|return|reversal|credit adj|adjustment|chargeback)\b/i.test(description);
    if (amount > 0 && !refund && top.category !== 'income' && top.category !== 'transfer') {
      const inc = ranked.find((r) => r.category === 'income' || r.category === 'transfer')!;
      // refunds stay in their category when the merchant is clearly a shop
      if (top.p < 0.85) top = { category: inc.category, p: Math.max(inc.p, 0.5) };
    } else if (amount < 0 && top.category === 'income') {
      top = ranked.find((r) => r.category !== 'income')!;
    }
    return { category: top.category, confidence: top.p, source: 'model', alternatives: ranked.slice(0, 3) };
  }
}

/** k-fold cross-validated accuracy of the model on the seed set (by merchant name, so folds don't leak). */
export function crossValidate(k = 5): { accuracy: number; n: number } {
  const groups = Object.entries(SEED).flatMap(([category, { amount, names }]) => names.map((name) => ({ name, category, amount })));
  let correct = 0;
  let n = 0;
  for (let f = 0; f < k; f++) {
    const nb = new NaiveBayes();
    const add = (d: string, a: number, c: string) => nb.add(featureTokens(d, normalizeMerchant(d), a), c);
    groups.forEach((g, i) => {
      if (i % k !== f) {
        add(g.name, g.amount, g.category);
        add(`POS PURCHASE ${g.name} #482`, g.amount * 0.8, g.category);
      }
    });
    groups.forEach((g, i) => {
      if (i % k === f) {
        const d = `${g.name} #${i}`;
        const pred = nb.predict(featureTokens(d, normalizeMerchant(d), g.amount))[0].category;
        if (pred === g.category) correct++;
        n++;
      }
    });
  }
  return { accuracy: correct / n, n };
}

export const CATEGORY_IDS = CATEGORIES.map((c) => c.id);
