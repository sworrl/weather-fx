import { useEffect, useState } from 'react';

export function useIsDark(): boolean {
  const [dark, setDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return true;
    const cls = document.documentElement.classList;
    if (cls.contains('dark')) return true;
    if (cls.contains('light')) return false;
    return document.documentElement.getAttribute('data-theme') !== 'light';
  });

  useEffect(() => {
    const root = document.documentElement;
    const sync = () => {
      if (root.classList.contains('dark')) setDark(true);
      else if (root.classList.contains('light')) setDark(false);
      else setDark(root.getAttribute('data-theme') !== 'light');
    };
    const obs = new MutationObserver(sync);
    obs.observe(root, { attributes: true, attributeFilter: ['class', 'data-theme'] });
    return () => obs.disconnect();
  }, []);

  return dark;
}
