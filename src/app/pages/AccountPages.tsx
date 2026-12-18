import { useEffect, useState } from 'react';
import { PageShell } from './PageShell';
import { WorkRow } from './WorkRow';
import { api, ApiError, loadMyPosts, loginUrl, logout, refreshMe, STATUS_LABEL, updateMe, useMe, type Me, type MyPost } from '../../lib/api';
import { HANDLE_RE, LIMITS, type PostSummary } from '../../shared/post';
import { IconPen } from '../Icons';

const LOGIN_MESSAGE: Record<string, string> = {
  failed: 'ログインできませんでした。もう一度お試しください。',
  unavailable: 'ログイン機能は準備中です。',
  suspended: 'このアカウントは利用を停止しています。',
};

type FieldErrors = Record<string, string>;
const errorsOf = (e: unknown): FieldErrors => {
  if (!(e instanceof ApiError)) return { _: '送信できませんでした' };
  const out: FieldErrors = {};
  for (const x of e.errors) out[x.field] ??= x.message;
  if (!e.errors.length) out._ = e.message;
  return out;
};

function FieldError({ id, msg }: { id: string; msg?: string }) {
  return msg ? (
    <span className="field-error" id={id} role="alert">
      {msg}
    </span>
  ) : null;
}

/** /me: ログイン・プロフィール・自分の作品・ログアウト・退会 */
export function AccountPage({ onBack, onNavigate, onOpen, onToast }: { onBack: () => void; onNavigate: (p: string) => void; onOpen: (posts: PostSummary[], id: string) => void; onToast: (m: string) => void }) {
  const me = useMe();
  const loginState = new URLSearchParams(location.search).get('login');
  if (!me.loaded) {
    return (
      <PageShell title="アカウント" onBack={onBack}>
        <p role="status">読み込んでいます</p>
      </PageShell>
    );
  }
  if (!me.user) {
    return (
      <PageShell title="アカウント" onBack={onBack}>
        {loginState && LOGIN_MESSAGE[loginState] && (
          <p className="pg-alert" role="alert">
            {LOGIN_MESSAGE[loginState]}
          </p>
        )}
        <p>SEREALでは、近代文学の名作と、利用者が書いた掌編・短編を、同じように最初の一行から読めます。</p>
        <p>読む・保存する・通報するのにアカウントは要りません。作品の投稿と書き手のフォローには、ログインと招待コードが必要です（現在は招待制で受け付けています）。</p>
        {me.signup ? (
          <div className="pg-actions">
            <button type="button" className="btn pg-btn pg-primary" onClick={() => onNavigate('/welcome')}>
              アカウントの作成を続ける
            </button>
          </div>
        ) : me.google ? (
          <div className="pg-actions">
            <a className="btn pg-btn pg-primary" href={loginUrl('/me')}>
              Googleでログイン
            </a>
          </div>
        ) : (
          <p className="pg-note">{me.offline ? '通信できないため、ログインの状態を確認できません。' : 'ログイン機能は準備中です（運営者情報などが確定してから公開します）。'}</p>
        )}
        <h2 className="pg-h2">ログインで扱う情報</h2>
        <ul className="pg-list">
          <li>Googleから受け取るのは、アカウントを区別するための識別子だけです。メールアドレス・氏名・写真は受け取りません。</li>
          <li>表示名・ユーザー名・自己紹介・投稿した作品・フォローは、ほかの利用者に公開されます（フォローは人数だけを表示します）。</li>
          <li>
            詳しくは<a href="/privacy">プライバシーポリシー</a>と<a href="/terms">利用規約</a>をご覧ください。
          </li>
        </ul>
      </PageShell>
    );
  }
  return <SignedIn me={me.user} onBack={onBack} onNavigate={onNavigate} onOpen={onOpen} onToast={onToast} />;
}

function SignedIn({ me, onBack, onNavigate, onOpen, onToast }: { me: Me; onBack: () => void; onNavigate: (p: string) => void; onOpen: (posts: PostSummary[], id: string) => void; onToast: (m: string) => void }) {
  const [posts, setPosts] = useState<MyPost[] | null>(null);
  const [loadErr, setLoadErr] = useState(false);
  const [name, setName] = useState(me.name);
  const [bio, setBio] = useState(me.bio);
  const [errs, setErrs] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let alive = true;
    loadMyPosts()
      .then((r) => alive && setPosts(r.posts))
      .catch(() => alive && setLoadErr(true));
    return () => {
      alive = false;
    };
  }, []);

  const save = async () => {
    setBusy(true);
    setErrs({});
    try {
      const r = await api<{ user: Me }>('/api/me', { method: 'PATCH', json: { name, bio } });
      updateMe(r.user);
      onToast('プロフィールを保存しました');
    } catch (e) {
      setErrs(errorsOf(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (p: MyPost) => {
    if (!window.confirm(`「${p.title}」を削除します。元に戻せません。`)) return;
    try {
      await api(`/api/posts/${p.id}`, { method: 'DELETE', json: {} });
      setPosts((ps) => (ps ?? []).filter((x) => x.id !== p.id));
      onToast('作品を削除しました');
    } catch (e) {
      onToast(e instanceof ApiError ? e.message : '削除できませんでした');
    }
  };

  const leave = async () => {
    setBusy(true);
    try {
      await api('/api/me', { method: 'DELETE', json: {} });
      updateMe(null);
      onToast('退会しました。アカウントと作品を削除しました');
      onNavigate('/');
    } catch (e) {
      onToast(e instanceof ApiError ? e.message : '退会できませんでした');
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell title="アカウント" onBack={onBack} sub={<p className="pg-kana">{me.name}（@{me.handle}）</p>}>
      <div className="pg-actions">
        <button type="button" className="btn pg-btn pg-primary" onClick={() => onNavigate('/write')}>
          <IconPen />
          作品を書く
        </button>
        <a className="btn pg-btn" href={`/users/${encodeURIComponent(me.handle)}`}>
          自分のページ
        </a>
      </div>

      <h2 className="pg-h2">自分の作品</h2>
      {loadErr ? (
        <p className="pg-empty">読み込めませんでした。</p>
      ) : posts === null ? (
        <p role="status">読み込んでいます</p>
      ) : posts.length === 0 ? (
        <p className="pg-empty">まだ作品はありません。</p>
      ) : (
        <ul className="pg-rows">
          {posts.map((p) => (
            <li key={p.id} className="pg-mine">
              <ul className="pg-rows-inner">
                <WorkRow w={p} onOpen={(id) => (p.status === 'published' ? onOpen(posts, id) : onNavigate(`/write/${id}`))} showAuthor={false} status={`${p.post.kind}・${STATUS_LABEL[p.status]}`} />
              </ul>
              <div className="pg-mine-actions">
                {p.status !== 'removed' && (
                  <a className="btn pg-btn" href={`/write/${p.id}`}>
                    直す
                  </a>
                )}
                <button type="button" className="btn pg-btn" onClick={() => remove(p)}>
                  削除
                </button>
              </div>
              {p.status !== 'published' && p.statusReason && <p className="pg-note">{p.statusReason}</p>}
            </li>
          ))}
        </ul>
      )}

      <h2 className="pg-h2">プロフィール</h2>
      <div className="form">
        <label className="field">
          <span>表示名（{LIMITS.name}字まで）</span>
          <input value={name} maxLength={LIMITS.name * 2} onChange={(e) => setName(e.target.value)} aria-invalid={!!errs.name} aria-describedby="e-name" />
          <FieldError id="e-name" msg={errs.name} />
        </label>
        <label className="field">
          <span>自己紹介（{LIMITS.bio}字まで・任意）</span>
          <textarea value={bio} rows={3} onChange={(e) => setBio(e.target.value)} aria-invalid={!!errs.bio} aria-describedby="e-bio" />
          <FieldError id="e-bio" msg={errs.bio} />
        </label>
        <p className="pg-note">表示名と自己紹介は公開されます。本名・住所・連絡先などは書かないでください。</p>
        {errs._ && (
          <p className="field-error" role="alert">
            {errs._}
          </p>
        )}
        <div className="pg-actions">
          <button type="button" className="btn pg-btn pg-primary" disabled={busy} onClick={save}>
            保存
          </button>
        </div>
      </div>

      <h2 className="pg-h2">ログインと退会</h2>
      <div className="pg-actions">
        <button
          type="button"
          className="btn pg-btn"
          onClick={async () => {
            await logout().catch(() => undefined);
            await refreshMe();
            onToast('ログアウトしました');
          }}
        >
          ログアウト
        </button>
        <button type="button" className="btn pg-btn pg-danger" onClick={() => setConfirmDelete(true)}>
          退会する
        </button>
      </div>
      {confirmDelete && (
        <div className="pg-confirm" role="alertdialog" aria-labelledby="leave-h">
          <p id="leave-h">退会すると、アカウント・投稿したすべての作品・フォローが削除されます。元に戻せません。</p>
          <div className="pg-actions">
            <button type="button" className="btn pg-btn pg-danger" disabled={busy} onClick={leave}>
              退会してすべて削除する
            </button>
            <button type="button" className="btn pg-btn" onClick={() => setConfirmDelete(false)}>
              やめる
            </button>
          </div>
        </div>
      )}
    </PageShell>
  );
}

/** /welcome: Google 認証のあと、招待コード・ユーザー名・表示名を入れてアカウントを作る */
export function WelcomePage({ onBack, onNavigate, onDone }: { onBack: () => void; onNavigate: (p: string) => void; onDone: (ret: string) => void }) {
  const me = useMe();
  const [invite, setInvite] = useState('');
  const [handle, setHandle] = useState('');
  const [name, setName] = useState('');
  const [agree, setAgree] = useState(false);
  const [errs, setErrs] = useState<FieldErrors>({});
  const [busy, setBusy] = useState(false);
  const ret = (() => {
    const r = new URLSearchParams(location.search).get('return') ?? '/';
    return r.startsWith('/') && !r.startsWith('//') ? r : '/';
  })();

  if (me.loaded && me.user) {
    return (
      <PageShell title="アカウントの作成" onBack={onBack}>
        <p>すでにログインしています。</p>
        <div className="pg-actions">
          <button type="button" className="btn pg-btn" onClick={() => onNavigate('/me')}>
            アカウントへ
          </button>
        </div>
      </PageShell>
    );
  }
  if (me.loaded && !me.signup) {
    return (
      <PageShell title="アカウントの作成" onBack={onBack}>
        <p>先にGoogleでログインしてください。ログインから30分を過ぎた場合も、もう一度ログインが必要です。</p>
        <div className="pg-actions">
          {me.google ? (
            <a className="btn pg-btn pg-primary" href={loginUrl('/me')}>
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

  const submit = async () => {
    const local: FieldErrors = {};
    if (!invite.trim()) local.invite = '招待コードを入力してください';
    if (!HANDLE_RE.test(handle.trim().toLowerCase())) local.handle = 'ユーザー名は半角英小文字・数字・_ の3〜20字です';
    if (!name.trim()) local.name = '表示名を入力してください';
    if (!agree) local.agree = '利用規約とプライバシーポリシーへの同意が必要です';
    setErrs(local);
    if (Object.keys(local).length) return;
    setBusy(true);
    try {
      const r = await api<{ user: Me }>('/api/signup', { json: { invite, handle: handle.trim().toLowerCase(), name, agree } });
      updateMe(r.user);
      onDone(ret === '/welcome' ? '/me' : ret === '/' ? '/me' : ret);
    } catch (e) {
      setErrs(errorsOf(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <PageShell title="アカウントの作成" onBack={onBack}>
      <p>Googleでのログインが済みました。招待コードと、公開するユーザー名・表示名を決めてください。</p>
      <div className="form">
        <label className="field">
          <span>招待コード</span>
          <input value={invite} autoComplete="off" autoCapitalize="characters" spellCheck={false} onChange={(e) => setInvite(e.target.value)} aria-invalid={!!errs.invite} aria-describedby="e-invite" />
          <FieldError id="e-invite" msg={errs.invite} />
        </label>
        <label className="field">
          <span>ユーザー名（半角英小文字・数字・_ の3〜20字。あとから変えられません）</span>
          <span className="field-prefix">
            <span aria-hidden="true">@</span>
            <input value={handle} autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={20} onChange={(e) => setHandle(e.target.value)} aria-invalid={!!errs.handle} aria-describedby="e-handle" />
          </span>
          <FieldError id="e-handle" msg={errs.handle} />
        </label>
        <label className="field">
          <span>表示名（{LIMITS.name}字まで。あとから変えられます）</span>
          <input value={name} maxLength={LIMITS.name * 2} onChange={(e) => setName(e.target.value)} aria-invalid={!!errs.name} aria-describedby="e-name" />
          <FieldError id="e-name" msg={errs.name} />
        </label>
        <p className="pg-note">ユーザー名と表示名は公開されます。本名や連絡先は使わないでください。</p>
        <label className="check">
          <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} aria-invalid={!!errs.agree} aria-describedby="e-agree" />
          <span>
            <a href="/terms">利用規約</a>と<a href="/privacy">プライバシーポリシー</a>を読み、同意します
          </span>
        </label>
        <FieldError id="e-agree" msg={errs.agree} />
        {errs._ && (
          <p className="field-error" role="alert">
            {errs._}
          </p>
        )}
        <div className="pg-actions">
          <button type="button" className="btn pg-btn pg-primary" disabled={busy} onClick={submit}>
            {busy ? '作成中' : 'アカウントを作成'}
          </button>
        </div>
      </div>
    </PageShell>
  );
}
