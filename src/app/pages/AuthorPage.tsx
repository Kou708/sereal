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
        {a?.portrait ? (
          <details className="pg-credit pg-portrait-info">
            <summary>肖像の出典：{a.portrait.sourceName ?? a.portrait.credit}（出典URL・加工内容）</summary>
            <dl>
              <div>
                <dt>原典URL</dt>
                <dd>
                  <a href={a.portrait.sourceUrl} target="_blank" rel="noopener noreferrer">
                    {a.portrait.sourceUrl}
                  </a>
                </dd>
              </div>
              {a.portrait.originalMaterial && (
                <div>
                  <dt>掲載資料</dt>
                  <dd>
                    <a href={a.portrait.originalMaterial} target="_blank" rel="noopener noreferrer">
                      {a.portrait.originalMaterial}
                    </a>
                  </dd>
                </div>
              )}
              {a.portrait.copyrightStatus && (
                <div>
                  <dt>著作権</dt>
                  <dd>{a.portrait.copyrightStatus}</dd>
                </div>
              )}
              <div>
                <dt>ライセンス</dt>
                <dd>{a.portrait.license}</dd>
              </div>
              {a.portrait.commercialUse && (
                <div>
                  <dt>商用利用</dt>
                  <dd>
                    {a.portrait.commercialUse.allowed ? '可' : '不可'}（
                    <a href={a.portrait.commercialUse.basisUrl} target="_blank" rel="noopener noreferrer">
                      利用条件
                    </a>
                    ）
                  </dd>
                </div>
              )}
              {a.portrait.processing && (
                <div>
                  <dt>SEREALによる加工</dt>
                  <dd>{a.portrait.processing}</dd>
                </div>
              )}
              {a.portrait.checkedAt && (
                <div>
                  <dt>権利確認日</dt>
                  <dd>{a.portrait.checkedAt.slice(0, 10)}</dd>
                </div>
              )}
            </dl>
          </details>
        ) : (
          a && <p className="pg-credit">肖像：権利を確認できる画像がないため、名前の頭文字を表示しています。</p>
        )}
      </div>
    </PageShell>
  );
}
