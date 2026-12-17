/** Service Worker の登録と、保存した作品の全文のオフライン用取得依頼 */

/** 本番ビルドのみ登録する（開発サーバーではキャッシュが邪魔になる） */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {
      /* 登録できなくても読書は通常どおり動く */
    });
  });
}

/** 保存した作品の全文を Service Worker に取得させる（オフラインで読めるようにする）。SW が無ければ何もしない */
export async function cacheWorksOffline(ids: string[]): Promise<void> {
  if (!('serviceWorker' in navigator) || ids.length === 0) return;
  const reg = await navigator.serviceWorker.getRegistration();
  reg?.active?.postMessage({ type: 'cache-works', ids });
}
