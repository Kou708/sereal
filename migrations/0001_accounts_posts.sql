-- SEREAL: アカウント・投稿・フォロー・通報（招待制）
-- 個人情報を最小限にするため、Google からはアカウント識別子（sub）だけを保存する。メールアドレス・氏名・写真は保存しない。

CREATE TABLE invites (
  id TEXT PRIMARY KEY,
  code_hash TEXT NOT NULL UNIQUE,      -- 招待コードの SHA-256（コードそのものは保存しない）
  max_uses INTEGER NOT NULL DEFAULT 1,
  uses INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  expires_at INTEGER                    -- NULL なら期限なし
);

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  handle TEXT NOT NULL UNIQUE COLLATE NOCASE,
  name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  invite_id TEXT REFERENCES invites(id),
  terms_version TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,          -- セッショントークンの SHA-256
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE INDEX sessions_user ON sessions(user_id);

-- Google 認証は済んだが、まだアカウントを作っていない人（招待コードの入力待ち）。30分で失効
CREATE TABLE signups (
  token_hash TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE posts (
  id TEXT PRIMARY KEY,                  -- 'p-' + ランダム
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  chars INTEGER NOT NULL,
  ai_use TEXT NOT NULL DEFAULT 'none' CHECK (ai_use IN ('none', 'assisted', 'generated')),
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'review', 'removed')),
  status_reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX posts_recent ON posts(status, created_at DESC);
CREATE INDEX posts_user ON posts(user_id, created_at DESC);

CREATE TABLE follows (
  follower_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followee_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (follower_id, followee_id)
);
CREATE INDEX follows_followee ON follows(followee_id);

CREATE TABLE reports (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL,
  reporter_id TEXT,                     -- ログインしていない人の通報は NULL（IPアドレスなどは保存しない）
  reason TEXT NOT NULL,
  detail TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
  created_at INTEGER NOT NULL
);
CREATE INDEX reports_post ON reports(post_id, status);
