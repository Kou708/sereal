import { PageShell } from './PageShell';
import { LegalLinks } from './LegalPages';
import type { Author } from './types';
import type { PageWork } from './lib';

const ISSUES = 'https://github.com/Kou708/sereal/issues';

/** SEREALについて。何ができるか・出典とライセンス・プライバシー・連絡先を事実だけで短く */
export function AboutPage({ works, authors, onBack, onNavigate }: { works: PageWork[]; authors: Author[]; onBack: () => void; onNavigate: (path: string) => void }) {
  const authorCount = authors.length > 0 ? authors.length : new Set(works.map((w) => w.author)).size;
  const credited = authors.filter((a) => a.portrait);
  return (
    <PageShell title="SEREALについて" onBack={onBack}>
      <p className="pg-stat" aria-label="収録数">
        収録 {works.length}作品・{authorCount}作家
      </p>

      <section className="pg-sec" aria-labelledby="ab-what">
        <h2 id="ab-what" className="pg-h2">
          できること
        </h2>
        <p>作品の冒頭を一作ずつ縦に読み、気になった作品をそのまま最後まで読めます。ログインは要りません。保存、履歴、読書位置、気に入った一文、文字の大きさと配色は、この端末の中にだけ残ります。</p>
      </section>

      <section className="pg-sec" aria-labelledby="ab-src">
        <h2 id="ab-src" className="pg-h2">
          出典とライセンス
        </h2>
        <ul className="pg-list">
          <li>
            作品本文は、著作権の保護期間が満了した作品で、<a href="https://www.aozora.gr.jp/" target="_blank" rel="noopener noreferrer">青空文庫</a>
            の公開ファイルを元にしています。入力・校正は青空文庫の作業者によるものです。底本や作業者、元ファイルへのリンク、このサイトでの加工内容は、各作品の「作品情報・出典」で確認できます。作品は日本国内向けに配信しています。
          </li>
          <li>
            青空文庫の書誌データは
            <a href="https://creativecommons.org/licenses/by/4.0/deed.ja" target="_blank" rel="noopener noreferrer">
              クリエイティブ・コモンズ 表示 4.0 国際（CC BY 4.0）
            </a>
            で提供されています。
          </li>
          <li>
            このサイトのコードは
            <a href="https://github.com/Kou708/sereal" target="_blank" rel="noopener noreferrer">
              MIT License
            </a>
            で公開しています。
          </li>
        </ul>
        {credited.length > 0 && (
          <>
            <h3 className="pg-h3">肖像写真の出典</h3>
            <ul className="pg-list pg-credits">
              {credited.map((a) => (
                <li key={a.id}>
                  {a.name}: {a.portrait!.credit}（{a.portrait!.license}）
                  <a className="pg-ext" href={a.portrait!.sourceUrl} target="_blank" rel="noopener noreferrer">
                    出典
                  </a>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="pg-sec" aria-labelledby="ab-priv">
        <h2 id="ab-priv" className="pg-h2">
          プライバシー
        </h2>
        <ul className="pg-list">
          <li>保存、履歴、読書位置、一文、設定は、この端末のブラウザ内にだけ保存します。サーバーへ送りません。</li>
          <li>読むためのアカウント登録は要りません。作品の投稿とフォローだけ、Googleでのログインと招待コードが必要です（Googleから受け取るのはアカウントの識別子だけです）。</li>
          <li>解析ツール、広告は使っていません。</li>
          <li>ページを配信するサーバー（Cloudflare）には、アクセスした日時やURLなど、一般的なアクセスログが残ることがあります。</li>
          <li>端末のデータは、本棚から書き出し・読み込み・全消去ができます。</li>
        </ul>
      </section>

      <section className="pg-sec" aria-labelledby="ab-contact">
        <h2 id="ab-contact" className="pg-h2">
          お問い合わせ
        </h2>
        <p>
          不具合やご意見は
          <a href={ISSUES} target="_blank" rel="noopener noreferrer">
            GitHub Issues
          </a>
          へお寄せください（別タブで開きます）。
        </p>
      </section>

      <h2 className="pg-h2">規約とポリシー</h2>
      <LegalLinks current="about" onNavigate={onNavigate} />
    </PageShell>
  );
}
