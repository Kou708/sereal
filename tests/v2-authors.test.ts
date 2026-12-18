import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { displayIndex } from './helpers/works';
import type { AuthorIndex, WorkIndex } from '../src/shared/types.ts';
import { publishedYear } from '../scripts/authors/card.ts';

const ROOT = join(__dirname, '..');
const ix: WorkIndex = displayIndex();
const au: AuthorIndex = JSON.parse(readFileSync(join(ROOT, 'public/data/v1/authors.json'), 'utf8'));

describe('作家データ', () => {
  it('全作品の authorId が authors.json にあり、IDは aozora-person-数字', () => {
    const ids = new Set(au.authors.map((a) => a.id));
    for (const w of ix.works) expect(ids.has(w.authorId)).toBe(true);
    for (const a of au.authors) expect(a.id).toMatch(/^aozora-person-\d+$/);
  });
  it('作家に読み・青空文庫URLがあり、肖像は実ファイルとクレジットを伴う', () => {
    for (const a of au.authors) {
      expect(a.kana.length).toBeGreaterThan(0);
      expect(a.aozoraUrl).toMatch(/^https:\/\/www\.aozora\.gr\.jp\/index_pages\/person\d+\.html$/);
      if (a.portrait) {
        expect(existsSync(join(ROOT, 'public', a.portrait.src))).toBe(true);
        expect(existsSync(join(ROOT, 'public', a.portrait.src.replace('.webp', '@2x.webp')))).toBe(true);
        expect(a.portrait.credit && a.portrait.license && a.portrait.sourceUrl).toBeTruthy();
      }
    }
  });
  it('NDL由来の肖像は出典表示と人物ページURLを持つ', () => {
    const withPortrait = au.authors.filter((a) => a.portrait);
    expect(withPortrait.length).toBeGreaterThan(0);
    for (const a of withPortrait) {
      expect(a.portrait?.credit).toBe('国立国会図書館「近代日本人の肖像」');
      expect(a.portrait?.sourceUrl).toMatch(/^https:\/\/www\.ndl\.go\.jp\/portrait\/datas\/\d+$/);
    }
  });
  it('肖像ごとに出典元・原典URL・著作権の状態・ライセンス・商用利用可否・加工内容・権利確認日を持つ', () => {
    for (const a of au.authors.filter((x) => x.portrait)) {
      const p = a.portrait!;
      expect(p.sourceName, a.name).toBe('国立国会図書館「近代日本人の肖像」');
      expect(p.imageUrl, a.name).toMatch(/^https:\/\/www\.ndl\.go\.jp\/portrait\/img\/portrait\/\d+_\d+\.jpg$/);
      expect(p.copyrightStatus, a.name).toContain('保護期間満了');
      expect(p.commercialUse?.allowed, a.name).toBe(true);
      expect(p.commercialUse?.basisUrl, a.name).toBe('https://www.ndl.go.jp/portrait/about');
      expect(p.commercialUse?.basis, a.name).toContain('商用でご利用いただく場合も同様です');
      expect(p.processing, a.name).toContain('切り出し');
      expect(p.checkedAt, a.name).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      // 画像は自サービス内に保存したものを使う（外部の画像URLを直接表示しない）
      expect(p.src.startsWith('/portraits/'), a.name).toBe(true);
    }
  });
  it('全著者に権利確認の結果（確認済み・差し替え済み・未確認）があり、肖像の無い著者は未確認', () => {
    for (const a of au.authors) {
      expect(['確認済み', '差し替え済み', '未確認'], a.name).toContain(a.portraitAudit?.status);
      expect(a.portraitAudit?.checkedAt, a.name).toBeTruthy();
      if (!a.portrait) expect(a.portraitAudit?.status, a.name).toBe('未確認');
      else expect(a.portraitAudit?.status, a.name).not.toBe('未確認');
    }
  });
  it('初出年は元号と整合する場合のみ', () => {
    expect(publishedYear('「新潮」1919（大正8）年5月')).toBe('1919');
    expect(publishedYear('「新潮」1919（大正9）年5月')).toBeUndefined();
    expect(publishedYear('')).toBeUndefined();
  });
});
