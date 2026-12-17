import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import {
  Store,
  exportAll,
  importAll,
  getStats,
  listFinished,
  removeFinished,
  addMyComment,
  listMyComments,
  removeMyComment,
  migrate,
  sanitize,
  SCHEMA_VERSION,
  KEY_PREFIX,
  type StoreData,
} from '../src/lib/store.ts';

const fresh = async () => {
  // テストごとに別の DB にする
  const { IDBFactory } = await import('fake-indexeddb');
  globalThis.indexedDB = new IDBFactory();
  const s = new Store();
  await s.init();
  return s;
};

describe('v2 端末内データ', () => {
  it('書き出し→読み込み（置き換え）で保存・履歴・読了・位置・設定・一文・自分のコメントが戻る', async () => {
    const a = await fresh();
    a.save('w1');
    a.addHistory('w2', 'dwell');
    a.markFinished('w3');
    a.setPosition('w4', { pid: 'p3', off: 2, progress: 0.4, at: 10 });
    a.setSettings({ ...a.data.settings, fontSize: 24, theme: 'night' });
    a.addHighlight({ id: 'h1', workId: 'w1', blockId: 'p1', start: 0, end: 3, text: 'あいう', createdAt: 5 });
    await addMyComment({ workId: 'w1', at: 30, spoiler: false, text: 'メモ' }, a);
    const json = await exportAll(a);
    expect(JSON.parse(json)).toMatchObject({ app: 'sereal', version: 1 });

    const b = await fresh();
    b.save('other');
    const r = await importAll(json, 'replace', b);
    expect(r.ok).toBe(true);
    expect(b.isSaved('w1')).toBe(true);
    expect(b.isSaved('other')).toBe(false);
    expect(b.data.finished).toEqual(['w3']);
    expect(b.data.finishedAt.w3).toBeGreaterThan(0);
    expect(b.data.positions.w4.pid).toBe('p3');
    expect(b.data.settings).toMatchObject({ fontSize: 24, theme: 'night' });
    expect(b.data.highlights.map((h) => h.id)).toEqual(['h1']);
    expect((await listMyComments('w1', b)).map((c) => c.text)).toEqual(['メモ']);
  });

  it('読み込み（足し合わせ）は今の設定を保ち、同じ作品は新しい方を残す', async () => {
    const a = await fresh();
    a.save('w1');
    const json = await exportAll(a);
    const b = await fresh();
    b.save('w2');
    b.setSettings({ ...b.data.settings, fontSize: 28 });
    const r = await importAll(json, 'merge', b);
    expect(r.ok).toBe(true);
    expect(b.data.saved.map((s) => s.id).sort()).toEqual(['w1', 'w2']);
    expect(b.data.settings.fontSize).toBe(28);
  });

  it('形式・版の違うファイルは何も変えずに拒否する', async () => {
    const s = await fresh();
    s.save('keep');
    for (const bad of ['{', '{"app":"other","version":1,"data":{}}', '{"app":"sereal","data":{}}', '{"app":"sereal","version":99,"data":{}}']) {
      const r = await importAll(bad, 'replace', s);
      expect(r.ok).toBe(false);
      expect(r.message.length).toBeGreaterThan(0);
    }
    expect(s.isSaved('keep')).toBe(true);
  });

  it('読了: 一覧は新しい順、読了記録だけを消せる（閲覧履歴・保存は残る）', async () => {
    const s = await fresh();
    s.save('a');
    s.addHistory('a', 'open');
    s.markFinished('a');
    await new Promise((r) => setTimeout(r, 5));
    s.markFinished('b');
    expect((await listFinished(s)).map((x) => x.workId)).toEqual(['b', 'a']);
    await removeFinished('a', s);
    expect((await listFinished(s)).map((x) => x.workId)).toEqual(['b']);
    expect(s.data.finishedAt.a).toBeUndefined();
    expect(s.isSaved('a')).toBe(true);
    expect(s.data.history.map((h) => h.id)).toEqual(['a']);
  });

  it('読書の記録: 読了数・目安の読書時間・今月の読了', async () => {
    const s = await fresh();
    s.markFinished('a');
    s.setPosition('b', { pid: 'p1', off: 0, progress: 0.5, at: Date.now() });
    const minutes: Record<string, number> = { a: 10, b: 8 };
    const st = await getStats(s, (id) => minutes[id]);
    expect(st).toEqual({ finished: 1, minutesRead: 14, finishedThisMonth: 1 });
  });

  it('v1 のデータ（版の記録なし・読了日時なし）を v2 へ移行する', async () => {
    const { IDBFactory } = await import('fake-indexeddb');
    globalThis.indexedDB = new IDBFactory();
    // v1 の形で直接書き込む
    await new Promise<void>((ok) => {
      const req = indexedDB.open('sereal:v1', 1);
      req.onupgradeneeded = () => req.result.createObjectStore('kv');
      req.onsuccess = () => {
        const tx = req.result.transaction('kv', 'readwrite');
        tx.objectStore('kv').put(['old'], KEY_PREFIX + 'finished');
        tx.objectStore('kv').put({ old: { pid: 'p9', off: 0, progress: 1, at: 1234 } }, KEY_PREFIX + 'positions');
        tx.oncomplete = () => {
          req.result.close();
          ok();
        };
      };
    });
    const s = new Store();
    await s.init();
    expect(s.data.schema).toBe(SCHEMA_VERSION);
    expect(s.data.finishedAt.old).toBe(1234);
    expect(await listFinished(s)).toEqual([{ workId: 'old', finishedAt: 1234 }]);
    // 移行結果が保存され、次の起動でも同じ
    await new Promise((r) => setTimeout(r, 20));
    const t = new Store();
    await t.init();
    expect(t.data.finishedAt.old).toBe(1234);
  });

  it('migrate は日時が分からない読了を 0 にする', () => {
    const d = sanitize({ finished: ['x'] } as unknown as StoreData);
    expect(migrate(d, 1).finishedAt).toEqual({ x: 0 });
  });

  it('自分のコメント: 追加・削除、空は拒否、進捗は0〜100に収める', async () => {
    const s = await fresh();
    const c = await addMyComment({ workId: 'w', at: 140, spoiler: true, text: '  感想  ' }, s);
    expect(c).toMatchObject({ at: 100, spoiler: true, text: '感想' });
    await expect(addMyComment({ workId: 'w', at: 1, spoiler: false, text: '   ' }, s)).rejects.toThrow();
    await removeMyComment(c.id, s);
    expect(await listMyComments('w', s)).toEqual([]);
  });

  it('壊れた一文・コメント・テーマは捨てる', () => {
    const d = sanitize({
      highlights: [
        { id: 'h', workId: 'w', blockId: 'p', start: 3, end: 1, text: 'x', createdAt: 1 },
        { id: 'ok', workId: 'w', blockId: 'p', start: 0, end: 1, text: 'x', createdAt: 1 },
      ],
      myComments: [{ id: 'c', workId: 'w', at: 200, spoiler: false, text: 'x', createdAt: 1 }],
      settings: { theme: 'pink' },
    } as unknown as StoreData);
    expect(d.highlights.map((h) => h.id)).toEqual(['ok']);
    expect(d.myComments).toEqual([]);
    expect(d.settings.theme).toBe('white');
  });
});
