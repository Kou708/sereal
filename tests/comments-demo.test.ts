import { describe, expect, it } from 'vitest';
import commentsJson from '../public/data/v1/comments-demo.json';
import { displayIndex, displayWork } from './helpers/works';

// デモ用コメントの整合性検証。作品本文は .works/display/v1/（Git に含めない。npm run import:works で生成）を読む。
interface DemoComment {
  id: string;
  workId: string;
  label: string;
  at: number;
  spoiler: boolean;
  text: string;
}
interface DemoComments {
  version: number;
  demo: true;
  note: string;
  comments: DemoComment[];
}
type Span = { k: string; s?: string; b?: string };
type Blk = { k: string; c?: Span[] };
type WorkFile = { id: string; blocks: Blk[] };
type IndexWork = { id: string; title: string; author: string; opening: Blk[] };

const doc = commentsJson as unknown as DemoComments;
const works = displayIndex().works as unknown as IndexWork[];
const workFiles = Object.fromEntries(works.map((w) => [w.id, displayWork(w.id) as unknown as WorkFile])) as Record<string, WorkFile>;

const blockText = (b: Blk): string => (b.c ?? []).map((x) => x.s ?? x.b ?? '').join('');
const fullText = new Map<string, string>();
for (const f of Object.values(workFiles)) fullText.set(f.id, f.blocks.map(blockText).join(''));

const NOTE = 'デモ用にAIで作成したサンプルコメントです。実在の読者の投稿でも、原著者の文章でもありません。';

// 作品ごとの結末・終盤語（spoiler:false のコメントには含めない）
const ENDING_WORDS: Record<string, string[]> = {
  'aozora-427': ['酒宴', '花見の酒'],
  'aozora-43017': ['降って', '弟たち', '奉公'],
  'aozora-637': ['いいものかしら'],
  'aozora-799': ['庄太郎', '豚'],
  'aozora-43754': ['山猫', '食べられ', '猟師', '紙くず', '鍵穴'],
  'aozora-624': ['咆哮', '丘'],
  'aozora-2381': ['フカ', '身を投げ'],
  'aozora-45245': ['剃刀', '安楽'],
  'aozora-42': ['元の通り', '元に戻', '一晩で'],
  'aozora-54372': ['暴風雨', '滅'],
  'aozora-424': ['爆弾', '積み上げ'],
  'aozora-46605': ['やまなしの匂い'],
  'aozora-1409': ['亀屋', '書き加え'],
  'aozora-211': ['手を握', '許して'],
  'aozora-360': ['九年', '亡くな', '刺'],
  'aozora-51089': ['正体', '消え'],
  'aozora-43016': ['泣き', '二十六'],
  'aozora-628': ['撃', '火縄', 'お前だった'],
  'aozora-621': ['弓という名', '忘れ果て', '忘れて'],
  'aozora-92': ['切れ', 'ぷつり', '沈'],
  'aozora-127': ['剥ぎ', '引剥', '闇に消'],
  'aozora-753': ['死', '埋'],
  'aozora-473': ['星になっ', '青い光', '燃え続'],
  'aozora-1071': ['笑い声', '走り去', '逃げ'],
  'aozora-149': ['泣いて', '帰って来'],
  'aozora-466': ['助けに', 'やせた', '痩せた'],
  'aozora-95': ['骨牌', '全財産'],
  'aozora-635': ['怒り', '決断'],
  'aozora-429': ['夕立'],
};
const GENERIC_ENDING = ['結末', 'どんでん', 'ラスト', '最後に', '最後の', '死ぬ', '死んだ', '亡くな', '殺された', '殺す'];
const BANNED = ['傑作', '必読', '絶対', '間違いなく', '泣ける', '最高', 'AI'];

const comments: DemoComment[] = doc.comments;
const byWork = (id: string) => comments.filter((c) => c.workId === id);

describe('comments-demo.json', () => {
  it('ヘッダが仕様どおり', () => {
    expect(doc.version).toBe(1);
    expect(doc.demo).toBe(true);
    expect(doc.note).toBe(NOTE);
    expect(Array.isArray(doc.comments)).toBe(true);
  });

  it('各コメントの型と範囲', () => {
    for (const c of comments) {
      expect(typeof c.id).toBe('string');
      expect(typeof c.workId).toBe('string');
      expect(c.label).toMatch(/^読者[A-Z]$/);
      expect(Number.isInteger(c.at)).toBe(true);
      expect(c.at).toBeGreaterThanOrEqual(0);
      expect(c.at).toBeLessThanOrEqual(100);
      expect(typeof c.spoiler).toBe('boolean');
      expect(typeof c.text).toBe('string');
      expect([...c.text].length, c.id).toBeGreaterThanOrEqual(40);
      expect([...c.text].length, c.id).toBeLessThanOrEqual(140);
    }
  });

  it('id が一意で、作品内の label も一意', () => {
    expect(new Set(comments.map((c) => c.id)).size).toBe(comments.length);
    for (const w of works) {
      const labels = byWork(w.id).map((c) => c.label);
      expect(new Set(labels).size).toBe(labels.length);
    }
  });

  it('全作品に 4〜6 件あり、存在しない作品を指していない', () => {
    const ids = new Set(works.map((w) => w.id));
    for (const c of comments) expect(ids.has(c.workId), c.id).toBe(true);
    for (const w of works) {
      const n = byWork(w.id).length;
      expect(n, w.id).toBeGreaterThanOrEqual(4);
      expect(n, w.id).toBeLessThanOrEqual(6);
    }
  });

  it('各作品に 書き出し・中盤・読了後 の段階がそろい、at の順に並ぶ', () => {
    for (const w of works) {
      const text = fullText.get(w.id) ?? '';
      expect(text.length, w.id).toBeGreaterThan(0);
      const openingPct = (w.opening.map(blockText).join('').length * 100) / text.length;
      const list = byWork(w.id);
      const ats = list.map((c) => c.at);
      expect([...ats].sort((a, b) => a - b), w.id).toEqual(ats);
      // 書き出しの印象: フィード冒頭範囲に収まる
      const openers = list.filter((c) => c.at <= 5);
      expect(openers.length, `${w.id} opening`).toBeGreaterThanOrEqual(1);
      for (const c of list.filter((x) => x.at < 100 && x.at <= 5)) {
        expect(c.at, c.id).toBeLessThanOrEqual(Math.ceil(openingPct));
      }
      expect(list.some((c) => c.at >= 30 && c.at <= 75), `${w.id} middle`).toBe(true);
      expect(list.some((c) => c.at === 100), `${w.id} finished`).toBe(true);
      // 冒頭コメントは結末に触れる設定にしない
      for (const c of openers) expect(c.spoiler, c.id).toBe(false);
    }
  });

  it('spoiler:true の件数がある（読了後のコメントに限る）', () => {
    const sp = comments.filter((c) => c.spoiler);
    expect(sp.length).toBeGreaterThan(0);
    for (const c of sp) expect(c.at, c.id).toBeGreaterThanOrEqual(30);
    for (const w of works) expect(byWork(w.id).some((c) => c.spoiler), w.id).toBe(true);
  });

  it('spoiler:false のコメントに結末語を含まない', () => {
    for (const c of comments.filter((x) => !x.spoiler)) {
      for (const w of [...GENERIC_ENDING, ...(ENDING_WORDS[c.workId] ?? [])]) {
        expect(c.text.includes(w), `${c.id} contains "${w}"`).toBe(false);
      }
    }
  });

  it('原文引用が短い（括弧内 20字以内、原文との連続一致も 20字以内）', () => {
    for (const c of comments) {
      for (const m of c.text.matchAll(/「([^」]*)」/g)) {
        expect([...m[1]].length, `${c.id} quote`).toBeLessThanOrEqual(20);
      }
      const src = fullText.get(c.workId) ?? '';
      const chars = [...c.text];
      for (let i = 0; i + 21 <= chars.length; i++) {
        const piece = chars.slice(i, i + 21).join('');
        expect(src.includes(piece), `${c.id} copies "${piece}"`).toBe(false);
      }
    }
  });

  it('実在人物名や煽り語を含まない', () => {
    const names = new Set<string>();
    for (const w of works) {
      names.add(w.author);
      // 姓だけ・名だけでも検出（例: 芥川龍之介 -> 芥川）
      const m = w.author.match(/^(.{2,3}?)(.{2,4})$/);
      if (m) names.add(m[1]);
    }
    for (const c of comments) {
      for (const n of names) expect(c.text.includes(n), `${c.id} has "${n}"`).toBe(false);
      for (const b of BANNED) expect(c.text.includes(b), `${c.id} has "${b}"`).toBe(false);
    }
  });
});
