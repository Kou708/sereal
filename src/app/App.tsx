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
  | { v: 'notfound' };

interface HState {
  v?: string;
  idx?: number;
  id?: string;
  from?: 'feed' | 'shelf' | 'direct';
  start?: Anchor | null;
  anchor?: Anchor | null;
  fromApp?: boolean;
}

const SESSION_KEY = KEY_PREFIX + 'session';
const BRAND = 'SEREAL';

/** アプリ内ページ（付属ページ）の経路。該当しなければ null */
function pageRoute(path: string, fromApp: boolean): Route | null {
  if (path === '/shelf' || path === '/shelf/') return { v: 'shelf', fromApp };
  if (path === '/works' || path === '/works/') return { v: 'works', fromApp };
  if (path === '/about' || path === '/about/') return { v: 'about', fromApp };
  const lk = legalKeyOf(path);
  if (lk) return { v: 'legal', page: lk, fromApp };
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

function readSession(): { order: string[]; idx: number } | null {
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
function writeSession(order: string[], idx: number) {
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ order, idx }));
  } catch {
    /* 保存できなくても続行 */
  }
}

export function App() {
  const [index, setIndex] = useState<WorkIndex | null>(null);
  const [error, setError] = useState<LoadErrorKind | null>(null);
  const [ready, setReady] = useState(false);
  const [recs, setRecs] = useState<Recs | null>(null);
  const [route, setRoute] = useState<Route>(parseRoute);
  const [order, setOrder] = useState<string[]>([]);
  const [idx, setIdx] = useState(0);
  const [sheet, setSheet] = useState<null | { kind: 'settings' } | { kind: 'toc'; chapters: { id: string; title: string }[]; jump: (id: string) => void } | { kind: 'copy'; url: string }>(null);
  const opener = useRef<HTMLElement | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const advance = useRef(false);
  const settings = useStore((d) => d.settings);
  const liked = useStore((d) => [...d.saved.map((s) => s.id), ...d.finished].join(','));
  const [attempt, setAttempt] = useState(0);
  const [authorList, setAuthorList] = useState<Author[]>([]);
  const [authorsLoaded, setAuthorsLoaded] = useState(false);

  // 起動: 端末データと冒頭一覧を並行して読む
  useEffect(() => {
    let alive = true;
    setError(null);
    Promise.all([store.init(), loadIndex()])
      .then(([, ix]) => {
        if (!alive) return;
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
  }, [attempt]);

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

  const works = useMemo(() => new Map<string, WorkSummary>((index?.works ?? []).map((w) => [w.id, w])), [index]);
  const workList = useMemo(() => (index?.works ?? []) as PageWork[], [index]);
  const lookup = useMemo(() => lookupOf(authorList), [authorList]);
  const authorPage = useMemo(() => (route.v === 'author' ? resolveAuthor(route.id, workList, lookup) : null), [route, workList, lookup]);
  const items = useMemo(() => (index?.works ?? []).map((w) => ({ id: w.id, author: w.author })), [index]);

  // セッション内で固定の並びを作る（再読み込みでも同じ）
  useLayoutEffect(() => {
    if (!ready || !index || order.length) return;
    const s = readSession();
    const valid = s && s.order.length === index.works.length && s.order.every((id) => works.has(id));
    let o: string[];
    let i: number;
    if (valid) {
      o = s!.order;
      const st = (history.state ?? {}) as HState;
      i = typeof st.idx === 'number' && st.v === 'feed' ? st.idx : s!.idx;
    } else {
      const d = store.data;
      const seen = new Set(d.history.map((h) => h.id));
      o = initialOrder(items, null, [...d.saved.map((x) => x.id), ...d.finished], seen);
      i = 0;
    }
    i = Math.max(0, Math.min(o.length, i));
    // 直リンクで来た作品は、戻ったときにその作品のフィードになるよう現在位置に置く
    if (route.v === 'read' && works.has(route.id) && o[i] !== route.id) {
      o = o.filter((x) => x !== route.id);
      o.splice(Math.min(i, o.length), 0, route.id);
    }
    setOrder(o);
    setIdx(i);
    writeSession(o, i);
    if (route.v === 'feed') history.replaceState({ ...(history.state ?? {}), v: 'feed', idx: i }, '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, index]);

  // 好み（保存・読了）や推薦データが変わったら、表示中と直後を除く未表示部分だけ並べ替える
  const lastLiked = useRef<string | null>(null);
  const lastRecs = useRef<Recs | null>(null);
  useEffect(() => {
    if (!order.length) return;
    if (lastLiked.current === liked && lastRecs.current === recs) return;
    const first = lastLiked.current === null;
    lastLiked.current = liked;
    lastRecs.current = recs;
    if (first && !recs) return;
    const seen = new Set(store.data.history.map((h) => h.id));
    order.slice(0, idx + 1).forEach((x) => seen.add(x));
    const next = rerankTail(order, idx, items, recs, liked ? liked.split(',') : [], seen);
    if (next.join() !== order.join()) {
      setOrder(next);
      writeSession(next, idx);
    }
  }, [liked, recs, order, idx, items]);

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
      document.title = w ? `${w.title} — ${w.author}｜${BRAND}` : index ? `見つかりません｜${BRAND}` : BRAND;
    } else if (route.v === 'shelf') document.title = `本棚｜${BRAND}`;
    else if (route.v === 'works') document.title = `さがす｜${BRAND}`;
    else if (route.v === 'about') document.title = `SEREALについて｜${BRAND}`;
    else if (route.v === 'legal') document.title = `${LEGAL_TITLES[route.page]}｜${BRAND}`;
    else if (route.v === 'author') document.title = authorPage ? `${authorPage.name}｜${BRAND}` : authorsLoaded ? `見つかりません｜${BRAND}` : BRAND;
    else if (route.v === 'notfound') document.title = `見つかりません｜${BRAND}`;
    else document.title = BRAND;
  }, [route, works, index, authorPage, authorsLoaded]);

  // ブラウザの戻る・進む
  useEffect(() => {
    const onPop = () => {
      const r = parseRoute();
      const st = (history.state ?? {}) as HState;
      if (r.v === 'feed') {
        let i = typeof st.idx === 'number' ? st.idx : idx;
        if (advance.current) {
          advance.current = false;
          i = Math.min(order.length, i + 1);
          history.replaceState({ ...st, v: 'feed', idx: i }, '');
        }
        setIdx(i);
        writeSession(order, i);
      }
      setSheet(null);
      setRoute(r);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [idx, order]);

  const onIdx = useCallback(
    (i: number) => {
      setIdx(i);
      writeSession(order, i);
      history.replaceState({ ...(history.state ?? {}), v: 'feed', idx: i }, '');
    },
    [order],
  );

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2600);
  }, []);

  const goFeedAt = (i: number) => {
    history.replaceState({ v: 'feed', idx: i }, '', '/');
    setIdx(i);
    writeSession(order, i);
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
      const i = Math.max(0, order.indexOf(route.id));
      goFeedAt(i);
    }
  };

  const readerNext = () => {
    if (route.v !== 'read') return;
    if (route.from === 'feed') {
      advance.current = true;
      history.back();
    } else {
      const i = order.indexOf(route.id);
      goFeedAt(Math.min(order.length, (i < 0 ? idx : i) + 1));
    }
  };

  /** 付属ページ（本棚・さがす・作家・SEREALについて）へ。戻るで元の画面へ戻れるよう履歴に積む */
  const navigate = useCallback((path: string) => {
    const r = pageRoute(path, true);
    if (!r || location.pathname === path) return;
    history.pushState({ v: r.v, fromApp: true } satisfies HState, '', path);
    setSheet(null);
    setRoute(r);
    window.scrollTo(0, 0);
  }, []);
  const openShelf = () => navigate('/shelf');
  const pageBack = () => {
    if ((route.v === 'shelf' || route.v === 'works' || route.v === 'author' || route.v === 'about' || route.v === 'legal') && route.fromApp) history.back();
    else goFeedAt(idx);
  };

  // 他の画面（発見・読書）にある /works /authors/:id /about へのリンクや、sereal:navigate イベントをアプリ内移動にする
  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download') || a.origin !== location.origin) return;
      if (!pageRoute(a.pathname, true)) return;
      e.preventDefault();
      navigate(a.pathname);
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
    const o = reshuffle(items);
    setOrder(o);
    lastLiked.current = liked;
    writeSession(o, 0);
    history.replaceState({ v: 'feed', idx: 0 }, '', '/');
    setIdx(0);
    // 並びの変更に合わせて先頭へ
    requestAnimationFrame(() => document.querySelector('.feed')?.scrollTo({ top: 0 }));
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
  if (route.v === 'author' && !authorsLoaded && !authorPage) return <Skeleton kind="shelf" />;

  const readWork = route.v === 'read' ? works.get(route.id) : undefined;
  const modalOpen = sheet !== null;

  return (
    <>
      <Feed
        active={route.v === 'feed'}
        order={order}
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
          modalOpen={modalOpen}
          settingsKey={settingsKey}
        />
      )}
      {(route.v === 'notfound' || (route.v === 'read' && !readWork) || (route.v === 'author' && !authorPage)) && (
        <NotFoundPage what={route.v === 'author' ? '作家' : route.v === 'notfound' ? 'ページ' : '作品'} workId={route.v === 'read' ? route.id : undefined} onFeed={() => goFeedAt(idx)} onWorks={() => navigate('/works')} />
      )}
      {route.v === 'shelf' && <Shelf works={works} onBack={pageBack} onOpen={openFromShelf} persistent={store.persistent} onToast={showToast} onNavigate={navigate} />}
      {route.v === 'works' && <WorksPage works={workList} lookup={lookup} onBack={pageBack} onOpen={openFromShelf} />}
      {route.v === 'author' && authorPage && <AuthorPage r={authorPage} onBack={pageBack} onOpen={openFromShelf} />}
      {route.v === 'about' && <AboutPage works={workList} authors={authorList} onBack={pageBack} onNavigate={navigate} />}
      {sheet?.kind === 'settings' && <SettingsSheet onClose={closeSheet} opener={opener.current} />}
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
