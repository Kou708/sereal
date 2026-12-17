import { useState } from 'react';
import type { Author } from './types';
import { firstChar } from './lib';

/**
 * 著者の円形アイコン。肖像があれば写真、無い・読めない場合は墨色の細線円に明朝1字のモノグラム。
 * 装飾なので代替テキストは空（著者名は隣に必ず文字で出す）。
 */
export function Avatar({ name, author, size }: { name: string; author?: Author | null; size: number }) {
  const [failed, setFailed] = useState<string | null>(null);
  const p = author?.portrait ?? null;
  const style = { width: size, height: size, fontSize: Math.round(size * 0.46) };
  if (p && failed !== p.src) {
    const at2x = p.src.replace(/\.webp$/, '@2x.webp');
    return (
      <span className="avatar" style={style} aria-hidden="true">
        <img src={p.src} srcSet={`${p.src} 1x, ${at2x} 2x`} width={size} height={size} alt="" loading="lazy" decoding="async" onError={() => setFailed(p.src)} />
      </span>
    );
  }
  return (
    <span className="avatar mono" style={style} aria-hidden="true">
      {firstChar(name)}
    </span>
  );
}
