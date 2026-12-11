import { describe, expect, test } from 'bun:test';
import { createBatcher } from './batcher';

describe('createBatcher', () => {
  test('merges calls in the same window into one request and dedupes keys', async () => {
    const calls: string[][] = [];
    const b = createBatcher<string>(async (keys) => {
      calls.push(keys);
      return new Map(keys.filter((k) => k !== 'gone').map((k) => [k, k.toUpperCase()]));
    });
    const out = await Promise.all([b.load('a'), b.load('b'), b.load('a'), b.load('gone')]);
    expect(out).toEqual(['A', 'B', 'A', null]);
    expect(calls).toEqual([['a', 'b', 'gone']]);
  });
  test('splits batches above maxBatch', async () => {
    const calls: number[] = [];
    const b = createBatcher<number>(
      async (keys) => {
        calls.push(keys.length);
        return new Map(keys.map((k) => [k, 1]));
      },
      5,
      2
    );
    await Promise.all(['1', '2', '3'].map((k) => b.load(k)));
    expect(calls).toEqual([2, 1]);
  });
  test('a failed request rejects every waiter', async () => {
    const b = createBatcher<number>(async () => {
      throw new Error('down');
    });
    const results = await Promise.allSettled([b.load('a'), b.load('b')]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'rejected']);
  });
});
