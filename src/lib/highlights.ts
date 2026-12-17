/**
 * 一文を残す。端末内の store に保存し、本棚の「一文」タブと本文の下線に使う。
 * 位置は段落ID（data-pid）と親文字オフセット（ルビの読みを数えない）で持つ。
 */
import { store, type Highlight } from './store';

export type { Highlight };

export async function listHighlights(): Promise<Highlight[]> {
  return [...store.data.highlights].sort((a, b) => b.createdAt - a.createdAt);
}

export async function addHighlight(h: Omit<Highlight, 'id' | 'createdAt'>): Promise<Highlight> {
  if (!h.text || h.end <= h.start) throw new Error('empty highlight');
  // 同じ箇所を二度残さない
  const dup = store.data.highlights.find((x) => x.workId === h.workId && x.blockId === h.blockId && x.start === h.start && x.end === h.end);
  if (dup) return dup;
  const full: Highlight = { ...h, id: newId(), createdAt: Date.now() };
  store.addHighlight(full);
  return full;
}

export async function removeHighlight(id: string): Promise<void> {
  store.removeHighlight(id);
}

/** 作品内の一文（同期。描画用） */
export function highlightsOf(workId: string): Highlight[] {
  return store.data.highlights.filter((h) => h.workId === workId);
}

function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  } catch {
    /* 下へ */
  }
  return `h${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

// ---------- DOM との対応（親文字オフセット ⇔ Range） ----------

const isRuby = (n: Node) => {
  const el = n.parentElement;
  return !!el && (el.tagName === 'RT' || el.tagName === 'RP');
};

/** 段落要素内の、ルビの読みを除いたテキストノード列 */
function baseTexts(block: Element): Text[] {
  const out: Text[] = [];
  const w = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let n: Node | null;
  while ((n = w.nextNode())) if (!isRuby(n)) out.push(n as Text);
  return out;
}

/** 親文字オフセット start..end を DOM の Range にする */
export function rangeOf(block: Element, start: number, end: number): Range | null {
  const texts = baseTexts(block);
  const r = document.createRange();
  let acc = 0;
  let started = false;
  for (const t of texts) {
    const len = t.data.length;
    if (!started && start < acc + len) {
      r.setStart(t, start - acc);
      started = true;
    }
    if (started && end <= acc + len) {
      r.setEnd(t, end - acc);
      return r;
    }
    acc += len;
  }
  return null;
}

/** DOM 上の位置（node, offset）を段落内の親文字オフセットにする。ルビの読みの中なら親文字の末尾に寄せる */
function offsetIn(block: Element, node: Node, offset: number): number {
  const texts = baseTexts(block);
  let acc = 0;
  if (node.nodeType !== Node.TEXT_NODE) {
    // 要素境界: その位置より前にある親文字を数える
    const probe = document.createRange();
    probe.setStart(block, 0);
    try {
      probe.setEnd(node, offset);
    } catch {
      return 0;
    }
    for (const t of texts) {
      if (probe.comparePoint(t, t.data.length) <= 0) acc += t.data.length;
      else if (probe.comparePoint(t, 0) <= 0) break;
    }
    return acc;
  }
  if (isRuby(node)) {
    const ruby = node.parentElement!.closest('ruby');
    for (const t of texts) {
      if (ruby && ruby.contains(t)) {
        acc += t.data.length;
        continue;
      }
      if (ruby && ruby.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) return acc;
      acc += t.data.length;
    }
    return acc;
  }
  for (const t of texts) {
    if (t === node) return acc + offset;
    acc += t.data.length;
  }
  return acc;
}

export interface SelectionSpan {
  blockId: string;
  start: number;
  end: number;
  text: string;
}

/**
 * 現在の選択を段落単位の一文にする。複数段落にまたがる場合は最初の段落の範囲に切り詰める。
 * root の外、または空白だけの選択なら null。
 */
export function spanFromSelection(root: Element, sel: Selection | null): SelectionSpan | null {
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  const blockOf = (n: Node) => (n.nodeType === Node.ELEMENT_NODE ? (n as Element) : n.parentElement)?.closest('[data-pid]') ?? null;
  const sb = blockOf(range.startContainer);
  const eb = blockOf(range.endContainer);
  if (!sb || !root.contains(sb)) return null;
  const blockId = sb.getAttribute('data-pid')!;
  const full = baseTexts(sb)
    .map((t) => t.data)
    .join('');
  let start = offsetIn(sb, range.startContainer, range.startOffset);
  let end = eb === sb ? offsetIn(sb, range.endContainer, range.endOffset) : full.length;
  if (end < start) [start, end] = [end, start];
  // 前後の空白（字下げの全角空白など）は含めない
  while (start < end && /\s/.test(full[start])) start++;
  while (end > start && /\s/.test(full[end - 1])) end--;
  if (end <= start) return null;
  return { blockId, start, end, text: full.slice(start, end) };
}
