import { expect, test } from '@playwright/test';

test.describe('v2-C 新ルートの直接アクセスとメタ情報', () => {
  test('/works /about は SPA を返し、JS 前から title/canonical/og を持つ', async ({ request }) => {
    for (const [path, title] of [
      ['/works', 'さがす｜SEREAL'],
      ['/about', 'SEREALについて｜SEREAL'],
    ]) {
      const r = await request.get(path);
      expect(r.status()).toBe(200);
      expect(r.headers()['content-type']).toContain('text/html');
      const h = await r.text();
      expect(h).toContain(`<title>${title}</title>`);
      expect(h).toMatch(new RegExp(`<link rel="canonical" href="[^"]*${path}" />`));
      expect(h).toContain('og:image');
      expect(h).toContain('id="root"');
    }
  });

  test('/authors/:id: 存在する作家は作家名、存在しないIDは 404', async ({ request }) => {
    const nf = await request.get('/authors/aozora-person-0000000');
    const ar = await request.get('/data/v1/authors.json');
    if (!ar.ok()) {
      // 作家データ未生成の間は汎用メタで 200（壊れない）
      expect(nf.status()).toBe(200);
      return;
    }
    expect(nf.status()).toBe(404);
    expect(await nf.text()).toContain('noindex');
    const a = (await ar.json()).authors[0] as { id: string; name: string };
    const r = await request.get(`/authors/${encodeURIComponent(a.id)}`);
    expect(r.status()).toBe(200);
    const h = await r.text();
    expect(h).toContain(`<title>${a.name}｜SEREAL</title>`);
    expect(h).toContain(`<meta property="og:title" content="${a.name}" />`);
  });

  test('robots.txt と sitemap.xml', async ({ request }) => {
    const rb = await request.get('/robots.txt');
    expect(rb.headers()['content-type']).toContain('text/plain');
    expect(await rb.text()).toMatch(/Sitemap: https?:\/\/[^\n]+\/sitemap\.xml/);
    const sm = await request.get('/sitemap.xml');
    expect(sm.headers()['content-type']).toContain('application/xml');
    const x = await sm.text();
    expect(x).toContain('/works</loc>');
    expect(x).toContain('/read/aozora-427</loc>');
    expect(x).not.toContain('/shelf');
  });

  test('既存ルートは変わらず、未知のパスは 404', async ({ request }) => {
    expect((await request.get('/shelf')).status()).toBe(200);
    expect((await request.get('/read/aozora-427')).status()).toBe(200);
    expect((await request.get('/nope')).status()).toBe(404);
    expect((await request.get('/api/x')).status()).toBe(404);
  });
});
