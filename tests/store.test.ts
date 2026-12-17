import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { Store, sanitize, DEFAULT_SETTINGS, type StoreData } from '../src/lib/store.ts';

describe('端末内保存', () => {
  it('保存・解除・履歴削除・全消去を区別し、履歴削除で保存は消えない', async () => {
    const s = new Store();
    await s.init();
    expect(s.persistent).toBe(true);
    s.save('w1');
    s.addHistory('w2', 'dwell');
    expect(s.isSaved('w1')).toBe(true);
    expect(s.data.history.map((h) => h.id).sort()).toEqual(['w1', 'w2']);
    s.clearHistory();
    expect(s.data.history).toEqual([]);
    expect(s.isSaved('w1')).toBe(true);
    s.unsave('w1');
    expect(s.isSaved('w1')).toBe(false);
    s.save('w3');
    s.setPosition('w3', { pid: 'p2', off: 3, progress: 0.4, at: 1 });
    await s.clearAll();
    expect(s.data.saved).toEqual([]);
    expect(s.data.positions).toEqual({});
    expect(s.data.settings).toEqual(DEFAULT_SETTINGS);
  });

  it('再起動（新しいインスタンス）後も保存が残る', async () => {
    const a = new Store();
    await a.init();
    a.save('keep');
    a.setSettings({ fontSize: 24, lineHeight: 2.25, family: 'sans' });
    await new Promise((r) => setTimeout(r, 20));
    const b = new Store();
    await b.init();
    expect(b.isSaved('keep')).toBe(true);
    expect(b.data.settings.fontSize).toBe(24);
  });

  it('IndexedDB が使えない環境ではメモリに退避する', async () => {
    const saved = globalThis.indexedDB;
    // @ts-expect-error テストのため削除
    delete globalThis.indexedDB;
    const s = new Store();
    await s.init();
    expect(s.persistent).toBe(false);
    s.save('x');
    expect(s.isSaved('x')).toBe(true);
    globalThis.indexedDB = saved;
  });

  it('破損データは既定値へ戻す', () => {
    const broken = { saved: 'x', history: [{ id: 1 }, { id: 'ok', at: 1, why: 'dwell' }], finished: [1, 'f'], positions: { a: { pid: 1 }, b: { pid: 'p1', off: 2, progress: 0.1, at: 1 } }, settings: { fontSize: 999, lineHeight: 'a', family: 'x' } } as unknown as StoreData;
    const s = sanitize(broken);
    expect(s.saved).toEqual([]);
    expect(s.history.map((h) => h.id)).toEqual(['ok']);
    expect(s.finished).toEqual(['f']);
    expect(Object.keys(s.positions)).toEqual(['b']);
    expect(s.settings).toEqual(DEFAULT_SETTINGS);
  });
});
