/** Classification and calibration metrics, written out so every number in EVALUATION.md can be traced. */

export interface Scored {
  truth: string;
  pred: string;
  confidence: number;
  group: string;
  source: string;
}

export interface PerClass {
  category: string;
  support: number;
  precision: number;
  recall: number;
  f1: number;
}

export interface ReliabilityBin {
  lo: number;
  hi: number;
  n: number;
  meanConfidence: number;
  accuracy: number;
}

export interface Report {
  n: number;
  groups: number;
  accuracy: number;
  macroF1: number;
  /** 95% interval from a bootstrap over merchant groups (rows of one merchant are resampled together). */
  accuracyCI: [number, number];
  macroF1CI: [number, number];
  perClass: PerClass[];
  confusion: { labels: string[]; matrix: number[][] };
  ece: number;
  reliability: ReliabilityBin[];
  review: ReviewStats;
  bySource: Record<string, { n: number; accuracy: number }>;
}

export interface ReviewStats {
  threshold: number;
  /** Share of rows the app would list for checking. */
  flagged: number;
  /** Accuracy of the rows it would not list. */
  acceptedAccuracy: number;
  /** Share of all mistakes that land in the review list. */
  errorsCaught: number;
}

const round = (x: number, d = 4) => (Number.isFinite(x) ? Math.round(x * 10 ** d) / 10 ** d : 0);

export function accuracy(rows: Scored[]): number {
  return rows.length ? rows.filter((r) => r.pred === r.truth).length / rows.length : 0;
}

/** Per-class precision, recall and F1 over the union of true and predicted labels (the scikit-learn convention). */
export function perClass(rows: Scored[]): PerClass[] {
  const labels = [...new Set(rows.flatMap((r) => [r.truth, r.pred]))].sort();
  return labels.map((c) => {
    const tp = rows.filter((r) => r.pred === c && r.truth === c).length;
    const fp = rows.filter((r) => r.pred === c && r.truth !== c).length;
    const fn = rows.filter((r) => r.pred !== c && r.truth === c).length;
    const precision = tp + fp ? tp / (tp + fp) : 0;
    const recall = tp + fn ? tp / (tp + fn) : 0;
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0;
    return { category: c, support: tp + fn, precision: round(precision), recall: round(recall), f1: round(f1) };
  });
}

export const macroF1 = (rows: Scored[]) => {
  const pc = perClass(rows);
  return pc.length ? pc.reduce((s, c) => s + c.f1, 0) / pc.length : 0;
};

export function confusion(rows: Scored[]): { labels: string[]; matrix: number[][] } {
  const labels = [...new Set(rows.flatMap((r) => [r.truth, r.pred]))].sort();
  const ix = new Map(labels.map((l, i) => [l, i]));
  const matrix = labels.map(() => labels.map(() => 0));
  for (const r of rows) matrix[ix.get(r.truth)!][ix.get(r.pred)!]++;
  return { labels, matrix };
}

/** Ten equal-width confidence bins; ECE is the row-weighted gap between confidence and accuracy. */
export function reliability(rows: Scored[], bins = 10): { ece: number; table: ReliabilityBin[] } {
  const table: ReliabilityBin[] = [];
  let ece = 0;
  for (let b = 0; b < bins; b++) {
    const lo = b / bins;
    const hi = (b + 1) / bins;
    const inBin = rows.filter((r) => (b === 0 ? r.confidence >= lo : r.confidence > lo) && r.confidence <= hi);
    const n = inBin.length;
    const mc = n ? inBin.reduce((s, r) => s + r.confidence, 0) / n : 0;
    const acc = accuracy(inBin);
    if (n) ece += (n / rows.length) * Math.abs(acc - mc);
    table.push({ lo, hi, n, meanConfidence: round(mc), accuracy: round(acc) });
  }
  return { ece: round(ece), table };
}

export function reviewStats(rows: Scored[], threshold: number): ReviewStats {
  const flagged = rows.filter((r) => r.confidence < threshold);
  const accepted = rows.filter((r) => r.confidence >= threshold);
  const errors = rows.filter((r) => r.pred !== r.truth);
  return {
    threshold,
    flagged: round(flagged.length / Math.max(1, rows.length)),
    acceptedAccuracy: round(accuracy(accepted)),
    errorsCaught: round(errors.filter((r) => r.confidence < threshold).length / Math.max(1, errors.length)),
  };
}

/** Deterministic PRNG (mulberry32) so the bootstrap intervals are reproducible. */
export function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function groupBootstrap(rows: Scored[], stat: (rs: Scored[]) => number, reps = 1000, seed = 7): [number, number] {
  const byGroup = new Map<string, Scored[]>();
  for (const r of rows) byGroup.set(r.group, [...(byGroup.get(r.group) ?? []), r]);
  const groups = [...byGroup.values()];
  const rand = rng(seed);
  const vals: number[] = [];
  for (let i = 0; i < reps; i++) {
    const sample: Scored[] = [];
    for (let j = 0; j < groups.length; j++) sample.push(...groups[Math.floor(rand() * groups.length)]);
    vals.push(stat(sample));
  }
  vals.sort((a, b) => a - b);
  return [round(vals[Math.floor(reps * 0.025)]), round(vals[Math.floor(reps * 0.975)])];
}

export function report(rows: Scored[], threshold: number): Report {
  const rel = reliability(rows);
  const bySource: Report['bySource'] = {};
  for (const s of [...new Set(rows.map((r) => r.source))].sort()) {
    const rs = rows.filter((r) => r.source === s);
    bySource[s] = { n: rs.length, accuracy: round(accuracy(rs)) };
  }
  return {
    n: rows.length,
    groups: new Set(rows.map((r) => r.group)).size,
    accuracy: round(accuracy(rows)),
    macroF1: round(macroF1(rows)),
    accuracyCI: groupBootstrap(rows, accuracy),
    macroF1CI: groupBootstrap(rows, macroF1),
    perClass: perClass(rows),
    confusion: confusion(rows),
    ece: rel.ece,
    reliability: rel.table,
    review: reviewStats(rows, threshold),
    bySource,
  };
}
