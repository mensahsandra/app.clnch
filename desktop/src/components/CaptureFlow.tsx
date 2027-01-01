import type { ScreenCapture } from "../lib/screen";
import type { ScrollProgress } from "../lib/scrollCapture";

interface CaptureFlowProps {
  capture: ScreenCapture | null;
  reading: boolean;
  progress: ScrollProgress | null;
  error: string | null;
  onStop: () => void;
  onScrollMore: () => void;
}

export default function CaptureFlow({
  capture,
  reading,
  progress,
  error,
  onStop,
  onScrollMore,
}: CaptureFlowProps) {
  if (!reading && !capture && !error) return null;

  return (
    <section className="mb-3 rounded-xl border border-[var(--accent)] bg-[var(--panel)] p-3">
      <div className="mb-2 flex items-center justify-between gap-2">
        <p className="text-[11px] uppercase tracking-[0.14em] text-[var(--accent-2)]">
          {reading ? "Reading screen" : "Screen capture"}
        </p>
        {reading && (
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-[var(--accent)]" title="Screen is being read" />
        )}
      </div>
      {reading && (
        <p className="mb-2 text-xs text-[var(--muted)]">
          CLNCH is reading the window you started this capture on. Scroll stops if you move the mouse or press Stop.
        </p>
      )}
      {progress && (
        <p className="mb-2 text-xs text-[var(--muted)]">
          Step {progress.step}/{progress.maxSteps} · {progress.chars} characters
          {progress.reason ? ` · stopped (${progress.reason})` : ""}
        </p>
      )}
      {capture && (
        <>
          <p className="text-xs text-[var(--muted)]">
            {capture.appName} · {capture.windowTitle}
            {capture.url ? ` · ${capture.url}` : ""}
          </p>
          <p className="mt-1 text-[11px] text-[var(--muted)]">
            Text from {capture.textSource} · {new Date(capture.capturedAtMs).toLocaleString()}
          </p>
          {capture.thumbnailDataUrl && (
            <img
              src={capture.thumbnailDataUrl}
              alt="Captured window thumbnail"
              className="mt-2 max-h-24 w-full rounded-md border border-[var(--border)] object-cover"
            />
          )}
          <p className="mt-2 max-h-24 overflow-auto text-xs leading-5">{capture.text}</p>
        </>
      )}
      {error && <p className="mt-2 text-xs text-[var(--danger)]">{error}</p>}
      <div className="mt-2 flex gap-2">
        {reading ? (
          <button
            type="button"
            onClick={onStop}
            className="rounded-md bg-[var(--danger)] px-2 py-1 text-[11px] text-white"
          >
            Stop
          </button>
        ) : (
          capture && (
            <button
              type="button"
              onClick={onScrollMore}
              className="rounded-md border border-[var(--border)] px-2 py-1 text-[11px]"
            >
              Scroll and read more
            </button>
          )
        )}
      </div>
    </section>
  );
}
