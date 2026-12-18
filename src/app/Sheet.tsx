import { useEffect, useRef, type ReactNode } from 'react';
import { IconClose } from './Icons';

/** 下から開くガラスのシート。Esc・外側タップ・閉じるで閉じ、閉じたら開いたボタンへフォーカスを戻す */
export function Sheet({ title, onClose, opener, children }: { title: string; onClose: () => void; opener: HTMLElement | null; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>('button, input, [href]');
    first?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'Tab' && el) {
        const f = [...el.querySelectorAll<HTMLElement>('button:not([disabled]), input, textarea, [href], select, [tabindex]:not([tabindex="-1"])')];
        if (f.length === 0) return;
        const a = f[0];
        const z = f[f.length - 1];
        if (e.shiftKey && document.activeElement === a) {
          e.preventDefault();
          z.focus();
        } else if (!e.shiftKey && document.activeElement === z) {
          e.preventDefault();
          a.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (opener && document.contains(opener)) opener.focus({ preventScroll: true });
    };
  }, [onClose, opener]);
  return (
    <>
      <div className="backdrop" onClick={onClose} aria-hidden="true" data-testid="backdrop" />
      <div ref={ref} className="sheet glass" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
        <div className="sheet-head">
          <h2 id="sheet-title">{title}</h2>
          <button type="button" className="btn icon" aria-label="閉じる" onClick={onClose}>
            <IconClose />
          </button>
        </div>
        {children}
      </div>
    </>
  );
}
