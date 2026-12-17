/**
 * 推薦データの事前計算（管理者用）。Cloudflare Workers AI の多言語埋め込みモデルを REST API で呼ぶ。
 *
 *   CLOUDFLARE_API_TOKEN=... [CLOUDFLARE_ACCOUNT_ID=...] npm run ai:embed [-- --force]
 *
 * - 各作品の冒頭約300字（題名・著者・見出しを除く親文字）だけを送る。閲覧履歴や個人情報は送らない
 * - モデル名と入力のハッシュが前回と同じなら API を呼ばない（重複実行の防止）
 * - ベクトルを正規化し、コサイン類似度の総当たりで近い作品を計算して public/data/v1/recs.json に保存
 * - 実行記録を data/ai-log.json に残す
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Recs, Work, WorkIndex } from '../src/shared/types.ts';
import { blockParent } from '../src/shared/text.ts';

export const MODEL = '@cf/baai/bge-m3';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const PUB = join(ROOT, 'public');
const INPUT_CHARS = 300;
const NEIGHBORS = 6;

export function openingInput(w: Work): string {
  let s = '';
  for (const b of w.blocks) {
    if (b.k !== 'p') continue;
    s += blockParent(b).replace(/[\s\u3000]+/g, '');
    if (s.length >= INPUT_CHARS) break;
  }
  return s.slice(0, INPUT_CHARS);
}

export function normalize(v: number[]): number[] {
  const n = Math.sqrt(v.reduce((a, x) => a + x * x, 0)) || 1;
  return v.map((x) => x / n);
}
export const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);

export function neighbors(ids: string[], vecs: number[][], k = NEIGHBORS): Recs['neighbors'] {
  const unit = vecs.map(normalize);
  const out: Recs['neighbors'] = {};
  ids.forEach((id, i) => {
    out[id] = ids
      .map((other, j) => ({ id: other, score: Math.round(dot(unit[i], unit[j]) * 10000) / 10000 }))
      .filter((x) => x.id !== id)
      .sort((a, b) => b.score - a.score)
      .slice(0, k);
  });
  return out;
}

async function accountId(): Promise<string> {
  if (process.env.CLOUDFLARE_ACCOUNT_ID) return process.env.CLOUDFLARE_ACCOUNT_ID;
  const r = await fetch('https://api.cloudflare.com/client/v4/accounts', { headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}` } });
  const j = (await r.json()) as { result?: { id: string }[] };
  if (!j.result?.[0]?.id) throw new Error('アカウントIDを取得できません');
  return j.result[0].id;
}

async function main() {
  const force = process.argv.includes('--force');
  const ix: WorkIndex = JSON.parse(readFileSync(join(PUB, 'data/v1/index.json'), 'utf8'));
  const works: Work[] = ix.works.map((s) => JSON.parse(readFileSync(join(PUB, s.path), 'utf8')));
  const ids = works.map((w) => w.id);
  const inputs = works.map(openingInput);
  const inputHash = createHash('sha256').update(JSON.stringify({ model: MODEL, ids, inputs })).digest('hex');
  const recsPath = join(PUB, 'data/v1/recs.json');
  if (!force && existsSync(recsPath)) {
    const prev: Recs = JSON.parse(readFileSync(recsPath, 'utf8'));
    if (prev.inputHash === inputHash && prev.model === MODEL) {
      console.log('入力とモデルが前回と同じため、Workers AI は呼び出しません');
      return;
    }
  }
  if (!process.env.CLOUDFLARE_API_TOKEN) throw new Error('CLOUDFLARE_API_TOKEN が必要です');
  const acct = await accountId();
  const started = Date.now();
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${acct}/ai/run/${MODEL}`, {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.CLOUDFLARE_API_TOKEN}`, 'content-type': 'application/json' },
    body: JSON.stringify({ text: inputs }),
  });
  const body = (await res.json()) as { success?: boolean; result?: { data?: number[][]; shape?: number[] }; errors?: unknown[] };
  if (!res.ok || !body.success || !body.result?.data) throw new Error(`Workers AI エラー: HTTP ${res.status} ${JSON.stringify(body.errors ?? '')}`);
  const vecs = body.result.data;
  if (vecs.length !== ids.length) throw new Error(`埋め込み件数が一致しません ${vecs.length}/${ids.length}`);
  const recs: Recs = { model: MODEL, generatedAt: new Date().toISOString(), inputHash, neighbors: neighbors(ids, vecs) };
  writeFileSync(recsPath, JSON.stringify(recs));
  mkdirSync(join(ROOT, 'data'), { recursive: true });
  const title = (id: string) => works.find((w) => w.id === id)!.title;
  const log = {
    model: MODEL,
    endpoint: 'POST /client/v4/accounts/{account_id}/ai/run/@cf/baai/bge-m3',
    generatedAt: recs.generatedAt,
    elapsedMs: Date.now() - started,
    count: vecs.length,
    dimensions: vecs[0]?.length,
    shape: body.result.shape,
    inputChars: INPUT_CHARS,
    inputHash,
    inputSha256PerWork: Object.fromEntries(ids.map((id, i) => [id, createHash('sha256').update(inputs[i]).digest('hex').slice(0, 16)])),
    examples: ids.slice(0, 8).map((id) => ({ work: title(id), nearest: recs.neighbors[id].slice(0, 3).map((n) => `${title(n.id)} (${n.score})`) })),
  };
  writeFileSync(join(ROOT, 'data/ai-log.json'), JSON.stringify(log, null, 2));
  console.log(JSON.stringify({ model: log.model, count: log.count, dimensions: log.dimensions, inputHash: inputHash.slice(0, 16), elapsedMs: log.elapsedMs }, null, 2));
  for (const e of log.examples) console.log(`${e.work} → ${e.nearest.join(' / ')}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
