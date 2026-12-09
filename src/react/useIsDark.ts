import { useEffect, useState } from 'react';

function detectIsDark(): boolean {
  if (typeof document === 'undefined') return true;
  const root = document.documentElement;
  const body = document.body;

  const rootTheme = root.getAttribute('data-theme') ?? root.getAttribute('data-color-scheme');
  const bodyTheme = body?.getAttribute('data-theme') ?? body?.getAttribute('data-color-scheme');

  if (root.classList.contains('dark') || body?.classList.contains('dark') || rootTheme === 'dark' || bodyTheme === 'dark') {
    return true;
  }
  if (root.classList.contains('light') || body?.classList.contains('light') || rootTheme === 'light' || bodyTheme === 'light') {
    return false;
  }

  if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
    for (const el of [root, body]) {
      if (!el) continue;
      const bg = window.getComputedStyle(el).backgroundColor;
      const m = bg.match(/rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+))?/i);
      if (!m) continue;
      const alpha = m[4] !== undefined ? Number(m[4]) : 1;
      if (!Number.isFinite(alpha) || alpha <= 0.1) continue;
      const r = Number(m[1]);
      const g = Number(m[2]);
      const b = Number(m[3]);
      const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
      return lum < 0.45;
    }
    if (typeof window.matchMedia === 'function') {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
  }

  return true;
}

export function useIsDark(): boolean {
  const [dark, setDark] = useState<boolean>(detectIsDark);

  useEffect(() => {
    const root = document.documentElement;
    const body = document.body;
    const sync = () => setDark(detectIsDark());
    sync();

    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-color-scheme', 'style'] });
    if (body) {
      obs.observe(body, { attributes: true, attributeFilter: ['class', 'data-theme', 'data-color-scheme', 'style'] });
    }

    const mq = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;
    if (mq && typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
    }

    return () => {
      obs.disconnect();
      if (mq && typeof mq.removeEventListener === 'function') {
        mq.removeEventListener('change', sync);
      }
    };
  }, []);

  return dark;
}
