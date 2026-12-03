import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Scan,
  Search,
  Link2,
  MessageSquare,
  FileText,
  ArrowRight,
  ExternalLink,
  ClipboardPaste,
  Loader2,
  Plus,
} from 'lucide-react';
import { useOpportunities } from '../context/OpportunitiesContext';
import { useMemory } from '../context/MemoryContext';
import { useFastCapture } from '../context/FastCaptureContext';
import { supabase } from '../services/supabase';
import { createConversationSession, appendSessionMessage } from '../services/sessionService';
import type { ApplicationSession } from '../types';

type CaptureFilter = 'all' | 'links' | 'notes' | 'files';

interface CaptureCardItem {
  id: string;
  kind: 'links' | 'notes' | 'files';
  title: string;
  subtitle: string;
  sourceLabel: string;
  sourceUrl?: string;
  dateLabel: string;
  sortTime: number;
  to: string;
  actionLabel: string;
}

function formatDate(iso?: string): string {
  if (!iso) return 'Saved';
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'Saved';
  return new Date(ts).toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export default function CapturesPage() {
  const navigate = useNavigate();
  const { opportunities } = useOpportunities();
  const { imports } = useMemory();
  const { captureUrl, captureFromClipboard, status: captureStatus } = useFastCapture();

  const [sessions, setSessions] = useState<ApplicationSession[]>([]);
  const [loadingSessions, setLoadingSessions] = useState(true);
  const [filter, setFilter] = useState<CaptureFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickInput, setQuickInput] = useState('');
  const [isSavingQuick, setIsSavingQuick] = useState(false);

  useEffect(() => {
    let active = true;
    async function loadSessions() {
      try {
        const { data } = await supabase
          .from('application_sessions')
          .select('*')
          .order('last_active_at', { ascending: false })
          .limit(60);
        if (active && Array.isArray(data)) {
          setSessions(data as ApplicationSession[]);
        }
      } catch (err) {
        console.warn('Failed to load captured sessions:', err);
      } finally {
        if (active) setLoadingSessions(false);
      }
    }
    loadSessions();
    return () => {
      active = false;
    };
  }, []);

  const allItems = useMemo((): CaptureCardItem[] => {
    const items: CaptureCardItem[] = [];

    for (const opp of opportunities) {
      if (opp.archived || opp.status === 'archived') continue;
      items.push({
        id: `opp-${opp.id}`,
        kind: 'links',
        title: opp.title,
        subtitle:
          opp.description ||
          `${opp.org || opp.category}${opp.deadline ? ` · Due ${opp.deadline}` : ''}`,
        sourceLabel: opp.org || 'Captured Link',
        sourceUrl: opp.link || opp.application_url,
        dateLabel: opp.deadline ? `Due ${formatDate(opp.deadline)}` : 'Saved link',
        sortTime: Date.now() - (opp.daysLeft ?? 30) * 1000,
        to: `/found?q=${encodeURIComponent(opp.title)}`,
        actionLabel: 'Open',
      });
    }

    for (const sess of sessions) {
      if (sess.status === 'archived') continue;
      const ts = sess.last_active_at ? Date.parse(sess.last_active_at) : 0;
      items.push({
        id: `sess-${sess.id}`,
        kind: sess.opportunity_link ? 'links' : 'notes',
        title: sess.opportunity_title || 'Captured Note',
        subtitle: sess.last_message_preview || sess.opportunity_org || 'Saved context thread',
        sourceLabel: sess.opportunity_org || 'Captured Note',
        sourceUrl: sess.opportunity_link,
        dateLabel: formatDate(sess.last_active_at),
        sortTime: Number.isNaN(ts) ? 0 : ts,
        to: `/chat/${sess.id}`,
        actionLabel: 'Continue',
      });
    }

    for (const imp of imports) {
      const ts = imp.uploadedAt ? Date.parse(imp.uploadedAt) : 0;
      items.push({
        id: `imp-${imp.id}`,
        kind: 'files',
        title: imp.fileName,
        subtitle: imp.extractedText || `${imp.fileType} · ${imp.fileSize}`,
        sourceLabel: 'Uploaded File',
        dateLabel: formatDate(imp.uploadedAt),
        sortTime: Number.isNaN(ts) ? 0 : ts,
        to: '/settings?tab=imports',
        actionLabel: 'Open',
      });
    }

    return items.sort((a, b) => b.sortTime - a.sortTime);
  }, [opportunities, sessions, imports]);

  const filteredItems = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allItems.filter((item) => {
      if (filter !== 'all' && item.kind !== filter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.subtitle.toLowerCase().includes(q) ||
        item.sourceLabel.toLowerCase().includes(q)
      );
    });
  }, [allItems, filter, searchQuery]);

  const handleQuickCapture = async (e: FormEvent) => {
    e.preventDefault();
    const raw = quickInput.trim();
    if (!raw || isSavingQuick) return;

    const looksLikeUrl =
      /^https?:\/\/\S+$/i.test(raw) ||
      /^[\w-]+(\.[\w-]+)+(\/\S*)?$/i.test(raw);

    setIsSavingQuick(true);
    try {
      if (looksLikeUrl) {
        const normalized = raw.startsWith('http') ? raw : `https://${raw}`;
        setQuickInput('');
        await captureUrl(normalized);
      } else {
        const title = raw.length > 48 ? `${raw.slice(0, 45).trim()}…` : raw;
        const session = await createConversationSession({
          title,
          org: 'Captured Note',
          stage: 'inquiry',
          initialMessage: raw,
        });
        await appendSessionMessage(session.id, 'user', raw);
        setQuickInput('');
        navigate(`/chat/${session.id}`);
      }
    } finally {
      setIsSavingQuick(false);
    }
  };

  return (
    <div className="flex-1 h-full overflow-y-auto bg-cream">
      <div className="w-full max-w-[1440px] px-6 sm:px-10 py-7 sm:py-8">
        <header className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6">
          <div>
            <div className="flex items-center gap-2.5">
              <Scan className="w-5 h-5 text-burnt-orange" aria-hidden="true" />
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-charcoal">
                Captures
              </h1>
            </div>
            <p className="text-sm text-slate mt-1">
              Links, notes, and files you have brought into CLNCH.
            </p>
          </div>

          <button
            type="button"
            onClick={() => captureFromClipboard()}
            disabled={captureStatus === 'processing'}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-card-white border border-card-border text-xs font-semibold text-charcoal hover:border-burnt-orange/45 hover:bg-[#F6EFE4] transition-colors cursor-pointer self-start sm:self-auto"
          >
            {captureStatus === 'processing' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-burnt-orange" />
            ) : (
              <ClipboardPaste className="w-3.5 h-3.5 text-burnt-orange" />
            )}
            <span>Paste link from clipboard</span>
          </button>
        </header>

        {/* Quick Capture Bar */}
        <form onSubmit={handleQuickCapture} className="mb-5">
          <div className="flex items-center gap-2.5 bg-card-white border border-card-border rounded-xl px-3.5 py-2 shadow-2xs focus-within:border-burnt-orange/50 focus-within:ring-2 focus-within:ring-burnt-orange/15">
            <Plus className="w-4 h-4 text-burnt-orange flex-shrink-0" aria-hidden="true" />
            <input
              type="text"
              value={quickInput}
              onChange={(e) => setQuickInput(e.target.value)}
              placeholder="Paste a URL or jot down a quick note to capture..."
              className="flex-1 bg-transparent text-sm text-charcoal placeholder:text-slate/65 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!quickInput.trim() || isSavingQuick}
              className="px-3.5 py-1.5 rounded-lg bg-burnt-orange text-white text-xs font-semibold hover:brightness-95 transition-all disabled:opacity-45 cursor-pointer"
            >
              {isSavingQuick ? 'Saving…' : 'Capture'}
            </button>
          </div>
        </form>

        {/* Search & Filter Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5 pb-4 border-b border-charcoal/12">
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {(
              [
                { id: 'all', label: 'All captures' },
                { id: 'links', label: 'Links' },
                { id: 'notes', label: 'Notes & Chats' },
                { id: 'files', label: 'Files' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap transition-colors cursor-pointer ${
                  filter === tab.id
                    ? 'bg-charcoal text-cream'
                    : 'text-slate hover:text-charcoal hover:bg-[#F3ECE0]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-3.5 h-3.5 text-slate/60 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter captures..."
              className="w-full bg-card-white border border-card-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-charcoal placeholder:text-slate/60 focus:outline-none focus:border-burnt-orange/50"
            />
          </div>
        </div>

        {/* Capture Cards Grid */}
        {loadingSessions ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {[0, 1, 2].map((idx) => (
              <div
                key={idx}
                className="h-28 rounded-xl bg-[#F9F5EE] border border-[#E7DEC9] animate-pulse"
              />
            ))}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="rounded-xl bg-[#F9F5EE] border border-[#E7DEC9] p-8 text-center">
            <Scan className="w-8 h-8 text-slate/45 mx-auto mb-2.5" />
            <p className="text-sm font-semibold text-charcoal">No captures found yet</p>
            <p className="text-xs text-slate mt-1">
              Paste a link above or use the orange + button anytime you want to keep something.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {filteredItems.map((item) => (
              <div
                key={item.id}
                onClick={() => navigate(item.to)}
                className="group rounded-xl bg-[#F9F5EE] hover:bg-[#F6EFE4] border border-[#E7DEC9] p-4 shadow-[0_2px_7px_rgba(34,26,18,0.045)] hover:shadow-[0_6px_15px_rgba(34,26,18,0.075)] transition-all cursor-pointer flex flex-col justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="w-8 h-8 rounded-lg bg-[#EFE7D8] text-charcoal/80 flex items-center justify-center flex-shrink-0">
                    {item.kind === 'links' ? (
                      <Link2 className="w-4 h-4" />
                    ) : item.kind === 'files' ? (
                      <FileText className="w-4 h-4" />
                    ) : (
                      <MessageSquare className="w-4 h-4" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-charcoal line-clamp-1">
                      {item.title}
                    </p>
                    <p className="text-xs text-slate line-clamp-2 mt-1">{item.subtitle}</p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1 text-xs">
                  <span className="text-[11px] text-slate/75 truncate">
                    {item.sourceLabel} · {item.dateLabel}
                  </span>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    {item.sourceUrl && (
                      <a
                        href={item.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        onClick={(e) => e.stopPropagation()}
                        title="Open original link"
                        className="p-1 text-slate hover:text-charcoal rounded"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                    <span className="inline-flex items-center gap-1 font-semibold text-burnt-orange">
                      <span>{item.actionLabel}</span>
                      <ArrowRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                    </span>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
