import { useEffect, useMemo, useState } from 'react';
import { Sheet } from './Sheet';
import { useStore } from './useStore';
import { addMyComment, removeMyComment, type MyComment, type StoreData } from '../lib/store';

/** 契約: public/data/v1/comments-demo.json（D が作成） */
export interface DemoComment {
  id: string;
  workId: string;
  label: string;
  /** そのコメントが触れている最も先の位置（本文進捗 0〜100） */
  at: number;
  spoiler: boolean;
  text: string;
}
export interface DemoComments {
  version: number;
  demo: true;
  note: string;
  comments: DemoComment[];
}

export const COMMENTS_URL = '/data/v1/comments-demo.json';

let demoReq: Promise<DemoComments | null> | null = null;
/** サンプルコメント。シートを開いたときにだけ取りにいく（初回表示を遅くしない）。無ければ null */
export function loadDemoComments(): Promise<DemoComments | null> {
  if (!demoReq) {
    demoReq = fetch(COMMENTS_URL, { credentials: 'same-origin' })
      .then((r) => (r.ok ? (r.json() as Promise<DemoComments>) : null))
      .then((d) => {
        if (!d || !Array.isArray(d.comments)) return null;
        const comments = d.comments.filter(
          (c) => c && typeof c.id === 'string' && typeof c.workId === 'string' && typeof c.text === 'string' && typeof c.at === 'number' && typeof c.label === 'string',
        );
        return { ...d, comments };
      })
      .catch(() => null)
      .then((d) => {
        if (!d) demoReq = null;
        return d;
      });
  }
  return demoReq;
}

/**
 * この端末での読書進捗（0〜100）。読了=100、読書中=保存済みの最大進捗、未読=0。
 * floor は発見画面で見えている範囲の進捗（未読でも「書き出しの印象」は読める）。
 */
export function readProgress(d: StoreData, workId: string, floor = 0): number {
  if (d.finished.includes(workId)) return 100;
  const p = d.positions[workId];
  const saved = p ? Math.max(p.max ?? 0, p.progress) * 100 : 0;
  return Math.max(floor, Math.min(99, saved));
}

interface Row {
  id: string;
  label: string;
  at: number;
  spoiler: boolean;
  text: string;
  mine?: MyComment;
}

export function CommentsSheet({ workId, title, floor, live = 0, onClose, opener }: { workId: string; title: string; floor: number; live?: number; onClose: () => void; opener: HTMLElement | null }) {
  const [demo, setDemo] = useState<DemoComments | null | undefined>(undefined);
  const [opened, setOpened] = useState<Set<string>>(new Set());
  const [text, setText] = useState('');
  const [spoiler, setSpoiler] = useState(false);
  const mine = useStore((d) => d.myComments);
  const progress = useStore((d) => readProgress(d, workId, Math.max(floor, live)));

  useEffect(() => {
    let alive = true;
    loadDemoComments().then((d) => alive && setDemo(d));
    return () => {
      alive = false;
    };
  }, []);

  const { visible, locked } = useMemo(() => {
    const rows: Row[] = [
      ...(demo?.comments ?? [])
        .filter((c) => c.workId === workId)
        .map((c) => ({
          id: c.id,
          label: c.label,
          at: c.at,
          spoiler: !!c.spoiler,
          text: c.text,
        })),
      ...mine
        .filter((c) => c.workId === workId)
        .map((c) => ({
          id: c.id,
          label: 'あなた（この端末のみ）',
          at: c.at,
          spoiler: c.spoiler,
          text: c.text,
          mine: c,
        })),
    ];
    const visible = rows.filter((r) => r.at <= progress).sort((a, b) => a.at - b.at);
    // 未読部分に触れるコメントは本文を出さず、開く位置ごとの件数だけ示す
    const byAt = new Map<number, number>();
    for (const r of rows) if (r.at > progress) byAt.set(Math.ceil(r.at / 10) * 10, (byAt.get(Math.ceil(r.at / 10) * 10) ?? 0) + 1);
    const locked = [...byAt.entries()].sort((a, b) => a[0] - b[0]);
    return { visible, locked };
  }, [demo, mine, workId, progress]);

  const post = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    await addMyComment({ workId, text, spoiler, at: progress });
    setText('');
    setSpoiler(false);
  };

  return (
    <Sheet title="読了した人のコメント" onClose={onClose} opener={opener}>
      <div className="comments" data-progress={Math.round(progress)}>
        <p className="demo-note" role="note">
          デモ用にAIで作成したサンプルコメントです。実在の読者の投稿でも、原著者の文章でもありません。
        </p>
        <p className="comments-sub">
          『{title}』 あなたの進み具合 {progress >= 100 ? '読了' : `約${Math.round(progress)}%`}
          。先の展開に触れるコメントは、そこまで読むと開きます。
        </p>
        {demo === undefined && <p className="comments-empty">読み込んでいます</p>}
        {demo !== undefined && visible.length === 0 && locked.length === 0 && <p className="comments-empty">この作品のコメントはまだありません。</p>}
        {visible.length > 0 && (
          <ul className="comment-list">
            {visible.map((r) => {
              const hidden = r.spoiler && !opened.has(r.id);
              return (
                <li key={r.id} className={`comment${r.mine ? ' mine' : ''}`} data-comment={r.id}>
                  <div className="comment-head">
                    <span className="comment-label">{r.label}</span>
                    <span className="comment-at">{r.at >= 100 ? '読了後' : `約${Math.round(r.at)}%まで`}</span>
                    {r.spoiler && <span className="comment-flag">結末に触れる</span>}
                  </div>
                  {hidden ? (
                    <button type="button" className="btn spoiler-open" onClick={() => setOpened(new Set(opened).add(r.id))}>
                      ネタバレを表示
                    </button>
                  ) : (
                    <p className="comment-text">{r.text}</p>
                  )}
                  {r.mine && (
                    <button type="button" className="btn comment-del" onClick={() => removeMyComment(r.mine!.id)} aria-label="自分のコメントを削除">
                      削除
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        {locked.length > 0 && (
          <ul className="comment-locked" aria-label="まだ開かないコメント">
            {locked.map(([at, n]) => (
              <li key={at}>
                {at >= 100 ? '読み終えると開きます' : `ここまで読むと開きます（約${at}%）`}
                <span className="n">{n}件</span>
              </li>
            ))}
          </ul>
        )}
        <form className="comment-form" onSubmit={post}>
          <label htmlFor="my-comment" className="field-label">
            自分のコメント（この端末にだけ保存し、送信しません）
          </label>
          <textarea id="my-comment" value={text} maxLength={400} rows={2} onChange={(e) => setText(e.target.value)} />
          <div className="comment-form-row">
            <label className="check">
              <input type="checkbox" checked={spoiler} onChange={(e) => setSpoiler(e.target.checked)} />
              結末に触れる
            </label>
            <button type="submit" className="btn plain" disabled={!text.trim()}>
              残す
            </button>
          </div>
        </form>
      </div>
    </Sheet>
  );
}
