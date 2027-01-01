import { useEffect, useRef, type PointerEvent, type ReactNode } from "react";
import type { DockEdge, SavedItem } from "../lib/types";
import type { DueSoonItem } from "../lib/supabase";
import {
  beginWindowDrag,
  endWindowDrag,
  updateWindowDrag,
} from "../lib/tauri";

interface SidebarProps {
  edge: DockEdge;
  expanded: boolean;
  pinned: boolean;
  monitoring: boolean;
  signedInEmail: string | null;
  items: SavedItem[];
  dueSoon: DueSoonItem[];
  status: string | null;
  onExpand: () => void;
  onCollapse: () => void;
  onTogglePin: () => void;
  onToggleMonitoring: () => void;
  onCaptureNow: () => void;
  onCaptureScreen: () => void;
  onFillAssist: () => void;
  onCommand: (text: string) => void;
  screenReading: boolean;
  onDelete: (id: string) => void;
  onSignOut: () => void;
  onEdgeSnapped: (edge: DockEdge) => void;
  reasonCardVisible: boolean;
  children?: ReactNode;
}

function formatWhen(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function Sidebar({
  edge,
  expanded,
  pinned,
  monitoring,
  signedInEmail,
  items,
  dueSoon,
  status,
  onExpand,
  onCollapse,
  onTogglePin,
  onToggleMonitoring,
  onCaptureNow,
  onCaptureScreen,
  onFillAssist,
  onCommand,
  screenReading,
  onDelete,
  onSignOut,
  onEdgeSnapped,
  reasonCardVisible,
  children,
}: SidebarProps) {
  const commandRef = useRef<HTMLInputElement>(null);
  const dragging = useRef(false);
  const hoverTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
    };
  }, []);

  const vertical = edge === "left" || edge === "right";

  const onHandlePointerDown = async (event: PointerEvent<HTMLButtonElement>) => {
    event.preventDefault();
    dragging.current = true;
    (event.target as HTMLElement).setPointerCapture(event.pointerId);
    onExpand();
    await beginWindowDrag();
  };

  const onHandlePointerMove = async () => {
    if (!dragging.current) return;
    await updateWindowDrag();
  };

  const onHandlePointerUp = async () => {
    if (!dragging.current) return;
    dragging.current = false;
    const result = await endWindowDrag(true, reasonCardVisible);
    onEdgeSnapped(result.edge);
  };

  if (!expanded) {
    return (
      <button
        type="button"
        aria-label="Expand CLNCH sidebar"
        onMouseEnter={() => {
          hoverTimer.current = window.setTimeout(onExpand, 80);
        }}
        onMouseLeave={() => {
          if (hoverTimer.current) window.clearTimeout(hoverTimer.current);
        }}
        onClick={onExpand}
        className="flex h-full w-full items-center justify-center bg-[var(--peek)]"
      >
        <span
          className={`rounded-full bg-black/30 ${vertical ? "h-10 w-1" : "h-1 w-10"}`}
        />
      </button>
    );
  }

  return (
    <aside
      className="flex h-full w-full flex-col border border-[var(--border)] bg-[var(--bg)]"
      onMouseLeave={() => {
        if (!pinned && !reasonCardVisible && !dragging.current) onCollapse();
      }}
    >
      <header className="flex items-center gap-2 border-b border-[var(--border)] px-3 py-2">
        <button
          type="button"
          aria-label="Drag to reposition sidebar"
          onPointerDown={onHandlePointerDown}
          onPointerMove={onHandlePointerMove}
          onPointerUp={onHandlePointerUp}
          className="cursor-grab rounded-md border border-[var(--border)] px-2 py-1 text-xs text-[var(--muted)] active:cursor-grabbing"
        >
          Drag
        </button>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold tracking-tight">CLNCH</p>
          <p className="truncate text-[11px] text-[var(--muted)]">Honest memory</p>
        </div>
        <span
          className={`h-2.5 w-2.5 rounded-full ${
            screenReading ? "bg-[var(--accent)]" : monitoring ? "bg-[var(--ok)]" : "bg-[var(--muted)]"
          }`}
          title={
            screenReading
              ? "Screen is being read"
              : monitoring
                ? "Clipboard monitoring on"
                : "Clipboard monitoring paused"
          }
        />
        <button
          type="button"
          onClick={onTogglePin}
          className="rounded-md px-2 py-1 text-[11px] text-[var(--muted)]"
        >
          {pinned ? "Unpin" : "Pin"}
        </button>
      </header>

      <div className="flex flex-wrap items-center gap-2 border-b border-[var(--border)] px-3 py-2">
        <button
          type="button"
          onClick={onToggleMonitoring}
          className="rounded-md border border-[var(--border)] px-2 py-1 text-[11px]"
        >
          {monitoring ? "Pause monitoring" : "Resume monitoring"}
        </button>
        <button
          type="button"
          onClick={onCaptureNow}
          className="rounded-md bg-[var(--panel-2)] px-2 py-1 text-[11px]"
        >
          Capture clipboard
        </button>
        <button
          type="button"
          onClick={onCaptureScreen}
          className="rounded-md bg-[var(--panel-2)] px-2 py-1 text-[11px]"
        >
          Capture this
        </button>
        <button
          type="button"
          onClick={onFillAssist}
          className="rounded-md border border-[var(--border)] px-2 py-1 text-[11px]"
        >
          Help me fill this
        </button>
      </div>
      <form
        className="border-b border-[var(--border)] px-3 py-2"
        onSubmit={(event) => {
          event.preventDefault();
          const value = commandRef.current?.value ?? "";
          onCommand(value);
          if (commandRef.current) commandRef.current.value = "";
        }}
      >
        <input
          ref={commandRef}
          placeholder='Type "capture this" or "help me fill this"'
          className="w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1.5 text-xs"
        />
      </form>

      <div className="min-h-0 flex-1 overflow-auto px-3 py-2">
        {children}
        {status && <p className="mb-2 text-xs text-[var(--muted)]">{status}</p>}
        {dueSoon.length > 0 && (
          <div className="mb-3">
            <p className="mb-2 text-[11px] uppercase tracking-[0.14em] text-[var(--muted)]">
              Due soon
            </p>
            <ul className="space-y-1">
              {dueSoon.map((item) => (
                <li key={item.id} className="text-xs">
                  <span className="font-medium">{item.organisation}</span>
                  <span className="text-[var(--muted)]"> · {item.date || "date not found"}</span>
                  <div className="text-[var(--muted)]">{item.nextAction}</div>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="mb-2 text-[11px] uppercase tracking-[0.14em] text-[var(--muted)]">
          Saved items
        </p>
        {items.length === 0 ? (
          <p className="text-sm text-[var(--muted)]">
            Nothing saved yet. Copy a link or opportunity, then confirm a reason.
          </p>
        ) : (
          <ul className="space-y-2">
            {items.map((item) => (
              <li
                key={item.id}
                className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2"
              >
                <p className="text-[11px] text-[var(--muted)]">
                  {item.source} · {formatWhen(item.created_at)}
                  {item.synced ? "" : " · local"}
                </p>
                <p className="mt-1 text-sm leading-5">{item.reason}</p>
                <p className="mt-1 line-clamp-3 text-xs text-[var(--muted)]">{item.content}</p>
                {item.tags.length > 0 && (
                  <p className="mt-1 text-[10px] text-[var(--muted)]">{item.tags.join(" · ")}</p>
                )}
                <button
                  type="button"
                  onClick={() => onDelete(item.id)}
                  className="mt-2 text-[11px] text-[var(--danger)]"
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <footer className="border-t border-[var(--border)] px-3 py-2 text-[11px] text-[var(--muted)]">
        {signedInEmail ? (
          <div className="flex items-center justify-between gap-2">
            <span className="truncate">{signedInEmail}</span>
            <button type="button" onClick={onSignOut} className="text-[var(--text)]">
              Sign out
            </button>
          </div>
        ) : (
          <span>Sign in to sync saved items</span>
        )}
      </footer>
    </aside>
  );
}
