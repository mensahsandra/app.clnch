import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import TopBar, { type ViewMode } from '../components/TopBar';
import OpportunityMemoryCard from '../components/OpportunityMemoryCard';
import RightPanel from '../components/RightPanel';
import DraggableSplitter from '../components/DraggableSplitter';
import QuickTip from '../components/QuickTip';
import { useOpportunities } from '../context/OpportunitiesContext';
import { useFastCapture } from '../context/FastCaptureContext';
import { useWorkspace } from '../context/WorkspaceContext';
import { useOnboarding } from '../context/OnboardingContext';
import { type Opportunity } from '../types';
import { logActivityEvent } from '../services/activityLogService';
import {
  Inbox,
  ClipboardPaste,
  Compass,
  Archive,
  Link,
  Sparkles,
  ArrowRight,
  CheckCircle2,
  Target,
} from 'lucide-react';

type StatusTab = 'all' | 'saved' | 'applied' | 'in_progress' | 'offer' | 'archived';

const STATUS_TABS: { id: StatusTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'saved', label: 'Saved' },
  { id: 'applied', label: 'Applied' },
  { id: 'in_progress', label: 'In Process' },
  { id: 'offer', label: 'Offer' },
  { id: 'archived', label: 'Archived' },
];

export default function FoundPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [selectedOpportunity, setSelectedOpportunity] = useState<Opportunity | null>(null);
  const [rightPanelWidth, setRightPanelWidth] = useState(400);
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [searchQuery, setSearchQuery] = useState(searchParams.get('q') || '');
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [statusTab, setStatusTab] = useState<StatusTab>('all');
  const { opportunities } = useOpportunities();
  const { captureFromClipboard } = useFastCapture();
  const { setRightPanelWidth: setWorkspaceRightPanelWidth } = useWorkspace();
  const { completed, spotlightCompleted } = useOnboarding();
  const isNewUser = completed && !spotlightCompleted;

  useEffect(() => {
    setWorkspaceRightPanelWidth(rightPanelWidth);
  }, [rightPanelWidth, setWorkspaceRightPanelWidth]);

  // Sync search query to URL
  useEffect(() => {
    const q = searchParams.get('q') || '';
    if (q !== searchQuery) {
      setSearchQuery(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  const handleSearchChange = (value: string) => {
    setSearchQuery(value);
    const params = new URLSearchParams(searchParams);
    if (value) {
      params.set('q', value);
    } else {
      params.delete('q');
    }
    setSearchParams(params, { replace: true });
  };

  const filtered = opportunities.filter((opp) => {
    const matchesSearch = [opp.title, opp.org, opp.category].some((field) =>
      field?.toLowerCase().includes(searchQuery.toLowerCase())
    );
    if (!matchesSearch) return false;
    const matchesCategory = selectedCategories.length === 0 || selectedCategories.includes(opp.category);
    if (!matchesCategory) return false;
    if (statusTab === 'archived') {
      if (!opp.archived) return false;
    } else {
      if (opp.archived) return false;
      if (statusTab !== 'all' && opp.status !== statusTab) return false;
    }
    return true;
  });

  const handleSelect = (opp: Opportunity) => {
    setSelectedOpportunity(opp);
    if (viewMode === 'list') {
      setRightPanelWidth(400);
    }
    // Record view in persistent activity log
    logActivityEvent({
      event_type: 'viewed',
      record_type: (opp.category as any) || 'job',
      record_id: opp.id,
      title: opp.title,
      action_detail: `Viewed details for ${opp.title} (${opp.org})`,
      source_url: opp.link || opp.application_url,
      note: 'Audit rule: A view is not an application.',
    });
  };

  const handleResize = (width: number) => setRightPanelWidth(Math.max(300, Math.min(600, width)));

  return (
    <div className="flex h-full overflow-hidden" data-tour="pipeline">
      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        <TopBar
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          search={searchQuery}
          onSearchChange={handleSearchChange}
          selectedCategories={selectedCategories}
          onCategoryToggle={(id) => setSelectedCategories(prev => prev.includes(id) ? prev.filter(c => c !== id) : [...prev, id])}
          rightPanelWidth={rightPanelWidth}
        />

        <div className="flex flex-1 min-h-0 overflow-hidden">
          <main className="flex-1 min-w-0 flex flex-col overflow-hidden">
            {isNewUser && (
              <div className="px-6 pt-4">
                <QuickTip tipId="detail-click" />
              </div>
            )}
            <div className="px-6 pt-3 pb-2 flex items-center justify-between gap-3 border-b border-card-border/60 overflow-x-auto scrollbar-thin">
              <div className="flex items-center gap-1">
                {STATUS_TABS.map((tab) => {
                  const count = tab.id === 'archived'
                    ? opportunities.filter(o => o.archived).length
                    : tab.id === 'all'
                      ? opportunities.filter(o => !o.archived).length
                      : opportunities.filter(o => !o.archived && o.status === tab.id).length;
                  return (
                    <button
                      key={tab.id}
                      onClick={() => setStatusTab(tab.id)}
                      className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium whitespace-nowrap transition-colors relative cursor-pointer"
                      style={{
                        color: statusTab === tab.id ? 'var(--color-accent)' : undefined,
                      }}
                    >
                      {tab.id === 'archived' && <Archive className="w-3.5 h-3.5" />}
                      <span className={statusTab === tab.id ? 'font-semibold' : 'text-slate hover:text-charcoal'}>
                        {tab.label}
                      </span>
                      <span
                        className="px-1.5 py-0.5 rounded-full text-[10px]"
                        style={{
                          backgroundColor: statusTab === tab.id ? 'var(--color-accent-subtle)' : undefined,
                          color: statusTab === tab.id ? 'var(--color-accent)' : undefined,
                        }}
                      >
                        {count}
                      </span>
                      {statusTab === tab.id && (
                        <span
                          className="absolute bottom-0 left-0 right-0 h-0.5 rounded-t-full"
                          style={{ backgroundColor: 'var(--color-accent)' }}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => navigate('/tracking')}
                className="hidden sm:inline-flex items-center gap-1.5 text-[11px] font-semibold text-primary hover:underline whitespace-nowrap flex-shrink-0 cursor-pointer"
              >
                <Target className="w-3.5 h-3.5" />
                <span>Tracking view</span>
                <ArrowRight className="w-3 h-3" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-6">
              {filtered.length === 0 ? (
                <EmptyState
                  onAdd={() => captureFromClipboard()}
                  onLoadDemo={(sampleOpp) => handleSelect(sampleOpp)}
                  tab={statusTab}
                />
              ) : (
                <div
                  className={`grid gap-6 ${
                    viewMode === 'grid'
                      ? 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3 items-start'
                      : 'grid-cols-1 max-w-4xl'
                  }`}
                >
                  {filtered.map((opp) => (
                    <div key={opp.id} className="min-w-0">
                      <OpportunityMemoryCard
                        opp={opp}
                        layout={viewMode}
                        onClick={() => handleSelect(opp)}
                        isSelected={selectedOpportunity?.id === opp.id}
                      />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </main>

          {selectedOpportunity && viewMode === 'list' && (
            <>
              <DraggableSplitter
                rightPanelWidth={rightPanelWidth}
                onWidthChange={handleResize}
                hasSelection={!!selectedOpportunity}
              />
              <div
                style={{ width: rightPanelWidth, transition: 'width 0.3s' }}
                className="flex-shrink-0 overflow-hidden"
              >
                <RightPanel
                  opp={selectedOpportunity}
                  onClose={() => setSelectedOpportunity(null)}
                  panelWidth={rightPanelWidth}
                  onWidthChange={handleResize}
                />
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

const SAMPLE_DEMO_OPPORTUNITY: Opportunity = {
  id: 'demo-sample-fellowship',
  title: 'TechForward Research Fellowship',
  org: 'TechForward Institute',
  category: 'fellowship',
  status: 'saved',
  urgency: 'Medium',
  daysLeft: 14,
  deadline: '2026-11-20',
  link: 'https://example.com/fellowship-program-2026',
  requirements: [
    'Graduate or postgraduate student status',
    'Minimum 3.5 GPA or equivalent academic standing',
    'Research focus in AI systems, human interfaces, or sustainability',
    'Two academic or professional letters of recommendation',
    'Statement of research interest (500 words)',
  ],
  location: 'Accra / Remote eligible',
  description:
    'A fully funded 12-month postgraduate research fellowship providing mentorship, computational grants, and stipends for ambitious innovators.',
  award_value: '$45,000 research stipend + travel allowance',
  eligibility_regions: ['West Africa', 'Global remote'],
  application_url: 'https://example.com/fellowship-program-2026/apply',
};

function EmptyState({
  onAdd,
  onLoadDemo,
  tab,
}: {
  onAdd: () => void;
  onLoadDemo: (opp: Opportunity) => void;
  tab: StatusTab;
}) {
  const { profile, completed } = useOnboarding();
  const { captureUrl } = useFastCapture();
  const { addOpportunity } = useOpportunities();
  const navigate = useNavigate();
  const isNewUser = completed && !profile.extensionInstalled;

  const [directUrl, setDirectUrl] = useState('');
  const [directError, setDirectError] = useState<string | null>(null);
  const [isSubmittingDirect, setIsSubmittingDirect] = useState(false);

  const handleDirectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDirectError(null);
    const clean = directUrl.trim();
    if (!clean) {
      setDirectError('Please enter a website or program link.');
      return;
    }
    if (!clean.includes('.') || clean.length < 5) {
      setDirectError('Please enter a valid URL (e.g. example.com/program).');
      return;
    }
    setIsSubmittingDirect(true);
    try {
      await captureUrl(clean);
      setDirectUrl('');
    } catch (err) {
      setDirectError(err instanceof Error ? err.message : 'Failed to capture link');
    } finally {
      setIsSubmittingDirect(false);
    }
  };

  const handleLoadDemo = () => {
    addOpportunity(SAMPLE_DEMO_OPPORTUNITY);
    onLoadDemo(SAMPLE_DEMO_OPPORTUNITY);
  };

  if (tab === 'archived') {
    return (
      <div className="flex flex-col items-center justify-center min-h-[300px] text-center">
        <div className="w-16 h-16 bg-cream-fill rounded-2xl flex items-center justify-center mb-4">
          <Archive className="w-8 h-8 text-slate/30" />
        </div>
        <p className="text-sm font-medium text-slate mb-1">No archived opportunities</p>
        <p className="text-xs text-slate/60 max-w-xs">
          Archived opportunities will appear here. Use the archive option in a card's menu to set an opportunity aside without deleting it.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col items-center justify-center min-h-[380px] text-center max-w-md mx-auto py-6">
      <div className="w-16 h-16 bg-cream-fill rounded-2xl flex items-center justify-center mb-4">
        <Inbox className="w-8 h-8 text-slate/30" />
      </div>
      <h3 className="text-sm font-semibold text-charcoal mb-1">
        {isNewUser ? `Welcome, ${profile.preferredName || 'there'}!` : 'No opportunities saved yet'}
      </h3>
      <p className="text-xs text-slate/70 mb-5 max-w-sm">
        Save programs, job postings, grants, and deadlines you find. CLNCH organizes their requirements and helps you prepare each step.
      </p>

      {/* Primary Actions: Paste Clipboard & Direct Input */}
      <div className="flex flex-col gap-3 w-full">
        <button
          onClick={onAdd}
          className="btn-primary flex items-center justify-center gap-2 text-sm py-2.5 w-full shadow-xs"
        >
          <ClipboardPaste className="w-4 h-4" />
          Paste link from clipboard
        </button>

        {/* Visible Direct URL Input */}
        <form onSubmit={handleDirectSubmit} className="flex gap-2 w-full">
          <div className="relative flex-1">
            <Link className="w-3.5 h-3.5 text-slate/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={directUrl}
              onChange={(e) => {
                setDirectUrl(e.target.value);
                setDirectError(null);
              }}
              placeholder="Or type/paste any URL here..."
              className="w-full bg-card-white border border-card-border rounded-lg pl-9 pr-3 py-2 text-xs text-charcoal placeholder:text-slate/50 focus:outline-none focus:ring-1 focus:ring-burnt-orange"
            />
          </div>
          <button
            type="submit"
            disabled={isSubmittingDirect || !directUrl.trim()}
            className="px-3.5 py-2 bg-charcoal text-white rounded-lg text-xs font-semibold hover:bg-charcoal/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex-shrink-0"
          >
            {isSubmittingDirect ? 'Capturing...' : 'Capture'}
          </button>
        </form>

        {directError && (
          <p className="text-[11px] text-red-600 text-left bg-red-50 border border-red-200 rounded-md px-2.5 py-1">
            {directError}
          </p>
        )}

        <div className="flex items-center gap-2 my-1">
          <div className="flex-1 h-px bg-card-border/60" />
          <span className="text-[10px] text-slate/50 font-medium uppercase tracking-wider">or explore</span>
          <div className="flex-1 h-px bg-card-border/60" />
        </div>

        {/* Working Demo Sample Card */}
        <div className="p-3 bg-cream/70 rounded-xl border border-card-border/80 text-left flex items-start justify-between gap-3 hover:border-burnt-orange/30 transition-colors">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 mb-1">
              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/10 text-amber-700 border border-amber-300/40">
                Sample Demo
              </span>
              <span className="text-[10px] text-slate/60">12-month Fellowship</span>
            </div>
            <p className="text-xs font-bold text-charcoal truncate">TechForward Research Fellowship</p>
            <p className="text-[11px] text-slate/70 line-clamp-1">
              $45,000 stipend · 5 checklist requirements · Closes in 14 days
            </p>
          </div>
          <button
            onClick={handleLoadDemo}
            className="flex items-center gap-1 px-3 py-1.5 bg-card-white border border-card-border rounded-lg text-xs font-semibold text-charcoal hover:border-burnt-orange hover:text-burnt-orange transition-colors flex-shrink-0 shadow-2xs"
          >
            <span>Load sample</span>
            <ArrowRight className="w-3 h-3" />
          </button>
        </div>

        <button
          onClick={() => navigate('/discover')}
          className="flex items-center justify-center gap-2 py-2 px-4 border border-card-border rounded-lg text-xs font-semibold text-charcoal hover:bg-cream-fill transition-colors w-full mt-1"
        >
          <Compass className="w-4 h-4 text-slate" />
          Browse Discover Directory
        </button>

        <div className="flex items-center justify-center gap-2 text-[11px] text-slate/60 mt-1">
          <span
            className="w-1.5 h-1.5 rounded-full animate-pulse flex-shrink-0"
            style={{ backgroundColor: 'var(--color-accent)' }}
          />
          <span>Copy any link anywhere and press Ctrl+Shift+V to capture instantly</span>
        </div>
      </div>
    </div>
  );
}
