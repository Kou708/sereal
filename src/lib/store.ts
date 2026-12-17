/**
 * 端末内保存。IndexedDB（DB名 sereal:v1、キーは sereal:v1: 接頭辞）に保持し、
 * 使えない環境ではメモリに退避して persistent=false を返す。
 */
export const KEY_PREFIX = 'sereal:v1:';
const DB_NAME = 'sereal:v1';
const STORE = 'kv';

export interface SavedEntry {
  id: string;
  at: number;
}
export interface HistoryEntry {
  id: string;
  at: number;
  /** 履歴に残った理由 */
  why: 'dwell' | 'open' | 'save' | 'share';
}
export interface Position {
  pid: string;
  off: number;
  progress: number;
  at: number;
}
export interface Settings {
  fontSize: number;
  lineHeight: number;
  family: 'serif' | 'sans';
}
export const DEFAULT_SETTINGS: Settings = { fontSize: 20, lineHeight: 2, family: 'serif' };

export interface StoreData {
  saved: SavedEntry[];
  history: HistoryEntry[];
  finished: string[];
  positions: Record<string, Position>;
  settings: Settings;
}

const empty = (): StoreData => ({ saved: [], history: [], finished: [], positions: {}, settings: { ...DEFAULT_SETTINGS } });

type Listener = () => void;

export class Store {
  data: StoreData = empty();
  persistent = false;
  private db: IDBDatabase | null = null;
  private listeners = new Set<Listener>();

  async init(): Promise<void> {
    try {
      this.db = await openDb();
      const keys: (keyof StoreData)[] = ['saved', 'history', 'finished', 'positions', 'settings'];
      const values = await Promise.all(keys.map((k) => this.get(k)));
      const d = empty();
      keys.forEach((k, i) => {
        const v = values[i];
        if (v !== undefined && v !== null) (d as unknown as Record<string, unknown>)[k] = v;
      });
      this.data = sanitize(d);
      this.persistent = true;
    } catch {
      this.db = null;
      this.persistent = false;
      this.data = empty();
    }
    this.emit();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit() {
    this.listeners.forEach((l) => l());
  }

  private get(key: keyof StoreData): Promise<unknown> {
    return new Promise((resolve, reject) => {
      if (!this.db) return resolve(undefined);
      const tx = this.db.transaction(STORE, 'readonly');
      const req = tx.objectStore(STORE).get(KEY_PREFIX + key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  private put<K extends keyof StoreData>(key: K, value: StoreData[K]) {
    this.data = { ...this.data, [key]: value };
    this.emit();
    if (!this.db) return;
    try {
      const tx = this.db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put(value, KEY_PREFIX + key);
    } catch {
      this.persistent = false;
      this.emit();
    }
  }

  isSaved(id: string) {
    return this.data.saved.some((s) => s.id === id);
  }
  save(id: string) {
    if (this.isSaved(id)) return;
    this.put('saved', [{ id, at: Date.now() }, ...this.data.saved]);
    this.addHistory(id, 'save');
  }
  unsave(id: string) {
    this.put('saved', this.data.saved.filter((s) => s.id !== id));
  }
  addHistory(id: string, why: HistoryEntry['why']) {
    const rest = this.data.history.filter((h) => h.id !== id);
    this.put('history', [{ id, at: Date.now(), why }, ...rest].slice(0, 500));
  }
  removeHistory(id: string) {
    this.put('history', this.data.history.filter((h) => h.id !== id));
  }
  clearHistory() {
    this.put('history', []);
  }
  markFinished(id: string) {
    if (!this.data.finished.includes(id)) this.put('finished', [...this.data.finished, id]);
  }
  setPosition(id: string, pos: Position) {
    this.put('positions', { ...this.data.positions, [id]: pos });
  }
  clearPosition(id: string) {
    const { [id]: _drop, ...rest } = this.data.positions;
    void _drop;
    this.put('positions', rest);
  }
  setSettings(s: Settings) {
    this.put('settings', s);
  }
  /** 保存・履歴・読書位置・設定をすべて消す */
  async clearAll() {
    const d = empty();
    (Object.keys(d) as (keyof StoreData)[]).forEach((k) => this.put(k, d[k] as never));
    try {
      sessionStorage.removeItem(KEY_PREFIX + 'session');
    } catch {
      /* 何もしない */
    }
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') return reject(new Error('no indexedDB'));
    const timer = setTimeout(() => reject(new Error('indexedDB timeout')), 2500);
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(DB_NAME, 1);
    } catch (e) {
      clearTimeout(timer);
      return reject(e);
    }
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => {
      clearTimeout(timer);
      resolve(req.result);
    };
    req.onerror = () => {
      clearTimeout(timer);
      reject(req.error);
    };
    req.onblocked = () => {
      clearTimeout(timer);
      reject(new Error('blocked'));
    };
  });
}

/** 壊れたデータを読み込んだ場合に既定値へ戻す */
export function sanitize(d: StoreData): StoreData {
  const e = empty();
  const arr = <T>(v: unknown, ok: (x: unknown) => boolean): T[] => (Array.isArray(v) ? (v.filter(ok) as T[]) : []);
  const isEntry = (x: unknown) => !!x && typeof (x as SavedEntry).id === 'string' && typeof (x as SavedEntry).at === 'number';
  const s = d.settings as Partial<Settings> | undefined;
  const settings: Settings = {
    fontSize: typeof s?.fontSize === 'number' && s.fontSize >= 14 && s.fontSize <= 40 ? s.fontSize : e.settings.fontSize,
    lineHeight: typeof s?.lineHeight === 'number' && s.lineHeight >= 1.6 && s.lineHeight <= 2.6 ? s.lineHeight : e.settings.lineHeight,
    family: s?.family === 'sans' ? 'sans' : 'serif',
  };
  const positions: Record<string, Position> = {};
  if (d.positions && typeof d.positions === 'object') {
    for (const [k, v] of Object.entries(d.positions)) {
      if (v && typeof v.pid === 'string' && typeof v.off === 'number') positions[k] = v;
    }
  }
  return {
    saved: arr<SavedEntry>(d.saved, isEntry),
    history: arr<HistoryEntry>(d.history, isEntry),
    finished: arr<string>(d.finished, (x) => typeof x === 'string'),
    positions,
    settings,
  };
}

export const store = new Store();
