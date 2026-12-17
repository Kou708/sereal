import { expect, test } from '@playwright/test';
import { writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { currentId, waitFeed, watchErrors } from './helpers';

test.describe('10 エラー・欠落・表示性能', () => {
  test('主要導線で console.error・未処理例外・4xx/5xx・読み込み失敗がない', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await waitFeed(page);
    for (let i = 0; i < 3; i++) {
      const a = await currentId(page);
      await page.getByRole('button', { name: '次へ' }).click();
      await expect.poll(() => currentId(page)).not.toBe(a);
    }
    await page.getByRole('button', { name: '続きを読む' }).click();
    await expect(page.locator('footer.end')).toBeAttached();
    await page.keyboard.press('End');
    await page.waitForTimeout(400);
    await page.goBack();
    await waitFeed(page);
    await page.getByRole('button', { name: '本棚' }).click();
    await expect(page.getByRole('heading', { name: '本棚' })).toBeVisible();
    await page.getByRole('tab', { name: '履歴' }).click();
    await page.waitForTimeout(300);
    expect(errors).toEqual([]);
  });

  test('参照しているアイコン・マニフェスト・OG画像がすべて存在する', async ({ page, request }) => {
    await page.goto('/');
    await waitFeed(page);
    const refs = await page.evaluate(() => [
      ...[...document.querySelectorAll('link[rel~="icon"], link[rel="apple-touch-icon"], link[rel="manifest"]')].map((l) => (l as HTMLLinkElement).href),
      ...[...document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]')].map((m) => new URL((m as HTMLMetaElement).content).pathname),
    ]);
    expect(refs.length).toBeGreaterThanOrEqual(5);
    const manifestHref = refs.find((r) => r.includes('manifest'))!;
    const man = await (await request.get(manifestHref)).json();
    for (const ic of man.icons) refs.push(ic.src);
    for (const r of refs) {
      const res = await request.get(r);
      expect(res.status(), r).toBe(200);
    }
  });

  test('表示性能（ローカル実測: LCP と CLS）@chromium-only', async ({ page }, info) => {
    await page.goto('/');
    await waitFeed(page);
    await page.waitForTimeout(1200);
    const m = await page.evaluate(
      () =>
        new Promise<{ lcp: number; cls: number; fcp: number }>((resolve) => {
          let lcp = 0;
          let cls = 0;
          new PerformanceObserver((l) => l.getEntries().forEach((e) => (lcp = Math.max(lcp, e.startTime)))).observe({ type: 'largest-contentful-paint', buffered: true });
          new PerformanceObserver((l) =>
            l.getEntries().forEach((e) => {
              const s = e as PerformanceEntry & { value: number; hadRecentInput: boolean };
              if (!s.hadRecentInput) cls += s.value;
            }),
          ).observe({ type: 'layout-shift', buffered: true });
          const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0;
          setTimeout(() => resolve({ lcp, cls, fcp }), 300);
        }),
    );
    const record = { kind: 'ローカル実測（wrangler dev、回線制限なし、Chromium headless、390×844）', ...m, at: new Date().toISOString() };
    await info.attach('perf', { body: JSON.stringify(record, null, 2), contentType: 'application/json' });
    if (process.env.EVIDENCE_DIR) {
      mkdirSync(process.env.EVIDENCE_DIR, { recursive: true });
      writeFileSync(join(process.env.EVIDENCE_DIR, 'perf-local.json'), JSON.stringify(record, null, 2));
    }
    expect(m.lcp).toBeGreaterThan(0);
    expect(m.lcp).toBeLessThan(2500);
    expect(m.cls).toBeLessThan(0.1);
  });
});
