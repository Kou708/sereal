import { useEffect, useState } from 'react';

const Lines = ({ n }: { n: number }) => (
  <div className="skel-body">
    {Array.from({ length: n }, (_, i) => (
      <span key={i} className="skel-line" />
    ))}
  </div>
);

/** 初回データ未取得時の全画面スケルトン（index.html の静的な骨格と同じ配置） */
export function Skeleton({ kind }: { kind: 'feed' | 'read' | 'shelf' }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), 4000);
    return () => window.clearTimeout(t);
  }, []);
  return (
    <div className={`skel skel-${kind}`} aria-busy="true">
      {kind === 'feed' && (
        <div className="skel-top">
          <span className="skel-pill" />
        </div>
      )}
      {kind === 'shelf' ? (
        <div className="shelf">
          <span className="skel-line skel-title" />
          <span className="skel-line" />
          <span className="skel-line" />
          <span className="skel-line" />
        </div>
      ) : (
        <div className="page">
          <div className="work-head">
            <span className="skel-line skel-title" />
            <span className="skel-line skel-meta" />
          </div>
          <Lines n={9} />
        </div>
      )}
      {kind === 'feed' && (
        <div className="skel-bottom">
          <span className="skel-btn" />
          <span className="skel-btn skel-main" />
          <span className="skel-btn" />
        </div>
      )}
      <p className={slow ? 'skel-note' : 'sr-only'} role="status">
        {slow ? '読み込みに時間がかかっています' : '読み込み中'}
      </p>
    </div>
  );
}
