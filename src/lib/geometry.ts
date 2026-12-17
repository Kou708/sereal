/**
 * 本文の文字位置と画面座標の対応。
 * 文字位置は段落（data-pid）ごとの親文字のオフセット（UTF-16単位）。ルビの読み（rt）は数えない。
 */

export interface Anchor {
  pid: string;
  off: number;
  /** ビューポート上のY（文字の上端） */
  y: number;
}

function isRubyText(n: Node): boolean {
  let el = n.parentElement;
  while (el) {
    if (el.tagName === 'RT' || el.tagName === 'RP') return true;
    if (el.hasAttribute('data-pid')) return false;
    el = el.parentElement;
  }
  return false;
}

export function textNodesOf(el: Element): Text[] {
  const out: Text[] = [];
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = w.nextNode())) if (!isRubyText(n)) out.push(n as Text);
  return out;
}

const range = () => document.createRange();

/** 1文字の矩形（サロゲートペア対応）。描画されていなければ null */
export function charRect(node: Text, i: number): DOMRect | null {
  const r = range();
  const code = node.data.charCodeAt(i);
  const len = code >= 0xd800 && code <= 0xdbff ? 2 : 1;
  r.setStart(node, i);
  r.setEnd(node, Math.min(node.data.length, i + len));
  const rects = r.getClientRects();
  const rect = rects.length ? rects[rects.length - 1] : r.getBoundingClientRect();
  if (!rect || (rect.width === 0 && rect.height === 0)) return null;
  return rect;
}

/** 段落内のオフセットに対応するテキストノード位置 */
export function locate(p: Element, off: number): { node: Text; i: number } | null {
  let acc = 0;
  for (const t of textNodesOf(p)) {
    if (off < acc + t.data.length) return { node: t, i: off - acc };
    acc += t.data.length;
  }
  return null;
}

export function rectOf(root: ParentNode, pid: string, off: number): DOMRect | null {
  const p = root.querySelector(`[data-pid="${CSS.escape(pid)}"]`);
  if (!p) return null;
  const loc = locate(p, off);
  if (!loc) return null;
  return charRect(loc.node, loc.i);
}

/** 1文字ずつの情報（段落、オフセット、矩形） */
export interface CharBox {
  pid: string;
  off: number;
  ch: string;
  rect: DOMRect;
  /** 段落の最後の文字か */
  pEnd: boolean;
}

export function* chars(root: Element, until?: (top: number) => boolean): Generator<CharBox> {
  const ps = root.querySelectorAll('[data-pid]');
  for (const p of ps) {
    const pid = p.getAttribute('data-pid')!;
    const nodes = textNodesOf(p);
    const total = nodes.reduce((a, n) => a + n.data.length, 0);
    let acc = 0;
    for (const t of nodes) {
      for (let i = 0; i < t.data.length; i++) {
        const code = t.data.charCodeAt(i);
        if (code >= 0xdc00 && code <= 0xdfff) continue;
        const rect = charRect(t, i);
        if (!rect) continue;
        const len = code >= 0xd800 && code <= 0xdbff ? 2 : 1;
        if (until && until(rect.top)) return;
        yield { pid, off: acc + i, ch: t.data.slice(i, i + len), rect, pEnd: acc + i + len >= total };
      }
      acc += t.data.length;
    }
  }
}

/** 指定Y以降に上端がある最初の文字を基準文字として記録する */
export function captureAnchor(root: Element, minY: number): Anchor | null {
  for (const c of chars(root)) {
    if (c.rect.top >= minY - 1 && c.ch.trim() !== '' && c.ch !== '\u3000') return { pid: c.pid, off: c.off, y: c.rect.top };
  }
  return null;
}

/** 基準文字が記録時と同じY座標に来るようにスクロール量を返す（正なら下へ） */
export function anchorDelta(root: ParentNode, a: Anchor): number | null {
  const r = rectOf(root, a.pid, a.off);
  if (!r) return null;
  return r.top - a.y;
}
