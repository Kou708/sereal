/**
 * 共有画像（1200×630）とファビコンPNGを生成する（管理者用）。
 * Playwright の Chromium で HTML を描画して PNG に保存する。日本語の明朝体フォント（Noto Serif CJK JP など）が必要。
 *   npm run og
 */
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { WorkIndex } from '../src/shared/types.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUB = join(ROOT, 'public');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const SERIF = `'Noto Serif CJK JP','Noto Serif JP','Hiragino Mincho ProN','Yu Mincho',serif`;
const LATIN = `'Iowan Old Style','Palatino Linotype',Palatino,Georgia,'Times New Roman',serif`;

function card(title: string | null, author: string | null): string {
  const main = title
    ? `<div class="t" id="t">${esc(title)}</div><div class="a">${esc(author ?? '')}</div>`
    : `<div class="brand-big">SEREAL</div>`;
  return `<!doctype html><html lang="ja"><head><meta charset="utf-8"><style>
  html,body{margin:0;width:1200px;height:630px;background:#fff;color:#232425}
  .wrap{position:absolute;inset:0;padding:0 120px;display:flex;flex-direction:column;justify-content:center}
  .t{font-family:${SERIF};font-weight:600;font-size:88px;line-height:1.3;letter-spacing:.04em;word-break:normal;line-break:strict;overflow-wrap:anywhere}
  .a{font-family:${SERIF};font-size:40px;color:#60656B;margin-top:36px;letter-spacing:.06em}
  .brand{position:absolute;right:120px;bottom:52px;font-family:${LATIN};font-size:26px;letter-spacing:.08em;color:#232425}
  .brand-big{font-family:${LATIN};font-size:96px;letter-spacing:.08em;text-align:center}
  .rule{position:absolute;left:120px;right:120px;bottom:118px;height:2px;background:rgba(0,0,0,.08)}
  </style></head><body><div class="wrap">${main}</div>${title ? '<div class="rule"></div><div class="brand">SEREAL</div>' : ''}</body></html>`;
}

async function main() {
  const ix: WorkIndex = JSON.parse(readFileSync(join(PUB, 'data/v1/index.json'), 'utf8'));
  mkdirSync(join(PUB, 'og'), { recursive: true });
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  const shoot = async (html: string, out: string) => {
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => document.fonts.ready);
    // 長い題名は文字を小さくして、切らずに収める
    await page.evaluate(() => {
      const t = document.getElementById('t');
      if (!t) return;
      let size = 88;
      while ((t.scrollHeight > 3 * size * 1.3 + 2 || t.scrollWidth > t.clientWidth + 1) && size > 40) {
        size -= 4;
        t.style.fontSize = `${size}px`;
      }
    });
    await page.screenshot({ path: out, type: 'png' });
  };
  await shoot(card(null, null), join(PUB, 'og/default.png'));
  for (const w of ix.works) await shoot(card(w.title, w.author), join(PUB, `og/${w.id}.png`));

  // ファビコン PNG
  const svg = readFileSync(join(PUB, 'favicon.svg'), 'utf8');
  for (const [name, size] of [
    ['favicon-32.png', 32],
    ['apple-touch-icon.png', 180],
    ['icon-192.png', 192],
    ['icon-512.png', 512],
  ] as const) {
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:0">${svg.replace('<svg ', `<svg width="${size}" height="${size}" `)}</body></html>`);
    await page.screenshot({ path: join(PUB, name), omitBackground: false });
  }
  await browser.close();
  writeFileSync(join(ROOT, 'data/og-log.json'), JSON.stringify({ generatedAt: new Date().toISOString(), count: ix.works.length + 1 }, null, 2));
  console.log(`OG画像 ${ix.works.length + 1} 枚とファビコンを生成`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
