import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { PageShell } from './PageShell';
import { WorkRow } from './WorkRow';
import { IconSearch } from '../Icons';
import {
  authorKey,
  authorOf,
  DEFAULT_FILTER,
  filterWorks,
  LENGTHS,
  normalize,
  SORTS,
  type AuthorLookup,
  type FilterState,
  type LengthKey,
  type PageWork,
  type SortKey,
} from './lib';

interface WState {
  wf?: FilterState;
  wscroll?: number;
}
const PAGE = 100;

function saved(): { f: FilterState; scroll: number } {
  const st = (history.state ?? {}) as WState;
  return { f: { ...DEFAULT_FILTER, ...(st.wf ?? {}) }, scroll: st.wscroll ?? 0 };
}

/** さがす: 全作品の一覧。絞り込みと並びは履歴の状態に残し、作品から戻ると同じ状態・位置に戻る */
export function WorksPage({ works, lookup, onBack, onOpen }: { works: PageWork[]; lookup: AuthorLookup; onBack: () => void; onOpen: (id: string) => void }) {
  const init = useRef(saved());
  const [f, setF] = useState<FilterState>(init.current.f);
  const [limit, setLimit] = useState(PAGE);
  const set = (p: Partial<FilterState>) => {
    setF((o) => ({ ...o, ...p }));
    setLimit(PAGE);
  };

  useLayoutEffect(() => {
    window.scrollTo(0, init.current.scroll);
  }, []);

  useEffect(() => {
    history.replaceState({ ...(history.state ?? {}), wf: f }, '');
  }, [f]);
  useEffect(() => {
    let raf = 0;
    const onScroll = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => history.replaceState({ ...(history.state ?? {}), wscroll: Math.round(window.scrollY) }, ''));
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      cancelAnimationFrame(raf);
    };
  }, []);

  const authors = useMemo(() => {
    const m = new Map<string, { key: string; name: string; sort: string }>();
    for (const w of works) {
      const k = authorKey(w);
      if (!m.has(k)) m.set(k, { key: k, name: w.author, sort: normalize(authorOf(w, lookup)?.kana || w.author) });
    }
    return [...m.values()].sort((a, b) => a.sort.localeCompare(b.sort, 'ja'));
  }, [works, lookup]);

  const result = useMemo(() => filterWorks(works, f, lookup), [works, f, lookup]);
  const shown = result.slice(0, limit);
  const filtered = f.q !== '' || f.author !== '' || f.length !== 'all';

  return (
    <PageShell title="さがす" onBack={onBack} wide>
      <div className="pg-find" role="search">
        <label className="pg-search">
          <IconSearch />
          <span className="sr-only">題名・著者・冒頭の言葉で探す</span>
          <input type="search" value={f.q} onChange={(e) => set({ q: e.target.value })} placeholder="題名・著者・冒頭の言葉" enterKeyHint="search" autoComplete="off" />
        </label>
        <div className="pg-filters">
          <label className="pg-select">
            <span>作家</span>
            <select aria-label="作家で絞り込む" value={f.author} onChange={(e) => set({ author: e.target.value })}>
              <option value="">すべて</option>
              {authors.map((a) => (
                <option key={a.key} value={a.key}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
          <label className="pg-select">
            <span>並び</span>
            <select aria-label="並び順" value={f.sort} onChange={(e) => set({ sort: e.target.value as SortKey })}>
              {SORTS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="pg-chips" role="group" aria-label="読む長さ">
          {LENGTHS.map((l) => (
            <button key={l.key} type="button" className="pg-chip" aria-pressed={f.length === l.key} onClick={() => set({ length: l.key as LengthKey })}>
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <div className="pg-count">
        <span role="status">{result.length === 0 ? '見つかりませんでした' : `${result.length}作品`}</span>
        {filtered && result.length > 0 && (
          <button type="button" className="pg-link" onClick={() => set({ ...DEFAULT_FILTER, sort: f.sort })}>
            条件をクリア
          </button>
        )}
      </div>
      {result.length > 0 && (
        <ul className="pg-rows">
          {shown.map((w) => (
            <WorkRow key={w.id} w={w} author={authorOf(w, lookup)} onOpen={onOpen} />
          ))}
        </ul>
      )}
      {result.length === 0 && filtered && (
        <p className="pg-empty">
          <button type="button" className="pg-link" onClick={() => set({ ...DEFAULT_FILTER, sort: f.sort })}>
            条件をクリアして全作品を見る
          </button>
        </p>
      )}
      {result.length > limit && (
        <div className="pg-more">
          <button type="button" className="btn pg-btn" onClick={() => setLimit((n) => n + PAGE)}>
            さらに表示（残り{result.length - limit}作品）
          </button>
        </div>
      )}
    </PageShell>
  );
}
