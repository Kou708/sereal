import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import worker from '../src/worker/index.ts';

const ROOT = join(__dirname, '..');
const ORIGIN = 'https://sereal.example.test';

// 静的アセットの代わりに、リポジトリ内のファイルを返す
const ASSETS = {
  async fetch(input: Request | string) {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const p = url.pathname === '/index.html' ? join(ROOT, 'index.html') : join(ROOT, 'public', url.pathname);
    if (!existsSync(p) || url.pathname.endsWith('/')) return new Response('not found', { status: 404 });
    const type = p.endsWith('.json') ? 'application/json' : p.endsWith('.html') ? 'text/html' : 'application/octet-stream';
    return new Response(readFileSync(p), { headers: { 'content-type': type } });
  },
};

const env = { ASSETS, SITE_ORIGIN: ORIGIN, ENVIRONMENT: 'test' };
const get = (path: string, method = 'GET') => worker.fetch(new Request(`http://localhost${path}`, { method }), env);
const ix = JSON.parse(readFileSync(join(ROOT, 'public/data/v1/index.json'), 'utf8')) as { works: { id: string; title: string; author: string }[] };

describe('Worker', () => {
  it('トップは SEREAL のタイトルと共有情報を返す', async () => {
    const r = await get('/');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/html');
    expect(r.headers.get('content-security-policy')).toContain("script-src 'self'");
    const h = await r.text();
    expect(h).toContain('<title>SEREAL</title>');
    expect(h).toContain(`<meta property="og:site_name" content="SEREAL" />`);
    expect(h).toContain(`<meta property="og:image" content="${ORIGIN}/og/default.png" />`);
    expect(h).toContain(`<link rel="canonical" href="${ORIGIN}/" />`);
  });

  it('作品ページはJavaScript実行前から作品別のtitle・canonical・og:*を返す（2作品でキャッシュ混同なし）', async () => {
    const [a, b] = ix.works;
    const ha = await (await get(`/read/${a.id}`)).text();
    const hb = await (await get(`/read/${b.id}`)).text();
    expect(ha).toContain(`<title>${a.title} — ${a.author}｜SEREAL</title>`);
    expect(ha).toContain(`<link rel="canonical" href="${ORIGIN}/read/${a.id}" />`);
    expect(ha).toContain(`<meta property="og:title" content="${a.title} — ${a.author}" />`);
    expect(ha).toContain(`<meta property="og:url" content="${ORIGIN}/read/${a.id}" />`);
    expect(ha).toContain(`<meta property="og:image" content="${ORIGIN}/og/${a.id}.png" />`);
    expect(ha).toContain('skel-read');
    expect(hb).toContain(`<title>${b.title} — ${b.author}｜SEREAL</title>`);
    expect(hb).not.toContain(a.title + ' — ');
  });

  it('本棚は「本棚｜SEREAL」で、中身をメタ情報に入れない', async () => {
    const h = await (await get('/shelf')).text();
    expect(h).toContain('<title>本棚｜SEREAL</title>');
    expect(h).toContain('noindex');
  });

  it('存在しない作品・パス・APIは404', async () => {
    expect((await get('/read/aozora-999999999')).status).toBe(404);
    expect((await get('/nope/path')).status).toBe(404);
    const api = await get('/api/anything');
    expect(api.status).toBe(404);
    expect(api.headers.get('content-type')).toContain('application/json');
    expect((await get('/api/health')).status).toBe(200);
  });

  it('GET/HEAD 以外は受け付けない（任意の推論APIは無い）', async () => {
    expect((await get('/api/ai', 'POST')).status).toBe(405);
  });

  it('静的データはそのまま返す', async () => {
    const r = await get('/data/v1/index.json');
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('application/json');
  });
});

describe('leadOf', () => {
  it('冒頭の段落を親文字だけで80字までにする', async () => {
    const { leadOf } = await import('../src/worker/index');
    expect(leadOf([{ k: 'p', id: 'p1', c: [{ k: 't', s: '　桜の' }, { k: 'r', b: '樹', rt: 'き' }] }] as never)).toBe('桜の樹');
    const long = 'あ'.repeat(100);
    expect(leadOf([{ k: 'p', id: 'p1', c: [{ k: 't', s: long }] }] as never)).toBe('あ'.repeat(80) + '…');
  });
});

describe('同梱アセット配信（embeddedFetcher）', () => {
  it('_headers と同じヘッダー、ETag による 304、HEAD、404', async () => {
    const { embeddedFetcher, cacheControlFor } = await import('../src/worker/embedded');
    const f = embeddedFetcher({ '/data/v1/index.json': { b64: Buffer.from('{"a":1}').toString('base64'), type: 'application/json; charset=utf-8', etag: '"abc"' } });
    const r = await f.fetch(new Request('https://x/data/v1/index.json'));
    expect(r.status).toBe(200);
    expect(await r.text()).toBe('{"a":1}');
    expect(r.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    expect(r.headers.get('content-security-policy')).toContain("default-src 'self'");
    expect((await f.fetch(new Request('https://x/data/v1/index.json', { headers: { 'if-none-match': '"abc"' } }))).status).toBe(304);
    const h = await f.fetch(new Request('https://x/data/v1/index.json', { method: 'HEAD' }));
    expect(h.status).toBe(200);
    expect(await h.text()).toBe('');
    expect((await f.fetch(new Request('https://x/nope'))).status).toBe(404);
    expect((await f.fetch(new Request('https://x/constructor'))).status).toBe(404);
    expect(cacheControlFor('/assets/index-abc.js')).toContain('immutable');
    expect(cacheControlFor('/og/a.png')).toBe('public, max-age=3600');
  });
});
