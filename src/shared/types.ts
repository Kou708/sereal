/** 本文のインライン要素。親文字（ルビの読みを除く）の連結が原文の本文になる。 */
export type Inline =
  | { k: 't'; s: string }
  | { k: 'r'; b: string; rt: string }
  | { k: 'em'; s: string; mark: EmphasisMark };

export type EmphasisMark = 'sesame' | 'white-sesame' | 'circle' | 'white-circle' | 'dot' | 'triangle' | 'underline' | 'bold';

export type Block =
  | { k: 'p'; id: string; c: Inline[]; indent?: number; /** 地付き（地からの字上げ数） */ end?: number }
  | { k: 'h'; id: string; text: string; level: 1 | 2 | 3 }
  | { k: 'gap'; n: number };

export interface Chapter {
  id: string;
  title: string;
}

export interface SourceInfo {
  aozoraWorkId: number;
  cardUrl: string;
  fileUrl: string;
  /** XHTML 末尾の底本・入力・校正・作成日などの記載（原文どおりの行） */
  bibliography: string[];
  /** 表記についての注記 */
  notationNotes: string[];
  fetchedAt: string;
  sha256: string;
  encoding: string;
  firstPublication: string;
  kana: string;
  /** SEREAL側で行った加工 */
  processing: string[];
}

export interface Work {
  id: string;
  title: string;
  author: string;
  /** 著者ID（authors.json の Author.id） */
  authorId: string;
  /** 初出年 'YYYY'（図書カードの初出情報から確実に取れる場合のみ） */
  published?: string;
  /** 親文字数（ルビの読みを含まない） */
  chars: number;
  minutes: number;
  chapters: Chapter[];
  blocks: Block[];
  /** 収録作品の出典（投稿作品には無い） */
  source?: SourceInfo;
  /** 投稿作品の情報（収録作品には無い） */
  post?: PostInfo;
  /** 作品ごとの権利情報（本文を含まない。data/rights/registry.json と同じ内容） */
  rights?: RightsRecord;
}

/** 投稿作品の公開情報（src/shared/post.ts の PostSummary.post と同じ） */
export interface PostInfo {
  by: { handle: string; name: string };
  kind: '掌編' | '短編';
  aiUse: 'none' | 'assisted' | 'generated';
  createdAt: number;
  updatedAt: number;
}

export interface WorkSummary {
  id: string;
  title: string;
  author: string;
  /** 著者ID（authors.json の Author.id） */
  authorId: string;
  /** 初出年 'YYYY'（図書カードの初出情報から確実に取れる場合のみ） */
  published?: string;
  chars: number;
  minutes: number;
  hasChapters: boolean;
  /** 全文の先頭から取り出した冒頭（フィード用）。全文 blocks の先頭と同一 */
  opening: Block[];
  /** 冒頭テキスト（履歴検索・本棚表示用、親文字のみ） */
  head: string;
  /** 全文JSONのパス */
  path: string;
  /** 投稿作品のときだけ */
  post?: PostInfo;
}

export interface WorkIndex {
  version: number;
  generatedAt: string;
  works: WorkSummary[];
}

export interface Recs {
  model: string;
  generatedAt: string;
  inputHash: string;
  neighbors: Record<string, { id: string; score: number }[]>;
}

export interface AuthorPortrait {
  /** /portraits/<authorId>.webp（96x96）。2倍版は /portraits/<authorId>@2x.webp（192x192）。自サービス内に保存 */
  src: string;
  /** 出典の表記（例: 国立国会図書館「近代日本人の肖像」） */
  credit: string;
  /** ライセンス */
  license: string;
  /** 出典元のページ（原典URL。NDL の人物ページなど） */
  sourceUrl: string;
  /** 出典元の名称 */
  sourceName?: string;
  /** 取得した画像ファイルのURL */
  imageUrl?: string;
  /** 画像の掲載資料（NDLデジタルコレクションなど） */
  originalMaterial?: string;
  /** 著作権の状態 */
  copyrightStatus?: string;
  /** 商用利用の可否と根拠 */
  commercialUse?: { allowed: boolean; basis: string; basisUrl: string };
  /** SEREAL による加工内容 */
  processing?: string;
  /** 権利確認日（ISO 8601） */
  checkedAt?: string;
}

/** 肖像の権利確認の結果。確認済み=出典と利用条件を確認して掲載、差し替え済み=確認の結果、画像を差し替えた、未確認=権利を確認できず頭文字の仮アイコン */
export interface PortraitAudit {
  status: '確認済み' | '差し替え済み' | '未確認';
  note: string;
  checkedAt: string;
}

export interface Author {
  /** 'aozora-person-<青空文庫の人物ID>' */
  id: string;
  name: string;
  kana: string;
  born?: string;
  died?: string;
  /** 青空文庫の作家別作品リストURL */
  aozoraUrl: string;
  portrait: AuthorPortrait | null;
  portraitAudit?: PortraitAudit;
}

export interface AuthorIndex {
  version: number;
  generatedAt: string;
  authors: Author[];
}

/**
 * 作品ごとの権利情報。
 * - status が 'cleared' の作品だけが配信対象（manifest に載り、Worker が本文を返す）。
 * - 'excluded' は確認の結果、収録しない作品。'pending' は確認が終わっていない作品。'suspended' は公開停止中。
 */
export type RightsStatus = 'cleared' | 'excluded' | 'pending' | 'suspended';

export interface RightsCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface RightsPerson {
  personId: string;
  name: string;
  /** 青空文庫の役割フラグ（著者・翻訳者・編者・校訂者など） */
  role: string;
  born: string;
  died: string;
  /** 青空文庫の人物著作権フラグ（「なし」「あり」） */
  copyrightFlag: string;
}

export interface Teihon {
  title: string;
  publisher: string;
  firstEdition: string;
  inputEdition: string;
  proofEdition: string;
  parentTitle: string;
  parentPublisher: string;
  parentFirstEdition: string;
}

export interface ProcessingEntry {
  /** 加工した日時（ISO 8601） */
  at: string;
  tool: string;
  /** 表示用データの sha256（同じなら加工結果は変わっていない） */
  displaySha256: string;
  steps: string[];
}

export interface RightsRecord {
  /** SEREAL の作品ID（aozora-<青空文庫の作品ID>） */
  id: string;
  aozoraWorkId: number;
  title: string;
  /** 著作者名 */
  author: string;
  /** 著作者の没年月日（青空文庫の作家データ） */
  authorDied: string;
  persons: RightsPerson[];
  translator: { present: boolean; names: string[] };
  /** 原著の言語。翻訳作品・原題のある作品は対象外 */
  originalLanguage: 'ja' | 'unknown';
  copyright: {
    /** 日本での著作権の状態 */
    state: 'expired' | 'protected' | 'unknown';
    /** 青空文庫の作品著作権フラグ（「なし」「あり」） */
    workFlag: string;
    detail: string;
  };
  commercialUse: { allowed: boolean; basis: string; basisUrl: string };
  /** 配信可能地域（ISO 3166-1 alpha-2） */
  regions: string[];
  status: RightsStatus;
  /** status の理由（除外・停止の理由、停止の日時と依頼元など） */
  statusNote: string;
  /** 権利確認日（ISO 8601） */
  checkedAt: string;
  checkedBy: string;
  checks: RightsCheck[];
  /** 権利確認の根拠URL */
  evidence: { label: string; url: string }[];
  teihon: Teihon[];
  inputBy: string;
  proofBy: string;
  files: {
    cardUrl: string;
    xhtmlUrl: string;
    /** 青空文庫での公開日（ファイル作成日） */
    aozoraPublished: string;
    /** 青空文庫での最終更新日 */
    aozoraUpdated: string;
    xhtmlUpdated: string;
    xhtmlRevisions: string;
  };
  /** 取得した原文（改変せず非公開の保管領域に保存） */
  original: {
    url: string;
    fetchedAt: string;
    sha256: string;
    bytes: number;
    encoding: string;
    storageKey: string;
    cardSha256: string;
    cardStorageKey: string;
  } | null;
  /** 表示用データ（原文とは別に保存）。title・author は本文ファイルの表記（作品一覧CSVと字体が異なることがある） */
  display: { sha256: string; storageKey: string; title: string; author: string } | null;
  /** 原文の加工履歴（新しいものが後） */
  processing: ProcessingEntry[];
  /** 本文の由来。'original' は原文のみ（AIの生成文を含まない） */
  textOrigin: 'original';
}

/** 配信可否の一覧（非公開領域の manifest.json）。Worker はここにある cleared の作品だけを返す */
export interface WorksManifest {
  version: 1;
  generatedAt: string;
  indexKey: string;
  works: Record<string, { status: RightsStatus; regions: string[]; displayKey: string; displaySha256: string; title: string; author: string }>;
}
