/**
 * 作品の公開停止・再開（運営者用）
 *
 *   npm run takedown -- <作品ID> --reason "停止の理由（依頼元・日付など）"   公開停止
 *   npm run takedown -- <作品ID> --restore --reason "再開の理由"             再開（権利確認が通っている作品のみ）
 *   末尾に --upload を付けると、manifest を R2 に送って即時に反映する（Worker は最大60秒で反映）
 *
 * 権利情報（data/rights/registry.json）の status を変え、manifest を作り直す。本文や原文は消さない。
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import type { RightsRecord } from '../src/shared/types.ts';
import { publishable } from './aozora/rights.ts';
import { REGISTRY_PATH, ROOT } from './paths.ts';
import { writeManifest } from './works-manifest.ts';

const args = process.argv.slice(2);
const id = args.find((a) => !a.startsWith('--'));
const ri = args.indexOf('--reason');
const reason = ri >= 0 ? (args[ri + 1] ?? '').trim() : '';
const restore = args.includes('--restore');
if (!id || !reason) {
  console.error('usage: npm run takedown -- <作品ID> --reason "理由" [--restore] [--upload]');
  process.exit(2);
}
const reg = JSON.parse(readFileSync(REGISTRY_PATH, 'utf8')) as { works: RightsRecord[] } & Record<string, unknown>;
const r = reg.works.find((w) => w.id === id);
if (!r) {
  console.error(`権利情報に ${id} がない`);
  process.exit(1);
}
const at = new Date().toISOString();
if (restore) {
  if (r.status !== 'suspended') {
    console.error(`${id} は公開停止中ではない（status=${r.status}）`);
    process.exit(1);
  }
  r.status = 'cleared';
  const check = publishable(r);
  if (!check.ok) {
    console.error(`再開できない: ${check.missing.join('、')}`);
    process.exit(1);
  }
  r.statusNote = `${at} 再開: ${reason}`;
} else {
  r.status = 'suspended';
  r.statusNote = `${at} 公開停止: ${reason}`;
}
writeFileSync(REGISTRY_PATH, JSON.stringify(reg, null, 2) + '\n');
const m = writeManifest(reg.works);
console.log(`${id}（${r.title}）: ${r.status}。配信対象 ${Object.keys(m.works).length} 作品`);
if (args.includes('--upload')) {
  execFileSync('npx', ['tsx', 'scripts/works-store.ts', 'upload', '--manifest-only'], { stdio: 'inherit', cwd: ROOT });
} else {
  console.log('反映するには: npm run works:upload -- --manifest-only');
}
