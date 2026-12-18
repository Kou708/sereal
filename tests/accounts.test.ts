import { describe, expect, it, beforeEach } from 'vitest';
import worker from '../src/worker/index.ts';
import { safeReturn, verifyIdClaims, normalizeInvite, REVIEW_THRESHOLD } from '../src/worker/accounts';
import { kindOf, parseInline, postBlocks, postChars, validatePost, validateProfile } from '../src/shared/post';
import { memoryDb } from './helpers/d1';
import { localBucket } from './helpers/works';

const ASSETS = {
  async fetch() {
    return new Response('<html><head><title>SEREAL</title><!--sereal:meta--></head><body><!--sereal:skeleton--><!--/sereal:skeleton--></body></html>', { headers: { 'content-type': 'text/html' } });
  },
};

const BODY = '吾輩は｜猫《ねこ》である。名前はまだ無い。\n\nどこで生れたかとんと見当がつかぬ。何でも薄暗いじめじめした所で泣いていた事だけは記憶している。';

type Env = Parameters<typeof worker.fetch>[1];
let env: Env;
let db: ReturnType<typeof memoryDb>;

beforeEach(() => {
  db = memoryDb();
  env = { ASSETS, ENVIRONMENT: 'test', WORKS: localBucket(), DB: db } as Env;
});

class Client {
  cookies = new Map<string, string>();
  async req(path: string, init: { method?: string; json?: unknown; headers?: Record<string, string> } = {}) {
    const headers = new Headers(init.headers);
    if (init.json !== undefined) headers.set('content-type', 'application/json');
    if (this.cookies.size) headers.set('cookie', [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; '));
    const r = await worker.fetch(new Request(`http://localhost${path}`, { method: init.method ?? (init.json !== undefined ? 'POST' : 'GET'), headers, body: init.json !== undefined ? JSON.stringify(init.json) : undefined }), env);
    for (const c of r.headers.getSetCookie()) {
      const [kv, ...attrs] = c.split(';');
      const i = kv.indexOf('=');
      const k = kv.slice(0, i);
      const v = kv.slice(i + 1);
      if (attrs.some((a) => a.trim() === 'Max-Age=0')) this.cookies.delete(k);
      else this.cookies.set(k, v);
    }
    return r;
  }
  async json(path: string, init: Parameters<Client['req']>[1] = {}) {
    const r = await this.req(path, init);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- 応答の形は各試験で確かめる
    return { status: r.status, body: (await r.json()) as Record<string, any> };
  }
}

async function member(sub: string, handle: string, name = handle) {
  const c = new Client();
  await c.json('/api/test/invite', { json: { code: `INV-${handle}`, uses: 1 } });
  const l = await c.json('/api/test/login', { json: { sub } });
  expect(l.body.next).toBe('signup');
  const s = await c.json('/api/signup', { json: { invite: `inv-${handle}`, handle, name, agree: true } });
  expect(s.status).toBe(201);
  return c;
}

const post = (c: Client, extra: Record<string, unknown> = {}) => c.json('/api/posts', { json: { title: '猫の話', body: BODY, aiUse: 'none', rightsConfirmed: true, ...extra } });

describe('投稿本文の変換', () => {
  it('ルビ記法（｜親《よみ》・漢字《よみ》）と行アキ', () => {
    expect(parseInline('｜猫《ねこ》と犬《いぬ》')).toEqual([
      { k: 'r', b: '猫', rt: 'ねこ' },
      { k: 't', s: 'と' },
      { k: 'r', b: '犬', rt: 'いぬ' },
    ]);
    const b = postBlocks('一行目\n\n\n二行目\n三行目');
    expect(b.map((x) => x.k)).toEqual(['p', 'gap', 'p', 'p']);
    expect(b[1]).toEqual({ k: 'gap', n: 2 });
  });
  it('字数は親文字だけ（ルビの読み・空白を数えない）。4,000字までは掌編', () => {
    expect(postChars('｜猫《ねこ》　だ\n\nね')).toBe(3);
    expect(kindOf(4000)).toBe('掌編');
    expect(kindOf(4001)).toBe('短編');
  });
  it('入力の検査: 題名・本文の字数・AIの申告・権利の確認', () => {
    const r = validatePost({ title: ' ', body: '短い', aiUse: 'x', rightsConfirmed: false });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.field).sort()).toEqual(['aiUse', 'body', 'rights', 'title']);
    expect(validatePost({ title: 'a', body: 'あ'.repeat(40001), aiUse: 'none', rightsConfirmed: true }).ok).toBe(false);
    expect(validateProfile({ name: '名', handle: 'Ab' }, true).ok).toBe(false);
    expect(validateProfile({ name: '名', handle: 'abc_1' }, true).ok).toBe(true);
  });
});

describe('ログインの安全性', () => {
  const tok = (c: object) => `x.${Buffer.from(JSON.stringify(c)).toString('base64url')}.y`;
  const ok = { iss: 'https://accounts.google.com', aud: 'cid', exp: 2000, nonce: 'n', sub: '123' };
  it('ID トークンの発行者・宛先・期限・nonce を確かめる', () => {
    expect(verifyIdClaims(tok(ok), 'cid', 'n', 1000)).toBe('123');
    expect(verifyIdClaims(tok({ ...ok, iss: 'https://evil.example' }), 'cid', 'n', 1000)).toBeNull();
    expect(verifyIdClaims(tok({ ...ok, aud: 'other' }), 'cid', 'n', 1000)).toBeNull();
    expect(verifyIdClaims(tok({ ...ok, exp: 100 }), 'cid', 'n', 1000)).toBeNull();
    expect(verifyIdClaims(tok({ ...ok, nonce: 'm' }), 'cid', 'n', 1000)).toBeNull();
  });
  it('戻り先はサイト内の相対パスだけ', () => {
    expect(safeReturn('/write')).toBe('/write');
    expect(safeReturn('//evil.example')).toBe('/');
    expect(safeReturn('https://evil.example')).toBe('/');
    expect(safeReturn('/\\evil')).toBe('/');
  });
  it('Google の設定が無いときはログインを始めずアカウント画面へ戻す。設定があれば PKCE 付きで Google へ', async () => {
    const r = await worker.fetch(new Request('http://localhost/auth/google?return=/write'), env);
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/me?login=unavailable');
    const env2 = { ...env, GOOGLE_CLIENT_ID: 'cid.apps.googleusercontent.com', GOOGLE_CLIENT_SECRET: 'not-a-real-secret', SITE_ORIGIN: 'https://sereal.example.test', ENVIRONMENT: 'production' } as Env;
    const g = await worker.fetch(new Request('https://sereal.example.test/auth/google?return=//evil'), env2);
    const loc = new URL(g.headers.get('location')!);
    expect(loc.origin).toBe('https://accounts.google.com');
    expect(loc.searchParams.get('scope')).toBe('openid');
    expect(loc.searchParams.get('code_challenge_method')).toBe('S256');
    expect(loc.searchParams.get('redirect_uri')).toBe('https://sereal.example.test/auth/google/callback');
    expect(g.headers.get('location')).not.toContain('not-a-real-secret');
    const cookie = g.headers.get('set-cookie')!;
    expect(cookie).toMatch(/^__Host-sereal_oauth=/);
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Lax');
  });
  it('state が合わないコールバックはログインさせない', async () => {
    const env2 = { ...env, GOOGLE_CLIENT_ID: 'cid', GOOGLE_CLIENT_SECRET: 's', ENVIRONMENT: 'production' } as Env;
    const saved = Buffer.from(JSON.stringify({ state: 'a', verifier: 'v', nonce: 'n', ret: '/' })).toString('base64url');
    const r = await worker.fetch(new Request('https://x.test/auth/google/callback?code=c&state=b', { headers: { cookie: `__Host-sereal_oauth=${saved}` } }), env2);
    expect(r.headers.get('location')).toBe('/me?login=failed');
  });
  it('試験用のログインは ENVIRONMENT=test のときだけ', async () => {
    const env2 = { ...env, ENVIRONMENT: 'production' } as Env;
    const r = await worker.fetch(new Request('https://x.test/api/test/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"sub":"1"}' }), env2);
    expect(r.status).toBe(404);
  });
  it('別サイトからの書き込み・JSON でない書き込みは拒否（CSRF）', async () => {
    const c = await member('s1', 'alice');
    const a = await c.json('/api/posts', { json: { title: 't' }, headers: { origin: 'https://evil.example' } });
    expect(a.status).toBe(403);
    const b = await c.req('/api/posts', { method: 'POST', headers: { 'content-type': 'text/plain' } });
    expect(b.status).toBe(403);
  });
});

describe('招待制のアカウント作成', () => {
  it('招待コードが無い・違う・使用済みなら作れない。1回限りのコードは2人目に使えない', async () => {
    const c = new Client();
    await c.json('/api/test/login', { json: { sub: 'x1' } });
    expect((await c.json('/api/me')).body).toMatchObject({ user: null, signup: true });
    const bad = await c.json('/api/signup', { json: { invite: 'NOPE', handle: 'bob', name: 'Bob', agree: true } });
    expect(bad.status).toBe(422);
    await c.json('/api/test/invite', { json: { code: 'ONE', uses: 1 } });
    const noAgree = await c.json('/api/signup', { json: { invite: 'one', handle: 'bob', name: 'Bob', agree: false } });
    expect(noAgree.status).toBe(422);
    expect((await c.json('/api/signup', { json: { invite: 'o-n-e', handle: 'bob', name: 'Bob', agree: true } })).status).toBe(201);
    const d = new Client();
    await d.json('/api/test/login', { json: { sub: 'x2' } });
    expect((await d.json('/api/signup', { json: { invite: 'ONE', handle: 'bob2', name: 'B', agree: true } })).status).toBe(422);
    expect(normalizeInvite('ab-cd ef')).toBe('ABCDEF');
  });
  it('Google からはアカウント識別子（sub）だけを保存し、招待コードはハッシュで保存する', async () => {
    await member('sub-123', 'carol', 'キャロル');
    const u = db.raw.prepare('SELECT * FROM users').get() as Record<string, unknown>;
    expect(Object.keys(u).sort()).toEqual(['bio', 'created_at', 'google_sub', 'handle', 'id', 'invite_id', 'name', 'status', 'terms_version'].sort());
    const inv = db.raw.prepare('SELECT * FROM invites').get() as Record<string, unknown>;
    expect(JSON.stringify(inv)).not.toContain('INVCAROL');
  });
  it('ログインしていない人は投稿・フォローできない', async () => {
    const c = new Client();
    expect((await post(c)).status).toBe(401);
    await member('s1', 'alice');
    expect((await c.json('/api/users/alice/follow', { json: {} })).status).toBe(401);
  });
});

describe('投稿・タイムライン・フォロー', () => {
  it('投稿すると「おすすめ」に並び、全文は収録作品と同じ形で読める', async () => {
    const a = await member('s1', 'alice', 'アリス');
    const p = await post(a);
    expect(p.status).toBe(201);
    const id = p.body.id as string;
    expect(id).toMatch(/^p-[a-z0-9]{12}$/);
    const anon = new Client();
    const tl = await anon.json('/api/timeline?tab=recommended');
    expect(tl.body.posts).toHaveLength(1);
    const s = tl.body.posts[0];
    expect(s).toMatchObject({ id, title: '猫の話', author: 'アリス', authorId: 'user:alice', path: `/api/posts/${id}/work` });
    expect(s.post).toMatchObject({ by: { handle: 'alice', name: 'アリス' }, kind: '掌編', aiUse: 'none' });
    expect(s.opening[0].c[1]).toEqual({ k: 'r', b: '猫', rt: 'ねこ' });
    const w = await anon.json(`/api/posts/${id}/work`);
    expect(w.body.blocks.length).toBe(3);
    expect(w.body.source).toBeUndefined();
    expect(JSON.stringify(tl.body)).not.toContain('google_sub');
  });
  it('フォロー中のタブにはフォローした人の作品だけ', async () => {
    const a = await member('s1', 'alice');
    const b = await member('s2', 'bob');
    const c = await member('s3', 'carol');
    await post(a, { title: 'Aの作品' });
    await post(c, { title: 'Cの作品' });
    expect((await b.json('/api/timeline?tab=following')).body).toMatchObject({ posts: [], login: true, following: 0 });
    expect((await b.json('/api/users/alice/follow', { json: {} })).body.following).toBe(true);
    const f = await b.json('/api/timeline?tab=following');
    expect(f.body.posts.map((x: { title: string }) => x.title)).toEqual(['Aの作品']);
    const prof = await b.json('/api/users/alice');
    expect(prof.body).toMatchObject({ followed: true, me: false, user: { followers: 1, following: 0 } });
    await b.json('/api/users/alice/follow', { method: 'DELETE', json: {} });
    expect((await b.json('/api/timeline?tab=following')).body.posts).toEqual([]);
    expect((await new Client().json('/api/timeline?tab=following')).body).toEqual({ posts: [], login: false });
  });
  it('直す・消すのは本人だけ', async () => {
    const a = await member('s1', 'alice');
    const b = await member('s2', 'bob');
    const id = (await post(a)).body.id;
    expect((await b.json(`/api/posts/${id}`, { method: 'PUT', json: { title: '乗っ取り', body: BODY, aiUse: 'none', rightsConfirmed: true } })).status).toBe(404);
    expect((await b.json(`/api/posts/${id}`, { method: 'DELETE', json: {} })).status).toBe(404);
    expect((await a.json(`/api/posts/${id}`, { method: 'PUT', json: { title: '改題', body: BODY, aiUse: 'assisted', rightsConfirmed: true } })).status).toBe(200);
    const g = await b.json(`/api/posts/${id}`);
    expect(g.body).toMatchObject({ mine: false, summary: { title: '改題', post: { aiUse: 'assisted' } } });
    expect(g.body.body).toBeUndefined();
    expect((await a.json(`/api/posts/${id}`)).body.body).toBe(BODY);
    expect((await a.json(`/api/posts/${id}`, { method: 'DELETE', json: {} })).status).toBe(200);
    expect((await b.json(`/api/posts/${id}`)).status).toBe(404);
  });
  it('1日の投稿数に上限がある', async () => {
    const a = await member('s1', 'alice');
    for (let i = 0; i < 10; i++) expect((await post(a)).status).toBe(201);
    expect((await post(a)).status).toBe(429);
  });
  it('配信地域外には投稿作品の中身を返さない', async () => {
    const a = await member('s1', 'alice');
    const id = (await post(a)).body.id;
    for (const p of ['/api/timeline', `/api/posts/${id}/work`, '/api/users/alice']) {
      expect((await a.json(p, { headers: { 'x-sereal-test-country': 'US' } })).status).toBe(451);
    }
  });
});

describe('通報・公開停止・退会', () => {
  it('誰でも通報でき、ログイン中の利用者の通報が一定数に達したら確認中として一覧から外す', async () => {
    const a = await member('s1', 'alice');
    const id = (await post(a)).body.id;
    expect((await new Client().json(`/api/posts/${id}/report`, { json: { reason: 'spam' } })).status).toBe(200);
    expect((await new Client().json(`/api/posts/${id}/report`, { json: { reason: 'nope' } })).status).toBe(422);
    const rs = [];
    for (let i = 0; i < REVIEW_THRESHOLD; i++) rs.push(await member(`r${i}`, `rep${i}`));
    for (const r of rs.slice(0, -1)) await r.json(`/api/posts/${id}/report`, { json: { reason: 'copyright', detail: '出典' } });
    // 同じ人の重複は数えない
    await rs[0].json(`/api/posts/${id}/report`, { json: { reason: 'copyright' } });
    expect((await new Client().json('/api/timeline')).body.posts).toHaveLength(1);
    await rs.at(-1)!.json(`/api/posts/${id}/report`, { json: { reason: 'copyright' } });
    expect((await new Client().json('/api/timeline')).body.posts).toHaveLength(0);
    expect((await new Client().json(`/api/posts/${id}/work`)).status).toBe(410);
    // 本人は自分の作品の状態を確かめられる
    const mine = await a.json('/api/me/posts');
    expect(mine.body.posts[0]).toMatchObject({ id, status: 'review' });
    const html = await worker.fetch(new Request(`http://localhost/read/${id}`), env);
    expect(html.status).toBe(410);
  });
  it('退会すると投稿・フォロー・セッションが消え、通報者の記録は匿名になる', async () => {
    const a = await member('s1', 'alice');
    const b = await member('s2', 'bob');
    const id = (await post(b)).body.id;
    await a.json('/api/users/bob/follow', { json: {} });
    await post(a);
    await a.json(`/api/posts/${id}/report`, { json: { reason: 'other' } });
    expect((await a.json('/api/me', { method: 'DELETE', json: {} })).status).toBe(200);
    expect((await a.json('/api/me')).body.user).toBeNull();
    expect(db.raw.prepare(`SELECT COUNT(*) AS n FROM users WHERE handle = 'alice'`).get()).toEqual({ n: 0 });
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM posts').get()).toEqual({ n: 1 });
    expect(db.raw.prepare('SELECT COUNT(*) AS n FROM follows').get()).toEqual({ n: 0 });
    expect(db.raw.prepare('SELECT reporter_id FROM reports').get()).toEqual({ reporter_id: null });
  });
  it('ログアウトでセッションを無効にする', async () => {
    const a = await member('s1', 'alice');
    const cookie = [...a.cookies][0];
    await a.json('/api/logout', { json: {} });
    const again = new Client();
    again.cookies.set(cookie[0], cookie[1]);
    expect((await again.json('/api/me')).body.user).toBeNull();
  });
});

describe('投稿作品・ユーザーのページ', () => {
  it('/read/p-… は作品別の title と共有情報、/users/:handle はプロフィールのメタ情報を返す', async () => {
    const a = await member('s1', 'alice', 'アリス');
    const id = (await post(a)).body.id;
    const h = await (await worker.fetch(new Request(`http://localhost/read/${id}`), env)).text();
    expect(h).toContain('<title>猫の話 — アリス｜SEREAL</title>');
    expect(h).toContain('吾輩は猫である。');
    const u = await worker.fetch(new Request('http://localhost/users/alice'), env);
    expect(u.status).toBe(200);
    expect(await u.text()).toContain('<title>アリス（@alice）｜SEREAL</title>');
    expect((await worker.fetch(new Request('http://localhost/users/nobody'), env)).status).toBe(404);
    expect((await worker.fetch(new Request('http://localhost/read/p-000000000000'), env)).status).toBe(404);
    const w = await (await worker.fetch(new Request('http://localhost/write'), env)).text();
    expect(w).toContain('<meta name="robots" content="noindex" />');
  });
});
