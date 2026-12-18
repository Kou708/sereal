import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Block } from '../shared/types';
import { CommentsSheet } from './Comments';
import type { WorkSummary } from '../shared/types';
import { Body, WorkHead, useAuthors } from './Body';
import { computeCut, type Cut } from '../lib/cut';
import { IconBookmark, IconComment, IconDown, IconMore, IconPerson, IconSearch, IconShelf, IconType, IconUp } from './Icons';
import { neighborTab, swipeDir, TABS, type Tab } from '../lib/timeline';
import type { Anchor } from '../lib/geometry';
import { store } from '../lib/store';
import { loadWork } from '../lib/data';
import { cacheWorksOffline } from '../lib/offline';
import { useStore } from './useStore';
import { useMe } from '../lib/api';

const DWELL_MS = 2000;

export interface FeedProps {
  active: boolean;
  order: string[];
  works: Map<string, WorkSummary>;
  idx: number;
  onIdx: (i: number) => void;
  onContinue: (id: string, anchor: Anchor | null) => void;
  onShelf: () => void;
  onSettings: (opener: HTMLElement) => void;
  onAgain: () => void;
  modalOpen: boolean;
  settingsKey: string;
  /** 表示中のタブと切り替え */
  tab: Tab;
  onTab: (t: Tab) => void;
  /** タブを切り替えて表示したときの入り方（右から・左から） */
  enter?: 1 | -1 | 0;
  /** 並びが空のときの表示（フォロー中で未ログインなど） */
  empty?: ReactNode;
  /** 並びの末尾の表示（省略時は「一巡しました」） */
  end?: ReactNode;
  /** アカウントの画面へ */
  onAccount: () => void;
  /** 投稿作品の通報・非表示 */
  onPostMenu: (id: string, opener: HTMLElement) => void;
}

/** 冒頭の切り出し位置までが全文の何%か（未読でも開くコメントの範囲） */
function cutPercent(opening: Block[], chars: number, cut: Cut | null | undefined): number {
  if (!cut || !chars) return 0;
  let n = 0;
  for (const b of opening) {
    if (b.k === 'gap') continue;
    const len = b.k === 'h' ? b.text.length : b.c.reduce((a, i) => a + (i.k === 'r' ? i.b.length : i.s.length), 0);
    if (b.id === cut.pid) {
      n += cut.off + 1;
      break;
    }
    n += len;
  }
  return Math.min(100, (n / chars) * 100);
}

const reduced = () => typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

export function Feed(props: FeedProps) {
  const { active, order, works, idx, onIdx } = props;
  const [comments, setComments] = useState<HTMLElement | null>(null);
  const modalOpen = props.modalOpen || comments !== null;
  const ref = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const target = useRef(idx);
  const idxRef = useRef(idx);
  const [cuts, setCuts] = useState<Record<string, Cut | null>>({});
  const [leaving, setLeaving] = useState(false);
  const [free, setFree] = useState(false);
  const count = order.length + 1; // 末尾の「一巡」画面
  const saved = useStore((d) => d.saved);
  const authors = useAuthors();
  const me = useMe();
  const currentId = order[idx];
  const isSaved = !!currentId && saved.some((s) => s.id === currentId);

  idxRef.current = idx;

  const height = () => ref.current?.clientHeight || window.innerHeight;

  const slideTop = useCallback((i: number) => {
    const el = ref.current?.children[i] as HTMLElement | undefined;
    return el ? el.offsetTop : i * height();
  }, []);

  // 表示に戻ったとき・並びが変わったときに位置を合わせる（ジャンプ。アニメーションなし）
  useLayoutEffect(() => {
    if (!active || !ref.current) return;
    target.current = idx;
    ref.current.scrollTop = slideTop(idx);
    setLeaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, order, free]);

  const go = useCallback(
    (delta: number) => {
      const next = Math.max(0, Math.min(count - 1, target.current + delta));
      if (next === target.current) return;
      target.current = next;
      ref.current?.scrollTo({
        top: slideTop(next),
        behavior: reduced() ? 'auto' : 'smooth',
      });
    },
    [count, slideTop],
  );

  // スクロールが止まった位置で現在の作品を確定する
  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    let timer = 0;
    const settle = () => {
      let i: number;
      if (free) {
        const mid = el.scrollTop + el.clientHeight / 3;
        i = 0;
        for (let k = 0; k < el.children.length; k++) if ((el.children[k] as HTMLElement).offsetTop <= mid) i = k;
      } else i = Math.round(el.scrollTop / height());
      i = Math.max(0, Math.min(count - 1, i));
      target.current = i;
      if (i !== idxRef.current) onIdx(i);
    };
    const onScroll = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(settle, 140);
    };
    const hasScrollEnd = 'onscrollend' in window;
    el.addEventListener('scroll', onScroll, { passive: true });
    if (hasScrollEnd) el.addEventListener('scrollend', settle);
    return () => {
      el.removeEventListener('scroll', onScroll);
      if (hasScrollEnd) el.removeEventListener('scrollend', settle);
      window.clearTimeout(timer);
    };
  }, [active, count, onIdx, free]);

  // ホイール・トラックパッド: 1ジェスチャーで1作品。慣性の続く間は次へ進めない
  useEffect(() => {
    const el = ref.current;
    if (!el || !active || free) return;
    let acc = 0;
    let last = 0;
    let lastDy = 0;
    let consumed = false;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return; // ピンチ・横操作は奪わない
      e.preventDefault();
      // 処理時刻ではなく発生時刻で測る（主スレッドが詰まって遅れて届いた慣性を別の操作と誤認しない）
      const now = e.timeStamp || performance.now();
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * height() : e.deltaY;
      const gap = now - last;
      // 同じ向きで勢いが減り続けている入力（またはごく小さな尾）は、間が空いても1秒までは慣性の続きとみなす。
      // マウスのノッチは毎回同じ量なので、ここには当たらず1ノッチ1作品になる
      const inertia = consumed && gap < 1000 && Math.sign(dy) === Math.sign(lastDy) && (Math.abs(dy) < Math.abs(lastDy) || Math.abs(dy) <= 4);
      if (gap > 220 && !inertia) {
        acc = 0;
        consumed = false;
      }
      last = now;
      lastDy = dy;
      if (consumed) return;
      acc += dy;
      if (Math.abs(acc) >= 24) {
        consumed = true;
        go(acc > 0 ? 1 : -1);
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [active, go, free]);

  // キーボード
  useEffect(() => {
    if (!active || modalOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (free) {
        // 通常スクロール時は少しずつ読み進める（作品送りはボタンで明示的に）
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          ref.current?.scrollBy({
            top: (e.key === 'ArrowDown' ? 1 : -1) * height() * 0.4,
            behavior: reduced() ? 'auto' : 'smooth',
          });
        }
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'PageDown' || (e.key === ' ' && !e.shiftKey)) {
        e.preventDefault();
        go(1);
      } else if (e.key === 'ArrowUp' || e.key === 'PageUp' || (e.key === ' ' && e.shiftKey)) {
        e.preventDefault();
        go(-1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, modalOpen, go, free]);

  // 左右のスワイプ・横方向のホイール・左右キーでタブを切り替える（縦の作品送りとは別の操作）
  const onTab = props.onTab;
  const tab = props.tab;
  useEffect(() => {
    const el = ref.current;
    if (!el || !active || modalOpen) return;
    let sx = 0;
    let sy = 0;
    let st = 0;
    let tracking = false;
    let horizontal = false;
    const reset = () => {
      el.style.transform = '';
      el.style.transition = '';
    };
    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return (tracking = false);
      tracking = true;
      horizontal = false;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      st = e.timeStamp;
    };
    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const dx = e.touches[0].clientX - sx;
      const dy = e.touches[0].clientY - sy;
      if (!horizontal && Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy) * 2) horizontal = true;
      if (!horizontal) return;
      // 端のタブでは少しだけ動いて止まる
      const edge = !neighborTab(tab, dx < 0 ? 1 : -1);
      if (!reduced()) el.style.transform = `translateX(${dx * (edge ? 0.08 : 0.3)}px)`;
    };
    const onEnd = (e: TouchEvent) => {
      if (!tracking) return;
      tracking = false;
      const t = e.changedTouches[0];
      const dir = horizontal ? swipeDir(t.clientX - sx, t.clientY - sy, e.timeStamp - st) : 0;
      const next = dir ? neighborTab(tab, dir) : null;
      if (next) onTab(next);
      else {
        el.style.transition = 'transform 0.2s var(--ease)';
        el.style.transform = '';
        window.setTimeout(reset, 220);
      }
    };
    let wx = 0;
    let wlast = 0;
    let wdone = false;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      const now = e.timeStamp || performance.now();
      if (now - wlast > 300) {
        wx = 0;
        wdone = false;
      }
      wlast = now;
      if (wdone) return;
      wx += e.deltaX;
      if (Math.abs(wx) > 90) {
        wdone = true;
        const next = neighborTab(tab, wx > 0 ? 1 : -1);
        if (next) onTab(next);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable || t.closest('[role="tablist"]'))) return;
      const next = neighborTab(tab, e.key === 'ArrowRight' ? 1 : -1);
      if (next) {
        e.preventDefault();
        onTab(next);
      }
    };
    el.addEventListener('touchstart', onStart, { passive: true });
    el.addEventListener('touchmove', onMove, { passive: true });
    el.addEventListener('touchend', onEnd, { passive: true });
    el.addEventListener('touchcancel', onEnd, { passive: true });
    el.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('keydown', onKey);
    return () => {
      el.removeEventListener('touchstart', onStart);
      el.removeEventListener('touchmove', onMove);
      el.removeEventListener('touchend', onEnd);
      el.removeEventListener('touchcancel', onEnd);
      el.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKey);
      reset();
    };
  }, [active, modalOpen, tab, onTab]);

  // 2秒以上表示された作品を履歴へ（非表示タブの時間は除外）
  useEffect(() => {
    if (!active || !currentId) return;
    let acc = 0;
    let start = document.visibilityState === 'visible' ? performance.now() : 0;
    let done = false;
    let timer = 0;
    const check = () => {
      if (done) return;
      const total = acc + (start ? performance.now() - start : 0);
      if (total >= DWELL_MS) {
        done = true;
        store.addHistory(currentId, 'dwell');
      } else if (start) timer = window.setTimeout(check, DWELL_MS - total + 20);
    };
    const onVis = () => {
      if (document.visibilityState === 'visible') {
        start = performance.now();
        check();
      } else {
        if (start) acc += performance.now() - start;
        start = 0;
        window.clearTimeout(timer);
      }
    };
    check();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [active, currentId]);

  // 表示中の作品の全文を先読み
  useEffect(() => {
    if (!active || !currentId) return;
    const w = works.get(currentId);
    if (!w) return;
    const t = window.setTimeout(() => loadWork(w.path).catch(() => undefined), 500);
    return () => window.clearTimeout(t);
  }, [active, currentId, works]);

  // 文字が大きすぎて数行しか入らない場合は、通常スクロール＋明示的な作品送りに切り替える
  useLayoutEffect(() => {
    const decide = () => {
      const el = ref.current;
      const bar = bottomRef.current;
      const slide = el?.querySelector<HTMLElement>('.slide[data-work]');
      const clip = slide?.querySelector<HTMLElement>('.clip');
      if (!el || !bar || !slide || !clip) return;
      const s = store.data.settings;
      const clipTop = clip.getBoundingClientRect().top - slide.getBoundingClientRect().top;
      const avail = bar.getBoundingClientRect().top - 20 - clipTop;
      setFree(avail / (s.fontSize * s.lineHeight) < 3);
    };
    decide();
    window.addEventListener('resize', decide);
    return () => window.removeEventListener('resize', decide);
  }, [props.settingsKey, active]);

  // 切り出し位置の計算。表示中と前後を先に、残りは少しずつ
  const measureRange = useCallback(
    (from: number, to: number) => {
      const el = ref.current;
      const bar = bottomRef.current;
      if (!el || !bar) return {};
      const barTop = bar.getBoundingClientRect().top;
      const next: Record<string, Cut | null> = {};
      for (let i = Math.max(0, from); i <= Math.min(order.length - 1, to); i++) {
        const slide = el.children[i] as HTMLElement | undefined;
        const clip = slide?.querySelector<HTMLElement>('.clip');
        if (!slide || !clip) continue;
        const offset = slide.getBoundingClientRect().top; // 静止時の位置に換算する
        const prevMax = clip.style.maxHeight;
        clip.style.maxHeight = 'none';
        const c = computeCut(clip, barTop - 20 + offset);
        clip.style.maxHeight = prevMax;
        next[order[i]] = c ? { ...c, top: c.top - offset } : null;
      }
      return next;
    },
    [order],
  );

  const measure = useCallback(() => {
    if (!active) return;
    if (free) {
      setCuts({});
      return;
    }
    const i = idxRef.current;
    setCuts(measureRange(i - 1, i + 2));
    let from = 0;
    const step = () => {
      if (from >= order.length) return;
      const batch = measureRange(from, from + 3);
      from += 4;
      setCuts((prev) => ({ ...prev, ...batch }));
      restTimer.current = window.setTimeout(step, 30);
    };
    window.clearTimeout(restTimer.current);
    restTimer.current = window.setTimeout(step, 300);
  }, [active, free, measureRange, order.length]);
  const restTimer = useRef(0);

  useLayoutEffect(() => {
    if (!active || free) return;
    const i = idxRef.current;
    setCuts((prev) => ({ ...prev, ...measureRange(i - 1, i + 2) }));
  }, [active, free, idx, measureRange]);

  useLayoutEffect(() => {
    measure();
    return () => window.clearTimeout(restTimer.current);
  }, [measure, props.settingsKey]);

  useEffect(() => {
    if (!active) return;
    let raf = 0;
    const onResize = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        if (ref.current && !free) ref.current.scrollTop = slideTop(target.current);
        measure();
      });
    };
    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    document.fonts?.ready.then(() => measure());
    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      cancelAnimationFrame(raf);
    };
  }, [active, measure, slideTop, free]);

  const atEnd = idx >= order.length;

  const continueReading = () => {
    if (!currentId || atEnd) return;
    const cut = cuts[currentId];
    const anchor = cut ? { pid: cut.pid, off: cut.off, y: cut.top } : null;
    store.addHistory(currentId, 'open');
    if (reduced()) return props.onContinue(currentId, anchor);
    setLeaving(true);
    window.setTimeout(() => props.onContinue(currentId, anchor), 170);
  };

  // 保存した作品の全文をオフライン用に先取りする（起動時は全件、以後は新たに保存したものだけ）
  const offlined = useRef<Set<string> | null>(null);
  useEffect(() => {
    const ids = saved.map((x) => x.id);
    const fresh = offlined.current ? ids.filter((id) => !offlined.current!.has(id)) : ids;
    offlined.current = new Set(ids);
    if (fresh.length) cacheWorksOffline(fresh.filter((id) => !id.startsWith('p-'))).catch(() => undefined);
  }, [saved]);
  const closeComments = useCallback(() => setComments(null), []);
  const currentWork = currentId ? works.get(currentId) : undefined;

  const toggleSave = () => {
    if (!currentId) return;
    if (store.isSaved(currentId)) store.unsave(currentId);
    else store.save(currentId);
  };

  return (
    <>
      <div className="tl" hidden={!active} inert={!active || modalOpen ? true : undefined}>
        <div className="feed-top">
          <button type="button" className="btn icon glass tl-account" aria-label={me.user ? `アカウント（${me.user.name}）` : 'アカウント'} title="アカウント" onClick={props.onAccount}>
            {me.user ? (
              <span className="mark mono" aria-hidden="true">
                {[...me.user.name.trim()][0] ?? ''}
              </span>
            ) : (
              <IconPerson />
            )}
          </button>
          <TimelineTabs tab={props.tab} onTab={props.onTab} />
          <div className="pill glass">
            <a className="btn icon" href="/works" aria-label="さがす" title="さがす">
              <IconSearch />
            </a>
            <button type="button" className="btn icon" aria-label="本棚" title="本棚" onClick={props.onShelf}>
              <IconShelf />
            </button>
            <button type="button" className="btn icon" aria-label="文字設定" title="文字設定" onClick={(e) => props.onSettings(e.currentTarget)}>
              <IconType />
            </button>
          </div>
        </div>
        <div
          ref={ref}
          id="timeline-panel"
          className={`feed${free ? ' free' : ''}${props.enter ? (props.enter > 0 ? ' enter-next' : ' enter-prev') : ''}`}
          aria-label={`作品の冒頭（${TABS.find((t) => t.key === props.tab)?.label}）`}
          role="region"
          tabIndex={0}
          data-tab={props.tab}
        >
          {order.length === 0 && props.empty && (
            <section className="slide" aria-label="作品がありません">
              <div className="end-slide">{props.empty}</div>
            </section>
          )}
          {order.map((id, i) => {
            const w = works.get(id);
            if (!w) return <section key={id} className="slide" aria-hidden="true" />;
            const cut = cuts[id];
            return (
              <section key={id} className="slide" aria-roledescription="作品" aria-label={`${w.title}　${w.author}`} aria-hidden={i !== idx ? true : undefined} data-work={id}>
                <div className="page">
                  <WorkHead
                    work={w}
                    authors={authors}
                    focusable={i === idx}
                    menu={
                      w.post ? (
                        <button type="button" className="btn icon post-menu" aria-label="この作品について（通報・表示しない）" title="通報・表示しない" tabIndex={i === idx ? undefined : -1} onClick={(e) => props.onPostMenu(id, e.currentTarget)}>
                          <IconMore />
                        </button>
                      ) : undefined
                    }
                  />
                  <div className="clip" style={!free && cut ? { maxHeight: cut.clip } : free ? undefined : { maxHeight: 0 }} data-lines={cut?.lines} data-cut-pid={cut?.pid} data-cut-off={cut?.off}>
                    <Body blocks={w.opening} hiddenAfter={free ? null : cut?.pid} />
                    {!free && cut?.mask && <div className="clip-mask" aria-hidden="true" style={cut.mask} />}
                  </div>
                </div>
              </section>
            );
          })}
          {(order.length > 0 || !props.empty) && (
            <section className="slide" aria-label="一巡しました" aria-hidden={idx !== order.length ? true : undefined} inert={idx !== order.length ? true : undefined}>
              <div className="end-slide">
                {props.end ?? <p>ここまでの作品をすべて開きました。</p>}
                <div className="row">
                  <button type="button" className="btn plain" onClick={props.onAgain}>
                    もう一度読む
                  </button>
                  <button type="button" className="btn plain" onClick={props.onShelf}>
                    本棚
                  </button>
                </div>
              </div>
            </section>
          )}
        </div>
        <div ref={bottomRef} className={`feed-bottom${leaving ? ' leaving' : ''}`}>
          <button type="button" className={`btn solo glass${isSaved ? ' saved-mark' : ''}`} aria-label={isSaved ? '保存を解除' : '保存'} aria-pressed={isSaved} disabled={atEnd} onClick={toggleSave}>
            <IconBookmark filled={isSaved} />
          </button>
          <button type="button" className="btn main glass" disabled={atEnd} onClick={continueReading}>
            続きを読む
          </button>
          {currentWork?.post ? (
            <a className="btn comments-btn glass" href={`/users/${encodeURIComponent(currentWork.post.by.handle)}`} aria-label={`${currentWork.post.by.name}さんのページ`} title="書き手のページ">
              <IconPerson />
            </a>
          ) : (
            <button type="button" className="btn comments-btn glass" aria-label="読了した人のコメント" disabled={atEnd} onClick={(e) => setComments(e.currentTarget)}>
              <IconComment />
            </button>
          )}
          <div className="stack glass">
            <button type="button" className="btn" aria-label="前へ" aria-disabled={idx === 0} onClick={() => idx > 0 && go(-1)}>
              <IconUp />
            </button>
            <button type="button" className="btn" aria-label="次へ" aria-disabled={atEnd} onClick={() => !atEnd && go(1)}>
              <IconDown />
            </button>
          </div>
        </div>
      </div>
      {comments && active && currentWork && !currentWork.post && (
        <CommentsSheet workId={currentWork.id} title={currentWork.title} floor={cutPercent(currentWork.opening, currentWork.chars, cuts[currentWork.id])} onClose={closeComments} opener={comments} />
      )}
    </>
  );
}

/** タイムラインのタブ（近代文学・おすすめ・フォロー中）。左右キーでも移れる */
function TimelineTabs({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const next = e.key === 'Home' ? TABS[0].key : e.key === 'End' ? TABS[TABS.length - 1].key : neighborTab(tab, e.key === 'ArrowRight' ? 1 : -1);
    if (next) {
      onTab(next);
      // タブを替えると発見画面ごと描き直すので、描き直したあとのタブへフォーカスを移す
      requestAnimationFrame(() => document.getElementById(`tab-${next}`)?.focus());
    }
  };
  const i = TABS.findIndex((t) => t.key === tab);
  return (
    <div className="tl-tabs glass" role="tablist" aria-label="タイムライン" onKeyDown={onKey} style={{ '--i': i, '--n': TABS.length } as React.CSSProperties}>
      {TABS.map((t) => (
        <button
          key={t.key}
          type="button"
          role="tab"
          className="tl-tab"
          id={`tab-${t.key}`}
          aria-selected={t.key === tab}
          aria-controls="timeline-panel"
          tabIndex={t.key === tab ? 0 : -1}
          onClick={() => t.key !== tab && onTab(t.key)}
        >
          <span>{t.label}</span>
        </button>
      ))}
    </div>
  );
}
