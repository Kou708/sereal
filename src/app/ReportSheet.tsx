import { useState } from 'react';
import { Sheet } from './Sheet';
import { REPORT_REASONS, LIMITS, type ReportReason } from '../shared/post';
import { api, ApiError } from '../lib/api';
import { hidePost, hideUser, useHidden } from '../lib/hidden';

export interface ReportTarget {
  id: string;
  title: string;
  handle: string;
  name: string;
}

/** 投稿作品の通報と「表示しない」。通報はログインなしでもできる（個人を特定する情報は送らない） */
export function ReportSheet({ target, onClose, opener, onToast }: { target: ReportTarget; onClose: () => void; opener: HTMLElement | null; onToast: (m: string) => void }) {
  const [reason, setReason] = useState<ReportReason | ''>('');
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const h = useHidden();
  const postHidden = h.posts.includes(target.id);
  const userHidden = h.users.includes(target.handle);

  const send = async () => {
    if (!reason) return setErr('通報の理由を選んでください');
    setBusy(true);
    setErr(null);
    try {
      await api(`/api/posts/${target.id}/report`, { json: { reason, detail } });
      setSent(true);
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : '送信できませんでした');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="この作品について" onClose={onClose} opener={opener}>
      <p className="notice">
        「{target.title}」{target.name}（@{target.handle}）
      </p>
      <div className="report-hide">
        <button
          type="button"
          className="btn plain"
          aria-pressed={postHidden}
          onClick={() => {
            hidePost(target.id, !postHidden);
            onToast(postHidden ? 'この作品を表示します' : 'この作品を表示しないようにしました');
          }}
        >
          {postHidden ? 'この作品を表示する' : 'この作品を表示しない'}
        </button>
        <button
          type="button"
          className="btn plain"
          aria-pressed={userHidden}
          onClick={() => {
            hideUser(target.handle, !userHidden);
            onToast(userHidden ? `${target.name}さんの作品を表示します` : `${target.name}さんの作品を表示しないようにしました`);
          }}
        >
          {userHidden ? `${target.name}さんの作品を表示する` : `${target.name}さんの作品を表示しない`}
        </button>
        <p className="report-note">表示しない設定はこの端末だけに保存され、相手には通知されません。</p>
      </div>
      {sent ? (
        <p className="report-done" role="status">
          通報を受け付けました。内容を確認し、必要に応じて公開を停止します。
        </p>
      ) : (
        <fieldset className="report-form">
          <legend>運営に通報する</legend>
          {(Object.keys(REPORT_REASONS) as ReportReason[]).map((k) => (
            <label key={k} className="radio">
              <input type="radio" name="reason" value={k} checked={reason === k} onChange={() => setReason(k)} />
              <span>{REPORT_REASONS[k]}</span>
            </label>
          ))}
          <label className="field">
            <span>補足（任意・{LIMITS.reportDetail}字まで）</span>
            <textarea value={detail} maxLength={LIMITS.reportDetail} rows={3} onChange={(e) => setDetail(e.target.value)} placeholder="該当箇所や、元の作品の題名など" />
          </label>
          <p className="report-note">あなたの氏名や連絡先は書かないでください。通報した人が相手に知らされることはありません。</p>
          {err && (
            <p className="field-error" role="alert">
              {err}
            </p>
          )}
          <button type="button" className="btn pg-btn report-send" disabled={busy} onClick={send}>
            {busy ? '送信中' : '通報する'}
          </button>
        </fieldset>
      )}
    </Sheet>
  );
}
