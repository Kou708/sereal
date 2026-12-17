import { useEffect, useRef } from 'react';

/** 見つからないときの画面。発見画面とさがすへ戻れる */
export function NotFoundPage({ what, onFeed, onWorks }: { what: string; onFeed: () => void; onWorks: () => void }) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => h.current?.focus({ preventScroll: true }), []);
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
