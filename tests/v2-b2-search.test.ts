import { describe, expect, it } from 'vitest';
import { filterWorks, lengthOk, lifeSpan, lookupOf, normalize, resolveAuthor, DEFAULT_FILTER, type PageWork } from '../src/app/pages/lib';

const w = (id: string, title: string, author: string, minutes: number, head: string, authorId?: string): PageWork =>
  ({ id, title, author, minutes, chars: minutes * 500, head, hasChapters: false, opening: [], path: '', authorId }) as PageWork;

const works = [w('a', '桜の樹の下には', '梶井基次郎', 4, '桜の樹の下には屍体が', 'p1'), w('b', '夢十夜', '夏目漱石', 32, 'こんな夢を見た', 'p2'), w('c', '蜜柑', '芥川龍之介', 7, 'ＡＢＣ或曇った冬', 'p3')];
const l = lookupOf([{ id: 'p2', name: '夏目漱石', kana: 'なつめ そうせき', aozoraUrl: '', portrait: null }]);

describe('さがすの正規化と絞り込み', () => {
  it('全角半角・カナ・空白を無視する', () => {
    expect(normalize('ｱｲｳ　Ａｂｃ')).toBe('あいうabc');
    expect(filterWorks(works, { ...DEFAULT_FILTER, q: 'abc' }, l).map((x) => x.id)).toEqual(['c']);
    expect(filterWorks(works, { ...DEFAULT_FILTER, q: 'コンナ ヲ' }, l).map((x) => x.id)).toEqual(['b']);
    expect(filterWorks(works, { ...DEFAULT_FILTER, q: 'ナツメソウセキ' }, l).map((x) => x.id)).toEqual(['b']);
  });
  it('長さ・作家・並び', () => {
    expect(lengthOk(5, 's')).toBe(true);
    expect(lengthOk(16, 'm')).toBe(false);
    expect(lengthOk(16, 'l')).toBe(true);
    expect(filterWorks(works, { ...DEFAULT_FILTER, author: 'p3' }, l).map((x) => x.id)).toEqual(['c']);
    expect(filterWorks(works, { ...DEFAULT_FILTER, sort: 'short' }, l).map((x) => x.id)).toEqual(['a', 'c', 'b']);
  });
  it('作家ページの解決と生没年', () => {
    expect(resolveAuthor('p2', works, l)?.works.map((x) => x.id)).toEqual(['b']);
    expect(resolveAuthor('p1', works, l)?.name).toBe('梶井基次郎');
    expect(resolveAuthor('none', works, l)).toBeNull();
    expect(lifeSpan({ born: '1867', died: '1916' })).toBe('1867年–1916年');
    expect(lifeSpan({})).toBeNull();
  });
});
