import { expect, test } from '@playwright/test';
import { currentId, shot, waitFeed, watchErrors } from './helpers';


test.describe('01 新規訪問で操作なしに原文が読める', () => {
  test('最初の画面に題名・著者・本文があり、代表作3本は8行以上', async ({ page }, info) => {
    const errors = watchErrors(page);
    await page.goto('/');
    await waitFeed(page);
    await shot(page, info, '01-initial');
    const slide = page.locator('.slide[data-work]:not([aria-hidden])');
    await expect(slide.locator('.work-title')).toBeVisible();
    await expect(slide.locator('.work-meta')).toContainText('約');
    // ブランドを発見画面に出さない
    await expect(page.locator('body')).not.toContainText('SEREAL');
    await expect(page).toHaveTitle('SEREAL');
    for (let k = 0; k < 3; k++) {
      const lines = Number(await slide.locator('.clip').getAttribute('data-lines'));
      expect(lines, `作品${k + 1}の表示行数`).toBeGreaterThanOrEqual(8);
      // 1行目は画面上部の約20〜25%
      const top = await slide.locator('.text p').first().evaluate((p) => p.getBoundingClientRect().top);
      expect(top / 844).toBeGreaterThan(0.17);
      expect(top / 844).toBeLessThan(0.28);
      const before = await currentId(page);
      await page.getByRole('button', { name: '次へ' }).click();
      await expect.poll(() => currentId(page)).not.toBe(before);
      await page.waitForTimeout(400);
    }
    expect(errors).toEqual([]);
  });
});

const SIZES = [
  { w: 320, h: 568 },
  { w: 390, h: 844 },
  { w: 430, h: 932 },
  { w: 844, h: 390 },
  { w: 768, h: 1024 },
  { w: 1440, h: 900 },
];

for (const s of SIZES) {
  test(`全作品で横溢れ・文字の上下欠け・UIとの重なりがない ${s.w}x${s.h} @chromium-only`, async ({ page }, info) => {
    test.skip(info.project.name !== 'chromium', '全サイズ×全作品の幾何検査はChromiumで実施（主要導線は3エンジン）');
    await page.setViewportSize({ width: s.w, height: s.h });
    await page.goto('/');
    await waitFeed(page);
    await shot(page, info, `01-size-${s.w}x${s.h}`);
    const total = await page.locator('.slide[data-work]').count();
    const settled = () =>
      expect
        .poll(() => page.evaluate(() => Math.abs((document.querySelector('.slide[data-work]:not([aria-hidden])') as HTMLElement).getBoundingClientRect().top)), { timeout: 5000 })
        .toBeLessThan(1);
    for (let i = 0; i < total; i++) {
      await settled();
      await page.waitForTimeout(60);
      const r = await page.evaluate(() => {
        const slide = document.querySelector('.slide[data-work]:not([aria-hidden])') as HTMLElement;
        const clip = slide.querySelector('.clip') as HTMLElement;
        const bar = document.querySelector('.feed-bottom') as HTMLElement;
        const top = document.querySelector('.feed-top .pill') as HTMLElement;
        const cr = clip.getBoundingClientRect();
        const title = slide.querySelector('.work-title')!.getBoundingClientRect();
        // 見えている最後の行の文字が切れていないか（切り出し範囲内の全文字）
        let cut = false;
        const pid = clip.dataset.cutPid;
        const ps = [...clip.querySelectorAll('[data-pid]')];
        // 切り出しの下端をまたぐ文字（親文字・ルビとも）があれば「欠け」
        for (const p of ps) {
          const tw = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
          let n: Node | null;
          while ((n = tw.nextNode())) {
            const t = n as Text;
            for (let i = 0; i < t.data.length; i++) {
              const range = document.createRange();
              range.setStart(t, i);
              range.setEnd(t, i + 1);
              const rect = range.getBoundingClientRect();
              if (rect.height === 0) continue;
              // 文字の箱がわずかでも下端より上に入り、かつ下端の外にはみ出していれば欠け（1pxの丸めは許容）
              if (rect.top < cr.bottom - 2 && rect.bottom > cr.bottom + 2) cut = true;
            }
          }
        }
        void pid;
        return {
          id: slide.dataset.work,
          overflowX: document.documentElement.scrollWidth > window.innerWidth + 1 || slide.scrollWidth > slide.clientWidth + 1,
          clipBottom: cr.bottom,
          barTop: bar.getBoundingClientRect().top,
          titleTop: title.top,
          titleRight: title.right,
          pillBottom: top.getBoundingClientRect().bottom,
          pillLeft: top.getBoundingClientRect().left,
          cut,
          lines: Number(clip.dataset.lines ?? 0),
          free: document.querySelector('.feed')!.classList.contains('free'),
        };
      });
      expect(r.overflowX, `${r.id} 横溢れ`).toBe(false);
      if (!r.free) {
        expect(r.clipBottom, `${r.id} 本文が操作バーに重ならない`).toBeLessThanOrEqual(r.barTop - 8);
        expect(r.cut, `${r.id} 行の上下欠け`).toBe(false);
        expect(r.lines, `${r.id} 表示行`).toBeGreaterThanOrEqual(s.h < 600 ? 3 : 5);
      }
      expect(r.titleTop >= r.pillBottom || r.titleRight <= r.pillLeft, `${r.id} 題名と上部操作が重ならない ${JSON.stringify(r)}`).toBe(true);
      if (i < total - 1) {
        const before = r.id;
        await page.keyboard.press('ArrowDown');
        await expect.poll(() => currentId(page)).not.toBe(before);
      }
    }
  });
}
