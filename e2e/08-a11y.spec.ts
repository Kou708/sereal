import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import { currentId, shot, waitFeed, watchErrors } from './helpers';

async function axe(page: import('@playwright/test').Page) {
  // フェードインなどの演出が終わった、利用者が読む状態で検査する
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const r = await new AxeBuilder({ page: page as never }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return r.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

test.describe('08 組版・アクセシビリティ', () => {
  test('axe: 発見・読書・設定・本棚で重大な違反ゼロ', async ({ page }, info) => {
    await page.goto('/');
    await waitFeed(page);
    expect(await axe(page)).toEqual([]);
    await page.getByRole('button', { name: '文字設定' }).click();
    await expect(page.getByRole('dialog', { name: '文字設定' })).toBeVisible();
    await shot(page, info, '08-settings');
    expect(await axe(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: '続きを読む' }).click();
    await expect(page.locator('footer.end')).toBeAttached();
    expect(await axe(page)).toEqual([]);
    await page.goto('/shelf');
    await expect(page.getByRole('heading', { name: '本棚' })).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });

  test('キーボードだけで主要導線を完走（送り→続きを読む→設定→戻る→本棚）', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await waitFeed(page);
    const first = await currentId(page);
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => currentId(page)).not.toBe(first);
    const id = await currentId(page);
    // Tab で「続きを読む」へ
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      const name = await page.evaluate(() => document.activeElement?.textContent ?? '');
      if (name.includes('続きを読む')) break;
    }
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/read/${id}$`));
    // 読書画面: 文字設定を開いてEscで閉じるとボタンにフォーカスが戻る
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      if ((await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === '文字設定') break;
    }
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: '文字設定' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Enter'); // 最初のボタン（文字を小さく）
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('文字設定');
    // 戻る
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Shift+Tab');
      if ((await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))) === '戻る') break;
    }
    expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label'))).toBe('戻る');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/$/);
    expect(errors).toEqual([]);
  });

  test('設定シート: 即時反映、外側タップで閉じる、初期値に戻す', async ({ page }) => {
    await page.goto('/');
    await waitFeed(page);
    const fs = () => page.evaluate(() => getComputedStyle(document.querySelector('.slide[data-work]:not([aria-hidden]) .text')!).fontSize);
    expect(await fs()).toBe('20px');
    await page.getByRole('button', { name: '文字設定' }).click();
    await page.getByRole('button', { name: '文字を大きく' }).click();
    expect(await fs()).toBe('22px');
    await page.getByRole('radio', { name: 'ゴシック' }).click();
    expect(await page.evaluate(() => getComputedStyle(document.querySelector('.slide[data-work]:not([aria-hidden]) .text')!).fontFamily)).toContain('sans');
    await page.getByRole('radio', { name: '広い' }).click();
    await page.getByTestId('backdrop').click({ position: { x: 20, y: 20 } });
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: '文字設定' }).click();
    await page.getByRole('button', { name: '初期値に戻す' }).click();
    expect(await fs()).toBe('20px');
    await page.getByRole('button', { name: '閉じる', exact: true }).first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('極端な拡大と狭い端末: 文字と操作を切らず、通常スクロール＋明示的な作品送りに切り替える', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/');
    await waitFeed(page);
    await page.getByRole('button', { name: '文字設定' }).click();
    for (let i = 0; i < 8; i++) {
      const b = page.getByRole('button', { name: '文字を大きく' });
      if (await b.isDisabled()) break;
      await b.click();
    }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
    await shot(page, info, '08-zoom');
    const r = await page.evaluate(() => ({
      overflowX: document.documentElement.scrollWidth > innerWidth + 1,
      free: document.querySelector('.feed')!.classList.contains('free'),
      lines: Number((document.querySelector('.slide[data-work]:not([aria-hidden]) .clip') as HTMLElement).dataset.lines ?? 0),
      buttons: [...document.querySelectorAll('.feed-bottom .btn')].every((b) => {
        const r = b.getBoundingClientRect();
        return r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && r.height >= 44;
      }),
    }));
    expect(r.overflowX).toBe(false);
    // 数行しか入らなければ通常スクロールへ。入る場合も最低3行は読める
    expect(r.free || r.lines >= 3).toBe(true);
    expect(r.buttons).toBe(true);
    const before = await currentId(page);
    await page.getByRole('button', { name: '次へ' }).click();
    await expect.poll(() => currentId(page)).not.toBe(before);
  });

  test('ブラウザの200%拡大相当（CSS px 195幅）でも横溢れしない', async ({ page }, info) => {
    await page.setViewportSize({ width: 195, height: 422 });
    await page.goto('/');
    await expect(page.locator('.slide[data-work]').first()).toBeAttached();
    await page.waitForTimeout(600);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    const ok = await page.evaluate(() => [...document.querySelectorAll('.feed-bottom .btn, .feed-top .btn')].every((b) => b.getBoundingClientRect().right <= innerWidth + 0.5));
    expect(ok).toBe(true);
    await shot(page, info, '08-195');
  });

  test('会話・ルビ・旧字・極端に長い段落・長い題名を組める', async ({ page }) => {
    // 会話とルビ（やまなし）
    await page.goto('/read/aozora-46605');
    await expect(page.locator('article .text')).toContainText('『クラムボンはわらったよ。』');
    expect(await page.locator('article .text ruby').count()).toBeGreaterThan(0);
    // 外字を置き換えた字と長い段落（山月記）
    await page.goto('/read/aozora-624');
    await expect(page.locator('article .text')).toContainText('虢略');
    await expect(page.locator('footer.end')).toBeAttached(); // 全文の到着を待つ
    const longest = await page.evaluate(() => Math.max(...[...document.querySelectorAll('article .text p')].map((p) => p.textContent!.length)));
    expect(longest).toBeGreaterThan(1000);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    // 長い題名（データを差し替えて組版だけ確認）
    await page.route('**/data/v1/index.json', async (r) => {
      const res = await r.fetch();
      const j = await res.json();
      j.works[0].title = 'とても長い題名の作品がここに入った場合の折り返しと余白の確認のための題名';
      await r.fulfill({ response: res, json: j });
    });
    await page.goto('/');
    await waitFeed(page);
    const t = await page.evaluate(() => {
      const el = document.querySelector('.slide[data-work]:not([aria-hidden]) .work-title')!;
      const clip = document.querySelector('.slide[data-work]:not([aria-hidden]) .clip') as HTMLElement;
      return { overflow: el.scrollWidth > el.clientWidth + 1, lines: Number(clip.dataset.lines) };
    });
    expect(t.overflow).toBe(false);
    expect(t.lines).toBeGreaterThanOrEqual(5);
  });

  test('動きを減らす設定ではアニメーションを止める', async ({ browser }) => {
    const ctx = await browser.newContext({ reducedMotion: 'reduce', viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    await page.route('**/data/v1/index.json', async (r) => {
      await new Promise((res) => setTimeout(res, 1500));
      await r.continue();
    });
    await page.goto('/');
    const anim = await page.locator('.skel-line').first().evaluate((el) => getComputedStyle(el).animationName);
    expect(anim).toBe('none');
    await waitFeed(page);
    const before = await currentId(page);
    await page.getByRole('button', { name: '続きを読む' }).click();
    await expect(page).toHaveURL(new RegExp(`/read/${before}$`));
    await ctx.close();
  });
});
