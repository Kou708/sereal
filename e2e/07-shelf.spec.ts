import { expect, test } from '@playwright/test';
import { currentId, expectCurrent, sessionOrder, shot, waitFeed } from './helpers';

test.describe('07 本棚', () => {
  test('保存→再起動→本棚→再開→解除。空状態', async ({ browser }, info) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
    let page = await ctx.newPage();
    await page.goto('/shelf');
    await expect(page).toHaveTitle('本棚｜SEREAL');
    await expect(page.getByText('保存した作品はありません')).toBeVisible();
    await expect(page.locator('.wordmark')).toHaveText('SEREAL');
    await page.goto('/');
    await waitFeed(page);
    const id = (await currentId(page))!;
    const title = await page.locator('.slide[data-work]:not([aria-hidden]) .work-title').textContent();
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await expect(page.getByRole('button', { name: '保存を解除' })).toHaveAttribute('aria-pressed', 'true');
    await page.waitForTimeout(300);
    await page.close();
    page = await ctx.newPage(); // 再起動
    await page.goto('/');
    await waitFeed(page);
    await page.getByRole('button', { name: '本棚' }).click();
    await expect(page).toHaveURL(/\/shelf$/);
    const item = page.locator('.item', { hasText: title! });
    await expect(item).toBeVisible();
    await shot(page, info, '07-shelf');
    await item.locator('a').click();
    await expect(page).toHaveURL(new RegExp(`/read/${id}$`));
    await expect(page.locator('article .work-title')).toHaveText(title!);
    await page.goBack();
    await expect(page).toHaveURL(/\/shelf$/);
    await item.getByRole('button', { name: /保存を解除/ }).click();
    await expect(page.getByText('保存した作品はありません')).toBeVisible();
    await ctx.close();
  });

  test('履歴: 2秒以上表示した作品が残り、冒頭の一文で検索でき、履歴削除で保存は消えない', async ({ page }) => {
    await page.goto('/');
    await waitFeed(page);
    const order = await sessionOrder(page);
    const first = order[0];
    await page.waitForTimeout(2300);
    // 一瞬だけ見た作品は残らない
    await page.keyboard.press('ArrowDown');
    await expectCurrent(page, order[1]);
    const brief = order[1];
    await page.keyboard.press('ArrowDown');
    await expectCurrent(page, order[2]);
    // 保存（明示操作）
    const savedId = order[2];
    await page.getByRole('button', { name: '保存', exact: true }).click();
    const ix = await page.evaluate(async () => (await (await fetch('/data/v1/index.json')).json()).works as { id: string; title: string; head: string }[]);
    const w1 = ix.find((w) => w.id === first)!;
    await page.getByRole('button', { name: '本棚' }).click();
    await page.getByRole('tab', { name: '履歴' }).click();
    await expect(page.locator('.item')).toHaveCount(2);
    await expect(page.locator('.item', { hasText: ix.find((w) => w.id === brief)!.title })).toHaveCount(0);
    // 題名を使わず冒頭の言葉で探す
    const phrase = w1.head.replace(/^[\s\u3000]+/, '').slice(3, 11);
    await page.getByRole('searchbox').fill(phrase);
    await expect(page.locator('.item')).toHaveCount(1);
    await expect(page.locator('.item .it')).toHaveText(w1.title);
    await page.getByRole('searchbox').fill('存在しない言葉ですよ');
    await expect(page.getByText('見つかりませんでした')).toBeVisible();
    await page.getByRole('searchbox').fill('');
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: '履歴をすべて削除' }).click();
    await expect(page.getByText('履歴はありません')).toBeVisible();
    await page.getByRole('tab', { name: '保存' }).click();
    await expect(page.locator('.item')).toHaveCount(1);
    await expect(page.locator('.item .it')).toHaveText(ix.find((w) => w.id === savedId)!.title);
    // 全消去
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: 'すべてのデータを消去' }).click();
    await expect(page.getByText('保存した作品はありません')).toBeVisible();
  });

  test('非表示タブの時間は履歴の表示時間に含めない', async ({ page }) => {
    await page.goto('/');
    await waitFeed(page);
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(2500);
    const n = await page.evaluate(
      () =>
        new Promise<number>((res) => {
          const r = indexedDB.open('sereal:v1');
          r.onsuccess = () => {
            const g = r.result.transaction('kv').objectStore('kv').get('sereal:v1:history');
            g.onsuccess = () => res((g.result ?? []).length);
          };
        }),
    );
    expect(n).toBe(0);
  });

  test('保存できない環境ではメモリに退避し、その旨だけ伝える', async ({ page }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, 'indexedDB', { get: () => undefined });
    });
    await page.goto('/');
    await waitFeed(page);
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await page.getByRole('button', { name: '本棚' }).click();
    await expect(page.getByText('この環境では端末に保存できません')).toBeVisible();
    await expect(page.locator('.item')).toHaveCount(1);
  });
});
