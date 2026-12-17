import { useLayoutEffect } from 'react';
import { PageShell } from './PageShell';
import { WorkRow } from './WorkRow';
import { Avatar } from './Avatar';
import { lifeSpan, type ResolvedAuthor } from './lib';

/** 著者ページ。経歴文は載せない（青空文庫の作家カードで確認できる事実と、肖像の出典だけ） */
export function AuthorPage({ r, onBack, onOpen }: { r: ResolvedAuthor; onBack: () => void; onOpen: (id: string) => void }) {
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [r.id]);
  const a = r.author;
  const span = a ? lifeSpan(a) : null;
  return (
    <PageShell
      title={r.name}
      onBack={onBack}
      side={<Avatar name={r.name} author={a} size={96} />}
      sub={
        <div className="pg-author-meta">
          {a?.kana && <div className="pg-kana">{a.kana}</div>}
          {span && <div className="pg-span">{span}</div>}
        </div>
      }
    >
      <h2 className="pg-h2">収録作品（{r.works.length}）</h2>
      <ul className="pg-rows">
        {r.works.map((w) => (
          <WorkRow key={w.id} w={w} author={a ?? undefined} onOpen={onOpen} showAuthor={false} />
        ))}
      </ul>
      <div className="pg-foot">
        {a?.aozoraUrl && (
          <p>
            <a className="pg-ext" href={a.aozoraUrl} target="_blank" rel="noopener noreferrer">
              青空文庫の作家ページ（別タブで開きます）
            </a>
          </p>
        )}
        {a?.portrait && (
          <p className="pg-credit">
            肖像: {a.portrait.credit}（{a.portrait.license}）
            <a className="pg-ext" href={a.portrait.sourceUrl} target="_blank" rel="noopener noreferrer">
              出典
            </a>
          </p>
        )}
      </div>
    </PageShell>
  );
}
