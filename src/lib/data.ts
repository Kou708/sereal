import type { Recs, Work, WorkIndex } from '../shared/types';
import type { AuthorIndex } from '../shared/types';

export type LoadErrorKind = 'timeout' | 'offline' | 'server' | 'broken' | 'empty' | 'notfound' | 'region' | 'withdrawn';

export class LoadError extends Error {
  kind: LoadErrorKind;
  constructor(kind: LoadErrorKind, message?: string) {
    super(message ?? kind);
    this.kind = kind;
  }
}

export const INDEX_URL = '/data/v1/index.json';
export const RECS_URL = '/data/v1/recs.json';
export const AUTHORS_URL = '/data/v1/authors.json';
const TIMEOUT_MS = 15000;

async function getJson<T>(url: string, timeout = TIMEOUT_MS): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeout);
  let res: Response;
  try {
    res = await fetch(url, { signal: ctrl.signal, credentials: 'same-origin' });
  } catch (e) {
    clearTimeout(timer);
    if ((e as Error).name === 'AbortError') throw new LoadError('timeout');
    throw new LoadError(typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'offline', String(e));
  }
  clearTimeout(timer);
  if (res.status === 404) throw new LoadError('notfound');
  // 配信地域外（451）・公開停止（410）は、再試行しても変わらない
  if (res.status === 451) throw new LoadError('region');
  if (res.status === 410) throw new LoadError('withdrawn');
  if (!res.ok) throw new LoadError('server', `HTTP ${res.status}`);
  try {
    return (await res.json()) as T;
  } catch {
    throw new LoadError('broken');
  }
}

let indexPromise: Promise<WorkIndex> | null = null;
export function loadIndex(): Promise<WorkIndex> {
  if (!indexPromise) {
    indexPromise = getJson<WorkIndex>(INDEX_URL).then((ix) => {
      if (!ix || !Array.isArray(ix.works)) throw new LoadError('broken');
      const works = ix.works.filter((w) => w && typeof w.id === 'string' && Array.isArray(w.opening) && w.opening.length > 0);
      if (works.length === 0) throw new LoadError('empty');
      return { ...ix, works };
    });
    indexPromise.catch(() => {
      indexPromise = null;
    });
  }
  return indexPromise;
}

const workCache = new Map<string, Promise<Work>>();
export function loadWork(path: string): Promise<Work> {
  let p = workCache.get(path);
  if (!p) {
    p = getJson<Work>(path).then((w) => {
      if (!w || !Array.isArray(w.blocks) || w.blocks.length === 0) throw new LoadError('broken');
      return w;
    });
    workCache.set(path, p);
    p.catch(() => workCache.delete(path));
  }
  return p;
}
export function peekWork(path: string): Promise<Work> | undefined {
  return workCache.get(path);
}

/** 推薦データ。取得できなくても読書は編集順で続く */
export async function loadRecs(): Promise<Recs | null> {
  try {
    const r = await getJson<Recs>(RECS_URL, 8000);
    if (!r || typeof r.neighbors !== 'object') return null;
    return r;
  } catch {
    return null;
  }
}

/** 作家データ。無い・壊れている場合は null（肖像はモノグラム、作家ページは作品側の情報だけで表示） */
let authorsPromise: Promise<AuthorIndex | null> | null = null;
export function loadAuthors(): Promise<AuthorIndex | null> {
  if (!authorsPromise) {
    authorsPromise = getJson<AuthorIndex>(AUTHORS_URL, 8000)
      .then((a) => (a && Array.isArray(a.authors) ? { ...a, authors: a.authors.filter((x) => x && typeof x.id === 'string' && typeof x.name === 'string') } : null))
      .catch(() => null)
      .then((r) => {
        if (!r) authorsPromise = null; // 取得できなければ次回やり直す
        return r;
      });
  }
  return authorsPromise;
}

export const ERROR_TEXT: Record<LoadErrorKind, string> = {
  timeout: '読み込みに時間がかかりすぎています。',
  offline: 'インターネットに接続できません。接続を確認してください。',
  server: 'サーバーで問題が起きています。しばらくしてからお試しください。',
  broken: 'データを読み取れませんでした。',
  empty: '読める作品が見つかりませんでした。',
  notfound: 'この作品は見つかりませんでした。',
  region: 'SEREALは現在、日本国内向けに提供しています。お住まいの地域では作品を表示できません。',
  withdrawn: 'この作品は公開を停止しています。',
};
