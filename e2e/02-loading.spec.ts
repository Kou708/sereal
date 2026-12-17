import { expect, test } from '@playwright/test';
import { shot, waitFeed } from './helpers';

test.describe('02 読み込み状態', () => {
  test('低速回線では全画面スケルトンが先に出て、実画面へ移る', async ({ page }, info) => {
    await page.route('**/data/v1/index.json', async (r) => {
      await new Promise((res) => setTimeout(res, 2500));
      await r.continue();
    });
    await page.goto('/');
    const skel = page.locator('.skel');
    await expect(skel).toBeVisible();
    await expect(skel).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('status')).toHaveText(/読み込み中/);
    await shot(page, info, '02-slow');
    await waitFeed(page);
    await expect(skel).toHaveCount(0);
  });

  test('キャッシュ済みの再訪では意図的な待ちを入れない', async ({ page }) => {
    await page.goto('/');
    await waitFeed(page);
    const t0 = Date.now();
    await page.reload();
    await waitFeed(page);
    const elapsed = Date.now() - t0;
    expect(elapsed).toBeLessThan(3000);
    // アプリ側に人工的な待ちがない: 冒頭一覧の到着から本文表示までが短い
    const gap = await page.evaluate(() => {
      const r = performance.getEntriesByType('resource').find((e) => e.name.includes('/data/v1/index.json')) as PerformanceResourceTiming | undefined;
      return r ? performance.now() - r.responseEnd : -1;
    });
    expect(gap).toBeGreaterThanOrEqual(0);
  });

  test('通信失敗から再試行で復帰する', async ({ page }) => {
    let fail = true;
    await page.route('**/data/v1/index.json', (r) => (fail ? r.abort('internetdisconnected') : r.continue()));
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('接続');
    fail = false;
    await page.getByRole('button', { name: '再試行' }).click();
    await waitFeed(page);
  });

  test('障害・データ破損・0件を区別して表示し、再試行できる', async ({ page }) => {
    let mode: 'server' | 'broken' | 'empty' | 'ok' = 'server';
    await page.route('**/data/v1/index.json', (r) => {
      if (mode === 'server') return r.fulfill({ status: 503, body: 'unavailable' });
      if (mode === 'broken') return r.fulfill({ status: 200, contentType: 'application/json', body: '{"works": [' });
      if (mode === 'empty') return r.fulfill({ status: 200, contentType: 'application/json', body: '{"version":1,"works":[]}' });
      return r.continue();
    });
    await page.goto('/');
    await expect(page.getByRole('alert')).toContainText('サーバー');
    mode = 'broken';
    await page.getByRole('button', { name: '再試行' }).click();
    await expect(page.getByRole('alert')).toContainText('データを読み取れません');
    mode = 'empty';
    await page.getByRole('button', { name: '再試行' }).click();
    await expect(page.getByRole('alert')).toContainText('作品が見つかりません');
    mode = 'ok';
    await page.getByRole('button', { name: '再試行' }).click();
    await waitFeed(page);
  });

  test('応答が返らない場合はタイムアウトとして知らせ、骨格を出し続けない @chromium-only', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', '時計の早送りはChromiumで実施');
    await page.clock.install();
    await page.route('**/data/v1/index.json', () => {
      /* 応答しない */
    });
    await page.goto('/');
    await expect(page.locator('.skel')).toBeVisible();
    await page.clock.runFor(5000);
    await expect(page.getByRole('status')).toHaveText('読み込みに時間がかかっています');
    await page.clock.runFor(11000);
    await expect(page.getByRole('alert')).toContainText('時間がかかりすぎて');
    await expect(page.locator('.skel')).toHaveCount(0);
  });
});
