/**
 * 静的アセットを Worker スクリプトに同梱して配信するための AssetFetcher。
 *
 * 通常は Workers Static Assets（wrangler.jsonc の assets）で配信する。アセットのアップロード API を
 * 使えない環境からデプロイする場合に限り、scripts/embed-assets.ts が dist/ をこの形式に変換し、
 * wrangler.embed.jsonc でデプロイする。応答ヘッダーは public/_headers と同じ内容にそろえる。
 */
import type { AssetFetcher } from './index';

export interface EmbeddedAsset {
  /** 本文（base64） */
  b64: string;
  type: string;
  etag: string;
}

const BASE_HEADERS: Record<string, string> = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'content-security-policy':
    "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; font-src 'self'; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'",
};

/** public/_headers の Cache-Control と同じ規則 */
export function cacheControlFor(path: string): string {
  if (path.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  if (path.startsWith('/data/')) return 'public, max-age=0, must-revalidate';
  if (path.startsWith('/og/')) return 'public, max-age=3600';
  if (path.startsWith('/portraits/')) return 'public, max-age=86400';
  return 'public, max-age=0, must-revalidate';
}

function decode(b64: string): ArrayBuffer {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export function embeddedFetcher(files: Record<string, EmbeddedAsset>): AssetFetcher {
  const cache = new Map<string, ArrayBuffer>();
  return {
    async fetch(req: Request): Promise<Response> {
      const url = new URL(req.url);
      let path: string;
      try {
        path = decodeURIComponent(url.pathname);
      } catch {
        return new Response('Not Found', { status: 404, headers: BASE_HEADERS });
      }
      const f = Object.prototype.hasOwnProperty.call(files, path) ? files[path] : undefined;
      if (!f) return new Response('Not Found', { status: 404, headers: { 'content-type': 'text/plain; charset=utf-8', ...BASE_HEADERS } });
      const headers: Record<string, string> = { 'content-type': f.type, 'cache-control': cacheControlFor(path), etag: f.etag, ...BASE_HEADERS };
      const inm = req.headers.get('if-none-match');
      if (inm && inm.split(',').some((t) => t.trim() === f.etag)) return new Response(null, { status: 304, headers });
      if (req.method === 'HEAD') return new Response(null, { status: 200, headers });
      let body = cache.get(path);
      if (!body) {
        body = decode(f.b64);
        cache.set(path, body);
      }
      return new Response(body, { status: 200, headers });
    },
  };
}
