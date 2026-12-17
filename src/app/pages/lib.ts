import type { WorkSummary } from '../../shared/types';
import type { Author } from './types';

/** 作品の契約拡張（A が追加）。型が入るまでは構造的に追加して扱う */
export type PageWork = WorkSummary;

/** 検索用の正規化: 全角半角・大小・空白・カタカナ/ひらがなの差を無視する */
export function normalize(s: string): string {
  return s
    .normalize('NFKC')
    .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/[\s\u3000]/g, '')
    .toLowerCase();
}

/** 空白区切りの語（正規化済み）。すべてを含むものに一致（AND） */
export function terms(q: string): string[] {
  return q
    .split(/[\s\u3000]+/)
    .map(normalize)
    .filter(Boolean);
}

export type LengthKey = 'all' | 's' | 'm' | 'l';
export const LENGTHS: { key: LengthKey; label: string }[] = [
  { key: 'all', label: 'すべて' },
  { key: 's', label: '5分以内' },
  { key: 'm', label: '15分以内' },
  { key: 'l', label: 'それ以上' },
];
export function lengthOk(minutes: number, k: LengthKey): boolean {
  if (k === 's') return minutes <= 5;
  if (k === 'm') return minutes <= 15;
  if (k === 'l') return minutes > 15;
  return true;
}

export type SortKey = 'index' | 'short' | 'author';
export const SORTS: { key: SortKey; label: string }[] = [
  { key: 'index', label: '編集順' },
  { key: 'short', label: '短い順' },
  { key: 'author', label: '作家順' },
];

export interface AuthorLookup {
  byId: Map<string, Author>;
  byName: Map<string, Author>;
}
export function lookupOf(authors: Author[]): AuthorLookup {
  return { byId: new Map(authors.map((a) => [a.id, a])), byName: new Map(authors.map((a) => [normalize(a.name), a])) };
}
export function authorOf(w: PageWork, l: AuthorLookup): Author | undefined {
  return (w.authorId ? l.byId.get(w.authorId) : undefined) ?? l.byName.get(normalize(w.author));
}

export const minutesLabel = (m: number) => `約${Math.max(1, m)}分`;

export function lifeSpan(a: { born?: string; died?: string }): string | null {
  if (!a.born && !a.died) return null;
  return `${a.born ? `${a.born}年` : '？'}–${a.died ? `${a.died}年` : ''}`;
}

export function firstChar(name: string): string {
  return [...name.trim()][0] ?? '・';
}

export interface FilterState {
  q: string;
  author: string; // '' = すべて、それ以外は作家キー（authorId か名前）
  length: LengthKey;
  sort: SortKey;
}
export const DEFAULT_FILTER: FilterState = { q: '', author: '', length: 'all', sort: 'index' };

/** 作家の絞り込みキー: authorId があればそれ、無ければ作家名 */
export const authorKey = (w: PageWork) => w.authorId ?? w.author;

export function filterWorks(works: PageWork[], f: FilterState, l: AuthorLookup): PageWork[] {
  const ts = terms(f.q);
  let out = works.filter((w) => {
    if (f.author && authorKey(w) !== f.author) return false;
    if (!lengthOk(w.minutes, f.length)) return false;
    if (ts.length === 0) return true;
    const a = authorOf(w, l);
    const hay = normalize(`${w.title}${w.author}${a?.kana ?? ''}${w.head}`);
    return ts.every((t) => hay.includes(t));
  });
  if (f.sort === 'short') out = [...out].sort((x, y) => x.minutes - y.minutes || x.chars - y.chars);
  else if (f.sort === 'author') {
    const key = (w: PageWork) => normalize(authorOf(w, l)?.kana || w.author);
    out = [...out].sort((x, y) => key(x).localeCompare(key(y), 'ja') || x.title.localeCompare(y.title, 'ja'));
  }
  return out;
}

export interface ResolvedAuthor {
  id: string;
  name: string;
  author: Author | null;
  works: PageWork[];
}
/** 作家ページの対象を決める。作家データが無くても作品側の authorId があれば名前だけで表示する */
export function resolveAuthor(id: string, works: PageWork[], l: AuthorLookup): ResolvedAuthor | null {
  const a = l.byId.get(id) ?? null;
  const mine = works.filter((w) => w.authorId === id || (a !== null && !w.authorId && normalize(w.author) === normalize(a.name)));
  if (a) return { id, name: a.name, author: a, works: mine };
  if (mine.length > 0) return { id, name: mine[0].author, author: null, works: mine };
  return null;
}
