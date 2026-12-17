/**
 * dist/ の静的ファイルを Worker スクリプトに同梱する形へ変換する（同梱デプロイ用）。
 *
 *   npm run build && tsx scripts/embed-assets.ts    → .embed/assets.ts と .embed/entry.ts を生成
 *   wrangler deploy -c wrangler.embed.jsonc
 *
 * 通常の配信（Workers Static Assets）では使わない。package.json の deploy:embedded を参照。
 */
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, process.env.EMBED_DIST ?? 'dist');
const OUT = join(ROOT, process.env.EMBED_OUT ?? '.embed');

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2',
  '.webp': 'image/webp',
};
// Static Assets 専用の設定ファイルは配信しない
const SKIP = new Set(['_headers', '_redirects']);

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}

const files: Record<string, { b64: string; type: string; etag: string }> = {};
let total = 0;
for (const p of walk(DIST).sort()) {
  const rel = '/' + relative(DIST, p).split(sep).join('/');
  if (SKIP.has(rel.slice(1))) continue;
  const ext = rel.slice(rel.lastIndexOf('.'));
  const type = TYPES[ext];
  if (!type) throw new Error(`未対応の拡張子: ${rel}`);
  const buf = readFileSync(p);
  total += buf.length;
  files[rel] = { b64: buf.toString('base64'), type, etag: `"${createHash('sha256').update(buf).digest('hex').slice(0, 32)}"` };
}

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'assets.ts'), `// 自動生成（scripts/embed-assets.ts）。編集しない\nexport default ${JSON.stringify(files)} as Record<string, { b64: string; type: string; etag: string }>;\n`);
writeFileSync(
  join(OUT, 'entry.ts'),
  `// 自動生成（scripts/embed-assets.ts）。編集しない
import worker, { type Env } from '../src/worker/index';
import { embeddedFetcher } from '../src/worker/embedded';
import files from './assets';

const ASSETS = embeddedFetcher(files);
export default {
  fetch(req: Request, env: Omit<Env, 'ASSETS'>): Promise<Response> {
    return worker.fetch(req, { ...env, ASSETS });
  },
};
`,
);
console.log(`同梱アセット ${Object.keys(files).length} 件、${(total / 1024).toFixed(0)} KiB`);
