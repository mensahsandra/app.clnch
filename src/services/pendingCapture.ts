export interface PendingCapturePayload {
  why?: string;
  attachments?: Array<{ name?: string; type?: string; dataUrl?: string }>;
  sourceUrl?: string;
  title?: string;
}

const PREFIX = 'clnch_pending_capture_v1:';

export function savePendingCapture(sessionId: string, payload: PendingCapturePayload): void {
  try {
    sessionStorage.setItem(`${PREFIX}${sessionId}`, JSON.stringify(payload));
  } catch {
    /* ignore */
  }
}

export function takePendingCapture(sessionId: string): PendingCapturePayload | null {
  try {
    const raw = sessionStorage.getItem(`${PREFIX}${sessionId}`);
    if (!raw) return null;
    sessionStorage.removeItem(`${PREFIX}${sessionId}`);
    return JSON.parse(raw) as PendingCapturePayload;
  } catch {
    return null;
  }
}
