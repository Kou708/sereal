import { expect, test } from '@playwright/test';
import { currentId, expectCurrent, sessionOrder, shot, waitFeed, watchErrors } from './helpers';

test.describe('09 出典・一巡・障害時', () => {
  test('読了後の出典に図書カードとXHTMLへの実リンクと CC BY 4.0 がある', async ({ page }) => {
    await page.goto('/read/aozora-43017');
    await expect(page.locator('footer.end')).toBeAttached();
    await page.keyboard.press('End');
    const src = page.locator('details.source');
    await src.locator('summary').click();
    await expect(src).toHaveAttribute('open', '');
    const card = src.getByRole('link', { name: '青空文庫の図書カード' });
    const file = src.getByRole('link', { name: 'XHTMLファイル' });
    await expect(card).toHaveAttribute('href', 'https://www.aozora.gr.jp/cards/000879/card43017.html');
    await expect(file).toHaveAttribute('href', /^https:\/\/www\.aozora\.gr\.jp\/cards\/000879\/files\/43017_\d+\.html$/);
    for (const l of [card, file]) {
      await expect(l).toHaveAttribute('target', '_blank');
      await expect(l).toHaveAttribute('rel', 'noopener noreferrer');
    }
    await expect(src.getByRole('link', { name: 'クリエイティブ・コモンズ 表示 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/deed.ja');
    await expect(src).toContainText('底本：');
    await expect(src).toContainText('このサイトでの加工');
  });

  test('最後の作品の次は一巡画面。「もう一度読む」で並びを作り直して最初から', async ({ page }, info) => {
    await page.goto('/');
    await waitFeed(page);
    const order = await sessionOrder(page);
    // 最後の作品の位置から始める（セッション内の位置は再読み込みで復元される）
    await page.evaluate((n) => {
      const s = JSON.parse(sessionStorage.getItem('sereal:v1:session')!);
      s.idx = n - 1;
      sessionStorage.setItem('sereal:v1:session', JSON.stringify(s));
      history.replaceState(null, '', '/');
    }, order.length);
    await page.reload();
    await waitFeed(page);
    await expectCurrent(page, order[order.length - 1]);
    await page.getByRole('button', { name: '次へ' }).click();
    const end = page.getByRole('region', { name: '一巡しました' });
    await expect(end.getByText('ここまでの作品をすべて開きました。')).toBeVisible();
    await shot(page, info, '09-end');
    await end.getByRole('button', { name: 'もう一度読む' }).click();
    await waitFeed(page);
    const next = await sessionOrder(page);
    expect([...next].sort()).toEqual([...order].sort());
    expect(next).not.toEqual(order);
    await expectCurrent(page, next[0]);
    // 同じ作家が連続しない
    const authors = await page.evaluate(async (ids) => {
      const ix = await (await fetch('/data/v1/index.json')).json();
      const m = new Map(ix.works.map((w: { id: string; author: string }) => [w.id, w.author]));
      return ids.map((i) => m.get(i));
    }, next);
    for (let i = 1; i < authors.length; i++) expect(authors[i], `位置 ${i}`).not.toBe(authors[i - 1]);
  });

  test('推薦データが止まっていても発見と読書はそのまま使える', async ({ page }) => {
    const errors = watchErrors(page, (u) => u.includes('/data/v1/recs.json'));
    await page.route('**/data/v1/recs.json', (r) => r.fulfill({ status: 503, body: 'unavailable' }));
    await page.goto('/');
    await waitFeed(page);
    const a = await currentId(page);
    await page.getByRole('button', { name: '保存', exact: true }).click();
    await page.getByRole('button', { name: '次へ' }).click();
    await expect.poll(() => currentId(page)).not.toBe(a);
    await page.getByRole('button', { name: '続きを読む' }).click();
    await expect(page.locator('footer.end')).toBeAttached();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(errors).toEqual([]);
  });

  test('壊れた作品データは区別して伝え、再試行で読める', async ({ page }) => {
    let broken = true;
    await page.route('**/data/v1/works/aozora-43017.json', (r) => (broken ? r.fulfill({ status: 200, contentType: 'application/json', body: '{"id":' }) : r.continue()));
    await page.goto('/read/aozora-43017');
    const alert = page.getByRole('alert');
    await expect(alert).toContainText('データを読み取れませんでした。');
    // 冒頭は先に読める
    await expect(page.locator('article .body p').first()).toBeVisible();
    broken = false;
    await alert.getByRole('button', { name: '再試行' }).click();
    await expect(page.locator('footer.end')).toBeAttached();
    await expect(page.getByRole('alert')).toHaveCount(0);
  });

  test('存在しない作品IDは404で、冒頭へ戻れる', async ({ page }) => {
    const res = await page.goto('/read/aozora-999999');
    expect(res!.status()).toBe(404);
    await expect(page.getByRole('heading', { name: '作品が見つかりませんでした' })).toBeVisible();
    await expect(page).toHaveTitle('見つかりません｜SEREAL');
    await page.getByRole('link', { name: '冒頭を読む' }).click();
    await waitFeed(page);
    await expect(page).toHaveURL(/\/$/);
  });

  test('API: 健康確認は200、未知の経路は404 JSON、書き込みは405', async ({ request }) => {
    const h = await request.get('/api/health');
    expect(h.status()).toBe(200);
    expect(await h.json()).toMatchObject({ ok: true });
    const n = await request.get('/api/nope');
    expect(n.status()).toBe(404);
    expect(n.headers()['content-type']).toContain('application/json');
    const p = await request.post('/', { data: 'x' });
    expect(p.status()).toBe(405);
    const d = await request.get('/data/v1/works/nope.json');
    expect(d.status()).toBe(404);
  });
});
