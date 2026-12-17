import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '..');
const SKIP = new Set(['node_modules', 'dist', '.embed', '.git', '.wrangler', '.cache', 'public', 'test-results', 'playwright-report', 'package-lock.json']);
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    if (SKIP.has(n)) return [];
    const p = join(dir, n);
    return statSync(p).isDirectory() ? files(p) : [p];
  });
}

describe('名称の点検', () => {
  const list = files(ROOT).filter((f) => /\.(ts|tsx|js|json|jsonc|md|html|css|yml|yaml|webmanifest|svg)$/.test(f) && !f.includes('naming.test.ts') && !f.includes('11-naming.spec.ts'));
  it('テンプレート名・仮のサービス名が残っていない', () => {
    const bad = /(Vite \+ React|vite-project|my-app|create-react-app|react-app|hello-world|TODO: ?name|u60|bloom-ai|bloom-talk|最後の郵便配達|蒼井 瑞季)/i;
    const hits = list.filter((f) => bad.test(readFileSync(f, 'utf8'))).map((f) => relative(ROOT, f));
    expect(hits).toEqual([]);
  });
  it('package.json は sereal・private', () => {
    const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
    expect(pkg.name).toBe('sereal');
    expect(pkg.private).toBe(true);
  });
  it('マニフェストの name と short_name は SEREAL', () => {
    const m = JSON.parse(readFileSync(join(ROOT, 'public/manifest.webmanifest'), 'utf8'));
    expect(m.name).toBe('SEREAL');
    expect(m.short_name).toBe('SEREAL');
  });
  it('Worker 名は本番 sereal、プレビュー sereal-preview', () => {
    const w = readFileSync(join(ROOT, 'wrangler.jsonc'), 'utf8');
    expect(w).toContain('"name": "sereal"');
    expect(w).toContain('"name": "sereal-preview"');
  });
  it('発見画面と読書画面のコンポーネントにブランド表示を置かない', () => {
    for (const f of ['src/app/Feed.tsx', 'src/app/Reader.tsx', 'src/app/Body.tsx', 'src/app/Skeleton.tsx']) {
      expect(readFileSync(join(ROOT, f), 'utf8')).not.toMatch(/SEREAL/);
    }
  });
});
