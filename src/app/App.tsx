import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Recs, WorkIndex, WorkSummary } from '../shared/types';
import { loadAuthors, loadIndex, loadRecs, LoadError, ERROR_TEXT, type LoadErrorKind } from '../lib/data';
import { store, KEY_PREFIX } from '../lib/store';
import { initialOrder, rerankTail, reshuffle } from '../lib/order';
import type { Anchor } from '../lib/geometry';
import { shareUrl, workUrl } from '../lib/share';
import { Feed } from './Feed';
import { Reader } from './Reader';
import { Shelf } from './Shelf';
import { SettingsSheet } from './SettingsSheet';
import { Sheet } from './Sheet';
import { Skeleton } from './Skeleton';
import { useStore } from './useStore';
import { WorksPage } from './pages/WorksPage';
import { AuthorPage } from './pages/AuthorPage';
import { AboutPage } from './pages/AboutPage';
import { LegalLinks, LegalPage, LEGAL_TITLES, legalKeyOf, type LegalKey } from './pages/LegalPages';
import { NotFoundPage } from './pages/NotFoundPage';
import { AccountPage, WelcomePage } from './pages/AccountPages';
import { WritePage } from './pages/WritePage';
import { UserPage } from './pages/UserPage';
import { ReportSheet } from './ReportSheet';
import { loadPost, loadTimeline, loginUrl, useMe } from '../lib/api';
import { useHidden } from '../lib/hidden';
import { classicsPosition, DEFAULT_TAB, isTab, mixTimeline, TABS, type Tab } from '../lib/timeline';
import { isPostId, type PostSummary } from '../shared/post';
import { lookupOf, resolveAuthor, type PageWork } from './pages/lib';
import type { Author } from './pages/types';
import './pages.css';

type Route =
  | { v: 'feed' }
  | { v: 'read'; id: string; from: 'feed' | 'shelf' | 'direct'; start: Anchor | null; restore: Anchor | null }
  | { v: 'shelf'; fromApp: boolean }
  | { v: 'works'; fromApp: boolean }
  | { v: 'author'; id: string; fromApp: boolean }
  | { v: 'about'; fromApp: boolean }
  | { v: 'legal'; page: LegalKey; fromApp: boolean }
  | { v: 'me'; fromApp: boolean }
  | { v: 'welcome'; fromApp: boolean }
  | { v: 'write'; id: string | null; fromApp: boolean }
  | { v: 'user'; handle: string; fromApp: boolean }
  | { v: 'notfound' };

interface HState {
  v?: string;
  idx?: number;
  id?: string;
  from?: 'feed' | 'shelf' | 'direct';
  start?: Anchor | null;
  anchor?: Anchor | null;
  fromApp?: boolean;
  tab?: Tab;
}

type Idxs = Record<Tab, number>;
const ZERO: Idxs = { classics: 0, recommended: 0, following: 0 };
type Follow = { state: 'idle' | 'loading' | 'ok' | 'error'; ids: string[]; login: boolean; following: number };

const SESSION_KEY = KEY_PREFIX + 'session';
const BRAND = 'SEREAL';

/** アプリ内ページ（付属ページ）の経路。該当しなければ null */
function pageRoute(path: string, fromApp: boolean): Route | null {
  if (path === '/shelf' || path === '/shelf/') return { v: 'shelf', fromApp };
  if (path === '/works' || path === '/works/') return { v: 'works', fromApp };
  if (path === '/about' || path === '/about/') return { v: 'about', fromApp };
  const lk = legalKeyOf(path);
  if (lk) return { v: 'legal', page: lk, fromApp };
  if (path === '/me' || path === '/me/') return { v: 'me', fromApp };
  if (path === '/welcome' || path === '/welcome/') return { v: 'welcome', fromApp };
  if (path === '/write' || path === '/write/') return { v: 'write', id: null, fromApp };
  const wm = /^\/write\/(p-[a-z0-9]+)\/?$/.exec(path);
  if (wm) return { v: 'write', id: wm[1], fromApp };
  const um = /^\/users\/([^/]+)\/?$/.exec(path);
  if (um) {
    try {
      return { v: 'user', handle: decodeURIComponent(um[1]).toLowerCase(), fromApp };
    } catch {
      return null;
    }
  }
  const m = /^\/authors\/([^/]+)\/?$/.exec(path);
  if (m) {
    try {
      return { v: 'author', id: decodeURIComponent(m[1]), fromApp };
    } catch {
      return null;
    }
  }
  return null;
}

function parseRoute(): Route {
  const path = location.pathname;
  const st = (history.state ?? {}) as HState;
  const m = /^\/read\/([^/]+)\/?$/.exec(path);
  if (m) {
    const id = decodeURIComponent(m[1]);
    return { v: 'read', id, from: st.from ?? 'direct', start: null, restore: st.anchor ?? null };
  }
  const pr = pageRoute(path, !!st.fromApp);
  if (pr) return pr;
  if (path === '/' || path === '/index.html') return { v: 'feed' };
  return { v: 'notfound' };
}

interface Session {
  order: string[];
  idx: number;
  idxs?: Idxs;
  tab?: Tab;
}
function readSession(): Session | null {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (Array.isArray(s.order) && typeof s.idx === 'number') return s;
  } catch {
    /* 壊れていれば作り直す */
  }
  return null;
}
function writeSession(order: string[], idxs: Idxs, tab: Tab) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ order, idx: idxs[tab], idxs, tab } satisfies Session));
  } catch {
    /* 保存できなくても続行 */
  }
}
function initialTab(): Tab {
  const st = (history.state ?? {}) as HState;
  if (isTab(st.tab)) return st.tab;
  const s = readSession();
  return isTab(s?.tab) ? s.tab : DEFAULT_TAB;
}

/** 投稿作品の一覧（起動を待たせすぎないよう、一定時間で諦める） */
function timelineOrEmpty(ms: number): Promise<PostSummary[]> {
  return Promise.race([loadTimeline('recommended').then((t) => t.posts.filter((p) => p && typeof p.id === 'string' && Array.isArray(p.opening) && p.opening.length > 0)), new Promise<PostSummary[]>((r) => setTimeout(() => r([]), ms))]).catch(() => []);
}

export function App() {
  const [index, setIndex] = useState<WorkIndex | null>(null);
  const [error, setError] = useState<LoadErrorKind | null>(null);
  const [ready, setReady] = useState(false);
  const [recs, setRecs] = useState<Recs | null>(null);
  const [route, setRoute] = useState<Route>(parseRoute);
  const [order, setOrder] = useState<string[]>([]);
  const [tab, setTabState] = useState<Tab>(initialTab);
  const [idxs, setIdxs] = useState<Idxs>(ZERO);
  const [enter, setEnter] = useState<1 | -1 | 0>(0);
  const [posts, setPosts] = useState<Map<string, PostSummary>>(new Map());
  const [recPostIds, setRecPostIds] = useState<string[]>([]);
  const [follow, setFollow] = useState<Follow>({ state: 'idle', ids: [], login: false, following: 0 });
  const [postMissing, setPostMissing] = useState<string | null>(null);
  const [sheet, setSheet] = useState<
    | null
    | { kind: 'settings' }
    | { kind: 'toc'; chapters: { id: string; title: string }[]; jump: (id: string) => void }
    | { kind: 'copy'; url: string }
    | { kind: 'report'; id: string; title: string; handle: string; name: string }
  >(null);
  const opener = useRef<HTMLElement | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const advance = useRef(false);
  const settings = useStore((d) => d.settings);
  const liked = useStore((d) => [...d.saved.map((s) => s.id), ...d.finished].join(','));
  const [attempt, setAttempt] = useState(0);
  const [authorList, setAuthorList] = useState<Author[]>([]);
  const [authorsLoaded, setAuthorsLoaded] = useState(false);
  const [userTitle, setUserTitle] = useState<string | null>(null);
  const me = useMe();
  const hidden = useHidden();

  const addPosts = useCallback((list: PostSummary[]) => {
    if (!list.length) return;
    setPosts((prev) => {
      const m = new Map(prev);
      for (const p of list) m.set(p.id, p);
      return m;
    });
  }, []);

  // 起動: 端末データと冒頭一覧（と投稿作品の一覧）を並行して読む
  useEffect(() => {
    let alive = true;
    setError(null);
    Promise.all([store.init(), loadIndex(), timelineOrEmpty(2500)])
      .then(([, ix, ps]) => {
        if (!alive) return;
        addPosts(ps);
        setRecPostIds(ps.map((p) => p.id));
        setIndex(ix);
        setReady(true);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setError(e instanceof LoadError ? e.kind : 'server');
      });
    return () => {
      alive = false;
    };
  }, [attempt, addPosts]);

  useEffect(() => {
    if (!ready) return;
    loadRecs().then(setRecs);
  }, [ready]);

  // 作家データ（無くても読書は続く。肖像はモノグラム、作家ページは作品側の情報だけになる）
  useEffect(() => {
    if (!ready) return;
    let alive = true;
    loadAuthors().then((a) => {
      if (!alive) return;
      setAuthorList(a?.authors ?? []);
      setAuthorsLoaded(true);
    });
    return () => {
      alive = false;
    };
  }, [ready]);

  const works = useMemo(() => {
    const m = new Map<string, WorkSummary>((index?.works ?? []).map((w) => [w.id, w]));
    for (const [id, p] of posts) m.set(id, p);
    return m;
  }, [index, posts]);
  const classicIds = useMemo(() => new Set((index?.works ?? []).map((w) => w.id)), [index]);
  const workList = useMemo(() => (index?.works ?? []) as PageWork[], [index]);
  const lookup = useMemo(() => lookupOf(authorList), [authorList]);
  const authorPage = useMemo(() => (route.v === 'author' ? resolveAuthor(route.id, workList, lookup) : null), [route, workList, lookup]);
  const items = useMemo(() => (index?.works ?? []).map((w) => ({ id: w.id, author: w.author })), [index]);

  // タブごとの並び。投稿作品は「表示しない」にしたもの・人を除く
  const lists = useMemo(() => {
    const hp = new Set(hidden.posts);
    const hu = new Set(hidden.users);
    const visible = (id: string) => {
      const p = posts.get(id);
      return !!p && !hp.has(id) && !hu.has(p.post.by.handle);
    };
    return {
      classics: order,
      recommended: mixTimeline(order, recPostIds.filter(visible)),
      following: follow.ids.filter(visible),
    } satisfies Record<Tab, string[]>;
  }, [order, recPostIds, follow.ids, posts, hidden]);
  const list = lists[tab];
  const idx = Math.min(idxs[tab], list.length);

  // セッション内で固定の並びを作る（再読み込みでも同じ）
  useLayoutEffect(() => {
    if (!ready || !index || order.length) return;
    const s = readSession();
    const valid = s && s.order.length === index.works.length && s.order.every((id) => works.has(id));
    let o: string[];
    let ix: Idxs;
    const st = (history.state ?? {}) as HState;
    if (valid) {
      o = s!.order;
      ix = { ...ZERO, ...(s!.idxs ?? { classics: s!.idx, recommended: s!.idx, following: 0 }) };
      // idx は保存したときのタブの位置（idxs より優先する）
      ix[isTab(s!.tab) ? s!.tab : tab] = s!.idx;
      if (typeof st.idx === 'number' && st.v === 'feed') ix[isTab(st.tab) ? st.tab : tab] = st.idx;
    } else {
      const d = store.data;
      const seen = new Set(d.history.map((h) => h.id));
      o = initialOrder(items, null, [...d.saved.map((x) => x.id), ...d.finished], seen);
      ix = { ...ZERO };
    }
    for (const k of Object.keys(ix) as Tab[]) ix[k] = Math.max(0, ix[k]);
    ix.classics = Math.min(o.length, ix.classics);
    // 直リンクで来た収録作品は、戻ったときにその作品のフィードになるよう現在位置に置く
    if (route.v === 'read' && classicIds.has(route.id) && o[ix.classics] !== route.id) {
      o = o.filter((x) => x !== route.id);
      o.splice(Math.min(ix.classics, o.length), 0, route.id);
    }
    setOrder(o);
    setIdxs(ix);
    writeSession(o, ix, tab);
    if (route.v === 'feed') history.replaceState({ ...(history.state ?? {}), v: 'feed', idx: ix[tab], tab }, '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, index]);

  // 好み（保存・読了）や推薦データが変わったら、表示済みの範囲を除く未表示部分だけ並べ替える
  const lastLiked = useRef<string | null>(null);
  const lastRecs = useRef<Recs | null>(null);
  useEffect(() => {
    if (!order.length) return;
    if (lastLiked.current === liked && lastRecs.current === recs) return;
    const first = lastLiked.current === null;
    lastLiked.current = liked;
    lastRecs.current = recs;
    if (first && !recs) return;
    // 近代文学とおすすめの両方で、表示中と直後までの収録作品は動かさない
    const keep = Math.max(idxs.classics, classicsPosition(lists.recommended, idxs.recommended + 1, (id) => classicIds.has(id)));
    const seen = new Set(store.data.history.map((h) => h.id));
    order.slice(0, keep + 1).forEach((x) => seen.add(x));
    const next = rerankTail(order, keep, items, recs, liked ? liked.split(',') : [], seen);
    if (next.join() !== order.join()) {
      setOrder(next);
      writeSession(next, idxs, tab);
    }
  }, [liked, recs, order, idxs, items, lists.recommended, classicIds, tab]);

  // フォロー中: タブを開いたとき・ログイン状態が変わったときに読む
  const loadFollowing = useCallback(() => {
    setFollow((f) => ({ ...f, state: 'loading' }));
    loadTimeline('following')
      .then((t) => {
        addPosts(t.posts);
        setFollow({ state: 'ok', ids: t.posts.map((p) => p.id), login: !!t.login, following: t.following ?? 0 });
      })
      .catch(() => setFollow((f) => ({ ...f, state: 'error' })));
  }, [addPosts]);
  const meKey = me.loaded ? (me.user?.handle ?? '-') : null;
  useEffect(() => {
    if (!ready || tab !== 'following' || meKey === null) return;
    loadFollowing();
  }, [ready, tab, meKey, loadFollowing]);

  // 直リンクで来た投稿作品（一覧に無いもの）は個別に読む
  useEffect(() => {
    if (!ready || route.v !== 'read' || !isPostId(route.id) || works.has(route.id)) return;
    let alive = true;
    setPostMissing(null);
    loadPost(route.id)
      .then((d) => alive && addPosts([d.summary]))
      .catch((e: { status?: number }) => alive && setPostMissing(e.status === 410 ? 'withdrawn' : 'notfound'));
    return () => {
      alive = false;
    };
  }, [ready, route, works, addPosts]);

  // 文字設定を即時反映
  useLayoutEffect(() => {
    const r = document.documentElement.style;
    r.setProperty('--fs', `${settings.fontSize}px`);
    r.setProperty('--lh', String(settings.lineHeight));
    r.setProperty('--body-font', settings.family === 'sans' ? 'var(--sans)' : 'var(--serif)');
  }, [settings]);
  const settingsKey = `${settings.fontSize}-${settings.lineHeight}-${settings.family}`;

  // ページタイトル
  useEffect(() => {
    if (route.v === 'read') {
      const w = works.get(route.id);
      document.title = w ? `${w.title} — ${w.author}｜${BRAND}` : index && (!isPostId(route.id) || postMissing) ? `見つかりません｜${BRAND}` : BRAND;
    } else if (route.v === 'shelf') document.title = `本棚｜${BRAND}`;
    else if (route.v === 'works') document.title = `さがす｜${BRAND}`;
    else if (route.v === 'about') document.title = `SEREALについて｜${BRAND}`;
    else if (route.v === 'legal') document.title = `${LEGAL_TITLES[route.page]}｜${BRAND}`;
    else if (route.v === 'me') document.title = `アカウント｜${BRAND}`;
    else if (route.v === 'welcome') document.title = `アカウントの作成｜${BRAND}`;
    else if (route.v === 'write') document.title = `${route.id ? '作品を直す' : '作品を書く'}｜${BRAND}`;
    else if (route.v === 'user') document.title = userTitle ? `${userTitle}｜${BRAND}` : BRAND;
    else if (route.v === 'author') document.title = authorPage ? `${authorPage.name}｜${BRAND}` : authorsLoaded ? `見つかりません｜${BRAND}` : BRAND;
    else if (route.v === 'notfound') document.title = `見つかりません｜${BRAND}`;
    else document.title = BRAND;
  }, [route, works, index, authorPage, authorsLoaded, userTitle, postMissing]);

  const setIdxFor = useCallback(
    (t: Tab, i: number, ord: string[] = order) => {
      setIdxs((prev) => {
        const next = { ...prev, [t]: i };
        writeSession(ord, next, t);
        return next;
      });
    },
    [order],
  );

  // ブラウザの戻る・進む
  useEffect(() => {
    const onPop = () => {
      const r = parseRoute();
      const st = (history.state ?? {}) as HState;
      if (r.v === 'feed') {
        const t = isTab(st.tab) ? st.tab : tab;
        const l = lists[t];
        let i = typeof st.idx === 'number' ? st.idx : idxs[t];
        if (advance.current) {
          advance.current = false;
          i = Math.min(l.length, i + 1);
          history.replaceState({ ...st, v: 'feed', idx: i, tab: t }, '');
        }
        if (t !== tab) {
          setEnter(0);
          setTabState(t);
        }
        setIdxFor(t, i);
      }
      setSheet(null);
      setRoute(r);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [idxs, lists, tab, setIdxFor]);

  const onIdx = useCallback(
    (i: number) => {
      setIdxFor(tab, i);
      history.replaceState({ ...(history.state ?? {}), v: 'feed', idx: i, tab }, '');
    },
    [tab, setIdxFor],
  );

  const switchTab = useCallback(
    (t: Tab) => {
      if (t === tab) return;
      const dir = TABS.findIndex((x) => x.key === t) > TABS.findIndex((x) => x.key === tab) ? 1 : -1;
      setEnter(dir);
      setTabState(t);
      writeSession(order, idxs, t);
      history.replaceState({ ...(history.state ?? {}), v: 'feed', idx: idxs[t], tab: t }, '');
    },
    [tab, order, idxs],
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2600);
  }, []);

  const goFeedAt = (i: number) => {
    history.replaceState({ v: 'feed', idx: i, tab }, '', '/');
    setIdxFor(tab, i);
    setRoute({ v: 'feed' });
  };

  const onContinue = (id: string, anchor: Anchor | null) => {
    history.pushState({ v: 'read', id, from: 'feed', start: anchor } satisfies HState, '', `/read/${encodeURIComponent(id)}`);
    setRoute({ v: 'read', id, from: 'feed', start: anchor, restore: null });
  };

  const readerBack = () => {
    if (route.v !== 'read') return;
    if (route.from === 'feed' || route.from === 'shelf') history.back();
    else {
      const i = Math.max(0, list.indexOf(route.id));
      goFeedAt(i);
    }
  };

  const readerNext = () => {
    if (route.v !== 'read') return;
    if (route.from === 'feed') {
      advance.current = true;
      history.back();
    } else {
      const i = list.indexOf(route.id);
      goFeedAt(Math.min(list.length, (i < 0 ? idx : i) + 1));
    }
  };

  /** 付属ページ（本棚・さがす・作家・SEREALについて・アカウントなど）へ。戻るで元の画面へ戻れるよう履歴に積む */
  const navigate = useCallback((path: string) => {
    const [pathname] = path.split('?');
    const r = pageRoute(pathname, true);
    if (!r || location.pathname + location.search === path) return;
    history.pushState({ v: r.v, fromApp: true } satisfies HState, '', path);
    setSheet(null);
    setRoute(r);
    window.scrollTo(0, 0);
  }, []);
  /** 今いるページを置き換えて移る（投稿の完了後など、戻るで入力画面に戻さない） */
  const replaceTo = useCallback((path: string) => {
    const [pathname] = path.split('?');
    const r = pageRoute(pathname, true);
    if (!r) return;
    history.replaceState({ v: r.v, fromApp: true } satisfies HState, '', path);
    setRoute(r);
    window.scrollTo(0, 0);
  }, []);
  const openShelf = () => navigate('/shelf');
  const pageBack = () => {
    if (route.v !== 'feed' && route.v !== 'read' && route.v !== 'notfound' && route.fromApp) history.back();
    else goFeedAt(idx);
  };

  // 他の画面（発見・読書）にある /works /authors/:id /about /users/:handle へのリンクや、sereal:navigate イベントをアプリ内移動にする
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.origin !== location.origin) return;
      if (!pageRoute(a.pathname, true)) return;
      e.preventDefault();
      navigate(a.pathname + a.search);
    };
    const onNav = (e: Event) => {
      const p = (e as CustomEvent<{ path?: string }>).detail?.path;
      if (typeof p === 'string') navigate(p);
    };
    document.addEventListener('click', onClick);
    window.addEventListener('sereal:navigate', onNav);
    return () => {
      document.removeEventListener('click', onClick);
      window.removeEventListener('sereal:navigate', onNav);
    };
  }, [navigate]);
  const openFromShelf = (id: string) => {
    history.pushState({ v: 'read', id, from: 'shelf' } satisfies HState, '', `/read/${encodeURIComponent(id)}`);
    setRoute({ v: 'read', id, from: 'shelf', start: null, restore: null });
  };

  const share = async (id: string) => {
    const w = works.get(id);
    if (!w) return;
    store.addHistory(id, 'share');
    const url = workUrl(id);
    const r = await shareUrl(url, `${w.title} — ${w.author}`);
    if (r === 'copied') showToast('リンクをコピーしました');
    else if (r === 'manual') {
      opener.current = document.activeElement as HTMLElement | null;
      setSheet({ kind: 'copy', url });
    }
  };

  const again = () => {
    if (tab === 'following') {
      goFeedAt(0);
    } else {
      const o = reshuffle(items);
      setOrder(o);
      lastLiked.current = liked;
      const next = { ...idxs, classics: 0, recommended: 0 };
      setIdxs(next);
      writeSession(o, next, tab);
      history.replaceState({ v: 'feed', idx: 0, tab }, '', '/');
    }
    // 並びの変更に合わせて先頭へ
    requestAnimationFrame(() => document.querySelector('.feed')?.scrollTo({ top: 0 }));
  };

  const openReport = (id: string, el: HTMLElement | null) => {
    const w = works.get(id);
    if (!w?.post) return;
    opener.current = el;
    setSheet({ kind: 'report', id, title: w.title, handle: w.post.by.handle, name: w.post.by.name });
  };

  const closeSheet = useCallback(() => setSheet(null), []);

  // 規約・ポリシーのページは作品データなしで表示する（配信地域外や読み込み失敗のときも読める）
  if (route.v === 'legal') {
    return <LegalPage page={route.page} workCount={index ? index.works.length : null} onBack={pageBack} onNavigate={navigate} />;
  }
  if (error === 'region') {
    return (
      <main className="state" role="alert">
        <h1>日本国内向けのサービスです</h1>
        <p>{ERROR_TEXT.region}</p>
        <LegalLinks current="about" onNavigate={navigate} />
      </main>
    );
  }
  if (error) {
    return (
      <div className="state" role="alert">
        <h1>読み込めませんでした</h1>
        <p>{ERROR_TEXT[error]}</p>
        <div className="row">
          <button type="button" className="btn plain" onClick={() => setAttempt((a) => a + 1)}>
            再試行
          </button>
        </div>
      </div>
    );
  }
  if (!ready || !index || !order.length) return <Skeleton kind={route.v === 'read' ? 'read' : route.v === 'feed' || route.v === 'notfound' ? 'feed' : 'shelf'} />;
  // 作家ページは作家データ（肖像・生没年）を読み終えてから描く（読めなかった場合も authorsLoaded になる）
  if (route.v === 'author' && !authorsLoaded) return <Skeleton kind="shelf" />;
  if (route.v === 'read' && isPostId(route.id) && !works.has(route.id) && !postMissing) return <Skeleton kind="read" />;

  const readWork = route.v === 'read' ? works.get(route.id) : undefined;
  const modalOpen = sheet !== null;

  const followEmpty =
    follow.state === 'idle' || follow.state === 'loading' ? (
      <p role="status">読み込んでいます</p>
    ) : follow.state === 'error' ? (
      <>
        <p>フォロー中の作品を読み込めませんでした。</p>
        <div className="row">
          <button type="button" className="btn plain" onClick={loadFollowing}>
            再試行
          </button>
        </div>
      </>
    ) : !follow.login ? (
      <>
        <p>フォローした書き手の新しい作品が、ここに並びます。</p>
        <p className="end-sub">フォローするにはログインが必要です（現在は招待制です）。</p>
        <div className="row">
          {me.google ? (
            <a className="btn plain" href={loginUrl('/')}>
              Googleでログイン
            </a>
          ) : (
            <button type="button" className="btn plain" onClick={() => navigate('/me')}>
              アカウントについて
            </button>
          )}
          <button type="button" className="btn plain" onClick={() => switchTab('recommended')}>
            おすすめを読む
          </button>
        </div>
      </>
    ) : (
      <>
        <p>{follow.following === 0 ? 'まだ誰もフォローしていません。' : 'フォロー中の書き手の作品は、まだありません。'}</p>
        <p className="end-sub">気になる書き手のページで「フォローする」を押すと、新しい作品がここに並びます。</p>
        <div className="row">
          <button type="button" className="btn plain" onClick={() => switchTab('recommended')}>
            おすすめを読む
          </button>
        </div>
      </>
    );

  return (
    <>
      <Feed
        key={tab}
        active={route.v === 'feed'}
        order={list}
        works={works}
        idx={idx}
        onIdx={onIdx}
        onContinue={onContinue}
        onShelf={openShelf}
        onSettings={(el) => {
          opener.current = el;
          setSheet({ kind: 'settings' });
        }}
        onAgain={again}
        modalOpen={modalOpen}
        settingsKey={settingsKey}
        tab={tab}
        onTab={switchTab}
        enter={enter}
        empty={tab === 'following' ? followEmpty : undefined}
        end={tab === 'following' ? <p>フォロー中の新しい作品は、ここまでです。</p> : undefined}
        onAccount={() => navigate('/me')}
        onPostMenu={openReport}
      />
      {route.v === 'read' && readWork && (
        <Reader
          key={readWork.id}
          summary={readWork}
          startAnchor={route.start}
          restoreAnchor={route.restore}
          onBack={readerBack}
          onNext={readerNext}
          onSettings={(el) => {
            opener.current = el;
            setSheet({ kind: 'settings' });
          }}
          onToc={(el, chapters, jump) => {
            opener.current = el;
            setSheet({ kind: 'toc', chapters, jump });
          }}
          onShare={share}
          onAnchor={(a) => history.replaceState({ ...(history.state ?? {}), anchor: a }, '')}
          onReport={openReport}
          modalOpen={modalOpen}
          settingsKey={settingsKey}
        />
      )}
      {(route.v === 'notfound' || (route.v === 'read' && !readWork) || (route.v === 'author' && !authorPage)) && (
        <NotFoundPage
          what={route.v === 'author' ? '作家' : route.v === 'notfound' ? 'ページ' : '作品'}
          workId={route.v === 'read' && !isPostId(route.id) ? route.id : undefined}
          withdrawn={route.v === 'read' && isPostId(route.id) && postMissing === 'withdrawn'}
          onFeed={() => goFeedAt(idx)}
          onWorks={() => navigate('/works')}
        />
      )}
      {route.v === 'shelf' && <Shelf works={works} onBack={pageBack} onOpen={openFromShelf} persistent={store.persistent} onToast={showToast} onNavigate={navigate} />}
      {route.v === 'works' && <WorksPage works={workList} lookup={lookup} onBack={pageBack} onOpen={openFromShelf} />}
      {route.v === 'author' && authorPage && <AuthorPage r={authorPage} onBack={pageBack} onOpen={openFromShelf} />}
      {route.v === 'about' && <AboutPage works={workList} authors={authorList} onBack={pageBack} onNavigate={navigate} />}
      {route.v === 'me' && <AccountPage onBack={pageBack} onNavigate={navigate} onOpen={(ps, id) => (addPosts(ps), openFromShelf(id))} onToast={showToast} />}
      {route.v === 'welcome' && <WelcomePage onBack={pageBack} onNavigate={navigate} onDone={(ret) => replaceTo(ret)} />}
      {route.v === 'write' && (
        <WritePage
          key={route.id ?? 'new'}
          id={route.id}
          onBack={pageBack}
          onNavigate={navigate}
          onPublished={(p) => {
            addPosts([p]);
            history.replaceState({ v: 'read', id: p.id, from: 'direct' } satisfies HState, '', `/read/${p.id}`);
            setRoute({ v: 'read', id: p.id, from: 'direct', start: null, restore: null });
            window.scrollTo(0, 0);
            showToast('公開しました');
          }}
        />
      )}
      {route.v === 'user' && (
        <UserPage
          key={route.handle}
          handle={route.handle}
          onBack={pageBack}
          onNavigate={navigate}
          onOpen={(ps, id) => (addPosts(ps), openFromShelf(id))}
          onTitle={setUserTitle}
          onFollowChange={() => setFollow((f) => ({ ...f, state: 'idle' }))}
          onToast={showToast}
        />
      )}
      {sheet?.kind === 'settings' && <SettingsSheet onClose={closeSheet} opener={opener.current} />}
      {sheet?.kind === 'report' && <ReportSheet target={sheet} onClose={closeSheet} opener={opener.current} onToast={showToast} />}
      {sheet?.kind === 'toc' && (
        <Sheet title="目次" onClose={closeSheet} opener={opener.current}>
          <ul className="toc">
            {sheet.chapters.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    const j = sheet.jump;
                    setSheet(null);
                    requestAnimationFrame(() => j(c.id));
                  }}
                >
                  {c.title}
                </button>
              </li>
            ))}
          </ul>
        </Sheet>
      )}
      {sheet?.kind === 'copy' && (
        <Sheet title="リンクをコピー" onClose={closeSheet} opener={opener.current}>
          <p className="notice">自動でコピーできませんでした。下のリンクを選択してコピーしてください。</p>
          <div className="copy-box">
            <input readOnly value={sheet.url} aria-label="作品のリンク" onFocus={(e) => e.currentTarget.select()} data-autofocus />
          </div>
        </Sheet>
      )}
      {toast && (
        <div className="toast glass" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
