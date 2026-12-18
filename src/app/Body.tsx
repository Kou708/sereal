import { memo, useEffect, useState, type CSSProperties, type ReactNode } from 'react';
import { loadAuthors } from '../lib/data';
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
          b.indent || b.end !== undefined
            ? {
                paddingInlineStart: b.indent ? `${b.indent}em` : undefined,
                paddingInlineEnd: b.end ? `${b.end}em` : undefined,
              }
            : undefined;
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

/** 作品の契約拡張（A が追加する authorId / published）。型が入るまでは構造的に扱う */
export type WorkLike = {
  title: string;
  author: string;
  minutes: number;
  authorId?: string;
  published?: string;
  post?: { kind: string; aiUse: string };
};

/** 作家データの必要部分（契約の Author と同じ構造） */
export interface AuthorLite {
  id: string;
  name: string;
  portrait: { src: string } | null;
}

const normName = (s: string) => s.normalize('NFKC').replace(/[\s\u3000]/g, '');

let authorsCache: Map<string, AuthorLite> | null = null;
let authorsReq: Promise<Map<string, AuthorLite>> | null = null;
/** 作家データ（id と名前の両方で引ける）。取得できなければ空（モノグラムで表示） */
function loadAuthorMap(): Promise<Map<string, AuthorLite>> {
  if (!authorsReq) {
    authorsReq = loadAuthors()
      .then((ix) => {
        const m = new Map<string, AuthorLite>();
        for (const a of (ix?.authors ?? []) as AuthorLite[]) {
          m.set(a.id, a);
          m.set('name:' + normName(a.name), a);
        }
        if (ix) authorsCache = m;
        else authorsReq = null;
        return m;
      })
      .catch(() => {
        authorsReq = null;
        return new Map<string, AuthorLite>();
      });
  }
  return authorsReq;
}

export function useAuthors(): Map<string, AuthorLite> | null {
  const [m, setM] = useState(authorsCache);
  useEffect(() => {
    if (authorsCache) return;
    let alive = true;
    // 初回表示を妨げないよう、本文の描画後に取りにいく
    const t = window.setTimeout(() => loadAuthorMap().then((x) => alive && setM(x)), 0);
    return () => {
      alive = false;
      window.clearTimeout(t);
    };
  }, []);
  return m;
}

export function authorFor(w: WorkLike, m: Map<string, AuthorLite> | null): AuthorLite | null {
  // 投稿作品の書き手は収録作家と結び付けない（同名でも肖像を出さない）
  if (!m || w.authorId?.startsWith('user:')) return null;
  return (w.authorId ? m.get(w.authorId) : undefined) ?? m.get('name:' + normName(w.author)) ?? null;
}

/** 著者の小さな円形肖像。写真が無い・読めないときは墨色の細線円に明朝1字 */
export function AuthorMark({ name, portrait, size = 30 }: { name: string; portrait: { src: string } | null; size?: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  if (portrait && failed !== portrait.src) {
    const at2x = portrait.src.replace(/\.webp$/, '@2x.webp');
    return (
      <span className="mark" style={{ width: size, height: size }} aria-hidden="true">
        <img src={portrait.src} srcSet={`${portrait.src} 1x, ${at2x} 2x`} width={size} height={size} alt="" decoding="async" onError={() => setFailed(portrait.src)} />
      </span>
    );
  }
  return (
    <span className="mark mono" style={{ width: size, height: size, fontSize: Math.round(size * 0.47) }} aria-hidden="true">
      {[...name.trim()][0] ?? ''}
    </span>
  );
}

/**
 * 題名と著者行（ファーストビュー案A）。著者行は [肖像] 著者名 · 初出年 · 約○分。
 * 肖像と著者名は作家ページへのリンク（作家IDが分かるときだけ）。
 */
export const WorkHead = memo(function WorkHead({ work, headingId, authors, focusable = true, menu }: { work: WorkLike; headingId?: string; authors: Map<string, AuthorLite> | null; focusable?: boolean; menu?: ReactNode }) {
  const a = authorFor(work, authors);
  const id = work.authorId ?? a?.id;
  const href = id ? (id.startsWith('user:') ? `/users/${encodeURIComponent(id.slice(5))}` : `/authors/${encodeURIComponent(id)}`) : null;
  const link = (children: ReactNode, cls: string) =>
    href ? (
      <a className={cls} href={href} tabIndex={focusable ? undefined : -1}>
        {children}
      </a>
    ) : (
      <span className={cls}>{children}</span>
    );
  const rest = (
    <>
      {work.post && (
        <>
          <span className="dot" aria-hidden="true">
            ·
          </span>
          <span className="post-kind">{work.post.kind}</span>
        </>
      )}
      {work.published && (
        <>
          <span className="dot" aria-hidden="true">
            ·
          </span>
          <span>{work.published}年</span>
        </>
      )}
      <span className="dot" aria-hidden="true">
        ·
      </span>
      <span>約{work.minutes}分</span>
    </>
  );
  return (
    <header className="work-head">
      <h1 className="work-title" id={headingId}>
        {work.title}
      </h1>
      <p className="work-meta">
        {link(
          <>
            <AuthorMark name={work.author} portrait={a?.portrait ?? null} size={28} />
            <span className="by-name">{work.author}</span>
          </>,
          'by',
        )}
        {rest}
        {menu}
      </p>
      {work.post && work.post.aiUse !== 'none' && <p className="ai-note">{work.post.aiUse === 'generated' ? 'AIが生成した文章を含みます（投稿者の申告）' : 'AIを補助的に使用（投稿者の申告）'}</p>}
    </header>
  );
});
