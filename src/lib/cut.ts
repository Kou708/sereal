/**
 * 発見画面の切り出し位置を決める。
 * - 表示領域に完全に収まる行だけを対象にする（次の行の上半分を見せない）
 * - 文末または段落末で区切る。長い一文なら読点、それも無ければ完全に見える行の末尾
 * - 原文にない記号は足さない（切った行の残りは紙と同じ白で覆うだけ）
 */
import { chars, type CharBox } from './geometry';

export interface Cut {
  pid: string;
  off: number;
  /** 本文要素の上端から見た切り出し高さ */
  clip: number;
  /** 切った行の残りを覆う矩形（本文要素基準） */
  mask: { left: number; top: number; width: number; height: number } | null;
  /** 表示される行数 */
  lines: number;
  /** 切り出し最後の文字の上端（ビューポート基準） */
  top: number;
  /** 全文が収まった（冒頭データの終わりまで見えている） */
  whole: boolean;
}

const CLOSERS = '」』）〕】〉》"\u2019\u201d';
const STOPS = '。！？!?';

interface Line {
  top: number;
  bottom: number;
  chars: CharBox[];
}

export function computeCut(body: HTMLElement, maxBottom: number, opts: { minLines?: number } = {}): Cut | null {
  const cs = getComputedStyle(body.querySelector('.text') ?? body);
  const fs = parseFloat(cs.fontSize) || 16;
  const lh = parseFloat(cs.lineHeight) || fs * 2;
  const half = (lh - fs) / 2;
  const box = body.getBoundingClientRect();
  const lines: Line[] = [];
  let exhausted = true;
  for (const c of chars(body, (top) => top > maxBottom + lh)) {
    const last = lines[lines.length - 1];
    if (!last || c.rect.top > last.top + fs * 0.6) lines.push({ top: c.rect.top, bottom: c.rect.bottom, chars: [c] });
    else {
      last.chars.push(c);
      last.bottom = Math.max(last.bottom, c.rect.bottom);
    }
  }
  // 最後の行より先に文字があったか（打ち切りかどうか）
  const allChars = lines.flatMap((l) => l.chars);
  const lastAll = allChars[allChars.length - 1];
  const fit = lines.filter((l) => {
    const center = (l.top + l.bottom) / 2;
    return center + fs / 2 + Math.min(half, 6) <= maxBottom;
  });
  if (fit.length < lines.length) exhausted = false;
  if (fit.length === 0) return null;
  const flat = fit.flatMap((l, li) => l.chars.map((c) => ({ c, li })));
  // 8行を目安に、狭い画面では収まる行数の2行手前までの文末を許す
  const minLines = Math.min(opts.minLines ?? 8, Math.max(1, fit.length - 2));
  const isSentenceEnd = (k: number) => {
    const c = flat[k].c;
    const next = flat[k + 1]?.c ?? (k + 1 >= flat.length ? undefined : undefined);
    if (c.pEnd) return true;
    if (STOPS.includes(c.ch)) return !(next && next.pid === c.pid && CLOSERS.includes(next.ch));
    if (CLOSERS.includes(c.ch)) {
      const prev = flat[k - 1]?.c;
      return !!prev && (STOPS.includes(prev.ch) || c.pEnd);
    }
    return false;
  };
  let pick = -1;
  const whole = exhausted && fit.length === lines.length;
  if (whole) pick = flat.length - 1;
  if (pick < 0)
    for (let k = flat.length - 1; k >= 0; k--) {
      if (flat[k].li + 1 < minLines) break;
      if (isSentenceEnd(k)) {
        pick = k;
        break;
      }
    }
  if (pick < 0)
    for (let k = flat.length - 1; k >= 0; k--) {
      if (flat[k].li + 1 < minLines) break;
      if ('、，,'.includes(flat[k].c.ch)) {
        pick = k;
        break;
      }
    }
  if (pick < 0) pick = flat.length - 1;
  const chosen = flat[pick];
  const line = fit[chosen.li];
  const center = (line.top + line.bottom) / 2;
  let clipBottom = Math.min(center + lh / 2, maxBottom);
  // 次の行のルビ（読み）が上から覗かないよう、後続行のルビ上端より手前で切る
  for (const rt of body.querySelectorAll('rt')) {
    const r = rt.getBoundingClientRect();
    if (r.height > 0 && r.top > center && r.top < clipBottom) clipBottom = Math.max(line.bottom, r.top - 1);
  }
  const lineChars = line.chars;
  const isLastOnLine = lineChars[lineChars.length - 1] === chosen.c;
  let mask: Cut['mask'] = null;
  if (!isLastOnLine) {
    const left = chosen.c.rect.right - box.left;
    mask = { left, top: center - lh / 2 - box.top, width: box.width - left + 4, height: lh };
  }
  void lastAll;
  return {
    pid: chosen.c.pid,
    off: chosen.c.off,
    clip: Math.ceil(clipBottom - box.top),
    mask,
    lines: chosen.li + 1,
    top: chosen.c.rect.top,
    whole: whole && pick === flat.length - 1,
  };
}
