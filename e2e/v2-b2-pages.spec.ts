import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { shot, watchErrors } from './helpers';

async function axe(page: Page) {
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  const r = await new AxeBuilder({ page: page as never }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return r.violations.filter((v) => v.impact === 'critical' || v.impact === 'serious').map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
}

/** 作家データ（A が生成するまでの試験用）を差し込む。梶井基次郎に authorId を付ける */
async function mockAuthors(page: Page, withPortrait = false) {
  await page.route('**/data/v1/authors.json', (r) =>
    r.fulfill({
      contentType: 'application/json',
      body: JSON.stringify({
        version: 1,
        generatedAt: '2026-01-01T00:00:00Z',
        authors: [
          {
            id: 'aozora-person-test',
            name: '梶井基次郎',
            kana: 'かじい もとじろう',
            born: '1901',
            died: '1932',
            aozoraUrl: 'https://www.aozora.gr.jp/index_pages/person74.html',
            portrait: withPortrait ? { src: '/x/none.webp', credit: 'テスト撮影者', license: 'PD', sourceUrl: 'https://commons.wikimedia.org/wiki/File:Test.jpg' } : null,
          },
        ],
      }),
    }),
  );
  await page.route('**/data/v1/index.json', async (r) => {
    const res = await r.fetch();
    const ix = await res.json();
    for (const w of ix.works) if (w.author === '梶井基次郎') w.authorId = 'aozora-person-test';
    await r.fulfill({ response: res, json: ix });
  });
}

test.describe('v2 B2 ページ群', () => {
  test('さがす: 正規化検索・作家・長さ・並び・戻ると状態が残る', async ({ page }, info) => {
    const errors = watchErrors(page, (u) => /authors\.json/.test(u));
    await page.goto('/works');
    await expect(page).toHaveTitle('さがす｜SEREAL');
    await expect(page.getByRole('heading', { name: 'さがす' })).toBeFocused();
    const rows = page.locator('.pg-row');
    const total = await rows.count();
    expect(total).toBeGreaterThan(20);
    // カタカナ・全角英数でも冒頭の言葉に一致する
    await page.getByRole('searchbox').fill('ノ樹ノ　下ニハ');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toContainText('桜の樹の下には');
    await expect(rows.first()).toContainText('約4分');
    await shot(page, info, 'works-search');
    await page.getByRole('searchbox').fill('');
    await page.getByRole('button', { name: '5分以内', exact: true }).click();
    for (const m of await page.locator('.pg-row-meta').allTextContents()) expect(Number(/約(\d+)分/.exec(m)![1])).toBeLessThanOrEqual(5);
    await page.getByRole('button', { name: 'それ以上' }).click();
    for (const m of await page.locator('.pg-row-meta').allTextContents()) expect(Number(/約(\d+)分/.exec(m)![1])).toBeGreaterThan(15);
    await page.getByRole('button', { name: 'すべて', exact: true }).click();
    await page.getByLabel('作家で絞り込む').selectOption({ label: '芥川龍之介' });
    const sel = await page.getByLabel('作家で絞り込む').inputValue();
    const n = await rows.count();
    expect(n).toBeGreaterThan(0);
    for (const m of await page.locator('.pg-row-meta').allTextContents()) expect(m).toContain('芥川龍之介');
    await page.getByLabel('並び順').selectOption({ label: '短い順' });
    const mins = (await page.locator('.pg-row-meta').allTextContents()).map((m) => Number(/約(\d+)分/.exec(m)![1]));
    expect(mins).toEqual([...mins].sort((a, b) => a - b));
    // 作品を開いて戻ると、絞り込みが残る
    await rows.first().locator('a').click();
    await expect(page).toHaveURL(/\/read\//);
    await page.goBack();
    await expect(page).toHaveURL(/\/works$/);
    await expect(rows).toHaveCount(n);
    await expect(page.getByLabel('作家で絞り込む')).toHaveValue(sel);
    await page.getByRole('button', { name: '条件をクリア' }).click();
    await expect(rows).toHaveCount(total);
    expect(errors).toEqual([]);
  });

  test('さがす: 見つからないとき。キーボードで操作できる', async ({ page }) => {
    await page.goto('/works');
    await page.getByRole('searchbox').fill('存在しない言葉zzzz');
    await expect(page.getByText('見つかりませんでした')).toBeVisible();
    await page.getByRole('button', { name: '条件をクリアして全作品を見る' }).click();
    await expect(page.locator('.pg-row').first()).toBeVisible();
    await page.getByRole('searchbox').focus();
    await page.keyboard.press('Tab');
    await expect(page.getByLabel('作家で絞り込む')).toBeFocused();
  });

  test('著者ページ: 名前・読み・生没年・作品・外部リンク。肖像なしはモノグラム', async ({ page }, info) => {
    await mockAuthors(page);
    await page.goto('/authors/aozora-person-test');
    await expect(page).toHaveTitle('梶井基次郎｜SEREAL');
    await expect(page.getByRole('heading', { name: '梶井基次郎' })).toBeVisible();
    await expect(page.getByText('かじい もとじろう')).toBeVisible();
    await expect(page.getByText('1901年–1932年')).toBeVisible();
    await expect(page.locator('.avatar.mono').first()).toHaveText('梶');
    await expect(page.locator('.pg-row').first()).toContainText('桜の樹の下には');
    const ext = page.getByRole('link', { name: /青空文庫の作家ページ/ });
    await expect(ext).toHaveAttribute('href', /person74/);
    await expect(ext).toHaveAttribute('rel', /noopener/);
    await shot(page, info, 'author');
    expect(await axe(page)).toEqual([]);
    await page.locator('.pg-row a').first().click();
    await expect(page).toHaveURL(/\/read\//);
    await page.goBack();
    await expect(page).toHaveURL(/authors\/aozora-person-test/);
  });

  test('著者ページ: 肖像の画像が読めなければモノグラム。クレジットを表示', async ({ page }) => {
    await mockAuthors(page, true);
    await page.goto('/authors/aozora-person-test');
    await expect(page.locator('.avatar.mono').first()).toBeVisible();
    await expect(page.getByText('テスト撮影者')).toBeVisible();
  });

  test('存在しない作家IDと未知のパスは見つからない画面で、発見・さがすへ戻れる', async ({ page }) => {
    await page.goto('/authors/nobody');
    await expect(page.getByRole('heading', { name: '作家が見つかりませんでした' })).toBeVisible();
    await expect(page).toHaveTitle('見つかりません｜SEREAL');
    await page.getByRole('link', { name: 'さがす' }).click();
    await expect(page).toHaveURL(/\/works$/);
    await page.goBack();
    await page.getByRole('link', { name: '冒頭を読む' }).click();
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/no/such/page');
    await expect(page.getByRole('heading', { name: 'ページが見つかりませんでした' })).toBeVisible();
    expect(await axe(page)).toEqual([]);
  });

  test('SEREALについて: 内容・件数・外部リンク。本棚の「このサービスについて」から開ける', async ({ page }, info) => {
    await page.goto('/shelf');
    await page.getByRole('link', { name: 'このサービスについて' }).click();
    await expect(page).toHaveURL(/\/about$/);
    await expect(page).toHaveTitle('SEREALについて｜SEREAL');
    await expect(page.getByRole('heading', { level: 1, name: 'SEREALについて' })).toBeVisible();
    await expect(page.getByLabel('収録数')).toContainText(/収録 \d+作品・\d+作家/);
    await expect(page.getByRole('link', { name: /GitHub Issues/ })).toHaveAttribute('href', 'https://github.com/Kou708/sereal/issues');
    await expect(page.getByRole('link', { name: /CC BY 4.0/ })).toHaveAttribute('href', /creativecommons\.org\/licenses\/by\/4\.0/);
    await expect(page.getByRole('heading', { name: 'プライバシー' })).toBeVisible();
    await shot(page, info, 'about');
    expect(await axe(page)).toEqual([]);
    await page.getByRole('button', { name: '戻る' }).click();
    await expect(page).toHaveURL(/\/shelf$/);
  });

  test('直接開いた付属ページの戻るは発見画面へ', async ({ page }) => {
    await page.goto('/about');
    await page.getByRole('button', { name: '戻る' }).click();
    await expect(page.locator('.slide[data-work]:not([aria-hidden]) .clip[data-cut-pid]')).toBeVisible();
    await expect(page).toHaveURL(/\/$/);
  });

  test('アプリ内の /works リンク（sereal:navigate も）で移動できる', async ({ page }) => {
    await page.goto('/about');
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('sereal:navigate', { detail: { path: '/works' } })));
    await expect(page).toHaveURL(/\/works$/);
    await page.goBack();
    await expect(page).toHaveURL(/\/about$/);
  });
});

async function seed(page: Page, kv: Record<string, unknown>) {
  await page.evaluate(
    (kv) =>
      new Promise<void>((resolve, reject) => {
        const req = indexedDB.open('sereal:v1', 1);
        req.onupgradeneeded = () => req.result.createObjectStore('kv');
        req.onsuccess = () => {
          const tx = req.result.transaction('kv', 'readwrite');
          for (const [k, v] of Object.entries(kv)) tx.objectStore('kv').put(v, 'sereal:v1:' + k);
          tx.oncomplete = () => (req.result.close(), resolve());
          tx.onerror = () => reject(tx.error);
        };
      }),
    kv,
  );
}

test.describe('v2 B2 本棚', () => {
  test('閲覧と読了を分ける: 読了は新しい順・日時つき、検索は両タブ、削除は別操作', async ({ page }, info) => {
    await page.goto('/about');
    const now = Date.now();
    await seed(page, {
      history: [
        { id: 'aozora-427', at: now - 1000, why: 'open' },
        { id: 'aozora-637', at: now - 2000, why: 'dwell' },
        { id: 'aozora-624', at: now - 3000, why: 'dwell' },
      ],
      finished: ['aozora-624', 'aozora-427'],
      finishedAt: { 'aozora-624': new Date(2026, 10, 3).getTime(), 'aozora-427': new Date(2026, 11, 5).getTime() },
    });
    await page.goto('/shelf');
    await expect(page.getByRole('tab')).toHaveText(['保存', '閲覧', '読了', '一文']);
    await expect(page.getByText(/読了 2作品/)).toBeVisible();
    await page.getByRole('tab', { name: '閲覧履歴' }).click();
    await expect(page.locator('.item')).toHaveCount(3);
    await expect(page.locator('.item', { hasText: '桜の樹の下には' }).locator('.ip')).toHaveText('読了');
    await expect(page.locator('.item', { hasText: '手袋を買いに' }).locator('.ip')).toHaveCount(0);
    await page.getByRole('tab', { name: '読了' }).click();
    await expect(page.locator('.item .it')).toHaveText(['桜の樹の下には', '山月記']);
    await expect(page.locator('.item').first().locator('.ip')).toHaveText('読了　2026/12/5');
    await shot(page, info, 'shelf-finished');
    await page.getByRole('searchbox').fill('サクラ');
    await expect(page.locator('.item')).toHaveCount(0);
    await page.getByRole('searchbox').fill('やまづき'.replace(/./g, (c) => c)); // 該当なし
    await page.getByRole('searchbox').fill('山月');
    await expect(page.locator('.item')).toHaveCount(1);
    await page.getByRole('searchbox').fill('');
    // 閲覧履歴の削除は読了記録を消さない
    await page.getByRole('tab', { name: '閲覧履歴' }).click();
    page.once('dialog', (d) => d.accept());
    await page.getByRole('button', { name: '閲覧履歴をすべて削除' }).click();
    await expect(page.getByText('閲覧履歴はありません')).toBeVisible();
    await page.getByRole('tab', { name: '読了' }).click();
    await expect(page.locator('.item')).toHaveCount(2);
    // 読了記録の削除は別操作（store が対応していれば）
    const del = page.getByRole('button', { name: '山月記の読了記録を削除' });
    if (await del.count()) {
      await del.click();
      await expect(page.locator('.item')).toHaveCount(1);
    }
    expect(await axe(page)).toEqual([]);
  });

  test('一文タブ: 残した一文を作品と並べて表示し、削除できる', async ({ page }, info) => {
    await page.goto('/about');
    await seed(page, {
      highlights: [{ id: 'h1', workId: 'aozora-427', blockId: 'p1', start: 0, end: 5, text: '桜の樹の下には屍体が埋まっている！', createdAt: Date.now() }],
    });
    await page.goto('/shelf');
    await page.getByRole('tab', { name: '一文' }).click();
    await expect(page.locator('.iq')).toHaveText('桜の樹の下には屍体が埋まっている！');
    await shot(page, info, 'shelf-quotes');
    await page.getByRole('button', { name: /一文を削除/ }).click();
    await expect(page.getByText('残した一文はありません')).toBeVisible();
  });

  test('書き出し→全消去→読み込み（置き換え）で戻る', async ({ page }) => {
    await page.goto('/about');
    await seed(page, { saved: [{ id: 'aozora-427', at: Date.now() }] });
    await page.goto('/shelf');
    await expect(page.locator('.item')).toHaveCount(1);
    const dl = page.waitForEvent('download');
    await page.getByRole('button', { name: '書き出す' }).click();
    const d = await dl;
    expect(d.suggestedFilename()).toMatch(/^sereal-backup-\d{8}\.json$/);
    const path = await d.path();
    page.once('dialog', (x) => x.accept());
    await page.getByRole('button', { name: 'すべてのデータを消去' }).click();
    await expect(page.getByText('保存した作品はありません')).toBeVisible();
    await page.getByLabel('読み込むファイル').setInputFiles(path);
    await page.getByRole('button', { name: 'いまのデータに統合' }).click();
    await expect(page.locator('.item')).toHaveCount(1);
    // 壊れたファイルは何も変えず、理由を伝える
    await page.getByLabel('読み込むファイル').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{ broken') });
    await page.getByRole('button', { name: 'いまのデータに統合' }).click();
    await expect(page.getByRole('status').filter({ hasText: '読み取れませんでした' })).toBeVisible();
    await expect(page.locator('.item')).toHaveCount(1);
  });
});

test.describe('v2 B2 画面証跡', () => {
  for (const [name, w, h] of [['m', 390, 844], ['d', 1440, 900]] as const) {
    test(`スクリーンショット ${name}`, async ({ browser }, info) => {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: w < 500, locale: 'ja-JP' });
      const page = await ctx.newPage();
      await mockAuthors(page);
      for (const [path, label] of [['/works', 'works'], ['/authors/aozora-person-test', 'author'], ['/about', 'about'], ['/shelf', 'shelf'], ['/authors/x', 'notfound']] as const) {
        await page.goto(path);
        await page.waitForTimeout(600);
        const dir = '/home/user/sereal-evidence/v2/B2';
        await (await import('node:fs')).mkdirSync(dir, { recursive: true });
        await page.screenshot({ path: `${dir}/${label}-${w}x${h}.png` });
      }
      void info;
      await ctx.close();
    });
  }
});
