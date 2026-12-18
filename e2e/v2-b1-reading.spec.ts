import { expect, test, type Page } from '@playwright/test';
import { currentId, scrollPage, shot, waitFeed, waitScrollIdle, watchErrors } from './helpers';

const FIXTURE = new URL('./fixtures/v2-b1-comments.json', import.meta.url).pathname;
const WORK = 'aozora-427';

/** 一覧の先頭が WORK になるよう直リンクで開いてから発見画面へ戻る（コメントのフィクスチャがある作品） */
async function feedAt(page: Page, id = WORK) {
  await page.goto(`/read/${id}`);
  await expect(page.locator(`article[data-work="${id}"]`)).toBeVisible();
  await page.getByRole('button', { name: '戻る' }).click();
  await waitFeed(page);
  await expect.poll(() => currentId(page)).toBe(id);
}

async function readToEnd(page: Page) {
  await expect(page.locator('footer.end')).toBeAttached();
  await page.mouse.move(195, 400);
  for (let i = 0; i < 60; i++) {
    await scrollPage(page, 1500);
    if ((await page.getByTestId('pct').textContent()) === '100%') break;
  }
  await expect(page.getByTestId('pct')).toHaveText('100%');
  // ホイールの滑らかスクロールが止まってから末尾のボタンを押す
  await waitScrollIdle(page);
}

test.describe('v2-B1 ファーストビュー', () => {
  test('著者行に円形の肖像（無ければモノグラム）と作家ページへのリンク。1行目の位置と8行以上は保つ', async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await waitFeed(page);
    await shot(page, info, 'v2-b1-firstview');
    const slide = page.locator('.slide[data-work]:not([aria-hidden])');
    const mark = slide.locator('.work-meta .mark');
    await expect(mark).toBeVisible();
    const box = (await mark.boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(26);
    expect(box.width).toBeLessThanOrEqual(32);
    // 肖像が無ければ明朝1字のモノグラム（著者名の1文字目）
    const author = (await slide.locator('.by-name').textContent())!;
    if (await slide.locator('.mark.mono').count()) await expect(slide.locator('.mark.mono')).toHaveText([...author][0]);
    const link = slide.locator('a.by');
    await expect(link).toHaveAttribute('href', /^\/authors\/aozora-person-/);
    expect(Number(await slide.locator('.clip').getAttribute('data-lines'))).toBeGreaterThanOrEqual(8);
    const top = await slide
      .locator('.text p')
      .first()
      .evaluate((p) => p.getBoundingClientRect().top);
    expect(top / 844).toBeGreaterThan(0.17);
    expect(top / 844).toBeLessThan(0.25);
    // 非表示の作品の著者リンクはタブ順に入らない
    expect(await page.locator('.slide[aria-hidden] a.by[tabindex="-1"]').count()).toBe(await page.locator('.slide[aria-hidden] a.by').count());
    // 著者名をタップすると作家ページへ
    await link.click();
    await expect(page).toHaveURL(/\/authors\/aozora-person-/);
    await page.goBack();
    await waitFeed(page);
    expect(errors.filter((e) => !/authors\.json/.test(e))).toEqual([]);
  });

  test('発見画面の右上から「さがす」へ', async ({ page }) => {
    await page.goto('/');
    await waitFeed(page);
    await page.getByRole('link', { name: 'さがす' }).click();
    await expect(page).toHaveURL(/\/works$/);
  });

  test('320×568 でも下部操作が窮屈にならない（主操作が最も広く、すべて44px以上、重なりなし）', async ({ page }, info) => {
    await page.setViewportSize({ width: 320, height: 568 });
    await page.goto('/');
    await waitFeed(page);
    await shot(page, info, 'v2-b1-bottom-320');
    const r = await page.evaluate(() => {
      const q = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const main = document.querySelector('.feed-bottom .btn.main') as HTMLElement;
      return {
        save: q('.feed-bottom .btn.solo'),
        main: q('.feed-bottom .btn.main'),
        mainFits: main.scrollWidth <= main.clientWidth + 1,
        cm: q('.feed-bottom .comments-btn'),
        stack: q('.feed-bottom .stack'),
        stackBtn: q('.feed-bottom .stack .btn'),
        vw: innerWidth,
      };
    });
    expect(r.cm.width).toBeGreaterThanOrEqual(44);
    expect(r.cm.height).toBeGreaterThanOrEqual(44);
    expect(r.stackBtn.width).toBeGreaterThanOrEqual(40);
    expect(r.main.width).toBeGreaterThan(r.cm.width * 1.8);
    expect(r.mainFits).toBe(true);
    expect(r.save.right).toBeLessThanOrEqual(r.main.left);
    expect(r.main.right).toBeLessThanOrEqual(r.cm.left);
    expect(r.cm.right).toBeLessThanOrEqual(r.stack.left);
    expect(r.stack.right).toBeLessThanOrEqual(r.vw);
  });
});

test.describe('v2-B1 読了した人のコメント（デモ）', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/data/v1/comments-demo.json', (r) => r.fulfill({ path: FIXTURE, contentType: 'application/json' }));
  });

  test('未読では書き出しのコメントだけ。先の展開は件数と開く位置だけ。読了後もネタバレは1件ずつ開く。自分のコメントは端末内', async ({ page }, info) => {
    const errors = watchErrors(page);
    await feedAt(page);
    // 初回表示ではコメントを取りにいかない
    let fetched = false;
    page.on('request', (r) => {
      if (r.url().includes('comments-demo.json')) fetched = true;
    });
    await page.waitForTimeout(500);
    expect(fetched).toBe(false);
    await page.getByRole('button', { name: '読了した人のコメント' }).click();
    const sheet = page.getByRole('dialog', { name: '読了した人のコメント' });
    await expect(sheet).toContainText('デモ用にAIで作成したサンプルコメントです。実在の読者の投稿でも、原著者の文章でもありません。');
    await expect(sheet.locator('[data-comment="t1"]')).toContainText('書き出しの印象');
    await shot(page, info, 'v2-b1-comments-unread');
    // 未読部分に触れる本文は DOM にも出さない
    for (const t of ['中盤に触れる', '結末に触れる。', '読後の感想']) await expect(sheet).not.toContainText(t);
    await expect(sheet.locator('.comment-locked')).toContainText('ここまで読むと開きます（約50%）');
    await expect(sheet.locator('.comment-locked')).toContainText('読み終えると開きます');
    await expect(sheet.locator('.comment-locked')).toContainText('2件');
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('button', { name: '読了した人のコメント' })).toBeFocused();

    // 読了後: 結末に触れないものは表示、spoiler はぼかして1件ずつ
    await page.getByRole('button', { name: '続きを読む' }).click();
    await readToEnd(page);
    await page.getByRole('button', { name: '読了した人のコメント' }).click();
    await expect(sheet.locator('[data-comment="t2"]')).toContainText('中盤に触れる');
    await expect(sheet.locator('[data-comment="t4"]')).toContainText('読後の感想');
    await expect(sheet.locator('[data-comment="t3"]')).not.toContainText('結末に触れる。');
    await sheet.locator('[data-comment="t3"]').getByRole('button', { name: 'ネタバレを表示' }).click();
    await expect(sheet.locator('[data-comment="t3"]')).toContainText('テスト用コメント：結末に触れる。');
    await expect(sheet.locator('.comment-locked')).toHaveCount(0);

    // 自分のコメント（端末内のみ）
    await sheet.getByLabel(/自分のコメント/).fill('自分用の感想メモ');
    await sheet.getByRole('button', { name: '残す' }).click();
    const mine = sheet.locator('.comment.mine');
    await expect(mine).toContainText('あなた（この端末のみ）');
    await expect(mine).toContainText('自分用の感想メモ');
    await shot(page, info, 'v2-b1-comments-finished');
    await mine.getByRole('button', { name: '自分のコメントを削除' }).click();
    await expect(sheet.locator('.comment.mine')).toHaveCount(0);
    expect(errors.filter((e) => !/authors\.json/.test(e))).toEqual([]);
  });
});

test.describe('v2-B1 一文を残す・読了後の末尾・紙の色', () => {
  test('文字を選ぶと「一文を残す」。保存した一文は下線で示され、再読み込み後も残る', async ({ page }, info) => {
    await page.goto(`/read/${WORK}`);
    await expect(page.locator('footer.end')).toBeAttached();
    const select = () =>
      page.evaluate(() => {
        const p = document.querySelectorAll('article .text p')[1];
        const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
        const t = w.nextNode() as Text;
        const r = document.createRange();
        r.setStart(t, 1);
        r.setEnd(t, 16);
        const s = getSelection()!;
        s.removeAllRanges();
        s.addRange(r);
      });
    await select();
    const btn = page.getByRole('button', { name: '一文を残す' });
    await expect(btn).toBeVisible();
    await shot(page, info, 'v2-b1-quote-select');
    await btn.click();
    await expect(page.getByRole('button', { name: '残しました' })).toBeVisible();
    const saved = await page.evaluate(async () => {
      const req = indexedDB.open('sereal:v1');
      const db: IDBDatabase = await new Promise((ok) => (req.onsuccess = () => ok(req.result)));
      const g = db.transaction('kv').objectStore('kv').get('sereal:v1:highlights');
      return new Promise<{ workId: string; blockId: string; start: number; end: number; text: string }[]>((ok) => (g.onsuccess = () => ok(g.result)));
    });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ workId: WORK, blockId: 'p2', start: 1, end: 16, text: 'これは信じていいことなんだよ。' });
    await page.reload();
    await expect(page.locator('footer.end')).toBeAttached();
    const size = await page.evaluate(() => (CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get('sereal-quote')?.size ?? 0);
    expect(size).toBe(1);
    // 同じ箇所を選ぶと外せる
    await select();
    await page.getByRole('button', { name: '残した一文を外す' }).click();
    await expect.poll(() => page.evaluate(() => (CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get('sereal-quote')?.size ?? 0)).toBe(0);
  });

  test('読了後の末尾に「この書き出しに近い作品」3件と「同じ作家の作品」。開いて戻れる', async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto(`/read/${WORK}`);
    await readToEnd(page);
    const near = page.getByTestId('near');
    await expect(near.locator('li')).toHaveCount(3);
    await expect(page.getByTestId('same-author').locator('li').first()).toContainText('梶井基次郎');
    await near.scrollIntoViewIfNeeded();
    await shot(page, info, 'v2-b1-reader-end');
    const first = near.locator('a').first();
    const href = (await first.getAttribute('href'))!;
    await first.click();
    await expect(page).toHaveURL(new RegExp(`${href}$`));
    await expect(page.locator(`article[data-work="${href.split('/').pop()}"]`)).toBeVisible();
    expect(await page.evaluate(() => scrollY)).toBeLessThan(5);
    await page.getByRole('button', { name: '戻る' }).click();
    await expect(page).toHaveURL(new RegExp(`/read/${WORK}$`));
    await expect(page.locator(`article[data-work="${WORK}"]`)).toBeVisible();
    expect(errors.filter((e) => !/authors\.json/.test(e))).toEqual([]);
  });

  test('紙の色（白・生成り・夜）: 即時反映・再読み込み後も維持・本文のコントラスト4.5:1以上', async ({ page }, info) => {
    await page.goto('/');
    await waitFeed(page);
    const contrast = () =>
      page.evaluate(() => {
        const rgb = (s: string) =>
          s
            .match(/[\d.]+/g)!
            .slice(0, 3)
            .map(Number);
        const lum = (c: number[]) => {
          const [r, g, b] = c.map((v) => {
            const x = v / 255;
            return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
          });
          return 0.2126 * r + 0.7152 * g + 0.0722 * b;
        };
        const fg = lum(rgb(getComputedStyle(document.querySelector('.slide[data-work]:not([aria-hidden]) .text')!).color));
        const subEl = document.querySelector('.slide[data-work]:not([aria-hidden]) .work-meta')!;
        const sub = lum(rgb(getComputedStyle(subEl).color));
        const bg = lum(rgb(getComputedStyle(document.body).backgroundColor));
        const ratio = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        return { body: ratio(fg, bg), sub: ratio(sub, bg), theme: document.documentElement.dataset.theme ?? 'white' };
      });
    for (const [label, theme] of [
      ['夜', 'night'],
      ['生成り', 'kinari'],
      ['白', 'white'],
    ] as const) {
      await page.getByRole('button', { name: '文字設定' }).click();
      await page.getByRole('radio', { name: label }).click();
      await expect(page.getByRole('radio', { name: label })).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('Escape');
      const c = await contrast();
      expect(c.theme).toBe(theme);
      expect(c.body).toBeGreaterThanOrEqual(4.5);
      expect(c.sub).toBeGreaterThanOrEqual(4.5);
      if (theme === 'night') {
        await shot(page, info, 'v2-b1-night');
        await page.reload();
        await waitFeed(page);
        expect((await contrast()).theme).toBe('night');
        await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#17181a');
      }
    }
  });
});
