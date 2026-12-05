/**
 * A second check of the recurring detector on ledgers it was not built around:
 * the app's own sample statement (src/core/demo.ts), written separately from the
 * benchmark generator. The sample has no labelled series, but it is known which
 * lines are on a schedule (rent, bills, plans, pay, the barber, the ATM) and which
 * are random draws (shops, dining, cinema, pharmacy, Venmo). A reported series made
 * only of random draws is a false subscription.
 *
 * Seeds 1 to 30 were looked at while the v2 rules for short series of varying
 * amounts were written; seeds 31 to 60 were scored once afterwards.
 */
import { Categorizer } from '../../../src/core/classifier';
import { analyzeFile, extractTransactions } from '../../../src/core/csv';
import { generateDemoCsv } from '../../../src/core/demo';
import { buildTxns } from '../../../src/core/pipeline';
import { isoToDay, type Txn } from '../../../src/core/types';
import type { RecurringLike } from './score';

/** Lines the sample generator writes on a schedule. Everything else is a random draw. */
const SCHEDULED = /NORTHWIND|MAPLE COURT|GEICO|PG&E|COMCAST|T-MOBILE|NETFLIX|SPOTIFY|HULU|PLANET FITNESS|APPLE\.COM|OPENAI|LEMONADE|TRANSFER TO SAV|CHASE CREDIT|NELNET|INTEREST PAYMENT|ROCKRIDGE BARBER|ATM WITHDRAWAL|COURSERA|Amazon Prime|DROPBOX|DMV/;

export const SAMPLE_DEV_SEEDS = Array.from({ length: 30 }, (_, i) => i + 1);
export const SAMPLE_TEST_SEEDS = Array.from({ length: 30 }, (_, i) => i + 31);
/** A fixed end date keeps the ledgers the same on every run. */
const END = isoToDay('2026-11-30');

export interface SampleCheck {
  ledgers: number;
  reported: number;
  /** Reported series made only of random purchases. */
  spurious: number;
  /** Scheduled merchants found (distinct per ledger). */
  scheduledFound: number;
  examples: string[];
}

export function sampleCheck(seeds: number[], recurring: (txns: Txn[]) => RecurringLike[]): SampleCheck {
  const model = new Categorizer();
  const out: SampleCheck = { ledgers: seeds.length, reported: 0, spurious: 0, scheduledFound: 0, examples: [] };
  for (const seed of seeds) {
    const f = analyzeFile(generateDemoCsv(END, seed));
    const txns = buildTxns(extractTransactions(f.rows, f.mapping).txns, model);
    const byId = new Map(txns.map((t) => [t.id, t]));
    for (const r of recurring(txns)) {
      out.reported++;
      const lines = r.txnIds.map((id) => byId.get(id)).filter((t): t is Txn => !!t);
      if (lines.some((t) => SCHEDULED.test(t.description))) out.scheduledFound++;
      else {
        out.spurious++;
        if (out.examples.length < 12) out.examples.push(`seed ${seed}: ${r.merchant} (${r.cadence}, ${lines.map((t) => Math.abs(t.amount).toFixed(2)).join(', ')})`);
      }
    }
  }
  return out;
}
