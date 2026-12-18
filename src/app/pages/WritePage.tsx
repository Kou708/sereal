import { useEffect, useMemo, useRef, useState } from 'react';
import { PageShell } from './PageShell';
import { Body } from '../Body';
import { api, ApiError, loadPost, loginUrl, useMe } from '../../lib/api';
import { AI_USE_LABEL, kindOf, LIMITS, postBlocks, postChars, SHORT_SHORT_MAX, type AiUse, type PostSummary } from '../../shared/post';

const DRAFT_KEY = (id: string | null) => `sereal:draft:${id ?? 'new'}`;

interface Draft {
  title: string;
  body: string;
  aiUse: AiUse | '';
}

function readDraft(id: string | null): Draft | null {
  try {
    const d = JSON.parse(localStorage.getItem(DRAFT_KEY(id)) ?? 'null');
    if (d && typeof d.title === 'string' && typeof d.body === 'string') return { title: d.title, body: d.body, aiUse: d.aiUse ?? '' };
  } catch {
    /* 無ければ新規 */
  }
  return null;
}

/** /write と /write/:id: 作品を書く・直す。下書きはこの端末に自動保存する */
export function WritePage({ id, onBack, onNavigate, onPublished }: { id: string | null; onBack: () => void; onNavigate: (p: string) => void; onPublished: (p: PostSummary) => void }) {
  const me = useMe();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [aiUse, setAiUse] = useState<AiUse | ''>('');
  const [rights, setRights] = useState(false);
  const [preview, setPreview] = useState(false);
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [loaded, setLoaded] = useState(id === null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const dirty = useRef(false);

  // 新規は下書きを戻す。直すときは保存済みの本文を読む（端末の下書きがあればそちらを優先）
  useEffect(() => {
    const d = readDraft(id);
    if (id === null) {
      if (d) {
        setTitle(d.title);
        setBody(d.body);
        setAiUse(d.aiUse);
        setRestored(!!(d.title || d.body));
      }
      return;
    }
    let alive = true;
    loadPost(id)
      .then((p) => {
        if (!alive) return;
        if (!p.mine || p.body === undefined) return setLoadErr('この作品は直せません');
        setTitle(d?.title ?? p.summary.title);
        setBody(d?.body ?? p.body);
        setAiUse(d?.aiUse || p.summary.post.aiUse);
        setRestored(!!d);
        setLoaded(true);
      })
      .catch((e: unknown) => alive && setLoadErr(e instanceof ApiError ? e.message : '読み込めませんでした'));
    return () => {
      alive = false;
    };
  }, [id]);

  useEffect(() => {
    if (!loaded || !dirty.current) return;
    const t = window.setTimeout(() => {
      try {
        localStorage.setItem(DRAFT_KEY(id), JSON.stringify({ title, body, aiUse }));
      } catch {
        /* 保存できなくても書き続けられる */
      }
    }, 400);
    return () => window.clearTimeout(t);
  }, [id, title, body, aiUse, loaded]);

  const chars = useMemo(() => postChars(body), [body]);
  const blocks = useMemo(() => (preview ? postBlocks(body) : []), [preview, body]);
  const over = chars > LIMITS.body;
  const edit = <T,>(f: (v: T) => void) => (v: T) => {
    dirty.current = true;
    f(v);
  };

  if (!me.loaded) {
    return (
      <PageShell title={id ? '作品を直す' : '作品を書く'} onBack={onBack}>
        <p role="status">読み込んでいます</p>
      </PageShell>
    );
  }
  if (!me.user) {
    return (
      <PageShell title="作品を書く" onBack={onBack}>
        <p>作品を投稿するには、ログインと招待コードが必要です（現在は招待制です）。</p>
        <div className="pg-actions">
          {me.google ? (
            <a className="btn pg-btn pg-primary" href={loginUrl(location.pathname)}>
              Googleでログイン
            </a>
          ) : (
            <button type="button" className="btn pg-btn" onClick={() => onNavigate('/me')}>
              アカウントについて
            </button>
          )}
        </div>
      </PageShell>
    );
  }
  if (loadErr) {
    return (
      <PageShell title="作品を直す" onBack={onBack}>
        <p role="alert">{loadErr}</p>
      </PageShell>
    );
  }
  if (!loaded) {
    return (
      <PageShell title="作品を直す" onBack={onBack}>
        <p role="status">読み込んでいます</p>
      </PageShell>
    );
  }

  const submit = async () => {
    setErrs({});
    setBusy(true);
    try {
      const r = await api<{ id: string }>(id ? `/api/posts/${id}` : '/api/posts', { method: id ? 'PUT' : 'POST', json: { title, body, aiUse, rightsConfirmed: rights } });
      try {
        localStorage.removeItem(DRAFT_KEY(id));
      } catch {
        /* 下書きが残っても害はない */
      }
      const p = await loadPost(r.id);
      onPublished(p.summary);
    } catch (e) {
      const out: Record<string, string> = {};
      if (e instanceof ApiError) {
        for (const x of e.errors) out[x.field] ??= x.message;
        if (!e.errors.length) out._ = e.message;
      } else out._ = '送信できませんでした';
      setErrs(out);
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell title={id ? '作品を直す' : '作品を書く'} onBack={onBack} wide>
      {restored && <p className="pg-note">この端末に保存していた下書きを戻しました。</p>}
      <div className="form write">
        <label className="field">
          <span>題名（{LIMITS.title}字まで）</span>
          <input className="write-title" value={title} maxLength={LIMITS.title * 2} onChange={(e) => edit(setTitle)(e.target.value)} aria-invalid={!!errs.title} aria-describedby="e-title" />
          {errs.title && (
            <span className="field-error" id="e-title" role="alert">
              {errs.title}
            </span>
          )}
        </label>
        <div className="write-tabs tabs" role="tablist" aria-label="本文">
          <button type="button" role="tab" className="btn" aria-selected={!preview} onClick={() => setPreview(false)}>
            書く
          </button>
          <button type="button" role="tab" className="btn" aria-selected={preview} onClick={() => setPreview(true)}>
            読む（プレビュー）
          </button>
        </div>
        {preview ? (
          <div className="write-preview page" aria-label="プレビュー">
            <h2 className="work-title">{title || '（題名）'}</h2>
            {blocks.length ? <Body blocks={blocks} /> : <p className="pg-empty">本文がありません。</p>}
          </div>
        ) : (
          <label className="field">
            <span className="sr-only">本文</span>
            <textarea className="write-body" value={body} onChange={(e) => edit(setBody)(e.target.value)} aria-invalid={!!errs.body} aria-describedby="e-body write-help" placeholder="本文" />
          </label>
        )}
        <p className={`write-count${over ? ' over' : ''}`} aria-live="polite">
          {chars.toLocaleString('ja-JP')}字 · {kindOf(chars)}
          <span className="write-count-sub">（掌編は{SHORT_SHORT_MAX.toLocaleString('ja-JP')}字まで、全体で{LIMITS.body.toLocaleString('ja-JP')}字まで）</span>
        </p>
        {errs.body && (
          <span className="field-error" id="e-body" role="alert">
            {errs.body}
          </span>
        )}
        <p className="pg-note" id="write-help">
          1行が1段落になり、空行は行アキになります。ルビは ｜漢字《かんじ》 のように書けます。下書きはこの端末に自動で保存されます。
        </p>

        <fieldset className="choice" aria-describedby="e-ai">
          <legend>AIの使用（作品に表示されます）</legend>
          {(Object.keys(AI_USE_LABEL) as AiUse[]).map((k) => (
            <label key={k} className="radio">
              <input type="radio" name="ai" value={k} checked={aiUse === k} onChange={() => edit(setAiUse)(k)} />
              <span>{AI_USE_LABEL[k]}</span>
            </label>
          ))}
          {errs.aiUse && (
            <span className="field-error" id="e-ai" role="alert">
              {errs.aiUse}
            </span>
          )}
        </fieldset>

        <label className="check">
          <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} aria-invalid={!!errs.rights} aria-describedby="e-rights" />
          <span>自分で書いた作品で、他人の文章・歌詞などを無断で使っていません。公開すると、利用規約に沿ってSEREALに表示されることに同意します。</span>
        </label>
        {errs.rights && (
          <span className="field-error" id="e-rights" role="alert">
            {errs.rights}
          </span>
        )}
        {errs._ && (
          <p className="field-error" role="alert">
            {errs._}
          </p>
        )}
        <div className="pg-actions">
          <button type="button" className="btn pg-btn pg-primary" disabled={busy || over} onClick={submit}>
            {busy ? '送信中' : id ? '直して公開する' : '公開する'}
          </button>
        </div>
        <p className="pg-note">
          著作権はあなたに残ります。公開した作品は、ほかの利用者のタイムラインや書き手のページに表示されます。<a href="/terms">利用規約</a>
        </p>
      </div>
    </PageShell>
  );
}
