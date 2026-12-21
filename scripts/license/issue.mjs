// Issues a signed Dummy Deck license key with the private key from .secrets/.
// Key format: DD1-<base64url(payloadJSON)>.<base64url(signature)>
// Signature: ECDSA P-256 + SHA-256 (raw r||s, i.e. ieee-p1363) over the ASCII bytes
// of the base64url payload segment, which is exactly what WebCrypto verifies.
//
// Usage:
//   node scripts/license/issue.mjs --edition pro --name "Ivan Petrov" --seats 1 --days 365
//   node scripts/license/issue.mjs --edition team --name "QA Team" --seats 5 --days 365
//   node scripts/license/issue.mjs --edition demo --name "Dummy Deck Demo" --seats 1 --exp 2030-12-31
// Options: --id <id>, --iat <unix seconds>, --exp <YYYY-MM-DD>, --days <n>,
//          --key <path to private PEM>, --json
// The key itself is printed to stdout (one line); all human notes go to stderr.
import { createPrivateKey, randomBytes, sign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { sanitizeLicensePayload } from '../../src/shared/license.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DEFAULT_PRIVATE = join(root, '.secrets', 'license-private-key.pem');
const DAY_SECONDS = 86_400;

export function formatExpiryDate(exp) {
  return new Date(exp * 1000).toISOString().slice(0, 10);
}

/** Parses YYYY-MM-DD as the last second of that day in UTC. */
export function parseExpiryDate(raw) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw new Error('--exp must be a date in YYYY-MM-DD format');
  const [y, m, d] = raw.split('-').map(Number);
  const start = Date.UTC(y, m - 1, d, 0, 0, 0);
  const check = new Date(start);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    throw new Error(`--exp is not a valid calendar date: ${raw}`);
  }
  return Math.floor(start / 1000) + DAY_SECONDS - 1;
}

/** Signs a validated payload and returns the DD1 key. */
export function signLicense(payload, privateKeyPem) {
  const clean = sanitizeLicensePayload(payload);
  if (!clean) throw new Error('Payload failed validation');
  const privateKey = createPrivateKey(privateKeyPem);
  if (privateKey.asymmetricKeyType !== 'ec') throw new Error('License private key must be an EC (P-256) key');
  const json = JSON.stringify(clean);
  const payloadSegment = Buffer.from(json, 'utf8').toString('base64url');
  const signature = sign('sha256', Buffer.from(payloadSegment, 'ascii'), { key: privateKey, dsaEncoding: 'ieee-p1363' });
  if (signature.length !== 64) throw new Error(`Unexpected ECDSA signature length: ${signature.length}`);
  return `DD1-${payloadSegment}.${signature.toString('base64url')}`;
}

function parseArgs(argv) {
  const args = {};
  const valued = new Set(['--edition', '--name', '--seats', '--days', '--exp', '--id', '--iat', '--key']);
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--json') {
      args.json = true;
      continue;
    }
    if (!valued.has(arg)) throw new Error(`Unknown argument: ${arg}`);
    const value = argv[++i];
    if (value === undefined) throw new Error(`${arg} requires a value`);
    args[arg.slice(2)] = value;
  }
  return args;
}

function parseInteger(raw, name, min, max) {
  if (!/^\d+$/.test(raw)) throw new Error(`${name} must be a non-negative integer`);
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < min || value > max) throw new Error(`${name} must be between ${min} and ${max}`);
  return value;
}

export function buildPayload(args, nowSeconds = Math.floor(Date.now() / 1000)) {
  const edition = args.edition;
  if (edition !== 'pro' && edition !== 'team' && edition !== 'demo') {
    throw new Error('--edition is required: pro, team or demo');
  }
  if (typeof args.name !== 'string') throw new Error('--name is required');
  const name = args.name.trim();
  if (name.length === 0 || name.length > 120) throw new Error('--name must be 1..120 characters');
  if (/[\u0000-\u001f\u007f]/.test(name)) throw new Error('--name must not contain control characters');

  const seats = args.seats === undefined ? (edition === 'team' ? 5 : 1) : parseInteger(args.seats, '--seats', 1, 100_000);
  if (edition === 'team' && seats < 1) throw new Error('--seats must be positive');
  if (edition === 'demo' && seats !== 1) throw new Error('demo licenses are issued for exactly 1 seat');

  const iat = args.iat === undefined ? nowSeconds : parseInteger(args.iat, '--iat', 1, 4_000_000_000);
  let exp;
  if (args.exp !== undefined && args.days !== undefined) throw new Error('Use either --exp or --days, not both');
  if (args.exp !== undefined) exp = parseExpiryDate(args.exp);
  else {
    const days = args.days === undefined ? 365 : parseInteger(args.days, '--days', 1, 36_500);
    exp = iat + days * DAY_SECONDS;
  }
  if (exp <= iat) throw new Error('Expiry must be later than the issue time');

  const datePart = new Date(iat * 1000).toISOString().slice(0, 10).replace(/-/g, '');
  const prefix = edition === 'demo' ? 'demo' : 'lic';
  const id = args.id ?? `${prefix}-${datePart}-${randomBytes(4).toString('hex')}`;

  const payload = sanitizeLicensePayload({ v: 1, id, edition, name, seats, iat, exp });
  if (!payload) throw new Error('Constructed payload failed validation');
  return payload;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const payload = buildPayload(args);
  const keyPath = args.key !== undefined ? resolve(args.key) : DEFAULT_PRIVATE;
  let privateKeyPem;
  try {
    privateKeyPem = await readFile(keyPath, 'utf8');
  } catch {
    throw new Error(`Cannot read private key at ${keyPath}. Run "node scripts/license/keygen.mjs" first or pass --key <path>.`);
  }
  const key = signLicense(payload, privateKeyPem);
  if (args.json) {
    process.stdout.write(`${JSON.stringify({ key, payload })}\n`);
  } else {
    process.stdout.write(`${key}\n`);
  }
  process.stderr.write(
    `Issued ${payload.edition} license ${payload.id} for ${payload.name} (${payload.seats} seat(s)), valid until ${formatExpiryDate(payload.exp)} (unix ${payload.exp}).\n`,
  );
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
}
