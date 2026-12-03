import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';

export type AppTheme = 'warm' | 'forest' | 'clay' | 'system';

export type AccentColor = 'orange' | 'forest' | 'teal' | 'blue' | 'rose';

export interface AccentOption {
  id: AccentColor;
  label: string;
  hex: string;
  subtleHex: string;
}

export const ACCENT_OPTIONS: AccentOption[] = [
  { id: 'orange', label: 'Burnt orange', hex: '#F47316', subtleHex: 'rgba(244, 115, 22, 0.12)' },
  { id: 'forest', label: 'Forest green', hex: '#46745B', subtleHex: 'rgba(70, 116, 91, 0.12)' },
  { id: 'teal', label: 'Deep teal', hex: '#16777A', subtleHex: 'rgba(22, 119, 122, 0.12)' },
  { id: 'blue', label: 'Blue', hex: '#426DB5', subtleHex: 'rgba(66, 109, 181, 0.12)' },
  { id: 'rose', label: 'Rose', hex: '#B65F6A', subtleHex: 'rgba(182, 95, 106, 0.12)' },
];

interface ThemeContextValue {
  theme: AppTheme;
  setTheme: (t: AppTheme) => void;
  accent: AccentColor;
  setAccent: (a: AccentColor) => void;
  accentHex: string;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

const THEME_STORAGE_KEY = 'clnch_theme';
const ACCENT_STORAGE_KEY = 'clnch_accent';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>(() => {
    try {
      return (localStorage.getItem(THEME_STORAGE_KEY) as AppTheme) ?? 'warm';
    } catch {
      return 'warm';
    }
  });

  const [accent, setAccentState] = useState<AccentColor>(() => {
    try {
      const stored = localStorage.getItem(ACCENT_STORAGE_KEY) as AccentColor;
      return ACCENT_OPTIONS.some((o) => o.id === stored) ? stored : 'orange';
    } catch {
      return 'orange';
    }
  });

  // Apply theme to <html>
  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch { /* ignore */ }
  }, [theme]);

  // Apply accent color to document root variables
  useEffect(() => {
    const selected = ACCENT_OPTIONS.find((o) => o.id === accent) || ACCENT_OPTIONS[0];
    document.documentElement.setAttribute('data-accent', accent);
    document.documentElement.style.setProperty('--color-accent', selected.hex);
    document.documentElement.style.setProperty('--color-accent-subtle', selected.subtleHex);
    try {
      localStorage.setItem(ACCENT_STORAGE_KEY, accent);
    } catch { /* ignore */ }
  }, [accent]);

  const setTheme = useCallback((t: AppTheme) => {
    setThemeState(t);
    if (t === 'forest') {
      setAccentState('forest');
    } else if (t === 'clay') {
      setAccentState('rose');
    } else if (t === 'warm') {
      setAccentState('orange');
    }
  }, []);
  const setAccent = useCallback((a: AccentColor) => setAccentState(a), []);

  const currentOption = ACCENT_OPTIONS.find((o) => o.id === accent) || ACCENT_OPTIONS[0];

  return (
    <ThemeContext.Provider value={{ theme, setTheme, accent, setAccent, accentHex: currentOption.hex }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used within ThemeProvider');
  return ctx;
}
