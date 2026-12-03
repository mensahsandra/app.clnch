import { useState, useRef, useEffect, type ReactNode } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Home,
  Compass,
  MessageSquare,
  FolderSearch,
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
} from 'lucide-react';
import { useSidebar } from '../context/SidebarContext';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { checkAdminAccess } from '../services/usageService';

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
      { icon: Compass, label: 'Discover', path: '/discover' },
      { icon: Target, label: 'Tracking', path: '/tracking', tourId: 'tracking' },
      { icon: FolderSearch, label: 'All', path: '/found', tourId: 'pipeline' },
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

const footerNavItems = [
  { icon: HelpCircle, label: 'Help & Docs', path: '/docs' },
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
      className={`w-full flex items-center gap-3 px-4 py-2.5 text-sm text-red-400 hover:bg-red-500/10 hover:text-red-300 transition-colors cursor-pointer ${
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
  const profileRef = useRef<HTMLDivElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const { user, session } = useAuth();
  const { profile: onboardingProfile } = useOnboarding();
  const [isAdminOperator, setIsAdminOperator] = useState(false);

  useEffect(() => {
    let active = true;
    const token = session?.access_token;
    if (!user || !token) {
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
  }, [user, session?.access_token]);

  useEffect(() => {
    function handleOutside(e: MouseEvent | TouchEvent) {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
    };
  }, []);

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

  const displayName =
    onboardingProfile.fullName ||
    onboardingProfile.preferredName ||
    user?.email?.split('@')[0] ||
    'User';

  return (
    <aside
      data-tour="discover"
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
              className="relative w-8 h-8 flex-shrink-0 rounded-lg overflow-hidden bg-[#0E242B] shadow-xs border border-[#1B3A44] cursor-pointer hover:border-[#0DDCF2]/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange"
              onClick={() => navigate('/')}
              aria-label="CLNCH Home"
              title="CLNCH Home"
            >
              <img
                src="/assets/aistudio/clnch-paper-plane-transparent_d0c5ef19.png"
                alt=""
                referrerPolicy="no-referrer"
                className="w-[69px] h-[62px] max-w-none absolute left-[-25px] top-[-20.5px] pointer-events-none select-none"
              />
            </button>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="font-bold text-charcoal text-[14px] tracking-[0.16em] uppercase whitespace-nowrap overflow-hidden cursor-pointer hover:text-burnt-orange transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange rounded"
            >
              CLNCH
            </button>
          </div>
          <button
            type="button"
            onClick={toggleExpanded}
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
          <NavTooltip label="CLNCH Home" show={true}>
            <button
              type="button"
              className="relative w-8 h-8 flex-shrink-0 rounded-lg overflow-hidden bg-[#0E242B] shadow-xs border border-[#1B3A44] cursor-pointer hover:border-[#0DDCF2]/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange"
              onClick={() => navigate('/')}
              aria-label="CLNCH Home"
            >
              <img
                src="/assets/aistudio/clnch-paper-plane-transparent_d0c5ef19.png"
                alt=""
                referrerPolicy="no-referrer"
                className="w-[69px] h-[62px] max-w-none absolute left-[-25px] top-[-20.5px] pointer-events-none select-none"
              />
            </button>
          </NavTooltip>
          <NavTooltip label="Expand sidebar" show={true}>
            <button
              type="button"
              onClick={toggleExpanded}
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
              return (
                <NavTooltip key={path} label={label} show={!expanded}>
                  <button
                    type="button"
                    data-tour={tourId}
                    onClick={() => navigate(path)}
                    aria-label={label}
                    aria-current={active ? 'page' : undefined}
                    style={{
                      color: active ? 'var(--color-accent)' : 'var(--sidebar-text)',
                      backgroundColor: active
                        ? 'var(--color-accent-subtle, rgba(244,115,22,0.12))'
                        : 'transparent',
                      fontWeight: active ? 600 : 500,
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
                    className={`w-full flex items-center gap-2.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-[13px] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange cursor-pointer ${
                      !expanded ? 'justify-center' : ''
                    }`}
                  >
                    <Icon className="w-[17px] h-[17px] flex-shrink-0" aria-hidden="true" />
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
                  color: isActive('/admin/usage') ? 'var(--color-accent)' : 'var(--sidebar-text)',
                  backgroundColor: isActive('/admin/usage')
                    ? 'var(--color-accent-subtle, rgba(244,115,22,0.12))'
                    : 'transparent',
                  fontWeight: isActive('/admin/usage') ? 600 : 500,
                }}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-[13px] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange cursor-pointer hover:bg-cream-fill ${
                  !expanded ? 'justify-center' : ''
                }`}
              >
                <BarChart3 className="w-[17px] h-[17px] flex-shrink-0" aria-hidden="true" />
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

        {footerNavItems.map(({ icon: Icon, label, path, tourId }) => {
          const active = isActive(path);
          return (
            <NavTooltip key={path} label={label} show={!expanded}>
              <button
                type="button"
                data-tour={tourId}
                onClick={() => navigate(path)}
                aria-label={label}
                aria-current={active ? 'page' : undefined}
                style={{
                  color: active ? 'var(--color-accent)' : 'var(--sidebar-text)',
                  backgroundColor: active
                    ? 'var(--color-accent-subtle, rgba(244,115,22,0.12))'
                    : 'transparent',
                  fontWeight: active ? 600 : 500,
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
                className={`w-full flex items-center gap-2.5 px-2.5 py-2.5 sm:py-2 rounded-lg text-[13px] transition-colors duration-150 focus:outline-none focus-visible:ring-2 focus-visible:ring-burnt-orange cursor-pointer ${
                  !expanded ? 'justify-center' : ''
                }`}
              >
                <Icon className="w-[17px] h-[17px] flex-shrink-0" aria-hidden="true" />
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
              <div className="w-7 h-7 rounded-full bg-burnt-orange/15 border border-burnt-orange/30 text-burnt-orange flex items-center justify-center font-bold text-xs flex-shrink-0">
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
              className={`absolute bottom-full mb-2 w-48 rounded-xl shadow-xl z-50 py-1.5 animate-fade-in ${
                expanded ? 'left-0' : 'left-full ml-2'
              }`}
              style={{
                backgroundColor: 'var(--sidebar-popup-bg)',
                border: '1px solid var(--sidebar-border)',
              }}
            >
              <div className="px-3 py-2 border-b border-card-border/60">
                <p className="text-xs font-bold text-charcoal truncate">
                  {onboardingProfile.fullName || 'User Profile'}
                </p>
                <p className="text-[10px] text-slate/70 truncate">{user?.email}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen(false);
                  navigate('/settings');
                }}
                className="w-full text-left px-3 py-2 text-xs text-charcoal hover:bg-cream-fill transition-colors flex items-center gap-2 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5 text-slate" />
                <span>Account & Preferences</span>
              </button>
              <LogoutButton isOpen={true} />
            </div>
          )}
        </div>
      </div>
    </aside>
  );
}
