import { memo, type CSSProperties } from 'react';
import type { Block, Inline } from '../shared/types';

/**
 * 発見画面と読書画面で共通の本文コンポーネント。
 * 段落は data-pid を持ち、文字位置の基準になる。
 */
function InlineView({ i }: { i: Inline }) {
  if (i.k === 't') return <>{i.s}</>;
  if (i.k === 'r')
    return (
      <ruby>
        {i.b}
        <rt>{i.rt}</rt>
      </ruby>
    );
  return <em className={`em-${i.mark}`}>{i.s}</em>;
}

export interface BodyProps {
  blocks: Block[];
  /** この段落より後ろを支援技術から隠す（発見画面の切り出し用） */
  hiddenAfter?: string | null;
  /** この段落より後ろに出現アニメーションを付ける（続きを読む直後） */
  revealAfter?: string | null;
}

export const Body = memo(function Body({ blocks, hiddenAfter, revealAfter }: BodyProps) {
  let afterHidden = false;
  let afterReveal = false;
  return (
    <div className="text">
      {blocks.map((b, n) => {
        const hide = afterHidden;
        const reveal = afterReveal;
        if (b.k !== 'gap') {
          if (hiddenAfter && b.id === hiddenAfter) afterHidden = true;
          if (revealAfter && b.id === revealAfter) afterReveal = true;
        }
        const common = {
          'aria-hidden': hide ? (true as const) : undefined,
          className: reveal ? 'reveal-after' : undefined,
        };
        if (b.k === 'gap') return <div key={`g${n}`} className={`gap${reveal ? ' reveal-after' : ''}`} style={{ '--n': b.n } as CSSProperties} aria-hidden="true" />;
        if (b.k === 'h')
          return (
            <h2 key={b.id} id={b.id} data-pid={b.id} {...common}>
              {b.text}
            </h2>
          );
        const style: CSSProperties | undefined =
          b.indent || b.end !== undefined ? { paddingInlineStart: b.indent ? `${b.indent}em` : undefined, paddingInlineEnd: b.end ? `${b.end}em` : undefined } : undefined;
        return (
          <p key={b.id} data-pid={b.id} {...common} className={[common.className, b.end !== undefined ? 'end' : ''].filter(Boolean).join(' ') || undefined} style={style}>
            {b.c.map((i, k) => (
              <InlineView key={k} i={i} />
            ))}
          </p>
        );
      })}
    </div>
  );
});

export function WorkHead({ title, author, minutes, headingId }: { title: string; author: string; minutes: number; headingId?: string }) {
  return (
    <header className="work-head">
      <h1 className="work-title" id={headingId}>
        {title}
      </h1>
      <p className="work-meta">
        {author}
        <span className="dot" aria-hidden="true">
          ·
        </span>
        <span>約{minutes}分</span>
      </p>
    </header>
  );
}
