import { useEffect, useState } from 'react';
import { PageShell } from './PageShell';
import { WorkRow } from './WorkRow';
import { ApiError, loadUser, loginUrl, setFollow, useMe, type UserPage as UserData } from '../../lib/api';
import { hideUser, useHidden } from '../../lib/hidden';
import type { PostSummary } from '../../shared/post';

/** /users/:handle: 書き手のページ。プロフィール・作品・フォロー・表示しない */
export function UserPage({
  handle,
  onBack,
  onNavigate,
  onOpen,
  onTitle,
  onFollowChange,
  onToast,
}: {
  handle: string;
  onBack: () => void;
  onNavigate: (p: string) => void;
  onOpen: (posts: PostSummary[], id: string) => void;
  onTitle: (t: string | null) => void;
  onFollowChange: () => void;
  onToast: (m: string) => void;
}) {
  const me = useMe();
  const [data, setData] = useState<UserData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const h = useHidden();
  const muted = h.users.includes(handle);

  useEffect(() => {
    let alive = true;
    onTitle(null);
    loadUser(handle)
      .then((d) => {
        if (!alive) return;
        setData(d);
        onTitle(`${d.user.name}（@${d.user.handle}）`);
      })
      .catch((e: unknown) => {
        if (!alive) return;
        setErr(e instanceof ApiError && e.status === 404 ? 'notfound' : e instanceof ApiError ? e.message : '読み込めませんでした');
        onTitle(e instanceof ApiError && e.status === 404 ? '見つかりません' : null);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [handle, me.user?.handle]);

  if (err) {
    return (
      <PageShell title={err === 'notfound' ? 'ユーザーが見つかりませんでした' : '読み込めませんでした'} onBack={onBack}>
        <p>{err === 'notfound' ? 'URLが正しいか確認してください。退会したか、利用を停止している可能性があります。' : err}</p>
      </PageShell>
    );
  }
  if (!data) {
    return (
      <PageShell title="　" onBack={onBack}>
        <p role="status">読み込んでいます</p>
      </PageShell>
    );
  }
  const u = data.user;
  const toggleFollow = async () => {
    setBusy(true);
    try {
      const r = await setFollow(u.handle, !data.followed);
      setData({ ...data, followed: r.following, user: { ...u, followers: u.followers + (r.following ? 1 : -1) } });
      onFollowChange();
      onToast(r.following ? `${u.name}さんをフォローしました` : 'フォローを外しました');
    } catch (e) {
      onToast(e instanceof ApiError ? e.message : '操作できませんでした');
    } finally {
      setBusy(false);
    }
  };
  const visible = muted ? [] : data.posts;

  return (
    <PageShell
      title={u.name}
      onBack={onBack}
      side={
        <span className="avatar mono" style={{ width: 72, height: 72, fontSize: 34 }} aria-hidden="true">
          {[...u.name.trim()][0] ?? ''}
        </span>
      }
      sub={
        <div className="pg-author-meta">
          <span className="pg-kana">@{u.handle}</span>
          <span className="pg-stat-row">
            作品 {data.posts.length}　フォロワー {u.followers}　フォロー中 {u.following}
          </span>
        </div>
      }
    >
      {u.bio && <p className="pg-bio">{u.bio}</p>}
      <div className="pg-actions">
        {data.me ? (
          <>
            <button type="button" className="btn pg-btn pg-primary" onClick={() => onNavigate('/write')}>
              作品を書く
            </button>
            <button type="button" className="btn pg-btn" onClick={() => onNavigate('/me')}>
              プロフィールを編集
            </button>
          </>
        ) : me.user ? (
          <button type="button" className={`btn pg-btn${data.followed ? '' : ' pg-primary'}`} aria-pressed={data.followed} disabled={busy} onClick={toggleFollow}>
            {data.followed ? 'フォロー中' : 'フォローする'}
          </button>
        ) : me.google ? (
          <a className="btn pg-btn pg-primary" href={loginUrl(location.pathname)}>
            ログインしてフォロー
          </a>
        ) : null}
        {!data.me && (
          <button
            type="button"
            className="btn pg-btn"
            aria-pressed={muted}
            onClick={() => {
              hideUser(u.handle, !muted);
              onToast(muted ? `${u.name}さんの作品を表示します` : `${u.name}さんの作品を表示しないようにしました`);
            }}
          >
            {muted ? '作品を表示する' : '作品を表示しない'}
          </button>
        )}
      </div>
      <h2 className="pg-h2">作品</h2>
      {muted ? (
        <p className="pg-empty">この書き手の作品を表示しない設定にしています（この端末だけの設定です）。</p>
      ) : visible.length === 0 ? (
        <p className="pg-empty">まだ公開中の作品はありません。</p>
      ) : (
        <ul className="pg-rows">
          {visible.map((p) => (
            <WorkRow key={p.id} w={p} onOpen={(id) => onOpen(data.posts, id)} showAuthor={false} status={p.post.kind} />
          ))}
        </ul>
      )}
      <p className="pg-note pg-foot-note">投稿作品の著作権は、それぞれの書き手にあります。</p>
    </PageShell>
  );
}
