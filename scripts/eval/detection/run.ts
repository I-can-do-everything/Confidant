/**
 * npm run eval:detect: the recurring-payment and alert benchmark.
 *
 * Development ledgers (seeds 1 to 150) were used to find failure cases and to
 * choose the detectors' thresholds. Test ledgers (seeds 100001 to 100200) come
 * from the same generator with seeds that were never looked at while the
 * detectors were changed, and were scored once at the end.
 *
 * Writes scripts/eval/results/detection.json and detection.md.
 */
import { writeFileSync } from 'node:fs';
import { detectAnomalies as anomaliesV1 } from '../baseline/anomalies';
import { detectRecurring as recurringV1 } from '../baseline/recurring';
import { detectAnomalies as anomaliesV2 } from '../../../src/core/anomalies';
import { detectRecurring as recurringV2 } from '../../../src/core/recurring';
import { TRUTH_CADENCES, generateLedger } from './generate';
import { SAMPLE_DEV_SEEDS, SAMPLE_TEST_SEEDS, sampleCheck } from './sample-check';
import { bootstrap, headline, runSeeds, sumCounts, type Counts, type Detectors } from './score';

export const DEV_SEEDS = Array.from({ length: 150 }, (_, i) => i + 1);
export const TEST_SEEDS = Array.from({ length: 200 }, (_, i) => 100_001 + i);

const DETECTORS: Detectors[] = [
  { name: 'v1', recurring: recurringV1, anomalies: anomaliesV1 as Detectors['anomalies'] },
  { name: 'v2', recurring: recurringV2, anomalies: anomaliesV2 as Detectors['anomalies'] },
];

const pct = (x: number) => (Number.isFinite(x) ? `${(x * 100).toFixed(1)}%` : 'n/a');
const ci = (r: [number, number]) => `${pct(r[0])} to ${pct(r[1])}`;
const r3 = (x: number) => Math.round(x * 1000) / 1000;

function summarize(per: Counts[]) {
  const c = sumCounts(per);
  const h = headline(c);
  const b = bootstrap(per);
  return { counts: c, headline: Object.fromEntries(Object.entries(h).map(([k, v]) => [k, r3(v)])), ci: Object.fromEntries(Object.entries(b).map(([k, v]) => [k, v.map(r3)])) as Record<string, [number, number]> };
}

function describe(seeds: number[]) {
  let rows = 0;
  let months = 0;
  let series = 0;
  for (const s of seeds) {
    const l = generateLedger(s);
    rows += l.rows.length;
    months += (l.end - l.start) / 30.44;
    series += l.series.length;
  }
  return { ledgers: seeds.length, lines: rows, years: Math.round((months / 12) * 10) / 10, series };
}

function markdown(split: string, data: Record<string, ReturnType<typeof summarize>>, about: ReturnType<typeof describe>) {
  const v1 = data.v1;
  const v2 = data.v2;
  const L: string[] = [];
  L.push(`### ${split}: ${about.ledgers} ledgers, ${about.lines.toLocaleString('en-US')} lines, ${about.years} years of history, ${about.series.toLocaleString('en-US')} true series`, '');
  L.push('| Measure | v1 (2.0 detectors) | v2 | v2 95% interval |', '|---|---:|---:|---|');
  const row = (label: string, key: string) => L.push(`| ${label} | ${pct(v1.headline[key])} | ${pct(v2.headline[key])} | ${ci(v2.ci[key])} |`);
  row('Recurring: precision', 'recurringPrecision');
  row('Recurring: recall', 'recurringRecall');
  row('Recurring: schedule right (of found)', 'cadenceAccuracy');
  row('Recurring: amount right (of found)', 'amountAccuracy');
  row('Recurring: stopped or running right (of found)', 'statusAccuracy');
  row('Price rises: precision', 'priceChangePrecision');
  row('Price rises: recall', 'priceChangeRecall');
  row('Alerts: precision, all', 'alertPrecision');
  row('Alerts: precision, neutral left out', 'alertPrecisionLenient');
  row('Alerts: recall of planted problems, any severity', 'alertRecall');
  row('Alerts shown on the badge (medium and high): precision', 'shownPrecision');
  row('Alerts shown on the badge: recall', 'shownRecall');
  L.push(`| False alarms per year of history, all severities | ${v1.headline.falseAlarmsPerYear.toFixed(1)} | ${v2.headline.falseAlarmsPerYear.toFixed(1)} | ${v2.ci.falseAlarmsPerYear.map((x) => x.toFixed(1)).join(' to ')} |`);
  L.push(`| False alarms per year on the badge | ${v1.headline.shownFalseAlarmsPerYear.toFixed(1)} | ${v2.headline.shownFalseAlarmsPerYear.toFixed(1)} | ${v2.ci.shownFalseAlarmsPerYear.map((x) => x.toFixed(1)).join(' to ')} |`);
  L.push('');
  L.push('Recall by true schedule (found / findable, and how many of those got the right schedule):', '');
  L.push('| Schedule | Findable | v1 found | v1 right schedule | v2 found | v2 right schedule |', '|---|---:|---:|---:|---:|---:|');
  for (const c of TRUTH_CADENCES) {
    const a = v1.counts.byTruthCadence[c];
    const b = v2.counts.byTruthCadence[c];
    if (!a.eligible) continue;
    L.push(`| ${c} | ${a.eligible} | ${pct(a.found / a.eligible)} | ${pct(a.cadenceRight / a.eligible)} | ${pct(b.found / b.eligible)} | ${pct(b.cadenceRight / b.eligible)} |`);
  }
  L.push('', 'Precision by detected schedule (right / reported):', '');
  L.push('| Schedule | v1 reported | v1 precision | v2 reported | v2 precision |', '|---|---:|---:|---:|---:|');
  for (const c of TRUTH_CADENCES) {
    const a = v1.counts.byDetectedCadence[c] ?? { detected: 0, correct: 0 };
    const b = v2.counts.byDetectedCadence[c] ?? { detected: 0, correct: 0 };
    if (!a.detected && !b.detected) continue;
    L.push(`| ${c} | ${a.detected} | ${a.detected ? pct(a.correct / a.detected) : 'n/a'} | ${b.detected} | ${b.detected ? pct(b.correct / b.detected) : 'n/a'} |`);
  }
  L.push('', 'Alerts by detector (right / neutral / raised):', '');
  L.push('| Detector | v1 raised | v1 precision | v1 neutral | v2 raised | v2 precision | v2 neutral |', '|---|---:|---:|---:|---:|---:|---:|');
  for (const k of ['duplicate', 'merchant-spike', 'outlier', 'new-merchant', 'fee', 'price-increase']) {
    const a = v1.counts.alerts[k] ?? { n: 0, right: 0, neutral: 0 };
    const b = v2.counts.alerts[k] ?? { n: 0, right: 0, neutral: 0 };
    L.push(`| ${k} | ${a.n} | ${a.n ? pct(a.right / a.n) : 'n/a'} | ${a.neutral} | ${b.n} | ${b.n ? pct(b.right / b.n) : 'n/a'} | ${b.neutral} |`);
  }
  L.push('', 'Planted problems caught (any alert on the line; for price rises, a price-increase alert within ten days):', '');
  L.push('| Planted | Count | v1 caught | v1 on the badge | v2 caught | v2 on the badge |', '|---|---:|---:|---:|---:|---:|');
  for (const k of ['duplicate', 'overcharge', 'unfamiliar', 'fee', 'price-increase']) {
    const a = v1.counts.planted[k] ?? { n: 0, caught: 0, caughtShown: 0 };
    const b = v2.counts.planted[k] ?? { n: 0, caught: 0, caughtShown: 0 };
    L.push(`| ${k} | ${a.n} | ${pct(a.caught / a.n)} | ${pct(a.caughtShown / a.n)} | ${pct(b.caught / b.n)} | ${pct(b.caughtShown / b.n)} |`);
  }
  return L.join('\n');
}

function main() {
  const split = process.argv.includes('--dev-only') ? ['dev'] : ['dev', 'test'];
  const out: Record<string, unknown> = { generated: 'scripts/eval/detection/generate.ts', devSeeds: '1-150', testSeeds: '100001-100200', bootstrap: '1,000 resamples of whole ledgers, seed 1' };
  const md: string[] = ['# Detection benchmark results', '', 'Generated by `npm run eval:detect`. See docs/EVALUATION.md for the method.', ''];
  for (const s of split) {
    const seeds = s === 'dev' ? DEV_SEEDS : TEST_SEEDS;
    const t0 = Date.now();
    const res = runSeeds(seeds, DETECTORS);
    const data = Object.fromEntries([...res].map(([name, per]) => [name, summarize(per)]));
    const about = describe(seeds);
    out[s] = { about, ...Object.fromEntries(Object.entries(data).map(([k, v]) => [k, { headline: v.headline, ci: v.ci, counts: v.counts }])) };
    md.push(markdown(s === 'dev' ? 'Development ledgers' : 'Held-out test ledgers', data, about), '');
    console.log(`${s}: ${seeds.length} ledgers in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
    for (const [name, v] of Object.entries(data)) console.log(`  ${name}: recurring P ${pct(v.headline.recurringPrecision)} R ${pct(v.headline.recurringRecall)}, alerts P ${pct(v.headline.alertPrecision)} R ${pct(v.headline.alertRecall)}, false alarms/yr ${v.headline.falseAlarmsPerYear.toFixed(1)}`);
  }
  // Second check on the app's own sample ledgers (see sample-check.ts).
  const sample: Record<string, unknown> = {};
  md.push('### Sample-data check: random purchases reported as recurring', '');
  md.push("The app's sample statement generator (src/core/demo.ts) was written separately from the benchmark generator. A reported series made only of its random purchases is a false subscription. Seeds 1 to 30 were used while writing the v2 rules for short series; seeds 31 to 60 were scored once afterwards.", '');
  md.push('| Seeds | Detector | Reported | Random purchases reported as recurring | Series with scheduled lines |', '|---|---|---:|---:|---:|');
  for (const [label, seeds] of [['1-30 (used for design)', SAMPLE_DEV_SEEDS], ['31-60 (held out)', SAMPLE_TEST_SEEDS]] as const) {
    for (const d of DETECTORS) {
      const r = sampleCheck(seeds, d.recurring);
      sample[`${label.split(' ')[0]}:${d.name}`] = r;
      md.push(`| ${label} | ${d.name} | ${r.reported} | ${r.spurious} | ${r.scheduledFound} |`);
      console.log(`sample ${label} ${d.name}: reported ${r.reported}, random purchases ${r.spurious}`);
    }
  }
  md.push('');
  out.sampleCheck = sample;
  if (split.length === 2) {
    writeFileSync('scripts/eval/results/detection.json', JSON.stringify(out, null, 2) + '\n');
    writeFileSync('scripts/eval/results/detection.md', md.join('\n'));
  } else console.log(md.join('\n'));
}

main();
