/**
 * 青空文庫からの作品取り込み（管理者用・再現可能）
 *
 *   npm run import:works            キャッシュがあれば再利用（ネットワークに出ない）
 *   npm run import:works -- --refresh   公式サイトへ条件付きGETで差分確認（低頻度で実行すること）
 *
 * 許可リスト scripts/aozora/allowlist.json の作品だけを対象に、図書カードと XHTML を取得し、
 * 権利確認・パース・照合を行って public/data/v1/ と data/ に書き出す。
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseAozoraXhtml, independentParentText } from './aozora/parse.ts';
import { authorIdOf, publishedYear, readPerson } from './authors/card.ts';
import { countChars, minutesFor, parentText } from '../src/shared/text.ts';
import type { Block, Work, WorkIndex, WorkSummary } from '../src/shared/types.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'aozora');
const OUT = join(ROOT, 'public', 'data', 'v1');
const DATA = join(ROOT, 'data');
const REFRESH = process.argv.includes('--refresh');
const ALLOWED_PREFIX = 'https://www.aozora.gr.jp/cards/';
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
  if (!url.startsWith(ALLOWED_PREFIX)) throw new Error(`許可外のURL: ${url}`);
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

/** 図書カード（UTF-8）から権利判断に必要な項目を読む */
function readCard(html: string) {
  const text = html.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ');
  const pick = (label: string, next: string) => new RegExp(`${label}：\\s*(.*?)\\s*${next}`).exec(text)?.[1]?.trim() ?? '';
  const personPart = text.split('作家データ').slice(1).join('作家データ');
  const roles = [...personPart.matchAll(/分類：\s*(\S+)/g)].map((m) => m[1]);
  const died = [...personPart.matchAll(/没年：\s*(\S+)/g)].map((m) => m[1]);
  return {
    copyrightAlive: text.includes('著作権存続'),
    firstPublication: pick('初出', '文字遣い種別'),
    kana: pick('文字遣い種別', '(?:備考|作家データ)'),
    roles,
    died,
  };
}

/**
 * 権利判断:
 *  - 日本: 図書カードに「著作権存続」の表示がなく、関与者が著者のみで、著者の没年から保護期間が満了していること。
 *  - 配信先(米国のCDN/GitHub): 著者が1945年以前に没している(1996年1月1日時点で日本で保護終了→URAAで回復しない)か、
 *    初出が1930年以前(米国で公有)であること。どちらも満たさない作品は保留。
 */
function judgeRights(card: ReturnType<typeof readCard>) {
  const reasons: string[] = [];
  if (card.copyrightAlive) return { ok: false, reasons: ['図書カードに著作権存続の表示'] };
  if (card.roles.length === 0 || card.roles.some((r) => r !== '著者')) return { ok: false, reasons: [`著者以外の関与者(${card.roles.join(',')})の権利未確認`] };
  const deathYear = Math.max(...card.died.map((d) => Number(d.slice(0, 4))));
  if (!Number.isFinite(deathYear)) return { ok: false, reasons: ['没年が確認できない'] };
  // 日本: 没後50年（2018年12月30日の延長前に満了）または没後70年
  const jpExpired = deathYear <= 1967 || deathYear + 70 < new Date().getFullYear();
  if (!jpExpired) return { ok: false, reasons: [`没年${deathYear}: 日本で保護期間中`] };
  reasons.push(`日本: 著者没年${deathYear}年、保護期間満了。図書カードに著作権存続の表示なし。関与者は著者のみ`);
  const pubYear = Number(/(1[89]\d\d)/.exec(card.firstPublication)?.[1] ?? NaN);
  if (deathYear <= 1945) reasons.push(`米国: 著者没年${deathYear}年のため1996年時点で日本で保護終了（URAAによる回復対象外）`);
  else if (Number.isFinite(pubYear) && pubYear <= 1930) reasons.push(`米国: 初出${pubYear}年（1930年以前の発行）で公有`);
  else return { ok: false, reasons: [`米国での権利状態が確認できない（没年${deathYear}、初出${card.firstPublication || '記載なし'}）`] };
  return { ok: true, reasons };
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

async function main() {
  const allow: { works: AllowItem[] } = JSON.parse(readFileSync(join(ROOT, 'scripts/aozora/allowlist.json'), 'utf8'));
  rmSync(join(OUT, 'works'), { recursive: true, force: true });
  mkdirSync(join(OUT, 'works'), { recursive: true });
  mkdirSync(DATA, { recursive: true });
  const summaries: WorkSummary[] = [];
  const log: Record<string, unknown>[] = [];
  const held: Record<string, unknown>[] = [];
  for (const item of allow.works) {
    const id = `aozora-${item.workId}`;
    const history: string[] = [];
    try {
      const card = await fetchCached(item.cardUrl);
      const cardHtml = card.body.toString('utf8');
      const fileName = item.xhtmlUrl.split('/').pop()!;
      if (!cardHtml.includes(`./files/${fileName}`)) throw new Error(`図書カードに ${fileName} へのリンクがない`);
      history.push(`図書カード取得 ${card.meta.fetchedAt}${card.fromCache ? '（キャッシュ）' : ''} sha256=${card.meta.sha256.slice(0, 16)}`);
      const info = readCard(cardHtml);
      const person = readPerson(cardHtml);
      if (!person) throw new Error('図書カードに作家データ（人物ID）がない');
      const authorId = authorIdOf(person.personId);
      const published = publishedYear(info.firstPublication);
      const rights = judgeRights(info);
      if (!rights.ok) {
        held.push({ id, title: item.title, author: item.author, reason: rights.reasons.join(' / '), cardUrl: item.cardUrl });
        console.log(`保留 ${item.title}: ${rights.reasons.join(' / ')}`);
        continue;
      }
      const file = await fetchCached(item.xhtmlUrl);
      const head = file.body.subarray(0, 200).toString('latin1');
      const enc = /encoding="([^"]+)"/.exec(head)?.[1] ?? 'Shift_JIS';
      const html = new TextDecoder(enc.toLowerCase() === 'shift_jis' ? 'shift_jis' : enc, { fatal: true }).decode(file.body);
      history.push(`XHTML取得 ${file.meta.fetchedAt}${file.fromCache ? '（キャッシュ）' : ''} ${enc} sha256=${file.meta.sha256.slice(0, 16)}`);
      const parsed = parseAozoraXhtml(html);
      const blocking = parsed.issues;
      if (blocking.length) {
        held.push({ id, title: item.title, author: item.author, reason: `未対応要素: ${blocking.slice(0, 5).map((i) => `${i.kind}(${i.detail})`).join(', ')}${blocking.length > 5 ? ` ほか${blocking.length - 5}件` : ''}`, cardUrl: item.cardUrl });
        console.log(`保留 ${item.title}: ${blocking.length} issues`, blocking.slice(0, 3));
        continue;
      }
      const parent = parentText(parsed.blocks);
      const indep = independentParentText(html).replace(/[ \t]/g, '');
      if (parent.replace(/[ \t]/g, '') !== indep) {
        held.push({ id, title: item.title, author: item.author, reason: '親文字列が原資料と一致しない', cardUrl: item.cardUrl });
        console.log(`保留 ${item.title}: 照合不一致`);
        continue;
      }
      if (/\uFFFD/.test(parent)) throw new Error('文字化け（置換文字）を検出');
      history.push(`本文領域(div.main_text)をパース: 段落${parsed.blocks.filter((b) => b.k === 'p').length}、見出し${parsed.chapters.length}、ルビ${parsed.blocks.reduce((a, b) => a + (b.k === 'p' ? b.c.filter((c) => c.k === 'r').length : 0), 0)}`);
      if (parsed.gaijiCount) history.push(`外字${parsed.gaijiCount}箇所をUnicodeへ置換`);
      if (parsed.droppedNotes.length) history.push(`入力者注（字句を変えないもの）を除去: ${[...new Set(parsed.droppedNotes)].join('、')}`);
      history.push('親文字列を独立抽出と照合: 一致');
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
          firstPublication: info.firstPublication,
          kana: info.kana,
          processing: [
            'XHTMLの本文領域のみを構造化データ（段落・見出し・ルビ・傍点）へ変換',
            '空行の連続を余白として保持し、作品冒頭と末尾の空行を除去',
            ...(parsed.droppedNotes.length ? ['入力者注のうち字句を変えないもの（レイアウト指定・「ママ」注記）を除去'] : []),
            ...(parsed.gaijiCount ? [`外字画像（JIS X 0213 第3・第4水準）${parsed.gaijiCount}箇所を、注記の面区点番号に対応するUnicode文字へ置換`] : []),
            '字句の変更・現代語化・要約・改行の追加は行っていない',
          ],
        },
      };
      const path = `/data/v1/works/${id}.json`;
      writeFileSync(join(ROOT, 'public', path), JSON.stringify(work));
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
        path,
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
        firstChars: parent.slice(0, 30),
        lastChars: parent.slice(-30),
        firstPublication: info.firstPublication,
        kana: info.kana,
        rights: rights.reasons,
        history,
      });
      console.log(`採用 ${work.title} / ${work.author} ${chars}字 ${work.minutes}分`);
    } catch (e) {
      held.push({ id, title: item.title, author: item.author, reason: `エラー: ${(e as Error).message}`, cardUrl: item.cardUrl });
      console.log(`保留 ${item.title}: ${(e as Error).message}`);
    }
  }
  const index: WorkIndex = { version: 1, generatedAt: new Date().toISOString(), works: summaries };
  writeFileSync(join(OUT, 'index.json'), JSON.stringify(index));
  writeFileSync(join(DATA, 'import-log.json'), JSON.stringify({ generatedAt: index.generatedAt, source: 'https://www.aozora.gr.jp/', rule: 'https://www.aozora.gr.jp/guide/kijyunn.html', works: log }, null, 2));
  writeFileSync(join(DATA, 'held.json'), JSON.stringify(held, null, 2));
  console.log(`採用 ${summaries.length} 作品 / ${new Set(summaries.map((s) => s.author)).size} 作家、保留 ${held.length}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
