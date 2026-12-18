/**
 * 青空文庫からの作品取り込み（管理者用・再現可能）
 *
 *   npm run import:works            キャッシュがあれば再利用（ネットワークに出ない）
 *   npm run import:works -- --refresh   公式サイトへ条件付きGETで差分確認（低頻度で実行すること）
 *
 * 許可リスト scripts/aozora/allowlist.json の作品だけを対象に、作品一覧CSV・図書カード・XHTML を取得し、
 * 作品ごとの権利確認（scripts/aozora/rights.ts）・パース・照合を行う。
 *  - 原文（取得したバイト列そのもの）: .works/raw/        … Git に含めない。R2 の raw/ に保管
 *  - 表示用データ:                    .works/display/v1/ … Git に含めない。R2 の display/v1/ から Worker が配信
 *  - 権利情報（本文なし）:            data/rights/registry.json … Git で管理
 *  - 配信可否の一覧:                  .works/manifest.json … R2 に置き、Worker が参照
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { parseAozoraXhtml, independentParentText } from './aozora/parse.ts';
import { authorIdOf, publishedYear, readPerson } from './authors/card.ts';
import { countChars, minutesFor, parentText } from '../src/shared/text.ts';
import type { Block, RightsRecord, Work, WorkIndex, WorkSummary } from '../src/shared/types.ts';
import { assessRights, CSV_URL, parseCsv, publishable, rowsForWork, RULE_URL, type CsvRow } from './aozora/rights.ts';
import { DISPLAY_DIR, RAW_DIR, REGISTRY_PATH, ROOT, WORKS_DIR } from './paths.ts';
import { writeManifest } from './works-manifest.ts';

const CACHE = join(ROOT, '.cache', 'aozora');
const DATA = join(ROOT, 'data');
const REFRESH = process.argv.includes('--refresh');
const ALLOWED_PREFIXES = ['https://www.aozora.gr.jp/cards/', CSV_URL];
const UA = 'SEREAL-importer (low-frequency, cached)';

interface AllowItem {
  workId: number;
  title: string;
  author: string;
  cardUrl: string;
  xhtmlUrl: string;
}

interface CacheMeta {
  url: string;
  fetchedAt: string;
  lastModified?: string;
  sha256: string;
  status: number;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sha256 = (b: Buffer | string) => createHash('sha256').update(b).digest('hex');
let lastFetch = 0;

async function fetchCached(url: string): Promise<{ body: Buffer; meta: CacheMeta; fromCache: boolean }> {
  if (!ALLOWED_PREFIXES.some((p) => url.startsWith(p))) throw new Error(`許可外のURL: ${url}`);
  mkdirSync(CACHE, { recursive: true });
  const key = sha256(url).slice(0, 24);
  const bodyPath = join(CACHE, `${key}.bin`);
  const metaPath = join(CACHE, `${key}.json`);
  const cached = existsSync(bodyPath) && existsSync(metaPath);
  if (cached && !REFRESH) {
    return { body: readFileSync(bodyPath), meta: JSON.parse(readFileSync(metaPath, 'utf8')), fromCache: true };
  }
  const wait = 1500 - (Date.now() - lastFetch);
  if (wait > 0) await sleep(wait);
  lastFetch = Date.now();
  const headers: Record<string, string> = { 'user-agent': UA };
  const prev: CacheMeta | undefined = cached ? JSON.parse(readFileSync(metaPath, 'utf8')) : undefined;
  if (prev?.lastModified) headers['if-modified-since'] = prev.lastModified;
  const res = await fetch(url, { headers });
  if (res.status === 304 && prev) {
    return { body: readFileSync(bodyPath), meta: prev, fromCache: true };
  }
  if (!res.ok) throw new Error(`取得失敗 ${res.status} ${url}`);
  const body = Buffer.from(await res.arrayBuffer());
  const meta: CacheMeta = {
    url,
    fetchedAt: new Date().toISOString(),
    lastModified: res.headers.get('last-modified') ?? undefined,
    sha256: sha256(body),
    status: res.status,
  };
  writeFileSync(bodyPath, body);
  writeFileSync(metaPath, JSON.stringify(meta, null, 2));
  return { body, meta, fromCache: false };
}

function openingOf(blocks: Block[]): Block[] {
  const out: Block[] = [];
  let chars = 0;
  for (const b of blocks) {
    out.push(b);
    if (b.k === 'p') chars += countChars(parentText([b]));
    if (chars >= 800 || out.length >= 40) break;
  }
  return out;
}

/** 作家別作品一覧CSV（拡張版）を取得して読む。zip は unzip コマンドで展開する */
async function loadCsv(): Promise<CsvRow[]> {
  const zip = await fetchCached(CSV_URL);
  const dir = join(CACHE, 'csv');
  mkdirSync(dir, { recursive: true });
  const zipPath = join(dir, 'list.zip');
  writeFileSync(zipPath, zip.body);
  const csv = execFileSync('unzip', ['-p', zipPath, 'list_person_all_extended_utf8.csv'], { maxBuffer: 64 * 1024 * 1024 }).toString('utf8');
  console.log(`作品一覧CSV: 取得 ${zip.meta.fetchedAt}${zip.fromCache ? '（キャッシュ）' : ''} sha256=${zip.meta.sha256.slice(0, 16)}`);
  return parseCsv(csv);
}

function readRegistry(): Map<string, RightsRecord> {
  if (!existsSync(REGISTRY_PATH)) return new Map();
  const list = JSON.parse(readFileSync(REGISTRY_PATH, 'utf8')) as { works: RightsRecord[] };
  return new Map(list.works.map((r) => [r.id, r]));
}

async function main() {
  const allow: { works: AllowItem[] } = JSON.parse(readFileSync(join(ROOT, 'scripts/aozora/allowlist.json'), 'utf8'));
  const now = new Date().toISOString();
  const prevRegistry = readRegistry();
  rmSync(DISPLAY_DIR, { recursive: true, force: true });
  mkdirSync(join(DISPLAY_DIR, 'works'), { recursive: true });
  mkdirSync(DATA, { recursive: true });
  const csvRows = await loadCsv();
  const summaries: WorkSummary[] = [];
  const records: RightsRecord[] = [];
  const log: Record<string, unknown>[] = [];
  const held: Record<string, unknown>[] = [];
  for (const item of allow.works) {
    const id = `aozora-${item.workId}`;
    const prev = prevRegistry.get(id);
    const history: string[] = [];
    try {
      const card = await fetchCached(item.cardUrl);
      const cardHtml = card.body.toString('utf8');
      history.push(`図書カード取得 ${card.meta.fetchedAt}${card.fromCache ? '（キャッシュ）' : ''} sha256=${card.meta.sha256.slice(0, 16)}`);
      const person = readPerson(cardHtml);
      if (!person) throw new Error('図書カードに作家データ（人物ID）がない');
      const authorId = authorIdOf(person.personId);
      const rows = rowsForWork(csvRows, item.workId);
      const assessed = assessRights({ id, workId: item.workId, cardUrl: item.cardUrl, xhtmlUrl: item.xhtmlUrl, cardHtml, csvRows: rows, now });
      const record: RightsRecord = { ...assessed, original: null, display: null, processing: prev?.processing ?? [] };
      // 運営者が公開停止にした作品は、取り込み直しても停止のまま（解除は scripts/takedown.ts --restore）
      if (prev?.status === 'suspended') {
        record.status = 'suspended';
        record.statusNote = prev.statusNote;
      }
      if (assessed.status !== 'cleared') {
        records.push(record);
        held.push({ id, title: item.title, author: item.author, reason: `権利確認: ${assessed.statusNote}`, cardUrl: item.cardUrl });
        console.log(`除外 ${item.title}: ${assessed.statusNote}`);
        continue;
      }
      const firstPublication = rows[0]?.['初出'] ?? '';
      const kana = rows[0]?.['文字遣い種別'] ?? '';
      const published = publishedYear(firstPublication);
      const file = await fetchCached(item.xhtmlUrl);
      const head = file.body.subarray(0, 200).toString('latin1');
      const enc = /encoding="([^"]+)"/.exec(head)?.[1] ?? 'Shift_JIS';
      const html = new TextDecoder(enc.toLowerCase() === 'shift_jis' ? 'shift_jis' : enc, { fatal: true }).decode(file.body);
      history.push(`XHTML取得 ${file.meta.fetchedAt}${file.fromCache ? '（キャッシュ）' : ''} ${enc} sha256=${file.meta.sha256.slice(0, 16)}`);
      // 原文は取得したバイト列のまま保管する（表示用データとは別の場所）
      const fileName = item.xhtmlUrl.split('/').pop()!;
      const rawKey = `raw/aozora/${item.workId}/${fileName}`;
      const cardKey = `raw/aozora/${item.workId}/card${item.workId}.html`;
      mkdirSync(join(RAW_DIR, 'aozora', String(item.workId)), { recursive: true });
      writeFileSync(join(WORKS_DIR, rawKey), file.body);
      writeFileSync(join(WORKS_DIR, cardKey), card.body);
      record.original = {
        url: item.xhtmlUrl,
        fetchedAt: file.meta.fetchedAt,
        sha256: file.meta.sha256,
        bytes: file.body.length,
        encoding: enc,
        storageKey: rawKey,
        cardSha256: card.meta.sha256,
        cardStorageKey: cardKey,
      };
      const parsed = parseAozoraXhtml(html);
      const blocking = parsed.issues;
      if (blocking.length) {
        record.status = 'pending';
        record.statusNote = '表示用データへの変換に未対応の要素がある';
        records.push(record);
        held.push({ id, title: item.title, author: item.author, reason: `未対応要素: ${blocking.slice(0, 5).map((i) => `${i.kind}(${i.detail})`).join(', ')}${blocking.length > 5 ? ` ほか${blocking.length - 5}件` : ''}`, cardUrl: item.cardUrl });
        console.log(`保留 ${item.title}: ${blocking.length} issues`, blocking.slice(0, 3));
        continue;
      }
      const parent = parentText(parsed.blocks);
      const indep = independentParentText(html).replace(/[ \t]/g, '');
      if (parent.replace(/[ \t]/g, '') !== indep) {
        record.status = 'pending';
        record.statusNote = '表示用データの親文字列が原文と一致しない';
        records.push(record);
        held.push({ id, title: item.title, author: item.author, reason: '親文字列が原資料と一致しない', cardUrl: item.cardUrl });
        console.log(`保留 ${item.title}: 照合不一致`);
        continue;
      }
      if (/\uFFFD/.test(parent)) throw new Error('文字化け（置換文字）を検出');
      history.push(`本文領域(div.main_text)をパース: 段落${parsed.blocks.filter((b) => b.k === 'p').length}、見出し${parsed.chapters.length}、ルビ${parsed.blocks.reduce((a, b) => a + (b.k === 'p' ? b.c.filter((c) => c.k === 'r').length : 0), 0)}`);
      if (parsed.gaijiCount) history.push(`外字${parsed.gaijiCount}箇所をUnicodeへ置換`);
      if (parsed.droppedNotes.length) history.push(`入力者注（字句を変えないもの）を除去: ${[...new Set(parsed.droppedNotes)].join('、')}`);
      history.push('親文字列を独立抽出と照合: 一致');
      const processing = [
        'XHTMLの本文領域のみを構造化データ（段落・見出し・ルビ・傍点）へ変換',
        '空行の連続を余白として保持し、作品冒頭と末尾の空行を除去',
        ...(parsed.droppedNotes.length ? ['入力者注のうち字句を変えないもの（レイアウト指定・「ママ」注記）を除去'] : []),
        ...(parsed.gaijiCount ? [`外字画像（JIS X 0213 第3・第4水準）${parsed.gaijiCount}箇所を、注記の面区点番号に対応するUnicode文字へ置換`] : []),
        '字句の変更・現代語化・要約・改行の追加は行っていない',
      ];
      const chars = countChars(parent);
      const work: Work = {
        id,
        title: parsed.title,
        author: parsed.author,
        authorId,
        ...(published ? { published } : {}),
        chars,
        minutes: minutesFor(chars),
        chapters: parsed.chapters,
        blocks: parsed.blocks,
        source: {
          aozoraWorkId: item.workId,
          cardUrl: item.cardUrl,
          fileUrl: item.xhtmlUrl,
          bibliography: parsed.bibliography,
          notationNotes: parsed.notationNotes,
          fetchedAt: file.meta.fetchedAt,
          sha256: file.meta.sha256,
          encoding: enc,
          firstPublication,
          kana,
          processing,
        },
      };
      // 加工結果（rights を除いた表示用データ）が前回と同じなら加工履歴は増やさない
      const displaySha = sha256(JSON.stringify(work));
      const last = record.processing.at(-1);
      if (!last || last.displaySha256 !== displaySha) {
        record.processing = [...record.processing, { at: now, tool: 'scripts/import-aozora.ts + scripts/aozora/parse.ts', displaySha256: displaySha, steps: processing }];
      }
      const displayKey = `display/v1/works/${id}.json`;
      record.display = { sha256: displaySha, storageKey: displayKey, title: work.title, author: work.author };
      const check = publishable(record);
      if (!check.ok) {
        record.status = record.status === 'suspended' ? 'suspended' : 'pending';
        record.statusNote = record.statusNote || `公開に必要な情報が欠けている: ${check.missing.join('、')}`;
      }
      records.push(record);
      if (record.status !== 'cleared') {
        held.push({ id, title: item.title, author: item.author, reason: `${record.status}: ${record.statusNote}`, cardUrl: item.cardUrl });
        console.log(`非公開 ${item.title}: ${record.status} ${record.statusNote}`);
        continue;
      }
      writeFileSync(join(WORKS_DIR, displayKey), JSON.stringify({ ...work, rights: record }));
      summaries.push({
        id,
        title: work.title,
        author: work.author,
        authorId,
        ...(published ? { published } : {}),
        chars,
        minutes: work.minutes,
        hasChapters: work.chapters.length > 0,
        opening: openingOf(work.blocks),
        head: parent.replace(/^[\s\u3000]+/, '').slice(0, 140),
        path: `/data/v1/works/${id}.json`,
      });
      log.push({
        id,
        title: work.title,
        author: work.author,
        cardUrl: item.cardUrl,
        fileUrl: item.xhtmlUrl,
        fetchedAt: file.meta.fetchedAt,
        lastModified: file.meta.lastModified,
        encoding: enc,
        fileSha256: file.meta.sha256,
        parentSha256: sha256(parent),
        parentChars: chars,
        firstPublication,
        kana,
        rights: record.checks.map((c) => `${c.ok ? '○' : '×'} ${c.label}: ${c.detail}`),
        history,
      });
      console.log(`採用 ${work.title} / ${work.author} ${chars}字 ${work.minutes}分`);
    } catch (e) {
      held.push({ id, title: item.title, author: item.author, reason: `エラー: ${(e as Error).message}`, cardUrl: item.cardUrl });
      console.log(`保留 ${item.title}: ${(e as Error).message}`);
    }
  }
  const index: WorkIndex = { version: 1, generatedAt: now, works: summaries };
  writeFileSync(join(DISPLAY_DIR, 'index.json'), JSON.stringify(index));
  mkdirSync(dirname(REGISTRY_PATH), { recursive: true });
  writeFileSync(REGISTRY_PATH, JSON.stringify({ version: 1, generatedAt: now, note: '作品ごとの権利情報。本文は含まない。status が cleared の作品だけが配信される', works: records }, null, 2) + '\n');
  writeManifest(records);
  writeFileSync(join(DATA, 'import-log.json'), JSON.stringify({ generatedAt: now, source: 'https://www.aozora.gr.jp/', rule: RULE_URL, works: log }, null, 2));
  writeFileSync(join(DATA, 'held.json'), JSON.stringify(held, null, 2));
  console.log(`採用 ${summaries.length} 作品 / ${new Set(summaries.map((s) => s.author)).size} 作家、非公開 ${held.length}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
