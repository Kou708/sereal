export type ShareResult = 'shared' | 'cancelled' | 'copied' | 'manual';

/** 作品ごとの固定URLを共有する。端末の共有が無ければコピー、コピーもできなければ手動コピー用に返す */
export async function shareUrl(url: string, title: string): Promise<ShareResult> {
  const nav = navigator as Navigator & { share?: (d: ShareData) => Promise<void>; canShare?: (d: ShareData) => boolean };
  if (typeof nav.share === 'function') {
    try {
      await nav.share({ title, url });
      return 'shared';
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') return 'cancelled';
      // 共有に失敗した場合はコピーへ
    }
  }
  try {
    if (!navigator.clipboard?.writeText) throw new Error('no clipboard');
    await navigator.clipboard.writeText(url);
    return 'copied';
  } catch {
    return 'manual';
  }
}

export const workUrl = (id: string) => `${location.origin}/read/${encodeURIComponent(id)}`;
