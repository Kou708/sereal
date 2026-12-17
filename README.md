# SEREAL

名称は SE（Serendipity）＋ REA（Read）＋ L（Literature）。偶然出会った数行から、忘れられない一作を見つけるための読書サービスです。

日本語の短編小説を、題名や紹介文ではなく本文の冒頭から読みます。縦に送るたびに別の作品の書き出しが現れ、気になったら「続きを読む」で同じ位置から全文へつながります。

- 公開URL: https://sereal.takara-31707x13.workers.dev
- リポジトリ: https://github.com/Kou708/sereal
- Cloudflare Worker: `sereal`（本番）、`sereal-preview`（プレビュー）

## 主な機能

- **書き出しのフィード**（`/`）: 題名の下に著者の肖像（ない作家は頭文字の印）・初出年・読了目安を表示。「続きを読む」で同じ位置から全文へ。
- **読了者のコメント**（デモ）: 「続きを読む」の右の小さなボタンから開きます。コメントは読み進めた位置ごとに鍵がかかり、ネタバレを含むものはさらに伏せてあり、押したときだけ開きます。**表示されるコメントはデモ用のサンプルで、実在の読者の投稿ではありません。**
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
| `src/worker` | Cloudflare Worker。`/` `/shelf` `/read/:id` の HTML に共有プレビュー用メタ情報と骨格を入れて返す。`/api/health` 以外の API は持たない |
| `scripts/import-aozora.ts` | 青空文庫からの取り込み（許可リスト方式） |
| `scripts/embed.ts` | Workers AI による推薦データの事前計算 |
| `scripts/og-images.ts` | 共有画像（1200×630）とアイコンの生成 |
| `public/data/v1` | 取り込み済みの作品データ、冒頭一覧、推薦データ（静的配信） |
| `data/` | 取り込み記録（権利根拠・ハッシュ・処理履歴）、保留作品、AI 実行記録 |
| `tests/` `e2e/` | 単体テスト（Vitest）と E2E（Playwright: Chromium / WebKit / Firefox） |

閲覧データ（保存・履歴・読書位置・文字設定）は利用者の端末の IndexedDB にだけ保存し、サーバーには送りません。

## 起動

Node.js 22 以上。

```sh
npm ci
npm run build
npx wrangler dev --port 8787     # http://127.0.0.1:8787
```

画面だけを触る場合は `npm run dev`（Vite）でも動きますが、共有プレビュー用の HTML は Worker を通したときだけ入ります。

## 作品の取り込み

```sh
npm run import:works               # .cache/aozora のキャッシュを使う（無ければ公式サイトから取得）
npm run import:works -- --refresh  # 公式サイトへ条件付き GET で更新確認（低頻度で）
```

- 対象は `scripts/aozora/allowlist.json` に載せた作品だけです。閲覧のたびに外部へ取りに行くことはありません。
- 取得は `https://www.aozora.gr.jp/cards/` 配下に限り、1.5 秒以上の間隔をあけます。
- 図書カードの記載（著作権存続の表示、没年、関与者）から権利を判定し、本文 XHTML をパースして `public/data/v1/works/<id>.json` と `index.json` を書き出します。
- 取得日・URL・文字コード・ハッシュ・権利根拠・処理履歴は `data/import-log.json`、取り込めなかった作品と理由は `data/held.json` に残ります。
- 未対応の組版要素（囲み罫、図版、返り点など）を含む作品は、本文を欠かさないよう保留にします。

### 作品の追加と権利確認

1. 青空文庫公式の作家別作品一覧 CSV（`list_person_all_extended_utf8.zip`）から、図書カード URL と XHTML URL を `allowlist.json` に転記します。URL や作品 ID を推測で書かないでください。
2. 図書カードで次を確認します（取り込み時にも自動で判定します）。
   - 「著作権存続」の表示がないこと。
   - 関与者（翻訳者など）が著者だけであること。
   - 日本で保護期間が満了していること。
   - 配信先（米国）でも問題がないこと: 著者が 1945 年以前に没しているか、初出が 1930 年以前であること。判断がつかない作品は追加しません。
3. `npm run import:works` を実行し、`data/held.json` に入っていないこと、`npm test`（全作品の本文照合を含む）が通ることを確認します。
4. 推薦データ（下記）と共有画像（`npm run og`）を作り直します。

### 著者の肖像

```bash
npm run authors
```

`scripts/authors/crops.json` に登録した肖像を国立国会図書館「近代日本人の肖像」から取得し、顔を中心に切り抜いて `public/portraits/*.webp` と `public/data/v1/authors.json` を生成します。実行時に人物ページの氏名・生没年と利用条件を確認し、一致しない画像は採用しません。結果は `data/authors-log.json` に記録されます。新美南吉・中島敦・小川未明は同館に肖像がないため、頭文字の印で表示します。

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
npm run test:e2e                 # wrangler dev（:8788）を自動で起動
EVIDENCE_DIR=/path/to/dir npm run test:e2e   # 画面証跡を保存する場合（リポジトリ外へ）
```

E2E は 390×844 の携帯サイズを基準に、Chromium・WebKit・Firefox で実行します。CDP によるタッチ操作と LCP の計測は Chromium のみです。組版の検査は日本語フォント（Noto CJK など）が入った環境を前提にしています。

## デプロイ

```sh
npx wrangler login              # または CLOUDFLARE_API_TOKEN を設定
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
- **作品本文**: [青空文庫](https://www.aozora.gr.jp/)で公開されている、著作権の保護期間が満了した作品です。本文の入力・校正は青空文庫の作業者によるもので、各作品の「出典」に底本、入力・校正者、図書カードと元ファイルへのリンク、このサイトでの加工内容を記載しています。
- **書誌データ**: 青空文庫の書誌データは [クリエイティブ・コモンズ 表示 4.0 国際](https://creativecommons.org/licenses/by/4.0/deed.ja) で提供されています。
- **著者の肖像**: 出典：国立国会図書館「近代日本人の肖像」(https://www.ndl.go.jp/portrait/)。同館の説明では掲載画像はいずれも著作権の保護期間が満了しています。切り抜きと縮小はこのリポジトリのスクリプトで行っています。
- **デモコメント**: `public/data/v1/comments-demo.json` は動作見本として作成したもので、実在の読者の投稿ではありません。
- 共有画像とアイコンはこのリポジトリのスクリプトで生成したものです。
