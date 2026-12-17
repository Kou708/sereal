/**
 * 青空文庫 XHTML（UTF-8へデコード済み）を安全な構造化データに変換する。
 * - 本文領域 div.main_text のみを本文として扱い、題名・著者・底本情報を本文に混入させない。
 * - 外部 HTML を保持せず、文字列とルビ・傍点・見出しだけを取り出す。
 * - 対応できない要素（外字画像、返り点など）は issues に記録し、呼び出し側で保留判断する。
 */
import { parse } from 'parse5';
import { readFileSync } from 'node:fs';
import type { Block, Chapter, EmphasisMark, Inline } from '../../src/shared/types.ts';

const JISX0213: Record<string, string> = JSON.parse(readFileSync(new URL('./jisx0213.json', import.meta.url), 'utf8'));

/** 外字注記（img.gaiji の alt）を Unicode 文字に解決する。解決できなければ null */
export function resolveGaiji(alt: string): string | null {
  const u = /U\+([0-9A-Fa-f]{4,6})/.exec(alt);
  if (u) return String.fromCodePoint(parseInt(u[1], 16));
  const m = /第[34]水準(\d)-(\d{1,2})-(\d{1,2})/.exec(alt);
  if (m) return JISX0213[`${m[1]}-${Number(m[2])}-${Number(m[3])}`] ?? null;
  return null;
}

type Node = {
  nodeName: string;
  tagName?: string;
  value?: string;
  attrs?: { name: string; value: string }[];
  childNodes?: Node[];
};

export interface ParseIssue {
  kind: 'gaiji' | 'note' | 'unknown-element' | 'unknown-emphasis' | 'kaeriten' | 'empty';
  detail: string;
}

export interface ParsedWork {
  title: string;
  author: string;
  blocks: Block[];
  chapters: Chapter[];
  bibliography: string[];
  notationNotes: string[];
  /** 削除した注記（［＃…］）。加工履歴に記録する */
  droppedNotes: string[];
  /** Unicode に置き換えた外字の数 */
  gaijiCount: number;
  issues: ParseIssue[];
}

const attr = (n: Node, name: string) => n.attrs?.find((a) => a.name === name)?.value ?? '';
const classes = (n: Node) => attr(n, 'class').split(/\s+/).filter(Boolean);
const hasClass = (n: Node, c: string) => classes(n).includes(c);

function textOf(n: Node, skip: (n: Node) => boolean = () => false): string {
  if (n.nodeName === '#text') return n.value ?? '';
  if (skip(n)) return '';
  return (n.childNodes ?? []).map((c) => textOf(c, skip)).join('');
}

function find(n: Node, pred: (n: Node) => boolean): Node | undefined {
  if (pred(n)) return n;
  for (const c of n.childNodes ?? []) {
    const r = find(c, pred);
    if (r) return r;
  }
  return undefined;
}

const stripNl = (s: string) => s.replace(/[\r\n]/g, '');

const EM: Record<string, EmphasisMark> = {
  sesame_dot: 'sesame',
  white_sesame_dot: 'white-sesame',
  black_circle: 'circle',
  white_circle: 'white-circle',
  bullet: 'dot',
  'black_up-pointing_triangle': 'triangle',
  underline_solid: 'underline',
  futoji: 'bold',
};

/** 削除しても本文の文字列が変わらない、レイアウト指定だけの注記 */
const LAYOUT_NOTE = /^［＃(改ページ|改丁|改段|改見開き|ページの左右中央|地付き|地から\d+字上げ|ここから.*|ここで.*終わり|天から\d+字下げ|\d+字下げ|「[^」]+」はママ|「[^」]+」は底本では「[^」]+」)］$/;

/** br で区切った行の文字列を集める（底本情報などの付記用） */
function linesOf(n: Node): string[] {
  const out: string[] = [];
  let cur = '';
  const walk = (x: Node) => {
    if (x.nodeName === '#text') cur += stripNl(x.value ?? '');
    else if (x.tagName === 'br') {
      out.push(cur);
      cur = '';
    } else if (x.tagName === 'hr') {
      /* 区切り線は捨てる */
    } else if (x.tagName === 'li') {
      if (cur) out.push(cur);
      cur = '';
      (x.childNodes ?? []).forEach(walk);
      out.push(cur);
      cur = '';
    } else (x.childNodes ?? []).forEach(walk);
  };
  walk(n);
  if (cur) out.push(cur);
  return out.map((l) => l.replace(/\s+$/u, '')).filter((l) => l.trim() !== '');
}

export function parseAozoraXhtml(html: string): ParsedWork {
  const doc = parse(html) as unknown as Node;
  const issues: ParseIssue[] = [];
  const droppedNotes: string[] = [];
  const title = stripNl(textOf(find(doc, (n) => n.tagName === 'h1' && hasClass(n, 'title')) ?? { nodeName: 'x' })).trim();
  const author = stripNl(textOf(find(doc, (n) => n.tagName === 'h2' && hasClass(n, 'author')) ?? { nodeName: 'x' })).trim();
  const main = find(doc, (n) => n.tagName === 'div' && hasClass(n, 'main_text'));
  const bib = find(doc, (n) => n.tagName === 'div' && hasClass(n, 'bibliographical_information'));
  const notation = find(doc, (n) => n.tagName === 'div' && hasClass(n, 'notation_notes'));

  let gaijiCount = 0;
  /** 外字画像を解決しながら文字列を取り出す */
  const gaijiText = (n: Node, skip: (n: Node) => boolean = () => false): string => {
    if (n.nodeName === '#text') return n.value ?? '';
    if (skip(n)) return '';
    if (n.tagName === 'img') {
      const ch = hasClass(n, 'gaiji') ? resolveGaiji(attr(n, 'alt')) : null;
      if (ch) {
        gaijiCount += 1;
        return ch;
      }
      issues.push({ kind: 'gaiji', detail: `ルビ内: ${attr(n, 'alt')}` });
      return '';
    }
    return (n.childNodes ?? []).map((c) => gaijiText(c, skip)).join('');
  };
  const blocks: Block[] = [];
  const chapters: Chapter[] = [];
  let line: Inline[] = [];
  let pCount = 0;
  let hCount = 0;
  let indentStack: number[] = [];
  let endAlign: number | null = null;

  const pushText = (s: string) => {
    s = stripNl(s);
    if (!s) return;
    const last = line[line.length - 1];
    if (last && last.k === 't') last.s += s;
    else line.push({ k: 't', s });
  };
  const endLine = () => {
    if (line.length === 0) {
      const last = blocks[blocks.length - 1];
      if (last && last.k === 'gap') last.n += 1;
      else blocks.push({ k: 'gap', n: 1 });
    } else {
      pCount += 1;
      const indent = indentStack.reduce((a, b) => a + b, 0);
      const b: Block = { k: 'p', id: `p${pCount}`, c: line };
      if (indent > 0) b.indent = indent;
      if (endAlign !== null) b.end = endAlign;
      blocks.push(b);
    }
    line = [];
  };

  const walk = (n: Node) => {
    if (n.nodeName === '#text') return pushText(n.value ?? '');
    if (n.nodeName === '#comment') return;
    const tag = n.tagName ?? '';
    switch (tag) {
      case 'br':
        return endLine();
      case 'ruby': {
        const rb = find(n, (x) => x.tagName === 'rb');
        const rt = find(n, (x) => x.tagName === 'rt');
        const base = stripNl(rb ? gaijiText(rb) : gaijiText(n, (x) => x.tagName === 'rt' || x.tagName === 'rp'));
        line.push({ k: 'r', b: base, rt: stripNl(rt ? textOf(rt) : '') });
        return;
      }
      case 'em':
      case 'strong': {
        const cls = classes(n).map((c) => c.toLowerCase()).find((c) => EM[c]);
        if (!cls) issues.push({ kind: 'unknown-emphasis', detail: attr(n, 'class') });
        // 傍点の中にルビがある場合も、親文字は失わない（傍点の装飾のみ）
        if ((n.childNodes ?? []).some((c) => c.nodeName !== '#text')) {
          (n.childNodes ?? []).forEach(walk);
          issues.push({ kind: 'unknown-emphasis', detail: `入れ子の傍点: ${attr(n, 'class')}` });
          return;
        }
        line.push({ k: 'em', s: stripNl(gaijiText(n)), mark: cls ? EM[cls] : 'sesame' });
        return;
      }
      case 'img':
        if (hasClass(n, 'gaiji')) {
          const ch = resolveGaiji(attr(n, 'alt'));
          if (ch) {
            gaijiCount += 1;
            pushText(ch);
          } else issues.push({ kind: 'gaiji', detail: attr(n, 'alt') });
        } else issues.push({ kind: 'unknown-element', detail: `img ${attr(n, 'src')}` });
        return;
      case 'sub':
      case 'sup':
        issues.push({ kind: 'kaeriten', detail: textOf(n) });
        return;
      case 'span': {
        if (hasClass(n, 'notes')) {
          const t = stripNl(textOf(n));
          // 「※［＃丸印、U+329E、36-10］」形式: 直前の※を注記の示す文字に置き換える
          const u = /U\+([0-9A-Fa-f]{4,6})/.exec(t);
          const last = line[line.length - 1];
          if (u && last && last.k === 't' && last.s.endsWith('※')) {
            last.s = last.s.slice(0, -1) + String.fromCodePoint(parseInt(u[1], 16));
            gaijiCount += 1;
            return;
          }
          droppedNotes.push(t);
          if (!LAYOUT_NOTE.test(t)) issues.push({ kind: 'note', detail: t });
          return;
        }
        if (hasClass(n, 'kaeriten') || hasClass(n, 'okurigana')) {
          issues.push({ kind: 'kaeriten', detail: textOf(n) });
          return;
        }
        if (hasClass(n, 'futoji')) {
          line.push({ k: 'em', s: stripNl(gaijiText(n)), mark: 'bold' });
          return;
        }
        const known = ['tatechuyoko', 'yokogumi'];
        if (!classes(n).some((c) => known.includes(c))) issues.push({ kind: 'unknown-element', detail: `span.${attr(n, 'class')}` });
        (n.childNodes ?? []).forEach(walk);
        return;
      }
      case 'a':
        (n.childNodes ?? []).forEach(walk);
        return;
      case 'h3':
      case 'h4':
      case 'h5': {
        if (line.length) endLine();
        hCount += 1;
        const text = stripNl(textOf(n)).replace(/^[ \t]+|[ \t]+$/g, '');
        const level = tag === 'h3' ? 1 : tag === 'h4' ? 2 : 3;
        const id = `h${hCount}`;
        blocks.push({ k: 'h', id, text, level });
        if (level <= 2) chapters.push({ id, title: text });
        return;
      }
      case 'div': {
        const style = attr(n, 'style');
        const m = /margin-left:\s*(\d+)em/.exec(style);
        const jisage = classes(n).find((c) => /^jisage_\d+$/.test(c));
        const ind = m ? Number(m[1]) : jisage ? Number(jisage.split('_')[1]) : 0;
        const chitsuki = classes(n).find((c) => /^chitsuki_\d+$/.test(c));
        const other = classes(n).filter((c) => !/^(jisage|chitsuki)_\d+$/.test(c));
        if (other.length) issues.push({ kind: 'unknown-element', detail: `div.${other.join('.')}` });
        indentStack.push(ind);
        const prevEnd = endAlign;
        if (chitsuki) endAlign = Number(chitsuki.split('_')[1]);
        (n.childNodes ?? []).forEach(walk);
        if (line.length) endLine();
        endAlign = prevEnd;
        indentStack.pop();
        return;
      }
      default:
        issues.push({ kind: 'unknown-element', detail: tag });
        (n.childNodes ?? []).forEach(walk);
    }
  };

  if (main) (main.childNodes ?? []).forEach(walk);
  if (line.length) endLine();
  indentStack = [];
  // 先頭と末尾の空行は組版上の余白なので落とす
  while (blocks[0]?.k === 'gap') blocks.shift();
  while (blocks[blocks.length - 1]?.k === 'gap') blocks.pop();
  if (!blocks.some((b) => b.k === 'p')) issues.push({ kind: 'empty', detail: '本文が空' });

  return {
    title,
    author,
    blocks,
    chapters,
    bibliography: bib ? linesOf(bib) : [],
    notationNotes: notation ? linesOf(notation) : [],
    droppedNotes,
    gaijiCount,
    issues,
  };
}

/**
 * 照合用: パーサとは独立に、正規表現だけで本文領域の親文字列を取り出す。
 * ルビの読み（rt）・括弧（rp）・注記（span.notes）を除き、タグを外し、改行コードを除く。
 */
export function independentParentText(html: string): string {
  const m = /<div class="main_text">([\s\S]*?)<div class="bibliographical_information">/.exec(html);
  if (!m) return '';
  let s = m[1];
  s = s.replace(/<img [^>]*class="gaiji"[^>]*>/g, (tag) => resolveGaiji(/alt="([^"]*)"/.exec(tag)?.[1] ?? '') ?? '\u0000');
  s = s.replace(/※<span class="notes">［＃[^］]*?U\+([0-9A-Fa-f]{4,6})[^］]*］<\/span>/g, (_, h) => String.fromCodePoint(parseInt(h, 16)));
  s = s.replace(/<rt>[\s\S]*?<\/rt>/g, '').replace(/<rp>[\s\S]*?<\/rp>/g, '');
  s = s.replace(/<span class="notes">[\s\S]*?<\/span>/g, '');
  s = s.replace(/<[^>]+>/g, '');
  s = s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)));
  return s.replace(/[\r\n]/g, '').replace(/\s+$/u, '');
}
