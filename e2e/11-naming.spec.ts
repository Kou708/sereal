import { expect, test } from '@playwright/test';
import { waitFeed } from './helpers';

const visibleText = (page: import('@playwright/test').Page) => page.evaluate(() => document.body.innerText);

test.describe('11 名称', () => {
  test('発見画面と読書画面の本文域にはブランド名を出さず、タブ名に出す', async ({ page }) => {
    await page.goto('/');
    await waitFeed(page);
    await expect(page).toHaveTitle('SEREAL');
    expect(await visibleText(page)).not.toMatch(/SEREAL/i);
    await page.getByRole('button', { name: '続きを読む' }).click();
    await expect(page.locator('footer.end')).toBeAttached();
    const t = await page.locator('article .work-title').textContent();
    await expect(page).toHaveTitle(new RegExp(`^${t} — .+｜SEREAL$`));
    expect(await visibleText(page)).not.toMatch(/SEREAL/i);
  });

  test('本棚にはワードマークが1つだけ。旧名・他プロジェクト名が画面とHTMLにない', async ({ page, request }) => {
    await page.goto('/shelf');
    await expect(page.locator('.wordmark')).toHaveText('SEREAL');
    expect((await visibleText(page)).match(/SEREAL/g)?.length).toBe(1);
    for (const path of ['/', '/shelf', '/read/aozora-127', '/manifest.webmanifest']) {
      const body = await (await request.get(path)).text();
      expect(body, path).not.toMatch(/u60|bloom|vite \+ react|react app|untitled|my-app/i);
      if (path !== '/manifest.webmanifest') expect(body).toContain('SEREAL');
    }
  });
});
