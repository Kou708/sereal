import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { apiPost, currentId, POSTS_BASE, shot, testLogin, touchSwipe, uniqueHandle, waitFeed, watchErrors } from './helpers';

/** 投稿・アカウント・フォローの試験。D1 を他の試験と分けたサーバー（POSTS_BASE）で行う */
test.use({ baseURL: POSTS_BASE });

async function axe(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const r = await new AxeBuilder({ page: page as never }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return r.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

/**
 * 同じ試験サーバーで並行して動く別の試験（退会など）が消した作品は、おすすめの先読みで 404 になることがある。
 * その作品の全文の先読みだけは、この試験の誤りとして数えない
 */
const otherTestsPosts = (url: string, status: number) => status === 404 && /^\/api\/posts\/p-[a-z0-9]{12}\/work$/.test(new URL(url).pathname);

const tab = (page: Page, name: string) => page.getByRole('tab', { name });
const selectedTab = (page: Page) => page.locator('[role="tab"][aria-selected="true"]').textContent();

/** おすすめの並びを下へ送って、指定の作品を表示する */
async function scrollTo(page: Page, id: string) {
  for (let i = 0; i < 40 && (await currentId(page)) !== id; i++) {
    const before = await currentId(page);
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => currentId(page)).not.toBe(before);
  }
  expect(await currentId(page)).toBe(id);
}

test.describe('v4 タイムラインのタブ', () => {
  test('近代文学・おすすめ・フォロー中を、タップ・左右キー・タブの矢印キーで切り替えられる。既定はおすすめ', async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await waitFeed(page);
    await expect(page.getByRole('tablist', { name: 'タイムライン' })).toBeVisible();
    await expect(page.getByRole('tab')).toHaveText(['近代文学', 'おすすめ', 'フォロー中']);
    expect(await selectedTab(page)).toBe('おすすめ');
    await shot(page, info, 'v4-tabs-recommended');

    await tab(page, '近代文学').click();
    expect(await selectedTab(page)).toBe('近代文学');
    await waitFeed(page);
    // 近代文学には収録作品だけが並ぶ
    const ids = await page.locator('.slide[data-work]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.work!));
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => id.startsWith('aozora-'))).toBe(true);

    // 表示中の作品から左右キーで隣のタブへ
    await page.locator('#timeline-panel').focus();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => selectedTab(page)).toBe('おすすめ');
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => selectedTab(page)).toBe('フォロー中');
    // 端ではそれ以上進まない
    await page.keyboard.press('ArrowRight');
    await page.waitForTimeout(300);
    expect(await selectedTab(page)).toBe('フォロー中');

    // タブにフォーカスがあるときは矢印キー・Home・End（WAI-ARIA のタブの操作）
    await tab(page, 'フォロー中').focus();
    await page.keyboard.press('Home');
    await expect.poll(() => selectedTab(page)).toBe('近代文学');
    await expect(tab(page, '近代文学')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect.poll(() => selectedTab(page)).toBe('おすすめ');
    expect(errors).toEqual([]);
  });

  test('左右のスワイプでタブを切り替え、タブごとに読んでいた位置を覚えている @chromium-only', async ({ page, browserName }, info) => {
    test.skip(browserName !== 'chromium', 'タッチ入力（CDP）は Chromium だけで送れる');
    await page.goto('/');
    await waitFeed(page);
    // おすすめで2作品進める
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect.poll(() => page.evaluate(() => JSON.parse(sessionStorage.getItem('sereal:v1:session') ?? '{}').idxs?.recommended)).toBe(2);
    const rec = await currentId(page);
    // 右から左へ払う → 右隣（フォロー中）
    await touchSwipe(page, 0, { dx: -170, steps: 8 });
    await expect.poll(() => selectedTab(page)).toBe('フォロー中');
    await shot(page, info, 'v4-swipe-following');
    // 左から右へ2回 → おすすめ → 近代文学
    await touchSwipe(page, 0, { dx: 170, steps: 8 });
    await expect.poll(() => selectedTab(page)).toBe('おすすめ');
    await expect.poll(() => currentId(page)).toBe(rec);
    await touchSwipe(page, 0, { dx: 170, steps: 8 });
    await expect.poll(() => selectedTab(page)).toBe('近代文学');
    // 縦のスワイプは作品送りのまま（タブは変わらない）
    const before = await currentId(page);
    await touchSwipe(page, -320);
    await expect.poll(() => currentId(page)).not.toBe(before);
    expect(await selectedTab(page)).toBe('近代文学');
    // 再読み込みしても同じタブ・同じ位置
    const now = await currentId(page);
    await page.reload();
    await waitFeed(page);
    expect(await selectedTab(page)).toBe('近代文学');
    expect(await currentId(page)).toBe(now);
  });

  for (const s of [
    { w: 320, h: 568 },
    { w: 390, h: 844 },
    { w: 844, h: 390 },
    { w: 1440, h: 900 },
  ]) {
    test(`${s.w}x${s.h}: タブと題名・上部の操作が重ならず、横にはみ出さない`, async ({ page }, info) => {
      await page.setViewportSize({ width: s.w, height: s.h });
      await page.goto('/');
      await waitFeed(page);
      const r = await page.evaluate(() => {
        const box = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
        const tabs = box('.tl-tabs');
        const pill = box('.feed-top .pill');
        const acc = box('.tl-account');
        const title = (document.querySelector('.slide[data-work]:not([aria-hidden]) .work-title') as HTMLElement).getBoundingClientRect();
        const overlap = (a: DOMRect, b: DOMRect) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
        return {
          titleUnderTabs: title.top >= tabs.bottom || !overlap(title, tabs),
          titleUnderPill: !overlap(title, pill),
          tabsPill: !overlap(tabs, pill),
          tabsAcc: !overlap(tabs, acc),
          inside: [...document.querySelectorAll('.feed-top .btn, .tl-tab')].every((b) => b.getBoundingClientRect().right <= innerWidth + 0.5 && b.getBoundingClientRect().left >= -0.5),
          // 見た目は36px以上、触れる範囲（::before）は44px以上
          tall: [...document.querySelectorAll('.tl-tab')].every((b) => {
            const r = b.getBoundingClientRect();
            const hit = (y: number) => document.elementFromPoint(r.left + r.width / 2, y)?.closest('.tl-tab') === b;
            return r.height >= 36 && hit(r.top + r.height / 2 - 22 + 1) && hit(r.top + r.height / 2 + 22 - 1);
          }),
        };
      });
      await shot(page, info, `v4-tabs-${s.w}x${s.h}`);
      expect(r).toEqual({ titleUnderTabs: true, titleUnderPill: true, tabsPill: true, tabsAcc: true, inside: true, tall: true });
    });
  }

  test('フォロー中: ログインしていなければ案内を出し、おすすめへ戻れる', async ({ page }) => {
    await page.goto('/');
    await waitFeed(page);
    await tab(page, 'フォロー中').click();
    await expect(page.getByText('フォローした書き手の新しい作品が、ここに並びます。')).toBeVisible();
    await expect(page.getByRole('button', { name: '続きを読む' })).toBeDisabled();
    expect(await axe(page)).toEqual([]);
    await page.getByRole('button', { name: 'おすすめを読む' }).click();
    await expect.poll(() => selectedTab(page)).toBe('おすすめ');
  });
});

test.describe('v4 投稿・フォロー・通報', () => {
  test('招待コードでアカウントを作り、作品を書いて公開し、おすすめに並ぶ', async ({ page }, info) => {
    // 入力の誤り（422）は画面で知らせる想定の応答
    const errors = watchErrors(page, (url, status) => (/\/api\/(signup|posts)$/.test(new URL(url).pathname) && status === 422) || otherTestsPosts(url, status));
    const handle = uniqueHandle('w');
    const { code } = await testLogin(page, { handle, signup: false });
    await page.goto('/welcome');
    await expect(page.getByRole('heading', { name: 'アカウントの作成' })).toBeFocused();
    // 入力が足りないと送らない
    await page.getByRole('button', { name: 'アカウントを作成' }).click();
    await expect(page.getByText('招待コードを入力してください')).toBeVisible();
    await expect(page.getByText('利用規約とプライバシーポリシーへの同意が必要です')).toBeVisible();
    // 間違った招待コード
    await page.getByLabel('招待コード').fill('WRONG-CODE');
    await page.getByLabel(/ユーザー名/).fill(handle);
    await page.getByLabel(/表示名/).fill('夜野しずく');
    await page.getByLabel(/利用規約とプライバシーポリシーを読み、同意します/).check();
    await page.getByRole('button', { name: 'アカウントを作成' }).click();
    await expect(page.getByText('招待コードが正しくないか、使用済みです')).toBeVisible();
    await page.getByLabel('招待コード').fill(code.toLowerCase());
    expect(await axe(page)).toEqual([]);
    await page.getByRole('button', { name: 'アカウントを作成' }).click();
    await expect(page).toHaveURL(/\/me$/);
    await expect(page.getByText(`夜野しずく（@${handle}）`)).toBeVisible();
    await expect(page).toHaveTitle('アカウント｜SEREAL');

    // 書く
    await page.getByRole('button', { name: '作品を書く' }).click();
    await expect(page).toHaveTitle('作品を書く｜SEREAL');
    const title = `改札の雨 ${handle.slice(-4)}`;
    await page.getByLabel(/題名/).fill(title);
    await page.getByPlaceholder('本文').fill('雨の匂いがした。\n駅の｜改札《かいさつ》を抜けると、町はもう夜の色をしていた。\n\n傘を持たずに出てきたことを、少しだけ後悔する。');
    await expect(page.getByText(/^\d+字 · 掌編/)).toBeVisible();
    // 権利の確認をしないと公開できない
    await page.getByRole('radio', { name: 'AIを補助的に使用（推敲・校正など）' }).check();
    await page.getByRole('button', { name: '公開する' }).click();
    await expect(page.getByText('権利についての確認が必要です')).toBeVisible();
    // プレビュー（ルビが組まれる）
    await page.getByRole('tab', { name: '読む（プレビュー）' }).click();
    await expect(page.locator('.write-preview ruby')).toHaveText('改札かいさつ');
    await shot(page, info, 'v4-write-preview');
    await page.getByRole('tab', { name: '書く' }).click();
    expect(await axe(page)).toEqual([]);
    await page.getByLabel(/自分で書いた作品で/).check();
    await page.getByRole('button', { name: '公開する' }).click();

    // 公開すると読書画面へ。題名・書き手・AIの申告・作品情報
    await expect(page).toHaveURL(/\/read\/p-[a-z0-9]{12}$/);
    const id = page.url().split('/').pop()!;
    await expect(page.locator('article h1')).toHaveText(title);
    await expect(page).toHaveTitle(`${title} — 夜野しずく｜SEREAL`);
    await expect(page.locator('article .ai-note')).toHaveText('AIを補助的に使用（投稿者の申告）');
    await expect(page.locator('article .text ruby')).toHaveText('改札かいさつ');
    await page.locator('details.source summary').click();
    await expect(page.locator('details.source')).toContainText('AIを補助的に使用（推敲・校正など）（投稿者の申告）');
    await expect(page.locator('details.source')).toContainText('著作権は投稿者にあります');
    await shot(page, info, 'v4-reader-post');
    expect(await axe(page)).toEqual([]);

    // 再読み込みしてもおすすめに並ぶ
    await page.goto('/');
    await waitFeed(page);
    await expect(page.locator(`.slide[data-work="${id}"]`)).toBeAttached();
    await scrollTo(page, id);
    const slide = page.locator(`.slide[data-work="${id}"]`);
    await expect(slide.locator('.work-title')).toHaveText(title);
    await expect(slide.locator('.post-kind')).toHaveText('掌編');
    // 書き手のページへのボタン（収録作品ではコメント）
    await expect(page.getByRole('link', { name: '夜野しずくさんのページ' })).toBeVisible();
    await shot(page, info, 'v4-feed-post');
    expect(await axe(page)).toEqual([]);

    // 直す
    await page.goto(`/write/${id}`);
    await expect(page.getByLabel(/題名/)).toHaveValue(title);
    await page.getByLabel(/題名/).fill(`${title}（改）`);
    await page.getByLabel(/自分で書いた作品で/).check();
    await page.getByRole('button', { name: '直して公開する' }).click();
    await expect(page.locator('article h1')).toHaveText(`${title}（改）`);
    expect(errors).toEqual([]);
  });

  test('ログインしていないと書けない。投稿の API もログインを求める', async ({ page }) => {
    await page.goto('/write');
    await expect(page.getByText('作品を投稿するには、ログインと招待コードが必要です')).toBeVisible();
    const r = await page.request.post('/api/posts', { data: { title: 't', body: 'x'.repeat(30), aiUse: 'none', rightsConfirmed: true }, headers: { origin: POSTS_BASE } });
    expect(r.status()).toBe(401);
    await page.goto('/me');
    await expect(page.getByText('作品の投稿と書き手のフォローには、ログインと招待コードが必要です')).toBeVisible();
    // この試験サーバーには Google の設定が無いので、ログインは準備中と表示する（架空のボタンを出さない）
    await expect(page.getByText('ログイン機能は準備中です')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Googleでログイン' })).toHaveCount(0);
  });

  test('書き手をフォローすると、フォロー中のタブにその人の作品が並ぶ', async ({ browser, page }, info) => {
    // 書き手は別のブラウザ文脈で用意する
    const ctx = await browser.newContext({ baseURL: POSTS_BASE });
    const a = await ctx.newPage();
    const { handle } = await testLogin(a, { name: '朝霧' });
    const title = `朝の作品 ${handle.slice(-4)}`;
    const id = await apiPost(a, title);
    await ctx.close();

    await testLogin(page, { name: '読む人' });
    await page.goto(`/users/${handle}`);
    await expect(page).toHaveTitle(`朝霧（@${handle}）｜SEREAL`);
    await expect(page.getByRole('heading', { name: '朝霧' })).toBeVisible();
    await expect(page.getByRole('link', { name: new RegExp(title) })).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await page.getByRole('button', { name: 'フォローする' }).click();
    await expect(page.getByRole('button', { name: 'フォロー中' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByText('フォロワー 1')).toBeVisible();
    await shot(page, info, 'v4-user-followed');

    await page.goto('/');
    await waitFeed(page);
    await tab(page, 'フォロー中').click();
    await expect(page.locator('.slide[data-work]')).toHaveCount(1);
    await expect.poll(() => currentId(page)).toBe(id);
    await waitFeed(page);
    await page.getByRole('button', { name: '続きを読む' }).click();
    await expect(page.locator('article h1')).toHaveText(title);
    // 戻るとフォロー中のタブのまま
    await page.getByRole('button', { name: '戻る' }).click();
    await expect.poll(() => selectedTab(page)).toBe('フォロー中');
  });

  test('誰でも通報でき、作品・書き手を「表示しない」にできる（この端末だけ）', async ({ browser, page }, info) => {
    const ctx = await browser.newContext({ baseURL: POSTS_BASE });
    const a = await ctx.newPage();
    const { handle } = await testLogin(a, { name: '霧島' });
    const id = await apiPost(a, `通報される作品 ${handle.slice(-4)}`);
    const id2 = await apiPost(a, `もう一つの作品 ${handle.slice(-4)}`);
    await ctx.close();

    const errors = watchErrors(page, otherTestsPosts);
    await page.goto('/');
    await waitFeed(page);
    await scrollTo(page, id);
    await page.locator(`.slide[data-work="${id}"]`).getByRole('button', { name: 'この作品について（通報・表示しない）' }).click();
    const dialog = page.getByRole('dialog', { name: 'この作品について' });
    await expect(dialog).toBeVisible();
    expect(await axe(page)).toEqual([]);
    // 理由を選ばないと送れない
    await dialog.getByRole('button', { name: '通報する' }).click();
    await expect(dialog.getByText('通報の理由を選んでください')).toBeVisible();
    await dialog.getByRole('radio', { name: '他人の作品の無断転載・盗用' }).check();
    await dialog.getByRole('textbox').fill('元の作品の題名');
    await dialog.getByRole('button', { name: '通報する' }).click();
    await expect(dialog.getByText('通報を受け付けました')).toBeVisible();
    await shot(page, info, 'v4-report');
    // この作品を表示しない → おすすめから消える
    await dialog.getByRole('button', { name: 'この作品を表示しない' }).click();
    await expect(dialog.getByRole('button', { name: 'この作品を表示する' })).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('Escape');
    await expect(page.locator(`.slide[data-work="${id}"]`)).toHaveCount(0);
    await expect(page.locator(`.slide[data-work="${id2}"]`)).toHaveCount(1);
    // 書き手ごと表示しない（書き手のページから）
    await page.goto(`/users/${handle}`);
    await page.getByRole('button', { name: '作品を表示しない' }).click();
    await expect(page.getByText('この書き手の作品を表示しない設定にしています')).toBeVisible();
    await page.goto('/');
    await waitFeed(page);
    await expect(page.locator(`.slide[data-work="${id2}"]`)).toHaveCount(0);
    // サーバーには送っていない（端末に保存）
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem('sereal:hidden') ?? '{}'))).toEqual({ posts: [id], users: [handle] });
    expect(errors).toEqual([]);
  });

  test('退会するとアカウントと作品が消え、作品のURLは見つからなくなる', async ({ page }) => {
    const { handle } = await testLogin(page, { name: '退会する人' });
    const id = await apiPost(page, `消える作品 ${handle.slice(-4)}`);
    await page.goto('/me');
    await page.getByRole('button', { name: '退会する' }).click();
    await expect(page.getByRole('alertdialog')).toContainText('元に戻せません');
    await page.getByRole('button', { name: '退会してすべて削除する' }).click();
    await expect(page.locator('.toast')).toContainText('退会しました');
    const r = await page.request.get(`/read/${id}`);
    expect(r.status()).toBe(404);
    expect((await page.request.get(`/api/users/${handle}`)).status()).toBe(404);
  });
});
