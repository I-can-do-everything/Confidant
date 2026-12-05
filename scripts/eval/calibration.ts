/** Logistic (Platt) calibration of the top-class probability, fitted by gradient descent on held-out predictions. */
import type { Calibration } from '../../src/core/classifier';
import type { Scored } from './metrics';

const logit = (p: number) => {
  const q = Math.min(1 - 1e-6, Math.max(1e-6, p));
  return Math.log(q / (1 - q));
};

export function fitPlatt(rows: Scored[], iters = 4000, lr = 0.5): Calibration {
  const pts = rows.map((r) => [logit(r.confidence), r.pred === r.truth ? 1 : 0] as const);
  let a = 1;
  let b = 0;
  for (let it = 0; it < iters; it++) {
    let ga = 0;
    let gb = 0;
    for (const [x, y] of pts) {
      const p = 1 / (1 + Math.exp(-(a * x + b)));
      ga += (p - y) * x;
      gb += p - y;
    }
    a -= (lr * ga) / pts.length;
    b -= (lr * gb) / pts.length;
  }
  return { a: Math.round(a * 1e4) / 1e4, b: Math.round(b * 1e4) / 1e4 };
}

export const applyPlatt = (rows: Scored[], c: Calibration): Scored[] =>
  rows.map((r) => ({ ...r, confidence: 1 / (1 + Math.exp(-(c.a * logit(r.confidence) + c.b))) }));
