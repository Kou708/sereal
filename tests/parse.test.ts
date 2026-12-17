import { describe, expect, it } from 'vitest';
import { parseAozoraXhtml, independentParentText, resolveGaiji } from '../scripts/aozora/parse.ts';
import { parentText } from '../src/shared/text.ts';

// 青空文庫XHTMLの構造だけを再現した最小の検証用文書（作品本文ではない）
const doc = (main: string) => `<?xml version="1.0" encoding="Shift_JIS"?>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ja"><head><title>t</title></head><body>
<h1 class="title">題名テスト</h1>
<h2 class="author">著者テスト</h2>
<div class="main_text"><br />
${main}
</div>
<div class="bibliographical_information">
<hr />
<br />
底本：「検証用」出版社<br />
入力：入力者<br />
</div>
<div class="notation_notes"><hr /><br />●表記について<br /><ul><li>注記一</li></ul></div>
</body></html>`;

describe('parseAozoraXhtml', () => {
  it('本文領域だけを段落・ルビ・傍点・見出しに変換し、題名や底本を混入させない', () => {
    const p = parseAozoraXhtml(
      doc(`<h3 class="o-midashi"><a class="midashi_anchor" id="midashi10">一</a></h3>
<br />
　<ruby><rb>或</rb><rp>（</rp><rt>ある</rt><rp>）</rp></ruby>日の<em class="sesame_dot">こと</em>である。<br />
「会話」<br />
<br />
<br />
<div class="jisage_2" style="margin-left: 2em">字下げ行<br /></div>
<div class="chitsuki_1" style="text-align:right; margin-right: 1em">地付き行</div>
`),
    );
    expect(p.title).toBe('題名テスト');
    expect(p.author).toBe('著者テスト');
    expect(p.issues).toEqual([]);
    expect(p.chapters).toEqual([{ id: 'h1', title: '一' }]);
    const text = parentText(p.blocks);
    expect(text).toBe('一　或日のことである。「会話」字下げ行地付き行');
    expect(text).not.toContain('題名テスト');
    expect(text).not.toContain('底本');
    const para = p.blocks.find((b) => b.k === 'p')!;
    expect(para.k === 'p' && para.c).toEqual([
      { k: 't', s: '　' },
      { k: 'r', b: '或', rt: 'ある' },
      { k: 't', s: '日の' },
      { k: 'em', s: 'こと', mark: 'sesame' },
      { k: 't', s: 'である。' },
    ]);
    expect(p.blocks.some((b) => b.k === 'gap' && b.n === 2)).toBe(true);
    expect(p.blocks.find((b) => b.k === 'p' && b.indent === 2)).toBeTruthy();
    expect(p.blocks.find((b) => b.k === 'p' && b.end === 1)).toBeTruthy();
    expect(p.bibliography).toEqual(['底本：「検証用」出版社', '入力：入力者']);
    expect(p.notationNotes).toContain('注記一');
  });

  it('独立抽出の親文字列とパーサの親文字列が一致する', () => {
    const html = doc(`　<ruby><rb>漢字</rb><rp>（</rp><rt>かんじ</rt><rp>）</rp></ruby>と<img src="../../../gaiji/1-88/1-88-85.png" alt="※(「目＋爭」、第3水準1-88-85)" class="gaiji" />の行。<br />
次の行<span class="notes">［＃「次の行」はママ］</span><br />
`);
    const p = parseAozoraXhtml(html);
    expect(p.issues).toEqual([]);
    expect(parentText(p.blocks)).toBe(independentParentText(html).replace(/[ \t]/g, ''));
    expect(parentText(p.blocks)).toContain('睜');
    expect(p.gaijiCount).toBe(1);
  });

  it('外字注記をJIS X 0213の面区点・Unicode指定から解決する', () => {
    expect(resolveGaiji('※(「目＋爭」、第3水準1-88-85)')).toBe('睜');
    expect(resolveGaiji('※(「てへん＋丑」、第4水準2-12-93)')).toBe('扭');
    expect(resolveGaiji('丸印、U+329E')).toBe('㊞');
    expect(resolveGaiji('※(「謎の字」)')).toBeNull();
  });

  it('未対応の要素（解決できない外字・図版）は issues に記録して保留できる', () => {
    const p = parseAozoraXhtml(doc(`文<img src="x.png" alt="※(「謎の字」)" class="gaiji" />と<img src="fig1.png" alt="図" /><br />`));
    expect(p.issues.map((i) => i.kind)).toEqual(['gaiji', 'unknown-element']);
  });

  it('空本文は保留対象', () => {
    const p = parseAozoraXhtml(doc('<br /><br />'));
    expect(p.issues.some((i) => i.kind === 'empty')).toBe(true);
  });
});
