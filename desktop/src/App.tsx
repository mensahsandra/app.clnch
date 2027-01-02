import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import CaptureFlow from "./components/CaptureFlow";
import EvaluationPanel from "./components/EvaluationPanel";
import FillAssistant from "./components/FillAssistant";
import ReasonCard from "./components/ReasonCard";
import Sidebar from "./components/Sidebar";
import {
  evaluateOpportunity,
  saveAcceptedEvaluation,
  type EvaluateResponse,
} from "./lib/evaluate";
import { commandIntent, detectFieldsFromText, mergeDetectedFields } from "./lib/formDetect";
import type { DetectedField } from "./lib/fillGate";
import { classifyClipboard, classifyImage, classifyScreenCapture, isOpportunityCapture } from "./lib/rules";
import {
  confirmOpportunityDraft,
  extractOpportunityDraft,
  type DesktopSuggestion,
} from "./lib/extract";
import {
  captureScreenFrame,
  pointerLocation,
  scrollCaptureTarget,
  startScreenSession,
  stopScreenSession,
  type ScreenCapture,
} from "./lib/screen";
import {
  MAX_SCROLL_STEPS,
  shouldStopScroll,
  stitchTextChunks,
  type ScrollProgress,
} from "./lib/scrollCapture";
import {
  deleteItem,
  getSession,
  insertItem,
  isSupabaseConfigured,
  listDueSoon,
  listItems,
  saveTrackerFromEvaluation,
  signInWithPassword,
  signOut,
  supabase,
  type DueSoonItem,
} from "./lib/supabase";
import {
  loadLocalItems,
  loadPrefs,
  saveLocalItems,
  savePrefs,
  type DesktopPrefs,
} from "./lib/storage";
import {
  clipboardMonitoringEnabled,
  dockWindow,
  isTauri,
  listenEvent,
  readClipboard,
  setClipboardMonitoring,
} from "./lib/tauri";
import type {
  ClipboardPayload,
  DockEdge,
  PendingCapture,
  SavedItem,
} from "./lib/types";

function mergeItems(remote: SavedItem[], local: SavedItem[]): SavedItem[] {
  const byId = new Map<string, SavedItem>();
  for (const item of [...remote, ...local]) {
    if (!byId.has(item.id)) byId.set(item.id, item);
  }
  return [...byId.values()].sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

export default function App() {
  const [prefs, setPrefs] = useState<DesktopPrefs>({
    edge: "right",
    expanded: true,
    pinned: true,
  });
  const [ready, setReady] = useState(false);
  const [monitoring, setMonitoring] = useState(true);
  const [pending, setPending] = useState<PendingCapture | null>(null);
  const [sensitiveNotice, setSensitiveNotice] = useState<string | null>(null);
  const [sensitivePayload, setSensitivePayload] = useState<string | null>(null);
  const [items, setItems] = useState<SavedItem[]>([]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [evaluating, setEvaluating] = useState(false);
  const [evaluationResult, setEvaluationResult] = useState<EvaluateResponse | null>(null);
  const [evalNotes, setEvalNotes] = useState("");
  const [evalReason, setEvalReason] = useState("");
  const [dueSoon, setDueSoon] = useState<DueSoonItem[]>([]);
  const [screenReading, setScreenReading] = useState(false);
  const [screenCapture, setScreenCapture] = useState<ScreenCapture | null>(null);
  const [scrollProgress, setScrollProgress] = useState<ScrollProgress | null>(null);
  const [captureError, setCaptureError] = useState<string | null>(null);
  const [fillFields, setFillFields] = useState<DetectedField[] | null>(null);
  const [fillPageText, setFillPageText] = useState("");
  const [fillSource, setFillSource] = useState("");
  const [extractSuggestion, setExtractSuggestion] = useState<DesktopSuggestion | null>(null);
  const [extractAlreadySaved, setExtractAlreadySaved] = useState(false);
  const [extracting, setExtracting] = useState(false);
  const stopCaptureRef = useRef(false);
  const runScreenCaptureRef = useRef<(scrollMore: boolean) => Promise<void>>(async () => undefined);

  const persistPrefs = useCallback(async (next: DesktopPrefs) => {
    setPrefs(next);
    await savePrefs(next);
  }, []);

  const refreshItems = useCallback(async () => {
    const local = loadLocalItems();
    if (!isSupabaseConfigured) {
      setItems(local);
      return;
    }
    try {
      const session = await getSession();
      if (!session) {
        setItems(local);
        return;
      }
      const remote = await listItems();
      setItems(mergeItems(remote, local.filter((item) => !item.synced)));
    } catch (err) {
      setItems(local);
      setStatus(err instanceof Error ? err.message : "Could not load saved items.");
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const loaded = await loadPrefs();
      if (cancelled) return;
      // Start expanded so the first launch is demoable; persist after that.
      const next = { ...loaded, expanded: true };
      setPrefs(next);
      setReady(true);
      await dockWindow(next.edge, next.expanded || true, false);
      if (isTauri()) {
        setMonitoring(await clipboardMonitoringEnabled());
      }
      try {
        const session = await getSession();
        setUserEmail(session?.user.email ?? null);
      } catch {
        setUserEmail(null);
      }
      await refreshItems();
      try {
        setDueSoon(await listDueSoon());
      } catch {
        setDueSoon([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshItems]);

  useEffect(() => {
    if (!ready) return;
    void dockWindow(prefs.edge, prefs.expanded, Boolean(pending || sensitiveNotice));
  }, [prefs.edge, prefs.expanded, pending, sensitiveNotice, ready]);

  const openCapture = useCallback((payload: ClipboardPayload, source: "clipboard" | "manual") => {
    setError(null);
    setSensitiveNotice(null);
    setSensitivePayload(null);

    if (payload.kind === "image" || payload.hasImage) {
      setPending({
        content: "[clipboard image — contents are not uploaded unless you save a reason]",
        source,
        classification: classifyImage(),
        sensitiveOverride: false,
      });
      setPrefs((prev) => ({ ...prev, expanded: true }));
      return;
    }

    const text = payload.text ?? "";
    const classification = classifyClipboard(text);
    if (classification.isSecret && source === "clipboard") {
      setSensitiveNotice(
        `Sensitive content ignored (${classification.secretLabels.join(", ")}).`,
      );
      setSensitivePayload(text);
      setPrefs((prev) => ({ ...prev, expanded: true }));
      return;
    }
    if (!classification.matched && source === "clipboard") {
      return;
    }
    setPending({
      content: text,
      source,
      classification: classification.matched
        ? classification
        : {
            matched: true,
            kind: "none",
            suggestedReason: "",
            tags: ["manual"],
            isSecret: false,
            secretLabels: [],
          },
      sensitiveOverride: classification.isSecret,
    });
    setPrefs((prev) => ({ ...prev, expanded: true }));
  }, []);

  useEffect(() => {
    const unlisteners: Array<() => void> = [];
    (async () => {
      unlisteners.push(
        await listenEvent<ClipboardPayload>("clipboard-changed", (payload) => {
          openCapture(payload, "clipboard");
        }),
      );
      unlisteners.push(
        await listenEvent<boolean>("clipboard-monitoring", (enabled) => {
          setMonitoring(enabled);
        }),
      );
      unlisteners.push(
        await listenEvent("capture-this", () => {
          void runScreenCaptureRef.current(false);
        }),
      );
      unlisteners.push(
        await listenEvent("toggle-sidebar", () => {
          setPrefs((prev) => {
            const next = { ...prev, expanded: !prev.expanded, pinned: !prev.expanded };
            void savePrefs(next);
            return next;
          });
        }),
      );
      unlisteners.push(
        await listenEvent("toggle-sidebar-force-expand", () => {
          setPrefs((prev) => {
            const next = { ...prev, expanded: true };
            void savePrefs(next);
            return next;
          });
        }),
      );
      unlisteners.push(
        await listenEvent<DockEdge>("sidebar-edge-changed", (edge) => {
          setPrefs((prev) => {
            const next = { ...prev, edge };
            void savePrefs(next);
            return next;
          });
        }),
      );
    })();

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserEmail(session?.user.email ?? null);
      void refreshItems();
    });

    return () => {
      unlisteners.forEach((fn) => fn());
      data.subscription.unsubscribe();
    };
  }, [openCapture, refreshItems]);

  useEffect(() => {
    setExtractSuggestion(null);
    setExtractAlreadySaved(false);
    if (!pending || !userEmail || !isOpportunityCapture(pending.classification, pending.content)) {
      return;
    }
    let cancelled = false;
    setExtracting(true);
    const urlMatch = pending.content.match(/\bhttps?:\/\/[^\s<>"']+/i);
    void extractOpportunityDraft(pending.content, urlMatch?.[0])
      .then((result) => {
        if (cancelled) return;
        setExtractSuggestion(result.suggestion || null);
        setExtractAlreadySaved(Boolean(result.alreadySaved));
      })
      .catch(() => {
        if (!cancelled) setExtractSuggestion(null);
      })
      .finally(() => {
        if (!cancelled) setExtracting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [pending, userEmail]);

  const handleSave = async (reason: string) => {
    if (!pending) return;
    setSaving(true);
    setError(null);
    const localItem: SavedItem = {
      id: crypto.randomUUID(),
      content: pending.content,
      reason,
      source: pending.source,
      created_at: new Date().toISOString(),
      user_id: null,
      tags: pending.classification.tags,
      synced: false,
    };

    try {
      let stored = localItem;
      if (isSupabaseConfigured && userEmail) {
        stored = await insertItem({
          content: pending.content,
          reason,
          source:
            pending.source === "screen"
              ? `screen · ${pending.appName || "app"} · ${pending.windowTitle || "window"}`
              : pending.source,
          tags: pending.classification.tags,
        });
      } else if (isSupabaseConfigured && !userEmail) {
        setError("Sign in to save this to CLNCH. The item was kept locally.");
      }
      const nextLocal = [stored, ...loadLocalItems().filter((item) => item.id !== stored.id)];
      saveLocalItems(nextLocal);
      if (extractSuggestion && !extractAlreadySaved && userEmail) {
        try {
          await confirmOpportunityDraft(reason, extractSuggestion);
          setDueSoon(await listDueSoon());
        } catch {
          /* tracker confirm is optional if the API is unavailable */
        }
      }
      setPending(null);
      setExtractSuggestion(null);
      setExtractAlreadySaved(false);
      await refreshItems();
    } catch (err) {
      const nextLocal = [localItem, ...loadLocalItems()];
      saveLocalItems(nextLocal);
      setItems(mergeItems([], nextLocal));
      setError(err instanceof Error ? err.message : "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    saveLocalItems(loadLocalItems().filter((item) => item.id !== id));
    try {
      if (isSupabaseConfigured && userEmail && !id.startsWith("local-")) {
        await deleteItem(id);
      }
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Delete failed.");
    }
    await refreshItems();
  };

  const handleEvaluate = async (reason: string) => {
    if (!pending) return;
    setEvaluating(true);
    setError(null);
    setEvalReason(reason);
    try {
      const urlMatch = pending.content.match(/\bhttps?:\/\/[^\s<>"']+/i);
      const result = await evaluateOpportunity({
        reason,
        content: pending.content,
        sourceUrl: urlMatch?.[0],
      });
      setEvaluationResult(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Evaluation failed.");
    } finally {
      setEvaluating(false);
    }
  };

  const handleAcceptEvaluation = async () => {
    if (!pending || !evaluationResult) return;
    setSaving(true);
    setError(null);
    try {
      await saveAcceptedEvaluation({
        reason: evalReason || pending.classification.suggestedReason,
        content: evaluationResult.retrievedText || pending.content,
        source: pending.source,
        tags: pending.classification.tags,
        sourceUrl: evaluationResult.sourceUrl,
        contentHash: evaluationResult.contentHash,
        evaluation: evaluationResult.evaluation,
        userEdits: evalNotes.trim() ? { notes: evalNotes.trim() } : undefined,
      });
      setPending(null);
      setEvaluationResult(null);
      setEvalNotes("");
      await refreshItems();
      if (userEmail) {
        try {
          await saveTrackerFromEvaluation({
            organisation: "From desktop capture",
            programme: (evaluationResult.retrievedText || pending.content).slice(0, 80),
            reason: evalReason || pending.classification.suggestedReason,
            url: evaluationResult.sourceUrl,
          });
          setDueSoon(await listDueSoon());
        } catch {
          /* tracker save is optional if migration 020 is not applied yet */
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the evaluation.");
    } finally {
      setSaving(false);
    }
  };

  const handleCaptureNow = async () => {
    try {
      const payload = await readClipboard();
      openCapture(payload, "manual");
    } catch (err) {
      setStatus(err instanceof Error ? err.message : "Clipboard is empty.");
    }
  };

  const finishScreenCapture = useCallback((capture: ScreenCapture, text: string) => {
    const classification = classifyScreenCapture(text);
    setPending({
      content: text,
      source: "screen",
      classification: classification.matched
        ? classification
        : {
            matched: true,
            kind: "none",
            suggestedReason: "",
            tags: ["screen"],
            isSecret: classification.isSecret,
            secretLabels: classification.secretLabels,
          },
      sensitiveOverride: classification.isSecret,
      thumbnailDataUrl: capture.thumbnailDataUrl,
      windowTitle: capture.windowTitle,
      appName: capture.appName,
      sourceUrl: capture.url,
      capturedAt: new Date(capture.capturedAtMs).toISOString(),
      persistUntilDecision: true,
    });
    setPrefs((prev) => ({ ...prev, expanded: true }));
  }, []);

  const runScreenCapture = useCallback(
    async (scrollMore: boolean) => {
      stopCaptureRef.current = false;
      setCaptureError(null);
      setScreenReading(true);
      setFillFields(null);
      setPrefs((prev) => ({ ...prev, expanded: true }));
      const chunks: string[] = screenCapture && scrollMore ? [screenCapture.text] : [];
      try {
        await startScreenSession();
        const origin = await pointerLocation();
        let lastText = chunks[0] ?? "";
        let latest = screenCapture;
        const maxSteps = scrollMore ? MAX_SCROLL_STEPS : 1;
        for (let step = 1; step <= maxSteps; step += 1) {
          if (stopCaptureRef.current) {
            setScrollProgress({
              step,
              maxSteps,
              chars: lastText.length,
              stopped: true,
              reason: "user-stop",
            });
            break;
          }
          if (step > 1) {
            await scrollCaptureTarget(origin ?? undefined);
            await new Promise((resolve) => window.setTimeout(resolve, 280));
          }
          const frame = await captureScreenFrame();
          latest = frame;
          const stitched = stitchTextChunks([...chunks, frame.text]);
          const stop = shouldStopScroll({
            step,
            userStopped: stopCaptureRef.current,
            previousText: lastText,
            nextText: frame.text,
            maxSteps,
          });
          chunks.push(frame.text);
          lastText = stitched;
          setScreenCapture({ ...frame, text: stitched });
          setScrollProgress({
            step,
            maxSteps,
            chars: stitched.length,
            stopped: Boolean(scrollMore && stop.stop && step > 1),
            reason: scrollMore ? stop.reason : undefined,
          });
          if (!scrollMore || (step > 1 && stop.stop)) break;
        }
        if (latest) {
          const text = stitchTextChunks(chunks.length ? chunks : [latest.text]);
          setScreenCapture({ ...latest, text });
          finishScreenCapture(latest, text);
        }
      } catch (err) {
        setCaptureError(err instanceof Error ? err.message : "Screen capture failed.");
      } finally {
        await stopScreenSession();
        setScreenReading(false);
      }
    },
    [finishScreenCapture, screenCapture],
  );
  runScreenCaptureRef.current = runScreenCapture;

  const runFillAssist = useCallback(async () => {
    setCaptureError(null);
    setScreenReading(true);
    setPending(null);
    setPrefs((prev) => ({ ...prev, expanded: true }));
    try {
      await startScreenSession();
      const frame = await captureScreenFrame();
      setScreenCapture(frame);
      const fields = mergeDetectedFields(frame.fields, detectFieldsFromText(frame.text));
      if (fields.length === 0) {
        setCaptureError("No questions or input boxes were found on this screen.");
        return;
      }
      setFillFields(fields);
      setFillPageText(frame.text);
      setFillSource(frame.url || `${frame.appName} · ${frame.windowTitle}`);
    } catch (err) {
      setCaptureError(err instanceof Error ? err.message : "Could not read the form.");
    } finally {
      await stopScreenSession();
      setScreenReading(false);
    }
  }, []);

  const handleCommand = (text: string) => {
    const intent = commandIntent(text);
    if (intent === "capture") {
      void runScreenCapture(false);
      return;
    }
    if (intent === "fill") {
      void runFillAssist();
      return;
    }
    setStatus('Type "capture this" or "help me fill this".');
  };

  const authForm = useMemo(() => {
    if (userEmail) return null;
    return (
      <form
        className="mb-3 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2"
        onSubmit={async (event) => {
          event.preventDefault();
          setAuthBusy(true);
          setStatus(null);
          try {
            const user = await signInWithPassword(email.trim(), password);
            setUserEmail(user.email ?? email.trim());
            setPassword("");
            await refreshItems();
          } catch (err) {
            setStatus(err instanceof Error ? err.message : "Sign-in failed.");
          } finally {
            setAuthBusy(false);
          }
        }}
      >
        <p className="mb-2 text-xs text-[var(--muted)]">
          Sign in with your CLNCH email and password. Saves stay inspectable and deletable.
        </p>
        {!isSupabaseConfigured && (
          <p className="mb-2 text-xs text-[var(--accent-2)]">
            Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to desktop/.env to enable cloud save.
          </p>
        )}
        <input
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="Email"
          className="mb-1 w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1.5 text-sm"
        />
        <input
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder="Password"
          className="mb-2 w-full rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-1.5 text-sm"
        />
        <button
          type="submit"
          disabled={authBusy}
          className="w-full rounded-md bg-[var(--accent)] px-2 py-1.5 text-sm font-medium text-black"
        >
          {authBusy ? "Signing in…" : "Sign in"}
        </button>
      </form>
    );
  }, [authBusy, email, password, refreshItems, userEmail]);

  if (!ready) {
    return <div className="h-full w-full bg-[var(--peek)]" />;
  }

  return (
    <div className="h-full w-full bg-transparent">
      <Sidebar
        edge={prefs.edge}
        expanded={prefs.expanded}
        pinned={prefs.pinned}
        monitoring={monitoring}
        signedInEmail={userEmail}
        items={items}
        dueSoon={dueSoon}
        status={status}
        reasonCardVisible={Boolean(pending || sensitiveNotice)}
        onExpand={() => {
          void persistPrefs({ ...prefs, expanded: true });
        }}
        onCollapse={() => {
          if (!prefs.pinned) void persistPrefs({ ...prefs, expanded: false });
        }}
        onTogglePin={() => {
          const pinned = !prefs.pinned;
          void persistPrefs({ ...prefs, pinned, expanded: pinned ? true : prefs.expanded });
        }}
        onToggleMonitoring={async () => {
          const next = await setClipboardMonitoring(!monitoring);
          setMonitoring(next);
        }}
        onCaptureNow={() => {
          void handleCaptureNow();
        }}
        onCaptureScreen={() => {
          void runScreenCapture(false);
        }}
        onFillAssist={() => {
          void runFillAssist();
        }}
        onCommand={handleCommand}
        screenReading={screenReading}
        onDelete={(id) => {
          void handleDelete(id);
        }}
        onSignOut={async () => {
          await signOut();
          setUserEmail(null);
          await refreshItems();
        }}
        onEdgeSnapped={(edge) => {
          void persistPrefs({ ...prefs, edge, expanded: true });
        }}
      >
        {authForm}
        <CaptureFlow
          capture={screenCapture}
          reading={screenReading}
          progress={scrollProgress}
          error={captureError}
          onStop={() => {
            stopCaptureRef.current = true;
            void stopScreenSession();
          }}
          onScrollMore={() => {
            void runScreenCapture(true);
          }}
        />
        {fillFields && (
          <FillAssistant
            fields={fillFields}
            pageText={fillPageText}
            sourcePage={fillSource}
            signedIn={Boolean(userEmail)}
            profileEmail={userEmail}
            onClose={() => setFillFields(null)}
          />
        )}
        {sensitiveNotice && (
          <div className="mb-3 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2">
            <p className="text-xs text-[var(--muted)]">{sensitiveNotice}</p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="rounded-md border border-[var(--border)] px-2 py-1 text-[11px]"
                onClick={() => {
                  if (!sensitivePayload) return;
                  const classification = classifyClipboard(sensitivePayload);
                  setPending({
                    content: sensitivePayload,
                    source: "clipboard",
                    classification: {
                      ...classification,
                      suggestedReason: "Saved after I confirmed this was not a secret",
                    },
                    sensitiveOverride: true,
                  });
                  setSensitiveNotice(null);
                }}
              >
                Capture anyway
              </button>
              <button
                type="button"
                className="rounded-md px-2 py-1 text-[11px] text-[var(--muted)]"
                onClick={() => {
                  setSensitiveNotice(null);
                  setSensitivePayload(null);
                }}
              >
                Dismiss
              </button>
            </div>
          </div>
        )}
        {pending && (
          <div className="mb-3">
            <ReasonCard
              pending={pending}
              saving={saving}
              error={error}
              signedIn={Boolean(userEmail)}
              evaluating={evaluating}
              onEvaluate={(reason) => {
                void handleEvaluate(reason);
              }}
              onSave={(reason) => {
                void handleSave(reason);
              }}
              suggestion={extractSuggestion}
              alreadySaved={extractAlreadySaved}
              extracting={extracting}
              onSkip={() => {
                setPending(null);
                setEvaluationResult(null);
                setExtractSuggestion(null);
                setExtractAlreadySaved(false);
                setError(null);
              }}
            />
            {evaluationResult && (
              <div className="mt-2">
                <EvaluationPanel
                  evaluation={evaluationResult.evaluation}
                  retrievedText={evaluationResult.retrievedText}
                  usedFetchedPage={evaluationResult.usedFetchedPage}
                  fetchError={evaluationResult.fetchError}
                  notes={evalNotes}
                  onNotesChange={setEvalNotes}
                  saving={saving}
                  onAccept={() => {
                    void handleAcceptEvaluation();
                  }}
                  onDiscard={() => {
                    setEvaluationResult(null);
                    setEvalNotes("");
                  }}
                />
              </div>
            )}
          </div>
        )}
      </Sidebar>
    </div>
  );
}
