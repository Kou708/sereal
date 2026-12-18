import { expect, test, type Page } from '@playwright/test';
import { shot, waitFeed, watchErrors } from './helpers';

/** ページ内の肖像画像がすべて読み込めていて（幅>0）、丸型の枠に収まっているか */
async function checkPortraits(page: Page) {
  const imgs = page.locator('img[src*="/portraits/"]');
  const n = await imgs.count();
  for (let i = 0; i < n; i++) {
    const img = imgs.nth(i);
    if (!(await img.isVisible())) continue;
    // loading="lazy" なので画面に入れてから確かめる
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);
    const r = await img.evaluate((el: HTMLImageElement) => {
      const cs = getComputedStyle(el);
      const host = el.closest('.avatar, .mark, [class*="avatar"]') as HTMLElement | null;
      const hs = host ? getComputedStyle(host) : cs;
      const b = el.getBoundingClientRect();
      return { w: b.width, h: b.height, radius: Math.max(parseFloat(cs.borderTopLeftRadius) || 0, parseFloat(hs.borderTopLeftRadius) || 0), clip: hs.overflow };
    });
    expect(Math.abs(r.w - r.h)).toBeLessThanOrEqual(1);
    expect(r.w).toBeGreaterThan(0);
    // 丸型: 半径が一辺の半分以上（50%）
    expect(r.radius).toBeGreaterThanOrEqual(r.w / 2 - 1);
  }
  return n;
}

test.describe('v3 著者アイコン', () => {
  test('発見画面・さがす・作家ページで肖像が欠けずに読み込まれ、丸型を保つ。肖像の無い著者は頭文字', async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await waitFeed(page);
    await checkPortraits(page);
    await page.goto('/works');
    await page.waitForLoadState('networkidle');
    expect(await checkPortraits(page)).toBeGreaterThan(0);
    await shot(page, info, 'v3-portraits-works');
    // 頭文字の仮アイコン（新美南吉）
    await page.goto('/authors/aozora-person-000121');
    await expect(page.getByRole('heading', { level: 1, name: '新美南吉' })).toBeVisible();
    await expect(page.locator('main img[src*="/portraits/"]')).toHaveCount(0);
    await expect(page.locator('main')).toContainText('権利を確認できる画像がないため、名前の頭文字を表示しています');
    await shot(page, info, 'v3-portraits-monogram');
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);
  });

  test('作家ページに肖像の出典URL・掲載資料・著作権・ライセンス・商用利用・SEREALによる加工・権利確認日', async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto('/authors/aozora-person-000148');
    await expect(page.getByRole('heading', { level: 1, name: '夏目漱石' })).toBeVisible();
    expect(await checkPortraits(page)).toBeGreaterThan(0);
    const d = page.locator('details.pg-portrait-info');
    await d.locator('summary').click();
    await expect(d.getByRole('link', { name: 'https://www.ndl.go.jp/portrait/datas/307' })).toHaveAttribute('href', 'https://www.ndl.go.jp/portrait/datas/307');
    await expect(d.locator('summary')).toContainText('肖像の出典：国立国会図書館「近代日本人の肖像」');
    for (const t of ['原典URL', '著作権', '保護期間満了', 'ライセンス', '商用利用', '可', 'SEREALによる加工', '切り出し', '権利確認日']) {
      await expect(d).toContainText(t);
    }
    await expect(d.getByRole('link', { name: '利用条件' })).toHaveAttribute('href', 'https://www.ndl.go.jp/portrait/about');
    await shot(page, info, 'v3-portraits-author');
    await page.waitForLoadState('networkidle');
    expect(errors).toEqual([]);
  });

  test('肖像ファイルはすべて自サービスから 200 で返る', async ({ request }) => {
    const au = (await (await request.get('/data/v1/authors.json')).json()) as { authors: { name: string; portrait: { src: string } | null }[] };
    for (const a of au.authors.filter((x) => x.portrait)) {
      for (const src of [a.portrait!.src, a.portrait!.src.replace('.webp', '@2x.webp')]) {
        const r = await request.get(src);
        expect(r.status(), `${a.name} ${src}`).toBe(200);
        expect(r.headers()['content-type'], src).toContain('image/webp');
      }
    }
  });
});
