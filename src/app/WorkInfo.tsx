import type { Work } from '../shared/types';

const ext = { target: '_blank', rel: 'noopener noreferrer' } as const;
const CC_BY = 'https://creativecommons.org/licenses/by/4.0/deed.ja';
const REGION_NAMES: Record<string, string> = { JP: '日本' };
const ymd = (iso: string) => (iso ? iso.slice(0, 10) : '記載なし');
const or = (s: string, alt = '記載なし') => (s ? s : alt);

/** 作品の末尾の「作品情報・出典」。権利情報・底本・作業者・ファイルの日付・加工履歴・クレジット */
export function WorkInfo({ work }: { work: Work }) {
  const src = work.source;
  const r = work.rights;
  if (!src) return null;
  return (
    <details className="source">
      <summary>作品情報・出典</summary>
      <dl className="info">
        <div>
          <dt>作品</dt>
          <dd>
            {work.title}　{work.author}
            {r?.authorDied && `（${r.authorDied.slice(0, 4)}年没）`}
          </dd>
        </div>
        <div>
          <dt>初出</dt>
          <dd>{or(src.firstPublication)}</dd>
        </div>
        {r && (
          <>
            <div>
              <dt>翻訳者</dt>
              <dd>{r.translator.present ? r.translator.names.join('、') : 'なし（日本語の原著）'}</dd>
            </div>
            <div>
              <dt>著作権</dt>
              <dd>{r.copyright.state === 'expired' ? '保護期間満了（日本）' : '確認中'}。{r.copyright.detail}</dd>
            </div>
            <div>
              <dt>商用利用</dt>
              <dd>
                {r.commercialUse.allowed ? '可' : '不可'}（
                <a href={r.commercialUse.basisUrl} {...ext}>
                  根拠
                </a>
                ）
              </dd>
            </div>
            <div>
              <dt>配信地域</dt>
              <dd>{r.regions.map((c) => REGION_NAMES[c] ?? c).join('、')}</dd>
            </div>
            <div>
              <dt>権利確認日</dt>
              <dd>
                {ymd(r.checkedAt)}（根拠：
                {r.evidence.map((e, i) => (
                  <span key={e.url}>
                    {i > 0 && '・'}
                    <a href={e.url} {...ext}>
                      {e.label}
                    </a>
                  </span>
                ))}
                ）
              </dd>
            </div>
          </>
        )}
        <div>
          <dt>青空文庫の作品ID</dt>
          <dd>{src.aozoraWorkId}</dd>
        </div>
        {r?.teihon.map((t, i) => (
          <div key={i}>
            <dt>底本{r.teihon.length > 1 ? i + 1 : ''}</dt>
            <dd>
              {t.title}（{or(t.publisher)}、{or(t.firstEdition)}）
              {t.inputEdition && `／入力に使用：${t.inputEdition}`}
              {t.proofEdition && `／校正に使用：${t.proofEdition}`}
              {t.parentTitle && `／親本：${t.parentTitle}（${or(t.parentPublisher)}、${or(t.parentFirstEdition)}）`}
            </dd>
          </div>
        ))}
        {r && (
          <>
            <div>
              <dt>入力・校正</dt>
              <dd>
                入力：{or(r.inputBy)}／校正：{or(r.proofBy)}
              </dd>
            </div>
            <div>
              <dt>ファイル</dt>
              <dd>
                青空文庫での公開 {or(r.files.aozoraPublished)}／最終更新 {or(r.files.aozoraUpdated)}
              </dd>
            </div>
          </>
        )}
      </dl>
      <p>
        本文は
        <a href={src.cardUrl} {...ext}>
          青空文庫の図書カード
        </a>
        からリンクされた
        <a href={src.fileUrl} {...ext}>
          XHTMLファイル
        </a>
        を元にしています（取得 {ymd(src.fetchedAt)}）。取得したファイルは改変せずに保管し、表示には別に作った表示用データを使っています。
      </p>
      <p>原文のファイル末尾の記載：</p>
      <div className="bib">{src.bibliography.join('\n')}</div>
      <p>このサイトでの加工：</p>
      {r && r.processing.length > 0 ? (
        <ul>
          {r.processing.map((e) => (
            <li key={e.at}>
              {ymd(e.at)}：{e.steps.join('。')}
            </li>
          ))}
        </ul>
      ) : (
        <ul>
          {src.processing.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
      )}
      {src.notationNotes.length > 0 && <div className="bib">{src.notationNotes.join('\n')}</div>}
      <p>
        図書カード・書誌データは青空文庫により
        <a href={CC_BY} {...ext}>
          クリエイティブ・コモンズ 表示 4.0
        </a>
        で提供されています。「青空文庫」の名称は出所表示として用いており、青空文庫の関与・認知・許可を示すものではありません。本文はAIで生成・要約・現代語訳していません。
      </p>
      <p>
        <a href="/copyright">著作権と出典について</a>
      </p>
    </details>
  );
}
