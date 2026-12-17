import { useMemo, useState, type ReactNode } from 'react';
import type { WorkSummary } from '../shared/types';
import { store } from '../lib/store';
import { useStore } from './useStore';
import { IconBack, IconSearch } from './Icons';

export interface ShelfProps {
  works: Map<string, WorkSummary>;
  onBack: () => void;
  onOpen: (id: string) => void;
  persistent: boolean;
  onToast: (msg: string) => void;
}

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
  const [tab, setTab] = useState<'saved' | 'history'>('saved');
  const [q, setQ] = useState('');
  const data = useStore((d) => d);
  const savedItems = data.saved.map((s) => props.works.get(s.id)).filter((w): w is WorkSummary => !!w);
  const historyItems = useMemo(() => {
    const all = data.history.map((h) => props.works.get(h.id)).filter((w): w is WorkSummary => !!w);
    const nq = norm(q);
    if (!nq) return all;
    return all.filter((w) => norm(w.title).includes(nq) || norm(w.author).includes(nq) || norm(w.head).includes(nq));
  }, [data.history, props.works, q]);

  const items = tab === 'saved' ? savedItems : historyItems;
  const tq = q.trim();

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
          <div className="it">{tab === 'history' ? highlight(w.title, tq) : w.title}</div>
          <div className="ia">{tab === 'history' ? highlight(w.author, tq) : w.author}</div>
          <div className="ih">{tab === 'history' ? highlight(head, tq) : head}</div>
          {(fin || (pos && pos.progress > 0.01)) && <div className="ip">{fin ? '読了' : `${Math.round(pos!.progress * 100)}%まで読みました`}</div>}
        </a>
        {tab === 'saved' ? (
          <button type="button" className="btn" onClick={() => store.unsave(w.id)} aria-label={`${w.title}の保存を解除`}>
            解除
          </button>
        ) : (
          <button type="button" className="btn" onClick={() => store.removeHistory(w.id)} aria-label={`${w.title}を履歴から削除`}>
            削除
          </button>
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
      {!props.persistent && <p className="notice" role="status">この環境では端末に保存できません。このページを閉じると保存と履歴は消えます。</p>}
      <div className="tabs" role="tablist" aria-label="本棚">
        <button type="button" role="tab" id="tab-saved" aria-controls="panel" aria-selected={tab === 'saved'} className="btn" onClick={() => setTab('saved')}>
          保存
        </button>
        <button type="button" role="tab" id="tab-history" aria-controls="panel" aria-selected={tab === 'history'} className="btn" onClick={() => setTab('history')}>
          履歴
        </button>
      </div>
      <div id="panel" role="tabpanel" aria-labelledby={tab === 'saved' ? 'tab-saved' : 'tab-history'}>
        {tab === 'history' && (
          <label className="search">
            <IconSearch />
            <span className="sr-only">題名・著者・冒頭の言葉で探す</span>
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="題名・著者・冒頭の言葉" enterKeyHint="search" />
          </label>
        )}
        {items.length === 0 ? (
          <p className="empty">{tab === 'saved' ? '保存した作品はありません' : q ? '見つかりませんでした' : '履歴はありません'}</p>
        ) : (
          <ul className="items">{items.map(row)}</ul>
        )}
      </div>
      <div className="danger-zone">
        {tab === 'history' && data.history.length > 0 && (
          <button
            type="button"
            className="btn"
            onClick={() => {
              if (confirm('履歴をすべて削除しますか？保存した作品は残ります。')) {
                store.clearHistory();
                props.onToast('履歴を削除しました');
              }
            }}
          >
            履歴をすべて削除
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
