import { describe, expect, it } from 'vitest';
import { classicsPosition, mixTimeline, neighborTab, swipeDir, TABS } from '../src/lib/timeline';

describe('タイムラインのタブ', () => {
  it('タブは 近代文学・おすすめ・フォロー中 の順', () => {
    expect(TABS.map((t) => t.label)).toEqual(['近代文学', 'おすすめ', 'フォロー中']);
    expect(neighborTab('classics', -1)).toBeNull();
    expect(neighborTab('classics', 1)).toBe('recommended');
    expect(neighborTab('following', 1)).toBeNull();
  });
  it('おすすめ: 投稿が無ければ近代文学と同じ並び。あれば収録作品の間に差し込み、余りは末尾へ', () => {
    const c = ['a', 'b', 'c', 'd', 'e'];
    expect(mixTimeline(c, [])).toEqual(c);
    expect(mixTimeline(c, ['p1', 'p2'])).toEqual(['a', 'p1', 'b', 'c', 'p2', 'd', 'e']);
    expect(mixTimeline(['a'], ['p1', 'p2', 'p3'])).toEqual(['a', 'p1', 'p2', 'p3']);
  });
  it('おすすめの位置から、近代文学の並びで守る範囲を出す', () => {
    const list = ['a', 'p1', 'b', 'c', 'p2'];
    const isC = (id: string) => !id.startsWith('p');
    expect(classicsPosition(list, 0, isC)).toBe(0);
    expect(classicsPosition(list, 1, isC)).toBe(0);
    expect(classicsPosition(list, 3, isC)).toBe(2);
  });
  it('横に大きく払ったときだけタブを切り替える（縦・斜め・短い操作は除く）', () => {
    expect(swipeDir(-120, 10, 150)).toBe(1);
    expect(swipeDir(120, -10, 150)).toBe(-1);
    expect(swipeDir(-40, 0, 100)).toBe(0);
    expect(swipeDir(160, -100, 160)).toBe(0); // 斜め（既存の「斜め操作では送らない」試験と同じ入力）
    expect(swipeDir(-10, -300, 200)).toBe(0);
    expect(swipeDir(-70, 0, 900)).toBe(0);
  });
});
