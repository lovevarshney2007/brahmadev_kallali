import { useEffect } from 'react';

// A few gold embers on click. Feedback only: 350 ms, transform + opacity, ease-out.
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
const COUNT = 6;
const DISTANCE = 15;

export default function ClickSpark() {
  useEffect(() => {
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!fine || reduced) return undefined;

    const onDown = (e) => {
      if (e.button !== 0) return;
      for (let i = 0; i < COUNT; i += 1) {
        const angle = (Math.PI * 2 * i) / COUNT + Math.random() * 0.5;
        const dist = DISTANCE * (0.7 + Math.random() * 0.6);
        const el = document.createElement('span');
        el.className = 'click-spark';
        el.style.left = `${e.clientX}px`;
        el.style.top = `${e.clientY}px`;
        document.body.appendChild(el);
        const anim = el.animate(
          [
            { transform: 'translate(0, 0) scale(1)', opacity: 0.95 },
            { transform: `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist}px) scale(0.2)`, opacity: 0 },
          ],
          { duration: 350, easing: EASE_OUT, fill: 'forwards' }
        );
        anim.onfinish = () => el.remove();
      }
    };
    window.addEventListener('mousedown', onDown, { passive: true });
    return () => window.removeEventListener('mousedown', onDown);
  }, []);
  return null;
}
