/**
 * On-device transaction categorizer.
 *
 * Model: multinomial Naive Bayes over weighted sparse features (description
 * words, the cleaned merchant name and its character trigrams, amount size and
 * direction; see features() in merchant.ts). It is trained in the browser, in a
 * few milliseconds, on three things:
 *
 *  1. the built-in seed list of merchant names (seed.ts);
 *  2. a corpus of labelled bank lines and merchant keyword lists from public,
 *     licensed datasets (corpus.json, built by scripts/eval/build-corpus.ts);
 *  3. the user's own corrections, which weigh four times a corpus line and also
 *     become exact rules for that merchant.
 *
 * Naive Bayes posteriors are overconfident because the features are not
 * independent, so the evidence is tempered and the top probability is then
 * mapped through a logistic calibration fitted on held-out predictions
 * (calibration.json, written by npm run eval). The confidence shown in the app,
 * and the 60% line that decides what goes to the review list, use that
 * calibrated value. docs/EVALUATION.md has the measured accuracy and calibration.
 */
import calibration from './calibration.json';
import corpusFile from './corpus.json';
import { features, normalizeMerchant } from './merchant';
import { SEED } from './seed';

export interface TrainingExample {
  description: string;
  /** Signed amount, or null when the source has none. */
  amount: number | null;
  category: string;
  weight?: number;
}

export interface Prediction {
  category: string;
  confidence: number;
  /** 'rule' when a user correction for this merchant decided it. */
  source: 'rule' | 'model';
  /** Top alternatives with (uncalibrated) probabilities. */
  alternatives: { category: string; p: number }[];
}

/** Hyperparameters, chosen by grouped cross-validation on the development folds only (docs/EVALUATION.md). */
export const HYPER = {
  alpha: 0.5,
  priorWeight: 0.3,
  temper: 2.5,
  /** Corpus lines in real bank format count double a seed name or a keyword. */
  bankLineWeight: 2,
  correctionWeight: 4,
  /** Probability multipliers when the direction of money contradicts a category. */
  moneyInPenalty: 0.05,
  moneyOutIncomePenalty: 0.02,
};

export class NaiveBayes {
  private classCount = new Map<string, number>();
  private tokenCount = new Map<string, Map<string, number>>();
  private totalTokens = new Map<string, number>();
  private vocab = new Set<string>();
  private total = 0;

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

  get vocabularySize() {
    return this.vocab.size;
  }

  /** Classes sorted by tempered posterior probability. Each token carries its own weight. */
  predict(tokens: [string, number][]): { category: string; p: number }[] {
    const V = this.vocab.size + 1;
    const labels = [...this.classCount.keys()];
    const known = tokens.filter(([t]) => this.vocab.has(t));
    const totalW = known.reduce((s, [, w]) => s + w, 0);
    // correlated features would otherwise count the same evidence many times
    const temper = totalW > 0 ? Math.min(1, HYPER.temper / Math.sqrt(totalW)) : 1;
    const logs = labels.map((c) => {
      // flattened prior: categories with many seed names shouldn't dominate
      const lp = HYPER.priorWeight * Math.log(this.classCount.get(c)! / this.total);
      const tc = this.tokenCount.get(c)!;
      const denom = this.totalTokens.get(c)! + HYPER.alpha * V;
      let ll = 0;
      for (const [t, w] of known) ll += w * Math.log(((tc.get(t) ?? 0) + HYPER.alpha) / denom);
      return lp + temper * ll;
    });
    const mx = Math.max(...logs);
    const ex = logs.map((l) => Math.exp(l - mx));
    const s = ex.reduce((a, b) => a + b, 0);
    return labels.map((c, i) => ({ category: c, p: ex[i] / s })).sort((a, b) => b.p - a.p);
  }
}

/** Seed names, each with two light augmentations: how the same merchant shows up on real statements, at a spread of amounts. */
export function seedExamples(keep: (name: string) => boolean = () => true): TrainingExample[] {
  const out: TrainingExample[] = [];
  for (const [category, { amount, names }] of Object.entries(SEED)) {
    for (const name of names) {
      if (!keep(name)) continue;
      out.push({ description: name, amount, category });
      out.push({ description: `POS PURCHASE ${name} #${100 + ((name.length * 37) % 900)}`, amount: amount * 0.45, category });
      out.push({ description: `${name} ${['CA', 'NY', 'TX', 'WA', 'IL'][name.length % 5]}`, amount: amount * 2.2, category });
    }
  }
  return out;
}

interface CorpusFile {
  labels: string[];
  /** [text, label index, amount or null, 1 for a bank line / 0 for a keyword] */
  rows: [string, number, number | null, number][];
}

/** The bundled corpus as training examples. */
export function corpusExamples(): TrainingExample[] {
  const c = corpusFile as unknown as CorpusFile;
  return c.rows.map(([description, li, amount, bankLine]) => ({ description, amount, category: c.labels[li], weight: bankLine ? HYPER.bankLineWeight : 1 }));
}

export interface Calibration {
  /** confidence = 1 / (1 + exp(-(a * logit(p) + b))) */
  a: number;
  b: number;
}

const logit = (p: number) => {
  const q = Math.min(1 - 1e-6, Math.max(1e-6, p));
  return Math.log(q / (1 - q));
};
export const calibrate = (p: number, c: Calibration | null) => (c ? 1 / (1 + Math.exp(-(c.a * logit(p) + c.b))) : p);

export interface Correction {
  merchant: string;
  category: string;
}

export interface CategorizerOptions {
  /** Training lines other than the seed; defaults to the bundled corpus. */
  corpus?: TrainingExample[];
  /** Filter on seed names (the evaluation drops merchants that are being tested). */
  keepSeed?: (name: string) => boolean;
  /** Confidence calibration; null returns the raw tempered probability. */
  calibration?: Calibration | null;
}

export class Categorizer {
  private nb = new NaiveBayes();
  private rules = new Map<string, string>();
  private cal: Calibration | null;

  constructor(corrections: Correction[] = [], opts: CategorizerOptions = {}) {
    this.cal = opts.calibration === undefined ? (calibration as Calibration) : opts.calibration;
    for (const ex of seedExamples(opts.keepSeed)) this.learn(ex);
    for (const ex of opts.corpus ?? corpusExamples()) this.learn(ex);
    for (const c of corrections) {
      this.rules.set(c.merchant, c.category);
      this.learn({ description: c.merchant, amount: null, category: c.category, weight: HYPER.correctionWeight });
    }
  }

  /** Number of distinct features the model has seen. */
  get vocabularySize() {
    return this.nb.vocabularySize;
  }

  private learn(ex: TrainingExample) {
    const toks = features(ex.description, normalizeMerchant(ex.description), ex.amount).map(([t]) => t);
    this.nb.add(toks, ex.category, ex.weight ?? 1);
  }

  /** amount = null means the direction and size are unknown (used by the evaluation for sources without amounts). */
  predict(description: string, amount: number | null, merchant = normalizeMerchant(description)): Prediction {
    const rule = this.rules.get(merchant);
    if (rule) return { category: rule, confidence: 1, source: 'rule', alternatives: [{ category: rule, p: 1 }] };
    let ranked = this.nb.predict(features(description, merchant, amount));
    if (amount !== null && amount !== 0) {
      // Money in is income, a transfer or a refund; money out is almost never income.
      const refund = /\b(refund|return|reversal|credit adj|adjustment|chargeback|cashback)\b/i.test(description);
      ranked = ranked.map((r) => {
        if (amount > 0 && !refund && r.category !== 'income' && r.category !== 'transfer') return { ...r, p: r.p * HYPER.moneyInPenalty };
        if (amount < 0 && r.category === 'income') return { ...r, p: r.p * HYPER.moneyOutIncomePenalty };
        return r;
      });
      const s = ranked.reduce((a, r) => a + r.p, 0);
      ranked = ranked.map((r) => ({ ...r, p: r.p / s })).sort((a, b) => b.p - a.p);
    }
    const top = ranked[0];
    return { category: top.category, confidence: calibrate(top.p, this.cal), source: 'model', alternatives: ranked.slice(0, 3) };
  }
}
