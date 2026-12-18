/**
 * アカウント・投稿作品の API（ブラウザ側）。秘密値は扱わない（セッションは HttpOnly Cookie）。
 */
import { useEffect, useState } from 'react';
import type { PostSummary } from '../shared/post';

export interface Me {
  handle: string;
  name: string;
  bio: string;
  createdAt: number;
}
export interface MeState {
  loaded: boolean;
  user: Me | null;
  /** Google 認証済みで、招待コードの入力待ち */
  signup: boolean;
  /** Google ログインを使えるか（運営側の設定が済んでいるか） */
  google: boolean;
  /** 通信できなかった */
  offline?: boolean;
}

export class ApiError extends Error {
  status: number;
  field?: string;
  errors: { field: string; message: string }[];
  constructor(status: number, message: string, errors: { field: string; message: string }[] = []) {
    super(message);
    this.status = status;
    this.errors = errors;
    this.field = errors[0]?.field;
  }
}

export async function api<T>(path: string, init: { method?: string; json?: unknown; timeout?: number } = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), init.timeout ?? 15000);
  let res: Response;
  try {
    res = await fetch(path, {
      method: init.method ?? (init.json !== undefined ? 'POST' : 'GET'),
      headers: init.json !== undefined ? { 'content-type': 'application/json' } : undefined,
      body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
      credentials: 'same-origin',
      signal: ctrl.signal,
    });
  } catch {
    throw new ApiError(0, '通信できませんでした。接続を確認してください。');
  } finally {
    clearTimeout(timer);
  }
  const data: unknown = await res.json().catch(() => null);
  if (!res.ok) {
    const d = (data ?? {}) as { message?: string; errors?: { field: string; message: string }[] };
    throw new ApiError(res.status, d.message ?? `エラーが起きました（${res.status}）`, d.errors ?? []);
  }
  return data as T;
}

// ---------- ログイン状態（アプリ全体で1つ） ----------

let me: MeState = { loaded: false, user: null, signup: false, google: false };
const subs = new Set<(m: MeState) => void>();
let meReq: Promise<MeState> | null = null;

function setMe(m: MeState) {
  me = m;
  subs.forEach((f) => f(m));
}

export function refreshMe(): Promise<MeState> {
  meReq = api<{ user: Me | null; signup: boolean; login: { google: boolean } }>('/api/me', { timeout: 8000 })
    .then((r) => ({ loaded: true, user: r.user, signup: r.signup, google: r.login.google }))
    .catch(() => ({ loaded: true, user: null, signup: false, google: false, offline: true }))
    .then((m) => {
      setMe(m);
      return m;
    });
  return meReq;
}

export function updateMe(user: Me | null) {
  setMe({ ...me, loaded: true, user, signup: false });
}

export function useMe(): MeState {
  const [m, setM] = useState(me);
  useEffect(() => {
    subs.add(setM);
    if (!meReq) refreshMe();
    else setM(me);
    return () => {
      subs.delete(setM);
    };
  }, []);
  return m;
}

export const loginUrl = (ret = location.pathname + location.search) => `/auth/google?return=${encodeURIComponent(ret)}`;

export async function logout(): Promise<void> {
  await api('/api/logout', { json: {} });
  updateMe(null);
}

// ---------- 投稿作品 ----------

export interface Timeline {
  posts: PostSummary[];
  login?: boolean;
  following?: number;
}

export const loadTimeline = (tab: 'recommended' | 'following') => api<Timeline>(`/api/timeline?tab=${tab}`, { timeout: 8000 });

export interface UserPage {
  user: { handle: string; name: string; bio: string; createdAt: number; followers: number; following: number };
  posts: PostSummary[];
  followed: boolean;
  me: boolean;
}
export const loadUser = (handle: string) => api<UserPage>(`/api/users/${encodeURIComponent(handle)}`);
export const setFollow = (handle: string, on: boolean) => api<{ following: boolean }>(`/api/users/${encodeURIComponent(handle)}/follow`, { method: on ? 'POST' : 'DELETE', json: {} });

export interface PostDetail {
  summary: PostSummary;
  mine: boolean;
  status: 'published' | 'review' | 'removed';
  body?: string;
}
export const loadPost = (id: string) => api<PostDetail>(`/api/posts/${encodeURIComponent(id)}`);

export interface MyPost extends PostSummary {
  status: 'published' | 'review' | 'removed';
  statusReason: string;
}
export const loadMyPosts = () => api<{ posts: MyPost[] }>('/api/me/posts');

export const STATUS_LABEL: Record<MyPost['status'], string> = {
  published: '公開中',
  review: '確認中（一覧に表示されません）',
  removed: '公開停止',
};
