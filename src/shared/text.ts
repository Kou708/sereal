import type { Block, Inline } from './types';

export const READ_CHARS_PER_MINUTE = 500;

export function inlineParent(i: Inline): string {
  return i.k === 'r' ? i.b : i.s;
}

export function blockParent(b: Block): string {
  if (b.k === 'p') return b.c.map(inlineParent).join('');
  if (b.k === 'h') return b.text;
  return '';
}

/** 親文字（ルビの読みを除く）の連結 */
export function parentText(blocks: Block[]): string {
  return blocks.map(blockParent).join('');
}

/** 字数に数えない空白（字下げの全角空白は数えない） */
export function countChars(s: string): number {
  return [...s.replace(/[\s\u3000]/g, '')].length;
}

/** 読了目安（分）。親文字のみ、毎分500字で切り上げ */
export function minutesFor(chars: number): number {
  return Math.max(1, Math.ceil(chars / READ_CHARS_PER_MINUTE));
}
