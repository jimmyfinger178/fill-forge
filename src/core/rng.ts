// Deterministic pseudo-random number generator (sfc32 seeded by cyrb128).
// The same seed string always yields the same sequence on every platform.
import { cyrb128 } from './hash';

export interface Rng {
  /** Uniform float in [0, 1). */
  next(): number;
  /** Uniform integer in [min, max], inclusive. */
  int(min: number, max: number): number;
  /** Random element of a non-empty array. */
  pick<T>(items: readonly T[]): T;
  /** True with the given probability (default 0.5). */
  bool(probability?: number): boolean;
  /** Returns a new shuffled array; the input is not mutated. */
  shuffle<T>(items: readonly T[]): T[];
  /** Random string of the given length from the alphabet. */
  string(length: number, alphabet: string): string;
  /** Independent-looking stream derived from this stream's seed and a label. */
  fork(label: string): Rng;
}

const ALPHABET_LOWER = 'abcdefghijklmnopqrstuvwxyz';
const ALPHABET_UPPER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const ALPHABET_DIGITS = '0123456789';
export const ALPHABET_ALNUM = ALPHABET_LOWER + ALPHABET_UPPER + ALPHABET_DIGITS;
export const ALPHABET_LOWER_DIGITS = ALPHABET_LOWER + ALPHABET_DIGITS;

class Sfc32Rng implements Rng {
  private a: number;
  private b: number;
  private c: number;
  private d: number;
  private readonly seed: string;

  constructor(seed: string) {
    this.seed = seed;
    const [a, b, c, d] = cyrb128(seed);
    this.a = a;
    this.b = b;
    this.c = c;
    this.d = d;
    // Warm up the state so nearby seeds diverge immediately.
    for (let i = 0; i < 12; i++) this.next();
  }

  next(): number {
    this.a >>>= 0;
    this.b >>>= 0;
    this.c >>>= 0;
    this.d >>>= 0;
    let t = (this.a + this.b) | 0;
    this.a = this.b ^ (this.b >>> 9);
    this.b = (this.c + (this.c << 3)) | 0;
    this.c = (this.c << 21) | (this.c >>> 11);
    this.d = (this.d + 1) | 0;
    t = (t + this.d) | 0;
    this.c = (this.c + t) | 0;
    return (t >>> 0) / 4294967296;
  }

  int(min: number, max: number): number {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick: empty array');
    const item = items[this.int(0, items.length - 1)];
    if (item === undefined) throw new Error('Rng.pick: index out of range');
    return item;
  }

  bool(probability = 0.5): boolean {
    return this.next() < probability;
  }

  shuffle<T>(items: readonly T[]): T[] {
    const out = [...items];
    for (let i = out.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      const tmp = out[i];
      const other = out[j];
      if (tmp === undefined || other === undefined) continue;
      out[i] = other;
      out[j] = tmp;
    }
    return out;
  }

  string(length: number, alphabet: string): string {
    if (alphabet.length === 0) throw new Error('Rng.string: empty alphabet');
    let out = '';
    for (let i = 0; i < Math.max(0, Math.floor(length)); i++) out += alphabet[this.int(0, alphabet.length - 1)];
    return out;
  }

  fork(label: string): Rng {
    return createRng(`${this.seed}/${label}`);
  }
}

/** Creates a deterministic generator stream from an arbitrary seed string. */
export function createRng(seed: string): Rng {
  return new Sfc32Rng(seed);
}

/** Builds the per-field stream: seed + profile + field key. */
export function fieldRng(seed: string, profileId: string, fieldKey: string): Rng {
  return createRng(`${seed}|${profileId}|${fieldKey}`);
}

/** Random seed for the popup: 8 hex characters from the platform CSPRNG. */
export function randomSeed(): string {
  const bytes = new Uint8Array(4);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
