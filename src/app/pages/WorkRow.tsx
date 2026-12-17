import type { Author } from './types';
import { Avatar } from './Avatar';
import { minutesLabel, type PageWork } from './lib';

/** 作品の1行: 題名・著者（肖像小）・約○分・冒頭1〜2行。出典の事実だけを出す */
export function WorkRow({ w, author, onOpen, showAuthor = true, status }: { w: PageWork; author?: Author; onOpen: (id: string) => void; showAuthor?: boolean; status?: string | null }) {
  return (
    <li className="pg-row">
      <a
        href={`/read/${w.id}`}
        onClick={(e) => {
          if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
          e.preventDefault();
          onOpen(w.id);
        }}
      >
        <span className="pg-row-title">{w.title}</span>
        <span className="pg-row-meta">
          {showAuthor && (
            <>
              <Avatar name={w.author} author={author} size={22} />
              <span>{w.author}</span>
              <span className="dot" aria-hidden="true">
                ・
              </span>
            </>
          )}
          <span>{minutesLabel(w.minutes)}</span>
          {w.published && (
            <>
              <span className="dot" aria-hidden="true">
                ・
              </span>
              <span>{w.published}年</span>
            </>
          )}
          {status && <span className="pg-row-status">{status}</span>}
        </span>
        <span className="pg-row-head">{w.head.slice(0, 80)}</span>
      </a>
    </li>
  );
}
