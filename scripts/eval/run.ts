/**
 * npm run eval: measures the categorizer on public, labelled bank data.
 *
 * 1. Fetches the datasets into .cache/datasets (pinned by SHA-256).
 * 2. Grouped 4-fold cross-validation on the development folds for every
 *    candidate. The calibration map is fitted on these out-of-fold predictions.
 * 3. One final score on the held-out test folds for the shipped baseline and the
 *    selected model, under two protocols (strict: every merchant unseen; lists:
 *    built-in merchant lists left whole).
 * 4. Writes scripts/eval/results/*.json, src/core/calibration.json and the
 *    compact summary the app shows (src/core/evaluation.json).
 */
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { Categorizer, type Calibration } from '../../src/core/classifier';
import { REVIEW_THRESHOLD } from '../../src/lib/analysis';
import { applyPlatt, fitPlatt } from './calibration';
import { logreg, v1, v1Data, v2 } from './candidates';
import { DEV_FOLDS, fold, PER_GROUP_CAP, SPLIT_SALT } from './dataset';
import { fetchAll } from './fetch';
import { fullReport } from './report-md';
import { report, type Report, type Scored } from './metrics';
import { crossValidate, loadData, testScore, testScoreWithLists, type Candidate } from './protocol';
import { homepage, SOURCES } from './sources';

const OUT = 'scripts/eval/results';
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const save = (name: string, data: unknown) => writeFileSync(`${OUT}/${name}`, JSON.stringify(data, null, 2) + '\n');
/**
 * Wall-clock timings differ on every run and every machine, so they go to a gitignored file and
 * the console, never into the committed results: rerunning the evaluation leaves the tree clean.
 */
const TIMINGS = `${OUT}/timings.local.json`;

/** Calibrated CV numbers without peeking: each fold is calibrated by a map fitted on the other three. */
function nestedCalibration(oof: Scored[]): Scored[] {
  const out: Scored[] = [];
  for (const k of DEV_FOLDS) {
    const c = fitPlatt(oof.filter((s) => fold(s.group) !== k));
    out.push(...applyPlatt(oof.filter((s) => fold(s.group) === k), c));
  }
  return out;
}

function brief(r: Report) {
  return { n: r.n, groups: r.groups, accuracy: r.accuracy, accuracyCI: r.accuracyCI, macroF1: r.macroF1, macroF1CI: r.macroF1CI, ece: r.ece, review: r.review };
}

async function main() {
  const { changed } = await fetchAll();
  const d = loadData();
  console.log(`rows: ${d.dev.length} development and ${d.test.length} test bank lines, ${d.dicts.length} keyword entries`);

  // ---- 1. cross-validation on the development folds
  const cv: Record<string, unknown> = {};
  let v2Calibration: Calibration | null = null;
  const lines: string[] = [];
  const cvRows = ['| Candidate | Accuracy (95% CI) | Macro-F1 | ECE raw | ECE calibrated | Sent to check (calibrated) | Right among the rest |', '|---|---|---:|---:|---:|---:|---:|'];
  const cvSeconds: Record<string, number> = {};
  for (const c of [v1, v1Data, v2(null), logreg] as Candidate[]) {
    const t0 = performance.now();
    const oof = crossValidate(c, d);
    const ms = performance.now() - t0;
    const raw = report(oof, REVIEW_THRESHOLD);
    const cal = report(nestedCalibration(oof), REVIEW_THRESHOLD);
    cv[c.name] = { raw: brief(raw), calibrated: brief(cal) };
    cvSeconds[c.name] = Math.round(ms) / 1000;
    if (c.name.startsWith('v2')) v2Calibration = fitPlatt(oof);
    cvRows.push(`| ${c.name} | ${pct(raw.accuracy)} (${pct(raw.accuracyCI[0])} to ${pct(raw.accuracyCI[1])}) | ${raw.macroF1.toFixed(3)} | ${raw.ece.toFixed(3)} | ${cal.ece.toFixed(3)} | ${pct(cal.review.flagged)} | ${pct(cal.review.acceptedAccuracy)} |`);
    lines.push(`  ${c.name.padEnd(58)} acc ${pct(raw.accuracy)}  macro-F1 ${raw.macroF1.toFixed(3)}  ECE ${raw.ece.toFixed(3)} -> ${cal.ece.toFixed(3)} calibrated  (${(ms / 1000).toFixed(1)} s)`);
  }
  console.log('grouped 4-fold cross-validation (development folds):');
  console.log(lines.join('\n'));
  if (!v2Calibration) throw new Error('v2 missing');
  writeFileSync('src/core/calibration.json', JSON.stringify(v2Calibration) + '\n');

  // ---- 2. held-out test, scored once
  const final = v2(v2Calibration);
  const test = {
    strict: { baseline: report(testScore(v1, d), REVIEW_THRESHOLD), model: report(testScore(final, d), REVIEW_THRESHOLD) },
    lists: { baseline: report(testScoreWithLists(v1, d), REVIEW_THRESHOLD), model: report(testScoreWithLists(final, d), REVIEW_THRESHOLD) },
  };

  // Trivial baselines for scale: one in 20 by chance, and always answering the most common
  // development category (chosen without looking at the test rows).
  const counts = new Map<string, number>();
  for (const r of d.dev) counts.set(r.label, (counts.get(r.label) ?? 0) + 1);
  const majorityLabel = [...counts].sort((a, b) => b[1] - a[1])[0][0];
  const majority = { category: majorityLabel, accuracy: Math.round((d.test.filter((r) => r.label === majorityLabel).length / d.test.length) * 10000) / 10000 };

  // ---- 3. size and speed of the shipped model
  const t0 = performance.now();
  const shipped = new Categorizer();
  const trainMs = performance.now() - t0;
  const t1 = performance.now();
  for (let i = 0; i < 1000; i++) shipped.predict('CARD PURCHASE 04/11 STARBUCKS STORE 76143', -6.4);
  const predictUs = performance.now() - t1; // 1000 predictions, so ms total = µs each

  const meta = {
    generated: new Date().toISOString().slice(0, 10),
    split: `merchant groups hashed (FNV-1a, salt "${SPLIT_SALT}") into 6 folds; folds 0-3 development, 4-5 test; at most ${PER_GROUP_CAP} rows per source, merchant group and label`,
    reviewThreshold: REVIEW_THRESHOLD,
    datasetsChanged: changed,
    sources: SOURCES.map((s) => ({ id: s.id, url: homepage(s), licence: s.licence, kind: s.kind })),
  };
  save('cv.json', { ...meta, candidates: cv });
  save('test-strict.json', { ...meta, protocol: 'strict', baseline: test.strict.baseline, model: test.strict.model });
  save('test-lists.json', { ...meta, protocol: 'lists', baseline: test.lists.baseline, model: test.lists.model });
  const summary = {
    ...meta,
    calibration: v2Calibration,
    shippedModel: { vocabulary: shipped.vocabularySize },
    majorityBaseline: majority,
    bySource: { strict: test.strict.model.bySource, lists: test.lists.model.bySource, strictBaseline: test.strict.baseline.bySource },
    test: {
      strict: { baseline: brief(test.strict.baseline), model: brief(test.strict.model) },
      lists: { baseline: brief(test.lists.baseline), model: brief(test.lists.model) },
    },
  };
  save('summary.json', summary);
  writeFileSync(TIMINGS, JSON.stringify({ crossValidationSeconds: cvSeconds, shippedModel: { trainMs: Math.round(trainMs), predictMicroseconds: Math.round(predictUs) } }, null, 2) + '\n');
  writeFileSync(`${OUT}/report.md`, fullReport(test, cvRows.join('\n'), majority));
  writeFileSync(
    'src/core/evaluation.json',
    JSON.stringify({
      generated: meta.generated,
      testRows: test.strict.model.n,
      testMerchants: test.strict.model.groups,
      unseen: { accuracy: test.strict.model.accuracy, ci: test.strict.model.accuracyCI, macroF1: test.strict.model.macroF1, baseline: test.strict.baseline.accuracy },
      majority: majority.accuracy,
      bankFormat: test.strict.model.bySource.zerabooks,
      withLists: { accuracy: test.lists.model.accuracy, ci: test.lists.model.accuracyCI, baseline: test.lists.baseline.accuracy },
      ece: test.strict.model.ece,
      acceptedAccuracy: test.strict.model.review.acceptedAccuracy,
      flagged: test.strict.model.review.flagged,
    }) + '\n',
  );

  console.log(`\nalways answering ${majority.category} (the most common development category) scores ${pct(majority.accuracy)} on the test rows`);
  console.log('\nheld-out test (scored once):');
  for (const [p, t] of Object.entries(test))
    for (const [k, r] of Object.entries(t))
      console.log(`  ${p.padEnd(6)} ${k.padEnd(8)} acc ${pct(r.accuracy)} [${pct(r.accuracyCI[0])}, ${pct(r.accuracyCI[1])}]  macro-F1 ${r.macroF1.toFixed(3)}  ECE ${r.ece.toFixed(3)}  to check ${pct(r.review.flagged)}, rest ${pct(r.review.acceptedAccuracy)} right`);
  console.log(`\nshipped model: ${summary.shippedModel.vocabulary} features, trains in ${Math.round(trainMs)} ms, ${Math.round(predictUs)} µs per prediction on this machine (timings in ${TIMINGS}, not committed)`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
