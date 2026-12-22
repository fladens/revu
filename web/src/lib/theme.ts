import { useEffect, useState } from 'react';

export type ThemePreference = 'system' | 'light' | 'dark';

export function nextTheme(theme: ThemePreference): ThemePreference {
  return theme === 'system' ? 'light' : theme === 'light' ? 'dark' : 'system';
}

export function useTheme(): [ThemePreference, React.Dispatch<React.SetStateAction<ThemePreference>>] {
  const [theme, setTheme] = useState<ThemePreference>(() => (localStorage.getItem('revu-theme') as ThemePreference | null) ?? 'system');

  useEffect(() => {
    localStorage.setItem('revu-theme', theme);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => document.documentElement.classList.toggle('dark', theme === 'dark' || (theme === 'system' && media.matches));
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [theme]);

  return [theme, setTheme];
}

export function useIsDark(): boolean {
  const [dark, setDark] = useState(() => document.documentElement.classList.contains('dark'));
  useEffect(() => {
    const observer = new MutationObserver(() => setDark(document.documentElement.classList.contains('dark')));
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);
  return dark;
}
