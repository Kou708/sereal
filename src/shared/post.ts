/**
 * 投稿作品（ユーザーが書いた掌編・短編）の共通処理。Worker とブラウザの両方で使う。
 * 本文はプレーンテキストで保存し、表示のたびに収録作品と同じ Block 形式へ変換する。
 */
import type { Block, Inline, PostInfo, WorkSummary } from './types';
import { countChars, minutesFor } from './text';

export const POST_ID_RE = /^p-[a-z0-9]{12}$/;
export const HANDLE_RE = /^[a-z0-9_]{3,20}$/;

export const LIMITS = {
  title: 60,
  body: 40_000,
  bodyMin: 20,
  name: 30,
  bio: 160,
  reportDetail: 400,
  /** 1日に投稿できる数 */
  postsPerDay: 10,
} as const;

/** 掌編は原稿用紙10枚（4,000字）まで。それを超えて上限までは短編 */
export const SHORT_SHORT_MAX = 4000;
export type PostKind = '掌編' | '短編';
export const kindOf = (chars: number): PostKind => (chars <= SHORT_SHORT_MAX ? '掌編' : '短編');

export type AiUse = 'none' | 'assisted' | 'generated';
export const AI_USE_LABEL: Record<AiUse, string> = {
  none: 'AIを使っていません',
  assisted: 'AIを補助的に使用（推敲・校正など）',
  generated: 'AIが生成した文章を含みます',
};

export const REPORT_REASONS = {
  copyright: '他人の作品の無断転載・盗用',
  privacy: '個人情報・プライバシーの侵害',
  harassment: '誹謗中傷・嫌がらせ',
  sexual: '性的に過激な内容',
  violence: '暴力・犯罪の助長',
  spam: '宣伝・スパム',
  other: 'その他',
} as const;
export type ReportReason = keyof typeof REPORT_REASONS;

/** 投稿者の公開情報 */
export interface PostAuthor {
  handle: string;
  name: string;
}

/** フィードに並べる投稿作品。収録作品の WorkSummary と同じ形で、投稿者と申告を足す */
export interface PostSummary extends WorkSummary {
  post: PostInfo;
}

export const isPostId = (id: string) => id.startsWith('p-');
export const userAuthorId = (handle: string) => `user:${handle}`;
export const handleOfAuthorId = (id: string | undefined) => (id && id.startsWith('user:') ? id.slice(5) : null);

/** 改行の統一と、制御文字・末尾の空白の除去（本文の文字そのものは変えない） */
export function normalizeBody(s: string): string {
  return s
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/^\n+|\n+$/g, '');
}

export const normalizeLine = (s: string) =>
  s
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

const KANJI = '[\\u3005\\u3006\\u303b\\u3400-\\u9fff\\uf900-\\ufaff]';
/** ｜親文字《よみ》 または 漢字《よみ》 のルビ記法 */
const RUBY_RE = new RegExp(`[｜|]([^｜|《》\\n]{1,20})《([^《》\\n]{1,20})》|(${KANJI}+)《([^《》\\n]{1,20})》`, 'g');

export function parseInline(line: string): Inline[] {
  const out: Inline[] = [];
  let last = 0;
  for (const m of line.matchAll(RUBY_RE)) {
    const at = m.index ?? 0;
    if (at > last) out.push({ k: 't', s: line.slice(last, at) });
    const b = m[1] ?? m[3];
    const rt = m[2] ?? m[4];
    out.push({ k: 'r', b, rt });
    last = at + m[0].length;
  }
  if (last < line.length) out.push({ k: 't', s: line.slice(last) });
  return out;
}

/**
 * 本文テキストを Block に変換する。1行が1段落。空行は行アキ（連続する空行はまとめて数える）。
 * ルビは ｜親文字《よみ》 と 漢字《よみ》 に対応する。
 */
export function postBlocks(body: string): Block[] {
  const blocks: Block[] = [];
  let gap = 0;
  let n = 0;
  for (const line of normalizeBody(body).split('\n')) {
    if (line.trim() === '') {
      gap++;
      continue;
    }
    if (gap && blocks.length) blocks.push({ k: 'gap', n: gap });
    gap = 0;
    blocks.push({ k: 'p', id: `p${++n}`, c: parseInline(line) });
  }
  return blocks;
}

/** 親文字の字数（ルビの読み・空白を数えない） */
export function postChars(body: string): number {
  return countChars(
    postBlocks(body)
      .map((b) => (b.k === 'p' ? b.c.map((i) => (i.k === 'r' ? i.b : i.s)).join('') : ''))
      .join(''),
  );
}

/** フィード用の冒頭（収録作品と同じく、先頭から最大およそ600字分の段落） */
export function openingOf(blocks: Block[], max = 600): Block[] {
  const out: Block[] = [];
  let n = 0;
  for (const b of blocks) {
    if (n >= max) break;
    out.push(b);
    if (b.k === 'p') n += b.c.reduce((a, i) => a + (i.k === 'r' ? i.b.length : i.s.length), 0);
  }
  return out;
}

export function headOf(blocks: Block[], max = 60): string {
  const t = blocks
    .filter((b) => b.k === 'p')
    .map((b) => (b.k === 'p' ? b.c.map((i) => (i.k === 'r' ? i.b : i.s)).join('') : ''))
    .join('')
    .replace(/[\s\u3000]+/g, '');
  const cs = [...t];
  return cs.length > max ? cs.slice(0, max).join('') + '…' : t;
}

export interface PostRow {
  id: string;
  title: string;
  body: string;
  chars: number;
  ai_use: AiUse;
  created_at: number;
  updated_at: number;
  handle: string;
  name: string;
}

export const postPath = (id: string) => `/api/posts/${id}/work`;

export function summaryOf(r: PostRow): PostSummary {
  const blocks = postBlocks(r.body);
  return {
    id: r.id,
    title: r.title,
    author: r.name,
    authorId: userAuthorId(r.handle),
    chars: r.chars,
    minutes: minutesFor(r.chars),
    hasChapters: false,
    opening: openingOf(blocks),
    head: headOf(blocks),
    path: postPath(r.id),
    post: { by: { handle: r.handle, name: r.name }, kind: kindOf(r.chars), aiUse: r.ai_use, createdAt: r.created_at, updatedAt: r.updated_at },
  };
}

export type ValidationError = { field: string; message: string };

export function validatePost(input: { title?: unknown; body?: unknown; aiUse?: unknown; rightsConfirmed?: unknown }): { ok: true; title: string; body: string; aiUse: AiUse; chars: number } | { ok: false; errors: ValidationError[] } {
  const errors: ValidationError[] = [];
  const title = typeof input.title === 'string' ? normalizeLine(input.title) : '';
  const body = typeof input.body === 'string' ? normalizeBody(input.body) : '';
  const aiUse = input.aiUse;
  if (!title) errors.push({ field: 'title', message: '題名を入力してください' });
  else if ([...title].length > LIMITS.title) errors.push({ field: 'title', message: `題名は${LIMITS.title}字までです` });
  const chars = postChars(body);
  if (chars < LIMITS.bodyMin) errors.push({ field: 'body', message: `本文は${LIMITS.bodyMin}字以上で書いてください` });
  else if (chars > LIMITS.body) errors.push({ field: 'body', message: `本文は${LIMITS.body.toLocaleString('ja-JP')}字までです（現在${chars.toLocaleString('ja-JP')}字）` });
  if (aiUse !== 'none' && aiUse !== 'assisted' && aiUse !== 'generated') errors.push({ field: 'aiUse', message: 'AIの使用について選んでください' });
  if (input.rightsConfirmed !== true) errors.push({ field: 'rights', message: '権利についての確認が必要です' });
  if (errors.length) return { ok: false, errors };
  return { ok: true, title, body, aiUse: aiUse as AiUse, chars };
}

export function validateProfile(input: { name?: unknown; bio?: unknown; handle?: unknown }, needHandle: boolean): { ok: true; name: string; bio: string; handle: string } | { ok: false; errors: ValidationError[] } {
  const errors: ValidationError[] = [];
  const name = typeof input.name === 'string' ? normalizeLine(input.name) : '';
  const bio = typeof input.bio === 'string' ? normalizeBody(input.bio).replace(/\n{3,}/g, '\n\n') : '';
  const handle = typeof input.handle === 'string' ? input.handle.trim().toLowerCase() : '';
  if (!name) errors.push({ field: 'name', message: '表示名を入力してください' });
  else if ([...name].length > LIMITS.name) errors.push({ field: 'name', message: `表示名は${LIMITS.name}字までです` });
  if ([...bio].length > LIMITS.bio) errors.push({ field: 'bio', message: `自己紹介は${LIMITS.bio}字までです` });
  if (needHandle && !HANDLE_RE.test(handle)) errors.push({ field: 'handle', message: 'ユーザー名は半角英小文字・数字・_ の3〜20字です' });
  if (errors.length) return { ok: false, errors };
  return { ok: true, name, bio, handle };
}

/** 利用規約の版。アカウント作成時に同意した版を記録する */
export const TERMS_VERSION = '2026-12-18-draft';
