/**
 * 運営用: 招待コードの発行・通報の確認・投稿作品の公開停止・アカウントの利用停止。
 * Cloudflare の認証（wrangler）を使って D1 を直接操作する。Web には管理用の画面・API を置かない。
 *
 *   npm run moderate -- invite [--uses 1] [--days 30] [--note "メモ"]   招待コードを発行（コードはこの1回だけ表示。保存はハッシュのみ）
 *   npm run moderate -- reports                                       未対応の通報の一覧
 *   npm run moderate -- hide <postId> --reason "理由"                  投稿作品の公開を停止（通報は対応済みにする）
 *   npm run moderate -- restore <postId>                              公開停止を解除
 *   npm run moderate -- close <reportId>                              通報を対応済みにする（公開は続ける）
 *   npm run moderate -- suspend <handle> | unsuspend <handle>         アカウントの利用停止・解除（停止中は作品も表示しない）
 *
 * 既定は本番（--remote）。--preview でプレビュー用、--local [--persist-to <dir>] でローカルの D1 を操作する。
 */
import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { ROOT } from './paths.ts';

const args = process.argv.slice(2);
const flag = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const has = (name: string) => args.includes(`--${name}`);
const [cmd, target] = args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--') && !['--local', '--preview'].includes(args[i - 1])));

const db = has('preview') ? 'sereal-db-preview' : 'sereal-db';
const where = has('local') ? ['--local', ...(flag('persist-to') ? ['--persist-to', flag('persist-to')!] : [])] : ['--remote'];
const envArgs = has('preview') ? ['--env', 'preview'] : [];

/** SQL の文字列リテラル（' を重ねる）。値は必ずこれを通す */
const q = (s: string) => `'${s.replace(/'/g, "''")}'`;

function sql(command: string): Record<string, unknown>[] {
  const out = execFileSync('npx', ['wrangler', 'd1', 'execute', db, ...where, ...envArgs, '--json', '--command', command], { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] });
  const parsed = JSON.parse(out) as { results: Record<string, unknown>[] }[];
  return parsed.flatMap((r) => r.results ?? []);
}

const now = Date.now();
const id = (prefix: string) => prefix + randomBytes(9).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12).padEnd(12, '0');

switch (cmd) {
  case 'invite': {
    const uses = Math.max(1, Number(flag('uses') ?? 1));
    const days = flag('days') ? Number(flag('days')) : null;
    const note = flag('note') ?? '';
    const code = [...randomBytes(12)].map((b) => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[b % 32]).join('');
    const hash = createHash('sha256').update(code).digest('hex');
    sql(`INSERT INTO invites (id, code_hash, max_uses, uses, note, created_at, expires_at) VALUES (${q(id('i-'))}, ${q(hash)}, ${uses}, 0, ${q(note)}, ${now}, ${days ? now + days * 86_400_000 : 'NULL'})`);
    const pretty = code.match(/.{4}/g)!.join('-');
    console.log(`招待コード（${uses}回まで${days ? `・${days}日間` : ''}）: ${pretty}`);
    console.log('このコードはここにだけ表示されます。データベースにはハッシュだけを保存しました。');
    break;
  }
  case 'reports': {
    const rows = sql(
      `SELECT r.id, r.post_id, r.reason, r.detail, datetime(r.created_at / 1000, 'unixepoch') AS at, CASE WHEN r.reporter_id IS NULL THEN '未ログイン' ELSE 'ログイン中' END AS reporter, p.title, p.status, u.handle FROM reports r LEFT JOIN posts p ON p.id = r.post_id LEFT JOIN users u ON u.id = p.user_id WHERE r.status = 'open' ORDER BY r.created_at`,
    );
    if (!rows.length) console.log('未対応の通報はありません');
    else console.table(rows);
    break;
  }
  case 'hide':
  case 'restore': {
    if (!target || !/^p-[a-z0-9]{12}$/.test(target)) throw new Error('投稿作品のID（p-…）を指定してください');
    if (cmd === 'hide') {
      const reason = flag('reason');
      if (!reason) throw new Error('--reason "理由" を指定してください（作者の画面に表示されます）');
      sql(`UPDATE posts SET status = 'removed', status_reason = ${q(reason)} WHERE id = ${q(target)}`);
      sql(`UPDATE reports SET status = 'closed' WHERE post_id = ${q(target)}`);
      console.log(`${target} の公開を停止しました`);
    } else {
      sql(`UPDATE posts SET status = 'published', status_reason = '' WHERE id = ${q(target)}`);
      sql(`UPDATE reports SET status = 'closed' WHERE post_id = ${q(target)}`);
      console.log(`${target} を公開に戻しました`);
    }
    break;
  }
  case 'close': {
    if (!target) throw new Error('通報のID（r-…）を指定してください');
    sql(`UPDATE reports SET status = 'closed' WHERE id = ${q(target)}`);
    console.log(`${target} を対応済みにしました`);
    break;
  }
  case 'suspend':
  case 'unsuspend': {
    if (!target || !/^[a-z0-9_]{3,20}$/.test(target)) throw new Error('ユーザー名を指定してください');
    sql(`UPDATE users SET status = ${q(cmd === 'suspend' ? 'suspended' : 'active')} WHERE handle = ${q(target)}`);
    if (cmd === 'suspend') sql(`DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE handle = ${q(target)})`);
    console.log(`@${target} を${cmd === 'suspend' ? '利用停止' : '利用再開'}にしました`);
    break;
  }
  default:
    console.log('使い方: scripts/moderate.ts の先頭のコメントを参照してください');
    process.exit(cmd ? 1 : 0);
}
