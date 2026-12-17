import { expect, test, type Page } from '@playwright/test';
import { currentId, expectCurrent, sessionOrder, waitFeed, scrollPage } from './helpers';

/** 読書画面で、上部バー下端より下にある最初の段落ID */
const firstVisiblePara = (page: Page) =>
  page.evaluate(() => {
    for (const p of document.querySelectorAll('article .text [data-pid]')) {
      if (p.getBoundingClientRect().bottom > 90) return p.getAttribute('data-pid');
    }
    return null;
  });

async function readSome(page: Page, px: number) {
  await page.mouse.move(195, 420);
  for (let i = 0; i < px / 200; i++) {
    await scrollPage(page, 200);
    await page.waitForTimeout(40);
  }
  await page.waitForTimeout(600);
}

test.describe('06 位置の復元', () => {
  test('戻るボタンとブラウザバックで元の作品・順序・位置に戻る', async ({ page }) => {
    await page.goto('/');
    await waitFeed(page);
    const order = await sessionOrder(page);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expectCurrent(page, order[2]);
    await page.getByRole('button', { name: '続きを読む' }).click();
    await expect(page).toHaveURL(new RegExp(`/read/${order[2]}$`));
    await page.getByRole('button', { name: '戻る' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expectCurrent(page, order[2]);
    expect(await sessionOrder(page)).toEqual(order);
    await page.getByRole('button', { name: '続きを読む' }).click();
    await expect(page).toHaveURL(new RegExp(`/read/${order[2]}$`));
    await page.goBack();
    await expect(page).toHaveURL(/\/$/);
    await expectCurrent(page, order[2]);
    // 進むで読書画面へ
    await page.goForward();
    await expect(page.locator(`article[data-work="${order[2]}"]`)).toBeVisible();
  });

  test('再読み込みしても読んでいた段落を維持する', async ({ page }) => {
    await page.goto('/read/aozora-1409');
    await expect(page.locator('footer.end')).toBeAttached();
    await readSome(page, 3000);
    const before = await firstVisiblePara(page);
    await page.reload();
    await expect(page.locator('footer.end')).toBeAttached();
    await page.waitForTimeout(500);
    expect(await firstVisiblePara(page)).toBe(before);
  });

  test('直リンクは冒頭から読め、アプリ内の戻るでその作品のフィードへ', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/read/aozora-424');
    await expect(page.locator('article .work-title')).toHaveText('檸檬');
    expect(await page.evaluate(() => scrollY)).toBe(0);
    await expect(page).toHaveTitle('檸檬 — 梶井基次郎｜SEREAL');
    await page.getByRole('button', { name: '戻る' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expectCurrent(page, 'aozora-424');
    await expect(page).toHaveTitle('SEREAL');
    await ctx.close();
  });

  test('途中まで読んだ作品を開き直すと「続きから」「最初から」を選べる', async ({ page }) => {
    await page.goto('/read/aozora-1409');
    await expect(page.locator('footer.end')).toBeAttached();
    await readSome(page, 4000);
    const at = await firstVisiblePara(page);
    // 新しいタブで開き直す（同じ端末）
    const p2 = await page.context().newPage();
    await p2.goto('/read/aozora-1409');
    const prompt = p2.getByRole('dialog', { name: '読書位置' });
    await expect(prompt).toBeVisible();
    await prompt.getByRole('button', { name: '続きから' }).click();
    // 全文の到着と位置の復元が終わるまで待つ（判定の幅は前後1段落のまま）
    const target = Number(at!.slice(1));
    await expect.poll(async () => Math.abs(Number((await firstVisiblePara(p2))!.slice(1)) - target), { timeout: 10000 }).toBeLessThanOrEqual(1);
    const p3 = await page.context().newPage();
    await p3.goto('/read/aozora-1409');
    await p3.getByRole('dialog', { name: '読書位置' }).getByRole('button', { name: '最初から' }).click();
    expect(await p3.evaluate(() => scrollY)).toBe(0);
  });

  test('全文の到着前に「続きから」を押しても、到着後に読んでいた段落へ移る', async ({ page }) => {
    await page.goto('/read/aozora-1409');
    await expect(page.locator('footer.end')).toBeAttached();
    await readSome(page, 4000);
    const target = Number((await firstVisiblePara(page))!.slice(1));
    const p2 = await page.context().newPage();
    await p2.route('**/data/v1/works/aozora-1409.json', async (r) => {
      await new Promise((res) => setTimeout(res, 1500));
      await r.continue();
    });
    await p2.goto('/read/aozora-1409');
    const prompt = p2.getByRole('dialog', { name: '読書位置' });
    await prompt.getByRole('button', { name: '続きから' }).click();
    expect(await p2.locator('footer.end').count()).toBe(0); // まだ全文は届いていない
    await expect(p2.locator('footer.end')).toBeAttached();
    await expect.poll(async () => Math.abs(Number((await firstVisiblePara(p2))!.slice(1)) - target), { timeout: 10000 }).toBeLessThanOrEqual(1);
    await p2.waitForTimeout(800);
    expect(Math.abs(Number((await firstVisiblePara(p2))!.slice(1)) - target)).toBeLessThanOrEqual(1);
  });

  test('読書中の回転・文字設定の変更で同じ箇所を見失わない', async ({ page }) => {
    await page.goto('/read/aozora-1409');
    await expect(page.locator('footer.end')).toBeAttached();
    await readSome(page, 3000);
    const before = Number((await firstVisiblePara(page))!.slice(1));
    await page.setViewportSize({ width: 844, height: 390 });
    await page.waitForTimeout(700);
    const afterRotate = Number((await firstVisiblePara(page))!.slice(1));
    expect(Math.abs(afterRotate - before)).toBeLessThanOrEqual(1);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(700);
    const back = Number((await firstVisiblePara(page))!.slice(1));
    expect(Math.abs(back - before)).toBeLessThanOrEqual(1);
    await page.mouse.click(8, 400); // 余白タップでバーを出す
    await page.getByRole('button', { name: '文字設定' }).click();
    await page.getByRole('button', { name: '文字を大きく' }).click();
    await page.getByRole('button', { name: '文字を大きく' }).click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(600);
    const afterFont = Number((await firstVisiblePara(page))!.slice(1));
    expect(Math.abs(afterFont - before)).toBeLessThanOrEqual(1);
  });

  test('再訪（新しいセッション）でもすぐに読め、前回見た作品は後ろに回る', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.goto('/');
    await waitFeed(page);
    const first = await currentId(page);
    await page.waitForTimeout(2300); // 2秒以上表示 → 履歴
    await page.close();
    const again = await ctx.newPage();
    await again.goto('/');
    await waitFeed(again);
    expect(await currentId(again)).not.toBe(first);
    await ctx.close();
  });
});
