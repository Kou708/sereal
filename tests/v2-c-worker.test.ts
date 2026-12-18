import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localBucket } from './helpers/works';
import worker, { buildRobots, buildSitemap } from '../src/worker/index.ts';

const ROOT = join(__dirname, '..');
const ORIGIN = 'https://sereal.example.test';
const AUTHORS = { version: 1, generatedAt: 'x', authors: [{ id: 'aozora-person-879', name: '芥川龍之介', kana: 'あくたがわ りゅうのすけ', born: '1892', died: '1927', aozoraUrl: 'https://www.aozora.gr.jp/', portrait: null }] };

function makeEnv(authors: unknown | null, commit?: string) {
  return {
    ASSETS: {
      async fetch(input: Request | string) {
        const url = new URL(typeof input === 'string' ? input : input.url);
        if (url.pathname === '/data/v1/authors.json' && authors !== undefined) {
          return authors === null ? new Response('nf', { status: 404 }) : new Response(JSON.stringify(authors), { headers: { 'content-type': 'application/json' } });
        }
        const p = url.pathname === '/index.html' ? join(ROOT, 'index.html') : join(ROOT, 'public', url.pathname);
        if (!existsSync(p) || url.pathname.endsWith('/')) return new Response('not found', { status: 404 });
        return new Response(readFileSync(p));
      },
    },
    SITE_ORIGIN: ORIGIN,
    ENVIRONMENT: 'test',
    WORKS: localBucket(),
    COMMIT: commit,
  };
}
const call = (env: ReturnType<typeof makeEnv>, path: string) => worker.fetch(new Request(`http://localhost${path}`), env);

describe('v2 新ルート', () => {
  // 各テストで別の Worker インスタンスにならないため、キャッシュ(60秒)を考慮して authors あり環境で通しで検証する
  const env = makeEnv(AUTHORS);

  it('/works /about は専用の title・canonical を返す', async () => {
    const w = await (await call(env, '/works')).text();
    expect(w).toContain('<title>さがす｜SEREAL</title>');
    expect(w).toContain(`<link rel="canonical" href="${ORIGIN}/works" />`);
    const a = await (await call(env, '/about')).text();
    expect(a).toContain('<title>SEREALについて｜SEREAL</title>');
    expect(a).toContain(`<meta property="og:image" content="${ORIGIN}/og/default.png" />`);
  });

  it('/authors/:id は作家名の title、未知の作家は 404', async () => {
    const r = await call(env, '/authors/aozora-person-879');
    expect(r.status).toBe(200);
    const h = await r.text();
    expect(h).toContain('<title>芥川龍之介｜SEREAL</title>');
    expect(h).toContain(`<link rel="canonical" href="${ORIGIN}/authors/aozora-person-879" />`);
    expect(h).toContain('芥川龍之介（1892–1927）');
    const nf = await call(env, '/authors/aozora-person-0');
    expect(nf.status).toBe(404);
    expect(await nf.text()).toContain('noindex');
  });

  it('robots.txt と sitemap.xml', async () => {
    const rb = await (await call(env, '/robots.txt')).text();
    expect(rb).toContain(`Sitemap: ${ORIGIN}/sitemap.xml`);
    expect(rb).toContain('Disallow: /shelf');
    const sm = await call(env, '/sitemap.xml');
    expect(sm.headers.get('content-type')).toContain('application/xml');
    const x = await sm.text();
    expect(x).toContain(`<loc>${ORIGIN}/works</loc>`);
    expect(x).toContain(`<loc>${ORIGIN}/authors/aozora-person-879</loc>`);
    expect(x).toContain(`<loc>${ORIGIN}/read/aozora-427</loc>`);
    expect(x).not.toContain('/shelf');
  });

  it('sw.js は版が置き換わり、ビルドが変わると版も変わる（no-cache）', async () => {
    const r = await call(makeEnv(AUTHORS, 'abcdef1234567890'), '/sw.js');
    expect(r.headers.get('content-type')).toContain('javascript');
    expect(r.headers.get('cache-control')).toBe('no-cache');
    const t = await r.text();
    expect(t).not.toContain('__SW_VERSION__');
    expect(t).toMatch(/const VERSION = 'abcdef123456-[0-9a-f]{12}'/);
    const t2 = await (await call(makeEnv(AUTHORS, 'ffffffffffff0000'), '/sw.js')).text();
    expect(t2).not.toBe(t);
  });

  it('buildSitemap / buildRobots は純粋関数', () => {
    expect(buildSitemap('https://x.test', ['a&b'], [])).toContain('https://x.test/read/a%26b');
    expect(buildRobots('https://x.test')).toContain('Disallow: /api/');
  });
});
