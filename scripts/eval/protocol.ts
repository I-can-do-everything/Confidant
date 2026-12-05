/**
 * The evaluation protocol, shared by every model so they are compared on exactly
 * the same rows:
 *
 *  - Rows come from scripts/eval/dataset.ts. Merchant groups are hashed into six
 *    folds; folds 4-5 (a third of the groups) are the held-out test set and are
 *    only scored once per model, at the end. Nothing is tuned on them.
 *  - Training data for every model (the built-in seed list, the keyword
 *    dictionaries and the development rows) is stripped of any entry whose
 *    merchant group appears among the rows being scored, so a merchant is never
 *    on both sides.
 *  - Hyperparameters and the confidence calibration are chosen from out-of-fold
 *    predictions on the four development folds (grouped cross-validation).
 */
import { buildRows, DEV_FOLDS, fold, groupKey, isTest, type Row } from './dataset';
import type { Scored } from './metrics';

export interface Prediction {
  category: string;
  confidence: number;
}
export type Predictor = (text: string, amount: number | null) => Prediction;

export interface Candidate {
  name: string;
  /**
   * Fit on the given training rows. `allow` says whether a merchant name from a
   * built-in list may be used (false when its group is being scored).
   */
  fit(train: Row[], allow: (name: string) => boolean): Predictor;
}

export interface Data {
  rows: Row[];
  dev: Row[];
  test: Row[];
  dicts: Row[];
}

export function loadData(): Data {
  const rows = buildRows();
  const txn = rows.filter((r) => r.kind === 'txn');
  return { rows, dev: txn.filter((r) => !isTest(r.group)), test: txn.filter((r) => isTest(r.group)), dicts: rows.filter((r) => r.kind === 'dict') };
}

function score(pred: Predictor, rows: Row[]): Scored[] {
  return rows.map((r) => {
    const p = pred(r.text, r.amount);
    return { truth: r.label, pred: p.category, confidence: p.confidence, group: r.group, source: r.source };
  });
}

/** Train on everything except the scored groups, then score. */
export function holdout(c: Candidate, scored: Row[], pool: Row[]): Scored[] {
  const blocked = new Set(scored.map((r) => r.group));
  const allow = (name: string) => !blocked.has(groupKey(name));
  const train = pool.filter((r) => !blocked.has(r.group));
  return score(c.fit(train, allow), scored);
}

/** Out-of-fold predictions on the development folds (grouped 4-fold cross-validation). */
export function crossValidate(c: Candidate, d: Data): Scored[] {
  const out: Scored[] = [];
  for (const k of DEV_FOLDS) {
    const scored = d.dev.filter((r) => fold(r.group) === k);
    // the test groups stay out of training here too
    const pool = [...d.dev.filter((r) => fold(r.group) !== k), ...d.dicts].filter((r) => !isTest(r.group) || r.kind === 'dict');
    out.push(...holdout(c, scored, pool));
  }
  return out;
}

/** The single, final score on the held-out test folds. */
export function testScore(c: Candidate, d: Data): Scored[] {
  return holdout(c, d.test, [...d.dev, ...d.dicts]);
}

/**
 * Test score with the built-in lists left whole: seed names and keyword lists
 * keep their entries even when that merchant is in the test set, as they would
 * in the app. Development bank lines still never share a merchant with the test rows.
 */
export function testScoreWithLists(c: Candidate, d: Data): Scored[] {
  const blocked = new Set(d.test.map((r) => r.group));
  const train = [...d.dev.filter((r) => !blocked.has(r.group)), ...d.dicts];
  return score(c.fit(train, () => true), d.test);
}
