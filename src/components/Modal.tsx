import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { X } from '../ui/icons';

export function Modal({title, onClose, children}: {
  title: string; onClose: () => void; children: ComponentChildren;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  useLayoutEffect(() => {
    const before = document.activeElement;
    const oldScroll = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const node = dialog.current!;
    node.focus();
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') close.current();
      if (event.key !== 'Tab') return;
      const focusable = Array.from(node.querySelectorAll<HTMLElement>('button:enabled, a[href], input, textarea'));
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === node)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => {
      document.body.style.overflow = oldScroll;
      document.removeEventListener('keydown', key);
      if (before instanceof HTMLElement) before.focus({preventScroll: true});
    };
  }, []);
  return (
    <div className="dialog-backdrop" onClick={event => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <div className="pet-dialog" tabIndex={-1} role="dialog" aria-modal="true" aria-label={title} ref={dialog}>
        <div className="dialog-title">
          <h2>{title}</h2>
          <button className="icon-button" onClick={onClose} aria-label="关闭"><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}
