import { expect, test } from '@playwright/test';
import { currentId, expectCurrent, sessionOrder, shot, touchSwipe, waitFeed, watchErrors } from './helpers';

test.describe('03 作品送り', () => {
  test('タッチ: 上→上→下で A→B→C→B、短いドラッグ・戻し・斜め・長押しで送らない @chromium-only', async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', 'CDPのタッチ入力はChromiumのみ');
    const errors = watchErrors(page);
    await page.goto('/');
    await waitFeed(page);
    const order = await sessionOrder(page);
    const [A, B, C] = order;
    await expectCurrent(page, A);
    await touchSwipe(page, -320);
    await expectCurrent(page, B);
    await shot(page, info, '03-next');
    await touchSwipe(page, -320);
    await expectCurrent(page, C);
    await touchSwipe(page, 320);
    await expectCurrent(page, B);
    // ゆっくり短いドラッグはキャンセル
    await touchSwipe(page, -40, { steps: 20, dt: 30 });
    await page.waitForTimeout(800);
    await expectCurrent(page, B);
    // 斜め操作
    await touchSwipe(page, -100, { steps: 10, dx: 160 });
    await page.waitForTimeout(800);
    await expectCurrent(page, B);
    // 長押し（動かさない）
    await touchSwipe(page, 0, { hold: 900, steps: 1 });
    await page.waitForTimeout(500);
    await expectCurrent(page, B);
    // 本文タップで送らない
    await page.locator('.slide[data-work]:not([aria-hidden]) .text').tap();
    await page.waitForTimeout(600);
    await expectCurrent(page, B);
    expect(errors).toEqual([]);
  });

  test('マウスホイール: 1ノッチずつ間をおいて回すと1作品ずつ進む', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, locale: 'ja-JP' });
    const page = await ctx.newPage();
    await page.goto('/');
    await waitFeed(page);
    const order = await sessionOrder(page);
    await page.mouse.move(640, 400);
    for (let k = 1; k <= 3; k++) {
      await page.mouse.wheel(0, 100);
      await expectCurrent(page, order[k]);
      await page.waitForTimeout(450);
    }
    await ctx.close();
  });

  test('ホイール: 1ジェスチャー1作品、慣性ホイールで飛び越さない', async ({ browser }) => {
    // ホイールはPCの入力。モバイル端末設定（WebKit の iPhone 等）では発生しないため、PC相当の環境で確かめる
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false, locale: 'ja-JP' });
    const page = await ctx.newPage();
    const errors = watchErrors(page);
    await page.goto('/');
    await waitFeed(page);
    const order = await sessionOrder(page);
    await page.mouse.move(640, 400);
    // 慣性付きのトラックパッド操作を模した減衰する連続ホイール
    for (let i = 0; i < 40; i++) {
      await page.mouse.wheel(0, Math.max(2, 60 * Math.pow(0.9, i)));
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(900);
    await expectCurrent(page, order[1]);
    // 少し間をおいて逆方向
    await page.waitForTimeout(300);
    for (let i = 0; i < 25; i++) {
      await page.mouse.wheel(0, -Math.max(2, 50 * Math.pow(0.88, i)));
      await page.waitForTimeout(16);
    }
    await page.waitForTimeout(900);
    await expectCurrent(page, order[0]);
    expect(errors).toEqual([]);
    await ctx.close();
  });

  test('キー・ボタン: 上下キー、連続20回の送りで飛び越し・二重送りなし、戻った作品が一致', async ({ page }) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await waitFeed(page);
    const order = await sessionOrder(page);
    // 最初の状態: 前へは無効
    await expect(page.getByRole('button', { name: '前へ' })).toHaveAttribute('aria-disabled', 'true');
    await page.keyboard.press('ArrowDown');
    await expectCurrent(page, order[1]);
    await page.keyboard.press('ArrowUp');
    await expectCurrent(page, order[0]);
    const next = page.getByRole('button', { name: '次へ' });
    const seen: string[] = [];
    for (let i = 1; i <= 20; i++) {
      await next.click();
      await expectCurrent(page, order[i]);
      seen.push((await currentId(page))!);
    }
    expect(seen).toEqual(order.slice(1, 21));
    // 戻る（前へボタン）
    for (let i = 19; i >= 0; i--) {
      await page.getByRole('button', { name: '前へ' }).click();
      await expectCurrent(page, order[i]);
    }
    // 並びはセッション内で固定
    expect(await sessionOrder(page)).toEqual(order);
    // 再読み込みしても同じ並び・同じ位置
    await page.keyboard.press('ArrowDown');
    await expectCurrent(page, order[1]);
    await page.reload();
    await waitFeed(page);
    await expectCurrent(page, order[1]);
    expect(await sessionOrder(page)).toEqual(order);
    expect(errors).toEqual([]);
  });

  test('送るたびに履歴を積まない', async ({ page }) => {
    await page.goto('/');
    await waitFeed(page);
    const len = await page.evaluate(() => history.length);
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('ArrowDown');
      await page.waitForTimeout(500);
    }
    expect(await page.evaluate(() => history.length)).toBe(len);
  });
});
