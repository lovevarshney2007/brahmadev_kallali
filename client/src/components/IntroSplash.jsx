import { useEffect, useState } from 'react';
import { useSite } from '../SiteContext.jsx';

const KEY = 'bkd_intro_seen';
const SHOW_MS = 2300; // total time on screen (includes the fade-out)

// Welcome animation shown once per browser session when the site first opens.
export default function IntroSplash() {
  const { t } = useSite();
  const [state, setState] = useState('off'); // off | in | out

  useEffect(() => {
    let seen = false;
    try { seen = sessionStorage.getItem(KEY) === '1'; } catch { /* storage blocked */ }
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (seen || reduced) return undefined;
    setState('in');
    const toOut = setTimeout(() => setState('out'), SHOW_MS - 600);
    const toOff = setTimeout(() => {
      // Mark as seen only once it has finished (keeps React StrictMode's double effect run harmless)
      try { sessionStorage.setItem(KEY, '1'); } catch { /* ignore */ }
      setState('off');
    }, SHOW_MS);
    return () => { clearTimeout(toOut); clearTimeout(toOff); };
  }, []);

  if (state === 'off') return null;
  return (
    <div className={`intro-splash ${state}`} aria-hidden="true" onClick={() => { try { sessionStorage.setItem(KEY, '1'); } catch { /* ignore */ } setState('off'); }}>
      <div className="intro-glow" />
      <div className="intro-content">
        <div className="intro-om">ॐ</div>
        <svg className="intro-diya" viewBox="0 0 64 48" width="72" height="54">
          <path className="intro-flame" d="M32 4c5 7 8 11 8 16a8 8 0 0 1-16 0c0-5 3-9 8-16z" fill="#f5b041" />
          <path d="M6 30h52c0 9-11 15-26 15S6 39 6 30z" fill="#d35400" stroke="#f5b041" strokeWidth="2" />
        </svg>
        <h1 className="intro-title">{t.brandFull}</h1>
        <p className="intro-sub">॥ जय ब्रह्मदेव ॥</p>
      </div>
    </div>
  );
}
