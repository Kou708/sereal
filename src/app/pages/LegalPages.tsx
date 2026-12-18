import type { ReactNode } from 'react';
import { ISSUES_URL, OPERATOR, PENDING } from '../../shared/operator';
import { PageShell } from './PageShell';

export type LegalKey = 'terms' | 'privacy' | 'copyright' | 'contact' | 'commerce';

export const LEGAL_PATHS: Record<LegalKey, string> = {
  terms: '/terms',
  privacy: '/privacy',
  copyright: '/copyright',
  contact: '/contact',
  commerce: '/legal/commerce',
};

export const LEGAL_TITLES: Record<LegalKey, string> = {
  terms: '利用規約',
  privacy: 'プライバシーポリシー',
  copyright: '著作権と出典',
  contact: 'お問い合わせ・権利者の方へ',
  commerce: '特定商取引法に基づく表記',
};

export function legalKeyOf(path: string): LegalKey | null {
  const p = path.replace(/\/$/, '');
  return (Object.keys(LEGAL_PATHS) as LegalKey[]).find((k) => LEGAL_PATHS[k] === p) ?? null;
}

const ext = { target: '_blank', rel: 'noopener noreferrer' } as const;
const AOZORA_RULE = 'https://www.aozora.gr.jp/guide/kijyunn.html';
const CC_BY = 'https://creativecommons.org/licenses/by/4.0/deed.ja';
const NDL = 'https://www.ndl.go.jp/portrait/';

function Sec({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section className="pg-sec" aria-labelledby={id}>
      <h2 id={id} className="pg-h2">
        {title}
      </h2>
      {children}
    </section>
  );
}

/** 値があれば値、なければ「未定」 */
const v = (x: string | null) => x ?? PENDING;

function Contact({ value }: { value: string | null }) {
  if (!value) return <>{PENDING}</>;
  if (/^https?:\/\//.test(value))
    return (
      <a href={value} {...ext}>
        {value}
      </a>
    );
  return <a href={`mailto:${value}`}>{value}</a>;
}

function Draft({ children }: { children: ReactNode }) {
  return (
    <p className="pg-draft" role="note">
      {children}
    </p>
  );
}

function LegalLinks({ current, onNavigate }: { current: LegalKey | 'about'; onNavigate: (path: string) => void }) {
  const items: [string, string][] = [
    ['/about', 'SEREALについて'],
    ...(Object.keys(LEGAL_PATHS) as LegalKey[]).map((k) => [LEGAL_PATHS[k], LEGAL_TITLES[k]] as [string, string]),
  ];
  return (
    <nav className="pg-sec pg-legal-nav" aria-label="規約とポリシー">
      <ul className="pg-list">
        {items
          .filter(([p]) => p !== (current === 'about' ? '/about' : LEGAL_PATHS[current]))
          .map(([p, t]) => (
            <li key={p}>
              <a
                href={p}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(p);
                }}
              >
                {t}
              </a>
            </li>
          ))}
      </ul>
    </nav>
  );
}

export { LegalLinks };

function Terms() {
  return (
    <>
      <Draft>この規約は草案です。運営者・施行日・準拠法など未確定の項目は、確定後に記載します。</Draft>
      <Sec id="t-1" title="1. 適用">
        <p>この規約は、SEREAL（以下「本サービス」）の利用について定めます。本サービスを利用した時点で、この規約に同意したものとします。</p>
        <p>運営者：{v(OPERATOR.name)}</p>
      </Sec>
      <Sec id="t-2" title="2. 本サービスの内容">
        <ul className="pg-list">
          <li>著作権の保護期間が満了した日本語の短編小説（以下「収録作品」）を、青空文庫の公開ファイルを元に閲覧できます。</li>
          <li>利用者が書いた掌編・短編小説（以下「投稿作品」）を投稿し、閲覧できます。</li>
          <li>現在は無料で提供しています。閲覧・保存・通報にアカウントは要りません。</li>
          <li>日本国内向けのサービスです。日本国外からは作品を表示できません。</li>
        </ul>
      </Sec>
      <Sec id="t-2a" title="2の2. アカウント">
        <ul className="pg-list">
          <li>作品の投稿と書き手のフォローには、Googleアカウントでのログインと、招待コードによるアカウントの作成が必要です（現在は招待制です）。</li>
          <li>ユーザー名・表示名・自己紹介は、ほかの利用者に公開されます。他人になりすます名前や、本名・連絡先などの個人情報は使わないでください。</li>
          <li>アカウントは本人だけが使えます。アカウントの画面からいつでも退会でき、退会するとアカウント・投稿作品・フォローを削除します。</li>
          <li>この規約に反する利用があったときは、事前の通知なく投稿作品の公開停止やアカウントの利用停止を行うことがあります。</li>
        </ul>
      </Sec>
      <Sec id="t-2b" title="2の3. 投稿作品">
        <ul className="pg-list">
          <li>投稿できるのは、自分で書いた作品です。他人の作品・歌詞・文章などを無断で含めないでください。</li>
          <li>投稿作品の著作権は投稿者に残ります。投稿者は、本サービスの上で投稿作品を表示・配信すること（タイムライン・書き手のページ・共有用の表示を含む）を、本サービスに無償で許諾します。この許諾は、投稿者が作品を削除するか退会したときに終わります。</li>
          <li>AIを使って書いた場合は、投稿時にその程度を申告してください。申告は作品に表示されます。</li>
          <li>本サービスは投稿作品の内容を確認・保証しません。投稿作品についての責任は投稿者が負います。</li>
          <li>通報を受けた作品は、内容を確認するまで一覧に表示しないことがあります。権利の侵害やこの規約への違反を確認したときは、公開を停止します。</li>
        </ul>
      </Sec>
      <Sec id="t-3" title="3. 作品と表示内容">
        <ul className="pg-list">
          <li>作品の出典、権利確認の結果、本サービスでの加工内容は、各作品の「作品情報・出典」と「著作権と出典」のページに記載しています。</li>
          <li>作品は、権利者からの申し出や権利確認の結果により、予告なく公開を停止することがあります。</li>
          <li>「読了した人のコメント」はデモ用にAIで作成したサンプルです。実在の読者の投稿でも、原著者の文章でもありません。</li>
        </ul>
      </Sec>
      <Sec id="t-4" title="4. 禁止事項">
        <ul className="pg-list">
          <li>法令または公序良俗に反する行為</li>
          <li>本サービスのサーバーやネットワークに過度の負荷をかける行為、不正にアクセスする行為</li>
          <li>配信地域の制限を回避して作品データを取得する行為</li>
          <li>他人の著作権・プライバシー・名誉などの権利を侵害する投稿</li>
          <li>誹謗中傷・嫌がらせ、差別を助長する投稿、過度に性的・暴力的な投稿、犯罪を助長する投稿</li>
          <li>宣伝・勧誘・スパムを目的とする投稿、同じ内容のくり返しの投稿</li>
          <li>AIの使用について事実と異なる申告をすること</li>
          <li>不正な手段でアカウントを作成・利用する行為、招待コードを売買する行為</li>
          <li>本サービスの運営を妨げる行為</li>
        </ul>
      </Sec>
      <Sec id="t-5" title="5. サービスの変更・停止">
        <p>本サービスの内容は、予告なく変更・停止することがあります。</p>
      </Sec>
      <Sec id="t-6" title="6. 規約の変更">
        <p>この規約を変更するときは、このページで告知します。</p>
      </Sec>
      <Sec id="t-7" title="7. 準拠法・管轄">
        <p>{v(OPERATOR.jurisdiction)}</p>
      </Sec>
      <p className="pg-meta">施行日：{v(OPERATOR.termsEffectiveDate)}</p>
    </>
  );
}

function Privacy() {
  return (
    <>
      <Draft>このポリシーは、現在の本サービスの実際の動作を記載した草案です。運営者・連絡先・制定日は確定後に記載します。</Draft>
      <Sec id="p-1" title="運営者">
        <p>{v(OPERATOR.name)}</p>
      </Sec>
      <Sec id="p-2" title="端末の中にだけ保存する情報">
        <p>次の情報は、お使いのブラウザの中（IndexedDB など）にだけ保存し、サーバーへは送りません。本棚から書き出し・読み込み・全消去ができます。ログインしても、これらはサーバーへ送りません。</p>
        <ul className="pg-list">
          <li>保存した作品、閲覧履歴、読了履歴、読書位置</li>
          <li>残した一文、自分のコメント</li>
          <li>文字の大きさ・行間・書体・紙の色などの設定</li>
        </ul>
      </Sec>
      <Sec id="p-2a" title="アカウントを作った場合にサーバーへ保存する情報">
        <p>作品の投稿・フォローのためにアカウントを作った場合だけ、次の情報を本サービスのデータベース（Cloudflare D1）に保存します。</p>
        <ul className="pg-list">
          <li>Googleアカウントの識別子（アカウントを区別するための番号）。メールアドレス・氏名・写真はGoogleに要求せず、受け取りません。</li>
          <li>ユーザー名・表示名・自己紹介（公開されます）</li>
          <li>投稿した作品と、その投稿・更新の日時、AIの使用の申告（公開されます）</li>
          <li>フォローの関係（人数だけを公開します）</li>
          <li>アカウントを作成した日時、同意した利用規約の版、使った招待コードの記録（招待コードそのものは保存しません）</li>
          <li>ログイン状態を保つための Cookie（ログイン中のみ。追跡や広告には使いません）</li>
        </ul>
        <p>退会すると、アカウント・投稿作品・フォローの記録を削除します。</p>
      </Sec>
      <Sec id="p-2b" title="通報">
        <p>通報の内容（対象の作品・理由・補足）を保存します。ログインして通報した場合は通報したアカウントも記録しますが、相手には知らせません。ログインせずに通報した場合、通報者を特定する情報（IPアドレスなど）は保存しません。退会すると、通報者の記録は消し、通報の内容だけを残します。</p>
      </Sec>
      <Sec id="p-3" title="配信サーバーが受け取る情報">
        <ul className="pg-list">
          <li>本サービスは Cloudflare を通じて配信しています。ページや作品データを読み込むとき、IPアドレス、日時、URL、ブラウザの種類などの一般的な通信の情報が Cloudflare に送られ、ログとして記録されることがあります。</li>
          <li>作品の配信地域（日本国内）を判定するため、Cloudflare がIPアドレスから判定した国の情報を使います。本サービスがこの情報を個人と結び付けて保存することはありません。</li>
        </ul>
      </Sec>
      <Sec id="p-4" title="使っていないもの">
        <ul className="pg-list">
          <li>アクセス解析ツール、広告、Cookie による追跡は使っていません。</li>
          <li>「この作品・この書き手の作品を表示しない」の設定は、お使いのブラウザの中にだけ保存します。</li>
          <li>「この書き出しに近い作品」は、作品の本文からあらかじめ計算したものです。利用者の履歴や個人情報をAIに送ることはありません。</li>
        </ul>
      </Sec>
      <Sec id="p-5" title="お問い合わせ">
        <p>
          <Contact value={OPERATOR.contact} />
        </p>
      </Sec>
      <p className="pg-meta">制定日：{v(OPERATOR.privacyEffectiveDate)}</p>
    </>
  );
}

function Copyright({ workCount }: { workCount: number | null }) {
  return (
    <>
      <Sec id="c-1" title="収録の方針">
        <ul className="pg-list">
          <li>青空文庫で公開されている、著作権の保護期間が満了した作品だけを収録します。無料で公開されていても、著作権が存続している作品は収録しません。</li>
          <li>日本人作家による日本語の原著を対象にします。翻訳作品、共同著作物（著者が複数、または編者・校訂者などの関与者がいる作品）、権利関係を確認できない作品は収録しません。</li>
          <li>著者の没年だけでは判断せず、作品ごとに権利情報を確認します。確認が完了していない作品は公開しません。</li>
          {workCount !== null && <li>現在の収録数：{workCount}作品</li>}
        </ul>
      </Sec>
      <Sec id="c-2" title="作品ごとの権利確認">
        <p>作品ごとに、青空文庫の「作家別作品一覧（CSV）」と図書カードから次の項目を確認し、記録しています。</p>
        <ul className="pg-list">
          <li>作品著作権フラグと、関係するすべての人物の人物著作権フラグが「なし」であること</li>
          <li>図書カードに著作権存続の表示がないこと</li>
          <li>著者が1人で、翻訳者・編者などの関与者がいないこと、原題の記載がないこと</li>
          <li>著者の没年から、日本での保護期間の満了を確かめられること</li>
          <li>底本と入力者の記載があること</li>
        </ul>
        <p>
          記録する項目：著作者名、没年、翻訳者の有無、著作権の状態、商用利用の可否、配信可能地域、権利確認日、確認の根拠URL、青空文庫の作品ID、底本、入力者・校正者、ファイルの公開日と更新日、原文の加工履歴。各作品の末尾にある「作品情報・出典」で確認できます。
        </p>
        <p>
          商用利用の可否は、青空文庫の
          <a href={AOZORA_RULE} {...ext}>
            収録ファイルの取り扱い規準
          </a>
          （著作権の切れている作品のファイルは、有償・無償であるかを問わず、自由に複製・再配布できる）を根拠にしています。
        </p>
      </Sec>
      <Sec id="c-3" title="原文と表示用データ">
        <ul className="pg-list">
          <li>青空文庫から取得したファイルは、改変せずに非公開の保管領域へ保存しています。</li>
          <li>画面に表示するのは、原文から別に作った表示用データです。字句の変更・現代語化・要約は行っていません。加工の内容は作品ごとに記載しています。</li>
          <li>作品の本文は、権利確認が完了した作品だけを、日本国内からのアクセスに限って配信しています。</li>
        </ul>
      </Sec>
      <Sec id="c-4" title="AIを使った機能との区別">
        <ul className="pg-list">
          <li>収録作品の本文は原文だけです。AIによる要約・解説・現代語訳は表示していません。AIが作った文章を原著者の文章として表示することはありません。</li>
          <li>「この書き出しに近い作品」は、AI（Cloudflare Workers AI の埋め込みモデル）で作品の冒頭の近さを計算して選んでいます。文章は生成していません。</li>
          <li>「読了した人のコメント」はデモ用にAIで作成したサンプルです。本文とは別の画面に、その旨を明記して表示しています。</li>
        </ul>
      </Sec>
      <Sec id="c-4a" title="投稿作品">
        <ul className="pg-list">
          <li>利用者が投稿した作品の著作権は、それぞれの投稿者にあります。収録作品と区別できるよう、投稿作品には掌編・短編の種別と書き手のページへのリンクを表示し、「作品情報」に投稿者と投稿日を記載しています。</li>
          <li>投稿時に、AIの使用の有無と程度を申告してもらい、作品に表示しています（投稿者の申告で、本サービスが判定したものではありません）。</li>
          <li>投稿作品が権利を侵害していると思われるときは、作品の「通報・表示しない」から通報してください。権利者の方からのお申し出は「お問い合わせ・権利者の方へ」でも受け付けます。</li>
        </ul>
      </Sec>
      <Sec id="c-5" title="クレジット">
        <ul className="pg-list">
          <li>
            作品本文：
            <a href="https://www.aozora.gr.jp/" {...ext}>
              青空文庫
            </a>
            の公開ファイル。入力・校正は青空文庫の作業者によるものです。
          </li>
          <li>
            青空文庫の図書カード・書誌データは
            <a href={CC_BY} {...ext}>
              クリエイティブ・コモンズ 表示 4.0 国際（CC BY 4.0）
            </a>
            で提供されています。
          </li>
          <li>
            著者の肖像：
            <a href={NDL} {...ext}>
              国立国会図書館「近代日本人の肖像」
            </a>
            。著者ごとの出典と加工内容は、作家のページに記載しています。
          </li>
          <li>「青空文庫」の名称は出所表示として用いています。青空文庫の関与・認知・許可を示すものではありません。</li>
        </ul>
      </Sec>
      <Sec id="c-6" title="公開停止">
        <p>権利者からの申し出などで作品の公開を停止したときは、その作品の本文を配信しません。お申し出は「お問い合わせ・権利者の方へ」のページをご覧ください。</p>
      </Sec>
    </>
  );
}

function ContactPage() {
  return (
    <>
      <Sec id="k-1" title="権利者の方へ">
        <p>収録作品や肖像の権利、表示内容についてのお申し出を受け付けます。内容を確認し、必要な場合は公開を停止します。</p>
        <p>
          権利者専用の連絡先：
          <Contact value={OPERATOR.rightsContact} />
        </p>
        {!OPERATOR.rightsContact && (
          <p>
            専用の連絡先は準備中です。現在お受けできる窓口は
            <a href={ISSUES_URL} {...ext}>
              GitHub Issues
            </a>
            だけです。投稿は一般に公開されるため、氏名・住所などの個人情報は書かないでください。
          </p>
        )}
        <h3 className="pg-h3">お申し出に書いていただきたいこと</h3>
        <ul className="pg-list">
          <li>対象の作品名（URL）または著者名</li>
          <li>お申し出の内容（公開停止、表示の訂正など）</li>
          <li>権利をお持ちであることや、その根拠</li>
        </ul>
      </Sec>
      <Sec id="k-2" title="不具合・ご意見">
        <p>
          <a href={ISSUES_URL} {...ext}>
            GitHub Issues
          </a>
          へお寄せください（別タブで開きます）。
        </p>
        {OPERATOR.contact && (
          <p>
            一般のお問い合わせ：
            <Contact value={OPERATOR.contact} />
          </p>
        )}
      </Sec>
    </>
  );
}

const COMMERCE_ITEMS = ['販売業者', '運営統括責任者', '所在地', '電話番号', 'メールアドレス', '販売価格', '商品代金以外の必要料金', '支払方法', '支払時期', 'サービスの提供時期', '返品・キャンセル', '動作環境'];

function Commerce() {
  return (
    <>
      <p>現在、本サービスでは有料のサービスや商品の販売を行っていません。有料サービスを始めるときに、法律で定められた次の事項を記載します。</p>
      <dl className="pg-dl">
        {COMMERCE_ITEMS.map((k) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{PENDING}</dd>
          </div>
        ))}
      </dl>
    </>
  );
}

export function LegalPage({ page, workCount, onBack, onNavigate }: { page: LegalKey; workCount: number | null; onBack: () => void; onNavigate: (path: string) => void }) {
  return (
    <PageShell title={LEGAL_TITLES[page]} onBack={onBack}>
      {page === 'terms' && <Terms />}
      {page === 'privacy' && <Privacy />}
      {page === 'copyright' && <Copyright workCount={workCount} />}
      {page === 'contact' && <ContactPage />}
      {page === 'commerce' && <Commerce />}
      <LegalLinks current={page} onNavigate={onNavigate} />
    </PageShell>
  );
}
