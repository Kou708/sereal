/**
 * 作品データの置き場所。
 * 本文（原文・表示用データ）は .works/ に生成し、Git には含めない（.gitignore）。公開時は非公開の R2 バケットへ送る。
 * リポジトリに含めるのは本文を含まない権利情報（data/rights/registry.json）だけ。
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const WORKS_DIR = join(ROOT, '.works');
/** 表示用データ（R2 の display/v1/ と同じ構成） */
export const DISPLAY_DIR = join(WORKS_DIR, 'display', 'v1');
/** 取得した原文（改変しない。R2 の raw/ と同じ構成） */
export const RAW_DIR = join(WORKS_DIR, 'raw');
export const MANIFEST_PATH = join(WORKS_DIR, 'manifest.json');
export const REGISTRY_PATH = join(ROOT, 'data', 'rights', 'registry.json');
/** R2 バケット名（wrangler.jsonc の r2_buckets と同じ） */
export const BUCKET = 'sereal-works';
