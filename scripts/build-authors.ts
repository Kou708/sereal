/**
 * 作家データ（public/data/v1/authors.json）と肖像の生成（再現可能）
 *
 *   npm run authors
 *
 * - 作家の読み・生没年・人物IDは、取り込み済みの図書カード（.cache/aozora、青空文庫公式から取得済み）から読む。
 * - 肖像は scripts/authors/crops.json に載せた候補だけを対象にする（source: 'ndl' | 'commons'）。
 *   - ndl: 国立国会図書館「近代日本人の肖像」。実行時に /portrait/about を取得し、
 *     「全て著作権保護期間が満了」「お申込みは必要ありません」「商用も同様」の文言を確認できなければ全件不採用。
 *     人物ページの名前・生没年が作家データと一致しなければ不採用。1秒以上の間隔・キャッシュ（.cache/ndl）。
 *   - commons: 実行時に Commons の API でライセンス(extmetadata)を確認し、PD 系でなければ採用しない（429 のため現状は未使用）。
 *   取得できない・疑わしい場合は portrait: null。
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { authorIdOf, readPerson, type PersonData } from './authors/card.ts';
import type { Author, AuthorIndex, AuthorPortrait } from '../src/shared/types.ts';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache', 'commons');
const AOZORA_CACHE = join(ROOT, '.cache', 'aozora');
const UA = 'SEREAL-importer (low-frequency, cached; portrait license check)';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let last = 0;

type Crop = { left: number; top: number; size: number };
interface CommonsEntry { source?: 'commons'; file: string; crop: Crop; year?: string; note?: string }
interface NdlEntry { source: 'ndl'; page: number; image: string; crop: Crop; year?: string; note?: string }
type CropEntry = CommonsEntry | NdlEntry;

const NDL_CACHE = join(ROOT, '.cache', 'ndl');
const NDL_BASE = 'https://www.ndl.go.jp/portrait';
const NDL_UA = 'Mozilla/5.0 (X11; Linux x86_64) SEREAL-importer';
let ndlLast = 0;
async function ndlGet(url: string): Promise<Buffer | null> {
  mkdirSync(NDL_CACHE, { recursive: true });
  const p = join(NDL_CACHE, createHash('sha256').update(url).digest('hex').slice(0, 24) + '.bin');
  if (existsSync(p)) return readFileSync(p);
  const wait = 1200 - (Date.now() - ndlLast);
  if (wait > 0) await sleep(wait);
  ndlLast = Date.now();
  const res = await fetch(url, { headers: { 'user-agent': NDL_UA } });
  if (!res.ok) return null;
  const b = Buffer.from(await res.arrayBuffer());
  writeFileSync(p, b);
  return b;
}
const plain = (html: string) => html.replace(/<(script|style)[\s\S]*?<\/\1>/g, '').replace(/<[^>]+>/g, '\n').replace(/&amp;/g, '&').replace(/\s+/g, ' ');
const NORM: Record<string, string> = { 龍: '竜', 澤: '沢', 鷗: '鴎', 國: '国', 嶋: '島' };
const normName = (v: string) => v.replace(/[龍澤鷗國嶋]/g, (c) => NORM[c]).replace(/\s+/g, '');

/** 利用条件ページを実際に読み、必要な文言があるか確かめる。 */
async function ndlTerms(): Promise<{ ok: boolean; quote: string }> {
  const raw = await ndlGet(`${NDL_BASE}/about`);
  if (!raw) return { ok: false, quote: '' };
  const t = plain(raw.toString('utf8'));
  const m = /電子展示会「近代日本人の肖像」に掲載している肖像画像は、全て著作権保護期間が満了した画像を利用しています。.*?商用でご利用いただく場合も同様です。/.exec(t);
  const ok = !!m && m[0].includes('お申込みは必要ありません') && /出典の記載をお願いいたします/.test(t);
  return { ok, quote: m?.[0] ?? '' };
}

/** 人物ページを検証し、画像ごとの掲載資料（NDLデジタルコレクションの pid/コマ）も読む */
async function ndlPage(e: NdlEntry, p: PersonData) {
  const url = `${NDL_BASE}/datas/${e.page}`;
  const raw = await ndlGet(url);
  if (!raw) return { error: '人物ページを取得できなかった' as const };
  const html = raw.toString('utf8');
  const title = /<title>([^<｜]+)｜近代日本人の肖像/.exec(html)?.[1] ?? '';
  const years = /生没年.*?（\s*(\d{4})\s*年[^〜]*〜\s*(\d{4})\s*年/.exec(plain(html));
  if (normName(title) !== normName(p.name)) return { error: `人物ページの名前(${title})が作家データ(${p.name})と一致しない` as const };
  if (!years || years[1] !== p.born || years[2] !== p.died) return { error: `人物ページの生没年(${years?.[1]}-${years?.[2]})が作家データ(${p.born}-${p.died})と一致しない` as const };
  const alt = new RegExp(`/img/portrait/${e.image}\\.jpg`).test(html);
  if (!alt) return { error: `人物ページに画像 ${e.image} がない` as const };
  // 画像ごとの出典（掲載資料）は payload.js の photo 配列（NDLデジタルコレクション pid/冊/コマ）。コードとして実行せず文字列として読む。
  let material = '';
  const pay = /src="([^"]*\/datas\/\d+\/payload\.js)"/.exec(html)?.[1] ?? /(\/portrait\/_nuxt\/static\/\d+\/datas\/\d+)\/state\.js/.exec(html)?.[1]?.concat('/payload.js');
  if (pay) {
    const pr = await ndlGet(new URL(pay.replace('/portrait/_nuxt', '/portrait/portrait/_nuxt'), 'https://www.ndl.go.jp').href);
    if (pr) {
      const js = pr.toString('utf8');
      const head = /^__NUXT_JSONP__\("[^"]*", \(function\(([^)]*)\)\{/.exec(js);
      const photos = /photo:\[(.*?)\],ndla/.exec(js)?.[1];
      if (head && photos) {
        const params = head[1].split(',');
        const toks = js.slice(js.lastIndexOf('}(') + 2).replace(/\)+;?\s*$/, '').match(/"(?:[^"\\]|\\.)*"|[^,]+/g) ?? [];
        const vals = new Map(params.map((k, i) => [k, toks[i]]));
        const n = Number(/_(\d+)$/.exec(e.image)?.[1]) - 1;
        const tok = photos.split(',')[n]?.trim();
        const v = tok?.startsWith('"') ? tok : vals.get(tok ?? '');
        if (v) material = v.replace(/^"|"$/g, '').replace(/\\u002F/g, '/');
      }
    }
  }
  return { url, material: material ? `https://dl.ndl.go.jp/${material}` : '' };
}


async function cachedGet(url: string, ext: string): Promise<Buffer | null> {
  mkdirSync(CACHE, { recursive: true });
  const p = join(CACHE, createHash('sha256').update(url).digest('hex').slice(0, 24) + ext);
  if (existsSync(p)) return readFileSync(p);
  for (let i = 0; i < 4; i++) {
    const wait = 5000 - (Date.now() - last);
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const res = await fetch(url, { headers: { 'user-agent': UA } });
    if (res.ok) { const b = Buffer.from(await res.arrayBuffer()); writeFileSync(p, b); return b; }
    if (res.status !== 429) return null;
    await sleep(Number(res.headers.get('retry-after') ?? 30) * 1000 + 5000);
  }
  return null;
}

const NDL_CREDIT = '国立国会図書館「近代日本人の肖像」';
const NDL_LICENSE = '著作権保護期間が満了した画像（国立国会図書館が利用可と明示。申込不要・商用可・出典記載）';
let termsMemo: Promise<{ ok: boolean; quote: string }> | undefined;
const ndlTermsOnce = () => (termsMemo ??= ndlTerms());

const PD = /^(public domain|pd[- ]|cc0)/i;

async function verify(file: string) {
  const api = `https://commons.wikimedia.org/w/api.php?format=json&action=query&prop=imageinfo&iiprop=extmetadata|url|mime&titles=${encodeURIComponent('File:' + file)}`;
  const raw = await cachedGet(api, '.json');
  if (!raw) return null;
  const page = Object.values(JSON.parse(raw.toString('utf8')).query?.pages ?? {})[0] as { imageinfo?: { url: string; mime: string; extmetadata: Record<string, { value: string }> }[] } | undefined;
  const info = page?.imageinfo?.[0];
  if (!info) return null;
  const m = info.extmetadata;
  return { url: info.url, license: m.LicenseShortName?.value ?? '', usage: m.UsageTerms?.value ?? '', restrictions: m.Restrictions?.value ?? '', artist: m.Artist?.value?.replace(/<[^>]+>/g, '') ?? '', date: m.DateTimeOriginal?.value?.replace(/<[^>]+>/g, '') ?? '' };
}

async function main() {
  const index = JSON.parse(readFileSync(join(ROOT, 'public/data/v1/index.json'), 'utf8')) as { works: { authorId: string }[] };
  const log = JSON.parse(readFileSync(join(ROOT, 'data/import-log.json'), 'utf8')) as { works: { id: string; cardUrl: string }[] };
  const crops = (JSON.parse(readFileSync(join(ROOT, 'scripts/authors/crops.json'), 'utf8')) as { portraits: Record<string, CropEntry> }).portraits;
  const persons = new Map<string, PersonData>();
  for (const w of log.works) {
    const key = createHash('sha256').update(w.cardUrl).digest('hex').slice(0, 24);
    const p = join(AOZORA_CACHE, `${key}.bin`);
    if (!existsSync(p)) throw new Error(`図書カードのキャッシュがない: ${w.cardUrl}（npm run import:works を先に実行）`);
    const person = readPerson(readFileSync(p, 'utf8'));
    if (person) persons.set(authorIdOf(person.personId), person);
  }
  mkdirSync(join(ROOT, 'public/portraits'), { recursive: true });
  const authors: Author[] = [];
  const records: Record<string, unknown>[] = [];
  for (const id of [...new Set(index.works.map((w) => w.authorId))]) {
    const p = persons.get(id);
    if (!p) throw new Error(`作家データが見つからない: ${id}`);
    let portrait: AuthorPortrait | null = null;
    const rec: Record<string, unknown> = { id, name: p.name, aozoraUrl: p.aozoraUrl, decision: 'なし', reason: '採用候補が未登録（crops.json）' };
    const cand = crops[p.personId];
    if (cand?.source === 'ndl') {
      const terms = await ndlTermsOnce();
      const pg = terms.ok ? await ndlPage(cand, p) : null;
      if (!terms.ok) rec.reason = 'NDL の利用条件の文言を確認できなかったため不採用';
      else if (!pg || 'error' in pg) rec.reason = `${pg && 'error' in pg ? pg.error : '取得失敗'}ため不採用`;
      else {
        const img = await ndlGet(`${NDL_BASE}/img/portrait/${cand.image}.jpg`);
        if (!img) rec.reason = '画像を取得できなかったため不採用';
        else {
          const c = cand.crop;
          const meta = await sharp(img).metadata();
          if (c.left < 0 || c.top < 0 || c.left + c.size > (meta.width ?? 0) || c.top + c.size > (meta.height ?? 0)) throw new Error(`トリミングが画像外: ${p.name} ${JSON.stringify(c)} / ${meta.width}x${meta.height}`);
          // 色味をわずかに落とす（彩度 0.75）。古い写真の黄ばみをやや静めるだけで、明るさ・コントラストは変えない。
          const base = sharp(img).rotate().extract({ left: c.left, top: c.top, width: c.size, height: c.size }).modulate({ saturation: 0.75 });
          await base.clone().resize(96, 96).webp({ quality: 85 }).toFile(join(ROOT, `public/portraits/${id}.webp`));
          await base.clone().resize(192, 192).webp({ quality: 85 }).toFile(join(ROOT, `public/portraits/${id}@2x.webp`));
          portrait = { src: `/portraits/${id}.webp`, credit: NDL_CREDIT, license: NDL_LICENSE, sourceUrl: pg.url };
          Object.assign(rec, {
            decision: '採用', reason: undefined, source: 'NDL 近代日本人の肖像', sourceUrl: pg.url,
            imageUrl: `${NDL_BASE}/img/portrait/${cand.image}.jpg`, imageSha256: createHash('sha256').update(img).digest('hex'), imageSize: `${meta.width}x${meta.height}`,
            originalMaterial: pg.material || undefined, photoYear: cand.year,
            licenseBasis: { url: `${NDL_BASE}/about`, quote: terms.quote, termsUrl: 'https://www.ndl.go.jp/sitepolicy/terms (公共データ利用規約 第1.0版に準拠)' },
            nameCheck: `人物ページの名前・生没年(${p.born}-${p.died})が作家データと一致`,
            processing: `元画像(${meta.width}x${meta.height})から顔中心の正方形(left=${c.left},top=${c.top},size=${c.size}px)を切り出し、96px/192pxのwebpへ縮小。彩度を0.75倍にわずかに落とした（明るさ・コントラストは未変更）`,
            fetchedAt: new Date().toISOString(),
          });
        }
      }
    } else if (cand) {
      const v = await verify(cand.file);
      const ok = v && PD.test(v.license) && !v.restrictions;
      if (!v) rec.reason = 'Commons からライセンス情報を取得できなかったため不採用';
      else if (!ok) rec.reason = `ライセンスがPD系ではない(${v.license}${v.restrictions ? ' / ' + v.restrictions : ''})ため不採用`;
      else {
        const img = await cachedGet(v.url, '.img');
        if (!img) rec.reason = '画像を取得できなかったため不採用';
        else {
          const c = cand.crop;
          const base = sharp(img).rotate().extract({ left: c.left, top: c.top, width: c.size, height: c.size });
          await base.clone().resize(96, 96).webp({ quality: 85 }).toFile(join(ROOT, `public/portraits/${id}.webp`));
          await base.clone().resize(192, 192).webp({ quality: 85 }).toFile(join(ROOT, `public/portraits/${id}@2x.webp`));
          const sourceUrl = `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(cand.file.replace(/ /g, '_'))}`;
          portrait = { src: `/portraits/${id}.webp`, credit: `${v.artist || '撮影者不詳'}（Wikimedia Commons）`, license: v.license, sourceUrl };
          Object.assign(rec, { decision: '採用', reason: undefined, file: cand.file, sourceUrl, license: v.license, usageTerms: v.usage, photoYear: cand.year, processing: `元画像から顔中心の正方形(${c.left},${c.top},${c.size}px)を切り出し、96px/192pxのwebpへ縮小。色調補正なし`, verifiedAt: new Date().toISOString() });
        }
      }
    }
    authors.push({ id, name: p.name, kana: p.kana, ...(p.born ? { born: p.born } : {}), ...(p.died ? { died: p.died } : {}), aozoraUrl: p.aozoraUrl, portrait });
    records.push(rec);
  }
  const out: AuthorIndex = { version: 1, generatedAt: new Date().toISOString(), authors };
  writeFileSync(join(ROOT, 'public/data/v1/authors.json'), JSON.stringify(out));
  writeFileSync(join(ROOT, 'data/authors-log.json'), JSON.stringify({ generatedAt: out.generatedAt, source: 'https://www.aozora.gr.jp/ (作家データ) / https://www.ndl.go.jp/portrait/ (肖像)', policy: 'NDL「近代日本人の肖像」の利用条件(about)を実行時に確認でき、人物ページの名前・生没年が一致したもののみ採用。Commons は 429 のため未使用。不明は portrait: null', authors: records }, null, 2));
  console.log(`作家 ${authors.length}、肖像あり ${authors.filter((a) => a.portrait).length}`);
}
main().catch((e) => { console.error(e); process.exit(1); });
