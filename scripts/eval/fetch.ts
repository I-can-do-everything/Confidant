/**
 * Downloads the evaluation datasets into .cache/datasets (gitignored) and checks
 * each file against its pinned SHA-256. Run with `npm run eval:fetch`.
 * Only public files are requested; no user data is involved.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { CACHE_DIR, SOURCES, sourceUrl } from './sources';

export const cachePath = (sourceId: string, path: string) => join(CACHE_DIR, sourceId, path);

const sha = (buf: Buffer) => createHash('sha256').update(buf).digest('hex');

export async function fetchAll({ force = false, quiet = false } = {}): Promise<{ ok: number; changed: string[] }> {
  const changed: string[] = [];
  let ok = 0;
  for (const s of SOURCES) {
    for (const f of s.files) {
      const out = cachePath(s.id, f.path);
      let buf: Buffer | null = existsSync(out) && !force ? readFileSync(out) : null;
      if (!buf) {
        const res = await fetch(sourceUrl(s, f));
        if (!res.ok) throw new Error(`${s.id}/${f.path}: HTTP ${res.status}`);
        buf = Buffer.from(await res.arrayBuffer());
        mkdirSync(dirname(out), { recursive: true });
        writeFileSync(out, buf);
      }
      if (sha(buf) !== f.sha256) changed.push(`${s.id}/${f.path}`);
      else ok++;
    }
  }
  if (!quiet) {
    console.log(`datasets: ${ok} files verified in ${CACHE_DIR}`);
    for (const c of changed) console.warn(`  warning: ${c} differs from the pinned SHA-256; results may not match the committed ones`);
  }
  return { ok, changed };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  fetchAll({ force: process.argv.includes('--force') }).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
