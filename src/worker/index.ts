/**
 * SEREAL Worker
 * - HTMLルート（/、/shelf、/read/:id）に、JavaScript実行前から作品別のメタ情報とスケルトンを入れて返す
 * - 作品の本文（作品一覧・全文）は非公開の R2 から、権利確認済み・配信地域内のリクエストにだけ返す（works.ts）
 * - 静的アセット（推薦データ、作家データ、OG画像）は ASSETS から配信
 * - 投稿作品・アカウント・フォロー・通報は D1（accounts.ts）。ログインは Google（招待制）
 * - 一般公開の推論APIは持たない
 */
import type { Block } from '../shared/types';
import { parentText } from '../shared/text';
import { availability, countryOf, inServiceRegion, loadManifest, publishedIndex, serveWorksData, WITHDRAWN_MESSAGE } from './works';
import { postMeta, serveAccounts, userMeta, type AccountsEnv } from './accounts';
import { isPostId, postBlocks } from '../shared/post';
/** 静的アセットのバインディング（Fetcher の必要部分だけ） */
export interface AssetFetcher {
  fetch(req: Request): Promise<Response>;
}

export interface Env extends AccountsEnv {
  ASSETS: AssetFetcher;
  /** 公開先の絶対URL（例: https://sereal.example.workers.dev）。未設定ならリクエストのオリジン */
  SITE_ORIGIN?: string;
  ENVIRONMENT?: string;
  /** デプロイしたコミット（wrangler deploy --var COMMIT:<sha>）。本番とコミットの対応確認用 */
  COMMIT?: string;
}

/** 共有プレビュー用に冒頭の文を切り出す（親文字のみ。80字を超えたら省略） */
export function leadOf(blocks: Block[]): string {
  const t = blocks
    .filter((b) => b.k === 'p')
    .map((b) => parentText([b]).replace(/^[\s\u3000]+/, ''))
    .join('')
    .replace(/\s+/g, '');
  const chars = [...t];
  return chars.length > 80 ? chars.slice(0, 80).join('') + '…' : t;
}

const BRAND = 'SEREAL';

/** 規約・ポリシーなどのページ（本文は SPA 側。ここではタイトルとメタ情報だけ） */
export const LEGAL_PAGES: Record<string, { title: string; desc: string }> = {
  '/terms': { title: '利用規約', desc: 'SEREALの利用規約' },
  '/privacy': { title: 'プライバシーポリシー', desc: 'SEREALで扱う情報と、その扱い方' },
  '/copyright': { title: '著作権と出典', desc: '収録作品の権利確認の方法、出典とクレジット、AIを使った機能との区別' },
  '/contact': { title: 'お問い合わせ・権利者の方へ', desc: '作品の権利や表示についてのお問い合わせ' },
  '/legal/commerce': { title: '特定商取引法に基づく表記', desc: '有料サービスを始めるときに記載します' },
};

const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'x-frame-options': 'DENY',
};

let authorsCache: { at: number; list: AuthorMeta[] | null } | null = null;

interface AuthorMeta {
  id: string;
  name: string;
  kana?: string;
  born?: string;
  died?: string;
}

/** 作家データ（public/data/v1/authors.json）。無い・壊れている場合は null（ページは汎用メタで返す） */
async function authorsMeta(env: Env, origin: string): Promise<AuthorMeta[] | null> {
  if (authorsCache && Date.now() - authorsCache.at < 60_000) return authorsCache.list;
  let list: AuthorMeta[] | null = null;
  try {
    const res = await env.ASSETS.fetch(new Request(`${origin}/data/v1/authors.json`));
    if (res.ok) {
      const j = (await res.json()) as { authors?: AuthorMeta[] };
      if (Array.isArray(j.authors)) list = j.authors.filter((a) => a && typeof a.id === 'string' && typeof a.name === 'string');
    }
  } catch {
    list = null;
  }
  authorsCache = { at: Date.now(), list };
  return list;
}

/** 作家ページの説明文（出典のある生没年のみ） */
export function authorDesc(a: AuthorMeta): string {
  const years = a.born || a.died ? `（${a.born ?? ''}–${a.died ?? ''}）` : '';
  return `${a.name}${years}の収録作品。短編小説を最初の一行から。`;
}

/** アプリ内のアカウント関連ページ（本文は SPA 側）。検索エンジンの対象外 */
export const ACCOUNT_PAGES: Record<string, string> = {
  '/me': 'アカウント',
  '/welcome': 'アカウントの作成',
  '/write': '作品を書く',
};

/** sitemap.xml を組み立てる（純粋関数） */
export function buildSitemap(site: string, workIds: string[], authorIds: string[]): string {
  const urls = [`${site}/`, `${site}/works`, `${site}/about`, ...authorIds.map((id) => `${site}/authors/${encodeURIComponent(id)}`), ...workIds.map((id) => `${site}/read/${encodeURIComponent(id)}`)];
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${esc(u)}</loc></url>`).join('\n')}\n</urlset>\n`;
}

/** robots.txt。本棚と API は対象外 */
export function buildRobots(site: string): string {
  return `User-agent: *\nAllow: /\nDisallow: /shelf\nDisallow: /api/\nDisallow: /auth/\nDisallow: /me\nDisallow: /welcome\nDisallow: /write\n\nSitemap: ${site}/sitemap.xml\n`;
}

async function sha12(text: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].slice(0, 6).map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Service Worker。キャッシュ版は「コミット + index.html の内容ハッシュ」で決める
 * （index.html はハッシュ付きアセットを参照するので、ビルドが変われば必ず版が変わる）。
 */
async function serviceWorker(env: Env, origin: string): Promise<Response> {
  const [sw, idx] = await Promise.all([env.ASSETS.fetch(new Request(`${origin}/sw.js`)), env.ASSETS.fetch(new Request(`${origin}/index.html`))]);
  if (!sw.ok) return new Response('Not Found', { status: 404, headers: SECURITY_HEADERS });
  const version = `${(env.COMMIT ?? 'dev').slice(0, 12)}-${await sha12(await idx.text())}`;
  const body = (await sw.text()).replace(/__SW_VERSION__/g, version);
  return new Response(body, {
    headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache', ...SECURITY_HEADERS },
  });
}

/** 共有プレビュー用の冒頭（配信地域内のリクエストにだけ使う） */
async function leadFor(req: Request, env: Env, id: string): Promise<string> {
  const ix = await publishedIndex(req, env);
  const w = ix?.works.find((x) => x.id === id);
  return w ? leadOf(w.opening) : '';
}

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

function metaTags(o: { title: string; desc: string; url: string; image: string; type: string; imageAlt: string }): string {
  return [
    `<link rel="canonical" href="${esc(o.url)}" />`,
    `<meta name="description" content="${esc(o.desc)}" />`,
    `<meta property="og:site_name" content="${BRAND}" />`,
    `<meta property="og:type" content="${o.type}" />`,
    `<meta property="og:title" content="${esc(o.title)}" />`,
    `<meta property="og:description" content="${esc(o.desc)}" />`,
    `<meta property="og:url" content="${esc(o.url)}" />`,
    `<meta property="og:image" content="${esc(o.image)}" />`,
    `<meta property="og:image:width" content="1200" />`,
    `<meta property="og:image:height" content="630" />`,
    `<meta property="og:image:alt" content="${esc(o.imageAlt)}" />`,
    `<meta property="og:locale" content="ja_JP" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(o.title)}" />`,
    `<meta name="twitter:image" content="${esc(o.image)}" />`,
  ].join('\n    ');
}

const READ_SKELETON =
  '<div class="skel skel-read" aria-busy="true"><div class="page"><div class="work-head"><span class="skel-line skel-title"></span><span class="skel-line skel-meta"></span></div><div class="skel-body"><span class="skel-line"></span><span class="skel-line"></span><span class="skel-line"></span><span class="skel-line"></span><span class="skel-line"></span><span class="skel-line"></span><span class="skel-line"></span><span class="skel-line"></span><span class="skel-line"></span></div></div><p class="sr-only" role="status">読み込み中</p></div>';
const SHELF_SKELETON =
  '<div class="skel skel-shelf" aria-busy="true"><div class="shelf"><span class="skel-line skel-title"></span><span class="skel-line"></span><span class="skel-line"></span><span class="skel-line"></span></div><p class="sr-only" role="status">読み込み中</p></div>';

async function html(env: Env, origin: string, opts: { title: string; meta: string; skeleton?: string; status?: number }): Promise<Response> {
  const res = await env.ASSETS.fetch(new Request(`${origin}/index.html`));
  let body = await res.text();
  body = body.replace(/<title>[^<]*<\/title>/, `<title>${esc(opts.title)}</title>`);
  body = body.replace('<!--sereal:meta-->', opts.meta);
  if (opts.skeleton) body = body.replace(/<!--sereal:skeleton-->[\s\S]*?<!--\/sereal:skeleton-->/, opts.skeleton);
  return new Response(body, {
    status: opts.status ?? 200,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'cache-control': 'no-cache',
      ...SECURITY_HEADERS,
    },
  });
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...SECURITY_HEADERS },
  });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const reqOrigin = url.origin;
    const site = (env.SITE_ORIGIN || reqOrigin).replace(/\/$/, '');
    const path = url.pathname;

    const accounts = await serveAccounts(req, env, path, SECURITY_HEADERS);
    if (accounts) return accounts;

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD', ...SECURITY_HEADERS } });
    }

    const data = await serveWorksData(req, env, path, SECURITY_HEADERS);
    if (data) return data;

    if (path === '/api/health') return json({ ok: true, service: 'sereal', env: env.ENVIRONMENT ?? 'unknown', commit: env.COMMIT ?? 'unknown' });
    if (path.startsWith('/api/')) return json({ error: 'not_found' }, 404);

    if (path === '/' || path === '/index.html') {
      return html(env, reqOrigin, {
        title: BRAND,
        meta: metaTags({ title: BRAND, desc: '日本語の短編小説を、最初の一行から。', url: `${site}/`, image: `${site}/og/default.png`, type: 'website', imageAlt: BRAND }),
      });
    }
    if (path === '/shelf' || path === '/shelf/') {
      return html(env, reqOrigin, {
        title: `本棚｜${BRAND}`,
        meta: `<meta name="robots" content="noindex" />\n    ` + metaTags({ title: `本棚｜${BRAND}`, desc: '保存した作品と履歴', url: `${site}/shelf`, image: `${site}/og/default.png`, type: 'website', imageAlt: BRAND }),
        skeleton: SHELF_SKELETON,
      });
    }
    if (path === '/sw.js') return serviceWorker(env, reqOrigin);
    if (path === '/robots.txt') {
      return new Response(buildRobots(site), { headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600', ...SECURITY_HEADERS } });
    }
    if (path === '/sitemap.xml') {
      const [m, authors] = await Promise.all([loadManifest(env), authorsMeta(env, reqOrigin)]);
      const ids = Object.entries(m?.works ?? {})
        .filter(([, w]) => w.status === 'cleared')
        .map(([id]) => id);
      return new Response(buildSitemap(site, ids, (authors ?? []).map((a) => a.id)), {
        headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=3600', ...SECURITY_HEADERS },
      });
    }
    if (path === '/works' || path === '/works/') {
      const t = `さがす｜${BRAND}`;
      return html(env, reqOrigin, {
        title: t,
        meta: metaTags({ title: t, desc: '題名・著者・冒頭の一行から、短編小説をさがす。', url: `${site}/works`, image: `${site}/og/default.png`, type: 'website', imageAlt: BRAND }),
      });
    }
    if (path === '/about' || path === '/about/') {
      const t = `SEREALについて｜${BRAND}`;
      return html(env, reqOrigin, {
        title: t,
        meta: metaTags({ title: t, desc: 'SEREALの出典・ライセンス・プライバシーについて。', url: `${site}/about`, image: `${site}/og/default.png`, type: 'website', imageAlt: BRAND }),
      });
    }
    const legal = LEGAL_PAGES[path.replace(/\/$/, '') || '/'];
    if (legal) {
      const t = `${legal.title}｜${BRAND}`;
      return html(env, reqOrigin, {
        title: t,
        meta: metaTags({ title: t, desc: legal.desc, url: `${site}${path.replace(/\/$/, '')}`, image: `${site}/og/default.png`, type: 'website', imageAlt: BRAND }),
      });
    }
    const acc = ACCOUNT_PAGES[path.replace(/\/$/, '')] ?? (/^\/write\/p-[a-z0-9]+\/?$/.test(path) ? '作品を直す' : undefined);
    if (acc) {
      return html(env, reqOrigin, { title: `${acc}｜${BRAND}`, meta: '<meta name="robots" content="noindex" />', skeleton: SHELF_SKELETON });
    }
    const um = /^\/users\/([^/]+)\/?$/.exec(path);
    if (um) {
      let handle: string;
      try {
        handle = decodeURIComponent(um[1]);
      } catch {
        handle = '';
      }
      const u = handle ? await userMeta(env, handle) : null;
      if (!u) return html(env, reqOrigin, { title: `見つかりません｜${BRAND}`, meta: '<meta name="robots" content="noindex" />', skeleton: SHELF_SKELETON, status: env.DB ? 404 : 503 });
      const t = `${u.name}（@${u.handle}）`;
      return html(env, reqOrigin, {
        title: `${t}｜${BRAND}`,
        meta: metaTags({ title: t, desc: u.bio || `${u.name}さんがSEREALに投稿した作品`, url: `${site}/users/${encodeURIComponent(u.handle)}`, image: `${site}/og/default.png`, type: 'profile', imageAlt: BRAND }),
        skeleton: SHELF_SKELETON,
      });
    }
    const am = /^\/authors\/([^/]+)\/?$/.exec(path);
    if (am) {
      let id: string;
      try {
        id = decodeURIComponent(am[1]);
      } catch {
        id = '';
      }
      const authors = await authorsMeta(env, reqOrigin);
      const a = authors?.find((x) => x.id === id);
      if (authors && !a) {
        return html(env, reqOrigin, { title: `見つかりません｜${BRAND}`, meta: '<meta name="robots" content="noindex" />', status: 404 });
      }
      const t = a ? `${a.name}｜${BRAND}` : BRAND;
      return html(env, reqOrigin, {
        title: t,
        meta: metaTags({
          title: a ? a.name : BRAND,
          desc: a ? authorDesc(a) : '日本語の短編小説を、最初の一行から。',
          url: `${site}/authors/${encodeURIComponent(id)}`,
          image: `${site}/og/default.png`,
          type: 'profile',
          imageAlt: BRAND,
        }),
      });
    }
    const rm = /^\/read\/([^/]+)\/?$/.exec(path);
    if (rm) {
      let id: string;
      try {
        id = decodeURIComponent(rm[1]);
      } catch {
        id = '';
      }
      if (isPostId(id)) {
        const pm = await postMeta(env, id);
        if (pm.status !== 'ok' || !pm.row) {
          return html(env, reqOrigin, {
            title: `${pm.status === 'withdrawn' ? '公開停止中' : '見つかりません'}｜${BRAND}`,
            meta: '<meta name="robots" content="noindex" />',
            skeleton: READ_SKELETON,
            status: pm.status === 'withdrawn' ? 410 : 404,
          });
        }
        const r = pm.row;
        const title = `${r.title} — ${r.name}`;
        const lead = inServiceRegion(req, env) ? leadOf(postBlocks(r.body)) : '';
        return html(env, reqOrigin, {
          title: `${title}｜${BRAND}`,
          meta: metaTags({ title, desc: lead || `${r.name}「${r.title}」を冒頭から読む`, url: `${site}/read/${id}`, image: `${site}/og/default.png`, type: 'article', imageAlt: BRAND }),
          skeleton: READ_SKELETON,
        });
      }
      const m = await loadManifest(env);
      const entry = m?.works[id];
      const a = availability(m, id, countryOf(req, env), env);
      if (!entry || a === 'notfound') {
        return html(env, reqOrigin, {
          title: `見つかりません｜${BRAND}`,
          meta: '<meta name="robots" content="noindex" />',
          skeleton: READ_SKELETON,
          status: 404,
        });
      }
      if (a === 'withdrawn') {
        return html(env, reqOrigin, {
          title: `公開停止中｜${BRAND}`,
          meta: `<meta name="robots" content="noindex" />\n    <meta name="description" content="${esc(WITHDRAWN_MESSAGE)}" />`,
          skeleton: READ_SKELETON,
          status: 410,
        });
      }
      const title = `${entry.title} — ${entry.author}`;
      // 本文の冒頭は配信地域内のリクエストにだけ入れる（地域外・取得できないときは題名と著者だけ）
      const lead = a === 'ok' ? await leadFor(req, env, id) : '';
      return html(env, reqOrigin, {
        title: `${title}｜${BRAND}`,
        meta: metaTags({
          title,
          desc: lead || `${entry.author}「${entry.title}」を冒頭から読む`,
          url: `${site}/read/${encodeURIComponent(id)}`,
          image: `${site}/og/${encodeURIComponent(id)}.png`,
          type: 'article',
          imageAlt: `${entry.title}　${entry.author}`,
        }),
        skeleton: READ_SKELETON,
      });
    }

    // 静的アセット以外の未知のパス
    const asset = await env.ASSETS.fetch(req);
    if (asset.status !== 404) return asset;
    return html(env, reqOrigin, { title: `見つかりません｜${BRAND}`, meta: '<meta name="robots" content="noindex" />', status: 404 });
  },
};
