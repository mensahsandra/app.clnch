import type { ClipboardPayload, DockEdge } from "./types";

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export async function invokeCommand<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export async function listenEvent<T>(
  event: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  if (!isTauri()) return () => undefined;
  const { listen } = await import("@tauri-apps/api/event");
  const unlisten = await listen<T>(event, (e) => handler(e.payload));
  return unlisten;
}

export async function dockWindow(
  edge: DockEdge,
  expanded: boolean,
  reasonCardVisible = false,
): Promise<void> {
  if (!isTauri()) return;
  await invokeCommand("dock_window", {
    edge,
    expanded,
    reasonCardVisible,
  });
}

export async function beginWindowDrag(): Promise<void> {
  if (!isTauri()) return;
  await invokeCommand("begin_window_drag");
}

export async function updateWindowDrag(): Promise<void> {
  if (!isTauri()) return;
  await invokeCommand("update_window_drag");
}

export async function endWindowDrag(
  expanded: boolean,
  reasonCardVisible = false,
): Promise<{ edge: DockEdge; expanded: boolean }> {
  if (!isTauri()) return { edge: "right", expanded };
  return invokeCommand("end_window_drag", { expanded, reasonCardVisible });
}

export async function setClipboardMonitoring(enabled: boolean): Promise<boolean> {
  if (!isTauri()) return enabled;
  return invokeCommand("set_clipboard_monitoring", { enabled });
}

export async function clipboardMonitoringEnabled(): Promise<boolean> {
  if (!isTauri()) return true;
  return invokeCommand("clipboard_monitoring_enabled");
}

export async function readClipboard(): Promise<ClipboardPayload> {
  if (!isTauri()) {
    const text = await navigator.clipboard.readText();
    return {
      kind: "text",
      text,
      hasImage: false,
      charCount: text.length,
      capturedAtMs: Date.now(),
    };
  }
  return invokeCommand("read_clipboard");
}
