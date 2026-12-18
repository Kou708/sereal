import { useEffect, useRef, useState } from 'react';
import { LoadError, loadWork } from '../../lib/data';

/** 見つからないときの画面。発見画面とさがすへ戻れる */
export function NotFoundPage({ what, onFeed, onWorks, workId, withdrawn: known }: { what: string; onFeed: () => void; onWorks: () => void; workId?: string; withdrawn?: boolean }) {
  const h = useRef<HTMLHeadingElement>(null);
  const [withdrawn, setWithdrawn] = useState(false);
  useEffect(() => h.current?.focus({ preventScroll: true }), []);
  // 作品一覧に無い作品は、公開停止中かどうかを確かめる（停止中なら 410 が返る）
  useEffect(() => {
    if (!workId || !/^[A-Za-z0-9_-]+$/.test(workId)) return;
    loadWork(`/data/v1/works/${workId}.json`).catch((e: unknown) => {
      if (e instanceof LoadError && e.kind === 'withdrawn') setWithdrawn(true);
    });
  }, [workId]);
  if (withdrawn || known) {
    return (
      <main className="state pg-nf">
        <span className="pg-mark">SEREAL</span>
        <h1 tabIndex={-1}>この作品は公開を停止しています</h1>
        <p>{known ? '投稿者による非公開、または運営による確認・公開停止のため、この作品は表示できません。' : '権利者からの申し出などにより、この作品の本文は表示できません。'}</p>
        <div className="row">
          <a className="btn pg-btn" href="/" onClick={(e) => (e.preventDefault(), onFeed())}>
            冒頭を読む
          </a>
          <a className="btn pg-btn" href="/works" onClick={(e) => (e.preventDefault(), onWorks())}>
            さがす
          </a>
        </div>
      </main>
    );
  }
  return (
    <main className="state pg-nf">
      <span className="pg-mark">SEREAL</span>
      <h1 ref={h} tabIndex={-1}>
        {what}が見つかりませんでした
      </h1>
      <p>URLが正しいか確認してください。</p>
      <div className="row">
        <a className="btn pg-btn" href="/" onClick={(e) => (e.preventDefault(), onFeed())}>
          冒頭を読む
        </a>
        <a className="btn pg-btn" href="/works" onClick={(e) => (e.preventDefault(), onWorks())}>
          さがす
        </a>
      </div>
    </main>
  );
}
