/**
 * 紙の色（白・生成り・夜）。CSS 変数は styles.css の :root[data-theme] で切り替え、
 * ここでは <html data-theme> とブラウザの UI 色（theme-color, color-scheme）を合わせる。
 * 設定は store の settings.theme に保存し、起動直後のちらつきを避けるため localStorage にも写す。
 */
import { store, THEMES, type Theme } from './store';

export type { Theme };
export { THEMES };

export const THEME_LABEL: Record<Theme, string> = {
  white: '白',
  kinari: '生成り',
  night: '夜',
};
/** ブラウザの UI 色（--paper と同じ値） */
export const THEME_PAPER: Record<Theme, string> = {
  white: '#ffffff',
  kinari: '#f6f1e7',
  night: '#17181a',
};

const MIRROR = 'sereal:v1:theme';

export function getTheme(): Theme {
  return store.data.settings.theme ?? 'white';
}

export function setTheme(theme: Theme) {
  store.setSettings({ ...store.data.settings, theme });
}

export function applyTheme(theme: Theme) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (theme === 'white') delete root.dataset.theme;
  else root.dataset.theme = theme;
  root.style.colorScheme = theme === 'night' ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_PAPER[theme]);
  document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme === 'night' ? 'dark' : 'light');
  try {
    if (theme === 'white') localStorage.removeItem(MIRROR);
    else localStorage.setItem(MIRROR, theme);
  } catch {
    /* 保存できなくても表示は切り替わる */
  }
}

function mirrored(): Theme | null {
  try {
    const v = localStorage.getItem(MIRROR);
    return THEMES.includes(v as Theme) ? (v as Theme) : null;
  } catch {
    return null;
  }
}

let current: Theme | null = null;
let started = false;

/** 起動時に一度呼ぶ（モジュールの読み込みで自動的に呼ばれる） */
export function startTheme() {
  if (started || typeof document === 'undefined') return;
  started = true;
  const early = mirrored();
  if (early) {
    current = early;
    applyTheme(early);
  }
  // store は init() の完了時に初めて通知するので、既定値（白）で写しを上書きすることはない
  store.subscribe(() => {
    const t = getTheme();
    if (t === current) return;
    current = t;
    applyTheme(t);
  });
}

startTheme();
