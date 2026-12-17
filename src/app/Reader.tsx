import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { Work, WorkSummary } from '../shared/types';
import { Body, WorkHead, useAuthors, type WorkLike } from './Body';
import { anchorDelta, captureAnchor, type Anchor } from '../lib/geometry';
import { loadIndex, loadRecs, loadWork, peekWork, ERROR_TEXT, LoadError } from '../lib/data';
import { store } from '../lib/store';
import { useStore } from './useStore';
import { IconBack, IconBookmark, IconComment, IconQuote, IconShare, IconToc, IconType } from './Icons';
import { addHighlight, rangeOf, removeHighlight, spanFromSelection, type SelectionSpan } from '../lib/highlights';
import { CommentsSheet } from './Comments';
import { READ_CHARS_PER_MINUTE } from '../shared/text';

export interface ReaderProps {
  summary: WorkSummary;
  /** 続きを読む直前の基準文字（発見画面から来たとき） */
  startAnchor: Anchor | null;
  /** 再読み込み・ブラウザバックで戻す位置 */
  restoreAnchor: Anchor | null;
  onBack: () => void;
  onNext: () => void;
  onSettings: (opener: HTMLElement) => void;
  onToc: (opener: HTMLElement, chapters: { id: string; title: string }[], jump: (id: string) => void) => void;
  onShare: (id: string) => void;
  onAnchor: (a: Anchor) => void;
  modalOpen: boolean;
  settingsKey: string;
}

const TOP_SAFE = 88; // 上部バーの下端より下を基準文字の探索範囲にする

export function Reader(props: ReaderProps) {
  const { summary } = props;
  const [work, setWork] = useState<Work | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [bars, setBars] = useState(true);
  const [progress, setProgress] = useState(0);
  const [chapter, setChapter] = useState<string | null>(null);
  const [prompt, setPrompt] = useState<null | { pid: string; off: number }>(null);
  const articleRef = useRef<HTMLElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const lastAnchor = useRef<Anchor | null>(props.restoreAnchor ?? props.startAnchor);
  const restoring = useRef<Anchor | null>(props.restoreAnchor);
  const saved = useStore((d) => d.saved.some((s) => s.id === summary.id));
  const finishedRef = useRef(false);
  const authors = useAuthors();
  const [comments, setComments] = useState<HTMLElement | null>(null);
  const closeComments = useCallback(() => setComments(null), []);
  const modalOpen = props.modalOpen || comments !== null;
  const highlights = useStore((d) => d.highlights);
  const mine = useMemo(() => highlights.filter((h) => h.workId === summary.id), [highlights, summary.id]);
  const [sel, setSel] = useState<SelectionSpan | null>(null);
  const [kept, setKept] = useState<null | 'add' | 'remove'>(null);
  const keptRef = useRef(false);

  // 固定配置のバー内にフォーカスがあると、エンジンによっては Home/End/PageUp/PageDown が本文に届かない。本文のスクロールに回す
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
      const t = e.target as HTMLElement | null;
      if (!t?.closest?.('.bar') || document.querySelector('[role="dialog"]')) return;
      const page = window.innerHeight * 0.85;
      const max = document.documentElement.scrollHeight;
      const top = e.key === 'End' ? max : e.key === 'Home' ? 0 : e.key === 'PageDown' ? window.scrollY + page : e.key === 'PageUp' ? window.scrollY - page : null;
      if (top === null) return;
      e.preventDefault();
      window.scrollTo({ top, behavior: 'auto' });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const load = useCallback(() => {
    setError(null);
    const p = peekWork(summary.path) ?? loadWork(summary.path);
    p.then((w) => setWork(w)).catch((e: unknown) => setError(e instanceof LoadError ? ERROR_TEXT[e.kind] : ERROR_TEXT.server));
  }, [summary.path]);

  useEffect(() => {
    load();
  }, [load]);

  const blocks = work?.blocks ?? summary.opening;

  // 続きを読む直後: 基準文字を遷移前と同じY座標に合わせる
  useLayoutEffect(() => {
    const a = props.startAnchor;
    if (a && articleRef.current && !props.restoreAnchor) {
      window.scrollTo(0, 0);
      const d = anchorDelta(articleRef.current, a);
      if (d) window.scrollTo(0, Math.max(0, d));
    } else if (!props.restoreAnchor) window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 再読み込み・戻る: 全文が揃ってから位置を戻す
  useLayoutEffect(() => {
    const a = restoring.current;
    if (!a || !work || !articleRef.current) return;
    const d = anchorDelta(articleRef.current, a);
    if (d !== null) window.scrollBy(0, d);
    restoring.current = null;
  }, [work]);

  // 保存済みの途中位置があれば「続きから」「最初から」を選べる
  useEffect(() => {
    if (props.restoreAnchor) return;
    const pos = store.data.positions[summary.id];
    if (pos && pos.progress > 0.04 && pos.progress < 0.99) setPrompt({ pid: pos.pid, off: pos.off });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [summary.id]);

  const jumpTo = useCallback((pid: string, off: number, y = TOP_SAFE + 16) => {
    if (!articleRef.current) return;
    const d = anchorDelta(articleRef.current, { pid, off, y });
    if (d !== null) window.scrollBy(0, d);
  }, []);

  const resume = () => {
    const p = prompt;
    setPrompt(null);
    if (!p) return;
    const target: Anchor = { pid: p.pid, off: p.off, y: TOP_SAFE + 16 };
    // 以後の高さ変化（全文の到着など）でも、この位置を基準に保つ
    lastAnchor.current = target;
    if (work) jumpTo(p.pid, p.off);
    // 全文がまだなら、到着時の復元処理（描画前）で移動する
    else restoring.current = target;
  };

  // スクロール: 進捗、バーの表示、章名、位置の保存
  useEffect(() => {
    let lastY = window.scrollY;
    let upAcc = 0;
    let raf = 0;
    let saveTimer = 0;
    const update = () => {
      raf = 0;
      const body = bodyRef.current;
      if (!body) return;
      const y = window.scrollY;
      const vh = window.innerHeight;
      const r = body.getBoundingClientRect();
      const bottomDoc = r.bottom + y;
      const reserve = 92;
      const denom = bottomDoc - (vh - reserve);
      const p = work ? (denom <= 0 ? 1 : Math.min(1, Math.max(0, y / denom))) : Math.min(0.99, Math.max(0, y / Math.max(1, denom)));
      setProgress(p);
      if (p >= 0.999 && work && !finishedRef.current) {
        finishedRef.current = true;
        store.markFinished(summary.id);
      }
      // バー
      const dy = y - lastY;
      if (y < 40 || p >= 0.999) {
        setBars(true);
        upAcc = 0;
      } else if (dy > 4) {
        setBars(false);
        upAcc = 0;
      } else if (dy < 0) {
        upAcc += -dy;
        if (upAcc > 28) setBars(true);
      }
      lastY = y;
      // 章名
      if (work && work.chapters.length) {
        let cur: string | null = null;
        for (const c of work.chapters) {
          const el = document.getElementById(c.id);
          if (el && el.getBoundingClientRect().top < TOP_SAFE + 40) cur = c.title;
        }
        setChapter(cur);
      }
      // 位置
      window.clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        if (!articleRef.current || restoring.current) return;
        const a = captureAnchor(bodyRef.current!, TOP_SAFE);
        if (!a) return;
        lastAnchor.current = a;
        props.onAnchor(a);
        if (work)
          store.setPosition(summary.id, {
            pid: a.pid,
            off: a.off,
            progress: p,
            at: Date.now(),
          });
      }, 250);
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
      window.clearTimeout(saveTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work, summary.id]);

  // 回転・文字設定の変更: 読んでいた箇所を同じ位置に保つ
  useEffect(() => {
    const body = bodyRef.current;
    if (!body || typeof ResizeObserver === 'undefined') return;
    let w = body.clientWidth;
    let h = body.clientHeight;
    const ro = new ResizeObserver(() => {
      const nw = body.clientWidth;
      const nh = body.clientHeight;
      const a = lastAnchor.current;
      const changed = nw !== w || (nh !== h && w === nw && !restoring.current);
      w = nw;
      h = nh;
      if (!changed || !a || window.scrollY < 4) return;
      if (!work) return;
      const d = anchorDelta(articleRef.current!, a);
      if (d !== null && Math.abs(d) > 1) window.scrollBy(0, d);
    });
    ro.observe(body);
    return () => ro.disconnect();
  }, [work]);

  // 文字設定が変わったら直前の基準文字に戻す
  useLayoutEffect(() => {
    const a = lastAnchor.current;
    if (!a || !articleRef.current || window.scrollY < 4) return;
    const d = anchorDelta(articleRef.current, a);
    if (d !== null && Math.abs(d) > 1) window.scrollBy(0, d);
  }, [props.settingsKey]);

  // 保存した一文に薄い朱の下線（CSS Custom Highlight。DOM を変えないので位置の計測に影響しない）
  useEffect(() => {
    const reg = typeof CSS !== 'undefined' ? (CSS as unknown as { highlights?: HighlightRegistry }).highlights : undefined;
    const body = bodyRef.current;
    if (!reg || typeof Highlight === 'undefined' || !body) return;
    const ranges: Range[] = [];
    for (const h of mine) {
      const el = body.querySelector(`[data-pid="${CSS.escape(h.blockId)}"]`);
      const r = el && rangeOf(el, h.start, h.end);
      if (r) ranges.push(r);
    }
    reg.set('sereal-quote', new Highlight(...ranges));
    return () => {
      reg.delete('sereal-quote');
    };
  }, [mine, blocks]);

  // 文字を選ぶと「一文を残す」。OS の選択メニュー（選択範囲の上）を避けて画面下側に出す
  useEffect(() => {
    let hideTimer = 0;
    const onSel = () => {
      const body = bodyRef.current;
      const span = body ? spanFromSelection(body, window.getSelection()) : null;
      window.clearTimeout(hideTimer);
      if (keptRef.current) return; // 「残しました」を見せている間は選択の解除で消さない
      if (span) {
        setSel(span);
        setKept(null);
      } else hideTimer = window.setTimeout(() => setSel(null), 300);
    };
    document.addEventListener('selectionchange', onSel);
    return () => {
      document.removeEventListener('selectionchange', onSel);
      window.clearTimeout(hideTimer);
    };
  }, []);

  const existing = sel ? mine.find((h) => h.blockId === sel.blockId && h.start <= sel.start && h.end >= sel.end) : undefined;
  const keep = async () => {
    if (!sel) return;
    if (existing) await removeHighlight(existing.id);
    else
      await addHighlight({
        workId: summary.id,
        blockId: sel.blockId,
        start: sel.start,
        end: sel.end,
        text: sel.text,
      });
    setKept(existing ? 'remove' : 'add');
    keptRef.current = true;
    window.getSelection()?.removeAllRanges();
    window.setTimeout(() => {
      keptRef.current = false;
      setSel(null);
      setKept(null);
    }, 1400);
  };

  const onTap = (e: React.MouseEvent) => {
    const t = e.target as HTMLElement;
    if (t.closest('a,button,summary,input,details,label')) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    setBars(true);
  };

  const done = progress >= 0.999 && !!work;
  // 四捨五入すると長い作品では最後の段落を残して100%になるため、末尾に達するまでは99%までにする
  const pct = done ? 100 : Math.min(99, Math.floor(progress * 100));
  const chars = work?.chars ?? summary.chars;
  const remain = Math.ceil((chars * (1 - progress)) / READ_CHARS_PER_MINUTE);
  const chapters = work?.chapters ?? [];
  const title = summary.title;

  const toggleSave = () => (saved ? store.unsave(summary.id) : store.save(summary.id));
  const related = useRelated(summary.id, summary.author, (summary as WorkLike).authorId, !!work);

  const src = work?.source;
  const revealAfter = props.startAnchor?.pid ?? null;
  const bodyEl = useMemo(() => <Body blocks={blocks} revealAfter={revealAfter} />, [blocks, revealAfter]);

  return (
    <>
      <div className="reader" inert={modalOpen ? true : undefined} onFocusCapture={() => setBars(true)}>
        <div className="topline" style={{ '--p': progress } as React.CSSProperties} aria-hidden="true" />
        <div className={`bar top glass${bars ? '' : ' hidden'}`}>
          <button type="button" className="btn icon" aria-label="戻る" onClick={props.onBack}>
            <IconBack />
          </button>
          <div className="center">
            <span className="t1">{title}</span>
            {chapter && <span className="t2">{chapter}</span>}
          </div>
          <div className="right">
            {chapters.length > 0 && (
              <button type="button" className="btn icon" aria-label="目次" onClick={(e) => props.onToc(e.currentTarget, chapters, (id) => jumpTo(id, 0))}>
                <IconToc />
              </button>
            )}
            <button type="button" className="btn icon" aria-label="文字設定" onClick={(e) => props.onSettings(e.currentTarget)}>
              <IconType />
            </button>
          </div>
        </div>
        <article ref={articleRef} className="page" aria-labelledby="work-title" onClick={onTap} data-work={summary.id}>
          <WorkHead work={summary} headingId="work-title" authors={authors} />
          <div ref={bodyRef} className="body">
            {bodyEl}
          </div>
          {!work && error && (
            <div className="retry-box" role="alert">
              <span>続きを読み込めませんでした。{error}</span>
              <button type="button" className="btn plain" onClick={load}>
                再試行
              </button>
            </div>
          )}
          {!work && !error && (
            <p className="retry-box" role="status">
              続きを読み込んでいます
            </p>
          )}
          {work && (
            <footer className="end">
              <div className="row">
                <button type="button" className={`btn plain${saved ? ' saved-mark' : ''}`} aria-pressed={saved} onClick={toggleSave}>
                  <IconBookmark filled={saved} />
                  {saved ? '保存済み' : '保存'}
                </button>
                <button type="button" className="btn plain" onClick={() => props.onShare(summary.id)}>
                  <IconShare />
                  共有
                </button>
                <button type="button" className="btn plain" aria-label="読了した人のコメント" onClick={(e) => setComments(e.currentTarget)}>
                  <IconComment />
                  コメント
                </button>
              </div>
              <button type="button" className="btn next" onClick={props.onNext}>
                次の作品
              </button>
              {related.near.length > 0 && <RelatedList title="この書き出しに近い作品" items={related.near} testId="near" />}
              {related.same.length > 0 && <RelatedList title="同じ作家の作品" items={related.same} testId="same-author" />}
              {src && (
                <details className="source">
                  <summary>出典</summary>
                  <p>
                    {work.title}　{work.author}
                    <br />
                    初出：{src.firstPublication || '記載なし'}
                  </p>
                  <div className="bib">{src.bibliography.join('\n')}</div>
                  <p>
                    本文は
                    <a href={src.cardUrl} target="_blank" rel="noopener noreferrer">
                      青空文庫の図書カード
                    </a>
                    からリンクされた
                    <a href={src.fileUrl} target="_blank" rel="noopener noreferrer">
                      XHTMLファイル
                    </a>
                    を元にしています（取得 {src.fetchedAt.slice(0, 10)}
                    ）。書誌データは青空文庫により
                    <a href="https://creativecommons.org/licenses/by/4.0/deed.ja" target="_blank" rel="noopener noreferrer">
                      クリエイティブ・コモンズ 表示 4.0
                    </a>
                    で提供されています。
                  </p>
                  <p>このサイトでの加工：</p>
                  <ul>
                    {src.processing.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                  {src.notationNotes.length > 0 && <div className="bib">{src.notationNotes.join('\n')}</div>}
                </details>
              )}
            </footer>
          )}
        </article>
        <div className={`bar bottom glass${bars ? '' : ' hidden'}`} role="group" aria-label="読書の進み具合">
          <div className="progress-row">
            <div className="track" role="progressbar" aria-label="進捗" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <i style={{ '--p': progress } as React.CSSProperties} />
            </div>
            <span className="pct" data-testid="pct">
              {pct}%
            </span>
          </div>
          <div className="sub-row">
            <span>{chapter ?? ''}</span>
            <span data-testid="remain">{done ? '' : `残り約${Math.max(1, remain)}分`}</span>
          </div>
        </div>
        {sel && !modalOpen && (
          <div className="quote-pop glass" role="status">
            <button type="button" className="btn" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={keep} disabled={kept !== null}>
              <IconQuote />
              {kept ? (kept === 'remove' ? '外しました' : '残しました') : existing ? '残した一文を外す' : '一文を残す'}
            </button>
          </div>
        )}
        {prompt && (
          <div className="prompt glass" role="dialog" aria-label="読書位置">
            <span>前回の続きがあります</span>
            <div className="row">
              <button type="button" className="btn" onClick={resume}>
                続きから
              </button>
              <button type="button" className="btn" onClick={() => setPrompt(null)}>
                最初から
              </button>
            </div>
          </div>
        )}
      </div>
      {comments && <CommentsSheet workId={summary.id} title={summary.title} floor={0} live={done ? 100 : progress * 100} onClose={closeComments} opener={comments} />}
    </>
  );
}

type RelItem = { id: string; title: string; author: string; line: string };

let recsReq: ReturnType<typeof loadRecs> | null = null;

/** 読了後の末尾: AI 近傍上位3件と、同じ作家の作品 */
function useRelated(id: string, author: string, authorId: string | undefined, enabled: boolean) {
  const [r, setR] = useState<{ near: RelItem[]; same: RelItem[] }>({
    near: [],
    same: [],
  });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    recsReq ??= loadRecs();
    Promise.all([loadIndex(), recsReq]).then(
      ([ix, recs]) => {
        if (!alive) return;
        const byId = new Map(ix.works.map((w) => [w.id, w as WorkSummary & WorkLike]));
        const item = (w: WorkSummary): RelItem => ({
          id: w.id,
          title: w.title,
          author: w.author,
          line: firstLine(w.head),
        });
        const near = (recs?.neighbors[id] ?? [])
          .map((n) => byId.get(n.id))
          .filter((w): w is WorkSummary & WorkLike => !!w && w.id !== id)
          .slice(0, 3)
          .map(item);
        const same = ix.works.filter((w) => w.id !== id && ((authorId && (w as WorkLike).authorId === authorId) || w.author === author)).map(item);
        setR({ near, same });
      },
      () => undefined,
    );
    return () => {
      alive = false;
    };
  }, [id, author, authorId, enabled]);
  return r;
}

function firstLine(head: string): string {
  const t = head.replace(/^[\s\u3000]+/, '');
  const m = /^[^。！？」]*[。！？」]?/.exec(t);
  return (m?.[0] || t).slice(0, 60);
}

/** アプリ内で別の作品を開く（戻るで今の作品に戻れるよう履歴に積む） */
function openWork(e: React.MouseEvent, id: string) {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  e.preventDefault();
  const state = { v: 'read', id, from: 'shelf' };
  history.pushState(state, '', `/read/${encodeURIComponent(id)}`);
  window.dispatchEvent(new PopStateEvent('popstate', { state }));
}

function RelatedList({ title, items, testId }: { title: string; items: RelItem[]; testId: string }) {
  return (
    <section className="related" data-testid={testId} aria-label={title}>
      <h2>{title}</h2>
      <ul>
        {items.map((w) => (
          <li key={w.id}>
            <a href={`/read/${encodeURIComponent(w.id)}`} onClick={(e) => openWork(e, w.id)}>
              <span className="rt">{w.title}</span>
              <span className="ra">{w.author}</span>
              <span className="rl">{w.line}</span>
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
