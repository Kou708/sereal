import { DEFAULT_SETTINGS, store, type Settings } from '../lib/store';
import { useStore } from './useStore';
import { Sheet } from './Sheet';
import { THEMES, THEME_LABEL } from '../lib/theme';

export const FONT_SIZES = [14, 16, 18, 20, 22, 24, 28, 32, 36];
const LINE_HEIGHTS: { v: number; label: string }[] = [
  { v: 1.8, label: '狭い' },
  { v: 2, label: '標準' },
  { v: 2.25, label: '広い' },
];

export function SettingsSheet({ onClose, opener }: { onClose: () => void; opener: HTMLElement | null }) {
  const s = useStore((d) => d.settings);
  const set = (p: Partial<Settings>) => store.setSettings({ ...s, ...p });
  const i = FONT_SIZES.indexOf(s.fontSize);
  return (
    <Sheet title="文字設定" onClose={onClose} opener={opener}>
      <div className="field">
        <span className="field-label" id="fs-label">
          文字サイズ
        </span>
        <div className="stepper" role="group" aria-labelledby="fs-label">
          <button type="button" className="btn icon" aria-label="文字を小さく" disabled={i <= 0} onClick={() => set({ fontSize: FONT_SIZES[Math.max(0, i - 1)] })} data-autofocus>
            小
          </button>
          <output aria-live="polite">{s.fontSize}px</output>
          <button
            type="button"
            className="btn icon"
            aria-label="文字を大きく"
            disabled={i >= FONT_SIZES.length - 1}
            onClick={() =>
              set({
                fontSize: FONT_SIZES[Math.min(FONT_SIZES.length - 1, i + 1)],
              })
            }
          >
            大
          </button>
        </div>
      </div>
      <div className="field">
        <span className="field-label" id="lh-label">
          行間
        </span>
        <div className="seg" role="radiogroup" aria-labelledby="lh-label">
          {LINE_HEIGHTS.map((l) => (
            <button key={l.v} type="button" role="radio" aria-checked={s.lineHeight === l.v} className="btn" onClick={() => set({ lineHeight: l.v })}>
              {l.label}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="field-label" id="ff-label">
          書体
        </span>
        <div className="seg" role="radiogroup" aria-labelledby="ff-label">
          <button type="button" role="radio" aria-checked={s.family === 'serif'} className="btn" onClick={() => set({ family: 'serif' })}>
            明朝
          </button>
          <button type="button" role="radio" aria-checked={s.family === 'sans'} className="btn" onClick={() => set({ family: 'sans' })}>
            ゴシック
          </button>
        </div>
      </div>
      <div className="field">
        <span className="field-label" id="th-label">
          紙の色
        </span>
        <div className="seg" role="radiogroup" aria-labelledby="th-label">
          {THEMES.map((t) => (
            <button key={t} type="button" role="radio" aria-checked={(s.theme ?? 'white') === t} className="btn" data-theme-option={t} onClick={() => set({ theme: t })}>
              <span className={`swatch swatch-${t}`} aria-hidden="true" />
              {THEME_LABEL[t]}
            </button>
          ))}
        </div>
      </div>
      <div className="sheet-foot">
        <button type="button" className="btn" onClick={() => store.setSettings({ ...DEFAULT_SETTINGS })}>
          初期値に戻す
        </button>
        <button type="button" className="btn plain" onClick={onClose}>
          閉じる
        </button>
      </div>
    </Sheet>
  );
}
