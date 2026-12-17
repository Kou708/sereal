/**
 * 作品の並び。初期は編集順。保存と読了を強い好みの手がかりとして、
 * 未表示の候補を「近い候補3：異なる作家・語り口2」の割合で端末内で並べ替える。
 * 表示中と直後の作品は動かさない。履歴や個人情報はどこにも送らない。
 */
import type { Recs } from '../shared/types';

export interface OrderItem {
  id: string;
  author: string;
}

/** 隣り合う作品が同じ作家にならないよう、元の順をできるだけ保って並べ直す */
export function avoidAdjacentAuthor(ids: string[], authorOf: (id: string) => string, before?: string): string[] {
  const rest = [...ids];
  const out: string[] = [];
  let prev = before;
  while (rest.length) {
    let k = rest.findIndex((x) => !prev || authorOf(x) !== authorOf(prev));
    if (k < 0) {
      // 残りがすべて同じ作家: 既に並べた位置のうち、前後と作家が異なる隙間へ入れる
      const x = rest.shift()!;
      const a = authorOf(x);
      const pos = out.findIndex((_, i) => authorOf(out[i]) !== a && (i === 0 ? (before ? authorOf(before) !== a : true) : authorOf(out[i - 1]) !== a));
      if (pos >= 0) out.splice(pos, 0, x);
      else out.push(x);
      prev = out[out.length - 1];
      continue;
    }
    // 先に来る別作家を前に出すと、残りが同作家だけになる場合がある。残りの偏りを避けるため最多作家を優先
    const counts = new Map<string, number>();
    rest.forEach((x) => counts.set(authorOf(x), (counts.get(authorOf(x)) ?? 0) + 1));
    const top = [...counts.entries()].sort((p, q) => q[1] - p[1])[0];
    if (top && top[1] * 2 > rest.length + 1 && top[0] !== (prev ? authorOf(prev) : '')) {
      const j = rest.findIndex((x) => authorOf(x) === top[0]);
      if (j >= 0) k = j;
    }
    const [x] = rest.splice(k, 1);
    out.push(x);
    prev = x;
  }
  return out;
}

export function affinity(recs: Recs | null, liked: string[], id: string): number {
  if (!recs) return 0;
  let best = 0;
  for (const l of liked) {
    const n = recs.neighbors[l]?.find((x) => x.id === id);
    if (n && n.score > best) best = n.score;
  }
  return best;
}

/**
 * 候補 pool（編集順）を好みに合わせて並べる。
 * liked が空、または推薦データが無い場合は編集順のまま（作家の隣接だけ避ける）。
 */
export function rankPool(pool: OrderItem[], recs: Recs | null, liked: string[], before?: string, all: OrderItem[] = pool): string[] {
  const authorOf = (id: string) => all.find((p) => p.id === id)?.author ?? '';
  if (!recs || liked.length === 0) return avoidAdjacentAuthor(pool.map((p) => p.id), authorOf, before);
  const likedAuthors = new Set(liked.map(authorOf));
  const near = [...pool].sort((a, b) => affinity(recs, liked, b.id) - affinity(recs, liked, a.id)).map((p) => p.id);
  const editorial = pool.map((p) => p.id);
  const used = new Set<string>();
  const out: string[] = [];
  let prev = before;
  const take = (cands: string[], diverse: boolean) => {
    const c = cands.find((id) => !used.has(id) && authorOf(id) !== (prev ? authorOf(prev) : '') && (!diverse || (!likedAuthors.has(authorOf(id)) && !out.slice(-4).some((o) => authorOf(o) === authorOf(id)))));
    const pick = c ?? cands.find((id) => !used.has(id));
    if (!pick) return;
    used.add(pick);
    out.push(pick);
    prev = pick;
  };
  while (out.length < pool.length) {
    // 5本ごとに: 近い候補3、異なる作家・語り口2（編集順から）
    for (const slot of [0, 1, 2, 3, 4]) {
      if (out.length >= pool.length) break;
      if (slot === 1 || slot === 3) take(editorial, true);
      else take(near, false);
    }
  }
  return out;
}

/**
 * 表示中(current)と直後(current+1)を固定し、それ以降の未表示部分だけを並べ替える。
 */
export function rerankTail(order: string[], current: number, all: OrderItem[], recs: Recs | null, liked: string[], seen: Set<string>): string[] {
  const fixed = order.slice(0, Math.min(order.length, current + 2));
  const tail = order.slice(fixed.length);
  const unseen = tail.filter((id) => !seen.has(id));
  const seenTail = tail.filter((id) => seen.has(id));
  const pool = all.filter((w) => unseen.includes(w.id));
  // 編集順を保った pool を渡す
  const ranked = rankPool(pool, recs, liked, fixed[fixed.length - 1], all);
  return [...fixed, ...ranked, ...seenTail];
}

/** 新しいセッションの並び: 未表示を先に（好みで並べ替え）、表示済みを後ろに */
export function initialOrder(all: OrderItem[], recs: Recs | null, liked: string[], seen: Set<string>): string[] {
  const unseen = all.filter((w) => !seen.has(w.id));
  const seenItems = all.filter((w) => seen.has(w.id));
  const head = rankPool(unseen, recs, liked, undefined, all);
  const authorOf = (id: string) => all.find((p) => p.id === id)?.author ?? '';
  return [...head, ...avoidAdjacentAuthor(seenItems.map((s) => s.id), authorOf, head[head.length - 1])];
}

/** 「もう一度読む」: 再シャッフル（作家の隣接を避ける） */
export function reshuffle(all: OrderItem[], rand: () => number = Math.random): string[] {
  const ids = all.map((w) => w.id);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  const authorOf = (id: string) => all.find((p) => p.id === id)?.author ?? '';
  return avoidAdjacentAuthor(ids, authorOf);
}
