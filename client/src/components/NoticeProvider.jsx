import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSite } from '../SiteContext.jsx';

/**
 * Site-wide pop-up messages. Use instead of inline banners, alert() or confirm().
 *
 *   const { notify, confirm } = useNotice();
 *   notify({ kind: 'success', message: 'Saved.' });
 *   if (await confirm({ message: 'Delete this?', danger: true })) { ... }
 */
const NoticeContext = createContext(null);

const KIND = { ok: 'success', success: 'success', error: 'error', warning: 'warning', info: 'info' };

const ICONS = {
  success: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  error: <><path d="M6 6l12 12" /><path d="M18 6L6 18" /></>,
  warning: <><path d="M12 7v6" /><path d="M12 17h.01" /></>,
  info: <><path d="M12 11v6" /><path d="M12 7h.01" /></>,
};

export function NoticeProvider({ children }) {
  const { lang } = useSite();
  const isMr = lang === 'mr';
  const [current, setCurrent] = useState(null);
  const queue = useRef([]);
  const lastFocus = useRef(null);
  const okRef = useRef(null);

  const curRef = useRef(null);

  const show = useCallback((item) => {
    if (curRef.current) { queue.current.push(item); return; }
    lastFocus.current = document.activeElement;
    curRef.current = item;
    setCurrent(item);
  }, []);

  const close = useCallback((result) => {
    const cur = curRef.current;
    if (!cur) return;
    const next = queue.current.shift() || null;
    curRef.current = next;
    setCurrent(next);
    cur.resolve?.(result);
    cur.onClose?.();
  }, []);

  const notify = useCallback((opts) => {
    const o = typeof opts === 'string' ? { message: opts } : opts || {};
    if (!o.message) return;
    show({ type: 'notify', kind: KIND[o.kind] || 'info', title: o.title, message: o.message, onClose: o.onClose });
  }, [show]);

  const confirm = useCallback((opts) => new Promise((resolve) => {
    const o = typeof opts === 'string' ? { message: opts } : opts || {};
    show({ type: 'confirm', kind: o.danger ? 'warning' : 'info', title: o.title, message: o.message, confirmLabel: o.confirmLabel, cancelLabel: o.cancelLabel, danger: !!o.danger, resolve });
  }), [show]);

  // Esc closes, scroll lock, focus handling, success auto-dismiss
  useEffect(() => {
    if (!current) {
      lastFocus.current?.focus?.();
      return undefined;
    }
    const onKey = (e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(false); }
      if (e.key === 'Tab') { // keep focus inside the dialog
        const nodes = document.querySelectorAll('.notice-dialog button');
        if (!nodes.length) return;
        const first = nodes[0]; const last = nodes[nodes.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    okRef.current?.focus();
    const timer = current.type === 'notify' && current.kind === 'success'
      ? setTimeout(() => close(true), 4500) : null;
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
      if (timer) clearTimeout(timer);
    };
  }, [current, close]);

  const titleFor = (c) => c.title || ({
    success: isMr ? 'यशस्वी' : 'Done',
    error: isMr ? 'काहीतरी चुकले' : 'Something went wrong',
    warning: isMr ? 'कृपया खात्री करा' : 'Please confirm',
    info: isMr ? 'सूचना' : 'Notice',
  }[c.kind]);

  const dialog = current && createPortal(
    <div className="notice-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && current.type === 'notify') close(true); }}>
      <div
        className={`notice-dialog ${current.kind}`}
        role={current.kind === 'error' ? 'alertdialog' : 'dialog'}
        aria-modal="true"
        aria-labelledby="notice-title"
        aria-describedby="notice-msg"
      >
        <div className="notice-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            {ICONS[current.kind]}
          </svg>
        </div>
        <h3 id="notice-title">{titleFor(current)}</h3>
        <p id="notice-msg">{current.message}</p>
        <div className="notice-actions">
          {current.type === 'confirm' ? (
            <>
              <button type="button" className="btn" onClick={() => close(false)}>{current.cancelLabel || (isMr ? 'रद्द करा' : 'Cancel')}</button>
              <button type="button" ref={okRef} className={`btn ${current.danger ? 'danger' : 'primary'}`} onClick={() => close(true)}>
                {current.confirmLabel || (isMr ? 'खात्री आहे' : 'Confirm')}
              </button>
            </>
          ) : (
            <button type="button" ref={okRef} className="btn primary" onClick={() => close(true)}>{isMr ? 'ठीक आहे' : 'OK'}</button>
          )}
        </div>
        {current.type === 'notify' && current.kind === 'success' && <span className="notice-timer" aria-hidden="true" />}
      </div>
    </div>,
    document.body
  );

  return (
    <NoticeContext.Provider value={{ notify, confirm }}>
      {children}
      {dialog}
    </NoticeContext.Provider>
  );
}

const fallback = {
  notify: (o) => { console.warn('Notice:', o); },
  confirm: () => Promise.resolve(false),
};
export const useNotice = () => useContext(NoticeContext) || fallback;

/** Drop-in replacement for the old inline status banner: shows `s` ({kind, text}) as a pop-up. */
export function StatusPopup({ s, onClose }) {
  const { notify } = useNotice();
  useEffect(() => {
    if (s?.text) notify({ kind: s.kind, title: s.title, message: s.text, onClose });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s]);
  return null;
}
