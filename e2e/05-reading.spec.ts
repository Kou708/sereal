import { expect, test } from '@playwright/test';
import { shot, waitFeed, watchErrors, scrollPage } from './helpers';

const openReader = async (page: import('@playwright/test').Page, id: string) => {
  await page.goto(`/read/${id}`);
  await expect(page.locator(`article[data-work="${id}"] footer.end`)).toBeAttached();
};

test.describe('05 集中読書', () => {
  test('下へ読むとバーが隠れ、上へ戻す・余白タップ・フォーカスで再表示。進捗0→100%', async ({ page }, info) => {
    const errors = watchErrors(page);
    await openReader(page, 'aozora-43017');
    const top = page.locator('.bar.top');
    const bottom = page.locator('.bar.bottom');
    await expect(page.getByTestId('pct')).toHaveText('0%');
    await expect(page.getByTestId('remain')).toHaveText(/残り約\d+分/);
    await page.mouse.move(195, 420);
    for (let i = 0; i < 6; i++) {
      await scrollPage(page, 120);
      await page.waitForTimeout(60);
    }
    await expect(top).toHaveClass(/hidden/);
    await expect(bottom).toHaveClass(/hidden/);
    await page.waitForTimeout(400);
    await shot(page, info, '05-focus');
    // 上部の細い進捗線は残る
    await expect(page.locator('.topline')).toBeAttached();
    // 少し上へ戻すと再表示
    for (let i = 0; i < 3; i++) {
      await scrollPage(page, -30);
      await page.waitForTimeout(60);
    }
    await expect(top).not.toHaveClass(/hidden/);
    // もう一度隠してから余白タップ
    for (let i = 0; i < 4; i++) {
      await scrollPage(page, 120);
      await page.waitForTimeout(60);
    }
    await expect(top).toHaveClass(/hidden/);
    await page.mouse.click(8, 420);
    await expect(top).not.toHaveClass(/hidden/);
    // 文字選択では反応しない
    for (let i = 0; i < 4; i++) {
      await scrollPage(page, 120);
      await page.waitForTimeout(60);
    }
    await expect(top).toHaveClass(/hidden/);
    // ドラッグで文字を選択しても再表示しない
    // 画面中央付近の本文行を左から右へドラッグ
    const y0 = await page.evaluate(() => {
      for (const p of document.querySelectorAll('article .text p')) {
        const r = p.getBoundingClientRect();
        if (r.top > 250 && r.top < 500) return r.top + 20;
      }
      return 400;
    });
    await page.mouse.move(60, y0);
    await page.mouse.down();
    await page.mouse.move(300, y0, { steps: 8 });
    await page.mouse.up();
    expect(await page.evaluate(() => getSelection()!.toString().length)).toBeGreaterThan(0);
    await expect(top).toHaveClass(/hidden/);
    // キーボードフォーカスで再表示
    await page.evaluate(() => getSelection()!.removeAllRanges());
    await page.keyboard.press('Tab');
    await expect(top).not.toHaveClass(/hidden/);
    // 末尾で100%、残り時間は消える
    await page.keyboard.press('End');
    await page.waitForTimeout(800);
    await expect(page.getByTestId('pct')).toHaveText('100%');
    await expect(page.getByTestId('remain')).toHaveText('');
    await expect(top).not.toHaveClass(/hidden/);
    await shot(page, info, '05-end');
    // 最後の行がバーで隠れていない
    const ok = await page.evaluate(() => {
      const ps = document.querySelectorAll('article .text [data-pid]');
      const last = ps[ps.length - 1].getBoundingClientRect();
      const bar = document.querySelector('.bar.bottom')!.getBoundingClientRect();
      return last.bottom <= bar.top || last.bottom < 0;
    });
    expect(ok).toBe(true);
    expect(errors).toEqual([]);
  });

  test('最初の行は上部バーで隠れない', async ({ page }) => {
    await openReader(page, 'aozora-43017');
    const r = await page.evaluate(() => ({ title: document.querySelector('article .work-title')!.getBoundingClientRect().top, bar: document.querySelector('.bar.top')!.getBoundingClientRect().bottom }));
    expect(r.title).toBeGreaterThanOrEqual(r.bar);
  });

  test('章のない作品では目次を出さない。章のある作品では実在する章だけを目次に出す', async ({ page }) => {
    await openReader(page, 'aozora-43017');
    await expect(page.getByRole('button', { name: '目次' })).toHaveCount(0);
    await openReader(page, 'aozora-799');
    await page.getByRole('button', { name: '目次' }).click();
    const dialog = page.getByRole('dialog', { name: '目次' });
    await expect(dialog.getByRole('button', { name: '第一夜' })).toBeVisible();
    await expect(dialog.getByRole('listitem')).toHaveCount(10);
    await dialog.getByRole('button', { name: '第三夜' }).click();
    await expect(dialog).toHaveCount(0);
    await page.waitForTimeout(400);
    await expect(page.locator('.bar.top .t2')).toHaveText('第三夜');
  });

  test('末尾から「次の作品」で次の冒頭へ', async ({ page }) => {
    await page.goto('/');
    await waitFeed(page);
    const order = await page.evaluate(() => JSON.parse(sessionStorage.getItem('sereal:v1:session')!).order as string[]);
    await page.getByRole('button', { name: '続きを読む' }).click();
    await expect(page.locator('footer.end')).toBeAttached();
    await page.keyboard.press('End');
    await page.getByRole('button', { name: '次の作品' }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => page.evaluate(() => (document.querySelector('.slide[data-work]:not([aria-hidden])') as HTMLElement)?.dataset.work)).toBe(order[1]);
  });
  test('長い作品で100%と表示されるのは最後の段落まで見えたときだけ', async ({ page }) => {
    await page.goto('/read/aozora-799');
    await expect(page.locator('footer.end')).toBeAttached();
    const pct = page.getByTestId('pct');
    for (let i = 0; i < 600 && (await pct.textContent()) !== '100%'; i++) {
      await scrollPage(page, 700);
      await page.waitForTimeout(60);
      if ((await pct.textContent()) === '100%') break;
    }
    await expect(pct).toHaveText('100%');
    const r = await page.evaluate(() => {
      const ps = document.querySelectorAll('article .text p');
      const last = ps[ps.length - 1].getBoundingClientRect();
      const bar = document.querySelector('.bar.bottom')!.getBoundingClientRect();
      return { lastBottom: last.bottom, limit: Math.min(bar.top, innerHeight) };
    });
    expect(r.lastBottom).toBeLessThanOrEqual(r.limit + 1);
  });
});
