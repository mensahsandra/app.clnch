import { createContext, useContext, useState, useCallback, useEffect, type ReactNode } from 'react';

const STORAGE_KEY = 'clnch_sidebar_expanded';
const COLLAPSED_WIDTH = 56;
const EXPANDED_WIDTH = 204;

interface SidebarContextValue {
  /** Whether the sidebar is expanded (controlled explicitly via the chevron toggle) */
  expanded: boolean;
  /** Width of the <aside> element */
  width: number;
  /** Left margin reserved by the workspace layout so content reflows alongside the sidebar */
  layoutMarginLeft: number;
  toggleExpanded: () => void;
  setExpanded: (v: boolean) => void;
}

const SidebarContext = createContext<SidebarContextValue | null>(null);

function getInitialExpanded(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved !== null) return saved !== 'false';
  } catch {
    /* ignore */
  }
  return window.innerWidth >= 768;
}

export function SidebarProvider({ children }: { children: ReactNode }) {
  const [expanded, setExpandedState] = useState<boolean>(getInitialExpanded);

  const setExpanded = useCallback((v: boolean) => {
    setExpandedState(v);
    try {
      localStorage.setItem(STORAGE_KEY, String(v));
    } catch {
      /* ignore */
    }
  }, []);

  const toggleExpanded = useCallback(() => {
    setExpanded(!expanded);
  }, [expanded, setExpanded]);

  // Keep storage synced on first mount if unset
  useEffect(() => {
    try {
      if (localStorage.getItem(STORAGE_KEY) === null) {
        localStorage.setItem(STORAGE_KEY, String(expanded));
      }
    } catch {
      /* ignore */
    }
  }, [expanded]);

  const width = expanded ? EXPANDED_WIDTH : COLLAPSED_WIDTH;
  const layoutMarginLeft = width;

  return (
    <SidebarContext.Provider
      value={{
        expanded,
        width,
        layoutMarginLeft,
        toggleExpanded,
        setExpanded,
      }}
    >
      {children}
    </SidebarContext.Provider>
  );
}

export function useSidebar() {
  const ctx = useContext(SidebarContext);
  if (!ctx) throw new Error('useSidebar must be used within SidebarProvider');
  return ctx;
}

export { COLLAPSED_WIDTH, EXPANDED_WIDTH };
