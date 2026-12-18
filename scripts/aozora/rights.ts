/**
 * 作品ごとの権利確認（純粋関数。ネットワークに出ない）
 *
 * 根拠にするもの:
 *  - 青空文庫「作家別作品一覧CSV（拡張版）」の作品行: 作品著作権フラグ・人物著作権フラグ・役割フラグ・原題・底本・入力者・校正者・公開日・更新日
 *  - 図書カード: 著作権存続の表示がないこと、CSV と同じ XHTML ファイルへのリンクがあること
 *  - 青空文庫収録ファイルの取り扱い規準（著作権の切れている作品は有償・無償を問わず複製・再配布できる）
 *
 * 著者の没年だけでは判定しない。作品著作権フラグが「なし」であることを必須とし、没年は日本の保護期間の満了を確かめる補助として使う。
 * 翻訳作品・共同著作物（著者が複数、または著者以外の関与者がいる作品）・原題のある作品・権利情報が欠けている作品は除外する。
 */
import type { RightsCheck, RightsPerson, RightsRecord, Teihon } from '../../src/shared/types.ts';

export const CSV_URL = 'https://www.aozora.gr.jp/index_pages/list_person_all_extended_utf8.zip';
export const RULE_URL = 'https://www.aozora.gr.jp/guide/kijyunn.html';
export const CC_BY_URL = 'https://creativecommons.org/licenses/by/4.0/deed.ja';
/** 初期の配信地域。日本国内のみ */
export const DEFAULT_REGIONS = ['JP'];
const KANA_TYPES = new Set(['新字新仮名', '新字旧仮名', '旧字新仮名', '旧字旧仮名']);

export type CsvRow = Record<string, string>;

/** RFC 4180 の CSV を読む（引用符内の改行・カンマ・二重引用符に対応） */
export function parseCsv(text: string): CsvRow[] {
  const src = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i++;
        } else quoted = false;
      } else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [head, ...body] = rows;
  if (!head) return [];
  return body.filter((r) => r.length > 1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

/** 作品IDの行（人物ごとに1行）だけを取り出す */
export function rowsForWork(rows: CsvRow[], workId: number): CsvRow[] {
  const key = String(workId).padStart(6, '0');
  return rows.filter((r) => r['作品ID'] === key);
}

function teihonOf(r: CsvRow, n: 1 | 2): Teihon | null {
  const title = r[`底本名${n}`] ?? '';
  if (!title) return null;
  return {
    title,
    publisher: r[`底本出版社名${n}`] ?? '',
    firstEdition: r[`底本初版発行年${n}`] ?? '',
    inputEdition: r[`入力に使用した版${n}`] ?? '',
    proofEdition: r[`校正に使用した版${n}`] ?? '',
    parentTitle: r[`底本の親本名${n}`] ?? '',
    parentPublisher: r[`底本の親本出版社名${n}`] ?? '',
    parentFirstEdition: r[`底本の親本初版発行年${n}`] ?? '',
  };
}

export interface AssessInput {
  id: string;
  workId: number;
  cardUrl: string;
  xhtmlUrl: string;
  cardHtml: string;
  csvRows: CsvRow[];
  /** 確認の日時（ISO 8601） */
  now: string;
}

export type Assessment = Pick<
  RightsRecord,
  | 'id'
  | 'aozoraWorkId'
  | 'title'
  | 'author'
  | 'authorDied'
  | 'persons'
  | 'translator'
  | 'originalLanguage'
  | 'copyright'
  | 'commercialUse'
  | 'regions'
  | 'status'
  | 'statusNote'
  | 'checkedAt'
  | 'checkedBy'
  | 'checks'
  | 'evidence'
  | 'teihon'
  | 'inputBy'
  | 'proofBy'
  | 'files'
  | 'textOrigin'
>;

/** 図書カードの文字列から、著作権存続の表示と XHTML へのリンクを確かめる */
function cardFacts(html: string, xhtmlUrl: string) {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const fileName = xhtmlUrl.split('/').pop() ?? '';
  return {
    aliveNotice: text.includes('著作権存続'),
    linksFile: fileName !== '' && html.includes(`./files/${fileName}`),
  };
}

export function assessRights(input: AssessInput): Assessment {
  const rows = input.csvRows;
  const first = rows[0];
  const persons: RightsPerson[] = rows.map((r) => ({
    personId: r['人物ID'] ?? '',
    name: `${r['姓'] ?? ''}${r['名'] ?? ''}`,
    role: r['役割フラグ'] ?? '',
    born: r['生年月日'] ?? '',
    died: r['没年月日'] ?? '',
    copyrightFlag: r['人物著作権フラグ'] ?? '',
  }));
  const authors = persons.filter((p) => p.role === '著者');
  const translators = persons.filter((p) => p.role === '翻訳者');
  const others = persons.filter((p) => p.role !== '著者');
  const card = cardFacts(input.cardHtml, input.xhtmlUrl);
  const checks: RightsCheck[] = [];
  const add = (id: string, label: string, ok: boolean, detail: string) => checks.push({ id, label, ok, detail });

  add('csv-row', '青空文庫の作品一覧に作品の行がある', rows.length > 0, rows.length ? `${rows.length}行（人物ごと）` : '作品一覧CSVに作品IDが見つからない');
  const workFlag = first?.['作品著作権フラグ'] ?? '';
  add('work-flag', '作品著作権フラグが「なし」', workFlag === 'なし', `作品著作権フラグ: ${workFlag || '記載なし'}`);
  add(
    'person-flag',
    '関係する全人物の人物著作権フラグが「なし」',
    persons.length > 0 && persons.every((p) => p.copyrightFlag === 'なし'),
    persons.map((p) => `${p.name}（${p.role}）: ${p.copyrightFlag || '記載なし'}`).join('、') || '人物の記載なし',
  );
  add('card-notice', '図書カードに著作権存続の表示がない', !card.aliveNotice, card.aliveNotice ? '図書カードに「著作権存続」の表示あり' : '表示なし');
  add('card-link', '図書カードと作品一覧が同じXHTMLファイルを指す', card.linksFile && (first?.['XHTML/HTMLファイルURL'] ?? '') === input.xhtmlUrl, `作品一覧: ${first?.['XHTML/HTMLファイルURL'] || '記載なし'}`);
  add('card-url', '作品一覧の図書カードURLが一致', (first?.['図書カードURL'] ?? '') === input.cardUrl, `作品一覧: ${first?.['図書カードURL'] || '記載なし'}`);
  add('single-author', '著者が1人で、著者以外の関与者がいない（共同著作物でない）', authors.length === 1 && others.length === 0, persons.map((p) => `${p.name}（${p.role}）`).join('、') || '人物の記載なし');
  add('no-translator', '翻訳者がいない（翻訳作品でない）', translators.length === 0, translators.length ? `翻訳者: ${translators.map((t) => t.name).join('、')}` : '翻訳者なし');
  const originalTitle = first?.['原題'] ?? '';
  const kana = first?.['文字遣い種別'] ?? '';
  const japanese = originalTitle === '' && translators.length === 0 && KANA_TYPES.has(kana);
  add('original-ja', '日本語の原著（原題の記載がなく、日本語の文字遣い種別）', japanese, `原題: ${originalTitle || 'なし'}、文字遣い種別: ${kana || '記載なし'}`);
  const died = authors[0]?.died ?? '';
  const deathYear = Number(/^(\d{4})/.exec(died)?.[1] ?? NaN);
  const year = Number(input.now.slice(0, 4));
  // 日本: 2018年12月30日の改正前に保護期間（死後50年）が満了したもの（1967年以前に死亡）は満了のまま。以降は死後70年の年末まで
  const jpExpired = Number.isFinite(deathYear) && (deathYear <= 1967 || deathYear + 70 < year);
  add('jp-term', '日本での保護期間が満了（没年による補助確認）', jpExpired, Number.isFinite(deathYear) ? `著者の没年 ${deathYear}年` : '没年の記載なし');
  const teihon = [first && teihonOf(first, 1), first && teihonOf(first, 2)].filter((t): t is Teihon => !!t);
  const inputBy = first?.['入力者'] ?? '';
  const proofBy = first?.['校正者'] ?? '';
  // 校正者は初期の収録作品で空欄のことがある（権利とは関係しないので、記載のとおり記録する）
  add('bibliography', '底本と入力者の記載がある', teihon.length > 0 && inputBy !== '', `底本${teihon.length}件、入力: ${inputBy || 'なし'}、校正: ${proofBy || '記載なし'}`);

  const failed = checks.filter((c) => !c.ok);
  const cleared = failed.length === 0;
  return {
    id: input.id,
    aozoraWorkId: input.workId,
    title: first?.['作品名'] ?? '',
    author: authors.map((a) => a.name).join('・'),
    authorDied: died,
    persons,
    translator: { present: translators.length > 0, names: translators.map((t) => t.name) },
    originalLanguage: japanese ? 'ja' : 'unknown',
    copyright: {
      state: workFlag === 'なし' && jpExpired && !card.aliveNotice ? 'expired' : workFlag === 'あり' || card.aliveNotice ? 'protected' : 'unknown',
      workFlag,
      detail: cleared
        ? `青空文庫の作品著作権フラグ・人物著作権フラグがともに「なし」。著者の没年（${deathYear}年）からも日本での保護期間の満了を確認`
        : `確認できない項目: ${failed.map((c) => c.label).join('／')}`,
    },
    commercialUse: {
      allowed: cleared,
      basis: cleared
        ? '青空文庫収録ファイルの取り扱い規準「著作権の切れている作品」: ファイルは有償・無償であるかを問わず、自由に複製・再配布・共有できる'
        : '権利確認が完了していないため不可',
      basisUrl: RULE_URL,
    },
    regions: cleared ? [...DEFAULT_REGIONS] : [],
    status: cleared ? 'cleared' : 'excluded',
    statusNote: cleared ? '' : failed.map((c) => `${c.label}（${c.detail}）`).join(' / '),
    checkedAt: input.now,
    checkedBy: 'scripts/import-aozora.ts（青空文庫の作品一覧CSVと図書カードによる自動確認）',
    checks,
    evidence: [
      { label: '図書カード', url: input.cardUrl },
      { label: '作家別作品一覧CSV（拡張版）', url: CSV_URL },
      { label: '青空文庫収録ファイルの取り扱い規準', url: RULE_URL },
    ],
    teihon,
    inputBy,
    proofBy,
    files: {
      cardUrl: input.cardUrl,
      xhtmlUrl: input.xhtmlUrl,
      aozoraPublished: first?.['公開日'] ?? '',
      aozoraUpdated: first?.['最終更新日'] ?? '',
      xhtmlUpdated: first?.['XHTML/HTMLファイル最終更新日'] ?? '',
      xhtmlRevisions: first?.['XHTML/HTMLファイル修正回数'] ?? '',
    },
    textOrigin: 'original',
  };
}

/** 公開してよい記録か（manifest に載せる条件）。1つでも欠けていれば公開しない */
export function publishable(r: RightsRecord): { ok: boolean; missing: string[] } {
  const missing: string[] = [];
  if (r.status !== 'cleared') missing.push(`status=${r.status}`);
  if (!r.checkedAt) missing.push('権利確認日');
  if (r.evidence.length === 0) missing.push('権利確認の根拠URL');
  if (!r.checks.length || r.checks.some((c) => !c.ok)) missing.push('未通過の確認項目');
  if (r.copyright.state !== 'expired') missing.push('著作権の状態');
  if (!r.commercialUse.allowed) missing.push('商用利用可否');
  if (r.translator.present) missing.push('翻訳者あり');
  if (r.originalLanguage !== 'ja') missing.push('日本語原著でない');
  if (r.regions.length === 0) missing.push('配信可能地域');
  if (!r.author || !r.authorDied) missing.push('著作者名・没年');
  if (r.teihon.length === 0 || !r.inputBy) missing.push('底本・入力者');
  if (!r.files.aozoraPublished || !r.files.aozoraUpdated) missing.push('ファイル作成日・更新日');
  if (!r.original || !r.original.sha256 || !r.original.storageKey) missing.push('原文の保管');
  if (!r.display || !r.display.sha256) missing.push('表示用データ');
  if (r.processing.length === 0) missing.push('加工履歴');
  return { ok: missing.length === 0, missing };
}
