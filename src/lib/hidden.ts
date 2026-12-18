/**
 * 「この作品を表示しない」「この人の作品を表示しない」。この端末だけに保存する（サーバーには送らない）。
 */
import { useEffect, useState } from 'react';

const KEY = 'sereal:hidden';

export interface Hidden {
  posts: string[];
  users: string[];
}

function read(): Hidden {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (v && Array.isArray(v.posts) && Array.isArray(v.users)) return { posts: v.posts.filter((x: unknown) => typeof x === 'string'), users: v.users.filter((x: unknown) => typeof x === 'string') };
  } catch {
    /* 壊れていれば空 */
  }
  return { posts: [], users: [] };
}

let state: Hidden | null = null;
const subs = new Set<(h: Hidden) => void>();

export function hidden(): Hidden {
  if (!state) state = read();
  return state;
}

function write(h: Hidden) {
  state = h;
  try {
    localStorage.setItem(KEY, JSON.stringify(h));
  } catch {
    /* 保存できなくてもこの画面では反映する */
  }
  subs.forEach((f) => f(h));
}

export function hidePost(id: string, on = true) {
  const h = hidden();
  write({ ...h, posts: on ? [...new Set([...h.posts, id])] : h.posts.filter((x) => x !== id) });
}
export function hideUser(handle: string, on = true) {
  const h = hidden();
  write({ ...h, users: on ? [...new Set([...h.users, handle])] : h.users.filter((x) => x !== handle) });
}

export function useHidden(): Hidden {
  const [h, setH] = useState(hidden);
  useEffect(() => {
    subs.add(setH);
    return () => {
      subs.delete(setH);
    };
  }, []);
  return h;
}
