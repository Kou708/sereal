/**
 * 単体テスト用: 作品データ（.works/、Git に含めない）を R2 の代わりに返す。
 * .works/ は npm run import:works で生成する（CI でも取り込みを先に実行する）。
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Work, WorkIndex } from '../../src/shared/types';

export const ROOT = join(__dirname, '..', '..');
export const WORKS_DIR = join(ROOT, '.works');
export const DISPLAY_DIR = join(WORKS_DIR, 'display', 'v1');

if (!existsSync(join(WORKS_DIR, 'manifest.json'))) {
  throw new Error('.works/ がありません。先に npm run import:works を実行してください（作品の本文は Git に含めていません）');
}

/** R2Bucket の get だけを持つ、ローカルファイルの読み出し */
export function localBucket(overrides: Record<string, string | null> = {}) {
  return {
    async get(key: string) {
      if (key in overrides) {
        const v = overrides[key];
        return v === null ? null : { text: async () => v, httpEtag: `"${createHash('sha256').update(v).digest('hex').slice(0, 16)}"` };
      }
      const p = join(WORKS_DIR, key);
      if (!existsSync(p)) return null;
      const buf = readFileSync(p);
      return { text: async () => buf.toString('utf8'), httpEtag: `"${createHash('sha256').update(buf).digest('hex').slice(0, 16)}"` };
    },
  };
}

export const displayIndex = (): WorkIndex => JSON.parse(readFileSync(join(DISPLAY_DIR, 'index.json'), 'utf8'));
export const displayWork = (id: string): Work => JSON.parse(readFileSync(join(DISPLAY_DIR, 'works', `${id}.json`), 'utf8'));
