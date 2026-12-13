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
  { id: 'forest', label: 'Forest green', hex: '#244B3F', subtleHex: 'rgba(36, 75, 63, 0.12)' },
  { id: 'orange', label: 'Warm amber', hex: '#D18A45', subtleHex: 'rgba(209, 138, 69, 0.14)' },
  { id: 'teal', label: 'Sage teal', hex: '#78A99A', subtleHex: 'rgba(120, 169, 154, 0.16)' },
  { id: 'blue', label: 'Slate blue', hex: '#426DB5', subtleHex: 'rgba(66, 109, 181, 0.12)' },
  { id: 'rose', label: 'Terracotta rose', hex: '#B65F6A', subtleHex: 'rgba(182, 95, 106, 0.12)' },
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
const PALETTE_VERSION_KEY = 'clnch_palette_version';
const CURRENT_PALETTE_VERSION = 'warm-editorial-v1';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>(() => {
    try {
      const migrated = localStorage.getItem(PALETTE_VERSION_KEY) === CURRENT_PALETTE_VERSION;
      if (!migrated) {
        localStorage.setItem(PALETTE_VERSION_KEY, CURRENT_PALETTE_VERSION);
        localStorage.setItem(THEME_STORAGE_KEY, 'warm');
        localStorage.setItem(ACCENT_STORAGE_KEY, 'forest');
        return 'warm';
      }
      return (localStorage.getItem(THEME_STORAGE_KEY) as AppTheme) ?? 'warm';
    } catch {
      return 'warm';
    }
  });

  const [accent, setAccentState] = useState<AccentColor>(() => {
    try {
      const stored = localStorage.getItem(ACCENT_STORAGE_KEY) as AccentColor;
      return ACCENT_OPTIONS.some((o) => o.id === stored) ? stored : 'forest';
    } catch {
      return 'forest';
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
    document.documentElement.style.setProperty('--color-primary', selected.hex);
    try {
      localStorage.setItem(ACCENT_STORAGE_KEY, accent);
    } catch { /* ignore */ }
  }, [accent]);

  const setTheme = useCallback((t: AppTheme) => {
    setThemeState(t);
    if (t === 'forest' || t === 'warm' || t === 'system') {
      setAccentState('forest');
    } else if (t === 'clay') {
      setAccentState('rose');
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
