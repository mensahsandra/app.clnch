import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';

export type AppTheme = 'warm' | 'forest' | 'clay' | 'system';

export type AccentColor = 'orange' | 'forest' | 'teal' | 'blue' | 'rose';

export interface AccentOption {
  id: AccentColor;
  label: string;
  hex: string;
  hoverHex: string;
  activeHex: string;
  focusRing: string;
  subtleHex: string;
}

export const ACCENT_OPTIONS: AccentOption[] = [
  {
    id: 'blue',
    label: 'CLNCH Blue',
    hex: '#0066D6',
    hoverHex: '#0052B0',
    activeHex: '#003F8A',
    focusRing: 'rgba(0, 102, 214, 0.24)',
    subtleHex: 'rgba(0, 102, 214, 0.12)',
  },
  {
    id: 'forest',
    label: 'Forest green',
    hex: '#244B3F',
    hoverHex: '#1D3D33',
    activeHex: '#163028',
    focusRing: 'rgba(36, 75, 63, 0.24)',
    subtleHex: 'rgba(36, 75, 63, 0.12)',
  },
  {
    id: 'orange',
    label: 'Warm amber',
    hex: '#D18A45',
    hoverHex: '#B87433',
    activeHex: '#9C5E25',
    focusRing: 'rgba(209, 138, 69, 0.24)',
    subtleHex: 'rgba(209, 138, 69, 0.14)',
  },
  {
    id: 'teal',
    label: 'Sage teal',
    hex: '#0284C7',
    hoverHex: '#0369A1',
    activeHex: '#075985',
    focusRing: 'rgba(2, 132, 199, 0.24)',
    subtleHex: 'rgba(2, 132, 199, 0.14)',
  },
  {
    id: 'rose',
    label: 'Terracotta rose',
    hex: '#B65F6A',
    hoverHex: '#9B4B56',
    activeHex: '#7F3943',
    focusRing: 'rgba(182, 95, 106, 0.25)',
    subtleHex: 'rgba(182, 95, 106, 0.12)',
  },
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
const CURRENT_PALETTE_VERSION = 'logo-blue-v1';

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setThemeState] = useState<AppTheme>(() => {
    try {
      const migrated = localStorage.getItem(PALETTE_VERSION_KEY) === CURRENT_PALETTE_VERSION;
      if (!migrated) {
        localStorage.setItem(PALETTE_VERSION_KEY, CURRENT_PALETTE_VERSION);
        localStorage.setItem(THEME_STORAGE_KEY, 'warm');
        localStorage.setItem(ACCENT_STORAGE_KEY, 'blue');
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
      return ACCENT_OPTIONS.some((o) => o.id === stored) ? stored : 'blue';
    } catch {
      return 'blue';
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
    document.documentElement.style.setProperty('--color-primary-hover', selected.hoverHex);
    document.documentElement.style.setProperty('--color-primary-active', selected.activeHex);
    document.documentElement.style.setProperty('--color-focus-ring', selected.focusRing);
    try {
      localStorage.setItem(ACCENT_STORAGE_KEY, accent);
    } catch { /* ignore */ }
  }, [accent]);

  const setTheme = useCallback((t: AppTheme) => {
    setThemeState(t);
    if (t === 'warm' || t === 'system') {
      setAccentState('blue');
    } else if (t === 'forest') {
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
