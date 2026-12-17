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
  source: SourceInfo;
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
  /** /portraits/<authorId>.webp（96x96）。2倍版は /portraits/<authorId>@2x.webp（192x192） */
  src: string;
  credit: string;
  license: string;
  sourceUrl: string;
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
}

export interface AuthorIndex {
  version: number;
  generatedAt: string;
  authors: Author[];
}
