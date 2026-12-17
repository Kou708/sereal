import { expect, test, type Page } from '@playwright/test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

// Service Worker は Chromium で検証する
test.use({ serviceWorkers: 'allow' });

async function ready(page: Page) {
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // clients.claim() によって制御下に入るまで待つ
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
}

const cacheKeys = (page: Page) => page.evaluate(() => caches.keys());

async function openWork(page: Page, id: string) {
  await page.goto(`/read/${id}`);
  await expect(page.locator('footer.end')).toBeAttached();
}

test.describe('v2-C PWA/オフライン @chromium-only', () => {
  test('sw.js は no-cache で、版が置き換わっている', async ({ request }) => {
    const r = await request.get('/sw.js');
    expect(r.headers()['cache-control']).toBe('no-cache');
    expect(await r.text()).toMatch(/const VERSION = '[^_][^']+'/);
  });

  test('開いた作品はオフラインでも読める（再読み込みしても）', async ({ page, context }) => {
    await page.goto('/');
    await ready(page);
    await openWork(page, 'aozora-427');
    const text = await page.locator('.slide, main, body').first().innerText();
    expect(text).toContain('桜の樹の下には');
    await context.setOffline(true);
    await page.reload();
    await expect(page.locator('footer.end')).toBeAttached();
    expect(await page.locator('body').innerText()).toContain('屍体');
    await context.setOffline(false);
  });

  test('未訪問の作品は、オフラインでも壊れずにエラーを出す（全作品を取得していない）', async ({ page, context }) => {
    await page.goto('/');
    await ready(page);
    const keys = await page.evaluate(async () => {
      const c = await caches.open('sereal-works');
      return (await c.keys()).length;
    });
    expect(keys).toBeLessThan(10);
    await context.setOffline(true);
    const status = await page.evaluate(() => fetch('/data/v1/works/aozora-1409.json').then((r) => r.status).catch(() => 'offline'));
    expect(status).toBe('offline');
    await context.setOffline(false);
  });

  test('/api/* はキャッシュされない', async ({ page }) => {
    await page.goto('/');
    await ready(page);
    const r = await page.evaluate(async () => {
      await fetch('/api/health');
      for (const k of await caches.keys()) if (await (await caches.open(k)).match('/api/health')) return true;
      return false;
    });
    expect(r).toBe(false);
  });

  test('保存した作品の取得依頼で全文がキャッシュされる', async ({ page, context }) => {
    await page.goto('/');
    await ready(page);
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      reg!.active!.postMessage({ type: 'cache-works', ids: ['aozora-1409'] });
    });
    await expect
      .poll(() => page.evaluate(async () => !!(await (await caches.open('sereal-works')).match('/data/v1/works/aozora-1409.json'))))
      .toBe(true);
    await context.setOffline(true);
    const st = await page.evaluate(() => fetch('/data/v1/works/aozora-1409.json').then((r) => r.status));
    expect(st).toBe(200);
    await context.setOffline(false);
  });

  test('HTML はネットワーク優先：オンラインなら最新、旧版キャッシュは更新時に削除される', async ({ page, baseURL }) => {
    // 手前に置いた小さなサーバーで「新しいビルドの配信」を再現する（同じ origin 上で SW が更新される）
    let next = false;
    const srv = createServer(async (req, res) => {
      const up = await fetch(new URL(req.url ?? '/', baseURL));
      let body = Buffer.from(await up.arrayBuffer());
      if (next && req.url === '/sw.js') body = Buffer.from(body.toString().replace(/const VERSION = '[^']+'/, "const VERSION = 'next-build'"));
      if (next && req.url === '/about') body = Buffer.from(body.toString().replace(/<title>[^<]*<\/title>/, '<title>FRESH</title>'));
      res.writeHead(up.status, { 'content-type': up.headers.get('content-type') ?? 'text/plain', 'cache-control': up.headers.get('cache-control') ?? 'no-cache' });
      res.end(body);
    });
    await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r));
    const origin = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    try {
      await page.goto(`${origin}/`);
      await ready(page);
      const before = (await cacheKeys(page)).filter((k) => k.startsWith('sereal-shell-'));
      expect(before).toHaveLength(1);
      await page.evaluate(() => caches.open('sereal-shell-old-stale'));

      next = true; // 新しいビルドが公開された
      await page.evaluate(async () => {
        const reg = (await navigator.serviceWorker.getRegistration())!;
        await reg.update();
      });
      await expect.poll(async () => await cacheKeys(page)).toContain('sereal-shell-next-build');
      await expect.poll(async () => await cacheKeys(page)).not.toContain(before[0]);
      const after = await cacheKeys(page);
      expect(after).not.toContain('sereal-shell-old-stale');
      expect(after).toContain('sereal-works');

      // キャッシュに古い /about があっても、オンラインなら必ずネットワークの最新を返す
      await page.evaluate(async () => (await caches.open('sereal-shell-next-build')).put(location.origin + '/about', new Response('<title>OLD</title>')));
      const nav = await page.goto(`${origin}/about`);
      expect(await nav!.text()).toContain('<title>FRESH</title>');
    } finally {
      srv.close();
    }
  });
});
