import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { WorkSummary } from '../shared/types';
import { store } from '../lib/store';
import { useStore } from './useStore';
import { IconBack, IconSearch } from './Icons';
import { canRemoveFinished, exportAll, getStats, importAll, removeFinished, removeHighlight, type Stats } from './pages/compat';

export interface ShelfProps {
  works: Map<string, WorkSummary>;
  onBack: () => void;
  onOpen: (id: string) => void;
  persistent: boolean;
  onToast: (msg: string) => void;
  /** 付属ページへの移動（/about など） */
  onNavigate?: (path: string) => void;
}

const fdate = (t?: number) => {
  if (!t) return '';
  const d = new Date(t);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
};
const norm = (s: string) => s.normalize('NFKC').replace(/[\s\u3000]/g, '').toLowerCase();

function highlight(text: string, q: string): ReactNode {
  if (!q) return text;
  const i = text.indexOf(q);
  if (i < 0) return text;
  return (
    <>
      {text.slice(0, i)}
      <mark>{text.slice(i, i + q.length)}</mark>
      {text.slice(i + q.length)}
    </>
  );
}

export function Shelf(props: ShelfProps) {
  const [tab, setTab] = useState<'saved' | 'history' | 'finished' | 'quotes'>('saved');
  const [stats, setStats] = useState<Stats | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [q, setQ] = useState('');
  const data = useStore((d) => d);
  const savedItems = data.saved.map((s) => props.works.get(s.id)).filter((w): w is WorkSummary => !!w);
  const searchIn = (all: WorkSummary[]) => {
    const nq = norm(q);
    if (!nq) return all;
    return all.filter((w) => norm(w.title).includes(nq) || norm(w.author).includes(nq) || norm(w.head).includes(nq));
  };
  const historyItems = useMemo(
    () => searchIn(data.history.map((h) => props.works.get(h.id)).filter((w): w is WorkSummary => !!w)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [data.history, props.works, q],
  );
  // 読了: 読了日時の新しい順（日時が無い古い記録は末尾、記録の新しい順）
  const finishedAtOf = (id: string): number | undefined => data.finishedAt[id];
  const finishedItems = useMemo(() => {
    const ids = [...data.finished].reverse();
    const ws = ids.map((id, i) => ({ w: props.works.get(id), at: data.finishedAt[id] ?? 0, i })).filter((x): x is { w: WorkSummary; at: number; i: number } => !!x.w);
    ws.sort((a, b) => b.at - a.at || a.i - b.i);
    return searchIn(ws.map((x) => x.w));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data.finished, data.finishedAt, props.works, q]);
  const quotes = useMemo(() => data.highlights.filter((x) => props.works.has(x.workId)).sort((a, b) => b.createdAt - a.createdAt), [data.highlights, props.works]);

  // 読書の記録は端末内の読了・位置から算出（変わったら取り直す）
  useEffect(() => {
    let alive = true;
    getStats().then((s) => alive && setStats(s));
    return () => {
      alive = false;
    };
  }, [data.finished, data.positions]);
  const doExport = async () => {
    try {
      const json = await exportAll();
      const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
      const a = document.createElement('a');
      const d = new Date();
      const p2 = (n: number) => String(n).padStart(2, '0');
      a.href = url;
      a.download = `sereal-backup-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      props.onToast('データを書き出しました');
    } catch {
      props.onToast('書き出せませんでした');
    }
  };
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    try {
      if (f.size > 20 * 1024 * 1024) throw new Error('large');
      setPending(await f.text());
    } catch {
      props.onToast('ファイルを読み込めませんでした');
    }
    if (fileRef.current) fileRef.current.value = '';
  };
  const doImport = async (mode: 'merge' | 'replace') => {
    if (pending === null) return;
    if (mode === 'replace' && !confirm('いまの保存・履歴・読書位置・一文・設定を、読み込むデータで置き換えますか？')) return;
    const json = pending;
    setPending(null);
    try {
      const r = await importAll(json, mode);
      props.onToast(r.message);
    } catch {
      props.onToast('読み込めませんでした');
    }
  };

  const items = tab === 'saved' ? savedItems : tab === 'history' ? historyItems : finishedItems;
  const tq = q.trim();

  const searching = tab !== 'saved';
  const row = (w: WorkSummary) => {
    const pos = data.positions[w.id];
    const fin = data.finished.includes(w.id);
    const head = w.head.slice(0, 80);
    return (
      <li key={w.id} className="item">
        <a
          href={`/read/${w.id}`}
          onClick={(e) => {
            e.preventDefault();
            props.onOpen(w.id);
          }}
        >
          <div className="it">{searching ? highlight(w.title, tq) : w.title}</div>
          <div className="ia">{searching ? highlight(w.author, tq) : w.author}</div>
          <div className="ih">{searching ? highlight(head, tq) : head}</div>
          {tab === 'finished' ? (
            <div className="ip">読了{fdate(finishedAtOf(w.id)) ? `　${fdate(finishedAtOf(w.id))}` : ''}</div>
          ) : (
            (fin || (pos && pos.progress > 0.01)) && <div className="ip">{fin ? '読了' : `${Math.round(pos!.progress * 100)}%まで読みました`}</div>
          )}
        </a>
        {tab === 'saved' ? (
          <button type="button" className="btn" onClick={() => store.unsave(w.id)} aria-label={`${w.title}の保存を解除`}>
            解除
          </button>
        ) : tab === 'history' ? (
          <button type="button" className="btn" onClick={() => store.removeHistory(w.id)} aria-label={`${w.title}を履歴から削除`}>
            削除
          </button>
        ) : canRemoveFinished() ? (
          <button type="button" className="btn" onClick={() => removeFinished(w.id)} aria-label={`${w.title}の読了記録を削除`}>
            記録を削除
          </button>
        ) : (
          <span />
        )}
      </li>
    );
  };

  return (
    <main className="shelf">
      <div className="shelf-top">
        <button type="button" className="btn icon" aria-label="戻る" onClick={props.onBack}>
          <IconBack />
        </button>
        <span className="wordmark">
          SEREAL
        </span>
      </div>
      <h1>本棚</h1>
      {stats && stats.finished > 0 && (
        <p className="shelf-stats">
          読了 {stats.finished}作品・約{stats.minutesRead}分{stats.finishedThisMonth > 0 ? `（今月 ${stats.finishedThisMonth}作品）` : ''}
        </p>
      )}
      {!props.persistent && <p className="notice" role="status">この環境では端末に保存できません。このページを閉じると保存と履歴は消えます。</p>}
      <div className="tabs" role="tablist" aria-label="本棚">
        <button type="button" role="tab" id="tab-saved" aria-controls="panel" aria-selected={tab === 'saved'} className="btn" onClick={() => setTab('saved')}>
          保存
        </button>
        <button type="button" role="tab" id="tab-history" aria-label="閲覧履歴" aria-controls="panel" aria-selected={tab === 'history'} className="btn" onClick={() => setTab('history')}>
          閲覧
        </button>
        <button type="button" role="tab" id="tab-finished" aria-controls="panel" aria-selected={tab === 'finished'} className="btn" onClick={() => setTab('finished')}>
          読了
        </button>
        <button type="button" role="tab" id="tab-quotes" aria-controls="panel" aria-selected={tab === 'quotes'} className="btn" onClick={() => setTab('quotes')}>
          一文
        </button>
      </div>
      <div id="panel" role="tabpanel" aria-labelledby={`tab-${tab}`}>
        {tab !== 'saved' && tab !== 'quotes' && (
          <label className="search">
            <IconSearch />
            <span className="sr-only">題名・著者・冒頭の言葉で探す</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="題名・著者・冒頭の言葉" enterKeyHint="search" />
          </label>
        )}
        {tab === 'quotes' ? (
          quotes.length === 0 ? (
            <p className="empty">残した一文はありません。全文の画面で文字を選ぶと、一文を残せます。</p>
          ) : (
            <ul className="items quotes">
              {quotes.map((h) => {
                const w = props.works.get(h.workId)!;
                return (
                  <li key={h.id} className="item">
                    <a
                      href={`/read/${w.id}`}
                      onClick={(e) => {
                        e.preventDefault();
                        props.onOpen(w.id);
                      }}
                    >
                      <blockquote className="iq">{h.text}</blockquote>
                      <div className="ia">
                        {w.title}　{w.author}
                      </div>
                    </a>
                    <button
                      type="button"
                      className="btn"
                      aria-label={`${w.title}の一文を削除`}
                      onClick={() => removeHighlight(h.id)}
                    >
                      削除
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        ) : items.length === 0 ? (
          <p className="empty">{tab === 'saved' ? '保存した作品はありません' : q ? '見つかりませんでした' : tab === 'history' ? '閲覧履歴はありません' : '読了した作品はありません'}</p>
        ) : (
          <ul className="items">{items.map(row)}</ul>
        )}
      </div>
        <section className="shelf-data" aria-label="データの書き出しと読み込み">
          <h2>この端末のデータ</h2>
          <p className="notice">保存・履歴・読書位置・一文・設定を、ファイルに書き出して別の端末へ移せます。</p>
          <div className="shelf-data-row">
            <button type="button" className="btn pg-btn" onClick={doExport}>
              書き出す
            </button>
            <button type="button" className="btn pg-btn" onClick={() => fileRef.current?.click()}>
              読み込む
            </button>
            <input ref={fileRef} type="file" accept="application/json,.json" className="sr-only" tabIndex={-1} aria-label="読み込むファイル" onChange={(e) => onFile(e.target.files?.[0])} />
          </div>
          {pending !== null && (
            <div className="shelf-import" role="group" aria-label="読み込み方法">
              <span>読み込み方法を選んでください</span>
              <div className="shelf-data-row">
                <button type="button" className="btn pg-btn" onClick={() => doImport('merge')}>
                  いまのデータに統合
                </button>
                <button type="button" className="btn pg-btn" onClick={() => doImport('replace')}>
                  置き換える
                </button>
                <button type="button" className="btn" onClick={() => setPending(null)}>
                  やめる
                </button>
              </div>
            </div>
          )}
        </section>
      <p className="shelf-about">
        <a href="/about" onClick={(e) => props.onNavigate && !e.metaKey && !e.ctrlKey && (e.preventDefault(), props.onNavigate('/about'))}>
          このサービスについて
        </a>
      </p>
      <div className="danger-zone">
        {tab === 'history' && data.history.length > 0 && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (confirm('閲覧履歴をすべて削除しますか？保存した作品と読了の記録は残ります。')) {
                store.clearHistory();
                props.onToast('閲覧履歴を削除しました');
              }
            }}
          >
            閲覧履歴をすべて削除
          </button>
        )}
        {tab === 'finished' && data.finished.length > 0 && canRemoveFinished() && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (confirm('読了の記録をすべて削除しますか？保存した作品と閲覧履歴は残ります。')) {
                [...data.finished].forEach((id) => removeFinished(id));
                props.onToast('読了の記録を削除しました');
              }
            }}
          >
            読了記録をすべて削除
          </button>
        )}
        <button
          type="button"
          className="btn"
          onClick={() => {
            if (confirm('保存・履歴・読書位置・文字設定をすべて消去しますか？')) {
              store.clearAll();
              props.onToast('すべて消去しました');
            }
          }}
        >
          すべてのデータを消去
        </button>
      </div>
    </main>
  );
}
