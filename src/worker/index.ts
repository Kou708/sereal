/**
 * SEREAL Worker
 * - HTMLルート（/、/shelf、/read/:id）に、JavaScript実行前から作品別のメタ情報とスケルトンを入れて返す
 * - 静的アセット（本文JSON、推薦データ、OG画像）は ASSETS から配信
 * - 一般公開の推論APIは持たない。/api/* は health 以外 404
 */
import type { Block } from '../shared/types';
import { parentText } from '../shared/text';
/** 静的アセットのバインディング（Fetcher の必要部分だけ） */
export interface AssetFetcher {
  fetch(req: Request): Promise<Response>;
}

export interface Env {
  ASSETS: AssetFetcher;
  /** 公開先の絶対URL（例: https://sereal.example.workers.dev）。未設定ならリクエストのオリジン */
  SITE_ORIGIN?: string;
  ENVIRONMENT?: string;
  /** デプロイしたコミット（wrangler deploy --var COMMIT:<sha>）。本番とコミットの対応確認用 */
  COMMIT?: string;
}

interface Meta {
  id: string;
  title: string;
  author: string;
  lead: string;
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

const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'x-frame-options': 'DENY',
};

let metaCache: { at: number; map: Map<string, Meta> } | null = null;

async function worksMeta(env: Env, origin: string): Promise<Map<string, Meta>> {
  if (metaCache && Date.now() - metaCache.at < 60_000) return metaCache.map;
  const res = await env.ASSETS.fetch(new Request(`${origin}/data/v1/index.json`));
  if (!res.ok) throw new Error(`index ${res.status}`);
  const ix = (await res.json()) as { works: (Omit<Meta, 'lead'> & { opening: Block[] })[] };
  const map = new Map(ix.works.map((w) => [w.id, { id: w.id, title: w.title, author: w.author, lead: leadOf(w.opening) }]));
  metaCache = { at: Date.now(), map };
  return map;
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

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return new Response('Method Not Allowed', { status: 405, headers: { allow: 'GET, HEAD', ...SECURITY_HEADERS } });
    }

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
    const m = /^\/read\/([^/]+)\/?$/.exec(path);
    if (m) {
      let id: string;
      try {
        id = decodeURIComponent(m[1]);
      } catch {
        id = '';
      }
      const map = await worksMeta(env, reqOrigin);
      const w = map.get(id);
      if (!w) {
        return html(env, reqOrigin, {
          title: `見つかりません｜${BRAND}`,
          meta: '<meta name="robots" content="noindex" />',
          skeleton: READ_SKELETON,
          status: 404,
        });
      }
      const title = `${w.title} — ${w.author}`;
      return html(env, reqOrigin, {
        title: `${title}｜${BRAND}`,
        meta: metaTags({
          title,
          desc: w.lead || `${w.author}「${w.title}」を冒頭から読む`,
          url: `${site}/read/${encodeURIComponent(w.id)}`,
          image: `${site}/og/${encodeURIComponent(w.id)}.png`,
          type: 'article',
          imageAlt: `${w.title}　${w.author}`,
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
