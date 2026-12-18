/**
 * 作品データ（.works/）を非公開の R2 バケットへ送る。
 *
 *   npm run works:seed      ローカル（wrangler dev / E2E が使う .wrangler/state）へ書き込む
 *   npm run works:upload    本番の R2 バケットへ送る（変わったものだけ。manifest は最後に送る）
 *
 * 送るもの: raw/（原文。改変しない） display/v1/（表示用データ） manifest.json（配信可否の一覧）
 * R2 バケットは公開設定（r2.dev・カスタムドメイン）を使わない。読み出しは Worker の binding だけ。
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { BUCKET, MANIFEST_PATH, ROOT, WORKS_DIR } from './paths.ts';

const TYPES: Record<string, string> = { '.json': 'application/json; charset=utf-8', '.html': 'application/octet-stream' };

function walk(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

/** 送るファイル。manifest.json は必ず最後（参照先がそろってから配信対象を切り替える） */
export function objects(): { key: string; path: string; type: string }[] {
  if (!existsSync(MANIFEST_PATH)) throw new Error('.works/manifest.json がない。先に npm run import:works を実行する');
  const files = [...walk(join(WORKS_DIR, 'raw')), ...walk(join(WORKS_DIR, 'display'))].sort();
  const list = files.map((p) => {
    const key = relative(WORKS_DIR, p).split(sep).join('/');
    // 原文は取得したバイト列のまま。文字コードを解釈させないよう octet-stream で置く
    const type = key.startsWith('raw/') ? 'application/octet-stream' : (TYPES[key.slice(key.lastIndexOf('.'))] ?? 'application/octet-stream');
    return { key, path: p, type };
  });
  return [...list, { key: 'manifest.json', path: MANIFEST_PATH, type: TYPES['.json'] }];
}

/**
 * ローカル（wrangler dev）の状態を用意する。
 *  --persist <dir>  wrangler dev --persist-to <dir> と同じ場所に書く（省略時は .wrangler/state）
 *  --reset-db       ローカルの D1 を消して migrations/ を適用し直す（試験の前に空にする）
 */
async function seedLocal() {
  const pi = process.argv.indexOf('--persist');
  const base = pi > 0 ? join(ROOT, process.argv[pi + 1]) : join(ROOT, '.wrangler', 'state');
  if (process.argv.includes('--reset-db')) {
    rmSync(join(base, 'v3', 'd1'), { recursive: true, force: true });
    execFileSync('npx', ['wrangler', 'd1', 'migrations', 'apply', 'sereal-db', '--local', '--persist-to', base], { stdio: ['ignore', 'ignore', 'inherit'], cwd: ROOT, env: { ...process.env, CI: '1' } });
    console.log(`ローカルの D1 を作り直しました（${relative(ROOT, base)}）`);
  }
  const { getPlatformProxy } = await import('wrangler');
  const proxy = await getPlatformProxy<{ WORKS: { put(key: string, value: Uint8Array, opts: { httpMetadata: { contentType: string } }): Promise<unknown> } }>({ configPath: join(ROOT, 'wrangler.jsonc'), persist: { path: join(base, 'v3') } });
  try {
    const list = objects();
    for (const o of list) await proxy.env.WORKS.put(o.key, readFileSync(o.path), { httpMetadata: { contentType: o.type } });
    console.log(`ローカルの R2（${BUCKET}）へ ${list.length} 件を書き込みました`);
  } finally {
    await proxy.dispose();
  }
}

function uploadRemote(onlyManifest: boolean) {
  const statePath = join(WORKS_DIR, '.uploaded-remote.json');
  const done: Record<string, string> = existsSync(statePath) ? JSON.parse(readFileSync(statePath, 'utf8')) : {};
  const list = onlyManifest ? objects().filter((o) => o.key === 'manifest.json') : objects();
  let sent = 0;
  for (const o of list) {
    const hash = createHash('sha256').update(readFileSync(o.path)).digest('hex');
    if (done[o.key] === hash && o.key !== 'manifest.json') continue;
    execFileSync('npx', ['wrangler', 'r2', 'object', 'put', `${BUCKET}/${o.key}`, '--file', o.path, '--content-type', o.type, '--remote'], { stdio: ['ignore', 'ignore', 'inherit'], cwd: ROOT });
    done[o.key] = hash;
    writeFileSync(statePath, JSON.stringify(done, null, 2));
    sent++;
  }
  console.log(`R2（${BUCKET}）へ ${sent} 件を送りました（変更なし ${list.length - sent} 件）`);
}

const mode = process.argv[2];
if (mode === 'seed') await seedLocal();
else if (mode === 'upload') uploadRemote(process.argv.includes('--manifest-only'));
else {
  console.error('usage: tsx scripts/works-store.ts seed|upload [--manifest-only]');
  process.exit(2);
}
