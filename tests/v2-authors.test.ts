import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AuthorIndex, WorkIndex } from '../src/shared/types.ts';
import { publishedYear } from '../scripts/authors/card.ts';

const ROOT = join(__dirname, '..');
const ix: WorkIndex = JSON.parse(readFileSync(join(ROOT, 'public/data/v1/index.json'), 'utf8'));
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
  it('初出年は元号と整合する場合のみ', () => {
    expect(publishedYear('「新潮」1919（大正8）年5月')).toBe('1919');
    expect(publishedYear('「新潮」1919（大正9）年5月')).toBeUndefined();
    expect(publishedYear('')).toBeUndefined();
  });
});
