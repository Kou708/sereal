import { describe, expect, it } from 'vitest';
import { avoidAdjacentAuthor, initialOrder, rankPool, rerankTail, reshuffle } from '../src/lib/order.ts';
import type { Recs } from '../src/shared/types.ts';

const all = [
  { id: 'a1', author: 'A' },
  { id: 'b1', author: 'B' },
  { id: 'c1', author: 'C' },
  { id: 'a2', author: 'A' },
  { id: 'd1', author: 'D' },
  { id: 'e1', author: 'E' },
  { id: 'b2', author: 'B' },
  { id: 'f1', author: 'F' },
  { id: 'c2', author: 'C' },
  { id: 'g1', author: 'G' },
  { id: 'h1', author: 'H' },
];
const authorOf = (id: string) => all.find((x) => x.id === id)!.author;
const recs: Recs = {
  model: 'test',
  generatedAt: '',
  inputHash: '',
  neighbors: {
    a1: [
      { id: 'h1', score: 0.9 },
      { id: 'g1', score: 0.8 },
      { id: 'f1', score: 0.7 },
      { id: 'e1', score: 0.6 },
    ],
  },
};
const noAdjacent = (o: string[]) => o.every((id, i) => i === 0 || authorOf(id) !== authorOf(o[i - 1]));

describe('並び', () => {
  it('好みが無い・推薦データが無い場合は編集順', () => {
    const o = initialOrder(all, null, [], new Set());
    expect(o).toEqual(all.map((x) => x.id));
    expect(initialOrder(all, recs, [], new Set())).toEqual(all.map((x) => x.id));
  });
  it('表示済みは後ろへ', () => {
    const o = initialOrder(all, null, [], new Set(['a1', 'b1']));
    expect(o.slice(-2).sort()).toEqual(['a1', 'b1']);
    expect(new Set(o).size).toBe(all.length);
  });
  it('保存・読了があると5本中3本が近い候補、2本が異なる作家（好みの作家以外）', () => {
    const pool = all.filter((x) => x.id !== 'a1');
    const o = rankPool(pool, recs, ['a1'], 'a1', all);
    expect(new Set(o).size).toBe(pool.length);
    const first5 = o.slice(0, 5);
    const near = first5.filter((id) => ['h1', 'g1', 'f1', 'e1'].includes(id));
    expect(near.length).toBeGreaterThanOrEqual(3);
    expect([first5[1], first5[3]].every((id) => authorOf(id) !== 'A')).toBe(true);
    expect(noAdjacent(['a1', ...o])).toBe(true);
  });
  it('再推薦で表示中と直後の作品は動かない', () => {
    const order = all.map((x) => x.id);
    const out = rerankTail(order, 2, all, recs, ['a1'], new Set(['a1', 'b1', 'c1']));
    expect(out.slice(0, 4)).toEqual(order.slice(0, 4));
    expect(new Set(out).size).toBe(order.length);
    expect(out.slice(4, 7)).toContain('h1');
  });
  it('AI停止（推薦データなし）でも並びは壊れない', () => {
    const order = all.map((x) => x.id);
    const out = rerankTail(order, 0, all, null, ['a1'], new Set(['a1']));
    expect(out.slice(0, 2)).toEqual(order.slice(0, 2));
    expect(new Set(out).size).toBe(order.length);
  });
  it('隣接する同作家を避ける', () => {
    expect(noAdjacent(avoidAdjacentAuthor(['a1', 'a2', 'b1', 'b2', 'c1'], authorOf))).toBe(true);
  });
  it('もう一度読む: 全作品を含み、同作家が隣り合わない', () => {
    let seed = 7;
    const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let k = 0; k < 20; k++) {
      const o = reshuffle(all, rand);
      expect(new Set(o).size).toBe(all.length);
      expect(noAdjacent(o)).toBe(true);
    }
  });
});
