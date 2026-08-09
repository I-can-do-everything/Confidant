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

function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  const out = new Response(new Blob([bytes]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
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
  let env: Envelope;
  try {
    env = JSON.parse(text);
  } catch {
    throw new Error('This is not a Confidant backup file.');
  }
  if (env?.format !== BACKUP_FORMAT) throw new Error('This is not a Confidant backup file.');
  if (env.version !== 1 || env.kdf?.name !== 'PBKDF2' || env.cipher?.name !== 'AES-GCM') throw new Error('This backup was made by a newer version of Confidant.');
  const key = await deriveKey(passphrase, fromB64(env.kdf.salt), env.kdf.iterations);
  let body: Uint8Array<ArrayBuffer>;
  try {
    body = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromB64(env.cipher.iv) }, key, fromB64(env.data)));
  } catch {
    throw new Error('Wrong passphrase, or the file was changed or damaged.');
  }
  const plain = env.compression === 'gzip' ? await pipe(body, new DecompressionStream('gzip')) : body;
  return { payload: JSON.parse(dec.decode(plain)) as T, created: env.created };
}
