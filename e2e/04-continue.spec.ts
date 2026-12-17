import { expect, test } from '@playwright/test';
import { charTop, cutOf, currentId, shot, waitFeed, watchErrors, scrollPage } from './helpers';

test.describe('04 続きを読む', () => {
  for (const k of [0, 1, 2]) {
    test(`遷移前後で同じ文字のY差が8px以内、続きが原文順に現れ、末尾まで作品IDが一定（${k + 1}本目）`, async ({ page }, info) => {
      const errors = watchErrors(page);
      await page.goto('/');
      await waitFeed(page);
      for (let i = 0; i < k; i++) {
        const before = await currentId(page);
        await page.getByRole('button', { name: '次へ' }).click();
        await expect.poll(() => currentId(page)).not.toBe(before);
      }
      await page.waitForTimeout(600);
      const id = (await currentId(page))!;
      const cut = await cutOf(page);
      const before = await charTop(page, '.slide[data-work]:not([aria-hidden])', cut.pid, cut.off);
      expect(before).not.toBeNull();
      if (k === 0) await shot(page, info, '04-before');
      await page.getByRole('button', { name: '続きを読む' }).click();
      await expect(page).toHaveURL(new RegExp(`/read/${id}$`));
      await expect(page.locator(`article[data-work="${id}"]`)).toBeVisible();
      await page.waitForTimeout(500);
      const after = await charTop(page, 'article', cut.pid, cut.off);
      if (k === 0) await shot(page, info, '04-after');
      expect(after!.ch).toBe(before!.ch);
      expect(Math.abs(after!.top - before!.top), 'Y差').toBeLessThanOrEqual(8);
      // 冒頭の最後の文字の次の文字が、原文の順に続いている（全文データと照合）
      const work = await page.evaluate(async (id) => (await fetch(`/data/v1/works/${id}.json`)).json(), id);
      const para = work.blocks.find((b: { id?: string }) => b.id === cut.pid);
      const paraText = para.k === 'p' ? para.c.map((i: { b?: string; s?: string }) => i.b ?? i.s).join('') : para.text;
      expect(paraText[cut.off]).toBe(before!.ch);
      const nextChar = await page.evaluate(
        ({ pid, off }) => {
          const textOf = (p: Element) => {
            const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
            let s = '';
            let n: Node | null;
            while ((n = w.nextNode())) {
              const el = (n as Text).parentElement;
              if (el && (el.tagName === 'RT' || el.tagName === 'RP')) continue;
              s += (n as Text).data;
            }
            return s;
          };
          const all = [...document.querySelectorAll('article [data-pid]')];
          const i = all.findIndex((e) => e.getAttribute('data-pid') === pid);
          const t = textOf(all[i]);
          if (off + 1 < t.length) return t[off + 1];
          return all[i + 1] ? textOf(all[i + 1])[0] : null;
        },
        cut,
      );
      const blocks = work.blocks.filter((b: { k: string }) => b.k !== 'gap');
      const idx = blocks.findIndex((b: { id?: string }) => b.id === cut.pid);
      const textOfBlock = (b: { k: string; c?: { b?: string; s?: string }[]; text?: string }) => (b.k === 'p' ? b.c!.map((i) => i.b ?? i.s).join('') : b.text!);
      const expected = cut.off + 1 < paraText.length ? paraText[cut.off + 1] : blocks[idx + 1] ? textOfBlock(blocks[idx + 1])[0] : null;
      expect(nextChar).toBe(expected);
      // 全文を末尾までスクロールしても同じ作品
      await page.mouse.move(195, 400);
      for (let i = 0; i < 80; i++) {
        await scrollPage(page, 1200);
        if (i % 10 === 9) {
          await page.waitForTimeout(50);
          expect(new URL(page.url()).pathname).toBe(`/read/${id}`);
        }
      }
      await page.waitForTimeout(600);
      await expect(page.locator(`article[data-work="${id}"]`)).toBeVisible();
      await expect(page.getByTestId('pct')).toHaveText('100%');
      expect(new URL(page.url()).pathname).toBe(`/read/${id}`);
      expect(errors).toEqual([]);
    });
  }

  test('本文取得に失敗しても冒頭を残して再試行できる', async ({ page }) => {
    let fail = true;
    await page.route('**/data/v1/works/*.json', (r) => (fail ? r.fulfill({ status: 503, body: 'x' }) : r.continue()));
    await page.goto('/');
    await waitFeed(page);
    await page.getByRole('button', { name: '続きを読む' }).click();
    await expect(page.getByRole('alert')).toContainText('続きを読み込めませんでした');
    await expect(page.locator('article .text [data-pid]').first()).toBeVisible();
    fail = false;
    await page.getByRole('button', { name: '再試行' }).click();
    await expect(page.locator('footer.end')).toBeAttached();
  });
});
