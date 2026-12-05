/**
 * Encrypted backups: move your data between devices without a server.
 *
 * The data is serialized to JSON, gzip-compressed and encrypted with
 * AES-256-GCM. The key is derived from a passphrase with PBKDF2-SHA-256
 * (600,000 iterations, the OWASP 2023 recommendation) and a random salt.
 * Everything uses the browser's built-in Web Crypto API; the passphrase is
 * never stored. GCM authenticates the ciphertext, so a wrong passphrase or a
 * tampered file is detected rather than producing garbage.
 */

export const BACKUP_FORMAT = 'confidant-backup';
export const BACKUP_EXTENSION = '.confidant';
const ITERATIONS = 600_000;
export const MIN_PASSPHRASE = 10;

/**
 * Limits applied to a backup file before any expensive work. The file decides the
 * PBKDF2 iteration count and how much it inflates when decompressed, and both happen
 * before the passphrase can be checked, so a hostile file could otherwise lock the
 * page for minutes or exhaust its memory.
 */
export const BACKUP_LIMITS = {
  /**
   * Files this app writes use 600,000. The floor only rejects nonsense: a low count weakens
   * nothing but the file's own protection, and the test suite encrypts with fewer to stay fast.
   */
  minIterations: 1_000,
  maxIterations: 2_000_000,
  /** Largest backup file accepted, checked before it is read. */
  maxFileBytes: 50 * 1024 * 1024,
  /** Largest decompressed payload. localStorage holds about 5 MB, so this is very generous. */
  maxPlainBytes: 64 * 1024 * 1024,
};

const GENERIC = 'This backup could not be read. It may be damaged, or it was not made by Confidant.';

interface Envelope {
  format: typeof BACKUP_FORMAT;
  version: 1;
  created: string;
  kdf: { name: 'PBKDF2'; hash: 'SHA-256'; iterations: number; salt: string };
  cipher: { name: 'AES-GCM'; iv: string };
  compression: 'gzip' | 'none';
  data: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

function fromB64(s: unknown): Uint8Array<ArrayBuffer> {
  if (typeof s !== 'string') throw new Error(GENERIC);
  let bin: string;
  try {
    bin = atob(s);
  } catch {
    throw new Error(GENERIC);
  }
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream, limit = Infinity): Promise<Uint8Array<ArrayBuffer>> {
  const reader = new Blob([bytes]).stream().pipeThrough(stream).getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel();
      throw new Error('This backup is far larger than Confidant data can be once unpacked, so it was not opened.');
    }
    chunks.push(value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.byteLength;
  }
  return out;
}

async function deriveKey(passphrase: string, salt: Uint8Array<ArrayBuffer>, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', enc.encode(passphrase.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Rough passphrase strength for the UI: 0 (weak) to 3 (strong). */
export function passphraseStrength(p: string): 0 | 1 | 2 | 3 {
  if (p.length < MIN_PASSPHRASE) return 0;
  const classes = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/].filter((r) => r.test(p)).length;
  const words = p.trim().split(/\s+/).length;
  if (p.length >= 20 || (words >= 4 && p.length >= 16)) return 3;
  if (p.length >= 14 || classes >= 3) return 2;
  return 1;
}

export async function encryptBackup(payload: unknown, passphrase: string, opts: { iterations?: number; now?: Date } = {}): Promise<string> {
  if (passphrase.length < MIN_PASSPHRASE) throw new Error(`Use a passphrase of at least ${MIN_PASSPHRASE} characters.`);
  const iterations = opts.iterations ?? ITERATIONS;
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plain = enc.encode(JSON.stringify(payload));
  const gzip = typeof CompressionStream !== 'undefined';
  const body = gzip ? await pipe(plain, new CompressionStream('gzip')) : plain;
  const key = await deriveKey(passphrase, salt, iterations);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, body));
  const env: Envelope = {
    format: BACKUP_FORMAT,
    version: 1,
    created: (opts.now ?? new Date()).toISOString(),
    kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations, salt: toB64(salt) },
    cipher: { name: 'AES-GCM', iv: toB64(iv) },
    compression: gzip ? 'gzip' : 'none',
    data: toB64(cipher),
  };
  return JSON.stringify(env, null, 1);
}

export async function decryptBackup<T = unknown>(text: string, passphrase: string): Promise<{ payload: T; created: string }> {
  if (text.length > BACKUP_LIMITS.maxFileBytes * 1.5) throw new Error('This file is too large to be a Confidant backup.');
  let env: Envelope;
  try {
    env = JSON.parse(text);
  } catch {
    throw new Error('This is not a Confidant backup file.');
  }
  if (env?.format !== BACKUP_FORMAT) throw new Error('This is not a Confidant backup file.');
  if (env.version !== 1 || env.kdf?.name !== 'PBKDF2' || env.kdf?.hash !== 'SHA-256' || env.cipher?.name !== 'AES-GCM') throw new Error('This backup was made by a newer version of Confidant.');
  // Check everything the file controls before the slow key derivation runs.
  const iterations = env.kdf.iterations;
  if (!Number.isInteger(iterations) || iterations < BACKUP_LIMITS.minIterations || iterations > BACKUP_LIMITS.maxIterations) throw new Error(GENERIC);
  const salt = fromB64(env.kdf.salt);
  const iv = fromB64(env.cipher.iv);
  const data = fromB64(env.data);
  if (salt.length !== 16 || iv.length !== 12 || data.length < 16) throw new Error(GENERIC);
  if (env.compression !== 'gzip' && env.compression !== 'none') throw new Error(GENERIC);
  const key = await deriveKey(passphrase, salt, iterations);
  let body: Uint8Array<ArrayBuffer>;
  try {
    body = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data));
  } catch {
    throw new Error('Wrong passphrase, or the file was changed or damaged.');
  }
  if (env.compression === 'none' && body.length > BACKUP_LIMITS.maxPlainBytes) throw new Error(GENERIC);
  const plain = env.compression === 'gzip' ? await pipe(body, new DecompressionStream('gzip'), BACKUP_LIMITS.maxPlainBytes) : body;
  let payload: T;
  try {
    payload = JSON.parse(dec.decode(plain)) as T;
  } catch {
    throw new Error(GENERIC);
  }
  return { payload, created: typeof env.created === 'string' ? env.created : '' };
}
