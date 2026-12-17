import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { shot } from './helpers';

type Mode = 'share-ok' | 'share-cancel' | 'copy-ok' | 'copy-fail';

async function stub(page: Page, mode: Mode) {
  await page.addInitScript((m: Mode) => {
    const w = window as unknown as { __shared?: unknown; __copied?: string };
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value:
        m === 'share-ok'
          ? async (d: unknown) => void (w.__shared = d)
          : m === 'share-cancel'
            ? async () => {
                throw new DOMException('cancel', 'AbortError');
              }
            : undefined,
    });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (t: string) => {
          if (m === 'copy-fail') throw new DOMException('denied', 'NotAllowedError');
          w.__copied = t;
        },
      },
    });
  }, mode);
}

async function openEnd(page: Page, id: string) {
  await page.goto(`/read/${id}`);
  await expect(page.locator('footer.end')).toBeAttached();
  await page.keyboard.press('End');
}

const firstLine = (request: APIRequestContext, id: string) =>
  request.get(`/data/v1/works/${id}.json`).then(async (r) => {
    const w = await r.json();
    const p = w.blocks.find((b: { k: string }) => b.k === 'p');
    return p.c.map((x: { k: string; s?: string; b?: string; c?: { s?: string; b?: string }[] }) => x.s ?? x.b ?? (x.c ?? []).map((y) => y.s ?? y.b ?? '').join('')).join('');
  });

test.describe('12 共有', () => {
  for (const id of ['aozora-43017', 'aozora-624']) {
    test(`コピーしたリンクを新しい環境で開くと同じ作品の一行目から読める（${id}）`, async ({ page, browser, request }, info) => {
      await stub(page, 'copy-ok');
      await openEnd(page, id);
      await page.getByRole('button', { name: '共有' }).click();
      await expect(page.getByRole('status').filter({ hasText: 'リンクをコピーしました' })).toBeVisible();
      const url = await page.evaluate(() => (window as unknown as { __copied: string }).__copied);
      expect(url).toMatch(new RegExp(`/read/${id}$`));
      const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const p2 = await ctx.newPage();
      await p2.goto(url);
      const title = await page.locator('article .work-title').textContent();
      await expect(p2.locator('article .work-title')).toHaveText(title!);
      const first = (await firstLine(request, id)).trim();
      const shown = (await p2.locator('article .body p').first().evaluate((el) => {
        const c = el.cloneNode(true) as HTMLElement;
        c.querySelectorAll('rt, rp').forEach((r) => r.remove());
        return c.textContent ?? '';
      })).trim();
      expect(shown).toBe(first);
      // 一行目が画面内に見えている
      const top = await p2.locator('article .body p').first().evaluate((el) => el.getBoundingClientRect().top);
      expect(top).toBeGreaterThan(0);
      expect(top).toBeLessThan(844);
      if (id === 'aozora-624') await shot(p2, info, '12-shared-open');
      await ctx.close();
    });
  }

  test('端末の共有が使えるときは作品の固定URLと題名を渡す', async ({ page }) => {
    await stub(page, 'share-ok');
    await openEnd(page, 'aozora-127');
    await page.getByRole('button', { name: '共有' }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __shared?: { url: string; title: string } }).__shared)).toMatchObject({ title: '羅生門 — 芥川龍之介', url: expect.stringMatching(/\/read\/aozora-127$/) });
  });

  test('共有をキャンセルしても何も出さない', async ({ page }) => {
    await stub(page, 'share-cancel');
    await openEnd(page, 'aozora-127');
    await page.getByRole('button', { name: '共有' }).click();
    await page.waitForTimeout(400);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.locator('.toast')).toHaveCount(0);
  });

  test('コピーに失敗したら手動コピー用のシートを出す', async ({ page }, info) => {
    await stub(page, 'copy-fail');
    await openEnd(page, 'aozora-127');
    const btn = page.getByRole('button', { name: '共有' });
    await btn.click();
    const dlg = page.getByRole('dialog', { name: 'リンクをコピー' });
    await expect(dlg).toBeVisible();
    const input = dlg.getByRole('textbox', { name: '作品のリンク' });
    await expect(input).toHaveValue(/\/read\/aozora-127$/);
    await expect(input).toBeFocused();
    await shot(page, info, '12-manual-copy');
    await page.keyboard.press('Escape');
    await expect(dlg).toHaveCount(0);
    await expect(btn).toBeFocused();
  });

  test('共有プレビュー: 生HTMLのメタと 1200×630 のOG画像', async ({ request }) => {
    const html = await (await request.get('/read/aozora-127')).text();
    const meta = (p: string) => html.match(new RegExp(`<meta (?:property|name)="${p}" content="([^"]*)"`))?.[1];
    expect(html).toMatch(/<title>羅生門 — 芥川龍之介｜SEREAL<\/title>/);
    expect(meta('og:title')).toBe('羅生門 — 芥川龍之介');
    expect(meta('og:type')).toBe('article');
    expect(meta('og:url')).toMatch(/\/read\/aozora-127$/);
    expect(meta('og:description')!.length).toBeGreaterThan(20);
    expect(meta('twitter:card')).toBe('summary_large_image');
    const img = meta('og:image')!;
    expect(img).toMatch(/^https:\/\/.+\/og\/aozora-127\.png$/);
    const res = await request.get(new URL(img).pathname);
    expect(res.status()).toBe(200);
    expect(res.headers()['content-type']).toBe('image/png');
    const b = await res.body();
    expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([1200, 630]);
    const top = await (await request.get('/')).text();
    expect(top).toMatch(/<meta property="og:image" content="https:\/\/[^"]+\/og\/default\.png"/);
  });
});
