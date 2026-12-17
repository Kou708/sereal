import { useEffect, useRef, type ReactNode } from 'react';
import { IconBack } from '../Icons';

/** 新ページ共通の枠: 戻る・ワードマーク・見出し。表示時に見出しへフォーカスを移す */
export function PageShell({ title, onBack, children, wide, side, sub }: { title: string; onBack: () => void; children: ReactNode; wide?: boolean; side?: ReactNode; sub?: ReactNode }) {
  const h = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    h.current?.focus({ preventScroll: true });
  }, []);
  return (
    <main className={`pg${wide ? ' pg-wide' : ''}`}>
      <div className="pg-top">
        <button type="button" className="btn icon" aria-label="戻る" onClick={onBack}>
          <IconBack />
        </button>
        <span className="pg-mark">SEREAL</span>
      </div>
      <div className={side ? 'pg-head' : undefined}>
        {side}
        <div>
          <h1 ref={h} tabIndex={-1} className="pg-h1">
            {title}
          </h1>
          {sub}
        </div>
      </div>
      {children}
    </main>
  );
}
