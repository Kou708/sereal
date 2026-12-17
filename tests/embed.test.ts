import { describe, expect, it } from 'vitest';
import { neighbors, normalize, openingInput } from '../scripts/embed.ts';
import type { Work } from '../src/shared/types.ts';

describe('埋め込みと近傍計算', () => {
  it('入力は題名・著者・見出しを含まない冒頭約300字', () => {
    const w = {
      title: '題名X',
      author: '著者Y',
      blocks: [
        { k: 'h', id: 'h1', text: '一', level: 1 },
        { k: 'p', id: 'p1', c: [{ k: 't', s: '　' + 'あ'.repeat(200) }] },
        { k: 'p', id: 'p2', c: [{ k: 'r', b: '漢', rt: 'かん' }, { k: 't', s: 'い'.repeat(200) }] },
      ],
    } as unknown as Work;
    const s = openingInput(w);
    expect(s.length).toBe(300);
    expect(s).not.toContain('題名X');
    expect(s).not.toContain('一');
    expect(s).not.toContain('かん');
    expect(s.startsWith('あ')).toBe(true);
  });
  it('正規化してコサイン類似度順に近傍を返す（自分自身を含めない）', () => {
    expect(normalize([3, 4])).toEqual([0.6, 0.8]);
    const n = neighbors(['a', 'b', 'c'], [[1, 0], [10, 1], [0, 1]], 2);
    expect(n.a.map((x) => x.id)).toEqual(['b', 'c']);
    expect(n.a[0].score).toBeCloseTo(0.995, 3);
    expect(n.a.some((x) => x.id === 'a')).toBe(false);
  });
});
