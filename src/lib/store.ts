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
  /** これまでに達した最大の進み具合（コメントの開示に使う） */
  max?: number;
}
export type Theme = 'white' | 'kinari' | 'night';
export const THEMES: readonly Theme[] = ['white', 'kinari', 'night'];
export interface Settings {
  fontSize: number;
  lineHeight: number;
  family: 'serif' | 'sans';
  /** 紙の色。未指定は白 */
  theme?: Theme;
}
export const DEFAULT_SETTINGS: Settings = {
  fontSize: 20,
  lineHeight: 2,
  family: 'serif',
  theme: 'white',
};

/** 一文を残す（親文字オフセット。ルビの読みは数えない） */
export interface Highlight {
  id: string;
  workId: string;
  blockId: string;
  start: number;
  end: number;
  text: string;
  createdAt: number;
}

/** 自分のコメント（端末内のみ。送信しない） */
export interface MyComment {
  id: string;
  workId: string;
  /** 書いた時点の自分の進捗（0〜100） */
  at: number;
  spoiler: boolean;
  text: string;
  createdAt: number;
}

/** 端末内データの版。上げたら migrate() に移行処理を足す */
export const SCHEMA_VERSION = 2;

export interface StoreData {
  saved: SavedEntry[];
  history: HistoryEntry[];
  finished: string[];
  /** 読了した日時（作品ID → ミリ秒）。v2 以前の読了には無い */
  finishedAt: Record<string, number>;
  positions: Record<string, Position>;
  settings: Settings;
  highlights: Highlight[];
  myComments: MyComment[];
  /** データの版（v1 の保存データには無い） */
  schema: number;
}

const KEYS: (keyof StoreData)[] = ['saved', 'history', 'finished', 'finishedAt', 'positions', 'settings', 'highlights', 'myComments', 'schema'];

const empty = (): StoreData => ({
  saved: [],
  history: [],
  finished: [],
  finishedAt: {},
  positions: {},
  settings: { ...DEFAULT_SETTINGS },
  highlights: [],
  myComments: [],
  schema: SCHEMA_VERSION,
});

/**
 * 古い版のデータを今の版へ移す。
 * v1→v2: 読了に日時が無いので、読書位置の更新時刻か履歴の時刻で補う（どちらも無ければ 0 = 不明）。
 */
export function migrate(d: StoreData, from: number): StoreData {
  let out = d;
  if (from < 2) {
    const finishedAt = { ...out.finishedAt };
    for (const id of out.finished) {
      if (finishedAt[id]) continue;
      finishedAt[id] = out.positions[id]?.at || out.history.find((h) => h.id === id)?.at || 0;
    }
    out = { ...out, finishedAt };
  }
  return { ...out, schema: SCHEMA_VERSION };
}

type Listener = () => void;

export class Store {
  data: StoreData = empty();
  persistent = false;
  private db: IDBDatabase | null = null;
  private listeners = new Set<Listener>();

  async init(): Promise<void> {
    try {
      this.db = await openDb();
      const values = await Promise.all(KEYS.map((k) => this.get(k)));
      const d = empty();
      let hadData = false;
      KEYS.forEach((k, i) => {
        const v = values[i];
        if (v !== undefined && v !== null) {
          (d as unknown as Record<string, unknown>)[k] = v;
          if (k !== 'schema') hadData = true;
        }
      });
      const stored = values[KEYS.indexOf('schema')];
      // 版の記録が無い既存データは v1
      const from = typeof stored === 'number' ? stored : hadData ? 1 : SCHEMA_VERSION;
      this.data = sanitize(d);
      this.persistent = true;
      if (from < SCHEMA_VERSION) {
        const m = migrate(this.data, from);
        this.write('finishedAt', m.finishedAt);
        this.data = m;
      }
      if (stored !== SCHEMA_VERSION) this.write('schema', SCHEMA_VERSION);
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

  /** 通知せずに IndexedDB へ書く（起動時の移行用） */
  private write<K extends keyof StoreData>(key: K, value: StoreData[K]) {
    if (!this.db) return;
    try {
      this.db
        .transaction(STORE, 'readwrite')
        .objectStore(STORE)
        .put(value, KEY_PREFIX + key);
    } catch {
      /* 次回また移行する */
    }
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
    this.put(
      'saved',
      this.data.saved.filter((s) => s.id !== id),
    );
  }
  addHistory(id: string, why: HistoryEntry['why']) {
    const rest = this.data.history.filter((h) => h.id !== id);
    this.put('history', [{ id, at: Date.now(), why }, ...rest].slice(0, 500));
  }
  removeHistory(id: string) {
    this.put(
      'history',
      this.data.history.filter((h) => h.id !== id),
    );
  }
  clearHistory() {
    this.put('history', []);
  }
  markFinished(id: string) {
    if (this.data.finished.includes(id)) return;
    this.put('finished', [...this.data.finished, id]);
    this.put('finishedAt', { ...this.data.finishedAt, [id]: Date.now() });
  }
  setPosition(id: string, pos: Position) {
    const prev = this.data.positions[id];
    const max = Math.max(pos.max ?? 0, pos.progress, prev?.max ?? 0, prev?.progress ?? 0);
    this.put('positions', { ...this.data.positions, [id]: { ...pos, max } });
  }
  clearPosition(id: string) {
    const { [id]: _drop, ...rest } = this.data.positions;
    void _drop;
    this.put('positions', rest);
  }
  setSettings(s: Settings) {
    this.put('settings', s);
  }
  /** 読了記録だけを消す（閲覧履歴・保存・読書位置は残す） */
  removeFinished(id: string) {
    if (!this.data.finished.includes(id) && !(id in this.data.finishedAt)) return;
    const { [id]: _drop, ...rest } = this.data.finishedAt;
    void _drop;
    this.put(
      'finished',
      this.data.finished.filter((x) => x !== id),
    );
    this.put('finishedAt', rest);
  }
  addMyComment(c: MyComment) {
    this.put('myComments', [c, ...this.data.myComments.filter((x) => x.id !== c.id)]);
  }
  removeMyComment(id: string) {
    this.put(
      'myComments',
      this.data.myComments.filter((x) => x.id !== id),
    );
  }
  addHighlight(h: Highlight) {
    this.put('highlights', [h, ...this.data.highlights.filter((x) => x.id !== h.id)]);
  }
  removeHighlight(id: string) {
    this.put(
      'highlights',
      this.data.highlights.filter((x) => x.id !== id),
    );
  }
  // 契約 API（モジュール関数と同じもの。store.exportAll() の形でも呼べる）
  exportAll(): Promise<string> {
    return exportAll(this);
  }
  importAll(json: string, mode: 'merge' | 'replace') {
    return importAll(json, mode, this);
  }
  getStats(): Promise<Stats> {
    return getStats(this);
  }
  listFinished() {
    return listFinished(this);
  }
  /** 書き出し・読み込みで全体を置き換える */
  replaceAll(d: StoreData) {
    const next = sanitize(d);
    KEYS.forEach((k) => this.put(k, next[k] as never));
  }
  /** 保存・履歴・読書位置・設定・一文をすべて消す */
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
    theme: THEMES.includes(s?.theme as Theme) ? s!.theme : 'white',
  };
  const finishedAt: Record<string, number> = {};
  if (d.finishedAt && typeof d.finishedAt === 'object') {
    for (const [k, v] of Object.entries(d.finishedAt)) if (typeof v === 'number' && Number.isFinite(v)) finishedAt[k] = v;
  }
  const positions: Record<string, Position> = {};
  if (d.positions && typeof d.positions === 'object') {
    for (const [k, v] of Object.entries(d.positions)) {
      if (v && typeof v.pid === 'string' && typeof v.off === 'number')
        positions[k] = {
          pid: v.pid,
          off: v.off,
          progress: typeof v.progress === 'number' ? v.progress : 0,
          at: typeof v.at === 'number' ? v.at : 0,
          ...(typeof v.max === 'number' ? { max: v.max } : {}),
        };
    }
  }
  return {
    saved: arr<SavedEntry>(d.saved, isEntry),
    history: arr<HistoryEntry>(d.history, isEntry),
    finished: [...new Set(arr<string>(d.finished, (x) => typeof x === 'string'))],
    finishedAt,
    positions,
    settings,
    highlights: arr<Highlight>(d.highlights, isHighlight),
    myComments: arr<MyComment>(d.myComments, isMyComment),
    schema: SCHEMA_VERSION,
  };
}

function isMyComment(x: unknown): boolean {
  const c = x as MyComment;
  return (
    !!c &&
    typeof c.id === 'string' &&
    typeof c.workId === 'string' &&
    typeof c.at === 'number' &&
    c.at >= 0 &&
    c.at <= 100 &&
    typeof c.spoiler === 'boolean' &&
    typeof c.text === 'string' &&
    c.text.trim().length > 0 &&
    typeof c.createdAt === 'number'
  );
}

function isHighlight(x: unknown): boolean {
  const h = x as Highlight;
  return (
    !!h &&
    typeof h.id === 'string' &&
    typeof h.workId === 'string' &&
    typeof h.blockId === 'string' &&
    Number.isInteger(h.start) &&
    Number.isInteger(h.end) &&
    h.start >= 0 &&
    h.end > h.start &&
    typeof h.text === 'string' &&
    h.text.length > 0 &&
    typeof h.createdAt === 'number'
  );
}

// ---------- 書き出し・読み込み ----------

export const EXPORT_APP = 'sereal';
export const EXPORT_VERSION = 1;

/** 端末内のデータをすべて JSON にする（読書位置・設定・一文を含む。セッション順は含めない） */
export async function exportAll(s: Store = store): Promise<string> {
  const d = s.data;
  const payload = {
    app: EXPORT_APP,
    version: EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    data: {
      saved: d.saved,
      history: d.history,
      finished: d.finished,
      finishedAt: d.finishedAt,
      positions: d.positions,
      settings: d.settings,
      highlights: d.highlights,
      myComments: d.myComments,
    },
  };
  return JSON.stringify(payload, null, 1);
}

/**
 * 書き出した JSON を読み込む。merge は今の端末のデータに足し合わせ（同じものは新しい方）、
 * replace は置き換える。形式やバージョンが違えば何も変えずに ok:false を返す。
 */
export async function importAll(json: string, mode: 'merge' | 'replace', s: Store = store): Promise<{ ok: boolean; message: string }> {
  let raw: unknown;
  try {
    raw = JSON.parse(json);
  } catch {
    return {
      ok: false,
      message: 'ファイルを読み取れませんでした。SEREALで書き出したJSONファイルを選んでください。',
    };
  }
  const r = raw as { app?: unknown; version?: unknown; data?: unknown };
  if (!r || typeof r !== 'object' || r.app !== EXPORT_APP || !r.data || typeof r.data !== 'object') {
    return { ok: false, message: 'SEREALの書き出しファイルではありません。' };
  }
  if (typeof r.version !== 'number' || !Number.isInteger(r.version) || r.version < 1) {
    return { ok: false, message: 'ファイルの版を確認できませんでした。' };
  }
  if (r.version > EXPORT_VERSION) {
    return {
      ok: false,
      message: 'このファイルは新しい版のSEREALで書き出されています。ページを再読み込みしてからお試しください。',
    };
  }
  // 書き出しファイル v1 は端末データ v2 と同じ形（finishedAt が無ければ移行で補う）
  const incRaw = r.data as Partial<StoreData>;
  const inc = migrate(sanitize({ ...empty(), ...incRaw } as StoreData), incRaw.finishedAt ? SCHEMA_VERSION : 1);
  if (mode === 'replace') {
    s.replaceAll(inc);
  } else {
    const cur = s.data;
    const byNewer = <T extends { id: string; at: number }>(a: T[], b: T[]) => {
      const m = new Map<string, T>();
      for (const x of [...a, ...b]) {
        const prev = m.get(x.id);
        if (!prev || x.at > prev.at) m.set(x.id, x);
      }
      return [...m.values()].sort((x, y) => y.at - x.at);
    };
    const positions = { ...cur.positions };
    for (const [k, v] of Object.entries(inc.positions)) if (!positions[k] || v.at > positions[k].at) positions[k] = v;
    const finishedAt = { ...inc.finishedAt, ...cur.finishedAt };
    const hl = new Map<string, Highlight>();
    for (const h of [...inc.highlights, ...cur.highlights]) hl.set(h.id, h);
    const mc = new Map<string, MyComment>();
    for (const c of [...inc.myComments, ...cur.myComments]) mc.set(c.id, c);
    s.replaceAll({
      saved: byNewer(cur.saved, inc.saved),
      history: byNewer(cur.history, inc.history).slice(0, 500),
      finished: [...new Set([...cur.finished, ...inc.finished])],
      finishedAt,
      positions,
      settings: cur.settings,
      highlights: [...hl.values()].sort((a, b) => b.createdAt - a.createdAt),
      myComments: [...mc.values()].sort((a, b) => b.createdAt - a.createdAt),
      schema: SCHEMA_VERSION,
    });
  }
  const n = inc.saved.length;
  const m = inc.highlights.length;
  return {
    ok: true,
    message: `${mode === 'replace' ? '置き換えました' : '読み込みました'}（保存 ${n}件・履歴 ${inc.history.length}件・一文 ${m}件）。`,
  };
}

// ---------- 読了の記録 ----------

/** 読了した作品（新しい順）。日時が不明な古い読了は finishedAt=0 で末尾 */
export async function listFinished(s: Store = store): Promise<{ workId: string; finishedAt: number }[]> {
  return s.data.finished.map((workId) => ({ workId, finishedAt: s.data.finishedAt[workId] ?? 0 })).sort((a, b) => b.finishedAt - a.finishedAt);
}
export async function removeFinished(workId: string, s: Store = store): Promise<void> {
  s.removeFinished(workId);
}

// ---------- 自分のコメント（端末内のみ） ----------

export async function listMyComments(workId?: string, s: Store = store): Promise<MyComment[]> {
  return s.data.myComments.filter((c) => !workId || c.workId === workId).sort((a, b) => b.createdAt - a.createdAt);
}
export async function addMyComment(c: Omit<MyComment, 'id' | 'createdAt'>, s: Store = store): Promise<MyComment> {
  const text = c.text.trim().slice(0, 400);
  if (!text) throw new Error('empty comment');
  const full: MyComment = {
    ...c,
    text,
    at: Math.max(0, Math.min(100, Math.round(c.at))),
    id: `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now(),
  };
  s.addMyComment(full);
  return full;
}
export async function removeMyComment(id: string, s: Store = store): Promise<void> {
  s.removeMyComment(id);
}

// ---------- 読書の記録 ----------

export interface Stats {
  finished: number;
  minutesRead: number;
  finishedThisMonth: number;
}

/**
 * 端末内のデータから読書の記録を出す。読んだ時間は、読了した作品の目安時間と、
 * 途中の作品の目安時間×進み具合の合計（実測ではなく目安）。
 */
export async function getStats(s: Store = store, minutesOf?: (id: string) => number | undefined): Promise<Stats> {
  const d = s.data;
  let lookup = minutesOf;
  if (!lookup) {
    try {
      const { loadIndex } = await import('./data');
      const ix = await loadIndex();
      const m = new Map(ix.works.map((w) => [w.id, w.minutes]));
      lookup = (id) => m.get(id);
    } catch {
      lookup = () => undefined;
    }
  }
  const done = new Set(d.finished);
  let minutes = 0;
  for (const id of done) minutes += lookup(id) ?? 0;
  for (const [id, p] of Object.entries(d.positions)) {
    if (done.has(id)) continue;
    const m = lookup(id);
    if (m) minutes += m * Math.min(1, Math.max(0, p.progress));
  }
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  let thisMonth = 0;
  for (const id of done) {
    const at = d.finishedAt[id] ?? d.positions[id]?.at;
    if (at && at >= monthStart) thisMonth++;
  }
  return {
    finished: done.size,
    minutesRead: Math.round(minutes),
    finishedThisMonth: thisMonth,
  };
}

export const store = new Store();
