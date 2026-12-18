/**
 * 配信可否の一覧（manifest.json）を権利情報から作る。
 * 権利確認が完了し（status=cleared）、公開に必要な情報がすべてそろった作品だけを載せる。
 * Worker は manifest に載っていない作品の本文を返さない。
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import type { RightsRecord, WorksManifest } from '../src/shared/types.ts';
import { publishable } from './aozora/rights.ts';
import { MANIFEST_PATH } from './paths.ts';

export function buildManifest(records: RightsRecord[], now = new Date().toISOString()): WorksManifest {
  const works: WorksManifest['works'] = {};
  for (const r of records) {
    // 公開停止中の作品は「停止中」と分かる応答を返すために載せる（本文は返さない）
    if (r.status === 'suspended') {
      works[r.id] = { status: 'suspended', regions: [], displayKey: '', displaySha256: '', title: r.display?.title ?? r.title, author: r.display?.author ?? r.author };
      continue;
    }
    if (!publishable(r).ok || !r.display) continue;
    works[r.id] = { status: r.status, regions: r.regions, displayKey: r.display.storageKey, displaySha256: r.display.sha256, title: r.display.title, author: r.display.author };
  }
  return { version: 1, generatedAt: now, indexKey: 'display/v1/index.json', works };
}

export function writeManifest(records: RightsRecord[]): WorksManifest {
  const m = buildManifest(records);
  mkdirSync(dirname(MANIFEST_PATH), { recursive: true });
  writeFileSync(MANIFEST_PATH, JSON.stringify(m, null, 2));
  return m;
}
