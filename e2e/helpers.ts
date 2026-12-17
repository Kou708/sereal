import { expect, type Page, type TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

/** 画面証跡（EVIDENCE_DIR があるときだけ保存。リポジトリには含めない） */
export async function shot(page: Page, info: TestInfo, name: string) {
  const dir = process.env.EVIDENCE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `${info.project.name}-${name}.png`) });
}

/** console.error・未処理例外・意図しない4xx/5xx を集める */
export function watchErrors(page: Page, allow: (url: string, status: number) => boolean = () => false) {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 400 && !allow(r.url(), r.status())) errors.push(`${r.status()} ${r.url()}`);
  });
  page.on('requestfailed', (r) => {
    const f = r.failure()?.errorText ?? '';
    if (!/abort|cancel/i.test(f) && !allow(r.url(), 0)) errors.push(`failed ${r.url()} ${f}`);
  });
  return errors;
}

export const currentId = (page: Page) => page.evaluate(() => (document.querySelector('.slide[data-work]:not([aria-hidden])') as HTMLElement | null)?.dataset.work ?? null);

export async function waitFeed(page: Page) {
  await expect(page.locator('.slide[data-work]:not([aria-hidden]) .clip[data-cut-pid]')).toBeVisible();
}

/** 指定IDになるまで待つ */
export async function expectCurrent(page: Page, id: string | null) {
  await expect.poll(() => currentId(page), { timeout: 5000 }).toBe(id);
}

export async function openFeed(page: Page) {
  await page.goto('/');
  await waitFeed(page);
  // 並びはセッション内で固定。最初の作品
  return currentId(page);
}

/** 並び（セッション内の順序） */
export const sessionOrder = (page: Page) =>
  page.evaluate(() => {
    const raw = sessionStorage.getItem('sereal:v1:session');
    return raw ? (JSON.parse(raw).order as string[]) : [];
  });

/** Chromium のタッチ入力（CDP）で縦にスワイプする。dy<0 で上へ払う */
export async function touchSwipe(page: Page, dy: number, opts: { steps?: number; dt?: number; dx?: number; hold?: number } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const x = 195;
  const y = dy < 0 ? 600 : 300;
  const steps = opts.steps ?? 8;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  if (opts.hold) await page.waitForTimeout(opts.hold);
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x + ((opts.dx ?? 0) * i) / steps, y: y + (dy * i) / steps }] });
    await page.waitForTimeout(opts.dt ?? 16);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}

/** 基準文字の画面上の矩形（data-pid + 親文字オフセット。ルビは数えない） */
export function charTop(page: Page, scope: string, pid: string, off: number) {
  return page.evaluate(
    ({ scope, pid, off }) => {
      const root = document.querySelector(scope);
      const p = root?.querySelector(`[data-pid="${pid}"]`);
      if (!p) return null;
      const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      let acc = 0;
      let n: Node | null;
      while ((n = w.nextNode())) {
        const el = (n as Text).parentElement;
        if (el && (el.tagName === 'RT' || el.tagName === 'RP')) continue;
        const t = n as Text;
        if (off < acc + t.data.length) {
          const r = document.createRange();
          r.setStart(t, off - acc);
          r.setEnd(t, off - acc + 1);
          const rect = r.getBoundingClientRect();
          return { top: rect.top, left: rect.left, ch: t.data[off - acc] };
        }
        acc += t.data.length;
      }
      return null;
    },
    { scope, pid, off },
  );
}

export async function cutOf(page: Page) {
  const clip = page.locator('.slide[data-work]:not([aria-hidden]) .clip');
  return {
    pid: (await clip.getAttribute('data-cut-pid'))!,
    off: Number(await clip.getAttribute('data-cut-off')),
    lines: Number(await clip.getAttribute('data-lines')),
  };
}
