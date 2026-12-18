import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import worker from '../src/worker/index.ts';
import { resetWorksCache, TEST_COUNTRY_HEADER } from '../src/worker/works.ts';
import type { WorksManifest } from '../src/shared/types.ts';
import { displayIndex, localBucket, ROOT, WORKS_DIR } from './helpers/works';

const ASSETS = {
  async fetch(input: Request | string) {
    const url = new URL(typeof input === 'string' ? input : input.url);
    const p = url.pathname === '/index.html' ? join(ROOT, 'index.html') : join(ROOT, 'public', url.pathname);
    if (!existsSync(p) || url.pathname.endsWith('/')) return new Response('not found', { status: 404 });
    return new Response(readFileSync(p));
  },
};
const manifest = JSON.parse(readFileSync(join(WORKS_DIR, 'manifest.json'), 'utf8')) as WorksManifest;
const ix = displayIndex();
const [a, b] = ix.works;

/** b を公開停止にした manifest */
const stopped: WorksManifest = { ...manifest, works: { ...manifest.works, [b.id]: { ...manifest.works[b.id], status: 'suspended', regions: [], displayKey: '' } } };

type Country = string | undefined;
/** 本番と同じく、国は Cloudflare の request.cf.country から読む */
const prodReq = (path: string, country: Country, init?: RequestInit) => {
  const r = new Request(`http://localhost${path}`, init);
  if (country) Object.defineProperty(r, 'cf', { value: { country } });
  return r;
};
const prodEnv = (m: WorksManifest = manifest) => ({ ASSETS, SITE_ORIGIN: 'https://sereal.example.test', ENVIRONMENT: 'production', SERVICE_REGIONS: 'JP', WORKS: localBucket({ 'manifest.json': JSON.stringify(m) }) });

beforeEach(() => resetWorksCache());

describe('作品データの配信制御（本番の判定）', () => {
  it('日本からは作品一覧と全文を返す（共有キャッシュに置かせない）', async () => {
    const r = await worker.fetch(prodReq('/data/v1/index.json', 'JP'), prodEnv());
    expect(r.status).toBe(200);
    expect(r.headers.get('cache-control')).toBe('private, no-cache');
    const body = (await r.json()) as { works: { id: string }[] };
    expect(body.works.map((w) => w.id)).toEqual(ix.works.map((w) => w.id));
    const w = await worker.fetch(prodReq(`/data/v1/works/${a.id}.json`, 'JP'), prodEnv());
    expect(w.status).toBe(200);
    expect(((await w.json()) as { id: string }).id).toBe(a.id);
  });

  it('日本以外・国が分からないリクエストには本文を返さない（451、本文なし）', async () => {
    for (const c of ['US', 'KR', undefined]) {
      const r = await worker.fetch(prodReq('/data/v1/index.json', c), prodEnv());
      expect(r.status, String(c)).toBe(451);
      const t = await r.text();
      expect(t).toContain('日本国内向け');
      expect(t).not.toContain(a.head.slice(0, 10));
      const w = await worker.fetch(prodReq(`/data/v1/works/${a.id}.json`, c), prodEnv());
      expect(w.status, String(c)).toBe(451);
      expect(w.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('本番では試験用の国ヘッダーを無視する', async () => {
    const r = await worker.fetch(prodReq('/data/v1/index.json', 'US', { headers: { [TEST_COUNTRY_HEADER]: 'JP' } }), prodEnv());
    expect(r.status).toBe(451);
  });

  it('SERVICE_REGIONS に無い国は、作品の配信地域に含まれていても返さない', async () => {
    const m: WorksManifest = { ...manifest, works: { ...manifest.works, [a.id]: { ...manifest.works[a.id], regions: ['JP', 'US'] } } };
    const r = await worker.fetch(prodReq(`/data/v1/works/${a.id}.json`, 'US'), prodEnv(m));
    expect(r.status).toBe(451);
  });

  it('作品の配信地域に日本が無ければ、日本からでも返さない', async () => {
    const m: WorksManifest = { ...manifest, works: { ...manifest.works, [a.id]: { ...manifest.works[a.id], regions: [] } } };
    expect((await worker.fetch(prodReq(`/data/v1/works/${a.id}.json`, 'JP'), prodEnv(m))).status).toBe(451);
  });

  it('公開停止中の作品は 410（本文なし）で、作品一覧・sitemap から消える', async () => {
    const env = prodEnv(stopped);
    const w = await worker.fetch(prodReq(`/data/v1/works/${b.id}.json`, 'JP'), env);
    expect(w.status).toBe(410);
    expect(await w.text()).toContain('公開を停止');
    const list = (await (await worker.fetch(prodReq('/data/v1/index.json', 'JP'), env)).json()) as { works: { id: string }[] };
    expect(list.works.map((x) => x.id)).not.toContain(b.id);
    expect(list.works.map((x) => x.id)).toContain(a.id);
    const page = await worker.fetch(prodReq(`/read/${b.id}`, 'JP'), env);
    expect(page.status).toBe(410);
    expect(await page.text()).toContain('公開停止中｜SEREAL');
    const sm = await (await worker.fetch(prodReq('/sitemap.xml', 'JP'), env)).text();
    expect(sm).not.toContain(`/read/${b.id}<`);
    expect(sm).toContain(`/read/${a.id}<`);
  });

  it('manifest に無い作品（権利確認が終わっていない作品）は、表示用データがあっても返さない', async () => {
    const m: WorksManifest = { ...manifest, works: Object.fromEntries(Object.entries(manifest.works).filter(([id]) => id !== a.id)) };
    const env = prodEnv(m);
    expect((await worker.fetch(prodReq(`/data/v1/works/${a.id}.json`, 'JP'), env)).status).toBe(404);
    const list = (await (await worker.fetch(prodReq('/data/v1/index.json', 'JP'), env)).json()) as { works: { id: string }[] };
    expect(list.works.map((x) => x.id)).not.toContain(a.id);
    expect((await worker.fetch(prodReq(`/read/${a.id}`, 'JP'), env)).status).toBe(404);
  });

  it('manifest が読めなければ本文を返さない（503）', async () => {
    const env = { ...prodEnv(), WORKS: localBucket({ 'manifest.json': null }) };
    expect((await worker.fetch(prodReq('/data/v1/index.json', 'JP'), env)).status).toBe(503);
    expect((await worker.fetch(prodReq(`/data/v1/works/${a.id}.json`, 'JP'), env)).status).toBe(503);
  });

  it('不正なパスは 404', async () => {
    expect((await worker.fetch(prodReq('/data/v1/works/../manifest.json', 'JP'), prodEnv())).status).toBe(404);
    expect((await worker.fetch(prodReq('/data/v1/works/a.b.json', 'JP'), prodEnv())).status).toBe(404);
    expect((await worker.fetch(prodReq('/manifest.json', 'JP'), prodEnv())).status).toBe(404);
    expect((await worker.fetch(prodReq('/raw/aozora/427/427_19793.html', 'JP'), prodEnv())).status).toBe(404);
  });

  it('作品ページの共有メタ: 日本からは冒頭の文、地域外は題名と著者だけ（本文を含めない）', async () => {
    const jp = await (await worker.fetch(prodReq(`/read/${a.id}`, 'JP'), prodEnv())).text();
    const lead = a.head.slice(0, 8);
    expect(jp).toContain(lead);
    const us = await worker.fetch(prodReq(`/read/${a.id}`, 'US'), prodEnv());
    expect(us.status).toBe(200);
    const t = await us.text();
    expect(t).toContain(`<title>${a.title} — ${a.author}｜SEREAL</title>`);
    expect(t).not.toContain(lead);
  });

  it('ETag が一致すれば 304', async () => {
    const r = await worker.fetch(prodReq(`/data/v1/works/${a.id}.json`, 'JP'), prodEnv());
    const etag = r.headers.get('etag')!;
    expect(etag).toBeTruthy();
    const again = await worker.fetch(prodReq(`/data/v1/works/${a.id}.json`, 'JP', { headers: { 'if-none-match': etag } }), prodEnv());
    expect(again.status).toBe(304);
  });
});

describe('試験環境の国の指定', () => {
  it('ENVIRONMENT=test では試験用ヘッダーで国を指定できる（既定は JP）', async () => {
    const env = { ...prodEnv(), ENVIRONMENT: 'test' };
    expect((await worker.fetch(new Request('http://localhost/data/v1/index.json'), env)).status).toBe(200);
    expect((await worker.fetch(new Request('http://localhost/data/v1/index.json', { headers: { [TEST_COUNTRY_HEADER]: 'us' } }), env)).status).toBe(451);
  });
});

describe('規約・ポリシーのページ', () => {
  it('それぞれ専用のタイトルで返す', async () => {
    const env = prodEnv();
    const pages: [string, string][] = [
      ['/terms', '利用規約｜SEREAL'],
      ['/privacy', 'プライバシーポリシー｜SEREAL'],
      ['/copyright', '著作権と出典｜SEREAL'],
      ['/contact', 'お問い合わせ・権利者の方へ｜SEREAL'],
      ['/legal/commerce', '特定商取引法に基づく表記｜SEREAL'],
    ];
    for (const [p, title] of pages) {
      const r = await worker.fetch(prodReq(p, 'JP'), env);
      expect(r.status, p).toBe(200);
      expect(await r.text(), p).toContain(`<title>${title}</title>`);
    }
  });
});
