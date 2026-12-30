import { useState, useRef, useEffect, type CSSProperties } from 'react';
import {
  Bell,
  CalendarClock,
  Check,
  CheckCheck,
  GitBranch,
  Globe,
  Sparkles,
} from 'lucide-react';

export type NotificationKind = 'reminder' | 'deadline' | 'update' | 'workflow';

export interface NotificationEntry {
  id: string;
  title: string;
  meta: string;
  kind: NotificationKind;
  urgent?: boolean;
  to: string;
  reminderId?: string;
}

interface NotificationsMenuProps {
  items: NotificationEntry[];
  readIds: string[];
  onSelectNotification: (item: NotificationEntry) => void;
  onMarkAllRead: () => void;
  onCompleteReminder?: (reminderId: string) => void;
  onManageAll: () => void;
}

function NotificationMarqueeText({ text, isRead }: { text: string; isRead: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLSpanElement>(null);
  const [overflowPx, setOverflowPx] = useState(0);
  const [textWidth, setTextWidth] = useState(0);

  const measure = () => {
    const container = containerRef.current;
    const ruler = measureRef.current;
    if (!container || !ruler) return;
    const measuredWidth = ruler.scrollWidth;
    const diff = measuredWidth - container.clientWidth;
    setOverflowPx(diff > 4 ? diff : 0);
    setTextWidth(measuredWidth);
  };

  useEffect(() => {
    measure();
    const observer =
      typeof ResizeObserver !== 'undefined' && containerRef.current
        ? new ResizeObserver(measure)
        : null;
    if (observer && containerRef.current) {
      observer.observe(containerRef.current);
    }
    window.addEventListener('resize', measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', measure);
    };
  }, [text]);

  const durationSec = overflowPx > 0 ? Math.max(4.5, (textWidth + 40) / 42) : 0;

  return (
    <div
      ref={containerRef}
      onMouseEnter={measure}
      onFocus={measure}
      title={text}
      className={`relative w-full overflow-hidden whitespace-nowrap text-[13px] leading-snug ${
        isRead ? 'font-medium text-charcoal/70' : 'font-semibold text-charcoal'
      }`}
    >
      {/* Hidden ruler to measure true unwrapped text width */}
      <span
        ref={measureRef}
        aria-hidden="true"
        className="absolute invisible pointer-events-none whitespace-nowrap"
      >
        {text}
      </span>

      {overflowPx > 0 ? (
        <span
          className="notification-marquee-track"
          style={
            {
              '--marquee-duration': `${durationSec.toFixed(2)}s`,
            } as CSSProperties
          }
        >
          <span className="notification-marquee-primary">{text}</span>
          <span className="notification-marquee-clone" aria-hidden="true">
            {text}
          </span>
        </span>
      ) : (
        <span className="block truncate">{text}</span>
      )}
    </div>
  );
}

function getKindIcon(kind: NotificationKind, urgent?: boolean) {
  switch (kind) {
    case 'deadline':
      return (
        <CalendarClock
          className={`w-4 h-4 ${urgent ? 'text-warm-accent' : 'text-primary'}`}
          aria-hidden="true"
        />
      );
    case 'update':
      return <Globe className="w-4 h-4 text-primary" aria-hidden="true" />;
    case 'workflow':
      return <GitBranch className="w-4 h-4 text-warm-accent" aria-hidden="true" />;
    default:
      return (
        <Bell
          className={`w-4 h-4 ${urgent ? 'text-warm-accent' : 'text-body'}`}
          aria-hidden="true"
        />
      );
  }
}

export default function NotificationsMenu({
  items,
  readIds,
  onSelectNotification,
  onMarkAllRead,
  onCompleteReminder,
  onManageAll,
}: NotificationsMenuProps) {
  const readSet = new Set(readIds);
  const unreadCount = items.filter((item) => !readSet.has(item.id)).length;

  return (
    <div
      role="menu"
      aria-label="Notifications"
      className="absolute right-0 top-full mt-2 w-[min(340px,calc(100vw-1.75rem))] rounded-2xl bg-card-white border border-card-border shadow-[0_16px_40px_rgba(23,59,53,0.14)] z-50 overflow-hidden animate-fade-in"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-4 pt-3.5 pb-2.5">
        <div className="flex items-baseline gap-2 min-w-0">
          <h3 className="text-[13.5px] font-bold text-charcoal tracking-tight">
            Notifications
          </h3>
          {unreadCount > 0 && (
            <span className="text-[11px] font-semibold text-warm-accent tabular-nums whitespace-nowrap">
              {unreadCount} unread
            </span>
          )}
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-primary hover:underline whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded px-1 py-0.5"
          >
            <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Mark all read</span>
          </button>
        )}
      </div>

      <div className="px-3" aria-hidden="true">
        <div className="capture-faded-dashes" />
      </div>

      {/* Notifications List */}
      <div className="max-h-[320px] overflow-y-auto scrollbar-thin divide-y divide-card-border/75">
        {items.length === 0 ? (
          <div className="px-4 py-7 text-center space-y-2">
            <div className="w-9 h-9 rounded-full bg-cream-fill text-primary flex items-center justify-center mx-auto">
              <Sparkles className="w-4 h-4" aria-hidden="true" />
            </div>
            <p className="text-xs font-semibold text-charcoal">
              You&apos;re all caught up
            </p>
            <p className="text-[11.5px] text-slate leading-relaxed">
              Pending reminders, approaching deadlines, and page updates will show up here.
            </p>
          </div>
        ) : (
          items.map((item) => {
            const isRead = readSet.has(item.id);
            return (
              <div
                key={item.id}
                className={`notification-menu-item group flex items-center gap-2.5 px-3.5 py-2.5 transition-colors ${
                  isRead
                    ? 'bg-transparent hover:bg-cream'
                    : 'bg-cream-fill/55 hover:bg-cream-fill/85'
                }`}
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => onSelectNotification(item)}
                  className="flex-1 min-w-0 flex items-start gap-2.5 text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-lg py-0.5"
                >
                  <span
                    className={`mt-0.5 w-8 h-8 rounded-xl flex items-center justify-center flex-shrink-0 border ${
                      item.urgent
                        ? 'bg-warm-accent/12 border-warm-accent/35'
                        : 'bg-cream border-card-border'
                    }`}
                  >
                    {getKindIcon(item.kind, item.urgent)}
                  </span>

                  <div className="flex-1 min-w-0 space-y-0.5">
                    <NotificationMarqueeText text={item.title} isRead={isRead} />
                    <p className="text-[11px] text-slate truncate tabular-nums">
                      {item.meta}
                    </p>
                  </div>
                </button>

                {item.reminderId && onCompleteReminder && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onCompleteReminder(item.reminderId!);
                    }}
                    title="Mark reminder complete"
                    aria-label={`Mark ${item.title} complete`}
                    className="w-7 h-7 rounded-lg border border-card-border bg-card-white text-slate hover:text-primary hover:border-sage-accent hover:bg-cream-fill flex items-center justify-center flex-shrink-0 transition-colors cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Footer */}
      <div className="px-3.5 py-2.5 border-t border-card-border bg-cream/85 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onManageAll}
          className="text-xs font-semibold text-primary hover:underline whitespace-nowrap cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded px-1 py-0.5"
        >
          Manage reminders
        </button>
        <span className="text-[11px] text-slate tabular-nums whitespace-nowrap">
          {items.length} {items.length === 1 ? 'item' : 'items'}
        </span>
      </div>
    </div>
  );
}
