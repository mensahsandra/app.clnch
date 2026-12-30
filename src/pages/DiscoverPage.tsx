import { useState, useEffect, useMemo } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  MapPin,
  Calendar,
  Bell,
  Plus,
  X,
  Loader2,
  Search,
  Music,
  Moon,
  PartyPopper,
  Briefcase,
  UtensilsCrossed,
  ArrowRight,
  ChevronDown,
  LocateFixed,
  Globe,
  Clock,
  Frown,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { type DiscoverItem, type OpportunityCategory, type Opportunity } from '../types';
import { useAuth } from '../context/AuthContext';
import { useOnboarding } from '../context/OnboardingContext';
import { useOpportunities } from '../context/OpportunitiesContext';
import { useMonitoring } from '../context/MonitoringContext';
import { analytics } from '../services/analytics';
import { CheckCircle2, Info, ArrowUpDown, RotateCcw, Target, Sparkles } from 'lucide-react';
import { matchDiscoverItemToProfile, type ProfileMatchResult } from '../utils/profileMatching';
import {
  TRACKING_STAGE_LABELS,
  TRACKING_UPDATED_EVENT,
  getTrackedMap,
  startTrackingOpportunity,
  type TrackedOpportunityEntry,
} from '../utils/trackingStore';

export function computeDateStatus(dateStr?: string, dateType: 'deadline' | 'event' | 'posted' = 'deadline') {
  if (!dateStr) {
    return {
      label: dateType === 'event' ? 'Event Date: TBD' : 'Rolling / Ongoing',
      daysLeft: null,
      statusText: 'No deadline specified',
      isExpired: false,
      isClosingSoon: false,
      isToday: false,
    };
  }

  const parsed = Date.parse(dateStr);
  if (Number.isNaN(parsed)) {
    return {
      label: `Date: ${dateStr}`,
      daysLeft: null,
      statusText: 'Unconfirmed format',
      isExpired: false,
      isClosingSoon: false,
      isToday: false,
    };
  }

  const now = new Date();
  const nowDateOnly = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const targetDate = new Date(parsed);
  const targetDateOnly = new Date(targetDate.getFullYear(), targetDate.getMonth(), targetDate.getDate());
  const daysDiff = Math.round((targetDateOnly.getTime() - nowDateOnly.getTime()) / 86400000);

  const formattedDate = targetDate.toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' });
  const prefix = dateType === 'event' ? 'Event Date' : dateType === 'posted' ? 'Posted' : 'Deadline';

  if (daysDiff < 0) {
    return {
      label: `${prefix}: ${formattedDate}`,
      daysLeft: daysDiff,
      statusText: `Closed ${Math.abs(daysDiff)}d ago`,
      isExpired: true,
      isClosingSoon: false,
      isToday: false,
    };
  }

  if (daysDiff === 0) {
    return {
      label: `${prefix}: ${formattedDate}`,
      daysLeft: 0,
      statusText: dateType === 'event' ? 'Happening today' : 'Closes today',
      isExpired: false,
      isClosingSoon: true,
      isToday: true,
    };
  }

  if (daysDiff === 1) {
    return {
      label: `${prefix}: ${formattedDate}`,
      daysLeft: 1,
      statusText: dateType === 'event' ? 'Tomorrow' : '1 day left (Closes tomorrow)',
      isExpired: false,
      isClosingSoon: true,
      isToday: false,
    };
  }

  return {
    label: `${prefix}: ${formattedDate}`,
    daysLeft: daysDiff,
    statusText: `${daysDiff} days left`,
    isExpired: false,
    isClosingSoon: daysDiff <= 7,
    isToday: false,
  };
}

export const DEMO_DISCOVER: DiscoverItem[] = [
  {
    id: 'd1',
    source: 'Eventbrite',
    category: 'conference',
    title: 'African Tech Summit 2026',
    org: 'AfriTech Alliance',
    date: '2026-12-10',
    dateType: 'event',
    location: 'Lagos, Nigeria',
    link: 'https://example.com/ats',
    tags: ['Networking', 'AI/ML', 'Pan-African'],
    region: 'West Africa',
    sector: 'Technology',
    isDemo: true,
  },
  {
    id: 'd2',
    source: 'OpDesk',
    category: 'fellowship',
    title: 'TechForward Research Fellowship',
    org: 'TechForward Institute',
    date: '2026-11-24',
    dateType: 'deadline',
    location: 'Accra, Ghana',
    link: 'https://example.com/fellowship',
    tags: ['Research', 'AI Systems', 'Remote eligible'],
    region: 'Ghana',
    sector: 'Research',
    isRemote: true,
    isDemo: true,
  },
  {
    id: 'd3',
    source: 'LinkedIn',
    category: 'job',
    title: 'Senior Frontend Engineer',
    org: 'Vercel',
    date: '2026-12-05',
    dateType: 'deadline',
    location: 'Remote',
    link: 'https://example.com/vercel-job',
    tags: ['React', 'TypeScript', 'Full-time'],
    region: 'Remote',
    sector: 'Technology',
    isRemote: true,
    isDemo: true,
  },
  {
    id: 'd4',
    source: 'CLNCH',
    category: 'grant',
    title: 'Green Innovation Grant 2026',
    org: 'Climate Action Fund',
    date: '2026-11-18',
    dateType: 'deadline',
    location: 'Global',
    link: 'https://example.com/grant',
    tags: ['Climate', 'Sustainability', 'Grant'],
    region: 'Global',
    sector: 'Climate',
    isDemo: true,
  },
  {
    id: 'd5',
    source: 'Conference',
    category: 'conference',
    title: 'Web Summit Lagos 2026',
    org: 'Web Summit',
    date: '2026-12-18',
    dateType: 'event',
    location: 'Lagos, Nigeria',
    link: 'https://example.com/websummit',
    tags: ['Startups', 'Networking', 'Founders'],
    region: 'West Africa',
    sector: 'Technology',
    isDemo: true,
  },
  {
    id: 'd6',
    source: 'OpDesk',
    category: 'accelerator',
    title: 'AI Startup Accelerator Cohort',
    org: 'Founders Studio',
    date: '2026-11-10',
    dateType: 'deadline',
    location: 'Nairobi, Kenya',
    link: 'https://example.com/accelerator',
    tags: ['AI', 'Startup', 'Seed Funding'],
    region: 'Global',
    sector: 'Technology',
    isDemo: true,
  },
  {
    id: 'd7',
    source: 'CLNCH',
    category: 'fellowship',
    title: 'Global Scholars Bursary 2026',
    org: 'International Education Fund',
    date: '2026-11-04',
    dateType: 'deadline',
    location: 'Global',
    link: 'https://example.com/scholars',
    tags: ['Bursary', 'Tuition', 'Immediate'],
    region: 'Global',
    sector: 'Education',
    isDemo: true,
  },
  {
    id: 'd8',
    source: 'Eventbrite',
    category: 'conference',
    title: 'DevFest Accra 2026',
    org: 'Google Developer Groups',
    date: '2026-12-22',
    dateType: 'event',
    location: 'Accra, Ghana',
    link: 'https://example.com/devfest',
    tags: ['Developer', 'Community', 'Workshops'],
    region: 'Ghana',
    sector: 'Technology',
    isDemo: true,
  },
  {
    id: 'd9',
    source: 'CLNCH',
    category: 'grant',
    title: 'Winter Open Challenge 2026 (Expired Sample)',
    org: 'Civic Innovation Network',
    date: '2026-10-15',
    dateType: 'deadline',
    location: 'Global',
    link: 'https://example.com/winter-challenge',
    tags: ['Archived', 'Sample'],
    region: 'Global',
    sector: 'Civic Tech',
    isDemo: true,
  },
];

const CATEGORY_LABEL: Record<OpportunityCategory, string> = {
  scholarship: 'Scholarship',
  fellowship: 'Fellowship',
  grant: 'Grant',
  accelerator: 'Accelerator',
  competition: 'Competition',
  programme: 'Programme',
  job: 'Job',
  conference: 'Conference',
  internship: 'Internship',
  events: 'Event',
};

const CATEGORY_ICON: Record<OpportunityCategory, typeof Briefcase> = {
  scholarship: Bookmark,
  fellowship: Music,
  grant: Moon,
  accelerator: PartyPopper,
  competition: Target,
  programme: Globe,
  job: Briefcase,
  conference: PartyPopper,
  internship: UtensilsCrossed,
  events: Calendar,
};

const CATEGORY_COLOR: Record<OpportunityCategory, string> = {
  scholarship: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  fellowship: 'bg-purple-50 text-purple-700 border-purple-200',
  grant: 'bg-green-50 text-green-700 border-green-200',
  accelerator: 'bg-blue-50 text-blue-700 border-blue-200',
  competition: 'bg-rose-50 text-rose-700 border-rose-200',
  programme: 'bg-teal-50 text-teal-700 border-teal-200',
  job: 'bg-sky-50 text-sky-700 border-sky-200',
  conference: 'bg-amber-50 text-amber-700 border-amber-200',
  internship: 'bg-pink-50 text-pink-700 border-pink-200',
  events: 'bg-orange-50 text-orange-700 border-orange-200',
};

const REGION_BADGE: Record<string, string> = {
  Ghana: 'bg-green-50 text-green-700 border-green-200',
  'West Africa': 'bg-amber-50 text-amber-700 border-amber-200',
  Global: 'bg-blue-50 text-blue-700 border-blue-200',
  Remote: 'bg-purple-50 text-purple-700 border-purple-200',
};

export default function DiscoverPage() {
  const { user } = useAuth();
  const { profile } = useOnboarding();
  const { addOpportunity, opportunities } = useOpportunities();
  const { addMonitor, monitors } = useMonitoring();
  const navigate = useNavigate();

  const [trackedMap, setTrackedMap] = useState<Record<string, TrackedOpportunityEntry>>(() =>
    getTrackedMap(user?.id)
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<OpportunityCategory | 'all'>('all');
  const [selectedRegion, setSelectedRegion] = useState<'all' | 'Ghana' | 'West Africa' | 'Global' | 'Remote'>('all');
  const [sortBy, setSortBy] = useState<'default' | 'closing_soon'>('default');
  const [includeExpired, setIncludeExpired] = useState(false);
  const [showSavedOnly, setShowSavedOnly] = useState(false);
  const [showMatchedOnly, setShowMatchedOnly] = useState(false);

  const [trackItem, setTrackItem] = useState<DiscoverItem | null>(null);
  const [trackLoading, setTrackLoading] = useState(false);

  useEffect(() => {
    setTrackedMap(getTrackedMap(user?.id));
    const sync = () => setTrackedMap(getTrackedMap(user?.id));
    window.addEventListener(TRACKING_UPDATED_EVENT, sync);
    return () => window.removeEventListener(TRACKING_UPDATED_EVENT, sync);
  }, [user?.id]);

  const findMatchingSavedOpportunity = (item: DiscoverItem): Opportunity | undefined => {
    return opportunities.find(
      (o) =>
        o.id === item.id ||
        (item.link && o.link && o.link === item.link) ||
        o.title.toLowerCase().trim() === item.title.toLowerCase().trim()
    );
  };

  // Check saved state in real Opportunities context (prevents duplicates)
  const isItemSaved = (item: DiscoverItem) => Boolean(findMatchingSavedOpportunity(item));

  const createOpportunityFromDiscover = (item: DiscoverItem): Opportunity => {
    const dateStatus = computeDateStatus(item.date, item.dateType);
    return {
      id: item.id.startsWith('demo-') ? item.id : `opp-${item.id}-${Date.now()}`,
      title: item.title,
      org: item.org,
      category: item.category,
      status: 'saved',
      urgency: dateStatus.isClosingSoon ? 'High' : 'Medium',
      daysLeft: dateStatus.daysLeft !== null && dateStatus.daysLeft >= 0 ? dateStatus.daysLeft : 30,
      deadline: item.date,
      link: item.link,
      location: item.location,
      requirements: item.tags || [],
      eligibility_regions: item.region ? [item.region] : undefined,
      description: `${item.title} at ${item.org} (${item.location}). Saved from Discover directory.`,
    };
  };

  // Saving adds to All (/found) WITHOUT starting pursuit tracking
  const handleSaveToOpportunities = (item: DiscoverItem): Opportunity => {
    const existing = findMatchingSavedOpportunity(item);
    if (existing) return existing;

    const newOpp = createOpportunityFromDiscover(item);
    addOpportunity(newOpp);
    analytics.trackFeatureUsage('discover', 'opportunity_saved', {
      category: item.category,
      is_demo: Boolean(item.isDemo),
    });
    analytics.capture('opportunity_saved', {
      opportunity_category: item.category,
      is_demo: Boolean(item.isDemo),
    });
    return newOpp;
  };

  // Explicit opt-in to pursue -> adds to Tracking in Considering stage
  const handleStartPursuitTracking = (item: DiscoverItem) => {
    const opp = handleSaveToOpportunities(item);
    const updated = startTrackingOpportunity(user?.id, opp.id, { stage: 'considering' });
    setTrackedMap(updated);
    analytics.trackFeatureUsage('discover', 'pursuit_started', {
      category: item.category,
    });
    analytics.capture('opportunity_tracking_started', {
      opportunity_category: item.category,
      is_demo: Boolean(item.isDemo),
    });
  };

  const getPursuitEntry = (item: DiscoverItem): TrackedOpportunityEntry | undefined => {
    const existing = findMatchingSavedOpportunity(item);
    return existing ? trackedMap[existing.id] : undefined;
  };

  const isWatchingPage = (item: DiscoverItem) =>
    monitors.some((m) => (item.link && m.url === item.link) || m.name === item.title);

  const handleTrack = async (goal: string, email?: string) => {
    if (!trackItem || !trackItem.link) return;
    setTrackLoading(true);
    try {
      await addMonitor({
        name: trackItem.title,
        url: trackItem.link,
        goal: goal || 'Notify me about changes',
        category: trackItem.category,
        email,
      });
      analytics.trackFeatureUsage('discover', 'page_watch_started', {
        category: trackItem.category,
      });
      analytics.capture('opportunity_monitor_created', {
        opportunity_category: trackItem.category,
      });
      setTrackItem(null);
    } catch (err) {
      analytics.trackError('discover_monitor', err);
      /* keep modal open on error */
    } finally {
      setTrackLoading(false);
    }
  };

  const resetAllFilters = () => {
    setSearchQuery('');
    setSelectedCategory('all');
    setSelectedRegion('all');
    setSortBy('default');
    setIncludeExpired(false);
    setShowSavedOnly(false);
    setShowMatchedOnly(false);
  };

  const profileMatchById = useMemo(() => {
    const map: Record<string, ProfileMatchResult> = {};
    for (const item of DEMO_DISCOVER) {
      map[item.id] = matchDiscoverItemToProfile(item, profile);
    }
    return map;
  }, [profile]);

  const hasProfileSignals = useMemo(
    () => DEMO_DISCOVER.some((d) => profileMatchById[d.id]?.hasProfileSignals),
    [profileMatchById]
  );

  const matchedCount = useMemo(
    () => DEMO_DISCOVER.filter((d) => (profileMatchById[d.id]?.score || 0) > 0).length,
    [profileMatchById]
  );

  const expiredCount = useMemo(() => {
    return DEMO_DISCOVER.filter((d) => computeDateStatus(d.date, d.dateType).isExpired).length;
  }, []);

  const savedCount = useMemo(() => {
    return DEMO_DISCOVER.filter((d) => isItemSaved(d)).length;
  }, [opportunities]);

  const filtered = useMemo(() => {
    let list = DEMO_DISCOVER;

    // Filter saved only if active
    if (showSavedOnly) {
      list = list.filter((d) => isItemSaved(d));
    }

    if (showMatchedOnly) {
      list = list.filter((d) => (profileMatchById[d.id]?.score || 0) > 0);
    }

    if (selectedCategory !== 'all') {
      list = list.filter((d) => d.category === selectedCategory);
    }

    if (selectedRegion !== 'all') {
      list = list.filter((d) => d.region === selectedRegion || (selectedRegion === 'Remote' && d.isRemote));
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      list = list.filter((d) =>
        [d.title, d.org, d.location, d.category, d.source, ...(d.tags ?? [])].some(
          (f) => f?.toLowerCase().includes(q)
        )
      );
    }

    // Default: exclude expired opportunities unless user explicitly enables them
    if (!includeExpired) {
      list = list.filter((d) => !computeDateStatus(d.date, d.dateType).isExpired);
    }

    // Sort options
    if (sortBy === 'closing_soon') {
      list = [...list].sort((a, b) => {
        const da = computeDateStatus(a.date, a.dateType).daysLeft ?? 999;
        const db = computeDateStatus(b.date, b.dateType).daysLeft ?? 999;
        // Keep active items before expired
        const ea = da < 0 ? 1 : 0;
        const eb = db < 0 ? 1 : 0;
        if (ea !== eb) return ea - eb;
        return da - db;
      });
    } else if (hasProfileSignals) {
      list = [...list].sort(
        (a, b) => (profileMatchById[b.id]?.score || 0) - (profileMatchById[a.id]?.score || 0)
      );
    }

    return list;
  }, [
    selectedCategory,
    selectedRegion,
    searchQuery,
    includeExpired,
    sortBy,
    showSavedOnly,
    showMatchedOnly,
    opportunities,
    hasProfileSignals,
    profileMatchById,
  ]);

  return (
    <div className="flex h-full overflow-hidden flex-col">
      {/* Honest Directory Banner */}
      <div className="bg-amber-500/10 border-b border-amber-500/20 px-6 py-2 flex items-center justify-between text-xs text-amber-900 gap-3 flex-shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Info className="w-3.5 h-3.5 text-amber-700 flex-shrink-0" />
          <span className="truncate">
            <strong>Sample Directory:</strong>{' '}
            {hasProfileSignals
              ? 'Ordered by your saved goals and interests. Save to All, or start Tracking to pursue.'
              : 'Curated demo listings with live date calculations. Save to All or start Tracking to pursue.'}
          </span>
        </div>
        <button
          onClick={() => navigate('/found')}
          className="text-[11px] font-semibold text-amber-800 underline hover:text-amber-950 flex-shrink-0 cursor-pointer"
        >
          View All Saved →
        </button>
      </div>

      <div className="flex flex-col flex-1 min-w-0 overflow-hidden">
        {/* Top Search & Saved Filter */}
        <div className="flex items-center gap-3 px-6 py-3.5 border-b border-card-border bg-card-white flex-shrink-0">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate/60" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search demo opportunities, fellowships, jobs..."
                className="input-field pl-9 w-full text-xs"
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate/60 hover:text-charcoal"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 flex-shrink-0 flex-wrap">
            {hasProfileSignals && matchedCount > 0 && (
              <button
                onClick={() => setShowMatchedOnly(!showMatchedOnly)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  showMatchedOnly
                    ? 'bg-[#E5F3FC] text-[#004B9E] border-[#8CCCF2]'
                    : 'bg-card-white text-slate border-card-border hover:bg-cream-fill'
                }`}
                title="Show opportunities matching your profile signals"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Relevant ({matchedCount})</span>
              </button>
            )}

            {/* Sort Toggle */}
            <button
              onClick={() => setSortBy(sortBy === 'closing_soon' ? 'default' : 'closing_soon')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                sortBy === 'closing_soon'
                  ? 'bg-amber-50 text-amber-800 border-amber-300'
                  : 'bg-card-white text-slate border-card-border hover:bg-cream-fill'
              }`}
              title="Sort by nearest deadline"
            >
              <ArrowUpDown className="w-3.5 h-3.5" />
              <span>Closing Soon</span>
            </button>

            {/* Saved in All filter */}
            <button
              onClick={() => setShowSavedOnly(!showSavedOnly)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                showSavedOnly
                  ? 'bg-burnt-orange text-white border-burnt-orange'
                  : 'bg-card-white text-charcoal border-card-border hover:bg-cream-fill'
              }`}
            >
              <Bookmark className="w-3.5 h-3.5" />
              <span>Saved</span>
              {savedCount > 0 && (
                <span className={`text-[10px] px-1.5 py-0.2 rounded-full ${showSavedOnly ? 'bg-white/20 text-white' : 'bg-cream-fill text-slate'}`}>
                  {savedCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Filters bar */}
        <div className="px-6 py-2.5 border-b border-card-border bg-cream flex items-center gap-2 overflow-x-auto flex-shrink-0">
          <button
            onClick={() => setSelectedCategory('all')}
            className={`chip whitespace-nowrap text-xs ${selectedCategory === 'all' ? 'chip-active' : ''}`}
          >
            All Categories
          </button>
          {(Object.keys(CATEGORY_LABEL) as OpportunityCategory[]).map((cat) => {
            const Icon = CATEGORY_ICON[cat];
            return (
              <button
                key={cat}
                onClick={() => setSelectedCategory(cat)}
                className={`chip whitespace-nowrap flex items-center gap-1.5 text-xs ${selectedCategory === cat ? 'chip-active' : ''}`}
              >
                <Icon className="w-3.5 h-3.5" />
                {CATEGORY_LABEL[cat]}
              </button>
            );
          })}

          <div className="w-px h-5 bg-card-border mx-1 flex-shrink-0" />

          {/* Region selector */}
          <div className="relative flex-shrink-0">
            <select
              value={selectedRegion}
              onChange={(e) => setSelectedRegion(e.target.value as any)}
              className="appearance-none chip pr-7 cursor-pointer bg-cream text-xs"
            >
              <option value="all">All Regions</option>
              <option value="Ghana">Ghana</option>
              <option value="West Africa">West Africa</option>
              <option value="Global">Global</option>
              <option value="Remote">Remote</option>
            </select>
            <ChevronDown className="absolute right-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate pointer-events-none" />
          </div>

          {/* Include Expired Toggle */}
          {expiredCount > 0 && (
            <button
              onClick={() => setIncludeExpired(!includeExpired)}
              className={`text-xs px-2.5 py-1 rounded-full border transition-colors whitespace-nowrap flex-shrink-0 ${
                includeExpired
                  ? 'bg-red-50 text-red-700 border-red-300 font-semibold'
                  : 'bg-card-white text-slate/70 border-card-border hover:text-charcoal'
              }`}
            >
              {includeExpired ? `Showing expired (${expiredCount})` : `Show expired (${expiredCount})`}
            </button>
          )}

          {(selectedCategory !== 'all' || selectedRegion !== 'all' || searchQuery || sortBy !== 'default' || includeExpired || showSavedOnly || showMatchedOnly) && (
            <button
              onClick={resetAllFilters}
              className="text-xs text-slate hover:text-charcoal flex items-center gap-1 px-2 py-1 rounded hover:bg-cream-fill transition-colors whitespace-nowrap flex-shrink-0"
              title="Reset all filters"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Reset</span>
            </button>
          )}
        </div>

        {/* Content list */}
        <div className="flex-1 overflow-y-auto p-6">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center min-h-[300px] text-center max-w-sm mx-auto">
              <Frown className="w-10 h-10 text-slate/30 mb-3" />
              <p className="text-sm font-semibold text-charcoal">No opportunities match your filter</p>
              <p className="text-xs text-slate/60 mt-1 mb-4">
                {includeExpired ? 'Try adjusting your search query or category.' : 'No active listings found. You can include expired listings or reset filters.'}
              </p>
              <button
                onClick={resetAllFilters}
                className="px-4 py-2 bg-cream-fill border border-card-border rounded-lg text-xs font-semibold text-charcoal hover:bg-cream transition-colors flex items-center gap-1.5"
              >
                <RotateCcw className="w-3.5 h-3.5 text-slate" />
                <span>Reset all filters</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
              {filtered.map((item) => (
                <DiscoverCard
                  key={item.id}
                  item={item}
                  isSaved={isItemSaved(item)}
                  pursuitEntry={getPursuitEntry(item)}
                  isWatching={isWatchingPage(item)}
                  matchReasons={profileMatchById[item.id]?.reasons || []}
                  onSave={() => handleSaveToOpportunities(item)}
                  onStartTracking={() => handleStartPursuitTracking(item)}
                  onOpenTracking={() => navigate('/tracking')}
                  onWatch={() => setTrackItem(item)}
                  onViewInOpportunities={() => navigate('/found')}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Track Modal */}
      {trackItem && (
        <TrackModal
          item={trackItem}
          loading={trackLoading}
          onConfirm={handleTrack}
          onClose={() => setTrackItem(null)}
        />
      )}
    </div>
  );
}

function DiscoverCard({
  item,
  isSaved,
  pursuitEntry,
  isWatching,
  matchReasons,
  onSave,
  onStartTracking,
  onOpenTracking,
  onWatch,
  onViewInOpportunities,
}: {
  item: DiscoverItem;
  isSaved: boolean;
  pursuitEntry?: TrackedOpportunityEntry;
  isWatching: boolean;
  matchReasons: string[];
  onSave: () => void;
  onStartTracking: () => void;
  onOpenTracking: () => void;
  onWatch: () => void;
  onViewInOpportunities: () => void;
  key?: any;
}) {
  const catLabel = CATEGORY_LABEL[item.category];
  const catColor = CATEGORY_COLOR[item.category];
  const regionBadge = item.region ? REGION_BADGE[item.region] ?? 'bg-gray-50 text-slate border-gray-200' : '';
  const dateStatus = computeDateStatus(item.date, item.dateType);

  return (
    <div
      className={`bg-card-white rounded-xl border p-5 hover:shadow-md transition-shadow flex flex-col ${
        dateStatus.isExpired ? 'border-red-200/80 bg-red-50/20 opacity-85' : 'border-card-border'
      }`}
    >
      {/* Header Badges: Fit / profile signal kept separate from Tracking stage */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className={`text-[11px] px-2.5 py-0.5 rounded-md border font-semibold ${catColor}`}>
            {catLabel}
          </span>
          <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/10 text-amber-800 border border-amber-300/40 font-semibold">
            Demo
          </span>
          {matchReasons.length > 0 && (
            <span className="text-[10px] px-2 py-0.5 rounded-md bg-[#DCE4CC] text-[#45562E] font-medium">
              {matchReasons[0]}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          {pursuitEntry && (
            <button
              type="button"
              onClick={onOpenTracking}
              className="flex items-center gap-1 text-[10px] font-semibold text-primary bg-cream-fill px-2 py-0.5 rounded-md border border-sage-accent/45 cursor-pointer"
              title="Open in Tracking"
            >
              <Target className="w-3 h-3 text-warm-accent" />
              <span>{TRACKING_STAGE_LABELS[pursuitEntry.stage]}</span>
            </button>
          )}
          {isWatching && (
            <span className="flex items-center gap-1 text-[10px] font-medium text-blue-600 bg-blue-50 px-1.5 py-0.5 rounded-md border border-blue-200">
              <Bell className="w-3 h-3" />
              Watching
            </span>
          )}
        </div>
      </div>

      {/* Title & Org */}
      <h3 className="font-bold text-[15px] text-charcoal leading-snug mb-1">
        {item.title}
      </h3>
      <p className="text-xs text-slate font-medium mb-3">{item.org}</p>

      {/* Verified Dates & Timing */}
      <div className="space-y-1.5 mb-3 bg-cream/40 p-2.5 rounded-lg border border-card-border/60">
        <div className="flex items-center justify-between gap-1.5 text-xs text-slate">
          <div className="flex items-center gap-1.5 min-w-0">
            <Calendar className="w-3.5 h-3.5 flex-shrink-0 text-slate/70" />
            <span className="truncate">{dateStatus.label}</span>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 pt-1 border-t border-card-border/40 text-[11px]">
          <div className="flex items-center gap-1.5">
            <Clock className="w-3 h-3 text-slate/60" />
            <span className="text-slate/70">Status:</span>
          </div>
          {dateStatus.isExpired ? (
            <span className="px-1.5 py-0.5 rounded font-bold bg-red-100 text-red-700 text-[10px]">
              {dateStatus.statusText}
            </span>
          ) : dateStatus.isClosingSoon ? (
            <span className="px-1.5 py-0.5 rounded font-semibold bg-amber-100 text-amber-800 text-[10px]">
              {dateStatus.statusText}
            </span>
          ) : (
            <span className="font-semibold text-charcoal text-[10px]">
              {dateStatus.statusText}
            </span>
          )}
        </div>
      </div>

      {/* Location */}
      <div className="flex items-center gap-1.5 text-xs text-slate mb-3">
        <MapPin className="w-3.5 h-3.5 flex-shrink-0 text-slate/60" />
        <span className="truncate">{item.location}</span>
      </div>

      {/* Tags */}
      {item.tags && item.tags.length > 0 && (
        <div className="flex flex-wrap gap-1.5 mb-3">
          {item.tags.map((tag) => (
            <span key={tag} className="text-[10px] px-2 py-0.5 rounded-full bg-cream-fill text-slate border border-card-border">
              {tag}
            </span>
          ))}
        </div>
      )}

      {/* Region badge */}
      {item.region && (
        <div className="mb-3">
          <span className={`text-[10px] px-2 py-0.5 rounded-full border font-medium ${regionBadge}`}>
            {item.region}
          </span>
        </div>
      )}

      {/* Source attribution & honesty disclaimer */}
      <div className="flex items-center gap-1.5 text-[10px] text-slate/60 mb-4">
        <Globe className="w-3 h-3 text-slate/50" />
        <span>Source: {item.source} · Demo sample</span>
      </div>

      {/* Unified Action Footer: Saving (All) is explicit and separate from Tracking */}
      <div className="mt-auto space-y-2 pt-3 border-t border-card-border/60">
        <div className="flex items-center gap-2">
          {isSaved ? (
            <div className="flex items-center gap-1.5 flex-1 min-w-0">
              <div className="flex-1 flex items-center justify-center gap-1 py-2 px-2.5 bg-green-50 text-green-700 border border-green-200 text-xs font-semibold rounded-lg truncate">
                <CheckCircle2 className="w-3.5 h-3.5 text-green-600 flex-shrink-0" />
                <span className="truncate">Saved to All</span>
              </div>
              <button
                onClick={onViewInOpportunities}
                className="py-2 px-2.5 bg-card-white border border-card-border rounded-lg text-xs font-semibold text-charcoal hover:bg-cream-fill transition-colors flex-shrink-0 cursor-pointer"
                title="Open in All"
              >
                Open
              </button>
            </div>
          ) : (
            <button
              onClick={onSave}
              className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 bg-burnt-orange text-white text-xs font-semibold rounded-lg hover:brightness-95 active:scale-[0.98] transition-all shadow-2xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Save to All</span>
            </button>
          )}

          <button
            onClick={onWatch}
            className="p-2 border border-card-border text-slate hover:text-charcoal rounded-lg hover:bg-cream-fill transition-colors flex-shrink-0 cursor-pointer"
            title="Watch page for updates"
          >
            <Bell className="w-3.5 h-3.5" />
          </button>

          {item.link && (
            <button
              onClick={() => window.open(item.link, '_blank')}
              className="p-2 border border-card-border text-slate hover:text-charcoal rounded-lg hover:bg-cream-fill transition-colors flex-shrink-0 cursor-pointer"
              title="Open original website"
            >
              <ExternalLink className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {pursuitEntry ? (
          <button
            type="button"
            onClick={onOpenTracking}
            className="w-full flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-cream-fill border border-sage-accent/50 text-charcoal text-xs font-semibold hover:bg-soft-green/60 transition-colors cursor-pointer"
          >
            <span className="flex items-center gap-1.5">
              <Target className="w-3.5 h-3.5 text-primary" />
              <span>Tracking · {TRACKING_STAGE_LABELS[pursuitEntry.stage]}</span>
            </span>
            <ArrowRight className="w-3.5 h-3.5 text-primary" />
          </button>
        ) : (
          <button
            type="button"
            onClick={onStartTracking}
            className="w-full flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-cream border border-card-border text-charcoal text-xs font-medium hover:bg-cream-fill/60 transition-colors cursor-pointer"
          >
            <Target className="w-3.5 h-3.5 text-warm-accent" />
            <span>Start tracking</span>
          </button>
        )}
      </div>
    </div>
  );
}

function EventCard({
  item,
  isSaved,
  onToggleSave,
}: {
  item: DiscoverItem;
  isSaved: boolean;
  onToggleSave: () => void;
}) {
  return (
    <div className="bg-card-white rounded-xl border border-card-border p-5 hover:shadow-md transition-shadow">
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-burnt-orange/10 flex items-center justify-center">
            <Calendar className="w-4 h-4 text-burnt-orange" />
          </div>
          <div>
            <h3 className="font-semibold text-sm text-charcoal">{item.title}</h3>
            <p className="text-xs text-slate">{item.org}</p>
          </div>
        </div>
        <button
          onClick={onToggleSave}
          className="p-1 rounded-md hover:bg-cream-fill transition-colors"
        >
          {isSaved ? (
            <BookmarkCheck className="w-4 h-4 text-burnt-orange" />
          ) : (
            <Bookmark className="w-4 h-4 text-slate/60" />
          )}
        </button>
      </div>

      <div className="space-y-1.5 mb-4">
        <div className="flex items-center gap-1.5 text-xs text-slate">
          <MapPin className="w-3.5 h-3.5" />
          <span>{item.location}</span>
        </div>
        <div className="flex items-center gap-1.5 text-xs text-slate">
          <Calendar className="w-3.5 h-3.5" />
          <span>{item.date ?? 'TBD'}</span>
        </div>
      </div>

      {item.link && (
        <button
          onClick={() => window.open(item.link, '_blank')}
          className="w-full flex items-center justify-center gap-1.5 py-2 px-3 border border-card-border text-charcoal text-xs font-medium rounded-lg hover:bg-cream-fill transition-colors"
        >
          <ExternalLink className="w-3.5 h-3.5" />
          View Event
        </button>
      )}
    </div>
  );
}

function TrackModal({
  item,
  loading,
  onConfirm,
  onClose,
}: {
  item: DiscoverItem;
  loading: boolean;
  onConfirm: (goal: string, email?: string) => void;
  onClose: () => void;
}) {
  const [goal, setGoal] = useState('Notify me about deadline changes');
  const [email, setEmail] = useState('');

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-sm">
      <div className="bg-card-white border border-card-border rounded-2xl shadow-2xl w-full max-w-md mx-4 overflow-hidden">
        <div className="px-6 py-5 border-b border-card-border">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-lg font-bold text-charcoal">Track changes</h3>
              <p className="text-sm text-slate mt-1">Monitor this page for changes</p>
            </div>
            <button
              onClick={onClose}
              className="p-1 rounded-md hover:bg-cream-fill transition-colors"
            >
              <X className="w-5 h-5 text-slate" />
            </button>
          </div>
        </div>

        <div className="px-6 py-5 space-y-4">
          <div className="bg-cream-fill rounded-lg p-3 border border-card-border">
            <p className="text-sm font-medium text-charcoal">{item.title}</p>
            <p className="text-xs text-slate mt-0.5">{item.org}</p>
            {item.link && (
              <p className="text-[10px] text-slate/60 mt-1 truncate">{item.link}</p>
            )}
          </div>

          <div>
            <label className="text-sm font-medium text-charcoal mb-1.5 block">Tracking goal</label>
            <select
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              className="input-field w-full"
            >
              <option>Notify me about deadline changes</option>
              <option>Notify me about new requirements</option>
              <option>Notify me about any changes</option>
            </select>
          </div>

          <div>
            <label className="text-sm font-medium text-charcoal mb-1.5 block">Email (optional)</label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="your@email.com"
              className="input-field w-full"
            />
          </div>
        </div>

        <div className="px-6 py-4 border-t border-card-border flex items-center justify-end gap-3">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate hover:text-charcoal transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => onConfirm(goal, email || undefined)}
            disabled={loading}
            className="btn-primary px-4 py-2 text-sm flex items-center gap-2"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading ? 'Setting up...' : 'Start tracking'}
          </button>
        </div>
      </div>
    </div>
  );
}

function SearchEventCard({
  item,
  onSave,
  onTrack,
}: {
  item: DiscoverItem;
  onSave: () => void;
  onTrack: () => void;
}) {
  return (
    <div className="bg-card-white rounded-xl border border-card-border p-4 hover:shadow-sm transition-shadow flex items-center gap-4">
      <div className="w-10 h-10 rounded-lg bg-cream-fill flex items-center justify-center flex-shrink-0">
        <LocateFixed className="w-5 h-5 text-burnt-orange" />
      </div>
      <div className="flex-1 min-w-0">
        <h4 className="text-sm font-semibold text-charcoal truncate">{item.title}</h4>
        <p className="text-xs text-slate truncate">{item.org} · {item.location}</p>
      </div>
      <div className="flex items-center gap-2 flex-shrink-0">
        <button
          onClick={onSave}
          className="p-1.5 rounded-md hover:bg-cream-fill transition-colors"
        >
          <Bookmark className="w-4 h-4 text-slate/60" />
        </button>
        <button
          onClick={onTrack}
          className="p-1.5 rounded-md hover:bg-cream-fill transition-colors"
        >
          <Bell className="w-4 h-4 text-slate/60" />
        </button>
        {item.link && (
          <button
            onClick={() => window.open(item.link, '_blank')}
            className="p-1.5 rounded-md hover:bg-cream-fill transition-colors"
          >
            <ArrowRight className="w-4 h-4 text-slate/60" />
          </button>
        )}
      </div>
    </div>
  );
}
