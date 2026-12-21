import { describe, expect, it } from 'vitest';
import { createRng, fieldRng } from '../src/core/rng';
import { cyrb128, fnv1a32 } from '../src/core/hash';

describe('hash', () => {
  it('fnv1a32 is stable and well-known', () => {
    expect(fnv1a32('')).toBe(0x811c9dc5);
    expect(fnv1a32('a')).toBe(0xe40c292c);
    expect(fnv1a32('foobar')).toBe(0xbf9cf968);
  });

  it('cyrb128 returns 4 unsigned 32-bit words, deterministic', () => {
    const a = cyrb128('dummydeck');
    const b = cyrb128('dummydeck');
    expect(a).toEqual(b);
    for (const word of a) {
      expect(Number.isInteger(word)).toBe(true);
      expect(word).toBeGreaterThanOrEqual(0);
      expect(word).toBeLessThan(2 ** 32);
    }
    expect(cyrb128('dummydeck')).not.toEqual(cyrb128('dummydeck2'));
  });
});

describe('rng', () => {
  it('same seed produces the same sequence', () => {
    const a = createRng('seed-1');
    const b = createRng('seed-1');
    const seqA = Array.from({ length: 50 }, () => a.next());
    const seqB = Array.from({ length: 50 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it('different seeds diverge immediately', () => {
    const a = createRng('seed-1');
    const b = createRng('seed-2');
    const seqA = Array.from({ length: 10 }, () => a.next());
    const seqB = Array.from({ length: 10 }, () => b.next());
    expect(seqA).not.toEqual(seqB);
  });

  it('next() stays in [0, 1)', () => {
    const rng = createRng('range');
    for (let i = 0; i < 10_000; i++) {
      const v = rng.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  it('int() is inclusive, respects bounds and covers the full range', () => {
    const rng = createRng('int');
    const seen = new Set<number>();
    for (let i = 0; i < 500; i++) {
      const v = rng.int(1, 6);
      expect(Number.isInteger(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(6);
      seen.add(v);
    }
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
    expect(rng.int(5, 5)).toBe(5);
  });

  it('pick() throws on an empty array and returns elements of the input', () => {
    const rng = createRng('pick');
    expect(() => rng.pick([])).toThrow();
    const items = ['a', 'b', 'c'] as const;
    for (let i = 0; i < 20; i++) expect(items).toContain(rng.pick(items));
  });

  it('shuffle() is a deterministic permutation and does not mutate input', () => {
    const input = [1, 2, 3, 4, 5, 6, 7, 8];
    const copy = [...input];
    const a = createRng('shuffle').shuffle(input);
    const b = createRng('shuffle').shuffle(input);
    expect(a).toEqual(b);
    expect(a).not.toEqual(input);
    expect([...a].sort()).toEqual(copy);
    expect(input).toEqual(copy);
  });

  it('string() uses only the alphabet and has the requested length', () => {
    const rng = createRng('str');
    const s = rng.string(64, 'ab');
    expect(s).toHaveLength(64);
    expect(s).toMatch(/^[ab]+$/);
  });

  it('fork() gives a reproducible independent stream', () => {
    const a = createRng('root').fork('child');
    const b = createRng('root').fork('child');
    const c = createRng('root').fork('other');
    const seqA = Array.from({ length: 10 }, () => a.next());
    expect(seqA).toEqual(Array.from({ length: 10 }, () => b.next()));
    expect(seqA).not.toEqual(Array.from({ length: 10 }, () => c.next()));
  });

  it('fieldRng depends on seed, profile and field key', () => {
    const base = fieldRng('s', 'p', '0:email').next();
    expect(fieldRng('s', 'p', '0:email').next()).toBe(base);
    expect(fieldRng('s2', 'p', '0:email').next()).not.toBe(base);
    expect(fieldRng('s', 'p2', '0:email').next()).not.toBe(base);
    expect(fieldRng('s', 'p', '1:email').next()).not.toBe(base);
  });
});
