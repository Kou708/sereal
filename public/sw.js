/*
 * SEREAL Service Worker
 * 版（__SW_VERSION__）は Worker が配信時に「コミット＋index.html の内容ハッシュ」へ置き換える。
 *
 * - アプリ本体（HTML・ハッシュ付きアセット・作品一覧・作家データ・推薦データ）は shell キャッシュ（版ごと）。activate で旧版を削除。
 * - HTML（ナビゲーション）: ネットワーク優先。失敗・遅延時のみキャッシュ（なければキャッシュ済みの「/」）。
 * - /assets/*（ファイル名にハッシュ）: キャッシュ優先。
 * - 作品の全文 JSON: ネットワーク優先で、開いたものだけ works キャッシュ（版をまたいで保持）に入れ、オフライン時に使う。
 *   初回に全作品を取得しない。保存した作品は、ページから { type: 'cache-works', ids } を送ると取得してキャッシュする。
 * - 作品一覧・全文が 410（公開停止）・451（配信地域外）・404 を返したら、キャッシュからも消す。
 * - /api/* と、上記以外はキャッシュしない（Service Worker は介入しない）。
 */
const VERSION = '__SW_VERSION__';
const SHELL = `sereal-shell-${VERSION}`;
const WORKS = 'sereal-works';
const NAV_TIMEOUT_MS = 4000;

const DATA_FILES = ['/data/v1/index.json', '/data/v1/authors.json', '/data/v1/recs.json'];
const CORE = ['/manifest.webmanifest', '/favicon.svg', '/icon-192.png'];

/** HTML から同一オリジンのハッシュ付きアセットを取り出す */
function assetsOf(html) {
  const out = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)) out.add(m[1]);
  return [...out];
}

async function putIfOk(cache, req, res) {
  if (res && res.ok && res.type !== 'opaque') await cache.put(req, res.clone());
  return res;
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL);
      const res = await fetch('/', { cache: 'no-cache' });
      if (!res.ok) throw new Error(`shell ${res.status}`);
      const html = await res.clone().text();
      await cache.put('/', res);
      await Promise.all(assetsOf(html).map((u) => cache.add(u)));
      // 無くても致命的でないもの（作家データは未生成の場合がある）
      await Promise.all([...DATA_FILES, ...CORE].map((u) => cache.add(u).catch(() => undefined)));
      await self.skipWaiting();
    })(),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k.startsWith('sereal-shell-') && k !== SHELL).map((k) => caches.delete(k)));
      await self.clients.claim();
    })(),
  );
});

async function networkFirst(req, cacheName, timeoutMs) {
  const cache = await caches.open(cacheName);
  try {
    const ctrl = timeoutMs ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : 0;
    try {
      const res = await fetch(req, ctrl ? { signal: ctrl.signal } : undefined);
      // 公開停止（410）・配信地域外（451）・削除（404）になったものは、手元の控えも消す
      if (res.status === 410 || res.status === 451 || res.status === 404) {
        await cache.delete(req);
        return res;
      }
      return await putIfOk(cache, req, res);
    } finally {
      if (timer) clearTimeout(timer);
    }
  } catch (e) {
    const hit = await cache.match(req, { ignoreSearch: false });
    if (hit) return hit;
    throw e;
  }
}

async function navigate(req) {
  const shell = await caches.open(SHELL);
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), NAV_TIMEOUT_MS);
    try {
      const res = await fetch(req, { signal: ctrl.signal });
      // 成功した HTML は URL ごとに保存（オフラインで同じ URL を開き直せる）。エラー応答は保存しない
      if (res.ok) await shell.put(req.url, res.clone());
      return res;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return (await shell.match(req.url)) || (await shell.match('/')) || Response.error();
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  if (p.startsWith('/api/') || p === '/sw.js' || p === '/sitemap.xml' || p === '/robots.txt') return;

  if (req.mode === 'navigate') {
    event.respondWith(navigate(req));
    return;
  }
  if (p.startsWith('/assets/')) {
    event.respondWith(
      caches.open(SHELL).then(async (c) => (await c.match(req)) || putIfOk(c, req, await fetch(req))),
    );
    return;
  }
  if (p.startsWith('/data/v1/works/')) {
    event.respondWith(networkFirst(req, WORKS));
    return;
  }
  if (DATA_FILES.includes(p) || CORE.includes(p) || p.startsWith('/portraits/')) {
    event.respondWith(networkFirst(req, SHELL));
  }
});

self.addEventListener('message', (event) => {
  const d = event.data;
  if (!d || d.type !== 'cache-works' || !Array.isArray(d.ids)) return;
  event.waitUntil(
    (async () => {
      const cache = await caches.open(WORKS);
      for (const id of d.ids.slice(0, 200)) {
        if (typeof id !== 'string' || !/^[A-Za-z0-9_-]+$/.test(id)) continue;
        const u = `/data/v1/works/${id}.json`;
        if (await cache.match(u)) continue;
        await cache.add(u).catch(() => undefined);
      }
    })(),
  );
});
