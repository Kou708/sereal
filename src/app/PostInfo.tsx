import type { Work } from '../shared/types';
import { AI_USE_LABEL } from '../shared/post';

const ymd = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
};

/** 投稿作品の末尾の「作品情報」。投稿者・投稿日・字数・AIの使用（投稿者の申告）・権利の扱い */
export function PostInfo({ work }: { work: Work }) {
  const p = work.post;
  if (!p) return null;
  return (
    <details className="source">
      <summary>作品情報</summary>
      <dl className="info">
        <div>
          <dt>作品</dt>
          <dd>
            {work.title}　{p.by.name}（
            <a href={`/users/${encodeURIComponent(p.by.handle)}`}>@{p.by.handle}</a>）
          </dd>
        </div>
        <div>
          <dt>種別</dt>
          <dd>
            {p.kind}（{work.chars.toLocaleString('ja-JP')}字）
          </dd>
        </div>
        <div>
          <dt>投稿日</dt>
          <dd>
            {ymd(p.createdAt)}
            {p.updatedAt > p.createdAt + 60_000 && `（${ymd(p.updatedAt)}更新）`}
          </dd>
        </div>
        <div>
          <dt>AIの使用</dt>
          <dd>{AI_USE_LABEL[p.aiUse]}（投稿者の申告）</dd>
        </div>
        <div>
          <dt>権利</dt>
          <dd>著作権は投稿者にあります。SEREALの利用者が投稿した作品で、SEREALが内容を確認・保証したものではありません。</dd>
        </div>
      </dl>
      <p className="note">
        権利の侵害などに気づいたときは「通報・表示しない」からお知らせください。<a href="/terms">利用規約</a>・<a href="/copyright">著作権と出典</a>
      </p>
    </details>
  );
}
