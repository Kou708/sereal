/**
 * タイムラインのタブ（近代文学・おすすめ・フォロー中）と並びの組み立て。純粋関数だけ。
 */
export type Tab = 'classics' | 'recommended' | 'following';

export const TABS: { key: Tab; label: string }[] = [
  { key: 'classics', label: '近代文学' },
  { key: 'recommended', label: 'おすすめ' },
  { key: 'following', label: 'フォロー中' },
];
export const DEFAULT_TAB: Tab = 'recommended';
export const isTab = (v: unknown): v is Tab => v === 'classics' || v === 'recommended' || v === 'following';

/** 隣のタブ（端では null） */
export function neighborTab(t: Tab, dir: 1 | -1): Tab | null {
  const i = TABS.findIndex((x) => x.key === t) + dir;
  return i >= 0 && i < TABS.length ? TABS[i].key : null;
}

/**
 * おすすめ: 収録作品（近代文学）の並びに、投稿作品を「収録1 → 投稿1 → 収録2 → 投稿1 …」の割合で差し込む。
 * 投稿が無ければ近代文学と同じ並び。投稿が余ったら末尾に続ける。
 */
export function mixTimeline(classics: string[], posts: string[]): string[] {
  const out: string[] = [];
  let p = 0;
  classics.forEach((c, i) => {
    out.push(c);
    if (p < posts.length && (i === 0 || i % 2 === 0)) out.push(posts[p++]);
  });
  return out.concat(posts.slice(p));
}

/** 並び list の idx 番目までに含まれる収録作品の数 − 1（近代文学の並びでの位置。並べ替えから守る範囲） */
export function classicsPosition(list: string[], idx: number, isClassic: (id: string) => boolean): number {
  let n = -1;
  for (let i = 0; i <= Math.min(idx, list.length - 1); i++) if (isClassic(list[i])) n++;
  return n;
}

/** 横方向のスワイプか（縦スクロールと区別する） */
export function swipeDir(dx: number, dy: number, dt: number): 1 | -1 | 0 {
  const ax = Math.abs(dx);
  if (ax < 56 || ax <= Math.abs(dy) * 2) return 0;
  // ゆっくり大きく動かした場合も、すばやく払った場合も受け付ける
  if (ax < 90 && dt > 600) return 0;
  return dx < 0 ? 1 : -1;
}
