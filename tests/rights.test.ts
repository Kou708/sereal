import { describe, expect, it } from 'vitest';
import { assessRights, parseCsv, publishable, rowsForWork, type CsvRow } from '../scripts/aozora/rights';
import { buildManifest } from '../scripts/works-manifest';
import type { RightsRecord } from '../src/shared/types';
import { displayIndex } from './helpers/works';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './helpers/works';

// 架空の作品行（本文は含まない）。列名は青空文庫の作家別作品一覧CSV（拡張版）と同じ
const base: CsvRow = {
  作品ID: '000001',
  作品名: '試験作品',
  原題: '',
  初出: '「試験」1920（大正9）年1月',
  文字遣い種別: '新字新仮名',
  作品著作権フラグ: 'なし',
  公開日: '2000-01-01',
  最終更新日: '2010-01-01',
  図書カードURL: 'https://www.aozora.gr.jp/cards/000001/card1.html',
  人物ID: '000001',
  姓: '試験',
  名: '太郎',
  役割フラグ: '著者',
  生年月日: '1880-01-01',
  没年月日: '1930-01-01',
  人物著作権フラグ: 'なし',
  底本名1: '試験全集',
  底本出版社名1: '試験社',
  底本初版発行年1: '1970（昭和45）年1月1日',
  入力に使用した版1: '1970年',
  校正に使用した版1: '1970年',
  入力者: '入力さん',
  校正者: '校正さん',
  'XHTML/HTMLファイルURL': 'https://www.aozora.gr.jp/cards/000001/files/1_1.html',
  'XHTML/HTMLファイル最終更新日': '2010-01-01',
  'XHTML/HTMLファイル修正回数': '0',
};
const CARD = '<html><body>図書カード <a href="./files/1_1.html">XHTML</a> 作家データ 分類：著者</body></html>';
const assess = (rows: CsvRow[], card = CARD, now = '2026-12-18T00:00:00.000Z') =>
  assessRights({ id: 'aozora-1', workId: 1, cardUrl: 'https://www.aozora.gr.jp/cards/000001/card1.html', xhtmlUrl: 'https://www.aozora.gr.jp/cards/000001/files/1_1.html', cardHtml: card, csvRows: rows, now });
const failed = (a: ReturnType<typeof assess>) => a.checks.filter((c) => !c.ok).map((c) => c.id);

/** 公開に必要な残りの項目（原文・表示用データ・加工履歴）を埋めた記録 */
const complete = (a: ReturnType<typeof assess>): RightsRecord => ({
  ...a,
  original: { url: 'u', fetchedAt: 't', sha256: 'x', bytes: 1, encoding: 'Shift_JIS', storageKey: 'raw/aozora/1/1_1.html', cardSha256: 'y', cardStorageKey: 'raw/aozora/1/card1.html' },
  display: { sha256: 'd', storageKey: 'display/v1/works/aozora-1.json', title: '試験作品', author: '試験太郎' },
  processing: [{ at: 't', tool: 'x', displaySha256: 'd', steps: ['変換'] }],
});

describe('作品ごとの権利確認', () => {
  it('作品・人物の著作権フラグが「なし」で、著者1人・翻訳者なし・日本語原著なら cleared（日本のみ配信・商用利用可）', () => {
    const a = assess([base]);
    expect(failed(a)).toEqual([]);
    expect(a.status).toBe('cleared');
    expect(a.regions).toEqual(['JP']);
    expect(a.commercialUse.allowed).toBe(true);
    expect(a.commercialUse.basisUrl).toBe('https://www.aozora.gr.jp/guide/kijyunn.html');
    expect(a.copyright.state).toBe('expired');
    expect(a.evidence.map((e) => e.url)).toContain('https://www.aozora.gr.jp/cards/000001/card1.html');
    expect(a.teihon[0].title).toBe('試験全集');
    expect(a.files).toMatchObject({ aozoraPublished: '2000-01-01', aozoraUpdated: '2010-01-01' });
    expect(a.textOrigin).toBe('original');
  });

  it('没年が古くても、作品著作権フラグが「あり」なら除外（没年だけで判定しない）', () => {
    const a = assess([{ ...base, 作品著作権フラグ: 'あり' }]);
    expect(a.status).toBe('excluded');
    expect(failed(a)).toContain('work-flag');
    expect(a.commercialUse.allowed).toBe(false);
    expect(a.regions).toEqual([]);
  });

  it('翻訳作品は除外', () => {
    const a = assess([base, { ...base, 人物ID: '000002', 姓: '訳者', 名: '花子', 役割フラグ: '翻訳者', 没年月日: '1940-01-01' }]);
    expect(a.status).toBe('excluded');
    expect(failed(a)).toEqual(expect.arrayContaining(['no-translator', 'single-author', 'original-ja']));
    expect(a.translator).toEqual({ present: true, names: ['訳者花子'] });
  });

  it('原題のある作品（翻訳・翻案の可能性）は除外', () => {
    expect(failed(assess([{ ...base, 原題: 'Original Title' }]))).toContain('original-ja');
  });

  it('共同著作物（著者が複数）は除外', () => {
    const a = assess([base, { ...base, 人物ID: '000003', 姓: '共著', 名: '次郎' }]);
    expect(failed(a)).toContain('single-author');
  });

  it('編者・校訂者など著者以外の関与者がいる作品は除外', () => {
    expect(failed(assess([base, { ...base, 人物ID: '000004', 役割フラグ: '校訂者' }]))).toContain('single-author');
  });

  it('人物著作権フラグが「あり」の人物がいれば除外', () => {
    expect(failed(assess([{ ...base, 人物著作権フラグ: 'あり' }]))).toContain('person-flag');
  });

  it('図書カードに著作権存続の表示があれば除外', () => {
    expect(failed(assess([base], CARD + '著作権存続'))).toContain('card-notice');
  });

  it('図書カードと作品一覧の XHTML が食い違えば除外', () => {
    expect(failed(assess([base], '<a href="./files/other.html">x</a>'))).toContain('card-link');
  });

  it('作品一覧に行がない（権利情報が不明）なら除外', () => {
    const a = assess([]);
    expect(a.status).toBe('excluded');
    expect(failed(a)).toContain('csv-row');
  });

  it('日本で保護期間中の没年なら除外（2018年改正: 1967年以前の死亡は満了）', () => {
    expect(failed(assess([{ ...base, 没年月日: '1967-12-31' }]))).not.toContain('jp-term');
    expect(failed(assess([{ ...base, 没年月日: '1968-01-01' }]))).toContain('jp-term');
  });

  it('校正者の記載がなくても、記載のとおり記録して確認は通す', () => {
    const a = assess([{ ...base, 校正者: '' }]);
    expect(a.status).toBe('cleared');
    expect(a.proofBy).toBe('');
  });

  it('CSV の引用符・改行・カンマを読める', () => {
    const rows = parseCsv('\uFEFF作品ID,作品名\r\n"000001","a,""b""\nc"\r\n000002,d\r\n');
    expect(rows).toEqual([
      { 作品ID: '000001', 作品名: 'a,"b"\nc' },
      { 作品ID: '000002', 作品名: 'd' },
    ]);
    expect(rowsForWork(rows, 2)).toHaveLength(1);
  });
});

describe('公開の可否（権利確認が終わっていない作品は公開しない）', () => {
  it('必要な情報がそろった cleared だけが公開可', () => {
    expect(publishable(complete(assess([base])))).toEqual({ ok: true, missing: [] });
  });
  it('原文の保管・表示用データ・加工履歴・確認日・根拠が欠けたら公開しない', () => {
    const r = complete(assess([base]));
    expect(publishable({ ...r, original: null }).ok).toBe(false);
    expect(publishable({ ...r, display: null }).ok).toBe(false);
    expect(publishable({ ...r, processing: [] }).ok).toBe(false);
    expect(publishable({ ...r, checkedAt: '' }).ok).toBe(false);
    expect(publishable({ ...r, evidence: [] }).ok).toBe(false);
    expect(publishable({ ...r, regions: [] }).ok).toBe(false);
    expect(publishable({ ...r, status: 'pending' }).ok).toBe(false);
  });
  it('manifest には公開可の作品と、停止中（本文なし）だけが載る', () => {
    const ok = complete(assess([base]));
    const pending: RightsRecord = { ...ok, id: 'aozora-2', status: 'pending' };
    const stopped: RightsRecord = { ...ok, id: 'aozora-3', status: 'suspended' };
    const excluded: RightsRecord = { ...complete(assess([{ ...base, 作品著作権フラグ: 'あり' }])), id: 'aozora-4' };
    const m = buildManifest([ok, pending, stopped, excluded], 't');
    expect(Object.keys(m.works).sort()).toEqual(['aozora-1', 'aozora-3']);
    expect(m.works['aozora-1']).toMatchObject({ status: 'cleared', regions: ['JP'], displayKey: 'display/v1/works/aozora-1.json' });
    expect(m.works['aozora-3']).toMatchObject({ status: 'suspended', regions: [], displayKey: '' });
  });
});

describe('収録データの権利情報（全件）', () => {
  const reg = JSON.parse(readFileSync(join(ROOT, 'data/rights/registry.json'), 'utf8')) as { works: RightsRecord[] };
  const ix = displayIndex();
  it('公開中の作品はすべて権利情報が cleared で、公開の条件を満たす', () => {
    for (const w of ix.works) {
      const r = reg.works.find((x) => x.id === w.id);
      expect(r, w.id).toBeTruthy();
      expect(publishable(r!), w.id).toEqual({ ok: true, missing: [] });
      expect(r!.regions).toEqual(['JP']);
    }
  });
  it('cleared でない作品は作品一覧に入らない', () => {
    const ids = new Set(ix.works.map((w) => w.id));
    for (const r of reg.works.filter((x) => x.status !== 'cleared')) expect(ids.has(r.id), r.id).toBe(false);
  });
  it('権利情報（リポジトリに含めるもの）に本文を含まない', () => {
    const text = readFileSync(join(ROOT, 'data/rights/registry.json'), 'utf8');
    for (const w of ix.works) expect(text.includes(w.head.slice(0, 20)), w.id).toBe(false);
  });
});
