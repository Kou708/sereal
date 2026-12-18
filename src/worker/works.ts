/**
 * 作品データの配信制御
 *
 * 本文（作品一覧の冒頭・全文）は非公開の R2 バケットに置き、この Worker を経由してだけ返す。返すのは次をすべて満たすときだけ:
 *  1. リクエスト元の国がサービスの配信地域（SERVICE_REGIONS、初期は JP）に含まれる
 *  2. 作品が配信可否の一覧（manifest.json）に status=cleared で載っている（権利確認が完了している）
 *  3. 作品の配信可能地域にリクエスト元の国が含まれる
 * 公開停止中（status=suspended）の作品は 410、配信地域外は 451 を返す。本文は含めない。
 */
import type { WorkIndex, WorksManifest } from '../shared/types';

/** R2Bucket のうち使う部分だけ（テストで差し替えられるように） */
export interface WorksBucket {
  get(key: string): Promise<{ text(): Promise<string>; httpEtag?: string } | null>;
}

export interface WorksEnv {
  WORKS?: WorksBucket;
  ENVIRONMENT?: string;
  SERVICE_REGIONS?: string;
}

/** 試験用に国を指定するヘッダー。ENVIRONMENT が test / development のときだけ読む（本番・プレビューでは無視） */
export const TEST_COUNTRY_HEADER = 'x-sereal-test-country';
const MANIFEST_TTL_MS = 60_000;

let manifestCache: { at: number; bucket: WorksBucket; value: WorksManifest | null } | null = null;
let indexCache: { at: number; bucket: WorksBucket; value: WorkIndex | null } | null = null;

/** 試験用: キャッシュを消す */
export function resetWorksCache() {
  manifestCache = null;
  indexCache = null;
}

const isLocal = (env: WorksEnv) => env.ENVIRONMENT === 'test' || env.ENVIRONMENT === 'development';

/** リクエスト元の国（ISO 3166-1 alpha-2）。分からなければ null（配信しない） */
export function countryOf(req: Request, env: WorksEnv): string | null {
  if (isLocal(env)) return (req.headers.get(TEST_COUNTRY_HEADER) || 'JP').toUpperCase();
  const c = (req as Request & { cf?: { country?: unknown } }).cf?.country;
  return typeof c === 'string' && /^[A-Za-z]{2}$/.test(c) ? c.toUpperCase() : null;
}

export function serviceRegions(env: WorksEnv): string[] {
  return (env.SERVICE_REGIONS ?? 'JP')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
}

export function inServiceRegion(req: Request, env: WorksEnv): boolean {
  const c = countryOf(req, env);
  return c !== null && serviceRegions(env).includes(c);
}

export async function loadManifest(env: WorksEnv): Promise<WorksManifest | null> {
  const b = env.WORKS;
  if (!b) return null;
  if (manifestCache && manifestCache.bucket === b && Date.now() - manifestCache.at < MANIFEST_TTL_MS) return manifestCache.value;
  let value: WorksManifest | null = null;
  try {
    const o = await b.get('manifest.json');
    if (o) {
      const m = JSON.parse(await o.text()) as WorksManifest;
      if (m && m.version === 1 && m.works && typeof m.works === 'object') value = m;
    }
  } catch {
    value = null;
  }
  manifestCache = { at: Date.now(), bucket: b, value };
  return value;
}

/** 作品一覧（R2 の表示用データ）。manifest で公開中のものだけに絞る前の生データ */
async function loadRawIndex(env: WorksEnv, m: WorksManifest): Promise<WorkIndex | null> {
  const b = env.WORKS;
  if (!b) return null;
  if (indexCache && indexCache.bucket === b && Date.now() - indexCache.at < MANIFEST_TTL_MS) return indexCache.value;
  let value: WorkIndex | null = null;
  try {
    const o = await b.get(m.indexKey);
    if (o) value = JSON.parse(await o.text()) as WorkIndex;
  } catch {
    value = null;
  }
  indexCache = { at: Date.now(), bucket: b, value };
  return value;
}

export type Availability = 'ok' | 'region' | 'withdrawn' | 'notfound' | 'unavailable';

/** 作品を、このリクエストに返してよいか */
export function availability(m: WorksManifest | null, id: string, country: string | null, env: WorksEnv): Availability {
  if (!m) return 'unavailable';
  const w = m.works[id];
  if (!w) return 'notfound';
  if (w.status === 'suspended') return 'withdrawn';
  if (w.status !== 'cleared' || !w.displayKey) return 'notfound';
  if (country === null || !serviceRegions(env).includes(country) || !w.regions.includes(country)) return 'region';
  return 'ok';
}

/** 公開中の作品一覧（国で絞り込み済み）。配信地域外なら null */
export async function publishedIndex(req: Request, env: WorksEnv): Promise<WorkIndex | null> {
  const country = countryOf(req, env);
  if (!country || !serviceRegions(env).includes(country)) return null;
  const m = await loadManifest(env);
  if (!m) return null;
  const ix = await loadRawIndex(env, m);
  if (!ix) return null;
  return { ...ix, works: ix.works.filter((w) => availability(m, w.id, country, env) === 'ok') };
}

const HEADERS: Record<string, string> = {
  'content-type': 'application/json; charset=utf-8',
  // 国ごとに内容が変わるので共有キャッシュに置かせない。ブラウザ（と Service Worker）は毎回確かめる
  'cache-control': 'private, no-cache',
  vary: 'Accept-Encoding',
};

function err(status: number, error: string, message: string, extra: Record<string, string>): Response {
  return new Response(JSON.stringify({ error, message }), { status, headers: { ...HEADERS, 'cache-control': 'no-store', ...extra } });
}

export const REGION_MESSAGE = 'SEREALは現在、日本国内向けに提供しています。お住まいの地域では作品を表示できません。';
export const WITHDRAWN_MESSAGE = 'この作品は公開を停止しています。';

/** /data/v1/index.json と /data/v1/works/:id.json を返す。それ以外のパスは null */
export async function serveWorksData(req: Request, env: WorksEnv, path: string, security: Record<string, string>): Promise<Response | null> {
  const isIndex = path === '/data/v1/index.json';
  const wm = /^\/data\/v1\/works\/([A-Za-z0-9_-]+)\.json$/.exec(path);
  if (!isIndex && !wm && !path.startsWith('/data/v1/works/')) return null;
  if (!isIndex && !wm) return err(404, 'not_found', '見つかりません', security);
  const country = countryOf(req, env);
  if (!country || !serviceRegions(env).includes(country)) return err(451, 'region_unavailable', REGION_MESSAGE, security);
  const m = await loadManifest(env);
  if (!m) return err(503, 'unavailable', '作品データを読み込めません', security);
  if (isIndex) {
    const ix = await publishedIndex(req, env);
    if (!ix) return err(503, 'unavailable', '作品データを読み込めません', security);
    return new Response(JSON.stringify(ix), { headers: { ...HEADERS, ...security } });
  }
  const id = wm![1];
  const a = availability(m, id, country, env);
  if (a === 'region') return err(451, 'region_unavailable', REGION_MESSAGE, security);
  if (a === 'withdrawn') return err(410, 'withdrawn', WITHDRAWN_MESSAGE, security);
  if (a !== 'ok') return err(404, 'not_found', '見つかりません', security);
  const o = await env.WORKS!.get(m.works[id].displayKey);
  if (!o) return err(503, 'unavailable', '作品データを読み込めません', security);
  const etag = o.httpEtag;
  if (etag && req.headers.get('if-none-match') === etag) return new Response(null, { status: 304, headers: { etag, ...HEADERS, ...security } });
  return new Response(await o.text(), { headers: { ...HEADERS, ...(etag ? { etag } : {}), ...security } });
}
