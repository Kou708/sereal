import { createHash } from 'node:crypto';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { displayIndex, displayWork, WORKS_DIR } from './helpers/works';
import { independentParentText } from '../scripts/aozora/parse';
import type { Recs, Work, WorkIndex } from '../src/shared/types.ts';
import { countChars, minutesFor, parentText } from '../src/shared/text.ts';

const ROOT = join(__dirname, '..');
const ix: WorkIndex = displayIndex();
const log = JSON.parse(readFileSync(join(ROOT, 'data/import-log.json'), 'utf8')) as { works: { id: string; parentSha256: string; parentChars: number; rights: string[]; fileUrl: string; cardUrl: string }[] };
const works: Work[] = ix.works.map((s) => displayWork(s.id));
const sha = (s: string | Buffer) => createHash('sha256').update(s).digest('hex');

describe('収録作品のデータ整合性（全件）', () => {
  it('24作品以上・8作家以上', () => {
    expect(ix.works.length).toBeGreaterThanOrEqual(24);
    expect(new Set(ix.works.map((w) => w.author)).size).toBeGreaterThanOrEqual(8);
  });

  it('IDの重複がない', () => {
    expect(new Set(ix.works.map((w) => w.id)).size).toBe(ix.works.length);
  });

  for (const w of works) {
    describe(`${w.title}（${w.id}）`, () => {
      const entry = log.works.find((l) => l.id === w.id)!;
      const summary = ix.works.find((s) => s.id === w.id)!;
      const text = parentText(w.blocks);

      it('取り込み記録があり、権利根拠が記録されている', () => {
        expect(entry).toBeTruthy();
        expect(entry.rights.length).toBeGreaterThanOrEqual(2);
        expect(entry.cardUrl).toMatch(/^https:\/\/www\.aozora\.gr\.jp\/cards\/\d+\/card\d+\.html$/);
        expect(entry.fileUrl).toMatch(/^https:\/\/www\.aozora\.gr\.jp\/cards\/\d+\/files\/[\w]+\.html$/);
      });
      it('親文字列が原資料から取り出した文字列（取り込み時に独立抽出と照合済み）のハッシュと一致', () => {
        expect(sha(text)).toBe(entry.parentSha256);
      });
      it('保管した原文（取得時のバイト列）が権利情報のハッシュと一致し、親文字列は原文からの独立抽出と一致', () => {
        const r = w.rights!;
        expect(r.original).not.toBeNull();
        const raw = readFileSync(join(WORKS_DIR, r.original!.storageKey));
        expect(sha(raw)).toBe(r.original!.sha256);
        expect(raw.length).toBe(r.original!.bytes);
        const html = new TextDecoder(r.original!.encoding.toLowerCase() === 'shift_jis' ? 'shift_jis' : r.original!.encoding, { fatal: true }).decode(raw);
        expect(text.replace(/[ \t]/g, '')).toBe(independentParentText(html).replace(/[ \t]/g, ''));
      });
      it('文字化け・空本文・題名の混入がない', () => {
        expect(text).not.toMatch(/\uFFFD/);
        expect(countChars(text)).toBeGreaterThan(500);
        expect(text.slice(0, 40)).not.toContain('底本');
        expect(text).not.toContain('青空文庫作成ファイル');
      });
      it('段落IDが原文の順に連番', () => {
        const ps = w.blocks.filter((b) => b.k === 'p').map((b) => (b.k === 'p' ? Number(b.id.slice(1)) : 0));
        ps.forEach((n, i) => expect(n).toBe(i + 1));
      });
      it('ルビは親文字と読みが空でない', () => {
        for (const b of w.blocks) if (b.k === 'p') for (const i of b.c) if (i.k === 'r') expect(i.b.length > 0 && i.rt.length > 0).toBe(true);
      });
      it('フィードの冒頭は全文の先頭そのもの', () => {
        expect(JSON.stringify(summary.opening)).toBe(JSON.stringify(w.blocks.slice(0, summary.opening.length)));
        expect(text.replace(/^[\s\u3000]+/, '').startsWith(summary.head)).toBe(true);
      });
      it('字数と読了目安（毎分500字・切り上げ）', () => {
        expect(w.chars).toBe(countChars(text));
        expect(w.minutes).toBe(minutesFor(w.chars));
        expect(summary.minutes).toBe(w.minutes);
      });
      it('目次は実在する見出しだけ', () => {
        for (const c of w.chapters) expect(w.blocks.some((b) => b.k === 'h' && b.id === c.id && b.text === c.title)).toBe(true);
      });
      it('出典に底本と青空文庫のURLを保持', () => {
        expect(w.source!.bibliography.some((l) => l.startsWith('底本'))).toBe(true);
        expect(w.source!.cardUrl).toBe(entry.cardUrl);
        expect(w.source!.processing.length).toBeGreaterThan(0);
      });
      it('共有画像がある', () => {
        expect(existsSync(join(ROOT, 'public/og', `${w.id}.png`))).toBe(true);
      });
    });
  }

  it('推薦データは全作品を対象に Workers AI のモデルで生成されている', () => {
    const recs: Recs = JSON.parse(readFileSync(join(ROOT, 'public/data/v1/recs.json'), 'utf8'));
    expect(recs.model).toBe('@cf/baai/bge-m3');
    expect(Object.keys(recs.neighbors).sort()).toEqual(ix.works.map((w) => w.id).sort());
    for (const [id, ns] of Object.entries(recs.neighbors)) {
      expect(ns.length).toBeGreaterThan(0);
      expect(ns.some((n) => n.id === id)).toBe(false);
      for (const n of ns) expect(n.score).toBeGreaterThan(-1);
    }
  });
});
