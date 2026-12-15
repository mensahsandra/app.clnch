import { useState, useMemo } from 'react';
import {
  X,
  ExternalLink,
  Globe,
  FileText,
  BookOpen,
  MapPin,
  Clock,
  Target,
  CheckCircle2,
  CheckSquare,
  Square,
  FolderOpen,
  Compass,
  ListChecks,
  Plus,
  Sparkles,
  Monitor,
  AlertTriangle,
} from 'lucide-react';
import type {
  Artifact,
  CaptureChecklistItem,
  CaptureChecklistStatus,
  ContentUnderstanding,
} from '../types/intelligence';
import type { Opportunity } from '../types';
import type { AssessmentResult } from '../services/intelligenceService';
import type { StoredCaptureMeta } from '../services/captureService';
import { computeChecklistSummary } from '../utils/captureChecklist';
import type { ExecutionStep } from '../types/executionStepper';
import ExecutionStepper from './ExecutionStepper';
import PaperAirplaneIcon from './PaperAirplaneIcon';

export type WorkspaceDrawerTab = 'context' | 'artifacts' | 'checklist';

interface ArtifactsPanelProps {
  artifacts: Artifact[];
  contentUnderstanding?: ContentUnderstanding | null;
  opportunity?: Opportunity | null;
  assessment?: AssessmentResult | null;
  captureMeta?: StoredCaptureMeta | null;
  activeUrl?: string;
  activeTab?: WorkspaceDrawerTab;
  onTabChange?: (tab: WorkspaceDrawerTab) => void;
  checklistItems?: CaptureChecklistItem[];
  checklistStatus?: CaptureChecklistStatus;
  recommendedSteps?: string[];
  onToggleChecklistItem?: (itemId: string) => void;
  onAddChecklistItem?: (label: string) => void;
  onOpenLiveTab?: () => void;
  onClose: () => void;
  panelWidth: number;
  onWidthChange: (w: number) => void;
  onActionTrigger?: (query: string) => void;
  executionSteps?: ExecutionStep[];
}

export default function ArtifactsPanel({
  artifacts = [],
  contentUnderstanding,
  opportunity,
  assessment,
  captureMeta,
  activeUrl,
  activeTab: controlledTab,
  onTabChange,
  checklistItems = [],
  checklistStatus: externalChecklistStatus,
  recommendedSteps = [],
  onToggleChecklistItem,
  onAddChecklistItem,
  onOpenLiveTab,
  onClose,
  panelWidth,
  executionSteps = [],
}: ArtifactsPanelProps) {
  const [internalTab, setInternalTab] = useState<WorkspaceDrawerTab>('context');
  const activeTab = controlledTab ?? internalTab;
  const selectTab = (tab: WorkspaceDrawerTab) => {
    if (onTabChange) {
      onTabChange(tab);
    } else {
      setInternalTab(tab);
    }
  };

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [newTaskText, setNewTaskText] = useState('');

  // Group artifacts by category
  const sources = useMemo(
    () => artifacts.filter((a) => a.category === 'sources'),
    [artifacts]
  );
  const research = useMemo(
    () => artifacts.filter((a) => a.category === 'research'),
    [artifacts]
  );
  const documents = useMemo(
    () => artifacts.filter((a) => a.category === 'documents'),
    [artifacts]
  );
  const drafts = useMemo(
    () => artifacts.filter((a) => a.category === 'drafts'),
    [artifacts]
  );

  const previewUrl =
    activeUrl || contentUnderstanding?.sourceUrl || captureMeta?.sourceUrl || opportunity?.link || sources[0]?.url;

  const isSourceVerified = useMemo(() => {
    if (!previewUrl) return false;
    if (sources.length > 0) {
      return sources.some((s) => s.metadata?.retrieved === true);
    }
    return Boolean(
      opportunity?.id &&
        !opportunity.id.startsWith('sess-') &&
        (opportunity.description || (opportunity.requirements && opportunity.requirements.length > 0))
    );
  }, [previewUrl, sources, opportunity]);

  const checklistSummary = useMemo(
    () => computeChecklistSummary(checklistItems),
    [checklistItems]
  );
  const effectiveChecklistStatus = externalChecklistStatus || checklistSummary.status;

  const contextTitle =
    contentUnderstanding?.title ||
    opportunity?.title ||
    captureMeta?.title ||
    'Active Workspace';
  const contextOrg =
    contentUnderstanding?.organization ||
    opportunity?.org ||
    captureMeta?.sourceLabel;
  const contextCategory =
    contentUnderstanding?.category ||
    opportunity?.category ||
    captureMeta?.captureType;
  const contextInsight =
    assessment?.summary || contentUnderstanding?.summary || captureMeta?.summary;

  const availableTabs: Array<{
    id: WorkspaceDrawerTab;
    label: string;
    badge?: string;
  }> = [
    { id: 'context', label: 'Workspace Context' },
    {
      id: 'artifacts',
      label: 'Artifacts',
      badge: artifacts.length > 0 ? String(artifacts.length) : undefined,
    },
    {
      id: 'checklist',
      label: 'Checklist',
      badge:
        effectiveChecklistStatus === 'complete'
          ? 'Complete'
          : checklistSummary.total > 0
            ? `${checklistSummary.completedCount}/${checklistSummary.total}`
            : undefined,
    },
  ];

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleAddChecklistSubmit = () => {
    const clean = newTaskText.trim();
    if (!clean || !onAddChecklistItem) return;
    onAddChecklistItem(clean);
    setNewTaskText('');
  };

  return (
    <div
      style={{ width: panelWidth }}
      className="flex-shrink-0 bg-card-white border-l border-card-border flex flex-col h-full overflow-hidden select-none"
    >
      {/* Top Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-card-border bg-cream-fill/60">
        <div className="flex items-center gap-2 min-w-0">
          <Compass className="w-4 h-4 text-burnt-orange flex-shrink-0" />
          <h3 className="text-sm font-semibold text-charcoal truncate">Workspace Context</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="p-1 rounded-md text-slate hover:text-charcoal hover:bg-cream-fill transition-colors cursor-pointer"
          title="Close panel"
          aria-label="Close Workspace Context panel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tab Bar: Workspace Context | Artifacts | Checklist */}
      <div className="flex items-center gap-1 px-3 pt-2 pb-1.5 border-b border-card-border bg-cream-fill/30 text-xs overflow-x-auto">
        {availableTabs.map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => selectTab(tab.id)}
              className={`px-2.5 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-all flex items-center gap-1.5 cursor-pointer ${
                isActive
                  ? 'bg-card-white text-charcoal font-semibold shadow-2xs border border-card-border'
                  : 'text-slate hover:text-charcoal hover:bg-cream-fill'
              }`}
            >
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={`text-[10px] px-1.5 py-0.2 rounded-full font-semibold ${
                    tab.badge === 'Complete'
                      ? 'bg-[#EDF4E4] text-[#164A33]'
                      : 'text-burnt-orange bg-burnt-orange/10'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Content Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5 select-text">
        {/* TAB 1: WORKSPACE CONTEXT */}
        {activeTab === 'context' && (
          <div className="space-y-4 text-xs">
            <div className="space-y-1.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {contextCategory && (
                  <span className="px-2 py-0.5 rounded-full bg-[#FCEBD8] text-[#B2541C] text-[10.5px] font-semibold capitalize">
                    {contextCategory.replace(/_/g, ' ')}
                  </span>
                )}
                {isSourceVerified && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#EDF4E4] text-[#164A33] text-[10.5px] font-semibold">
                    <CheckCircle2 className="w-3 h-3 text-[#1E824C]" />
                    <span>Verified source</span>
                  </span>
                )}
              </div>
              <h4 className="text-sm font-semibold text-charcoal leading-snug">
                {contextTitle}
              </h4>
              {contextOrg && <p className="text-xs text-slate">{contextOrg}</p>}
            </div>

            {previewUrl && (
              <div className="flex flex-wrap items-center gap-2">
                {onOpenLiveTab && (
                  <button
                    type="button"
                    onClick={onOpenLiveTab}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-[#164A33] text-white text-[11px] font-semibold hover:bg-[#103826] transition-colors cursor-pointer"
                  >
                    <Monitor className="w-3.5 h-3.5" />
                    <span>Open Live Tab</span>
                  </button>
                )}
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-cream-fill border border-card-border text-[11px] font-semibold text-charcoal hover:bg-cream transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-burnt-orange" />
                  <span>View Source</span>
                </a>
              </div>
            )}

            {(contextInsight || captureMeta?.reason) && (
              <div className="p-3 rounded-xl bg-[#FDF0E2] border border-[#F2DEC8] space-y-2">
                {contextInsight && (
                  <div>
                    <div className="flex items-center gap-1.5 mb-1">
                      <PaperAirplaneIcon className="w-3.5 h-3.5 text-[#D85A12]" />
                      <span className="text-[11px] font-bold text-[#D85A12]">
                        CLNCH Insight
                      </span>
                    </div>
                    <p className="text-[11.5px] text-[#2A221B] leading-relaxed italic">
                      {contextInsight}
                    </p>
                  </div>
                )}
                {captureMeta?.reason && (
                  <div className={contextInsight ? 'pt-2 border-t border-[#ECCFB1]' : ''}>
                    <span className="text-[10.5px] font-bold text-[#8C4115] block">
                      Why you saved this
                    </span>
                    <p className="text-[11.5px] text-[#3C2E22] leading-relaxed mt-0.5">
                      {captureMeta.reason}
                    </p>
                  </div>
                )}
              </div>
            )}

            {(opportunity?.deadline ||
              opportunity?.award_value ||
              opportunity?.location ||
              captureMeta?.fileName ||
              captureMeta?.threadLabel) && (
              <div className="space-y-2 p-3 bg-cream-fill/70 rounded-xl border border-card-border">
                {opportunity?.deadline && (
                  <div className="flex items-center gap-2">
                    <Clock className="w-3.5 h-3.5 text-burnt-orange flex-shrink-0" />
                    <span className="text-slate">Deadline:</span>
                    <span className="font-medium text-charcoal">{opportunity.deadline}</span>
                  </div>
                )}
                {opportunity?.award_value && (
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-burnt-orange flex-shrink-0" />
                    <span className="text-slate">Funding:</span>
                    <span className="font-medium text-charcoal">{opportunity.award_value}</span>
                  </div>
                )}
                {opportunity?.location && (
                  <div className="flex items-center gap-2">
                    <MapPin className="w-3.5 h-3.5 text-slate flex-shrink-0" />
                    <span className="text-slate">Location:</span>
                    <span className="font-medium text-charcoal">{opportunity.location}</span>
                  </div>
                )}
                {captureMeta?.fileName && (
                  <div className="flex items-center gap-2">
                    <FileText className="w-3.5 h-3.5 text-slate flex-shrink-0" />
                    <span className="text-slate">File:</span>
                    <span className="font-medium text-charcoal truncate">{captureMeta.fileName}</span>
                  </div>
                )}
                {captureMeta?.threadLabel && (
                  <div className="flex items-center gap-2">
                    <Compass className="w-3.5 h-3.5 text-slate flex-shrink-0" />
                    <span className="text-slate">Thread:</span>
                    <span className="font-medium text-charcoal truncate">{captureMeta.threadLabel}</span>
                  </div>
                )}
              </div>
            )}

            {opportunity?.requirements && opportunity.requirements.length > 0 && (
              <div>
                <span className="text-[11px] font-bold text-slate uppercase tracking-wider block mb-2">
                  Extracted Requirements
                </span>
                <ul className="space-y-1.5">
                  {opportunity.requirements.map((req, i) => (
                    <li key={i} className="text-xs text-charcoal/90 flex items-start gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-burnt-orange flex-shrink-0 mt-1.5" />
                      <span>{req}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {assessment && (
              <div className="p-3 bg-[#EDF4E4]/75 border border-[#D8E6C7] rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Target className="w-3.5 h-3.5 text-[#164A33]" />
                    <span className="font-semibold text-[#142019]">Your Profile Fit</span>
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-white text-[#164A33] border border-[#BBD7AE]">
                    {assessment.fit_rating}
                  </span>
                </div>
                <p className="text-[11px] text-[#1B2B21] leading-relaxed">{assessment.summary}</p>
                {assessment.missing_criteria && assessment.missing_criteria.length > 0 && (
                  <div className="pt-1 space-y-1">
                    <span className="text-[10.5px] font-semibold text-[#B2541C] flex items-center gap-1">
                      <AlertTriangle className="w-3 h-3" />
                      <span>Gaps / items to confirm:</span>
                    </span>
                    <ul className="space-y-0.5 text-[11px] text-[#3B2B1F]">
                      {assessment.missing_criteria.slice(0, 3).map((m, i) => (
                        <li key={i}>• {m}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {executionSteps.length > 0 && (
              <ExecutionStepper
                steps={executionSteps}
                title="Cly activity"
                compact
              />
            )}
          </div>
        )}

        {/* TAB 2: ARTIFACTS */}
        {activeTab === 'artifacts' && (
          <>
            {artifacts.length === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-slate">
                <div className="w-10 h-10 rounded-2xl bg-cream-fill flex items-center justify-center mb-3 text-slate">
                  <FolderOpen className="w-5 h-5 text-slate/60" />
                </div>
                <h4 className="text-sm font-semibold text-charcoal mb-1">No artifacts yet</h4>
                <p className="text-xs text-slate/80 max-w-xs leading-relaxed">
                  As you share URLs, request research, or prepare drafts with CLNCH, retrieved sources and workspace artifacts will appear here.
                </p>
              </div>
            ) : (
              <>
                {sources.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold text-slate uppercase tracking-wider block">
                      Sources & References ({sources.length})
                    </span>
                    <div className="space-y-2">
                      {sources.map((src) => (
                        <div
                          key={src.id}
                          className="p-3 bg-cream-fill/50 border border-card-border rounded-xl text-xs space-y-1.5 hover:border-burnt-orange/30 transition-all"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <span className="font-semibold text-charcoal truncate flex-1">{src.title}</span>
                            {src.url && (
                              <a
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-burnt-orange hover:underline flex-shrink-0 flex items-center gap-1"
                              >
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                          {src.content && (
                            <p className="text-[11px] text-charcoal/80 line-clamp-2 leading-relaxed">
                              {src.content}
                            </p>
                          )}
                          <div className="flex items-center justify-between text-[10px] text-slate/70 pt-1">
                            <span className="flex items-center gap-1">
                              <Globe className="w-3 h-3 text-emerald-600" />
                              {src.url ? new URL(src.url).hostname.replace(/^www\./, '') : 'Source'}
                            </span>
                            <span>{new Date(src.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {research.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold text-slate uppercase tracking-wider block">
                      Research & Insights ({research.length})
                    </span>
                    <div className="space-y-2">
                      {research.map((res) => (
                        <div
                          key={res.id}
                          className="p-3 bg-cream-fill/50 border border-card-border rounded-xl text-xs space-y-1.5"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-charcoal">{res.title}</span>
                            <BookOpen className="w-3.5 h-3.5 text-burnt-orange" />
                          </div>
                          {res.content && (
                            <p className="text-[11px] text-charcoal/80 leading-relaxed whitespace-pre-wrap">
                              {res.content}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {documents.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold text-slate uppercase tracking-wider block">
                      Documents ({documents.length})
                    </span>
                    <div className="space-y-2">
                      {documents.map((doc) => (
                        <div
                          key={doc.id}
                          className="p-3 bg-cream-fill/50 border border-card-border rounded-xl text-xs space-y-1"
                        >
                          <div className="flex items-center gap-2">
                            <FileText className="w-3.5 h-3.5 text-burnt-orange" />
                            <span className="font-semibold text-charcoal truncate">{doc.title}</span>
                          </div>
                          {doc.content && (
                            <p className="text-[11px] text-slate leading-relaxed">{doc.content}</p>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {drafts.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-[11px] font-bold text-slate uppercase tracking-wider block">
                      Prepared Drafts ({drafts.length})
                    </span>
                    <div className="space-y-2">
                      {drafts.map((d) => (
                        <div
                          key={d.id}
                          className="p-3 bg-amber-50/50 border border-amber-200/60 rounded-xl text-xs space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-charcoal">{d.title}</span>
                            <button
                              type="button"
                              onClick={() => d.content && handleCopy(d.id, d.content)}
                              className="text-[10px] text-burnt-orange hover:underline font-medium cursor-pointer"
                            >
                              {copiedId === d.id ? 'Copied!' : 'Copy draft'}
                            </button>
                          </div>
                          {d.content && (
                            <div className="p-2.5 bg-card-white border border-card-border rounded-lg text-[11px] text-charcoal/90 leading-relaxed max-h-40 overflow-y-auto">
                              {d.content}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}

        {/* TAB 3: CHECKLIST */}
        {activeTab === 'checklist' && (
          <div className="space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <ListChecks className="w-4 h-4 text-[#164A33]" />
                <span className="font-semibold text-charcoal">
                  {checklistSummary.total > 0
                    ? `${checklistSummary.completedCount} of ${checklistSummary.total} completed`
                    : 'No checklist tasks yet'}
                </span>
              </div>
              {effectiveChecklistStatus === 'complete' ? (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-[#EDF4E4] border border-[#BBD7AE] text-[11px] font-bold text-[#164A33]">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#2B8A3E]" />
                  <span>Complete</span>
                </span>
              ) : effectiveChecklistStatus === 'in_progress' ? (
                <span className="px-2.5 py-0.5 rounded-full bg-[#FCEBD8] text-[11px] font-semibold text-[#B2541C]">
                  In progress
                </span>
              ) : null}
            </div>

            {effectiveChecklistStatus === 'complete' && (
              <p className="text-[11px] text-[#164A33] bg-[#EDF4E4]/75 border border-[#D8E6C7] rounded-xl px-3 py-2 leading-relaxed">
                All required checklist tasks are marked complete. Complete does not automatically confirm external submission.
              </p>
            )}

            {checklistItems.length > 0 ? (
              <ul className="space-y-1.5">
                {checklistItems.map((item) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      role="checkbox"
                      aria-checked={item.completed}
                      onClick={() => onToggleChecklistItem?.(item.id)}
                      disabled={!onToggleChecklistItem}
                      className={`w-full flex items-start gap-2.5 p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                        item.completed
                          ? 'bg-[#EDF4E4]/65 border-[#D8E6C7] text-[#2B4334]'
                          : 'bg-cream-fill/40 border-card-border text-charcoal hover:bg-cream-fill'
                      }`}
                    >
                      {item.completed ? (
                        <CheckSquare className="w-4 h-4 text-[#164A33] flex-shrink-0 mt-0.5" />
                      ) : (
                        <Square className="w-4 h-4 text-slate flex-shrink-0 mt-0.5" />
                      )}
                      <span
                        className={`flex-1 leading-snug ${
                          item.completed ? 'line-through opacity-80' : ''
                        }`}
                      >
                        {item.label}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-slate bg-cream-fill/50 border border-card-border rounded-xl p-3 leading-relaxed">
                Add personal action tasks below to track your progress in this workspace.
              </p>
            )}

            {onAddChecklistItem && (
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={newTaskText}
                  onChange={(e) => setNewTaskText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddChecklistSubmit();
                    }
                  }}
                  placeholder="Add a task to your checklist…"
                  className="flex-1 min-w-0 bg-cream border border-card-border rounded-xl px-2.5 py-1.5 text-xs text-charcoal placeholder:text-slate/60 focus:outline-none focus:border-[#164A33]"
                />
                <button
                  type="button"
                  onClick={handleAddChecklistSubmit}
                  disabled={!newTaskText.trim()}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#164A33] text-white text-xs font-semibold hover:bg-[#103826] disabled:opacity-40 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>
            )}

            {recommendedSteps.length > 0 && (
              <>
                <div className="capture-faded-dashes" aria-hidden="true" />
                <div className="space-y-2">
                  <span className="text-[11px] font-bold text-slate uppercase tracking-wider block">
                    Recommended Steps
                  </span>
                  <ol className="space-y-1.5">
                    {recommendedSteps.map((step, idx) => (
                      <li
                        key={idx}
                        className="flex items-start gap-2 p-2 rounded-xl bg-cream-fill/50 border border-card-border text-[11.5px] text-charcoal"
                      >
                        <span className="w-4 h-4 rounded-full bg-[#EDF4E4] text-[#164A33] font-bold text-[10px] flex items-center justify-center flex-shrink-0 mt-0.5 tabular-nums">
                          {idx + 1}
                        </span>
                        <span className="leading-snug">{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
