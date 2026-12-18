import { expect, test } from '@playwright/test';
import { pressEnd, shot, waitFeed, watchErrors } from './helpers';

test.describe('v3 権利情報・配信地域・規約', () => {
  test('作品の末尾の「作品情報・出典」に権利情報・底本・作業者・ファイルの日付・加工履歴・クレジットがある', async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto('/read/aozora-43017');
    await expect(page.locator('footer.end')).toBeAttached();
    await pressEnd(page);
    const src = page.locator('details.source');
    await src.locator('summary', { hasText: '作品情報・出典' }).click();
    await expect(src).toHaveAttribute('open', '');
    for (const t of ['翻訳者', 'なし（日本語の原著）', '保護期間満了（日本）', '商用利用', '配信地域', '日本', '権利確認日', '青空文庫の作品ID', '43017', '底本', '入力：', '校正：', '青空文庫での公開', '最終更新', 'このサイトでの加工', '本文はAIで生成・要約・現代語訳していません']) {
      await expect(src).toContainText(t);
    }
    await expect(src.getByRole('link', { name: '根拠' })).toHaveAttribute('href', 'https://www.aozora.gr.jp/guide/kijyunn.html');
    await expect(src.getByRole('link', { name: '作家別作品一覧CSV（拡張版）' })).toHaveAttribute('href', /list_person_all_extended_utf8\.zip$/);
    await expect(src.getByRole('link', { name: 'クリエイティブ・コモンズ 表示 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by/4.0/deed.ja');
    await shot(page, info, 'v3-workinfo');
    await src.getByRole('link', { name: '著作権と出典について' }).click();
    await expect(page).toHaveURL(/\/copyright$/);
    await expect(page.getByRole('heading', { level: 1, name: '著作権と出典' })).toBeVisible();
    await expect(page).toHaveTitle('著作権と出典｜SEREAL');
    expect(errors).toEqual([]);
  });

  test('規約・ポリシーの各ページ。未確定の運営者情報は「未定」で、架空の連絡先を出さない', async ({ page }, info) => {
    const errors = watchErrors(page);
    // 裏で読み込む作品一覧・作家データ・推薦データの取得が終わってから次のページへ移る
    // （途中で移ると取得が中断され、WebKit はそれを例外として報告する）
    const open = async (path: string) => {
      await page.goto(path);
      await page.waitForLoadState('networkidle');
    };
    const pages: [string, string][] = [
      ['/terms', '利用規約'],
      ['/privacy', 'プライバシーポリシー'],
      ['/copyright', '著作権と出典'],
      ['/contact', 'お問い合わせ・権利者の方へ'],
      ['/legal/commerce', '特定商取引法に基づく表記'],
    ];
    for (const [path, title] of pages) {
      await open(path);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expect(page).toHaveTitle(`${title}｜SEREAL`);
      // メールアドレスへのリンクは無い（運営者の連絡先は未確定）
      await expect(page.locator('a[href^="mailto:"]')).toHaveCount(0);
      await shot(page, info, `v3-legal-${path.replace(/\//g, '_')}`);
    }
    await open('/terms');
    await expect(page.getByRole('note')).toContainText('草案');
    await expect(page.locator('main')).toContainText('運営者：未定');
    await open('/legal/commerce');
    await expect(page.locator('main')).toContainText('有料のサービスや商品の販売を行っていません');
    await expect(page.locator('dd').first()).toContainText('未定');
    await open('/contact');
    await expect(page.getByRole('link', { name: 'GitHub Issues' }).first()).toHaveAttribute('href', 'https://github.com/Kou708/sereal/issues');
    await expect(page.locator('main')).toContainText('個人情報は書かないでください');
    // SEREALについて から各ページへ移れる
    await open('/about');
    await page.getByRole('navigation', { name: '規約とポリシー' }).getByRole('link', { name: 'プライバシーポリシー' }).click();
    await expect(page).toHaveURL(/\/privacy$/);
    await expect(page.getByRole('heading', { level: 1, name: 'プライバシーポリシー' })).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('公開停止中の作品（410）は「公開を停止しています」と表示し、本文を出さない', async ({ page }) => {
    await page.route('**/data/v1/works/aozora-999001.json', (r) => r.fulfill({ status: 410, contentType: 'application/json', body: '{"error":"withdrawn","message":"この作品は公開を停止しています。"}' }));
    await page.goto('/read/aozora-999001');
    await expect(page.getByRole('heading', { name: 'この作品は公開を停止しています' })).toBeVisible();
    // 読書画面（この作品の本文）は出ない（背後の発見画面は別）
    await expect(page.locator('article[data-work="aozora-999001"]')).toHaveCount(0);
    await expect(page.locator('.reader')).toHaveCount(0);
  });
});

test.describe('配信地域外（日本以外）からのアクセス', () => {
  test.use({ extraHTTPHeaders: { 'x-sereal-test-country': 'US' } });

  test('作品データを返さず、日本国内向けである旨と規約へのリンクを表示する', async ({ page, request }, info) => {
    const data = await request.get('/data/v1/index.json');
    expect(data.status()).toBe(451);
    expect((await request.get('/data/v1/works/aozora-427.json')).status()).toBe(451);
    await page.goto('/');
    await expect(page.getByRole('heading', { name: '日本国内向けのサービスです' })).toBeVisible();
    await expect(page.locator('.slide[data-work]')).toHaveCount(0);
    await expect(page.getByRole('button', { name: '再試行' })).toHaveCount(0);
    await shot(page, info, 'v3-region');
    await page.getByRole('link', { name: '著作権と出典' }).click();
    await expect(page.getByRole('heading', { level: 1, name: '著作権と出典' })).toBeVisible();
    // 作品ページを直接開いても本文は出ない。共有メタも題名と著者だけ
    const html = await (await request.get('/read/aozora-427')).text();
    expect(html).toContain('<title>桜の樹の下には — 梶井基次郎｜SEREAL</title>');
    expect(html).not.toContain('屍体が埋まっている');
    await page.goto('/read/aozora-427');
    await expect(page.getByRole('heading', { name: '日本国内向けのサービスです' })).toBeVisible();
    await expect(page.locator('.text')).toHaveCount(0);
  });
});

test.describe('日本からのアクセス', () => {
  test('作品一覧と本文を表示する', async ({ page }) => {
    await page.goto('/');
    await waitFeed(page);
    await expect(page.locator('.slide[data-work]').first()).toBeAttached();
  });
});
