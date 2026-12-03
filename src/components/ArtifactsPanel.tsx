import { useState, useMemo } from 'react';
import {
  X,
  ExternalLink,
  Globe,
  FileText,
  FileCode,
  Sparkles,
  BookOpen,
  Calendar,
  Building2,
  MapPin,
  Clock,
  Target,
  Share2,
  CheckCircle2,
  FolderOpen,
} from 'lucide-react';
import type { Artifact, ContentUnderstanding } from '../types/intelligence';
import type { Opportunity } from '../types';
import type { AssessmentResult } from '../services/intelligenceService';
import WebPreviewCard from './WebPreviewCard';

interface ArtifactsPanelProps {
  artifacts: Artifact[];
  contentUnderstanding?: ContentUnderstanding | null;
  opportunity?: Opportunity | null;
  assessment?: AssessmentResult | null;
  activeUrl?: string;
  onClose: () => void;
  panelWidth: number;
  onWidthChange: (w: number) => void;
  onActionTrigger?: (query: string) => void;
}

export default function ArtifactsPanel({
  artifacts = [],
  contentUnderstanding,
  opportunity,
  assessment,
  activeUrl,
  onClose,
  panelWidth,
  onActionTrigger,
}: ArtifactsPanelProps) {
  // Determine if content is genuinely an opportunity
  const isOpportunity = useMemo(() => {
    if (contentUnderstanding?.isOpportunity) return true;
    if (opportunity && opportunity.category && opportunity.status !== 'saved' && opportunity.requirements && opportunity.requirements.length > 0) {
      return true;
    }
    return false;
  }, [contentUnderstanding, opportunity]);

  // Available tabs
  const availableTabs = useMemo(() => {
    const tabs: Array<{ id: 'artifacts' | 'preview' | 'opportunity'; label: string; count?: number }> = [
      { id: 'artifacts', label: 'Artifacts', count: artifacts.length },
    ];
    if (activeUrl || opportunity?.link) {
      tabs.push({ id: 'preview', label: 'Web Preview' });
    }
    if (isOpportunity && opportunity) {
      tabs.push({ id: 'opportunity', label: 'Opportunity' });
    }
    return tabs;
  }, [artifacts.length, activeUrl, opportunity, isOpportunity]);

  const [activeTab, setActiveTab] = useState<'artifacts' | 'preview' | 'opportunity'>('artifacts');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Group artifacts by category
  const sources = artifacts.filter((a) => a.category === 'sources');
  const research = artifacts.filter((a) => a.category === 'research');
  const documents = artifacts.filter((a) => a.category === 'documents');
  const drafts = artifacts.filter((a) => a.category === 'drafts');

  const previewUrl = activeUrl || opportunity?.link || sources[0]?.url;

  const handleCopy = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div
      style={{ width: panelWidth }}
      className="flex-shrink-0 bg-card-white border-l border-card-border flex flex-col h-full overflow-hidden select-none"
    >
      {/* Top Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-card-border bg-cream-fill/60">
        <div className="flex items-center gap-2">
          <FolderOpen className="w-4 h-4 text-burnt-orange" />
          <h3 className="text-sm font-semibold text-charcoal">Workspace Context</h3>
          {artifacts.length > 0 && (
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded-full bg-burnt-orange/10 text-burnt-orange">
              {artifacts.length}
            </span>
          )}
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-md text-slate hover:text-charcoal hover:bg-cream-fill transition-colors"
          title="Close panel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Tab bar if more than 1 view is available */}
      {availableTabs.length > 1 && (
        <div className="flex items-center gap-1 px-3 pt-2 pb-1 border-b border-card-border bg-cream-fill/30 text-xs">
          {availableTabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all ${
                activeTab === tab.id
                  ? 'bg-card-white text-charcoal font-semibold shadow-2xs border border-card-border'
                  : 'text-slate hover:text-charcoal hover:bg-cream-fill'
              }`}
            >
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && tab.count > 0 && (
                <span className="ml-1 text-[10px] text-slate font-normal">({tab.count})</span>
              )}
            </button>
          ))}
        </div>
      )}

      {/* Content Area */}
      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {activeTab === 'artifacts' && (
          <>
            {artifacts.length === 0 ? (
              <div className="h-64 flex flex-col items-center justify-center text-center p-6 text-slate">
                <div className="w-10 h-10 rounded-2xl bg-cream-fill flex items-center justify-center mb-3 text-slate">
                  <FolderOpen className="w-5 h-5 text-slate/60" />
                </div>
                <h4 className="text-sm font-semibold text-charcoal mb-1">No artifacts yet</h4>
                <p className="text-xs text-slate/80 max-w-xs leading-relaxed">
                  As you share URLs, request research, or prepare drafts with CLNCH, verified sources and workspace artifacts will appear here.
                </p>
              </div>
            ) : (
              <>
                {/* 1. SOURCES */}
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

                {/* 2. RESEARCH & INSIGHTS */}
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

                {/* 3. DOCUMENTS */}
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

                {/* 4. DRAFTS */}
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
                              onClick={() => d.content && handleCopy(d.id, d.content)}
                              className="text-[10px] text-burnt-orange hover:underline font-medium"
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

        {/* TAB 2: LIVE WEB PREVIEW */}
        {activeTab === 'preview' && previewUrl && (
          <div className="space-y-3">
            <WebPreviewCard
              url={previewUrl}
              title={contentUnderstanding?.title || opportunity?.title}
              org={contentUnderstanding?.organization || opportunity?.org}
              description={contentUnderstanding?.summary || opportunity?.description}
              category={contentUnderstanding?.category || opportunity?.category}
              deadline={opportunity?.deadline}
              requirements={opportunity?.requirements}
            />
          </div>
        )}

        {/* TAB 3: OPPORTUNITY DETAILS (ONLY SHOWN IF ACTUALLY AN OPPORTUNITY) */}
        {activeTab === 'opportunity' && opportunity && isOpportunity && (
          <div className="space-y-4 text-xs">
            <div>
              <h4 className="text-sm font-semibold text-charcoal">{opportunity.title}</h4>
              <p className="text-slate mt-0.5">{opportunity.org}</p>
            </div>

            <div className="space-y-2 p-3 bg-cream-fill rounded-xl border border-card-border">
              {opportunity.deadline && (
                <div className="flex items-center gap-2">
                  <Clock className="w-3.5 h-3.5 text-burnt-orange" />
                  <span className="text-slate">Deadline:</span>
                  <span className="font-medium text-charcoal">{opportunity.deadline}</span>
                </div>
              )}
              {opportunity.location && (
                <div className="flex items-center gap-2">
                  <MapPin className="w-3.5 h-3.5 text-slate" />
                  <span className="text-slate">Location:</span>
                  <span className="font-medium text-charcoal">{opportunity.location}</span>
                </div>
              )}
              {opportunity.category && (
                <div className="flex items-center gap-2">
                  <Building2 className="w-3.5 h-3.5 text-slate" />
                  <span className="text-slate">Category:</span>
                  <span className="font-medium text-charcoal capitalize">{opportunity.category}</span>
                </div>
              )}
            </div>

            {opportunity.requirements && opportunity.requirements.length > 0 && (
              <div>
                <span className="text-[11px] font-bold text-slate uppercase tracking-wider block mb-2">
                  Requirements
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

            {/* Profile Fit Assessment if performed */}
            {assessment && (
              <div className="p-3 bg-card-white border border-card-border rounded-xl space-y-2">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <Target className="w-3.5 h-3.5 text-burnt-orange" />
                    <span className="font-semibold text-charcoal">Fit Rating</span>
                  </div>
                  <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-burnt-orange/10 text-burnt-orange">
                    {assessment.fit_rating}
                  </span>
                </div>
                <p className="text-[11px] text-charcoal/80 leading-relaxed">{assessment.summary}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
