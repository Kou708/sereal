/**
 * アカウント・投稿・フォロー・通報の API（D1）と Google ログイン
 *
 * - ログインは Google の OpenID Connect（認可コード + PKCE）。Google から受け取って保存するのはアカウント識別子（sub）だけ。
 *   メールアドレス・氏名・写真は要求しない（scope=openid のみ）。
 * - アカウントの作成（＝投稿・フォロー）は招待制。招待コードはハッシュだけを保存する。
 * - 閲覧・通報は誰でもできる。通報者の IP アドレスなどは保存しない。
 * - 状態を変える API は JSON の POST/PUT/PATCH/DELETE だけを受け付け、Origin が自サイトでないものは拒否する（CSRF 対策）。
 * - 秘密値（GOOGLE_CLIENT_SECRET）は Wrangler secrets に置き、ブラウザへは出さない。
 */
import { inServiceRegion, REGION_MESSAGE, type WorksEnv } from './works';
import {
  isPostId,
  LIMITS,
  POST_ID_RE,
  postBlocks,
  REPORT_REASONS,
  summaryOf,
  TERMS_VERSION,
  validatePost,
  validateProfile,
  type PostRow,
  type PostSummary,
} from '../shared/post';
import { minutesFor } from '../shared/text';
import type { Work } from '../shared/types';

/** D1Database のうち使う部分（テストでは node:sqlite で代用する） */
export interface Stmt {
  bind(...values: unknown[]): Stmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface DB {
  prepare(sql: string): Stmt;
  batch(stmts: Stmt[]): Promise<unknown[]>;
}

export interface AccountsEnv extends WorksEnv {
  DB?: DB;
  SITE_ORIGIN?: string;
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

const DAY = 86_400_000;
const SESSION_TTL = 30 * DAY;
const SIGNUP_TTL = 30 * 60_000;
const OAUTH_TTL_S = 600;
/** 通報したログイン中の利用者がこの人数に達したら、運営の確認まで一覧から外す */
export const REVIEW_THRESHOLD = 3;
/** ログインしていない通報を、未対応のまま作品ごとに記録する上限 */
export const ANON_REPORTS_PER_POST = 20;

const isLocal = (env: AccountsEnv) => env.ENVIRONMENT === 'test' || env.ENVIRONMENT === 'development';

// ---------- 小道具 ----------

function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlDecode(s: string): string {
  const pad = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(pad);
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}
export function randomToken(bytes = 32): string {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}
export function randomId(prefix: string, len = 12): string {
  const abc = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const r = crypto.getRandomValues(new Uint8Array(len));
  return prefix + [...r].map((x) => abc[x % abc.length]).join('');
}
export async function sha256Hex(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function pkceChallenge(verifier: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

/** 招待コードの正規化（大文字小文字・区切りの違いを吸収） */
export const normalizeInvite = (s: string) => s.normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '');

// ---------- Cookie ----------

/** 本番・プレビューは __Host- 接頭辞 + Secure。ローカル試験（http://127.0.0.1）では接頭辞なし */
export function cookieName(env: AccountsEnv, base: string): string {
  return isLocal(env) ? `sereal_${base}` : `__Host-sereal_${base}`;
}
function setCookie(env: AccountsEnv, base: string, value: string, maxAgeS: number): string {
  return [`${cookieName(env, base)}=${value}`, 'Path=/', `Max-Age=${maxAgeS}`, 'HttpOnly', 'SameSite=Lax', ...(isLocal(env) ? [] : ['Secure'])].join('; ');
}
const clearCookie = (env: AccountsEnv, base: string) => setCookie(env, base, '', 0);
function readCookie(req: Request, name: string): string | null {
  const h = req.headers.get('cookie');
  if (!h) return null;
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i < 0) continue;
    if (part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

// ---------- 応答 ----------

let security: Record<string, string> = {};
function json(data: unknown, status = 200, extra: HeadersInit = {}): Response {
  const h = new Headers({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...security });
  new Headers(extra).forEach((v, k) => h.append(k, v));
  return new Response(JSON.stringify(data), { status, headers: h });
}
const fail = (status: number, error: string, message: string, extra: Record<string, unknown> = {}) => json({ error, message, ...extra }, status);
function redirect(location: string, cookies: string[] = []): Response {
  const h = new Headers({ location, 'cache-control': 'no-store', ...security });
  for (const c of cookies) h.append('set-cookie', c);
  return new Response(null, { status: 302, headers: h });
}

/** 戻り先はサイト内の相対パスだけ（オープンリダイレクトを防ぐ） */
export function safeReturn(p: string | null | undefined): string {
  if (!p || !p.startsWith('/') || p.startsWith('//') || p.startsWith('/\\') || /[\r\n]/.test(p)) return '/';
  return p.slice(0, 300);
}

// ---------- セッション ----------

export interface SessionUser {
  id: string;
  handle: string;
  name: string;
  bio: string;
  created_at: number;
}

export async function currentUser(req: Request, env: AccountsEnv): Promise<SessionUser | null> {
  const tok = readCookie(req, cookieName(env, 'session'));
  if (!tok || !env.DB) return null;
  const h = await sha256Hex(tok);
  return env.DB.prepare(
    `SELECT u.id, u.handle, u.name, u.bio, u.created_at FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ? AND u.status = 'active'`,
  )
    .bind(h, Date.now())
    .first<SessionUser>();
}

async function startSession(env: AccountsEnv, userId: string): Promise<string> {
  const tok = randomToken();
  const now = Date.now();
  await env.DB!.batch([
    env.DB!.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
    env.DB!.prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').bind(await sha256Hex(tok), userId, now, now + SESSION_TTL),
  ]);
  return setCookie(env, 'session', tok, SESSION_TTL / 1000);
}

/** Google 認証の結果（sub）から、ログインか招待コードの入力待ちかを決める */
async function afterIdentity(env: AccountsEnv, sub: string): Promise<{ kind: 'session' | 'signup' | 'suspended'; cookie?: string }> {
  const u = await env.DB!.prepare('SELECT id, status FROM users WHERE google_sub = ?').bind(sub).first<{ id: string; status: string }>();
  if (u && u.status !== 'active') return { kind: 'suspended' };
  if (u) return { kind: 'session', cookie: await startSession(env, u.id) };
  const tok = randomToken();
  const now = Date.now();
  await env.DB!.batch([
    env.DB!.prepare('DELETE FROM signups WHERE expires_at < ? OR google_sub = ?').bind(now, sub),
    env.DB!.prepare('INSERT INTO signups (token_hash, google_sub, expires_at) VALUES (?, ?, ?)').bind(await sha256Hex(tok), sub, now + SIGNUP_TTL),
  ]);
  return { kind: 'signup', cookie: setCookie(env, 'signup', tok, SIGNUP_TTL / 1000) };
}

async function pendingSignup(req: Request, env: AccountsEnv): Promise<{ sub: string; hash: string } | null> {
  const tok = readCookie(req, cookieName(env, 'signup'));
  if (!tok || !env.DB) return null;
  const hash = await sha256Hex(tok);
  const r = await env.DB.prepare('SELECT google_sub FROM signups WHERE token_hash = ? AND expires_at > ?').bind(hash, Date.now()).first<{ google_sub: string }>();
  return r ? { sub: r.google_sub, hash } : null;
}

// ---------- Google ログイン ----------

const googleReady = (env: AccountsEnv) => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET && env.DB);
const siteOf = (req: Request, env: AccountsEnv) => (env.SITE_ORIGIN || new URL(req.url).origin).replace(/\/$/, '');

async function googleStart(req: Request, env: AccountsEnv): Promise<Response> {
  const url = new URL(req.url);
  const ret = safeReturn(url.searchParams.get('return'));
  if (!googleReady(env)) return redirect(`/me?login=unavailable`);
  const state = randomToken(24);
  const verifier = randomToken(48);
  const nonce = randomToken(24);
  const payload = b64url(new TextEncoder().encode(JSON.stringify({ state, verifier, nonce, ret })));
  const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  auth.searchParams.set('client_id', env.GOOGLE_CLIENT_ID!);
  auth.searchParams.set('redirect_uri', `${siteOf(req, env)}/auth/google/callback`);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('scope', 'openid');
  auth.searchParams.set('state', state);
  auth.searchParams.set('nonce', nonce);
  auth.searchParams.set('code_challenge', await pkceChallenge(verifier));
  auth.searchParams.set('code_challenge_method', 'S256');
  auth.searchParams.set('prompt', 'select_account');
  return redirect(auth.toString(), [setCookie(env, 'oauth', payload, OAUTH_TTL_S)]);
}

/** ID トークンの検証（トークンエンドポイントから TLS で直接受け取ったものなので、署名ではなく発行者・宛先・期限・nonce を確かめる。OIDC Core 3.1.3.7） */
export function verifyIdClaims(idToken: string, clientId: string, nonce: string, nowS = Math.floor(Date.now() / 1000)): string | null {
  const parts = idToken.split('.');
  if (parts.length !== 3) return null;
  let c: { iss?: string; aud?: string | string[]; exp?: number; nonce?: string; sub?: string; azp?: string };
  try {
    c = JSON.parse(b64urlDecode(parts[1]));
  } catch {
    return null;
  }
  if (c.iss !== 'https://accounts.google.com' && c.iss !== 'accounts.google.com') return null;
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  if (!aud.includes(clientId)) return null;
  if (aud.length > 1 && c.azp !== clientId) return null;
  if (typeof c.exp !== 'number' || c.exp < nowS - 60) return null;
  if (c.nonce !== nonce) return null;
  if (typeof c.sub !== 'string' || !/^[0-9A-Za-z_-]{1,255}$/.test(c.sub)) return null;
  return c.sub;
}

async function googleCallback(req: Request, env: AccountsEnv): Promise<Response> {
  const url = new URL(req.url);
  const clear = clearCookie(env, 'oauth');
  const raw = readCookie(req, cookieName(env, 'oauth'));
  if (!googleReady(env) || !raw) return redirect('/me?login=failed', [clear]);
  let saved: { state: string; verifier: string; nonce: string; ret: string };
  try {
    saved = JSON.parse(b64urlDecode(raw));
  } catch {
    return redirect('/me?login=failed', [clear]);
  }
  const code = url.searchParams.get('code');
  if (url.searchParams.get('error') || !code || url.searchParams.get('state') !== saved.state) return redirect('/me?login=failed', [clear]);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code,
      client_id: env.GOOGLE_CLIENT_ID!,
      client_secret: env.GOOGLE_CLIENT_SECRET!,
      redirect_uri: `${siteOf(req, env)}/auth/google/callback`,
      grant_type: 'authorization_code',
      code_verifier: saved.verifier,
    }),
  });
  if (!res.ok) return redirect('/me?login=failed', [clear]);
  const tok = (await res.json().catch(() => null)) as { id_token?: string } | null;
  const sub = tok?.id_token ? verifyIdClaims(tok.id_token, env.GOOGLE_CLIENT_ID!, saved.nonce) : null;
  if (!sub) return redirect('/me?login=failed', [clear]);
  const r = await afterIdentity(env, sub);
  if (r.kind === 'suspended') return redirect('/me?login=suspended', [clear]);
  if (r.kind === 'signup') return redirect(`/welcome?return=${encodeURIComponent(safeReturn(saved.ret))}`, [clear, r.cookie!]);
  return redirect(safeReturn(saved.ret), [clear, r.cookie!]);
}

// ---------- 投稿の読み出し ----------

const POST_COLS = `p.id, p.title, p.body, p.chars, p.ai_use, p.created_at, p.updated_at, u.handle, u.name`;
const VISIBLE = `p.status = 'published' AND u.status = 'active'`;

async function postRows(env: AccountsEnv, where: string, binds: unknown[], limit: number): Promise<PostSummary[]> {
  const r = await env.DB!.prepare(`SELECT ${POST_COLS} FROM posts p JOIN users u ON u.id = p.user_id WHERE ${where} ORDER BY p.created_at DESC LIMIT ?`)
    .bind(...binds, limit)
    .all<PostRow>();
  return r.results.map(summaryOf);
}

/** 投稿作品の全文（収録作品の Work と同じ形。出典の代わりに投稿の情報を持つ） */
export function postWork(row: PostRow): Work {
  const s = summaryOf(row);
  return {
    id: row.id,
    title: row.title,
    author: row.name,
    authorId: s.authorId,
    chars: row.chars,
    minutes: minutesFor(row.chars),
    chapters: [],
    blocks: postBlocks(row.body),
    post: s.post,
  };
}

// ---------- API ----------

async function body<T>(req: Request): Promise<T | null> {
  try {
    const t = await req.text();
    if (t.length > 200_000) return null;
    return JSON.parse(t) as T;
  } catch {
    return null;
  }
}

/** 状態を変える要求の検査（JSON かつ同一オリジン） */
function unsafeRequest(req: Request): string | null {
  const ct = req.headers.get('content-type') ?? '';
  if (!ct.toLowerCase().startsWith('application/json')) return 'JSON で送ってください';
  const origin = req.headers.get('origin');
  if (origin && origin !== new URL(req.url).origin) return '別のサイトからの操作は受け付けません';
  const site = req.headers.get('sec-fetch-site');
  if (site && site !== 'same-origin' && site !== 'none') return '別のサイトからの操作は受け付けません';
  return null;
}

const userPublic = (u: { handle: string; name: string; bio: string; created_at: number }) => ({ handle: u.handle, name: u.name, bio: u.bio, createdAt: u.created_at });

async function handleSignup(req: Request, env: AccountsEnv): Promise<Response> {
  const p = await pendingSignup(req, env);
  if (!p) return fail(401, 'no_signup', 'もう一度 Google でログインしてください');
  const b = await body<{ invite?: unknown; handle?: unknown; name?: unknown; agree?: unknown }>(req);
  if (!b) return fail(400, 'bad_request', '入力を読み取れませんでした');
  const v = validateProfile({ ...b, bio: '' }, true);
  const errors = v.ok ? [] : [...v.errors];
  if (b.agree !== true) errors.push({ field: 'agree', message: '利用規約とプライバシーポリシーへの同意が必要です' });
  const code = typeof b.invite === 'string' ? normalizeInvite(b.invite) : '';
  if (!code) errors.push({ field: 'invite', message: '招待コードを入力してください' });
  if (errors.length || !v.ok) return fail(422, 'invalid', errors[0].message, { errors });
  const db = env.DB!;
  const now = Date.now();
  const inv = await db.prepare('SELECT id FROM invites WHERE code_hash = ? AND uses < max_uses AND (expires_at IS NULL OR expires_at > ?)').bind(await sha256Hex(code), now).first<{ id: string }>();
  if (!inv) return fail(422, 'invalid', '招待コードが正しくないか、使用済みです', { errors: [{ field: 'invite', message: '招待コードが正しくないか、使用済みです' }] });
  const taken = await db.prepare('SELECT 1 AS x FROM users WHERE handle = ?').bind(v.handle).first();
  if (taken) return fail(422, 'invalid', 'このユーザー名は使われています', { errors: [{ field: 'handle', message: 'このユーザー名は使われています' }] });
  const claimed = await db.prepare('UPDATE invites SET uses = uses + 1 WHERE id = ? AND uses < max_uses').bind(inv.id).run();
  if (!claimed.meta.changes) return fail(422, 'invalid', '招待コードが使用済みです', { errors: [{ field: 'invite', message: '招待コードが使用済みです' }] });
  const id = randomId('u-');
  try {
    await db.batch([
      db.prepare('INSERT INTO users (id, google_sub, handle, name, bio, invite_id, terms_version, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, p.sub, v.handle, v.name, '', inv.id, TERMS_VERSION, now),
      db.prepare('DELETE FROM signups WHERE token_hash = ?').bind(p.hash),
    ]);
  } catch {
    await db.prepare('UPDATE invites SET uses = uses - 1 WHERE id = ?').bind(inv.id).run();
    return fail(409, 'conflict', 'アカウントを作成できませんでした。もう一度お試しください');
  }
  const cookie = await startSession(env, id);
  return json({ ok: true, user: { handle: v.handle, name: v.name, bio: '', createdAt: now } }, 201, [
    ['set-cookie', cookie],
    ['set-cookie', clearCookie(env, 'signup')],
  ]);
}

async function deleteAccount(env: AccountsEnv, userId: string): Promise<void> {
  const db = env.DB!;
  await db.batch([
    db.prepare('UPDATE reports SET reporter_id = NULL WHERE reporter_id = ?').bind(userId),
    db.prepare('DELETE FROM follows WHERE follower_id = ? OR followee_id = ?').bind(userId, userId),
    db.prepare('DELETE FROM posts WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(userId),
    db.prepare('DELETE FROM users WHERE id = ?').bind(userId),
  ]);
}

async function handleReport(req: Request, env: AccountsEnv, postId: string, me: SessionUser | null): Promise<Response> {
  const b = await body<{ reason?: unknown; detail?: unknown }>(req);
  const reason = typeof b?.reason === 'string' && b.reason in REPORT_REASONS ? b.reason : null;
  if (!reason) return fail(422, 'invalid', '通報の理由を選んでください');
  const detail = typeof b?.detail === 'string' ? b.detail.trim().slice(0, LIMITS.reportDetail) : '';
  const db = env.DB!;
  const p = await db.prepare(`SELECT p.id FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ? AND p.status != 'removed'`).bind(postId).first();
  if (!p) return fail(404, 'not_found', '作品が見つかりません');
  if (me) {
    const dup = await db.prepare(`SELECT 1 AS x FROM reports WHERE post_id = ? AND reporter_id = ? AND status = 'open'`).bind(postId, me.id).first();
    if (dup) return json({ ok: true, duplicate: true });
  } else {
    // ログインしていない通報は作品ごとに上限まで記録する（大量の送信でデータベースを埋めさせない）
    const n = await db.prepare(`SELECT COUNT(*) AS n FROM reports WHERE post_id = ? AND reporter_id IS NULL AND status = 'open'`).bind(postId).first<{ n: number }>();
    if ((n?.n ?? 0) >= ANON_REPORTS_PER_POST) return json({ ok: true, duplicate: true });
  }
  await db.prepare('INSERT INTO reports (id, post_id, reporter_id, reason, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(randomId('r-'), postId, me?.id ?? null, reason, detail, Date.now()).run();
  const n = await db.prepare(`SELECT COUNT(DISTINCT reporter_id) AS n FROM reports WHERE post_id = ? AND status = 'open' AND reporter_id IS NOT NULL`).bind(postId).first<{ n: number }>();
  if ((n?.n ?? 0) >= REVIEW_THRESHOLD) await db.prepare(`UPDATE posts SET status = 'review', status_reason = '通報が一定数に達したため確認中' WHERE id = ? AND status = 'published'`).bind(postId).run();
  return json({ ok: true });
}

/** /api/* と /auth/* のうちアカウント関連を処理する。該当しなければ null */
export async function serveAccounts(req: Request, env: AccountsEnv, path: string, sec: Record<string, string>): Promise<Response | null> {
  security = sec;
  const method = req.method;

  if (path === '/auth/google' && method === 'GET') return googleStart(req, env);
  if (path === '/auth/google/callback' && method === 'GET') return googleCallback(req, env);

  const accountPaths = /^\/api\/(me|me\/posts|signup|logout|timeline|posts|posts\/[^/]+(\/work|\/report)?|users\/[^/]+(\/follow)?|test\/(login|invite))$/;
  if (!accountPaths.test(path)) return null;
  if (!env.DB) return fail(503, 'unavailable', '現在この機能は使えません');

  const write = method !== 'GET' && method !== 'HEAD';
  if (write) {
    const bad = unsafeRequest(req);
    if (bad) return fail(403, 'forbidden', bad);
  }

  // 試験用（ENVIRONMENT=test のときだけ）: Google を通さずに sub を指定してログインする・招待コードを作る
  if (path.startsWith('/api/test/')) {
    if (env.ENVIRONMENT !== 'test' || method !== 'POST') return fail(404, 'not_found', '見つかりません');
    const b = await body<{ sub?: string; code?: string; uses?: number }>(req);
    if (path === '/api/test/invite') {
      const code = normalizeInvite(String(b?.code ?? ''));
      await env.DB.prepare('INSERT OR REPLACE INTO invites (id, code_hash, max_uses, uses, note, created_at) VALUES (?, ?, ?, 0, ?, ?)').bind(randomId('i-'), await sha256Hex(code), Number(b?.uses ?? 1), 'test', Date.now()).run();
      return json({ ok: true });
    }
    const r = await afterIdentity(env, String(b?.sub ?? ''));
    return json({ next: r.kind }, 200, r.cookie ? [['set-cookie', r.cookie]] : []);
  }

  const me = await currentUser(req, env);

  if (path === '/api/me') {
    if (method === 'GET') {
      const signup = me ? false : !!(await pendingSignup(req, env));
      return json({ user: me ? userPublic(me) : null, signup, login: { google: googleReady(env) } });
    }
    if (!me) return fail(401, 'login_required', 'ログインしてください');
    if (method === 'PATCH') {
      const b = await body<{ name?: unknown; bio?: unknown }>(req);
      const v = validateProfile(b ?? {}, false);
      if (!v.ok) return fail(422, 'invalid', v.errors[0].message, { errors: v.errors });
      await env.DB.prepare('UPDATE users SET name = ?, bio = ? WHERE id = ?').bind(v.name, v.bio, me.id).run();
      return json({ ok: true, user: userPublic({ ...me, name: v.name, bio: v.bio }) });
    }
    if (method === 'DELETE') {
      await deleteAccount(env, me.id);
      return json({ ok: true }, 200, [['set-cookie', clearCookie(env, 'session')]]);
    }
    return fail(405, 'method_not_allowed', '対応していない操作です');
  }
  if (path === '/api/signup' && method === 'POST') return handleSignup(req, env);
  if (path === '/api/logout' && method === 'POST') {
    const tok = readCookie(req, cookieName(env, 'session'));
    if (tok) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(await sha256Hex(tok)).run();
    return json({ ok: true }, 200, [['set-cookie', clearCookie(env, 'session')]]);
  }
  if (path === '/api/me/posts' && method === 'GET') {
    if (!me) return fail(401, 'login_required', 'ログインしてください');
    const r = await env.DB.prepare(`SELECT ${POST_COLS}, p.status, p.status_reason FROM posts p JOIN users u ON u.id = p.user_id WHERE p.user_id = ? ORDER BY p.created_at DESC LIMIT 200`)
      .bind(me.id)
      .all<PostRow & { status: string; status_reason: string }>();
    return json({ posts: r.results.map((x) => ({ ...summaryOf(x), status: x.status, statusReason: x.status_reason })) });
  }

  // 作品の中身を返すものは、収録作品と同じく配信地域内に限る
  const readsContent = method === 'GET' && (path === '/api/timeline' || path.startsWith('/api/posts/') || path.startsWith('/api/users/'));
  if (readsContent && !inServiceRegion(req, env)) return fail(451, 'region_unavailable', REGION_MESSAGE);

  if (path === '/api/timeline' && method === 'GET') {
    const tab = new URL(req.url).searchParams.get('tab');
    if (tab === 'following') {
      if (!me) return json({ posts: [], login: false });
      const posts = await postRows(env, `${VISIBLE} AND p.user_id IN (SELECT followee_id FROM follows WHERE follower_id = ?)`, [me.id], 100);
      const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM follows WHERE follower_id = ?').bind(me.id).first<{ n: number }>();
      return json({ posts, login: true, following: n?.n ?? 0 });
    }
    return json({ posts: await postRows(env, VISIBLE, [], 60) });
  }

  if (path === '/api/posts' && method === 'POST') {
    if (!me) return fail(401, 'login_required', 'ログインしてください');
    const v = validatePost((await body(req)) ?? {});
    if (!v.ok) return fail(422, 'invalid', v.errors[0].message, { errors: v.errors });
    const now = Date.now();
    const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM posts WHERE user_id = ? AND created_at > ?').bind(me.id, now - DAY).first<{ n: number }>();
    if ((n?.n ?? 0) >= LIMITS.postsPerDay) return fail(429, 'too_many', `投稿は1日${LIMITS.postsPerDay}作品までです`);
    const id = randomId('p-');
    await env.DB.prepare('INSERT INTO posts (id, user_id, title, body, chars, ai_use, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, me.id, v.title, v.body, v.chars, v.aiUse, now, now).run();
    return json({ ok: true, id }, 201);
  }

  const pm = /^\/api\/posts\/([^/]+)(\/work|\/report)?$/.exec(path);
  if (pm) {
    const id = pm[1];
    if (!POST_ID_RE.test(id)) return fail(404, 'not_found', '作品が見つかりません');
    if (pm[2] === '/report') return method === 'POST' ? handleReport(req, env, id, me) : fail(405, 'method_not_allowed', '対応していない操作です');
    const row = await env.DB.prepare(`SELECT ${POST_COLS}, p.user_id, p.status, p.body AS raw, u.status AS ustatus FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?`)
      .bind(id)
      .first<PostRow & { user_id: string; status: string; raw: string; ustatus: string }>();
    const mine = !!(row && me && row.user_id === me.id);
    if (method === 'GET') {
      if (!row) return fail(404, 'not_found', '作品が見つかりません');
      if (!mine && (row.status !== 'published' || row.ustatus !== 'active')) return fail(410, 'withdrawn', 'この作品は公開を停止しています');
      if (pm[2] === '/work') return json(postWork(row));
      return json({ summary: summaryOf(row), mine, status: row.status, ...(mine ? { body: row.raw } : {}) });
    }
    if (!me) return fail(401, 'login_required', 'ログインしてください');
    if (!row || !mine || pm[2]) return fail(404, 'not_found', '作品が見つかりません');
    if (method === 'PUT') {
      if (row.status === 'removed') return fail(410, 'withdrawn', 'この作品は公開を停止しています');
      const v = validatePost((await body(req)) ?? {});
      if (!v.ok) return fail(422, 'invalid', v.errors[0].message, { errors: v.errors });
      await env.DB.prepare('UPDATE posts SET title = ?, body = ?, chars = ?, ai_use = ?, updated_at = ? WHERE id = ?').bind(v.title, v.body, v.chars, v.aiUse, Date.now(), id).run();
      return json({ ok: true, id });
    }
    if (method === 'DELETE') {
      await env.DB.prepare('DELETE FROM posts WHERE id = ?').bind(id).run();
      return json({ ok: true });
    }
    return fail(405, 'method_not_allowed', '対応していない操作です');
  }

  const um = /^\/api\/users\/([^/]+)(\/follow)?$/.exec(path);
  if (um) {
    let handle: string;
    try {
      handle = decodeURIComponent(um[1]).toLowerCase();
    } catch {
      return fail(404, 'not_found', '見つかりません');
    }
    const u = await env.DB.prepare(`SELECT id, handle, name, bio, created_at FROM users WHERE handle = ? AND status = 'active'`).bind(handle).first<SessionUser>();
    if (!u) return fail(404, 'not_found', 'このユーザーは見つかりません');
    if (um[2]) {
      if (!me) return fail(401, 'login_required', 'ログインしてください');
      if (me.id === u.id) return fail(422, 'invalid', '自分はフォローできません');
      if (method === 'POST') await env.DB.prepare('INSERT OR IGNORE INTO follows (follower_id, followee_id, created_at) VALUES (?, ?, ?)').bind(me.id, u.id, Date.now()).run();
      else if (method === 'DELETE') await env.DB.prepare('DELETE FROM follows WHERE follower_id = ? AND followee_id = ?').bind(me.id, u.id).run();
      else return fail(405, 'method_not_allowed', '対応していない操作です');
      return json({ ok: true, following: method === 'POST' });
    }
    if (method !== 'GET') return fail(405, 'method_not_allowed', '対応していない操作です');
    const [posts, counts, followed] = await Promise.all([
      postRows(env, `${VISIBLE} AND p.user_id = ?`, [u.id], 100),
      env.DB.prepare('SELECT (SELECT COUNT(*) FROM follows WHERE followee_id = ?) AS followers, (SELECT COUNT(*) FROM follows WHERE follower_id = ?) AS following').bind(u.id, u.id).first<{ followers: number; following: number }>(),
      me ? env.DB.prepare('SELECT 1 AS x FROM follows WHERE follower_id = ? AND followee_id = ?').bind(me.id, u.id).first() : Promise.resolve(null),
    ]);
    return json({ user: { ...userPublic(u), followers: counts?.followers ?? 0, following: counts?.following ?? 0 }, posts, followed: !!followed, me: me?.id === u.id });
  }

  return fail(405, 'method_not_allowed', '対応していない操作です');
}

/** 共有プレビュー用（/read/p-xxx の HTML）。公開中の投稿だけ */
export async function postMeta(env: AccountsEnv, id: string): Promise<{ status: 'ok' | 'withdrawn' | 'notfound'; row?: PostRow }> {
  if (!env.DB || !isPostId(id) || !POST_ID_RE.test(id)) return { status: 'notfound' };
  const row = await env.DB.prepare(`SELECT ${POST_COLS}, p.status, u.status AS ustatus FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?`)
    .bind(id)
    .first<PostRow & { status: string; ustatus: string }>();
  if (!row) return { status: 'notfound' };
  if (row.status !== 'published' || row.ustatus !== 'active') return { status: 'withdrawn' };
  return { status: 'ok', row };
}

export async function userMeta(env: AccountsEnv, handle: string): Promise<{ handle: string; name: string; bio: string } | null> {
  if (!env.DB) return null;
  return env.DB.prepare(`SELECT handle, name, bio FROM users WHERE handle = ? AND status = 'active'`).bind(handle.toLowerCase()).first();
}
