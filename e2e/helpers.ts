import { expect, type Page, type TestInfo } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * 撮影中の時間帯。WebKit では Playwright が撮影のために注入するスタイルが本アプリの CSP で拒否され、
 * console に出る。アプリの不具合ではないので、その時間帯のこのメッセージだけを除外する。
 */
const shooting = new WeakMap<Page, { from: number; to: number }[]>();

/** 画面証跡（EVIDENCE_DIR があるときだけ保存。リポジトリには含めない） */
export async function shot(page: Page, info: TestInfo, name: string) {
  const dir = process.env.EVIDENCE_DIR;
  if (!dir) return;
  mkdirSync(dir, { recursive: true });
  const w = { from: Date.now(), to: Infinity };
  shooting.set(page, [...(shooting.get(page) ?? []), w]);
  try {
    await page.screenshot({ path: join(dir, `${info.project.name}-${name}.png`), caret: 'initial' });
  } finally {
    w.to = Date.now() + 300;
  }
}

const HARNESS_CSP = /^Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive/;
const duringShot = (page: Page, t: number) => (shooting.get(page) ?? []).some((w) => t >= w.from && t <= w.to);

/** console.error・未処理例外・意図しない4xx/5xx を集める */
export function watchErrors(page: Page, allow: (url: string, status: number) => boolean = () => false) {
  const errors: string[] = [];
  page.on('console', (m) => {
    if (m.type() !== 'error' || /Failed to load resource/.test(m.text())) return;
    if (HARNESS_CSP.test(m.text()) && duringShot(page, Date.now())) return;
    errors.push(`console: ${m.text()}`);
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

/**
 * Chromium のタッチ入力（CDP）で縦にスワイプする。dy<0 で上へ払う。
 * 実機の指と同じく、各点は決めた時刻（dt 間隔）に発生させ、その時刻を timestamp として渡す。
 * 1点ずつ応答を待ってから次を送ると、ページが忙しいときに点の間隔が 40ms を超え、ブラウザの速度推定が
 * 「指が止まった」とみなして払いの勢いが 0 になる（＝意図した入力と違うものを送ってしまう）。
 * そのため送信は応答を待たずに予定時刻で流し、最後にまとめて応答を待つ。指は最後の点の直後に離す。
 */
export async function touchSwipe(page: Page, dy: number, opts: { steps?: number; dt?: number; dx?: number; hold?: number } = {}) {
  const cdp = await page.context().newCDPSession(page);
  const x = 195;
  const y = dy < 0 ? 600 : 300;
  const steps = opts.steps ?? 8;
  const dt = opts.dt ?? 16;
  const sent: Promise<unknown>[] = [];
  const at = async (t: number) => {
    const wait = t - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  };
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number }[], t: number) =>
    sent.push(cdp.send('Input.dispatchTouchEvent', { type, touchPoints, timestamp: t / 1000 }));
  let t = Date.now();
  send('touchStart', [{ x, y }], t);
  t += opts.hold ?? 0;
  for (let i = 1; i <= steps; i++) {
    t += dt;
    await at(t);
    send('touchMove', [{ x: x + ((opts.dx ?? 0) * i) / steps, y: y + (dy * i) / steps }], t);
  }
  t += 8;
  await at(t);
  send('touchEnd', [], t);
  await Promise.all(sent);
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

/**
 * 読書画面を縦にスクロールする。ホイールを扱えるエンジンではホイールで、
 * モバイル WebKit（Playwright がホイール未対応）では同量の scrollBy で進める。
 */
export async function scrollPage(page: Page, dy: number) {
  if (page.context().browser()?.browserType().name() === 'webkit') {
    await page.evaluate((d) => window.scrollBy(0, d), dy);
    await page.waitForTimeout(20);
  } else {
    await page.mouse.wheel(0, dy);
  }
}

/**
 * ページのスクロールが止まるまで待つ。Firefox の End キーやホイールは滑らかスクロールで数百ms動き続け、
 * 負荷が高いと途中で同じ位置のフレームが続くことがある。Playwright の「位置が安定した」判定がその瞬間に通ると、
 * クリック位置を計算したあとでもページが動き、隣のボタンや余白を押してしまう。quietMs のあいだ位置が変わらなければ止まったとみなす。
 */
export async function waitScrollIdle(page: Page, quietMs = 250) {
  await page.evaluate(
    (quiet) =>
      new Promise<void>((resolve) => {
        let last = scrollY;
        let since = performance.now();
        const tick = (now: number) => {
          if (scrollY !== last) {
            last = scrollY;
            since = now;
          }
          if (now - since >= quiet) resolve();
          else requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      }),
    quietMs,
  );
}

/** End キーで末尾へ移り、スクロールが動き出してから止まるまで待つ */
export async function pressEnd(page: Page) {
  const y0 = await page.evaluate(() => scrollY);
  await page.keyboard.press('End');
  await expect
    .poll(() => page.evaluate((y0) => scrollY !== y0 || scrollY + innerHeight >= document.documentElement.scrollHeight - 2, y0))
    .toBe(true);
  await waitScrollIdle(page);
}

/** 投稿・アカウントの試験用サーバー（playwright.config.ts の2つ目の webServer。D1 を他の試験と分けている） */
export const POSTS_BASE = `http://127.0.0.1:${Number(process.env.E2E_POSTS_PORT ?? Number(process.env.E2E_PORT ?? 8788) + 1)}`;

/** 試験ごとに重ならないユーザー名（3〜20字の半角英小文字・数字） */
export const uniqueHandle = (p = 'u') => (p + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).slice(0, 20);

/**
 * 試験用ログイン（ENVIRONMENT=test のサーバーだけにある /api/test/*）。Google の画面は通らない。
 * signup=true なら招待コードでアカウントまで作る。page.request はブラウザと Cookie を共有する。
 */
export async function testLogin(page: Page, opts: { handle?: string; name?: string; signup?: boolean } = {}) {
  const handle = opts.handle ?? uniqueHandle();
  const headers = { origin: POSTS_BASE };
  const code = `E2E${handle}`.toUpperCase();
  await page.request.post(`${POSTS_BASE}/api/test/invite`, { data: { code, uses: 1 }, headers });
  const r = await page.request.post(`${POSTS_BASE}/api/test/login`, { data: { sub: `e2e-${handle}` }, headers });
  expect(r.ok()).toBe(true);
  if (opts.signup !== false) {
    const s = await page.request.post(`${POSTS_BASE}/api/signup`, { data: { invite: code, handle, name: opts.name ?? `試験${handle.slice(-4)}`, agree: true }, headers });
    expect(s.status()).toBe(201);
  }
  return { handle, code };
}

export const BODY_SAMPLE = '雨の匂いがした。\n駅の｜改札《かいさつ》を抜けると、町はもう夜の色をしていた。\n\n傘を持たずに出てきたことを、少しだけ後悔する。けれど、濡れて帰る夜も悪くないと思えた。';

/** API で作品を投稿する（ログイン済みの page で） */
export async function apiPost(page: Page, title: string, extra: Record<string, unknown> = {}) {
  const r = await page.request.post(`${POSTS_BASE}/api/posts`, { data: { title, body: BODY_SAMPLE, aiUse: 'none', rightsConfirmed: true, ...extra }, headers: { origin: POSTS_BASE } });
  expect(r.status()).toBe(201);
  return ((await r.json()) as { id: string }).id;
}
