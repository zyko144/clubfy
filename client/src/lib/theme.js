import { useCallback, useEffect, useState } from 'react';

const KEY = 'clubly-theme'; // 'light' | 'dark' | absent = suit le système
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

export function resolvedTheme() {
  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch {}
  return saved === 'light' || saved === 'dark' ? saved : media().matches ? 'dark' : 'light';
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0f1115' : '#16a34a');
}

export function useTheme() {
  const [theme, setTheme] = useState(resolvedTheme);

  useEffect(() => { applyTheme(theme); }, [theme]);

  // Suit le système tant que l'utilisateur n'a pas choisi
  useEffect(() => {
    const m = media();
    const onChange = () => {
      let saved = null;
      try { saved = localStorage.getItem(KEY); } catch {}
      if (!saved) setTheme(m.matches ? 'dark' : 'light');
    };
    m.addEventListener?.('change', onChange);
    return () => m.removeEventListener?.('change', onChange);
  }, []);

  // Plusieurs boutons à l'écran : on les garde synchronisés
  useEffect(() => {
    const onSet = (e) => setTheme(e.detail);
    window.addEventListener('clubly-theme', onSet);
    return () => window.removeEventListener('clubly-theme', onSet);
  }, []);

  const toggle = useCallback(() => {
    const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem(KEY, next); } catch {}
    window.dispatchEvent(new CustomEvent('clubly-theme', { detail: next }));
  }, []);

  return [theme, toggle];
}
