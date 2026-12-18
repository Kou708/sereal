# SEREAL

名称は SE（Serendipity）＋ REA（Read）＋ L（Literature）。偶然出会った数行から、忘れられない一作を見つけるための読書サービスです。

日本語の短編小説を、題名や紹介文ではなく本文の冒頭から読みます。縦に送るたびに別の作品の書き出しが現れ、気になったら「続きを読む」で同じ位置から全文へつながります。著作権の切れた近代文学に加えて、利用者が書いた掌編・短編も投稿・閲覧できます（投稿は招待制）。

- 公開URL: https://sereal.takara-31707x13.workers.dev
- リポジトリ: https://github.com/Kou708/sereal
- Cloudflare Worker: `sereal`（本番）、`sereal-preview`（プレビュー）

## 主な機能

- **タイムラインのタブ**（`/`）: 上部の「近代文学・おすすめ・フォロー中」を、タップ・左右のスワイプ・横方向のホイール・左右キーで切り替えます。タブごとに読んでいた位置を覚えています。
  - 近代文学: 収録作品だけ。おすすめ: 収録作品の間に新しい投稿作品を差し込んだ並び。フォロー中: フォローした書き手の投稿作品（ログインが必要）。
- **投稿**（`/write`）: 掌編（4,000字まで）・短編（40,000字まで）を書いて公開できます。1行が1段落、空行は行アキ、ルビは `｜漢字《かんじ》`。下書きは端末に自動保存。AIの使用の申告（使っていない／補助的に使用／生成した文章を含む）と、権利の確認が必須です。
- **書き手のページ**（`/users/:handle`）・**アカウント**（`/me`）: プロフィール、作品の一覧、フォロー、作品の直し・削除、ログアウト、退会（アカウント・作品・フォローを削除）。
- **通報と「表示しない」**: 投稿作品の「…」や読了後の「通報・表示しない」から、ログインなしで通報できます。作品・書き手を表示しない設定は端末だけに保存します。ログイン中の利用者3人以上から通報された作品は、運営が確認するまで一覧から外れます。
- **書き出しのフィード**: 題名の下に著者の肖像（ない作家は頭文字の印）・初出年・読了目安を表示。「続きを読む」で同じ位置から全文へ。
- **読了者のコメント**（デモ）: 「続きを読む」の右の小さなボタンから開きます。コメントは読み進めた位置ごとに鍵がかかり、ネタバレを含むものはさらに伏せてあり、押したときだけ開きます。**表示されるコメントはデモ用にAIで作成したサンプルで、実在の読者の投稿でも原著者の文章でもありません。**
- **作品情報・出典**: 各作品の末尾に、権利確認の結果（著作権の状態・商用利用の可否・配信地域・確認日と根拠URL）、底本、入力者・校正者、ファイルの日付、加工履歴、クレジットを表示します。
- **規約とポリシー**: `/terms` `/privacy` `/copyright` `/contact` `/legal/commerce`。運営者・連絡先・施行日など未確定の項目は `src/shared/operator.ts` で `null` にしてあり、画面には「未定」と表示します（架空の内容は入れていません）。
- **本棚**（`/shelf`）: 保存・閲覧・読了・一文（本文から選んで残した一文）のタブ、読書の統計、データの書き出しと読み込み。
- **探す**（`/works`）・**作家**（`/authors/:id`）・**このサービスについて**（`/about`）。
- **読書設定**: 文字サイズ・行間、テーマ（白・生成り・夜）。
- **オフライン**: 開いた作品と保存した作品は Service Worker が保持し、通信がなくても読めます。

## 構成

| 場所 | 内容 |
| --- | --- |
| `src/app` | 画面（React 19）。発見（冒頭フィード）・読書・本棚・文字設定 |
| `src/lib` | 端末内保存（IndexedDB）、データ取得、並び順、冒頭の切り出し、共有 |
| `src/shared` | 作品データの型と文字数計算（画面・Worker・スクリプトで共通） |
| `src/worker` | Cloudflare Worker。HTML に共有プレビュー用メタ情報と骨格を入れて返す。作品データは R2 から、権利確認済み・日本国内のリクエストにだけ返す（`works.ts`）。アカウント・投稿・フォロー・通報の API と Google ログイン（`accounts.ts`、D1） |
| `migrations/` | D1 のテーブル定義（`npm run db:migrate`） |
| `scripts/moderate.ts` | 運営用: 招待コードの発行・通報の確認・投稿の公開停止・アカウントの利用停止（`npm run moderate`） |
| `scripts/import-aozora.ts` | 青空文庫からの取り込み（許可リスト方式）と作品ごとの権利確認（`scripts/aozora/rights.ts`） |
| `scripts/works-store.ts` | 作品データを R2 へ送る（`npm run works:upload`）・ローカルへ入れる（`npm run works:seed`） |
| `scripts/takedown.ts` | 作品の公開停止・再開（`npm run takedown`） |
| `scripts/embed.ts` | Workers AI による推薦データの事前計算 |
| `scripts/og-images.ts` | 共有画像（1200×630）とアイコンの生成 |
| `public/data/v1` | 作家データ、推薦データ、デモコメント（静的配信。作品の本文は含まない） |
| `data/rights/registry.json` | 作品ごとの権利情報（本文は含まない）。`status` が `cleared` の作品だけが配信される |
| `data/` | 取り込み記録（ハッシュ・処理履歴）、非公開の作品と理由、AI 実行記録 |
| `.works/`（Git 管理外） | 取り込んだ原文（`raw/`、改変しない）・表示用データ（`display/v1/`）・配信可否の一覧（`manifest.json`） |
| `tests/` `e2e/` | 単体テスト（Vitest）と E2E（Playwright: Chromium / WebKit / Firefox） |

閲覧データ（保存・履歴・読書位置・文字設定・表示しない設定）は利用者の端末にだけ保存し、サーバーには送りません。サーバー（D1）に保存するのは、アカウントを作った人の Google アカウント識別子（メールアドレス・氏名・写真は受け取らない）・ユーザー名・表示名・自己紹介・投稿作品・フォロー、と通報の内容だけです。

## 投稿・アカウント（招待制）

### Google ログインの設定（運営者が行う）

1. Google Cloud コンソールで OAuth クライアント（種類: ウェブアプリケーション）を作る。スコープは `openid` だけを使う。
2. 承認済みのリダイレクト URI に `https://sereal.takara-31707x13.workers.dev/auth/google/callback`（プレビューは `https://sereal-preview.takara-31707x13.workers.dev/auth/google/callback`）を登録する。
3. クライアント ID とシークレットを Worker の秘密値として登録する（チャットやリポジトリに貼らない）:

```sh
npx wrangler secret put GOOGLE_CLIENT_ID
npx wrangler secret put GOOGLE_CLIENT_SECRET
```

未設定の間は、アカウントの画面に「ログイン機能は準備中です」と表示し、ログインの導線を出しません。

### データベースと運営の操作

```sh
npm run db:migrate                                   # 本番の D1（sereal-db）にテーブルを作る・更新する
npm run moderate -- invite --uses 1 --days 30        # 招待コードを発行（表示はこの1回だけ。保存はハッシュのみ）
npm run moderate -- reports                          # 未対応の通報
npm run moderate -- hide p-xxxxxxxxxxxx --reason "無断転載のため"   # 公開停止（作者の画面に理由を表示）
npm run moderate -- restore p-xxxxxxxxxxxx           # 公開に戻す
npm run moderate -- suspend <handle>                 # アカウントの利用停止（作品も表示しない）
```

管理用の画面・API は Web に置いていません（Cloudflare の認証で D1 を直接操作します）。

- ログインは OpenID Connect の認可コード + PKCE。state・nonce・戻り先は短命の HttpOnly Cookie に入れ、ID トークンの発行者・宛先・期限・nonce を確かめます。戻り先はサイト内の相対パスだけです。
- セッションは 30 日。Cookie は `__Host-` 接頭辞・`HttpOnly`・`Secure`・`SameSite=Lax`、サーバーにはトークンのハッシュだけを保存します。
- 状態を変える API は JSON のみ受け付け、別オリジンからの要求は拒否します（CSRF 対策）。
- 投稿は1日10作品まで。作品の中身を返す API は、収録作品と同じく配信地域（日本）内だけです。

## 起動

Node.js 22 以上。

```sh
npm ci
npm run import:works             # 作品データを .works/ に作る（本文は Git に含めていない）
npm run works:seed -- --reset-db # ローカルの R2 に入れ、ローカルの D1 を作る
npm run build
npx wrangler dev --port 8787 --var ENVIRONMENT:development     # http://127.0.0.1:8787
```

`ENVIRONMENT` が `development` / `test` のときだけ、国を日本とみなします（`x-sereal-test-country` ヘッダーで変えられます）。本番・プレビューでは Cloudflare が判定した国だけを使います。

画面だけを触る場合は `npm run dev`（Vite）でも動きますが、共有プレビュー用の HTML は Worker を通したときだけ入ります。

## 作品の取り込み

```sh
npm run import:works               # .cache/aozora のキャッシュを使う（無ければ公式サイトから取得）
npm run import:works -- --refresh  # 公式サイトへ条件付き GET で更新確認（低頻度で）
```

- 対象は `scripts/aozora/allowlist.json` に載せた作品だけです。閲覧のたびに外部へ取りに行くことはありません。
- 取得は `https://www.aozora.gr.jp/cards/` 配下と作家別作品一覧 CSV に限り、1.5 秒以上の間隔をあけます。
- 作品ごとに権利を確認し（下記）、結果を `data/rights/registry.json` に書きます。確認が通った作品だけ本文 XHTML をパースします。
- 取得した原文はバイト列のまま `.works/raw/` に、表示用データは `.works/display/v1/` に分けて書き出します。どちらも Git には含めません。
- 権利確認が完了し、公開に必要な情報（確認日・根拠URL・底本・入力者・ファイルの日付・原文の保管・加工履歴など）がそろった作品だけが `.works/manifest.json` に載り、配信されます。
- 取得日・URL・文字コード・ハッシュ・処理履歴は `data/import-log.json`、公開しない作品と理由は `data/held.json` に残ります。
- 未対応の組版要素（囲み罫、図版、返り点など）を含む作品は、本文を欠かさないよう `pending`（非公開）にします。

### 作品データの公開（R2）

```sh
npm run works:upload                 # 変わったものだけを R2（sereal-works）へ送る。manifest は最後
```

- R2 バケット `sereal-works` は公開設定（r2.dev・カスタムドメイン）を使いません。読み出せるのは Worker の binding だけです。
- Worker は `/data/v1/index.json` と `/data/v1/works/<id>.json` を、次をすべて満たすときだけ返します: リクエスト元の国が `SERVICE_REGIONS`（`wrangler.jsonc`、初期値 `JP`）に含まれる、作品が manifest に `cleared` で載っている、作品の配信可能地域にその国が含まれる。
- 地域外は 451、公開停止中は 410 を返し、本文は含めません。作品ページの共有メタも、地域外には題名と著者だけを入れます。

### 公開停止

```sh
npm run takedown -- aozora-427 --reason "2027-01-05 権利者からの申し出（受付番号など）" --upload
npm run takedown -- aozora-427 --restore --reason "確認の結果、再開" --upload
```

権利情報の `status` を `suspended` にして manifest を作り直し、R2 に送ります（Worker は最大 60 秒で反映）。原文と表示用データは消しません。変更した `data/rights/registry.json` はコミットしてください。

### 作品の追加と権利確認

1. 青空文庫公式の作家別作品一覧 CSV（`list_person_all_extended_utf8.zip`）から、図書カード URL と XHTML URL を `allowlist.json` に転記します。URL や作品 ID を推測で書かないでください。
2. 取り込み時に、作品ごとに次を自動で確認します（`scripts/aozora/rights.ts`）。1つでも満たさない作品は `excluded` として公開しません。没年だけでは判定しません。
   - 作品一覧 CSV の作品著作権フラグが「なし」、関係する全人物の人物著作権フラグが「なし」。
   - 図書カードに「著作権存続」の表示がない。図書カードと CSV が同じ XHTML を指している。
   - 著者が 1 人で、翻訳者・編者・校訂者などの関与者がいない（翻訳作品・共同著作物を除外）。原題の記載がない（日本語の原著）。
   - 著者の没年から日本での保護期間の満了を確かめられる。
   - 底本と入力者の記載がある（校正者は記載のとおり記録）。
3. 商用利用の可否は、青空文庫「収録ファイルの取り扱い規準」（著作権の切れている作品は有償・無償を問わず複製・再配布できる）を根拠に記録します。配信地域は初期値の日本のみです。
4. `npm run import:works` を実行し、`data/held.json` に入っていないこと、`npm test`（全作品の本文照合を含む）が通ることを確認します。
5. 推薦データ（下記）と共有画像（`npm run og`）を作り直し、`npm run works:upload` で R2 に送ります。

### 著者の肖像

```bash
npm run authors                 # キャッシュを使って生成
npm run authors -- --refresh    # 利用条件・人物ページ・画像を取り直して権利を確認し直す
```

- 肖像は原則として国立国会図書館「近代日本人の肖像」から取得します。実行時に利用条件（掲載画像はすべて著作権保護期間満了・申込不要・商用可・出典記載）と、人物ページの氏名・生没年を確認できたものだけを採用します。
- 同館に掲載のない著者は、商用利用できることを確認できるパブリックドメイン画像だけを使います。出典の分からない画像（画像検索で見つけたものなど）は使いません。確認できない著者は、名前の頭文字の仮アイコンを表示します。
- 画像は顔を中心に切り抜いて `public/portraits/*.webp` に保存し、自サービスから配信します（丸型の枠は表示時に付けます）。
- 著者ごとに出典元・原典URL・掲載資料・著作権の状態・ライセンス・商用利用可否・加工内容・権利確認日を `public/data/v1/authors.json` と `data/authors-log.json` に記録し、確認結果を「確認済み／差し替え済み／未確認」に分類します。作家ページの「肖像の出典」に表示します。
- 採用候補は `scripts/authors/crops.json`。取得できていない候補と理由は同じファイルの `_candidates` にあります。

## 推薦データ（Workers AI）

```sh
CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=... npm run ai:embed
```

- モデルは `@cf/baai/bge-m3`（多言語の埋め込み）。各作品の冒頭約 300 字（題名・著者・見出しを除く）だけを送り、閲覧履歴などの個人データは送りません。
- ベクトルを正規化してコサイン類似度で近い作品を各 6 件求め、`public/data/v1/recs.json` に保存します。実行記録は `data/ai-log.json`。
- モデルと入力が前回と同じなら API を呼びません（`-- --force` で再実行）。
- 推論はこの管理用スクリプトの中だけで行います。公開サイトに推論 API はありません。推薦データが読めない場合も、作品の並びは推薦なしで動きます。

## テスト

```sh
npm run check                    # 型検査・lint・単体テスト
npx playwright install chromium webkit firefox
npm run test:e2e                 # wrangler dev（:8788 と、投稿の試験用に D1 を分けた :8789）を自動で起動
EVIDENCE_DIR=/path/to/dir npm run test:e2e   # 画面証跡を保存する場合（リポジトリ外へ）
```

投稿・アカウントの E2E（`e2e/v4-*.spec.ts`）は、`ENVIRONMENT=test` のサーバーだけにある試験用ログイン（`/api/test/*`、本番・プレビューでは 404）で Google を通さずにログインします。

E2E は 390×844 の携帯サイズを基準に、Chromium・WebKit・Firefox で実行します。CDP によるタッチ操作と LCP の計測は Chromium のみです。組版の検査は日本語フォント（Noto CJK など）が入った環境を前提にしています。

## デプロイ

```sh
npx wrangler login              # または CLOUDFLARE_API_TOKEN を設定
npm run works:upload            # 作品データを R2 に送る（変わったものだけ）
npm run db:migrate              # D1 のテーブルを本番に反映（変更があるときだけ）
npm run deploy:preview          # sereal-preview に公開して確認
npm run deploy                  # sereal（本番）に公開
curl https://sereal.takara-31707x13.workers.dev/api/health   # commit が公開したコミットと一致するか確認
```

公開先の絶対 URL は `wrangler.jsonc` の `SITE_ORIGIN` で指定します（共有プレビューの URL と画像に使用）。

### ロールバック

```sh
npx wrangler deployments list           # 過去のデプロイを確認
npx wrangler rollback [<version-id>]    # 直前（または指定）の版に戻す
```

コードを戻す場合は、該当コミットを `git revert` してから `npm run deploy` で公開し直します。

## ライセンス

- **コード**: MIT License（`LICENSE`）。
- **投稿作品**: 著作権はそれぞれの投稿者にあります。
- **作品本文**: [青空文庫](https://www.aozora.gr.jp/)で公開されている、著作権の保護期間が満了した作品です。本文の入力・校正は青空文庫の作業者によるもので、各作品の「作品情報・出典」に底本、入力・校正者、図書カードと元ファイルへのリンク、このサイトでの加工内容を記載しています。本文はこのリポジトリに含めていません。「青空文庫」の名称は出所表示として用いており、青空文庫の関与・認知・許可を示すものではありません。
- **書誌データ**: 青空文庫の書誌データは [クリエイティブ・コモンズ 表示 4.0 国際](https://creativecommons.org/licenses/by/4.0/deed.ja) で提供されています。
- **著者の肖像**: 出典：国立国会図書館「近代日本人の肖像」(https://www.ndl.go.jp/portrait/)。同館の説明では掲載画像はいずれも著作権の保護期間が満了しています。切り抜きと縮小はこのリポジトリのスクリプトで行っています。
- **デモコメント**: `public/data/v1/comments-demo.json` は動作見本としてAIで作成したもので、実在の読者の投稿でも原著者の文章でもありません。
- 共有画像とアイコンはこのリポジトリのスクリプトで生成したものです。
