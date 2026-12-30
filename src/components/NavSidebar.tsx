import { useState, useRef, useEffect, type ReactNode } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Home,
  Compass,
  MessageSquare,
  Settings,
  HelpCircle,
  LogOut,
  ChevronUp,
  ChevronsLeft,
  ChevronsRight,
  GitBranch,
  Scan,
  Target,
  BarChart3,
  User,
} from 'lucide-react';
import { useSidebar } from '../context/SidebarContext';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { checkAdminAccess } from '../services/usageService';
import { getRecentSessions, getPinnedSessionIds } from '../services/sessionService';
import type { ApplicationSession } from '../types';

interface NavGroup {
  groupName?: string;
  items: Array<{
    icon: any;
    label: string;
    path: string;
    tourId?: string;
  }>;
}

const navGroups: NavGroup[] = [
  {
    groupName: 'MAIN',
    items: [
      { icon: Home, label: 'Home', path: '/' },
      { icon: Compass, label: 'Discover', path: '/discover', tourId: 'discover' },
      { icon: Target, label: 'Tracking', path: '/tracking', tourId: 'tracking' },
      { icon: MessageSquare, label: 'Chats', path: '/chats', tourId: 'chats' },
      { icon: Scan, label: 'Captures', path: '/captures' },
    ],
  },
  {
    groupName: 'WORKSPACE',
    items: [
      { icon: GitBranch, label: 'Workflows', path: '/workflows' },
    ],
  },
];

const footerNavItems: Array<{
  icon: any;
  label: string;
  path: string;
  tourId?: string;
  externalHref?: string;
}> = [
  { icon: HelpCircle, label: 'Help & Docs', path: '/docs', externalHref: 'https://docs.clnch.tech/' },
  { icon: Settings, label: 'Settings', path: '/settings', tourId: 'settings' },
];

function NavTooltip({ label, children, show }: { label: string; children: ReactNode; show: boolean; key?: any }) {
  const [visible, setVisible] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const triggerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!show) {
      setVisible(false);
    }
  }, [show]);

  const updatePosition = () => {
    if (triggerRef.current) {
      const rect = triggerRef.current.getBoundingClientRect();
      setCoords({
        top: rect.top + rect.height / 2,
        left: rect.right + 10,
      });
    }
  };

  const handleShow = () => {
    if (!show) return;
    updatePosition();
    setVisible(true);
  };

  const handleHide = () => {
    setVisible(false);
  };

  return (
    <div
      ref={triggerRef}
      className="relative flex items-center justify-center w-full"
      onMouseEnter={handleShow}
      onMouseLeave={handleHide}
      onFocus={handleShow}
      onBlur={handleHide}
    >
      {children}
      {show && visible && coords && (
        <div
          role="tooltip"
          className="fixed -translate-y-1/2 px-2.5 py-1 text-xs font-semibold rounded-md whitespace-nowrap z-[100] shadow-lg pointer-events-none transition-opacity duration-150 animate-fade-in"
          style={{
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            backgroundColor: 'var(--sidebar-popup-bg, #FFFFFF)',
            color: 'var(--sidebar-text-strong, #1F2937)',
            border: '1px solid var(--sidebar-border, #E5E7EB)',
            boxShadow: '0 4px 14px rgba(0, 0, 0, 0.10)',
          }}
        >
          {label}
          <div
            className="absolute right-full top-1/2 -translate-y-1/2 border-4 border-transparent"
            style={{ borderRightColor: 'var(--sidebar-popup-bg, #FFFFFF)' }}
          />
        </div>
      )}
    </div>
  );
}

function LogoutButton({ isOpen }: { isOpen: boolean }) {
  const { signOut } = useAuth();
  return (
    <button
      onClick={() => signOut()}
      className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm text-[#B42318] hover:bg-[#FEF3F2] hover:text-[#912018] transition-colors cursor-pointer rounded-xl ${
        !isOpen ? 'justify-center' : ''
      }`}
    >
      <LogOut className="w-4 h-4" />
      {isOpen && <span>Log out</span>}
    </button>
  );
}

export default function NavSidebar() {
  const { expanded, width, toggleExpanded } = useSidebar();
  const [profileOpen, setProfileOpen] = useState(false);
  const [recentsOpen, setRecentsOpen] = useState(false);
  const [recentsLoading, setRecentsLoading] = useState(false);
  const [recentChats, setRecentChats] = useState<ApplicationSession[]>([]);
  const [recentsCoords, setRecentsCoords] = useState<{ top: number; left: number } | null>(null);
  const profileRef = useRef<HTMLDivElement>(null);
  const chatsBtnRef = useRef<HTMLButtonElement>(null);
  const recentsMenuRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const { user, session } = useAuth();
  const userId = user?.id ?? null;
  const latestAccessTokenRef = useRef<string | undefined>(session?.access_token);
  latestAccessTokenRef.current = session?.access_token;
  const { profile: onboardingProfile } = useOnboarding();
  const [isAdminOperator, setIsAdminOperator] = useState(false);

  const loadRecentChats = async () => {
    setRecentsLoading(true);
    try {
      const list = await getRecentSessions(30);
      const pinnedIds = getPinnedSessionIds();
      const sorted = list
        .filter((s) => s.status !== 'archived')
        .sort((a, b) => {
          const ap = pinnedIds.includes(a.id);
          const bp = pinnedIds.includes(b.id);
          if (ap && !bp) return -1;
          if (!ap && bp) return 1;
          return new Date(b.last_active_at).getTime() - new Date(a.last_active_at).getTime();
        });
      setRecentChats(sorted);
    } catch {
      // Keep prior list on transient error
    } finally {
      setRecentsLoading(false);
    }
  };

  const updateRecentsPosition = () => {
    if (!chatsBtnRef.current) return;
    const rect = chatsBtnRef.current.getBoundingClientRect();
    const menuWidth = 264;
    const maxMenuHeight = 400;
    const left = Math.min(rect.right + 10, Math.max(12, window.innerWidth - menuWidth - 12));
    const top = Math.min(
      Math.max(12, rect.top - 10),
      Math.max(12, window.innerHeight - maxMenuHeight - 12)
    );
    setRecentsCoords({ top, left });
  };

  useEffect(() => {
    let active = true;
    const token = latestAccessTokenRef.current;
    if (!userId || !token) {
      setIsAdminOperator(false);
      return;
    }
    checkAdminAccess(token)
      .then((res) => {
        if (active) {
          setIsAdminOperator(Boolean(res.isAdmin));
        }
      })
      .catch(() => {
        if (active) setIsAdminOperator(false);
      });
    return () => {
      active = false;
    };
  }, [userId]);

  useEffect(() => {
    if (!userId) {
      setRecentChats([]);
      return;
    }
    void loadRecentChats();
  }, [userId]);

  useEffect(() => {
    function handleOutside(e: MouseEvent | TouchEvent) {
      const target = e.target as Node;
      if (profileRef.current && !profileRef.current.contains(target)) {
        setProfileOpen(false);
      }
      if (
        recentsOpen &&
        recentsMenuRef.current &&
        !recentsMenuRef.current.contains(target) &&
        chatsBtnRef.current &&
        !chatsBtnRef.current.contains(target)
      ) {
        setRecentsOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setRecentsOpen(false);
        setProfileOpen(false);
      }
    }
    function handleResize() {
      if (recentsOpen) {
        updateRecentsPosition();
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [recentsOpen]);

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    if (path === '/chats') {
      return location.pathname.startsWith('/chats') || location.pathname.startsWith('/chat/');
    }
    return location.pathname.startsWith(path);
  };

  const activeChatId = location.pathname.startsWith('/chats')
    ? new URLSearchParams(location.search).get('id')
    : location.pathname.startsWith('/chat/')
    ? location.pathname.replace('/chat/', '').split('/')[0]
    : null;

  const displayName =
    onboardingProfile.fullName ||
    onboardingProfile.preferredName ||
    user?.email?.split('@')[0] ||
    'User';

  return (
    <aside
      style={{
        width,
        transition: 'width 200ms cubic-bezier(0.4, 0, 0.2, 1)',
        backgroundColor: 'var(--sidebar-bg)',
        borderRight: '1px solid var(--sidebar-border)',
      }}
      className="fixed left-0 top-0 h-[100dvh] z-40 flex flex-col select-none"
    >
      {/* Brand & Chevron Expand/Collapse Control */}
      {expanded ? (
        <div className="flex items-center justify-between px-2.5 py-2.5 min-h-[54px] flex-shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              className="relative w-8 h-8 flex-shrink-0 rounded-lg flex items-center justify-center cursor-pointer hover:bg-cream-fill transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange"
              onClick={() => navigate('/')}
              aria-label="Clnch Home"
              title="Clnch Home"
            >
              <img
                src="/assets/aistudio/clnch-nav-plane.png"
                alt=""
                referrerPolicy="no-referrer"
                className="w-7 h-7 object-contain pointer-events-none select-none"
              />
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              aria-label="Clnch Home"
              className="inline-flex items-center font-editorial italic font-semibold text-[21px] leading-none tracking-[-0.015em] text-charcoal whitespace-nowrap cursor-pointer hover:text-burnt-orange transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange rounded"
            >
              Clnch
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              setRecentsOpen(false);
              setProfileOpen(false);
              toggleExpanded();
            }}
            aria-label="Collapse sidebar"
            aria-expanded={true}
            title="Collapse sidebar"
            className="min-w-[36px] min-h-[36px] p-1.5 rounded-lg text-slate hover:text-charcoal hover:bg-cream-fill transition-colors flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange cursor-pointer"
          >
            <ChevronsLeft className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 py-2.5 px-1.5 flex-shrink-0 min-h-[76px]">
          <NavTooltip label="Clnch Home" show={true}>
            <button
              type="button"
              className="relative w-8 h-8 flex-shrink-0 rounded-lg flex items-center justify-center cursor-pointer hover:bg-cream-fill transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange"
              onClick={() => navigate('/')}
              aria-label="Clnch Home"
            >
              <img
                src="/assets/aistudio/clnch-nav-plane.png"
                alt=""
                referrerPolicy="no-referrer"
                className="w-7 h-7 object-contain pointer-events-none select-none"
              />
            </button>
          </NavTooltip>
          <NavTooltip label="Expand sidebar" show={true}>
            <button
              type="button"
              onClick={() => {
                setRecentsOpen(false);
                setProfileOpen(false);
                toggleExpanded();
              }}
              aria-label="Expand sidebar"
              aria-expanded={false}
              className="min-w-[40px] min-h-[36px] p-1.5 rounded-lg text-slate hover:text-charcoal hover:bg-cream-fill transition-colors flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange cursor-pointer"
            >
              <ChevronsRight className="w-4 h-4" />
            </button>
          </NavTooltip>
        </div>
      )}

      <div className="mx-2.5 h-px flex-shrink-0 bg-gradient-to-r from-charcoal/14 via-charcoal/6 to-transparent" />

      {/* Main navigation groups */}
      <nav
        className="flex-1 px-2 py-2.5 space-y-3.5 overflow-y-auto no-scrollbar scrollbar-thin"
        aria-label="Sidebar Navigation"
      >
        {navGroups.map((group, gIdx) => (
          <div key={group.groupName || gIdx} className="space-y-0.5">
            {gIdx > 0 && (
              <div className="mx-1 mb-2.5 h-px bg-gradient-to-r from-charcoal/14 via-charcoal/6 to-transparent" />
            )}
            {expanded && group.groupName && (
              <div className="px-2 mb-1 text-[9px] font-bold text-slate/55 uppercase tracking-wider">
                {group.groupName}
              </div>
            )}
            {group.items.map(({ icon: Icon, label, path, tourId }) => {
              const active = isActive(path);
              const isChatsNav = path === '/chats';
              const highlighted = active || (isChatsNav && recentsOpen);
              return (
                <NavTooltip
                  key={path}
                  label={label}
                  show={!expanded && !(isChatsNav && recentsOpen)}
                >
                  <button
                    ref={isChatsNav ? chatsBtnRef : undefined}
                    type="button"
                    data-tour={tourId}
                    onClick={() => {
                      if (isChatsNav) {
                        setProfileOpen(false);
                        setRecentsOpen((prev) => {
                          const next = !prev;
                          if (next) {
                            updateRecentsPosition();
                            void loadRecentChats();
                          }
                          return next;
                        });
                        return;
                      }
                      setRecentsOpen(false);
                      navigate(path);
                    }}
                    aria-label={label}
                    aria-expanded={isChatsNav ? recentsOpen : undefined}
                    aria-haspopup={isChatsNav ? 'menu' : undefined}
                    aria-current={active ? 'page' : undefined}
                    style={{
                      color: highlighted
                        ? 'var(--sidebar-text-strong)'
                        : 'var(--sidebar-text)',
                      backgroundColor: active
                        ? 'var(--sidebar-active-bg)'
                        : highlighted
                        ? 'var(--sidebar-hover-bg)'
                        : 'transparent',
                      fontWeight: highlighted ? 600 : 500,
                      boxShadow: active ? 'inset 3px 0 0 var(--color-primary, #0066D6)' : 'none',
                    }}
                    onMouseEnter={(e) => {
                      if (!highlighted) {
                        e.currentTarget.style.backgroundColor = 'var(--sidebar-hover-bg)';
                        e.currentTarget.style.color = 'var(--sidebar-text-strong)';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!highlighted) {
                        e.currentTarget.style.backgroundColor = 'transparent';
                        e.currentTarget.style.color = 'var(--sidebar-text)';
                      }
                    }}
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-[13px] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer ${
                      !expanded ? 'justify-center' : ''
                    }`}
                  >
                    <Icon
                      className="w-[17px] h-[17px] flex-shrink-0"
                      style={{ color: active ? 'var(--color-primary, #0066D6)' : undefined }}
                      aria-hidden="true"
                    />
                    {expanded && (
                      <span className="whitespace-nowrap overflow-hidden truncate">{label}</span>
                    )}
                  </button>
                </NavTooltip>
              );
            })}
          </div>
        ))}
        {isAdminOperator && (
          <div className="space-y-0.5">
            <div className="mx-1 mb-2.5 h-px bg-gradient-to-r from-charcoal/14 via-charcoal/6 to-transparent" />
            {expanded && (
              <div className="px-2 mb-1 text-[9px] font-bold text-slate/55 uppercase tracking-wider">
                OPERATOR
              </div>
            )}
            <NavTooltip label="Usage Intelligence" show={!expanded}>
              <button
                type="button"
                onClick={() => navigate('/admin/usage')}
                aria-label="Usage Intelligence"
                aria-current={isActive('/admin/usage') ? 'page' : undefined}
                style={{
                  color: isActive('/admin/usage')
                    ? 'var(--sidebar-text-strong)'
                    : 'var(--sidebar-text)',
                  backgroundColor: isActive('/admin/usage')
                    ? 'var(--sidebar-active-bg)'
                    : 'transparent',
                  fontWeight: isActive('/admin/usage') ? 600 : 500,
                  boxShadow: isActive('/admin/usage')
                    ? 'inset 3px 0 0 var(--color-primary, #0066D6)'
                    : 'none',
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-[13px] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer hover:bg-cream-fill ${
                  !expanded ? 'justify-center' : ''
                }`}
              >
                <BarChart3
                  className="w-[17px] h-[17px] flex-shrink-0"
                  style={{
                    color: isActive('/admin/usage') ? 'var(--color-primary, #0066D6)' : undefined,
                  }}
                  aria-hidden="true"
                />
                {expanded && (
                  <span className="whitespace-nowrap overflow-hidden truncate">Usage Intelligence</span>
                )}
              </button>
            </NavTooltip>
          </div>
        )}
      </nav>

      {/* Support & Settings links + User profile / Account footer */}
      <div className="px-2 pb-3 pt-1 flex-shrink-0 space-y-0.5">
        <div className="mx-1 mb-2 h-px bg-gradient-to-r from-charcoal/14 via-charcoal/6 to-transparent" />

        {footerNavItems.map(({ icon: Icon, label, path, tourId, externalHref }) => {
          const active = !externalHref && isActive(path);
          if (externalHref) {
            return (
              <NavTooltip key={path} label={label} show={!expanded}>
                <a
                  href={externalHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={label}
                  style={{
                    color: 'var(--sidebar-text)',
                    backgroundColor: 'transparent',
                    fontWeight: 500,
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = 'var(--sidebar-hover-bg)';
                    e.currentTarget.style.color = 'var(--sidebar-text-strong)';
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                    e.currentTarget.style.color = 'var(--sidebar-text)';
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-[13px] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange cursor-pointer ${
                    !expanded ? 'justify-center' : ''
                  }`}
                >
                  <Icon className="w-[17px] h-[17px] flex-shrink-0" aria-hidden="true" />
                  {expanded && (
                    <span className="whitespace-nowrap overflow-hidden truncate">{label}</span>
                  )}
                </a>
              </NavTooltip>
            );
          }

          return (
            <NavTooltip key={path} label={label} show={!expanded}>
              <button
                type="button"
                data-tour={tourId}
                onClick={() => navigate(path)}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                style={{
                  color: active ? 'var(--sidebar-text-strong)' : 'var(--sidebar-text)',
                  backgroundColor: active ? 'var(--sidebar-active-bg)' : 'transparent',
                  fontWeight: active ? 600 : 500,
                  boxShadow: active ? 'inset 3px 0 0 var(--color-primary, #0066D6)' : 'none',
                }}
                onMouseEnter={(e) => {
                  if (!active) {
                    e.currentTarget.style.backgroundColor = 'var(--sidebar-hover-bg)';
                    e.currentTarget.style.color = 'var(--sidebar-text-strong)';
                  }
                }}
                onMouseLeave={(e) => {
                  if (!active) {
                    e.currentTarget.style.backgroundColor = 'transparent';
                    e.currentTarget.style.color = 'var(--sidebar-text)';
                  }
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-[13px] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer ${
                  !expanded ? 'justify-center' : ''
                }`}
              >
                <Icon
                  className="w-[17px] h-[17px] flex-shrink-0"
                  style={{ color: active ? 'var(--color-primary, #0066D6)' : undefined }}
                  aria-hidden="true"
                />
                {expanded && (
                  <span className="whitespace-nowrap overflow-hidden truncate">{label}</span>
                )}
              </button>
            </NavTooltip>
          );
        })}

        <div className="mx-1 my-2 h-px bg-gradient-to-r from-charcoal/14 via-charcoal/6 to-transparent" />

        <div ref={profileRef} className="relative">
          <NavTooltip label={displayName} show={!expanded && !profileOpen}>
            <button
              type="button"
              onClick={() => setProfileOpen(!profileOpen)}
              aria-label={`Account menu (${displayName})`}
              className={`w-full flex items-center gap-2 px-2 py-2 rounded-lg transition-colors hover:bg-cream-fill text-left cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange ${
                !expanded ? 'justify-center' : ''
              }`}
            >
              <div className="w-7 h-7 rounded-full bg-cream-fill border border-sage-accent/45 text-charcoal flex items-center justify-center font-bold text-xs flex-shrink-0">
                {(onboardingProfile.fullName?.[0] || user?.email?.[0] || 'U').toUpperCase()}
              </div>
              {expanded && (
                <div className="min-w-0 flex-1">
                  <span className="text-xs font-semibold text-charcoal block truncate leading-tight">
                    {displayName}
                  </span>
                  <span className="text-[10px] text-slate/60 block truncate leading-tight">
                    {user?.email || 'Active Workspace'}
                  </span>
                </div>
              )}
              {expanded && (
                <ChevronUp className={`w-3.5 h-3.5 text-slate/50 transition-transform ${profileOpen ? 'rotate-180' : ''}`} />
              )}
            </button>
          </NavTooltip>

          {profileOpen && (
            <div
              role="menu"
              aria-label="Profile options"
              className={`absolute bottom-full mb-2 w-48 rounded-2xl shadow-xl z-50 p-1.5 animate-fade-in ${
                expanded ? 'left-0' : 'left-full ml-2'
              }`}
              style={{
                backgroundColor: 'var(--sidebar-popup-bg)',
                border: '1px solid var(--sidebar-border)',
              }}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setProfileOpen(false);
                  navigate('/profile');
                }}
                className="w-full text-left px-3 py-2.5 rounded-xl text-[13px] font-medium text-charcoal hover:bg-cream-fill transition-colors flex items-center gap-2.5 cursor-pointer"
              >
                <User className="w-4 h-4 text-slate" />
                <span>View profile</span>
              </button>

              <div className="px-2 my-1" aria-hidden="true">
                <div className="recents-faded-dashes" />
              </div>

              <LogoutButton isOpen={true} />
            </div>
          )}
        </div>
      </div>

      {/* Floating Recents Menu for Chats Navigation Icon */}
      {recentsOpen && recentsCoords && (
        <div
          ref={recentsMenuRef}
          role="menu"
          aria-label="Recent chats"
          style={{
            top: `${recentsCoords.top}px`,
            left: `${recentsCoords.left}px`,
            backgroundColor: 'var(--sidebar-popup-bg)',
            border: '1px solid var(--sidebar-border)',
            boxShadow: '0 16px 40px rgba(0, 0, 0, 0.18)',
          }}
          className="fixed z-[95] w-[264px] rounded-2xl p-2 animate-fade-in select-none"
        >
          <div className="px-3 pt-1 pb-1">
            <span
              className="text-[12px] font-medium tracking-tight"
              style={{ color: 'var(--sidebar-text-muted)' }}
            >
              Recents
            </span>
          </div>

          <div className="px-2 my-1" aria-hidden="true">
            <div className="recents-faded-dashes" />
          </div>

          <div className="max-h-[340px] overflow-y-auto scrollbar-thin px-0.5 py-0.5 space-y-0.5">
            {recentsLoading && recentChats.length === 0 ? (
              <div className="space-y-1.5 px-1 py-1">
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="h-8 rounded-xl animate-pulse"
                    style={{ backgroundColor: 'var(--sidebar-hover-bg)' }}
                  />
                ))}
              </div>
            ) : recentChats.length === 0 ? (
              <div className="px-3 py-3 text-center space-y-2">
                <p
                  className="text-xs"
                  style={{ color: 'var(--sidebar-text-muted)' }}
                >
                  No recent chats yet.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setRecentsOpen(false);
                    navigate('/chats?new=1');
                  }}
                  className="w-full px-3 py-1.5 rounded-xl text-xs font-medium bg-primary hover:bg-primary-hover text-white transition-colors cursor-pointer"
                >
                  Start a new chat
                </button>
              </div>
            ) : (
              recentChats.map((chat) => {
                const chatTitle = chat.opportunity_title?.trim() || 'Untitled chat';
                const isSelected = activeChatId === chat.id;
                return (
                  <button
                    key={chat.id}
                    type="button"
                    role="menuitem"
                    title={chatTitle}
                    onClick={() => {
                      setRecentsOpen(false);
                      navigate(`/chats?id=${encodeURIComponent(chat.id)}`);
                    }}
                    style={{
                      color: isSelected
                        ? 'var(--sidebar-text-strong)'
                        : 'var(--sidebar-text-strong)',
                      backgroundColor: isSelected ? 'var(--sidebar-hover-bg)' : 'transparent',
                      fontWeight: isSelected ? 600 : 400,
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = 'var(--sidebar-hover-bg)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = isSelected
                        ? 'var(--sidebar-hover-bg)'
                        : 'transparent';
                    }}
                    className="w-full text-left px-3 py-2 rounded-xl text-[13px] transition-colors duration-150 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange"
                  >
                    <span className="block truncate whitespace-nowrap">{chatTitle}</span>
                  </button>
                );
              })
            )}
          </div>
        </div>
      )}
    </aside>
  );
}
