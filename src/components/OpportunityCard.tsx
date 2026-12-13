import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { MoreVertical, Trash2, Eye, Archive, ArchiveRestore, Target } from 'lucide-react';
import { type Opportunity } from '../types';
import { useAuth } from '../context/AuthContext';
import { useOpportunities } from '../context/OpportunitiesContext';
import {
  TRACKING_STAGE_LABELS,
  TRACKING_UPDATED_EVENT,
  getTrackedEntry,
  startTrackingOpportunity,
  type TrackedOpportunityEntry,
} from '../utils/trackingStore';

const categoryColors: Record<string, string> = {
  fellowship: 'bg-purple-50 text-purple-700 border-purple-200',
  grant: 'bg-green-50 text-green-700 border-green-200',
  accelerator: 'bg-blue-50 text-blue-700 border-blue-200',
  job: 'bg-sky-50 text-sky-700 border-sky-200',
  conference: 'bg-amber-50 text-amber-700 border-amber-200',
  internship: 'bg-pink-50 text-pink-700 border-pink-200',
  events: 'bg-orange-50 text-orange-700 border-orange-200',
};

const statusStyles: Record<string, string> = {
  pending: 'border border-burnt-orange text-burnt-orange',
  saved: 'border border-burnt-orange text-burnt-orange',
  in_progress: 'bg-amber-100 text-amber-700',
  applied: 'border border-blue-400 text-blue-600',
  shortlisted: 'bg-blue-100 text-blue-700',
  rejected: 'bg-red-50 text-red-600 border border-red-200',
  awarded: 'bg-green-100 text-green-700',
  filed: 'bg-green-50 text-green-600 border border-green-300',
};

const categoryLabel: Record<string, string> = {
  fellowship: 'Fellowship',
  grant: 'Grant',
  accelerator: 'Accelerator',
  job: 'Job',
  conference: 'Conference',
  internship: 'Internship',
  events: 'Event',
};

const statusLabel: Record<string, string> = {
  pending: 'Pending',
  saved: 'Saved',
  in_progress: 'In Progress',
  applied: 'Applied',
  shortlisted: 'Shortlisted',
  rejected: 'Rejected',
  awarded: 'Awarded',
  filed: 'Filed',
};

interface OpportunityCardProps {
  opp: Opportunity;
  isSelected?: boolean;
  onClick?: (opp: Opportunity) => void;
  key?: any;
}

export default function OpportunityCard({ opp, isSelected, onClick }: OpportunityCardProps) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { deleteOpportunity, updateOpportunity } = useOpportunities();
  const [showMenu, setShowMenu] = useState(false);
  const [trackedEntry, setTrackedEntry] = useState<TrackedOpportunityEntry | undefined>(() =>
    getTrackedEntry(user?.id, opp.id)
  );

  useEffect(() => {
    setTrackedEntry(getTrackedEntry(user?.id, opp.id));
    const sync = () => setTrackedEntry(getTrackedEntry(user?.id, opp.id));
    window.addEventListener(TRACKING_UPDATED_EVENT, sync);
    return () => window.removeEventListener(TRACKING_UPDATED_EVENT, sync);
  }, [user?.id, opp.id]);

  return (
    <div
      onClick={() => onClick?.(opp)}
      className={`bg-card-white rounded-xl p-5 cursor-pointer transition-all duration-200 shadow-sm hover:shadow-md ${
        isSelected
          ? 'border-2 border-burnt-orange shadow-md'
          : 'border border-card-border hover:border-burnt-orange/50'
      }`}
    >
      {/* Top row */}
      <div className="flex items-start justify-between gap-2 mb-3" style={{ opacity: opp.archived ? 0.55 : 1 }}>
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className={`text-xs px-2.5 py-1 rounded-md border font-medium ${
              categoryColors[opp.category] ?? 'bg-gray-50 text-slate border-gray-200'
            }`}
          >
            {categoryLabel[opp.category] ?? opp.category}
          </span>
          {trackedEntry && (
            <span className="inline-flex items-center gap-1 text-[11px] px-2 py-0.5 rounded-md bg-cream-fill text-charcoal border border-sage-accent/45 font-semibold">
              <Target className="w-3 h-3 text-warm-accent" />
              <span>Tracking · {TRACKING_STAGE_LABELS[trackedEntry.stage]}</span>
            </span>
          )}
        </div>
        <div className="flex items-center gap-1">
          <span
            className={`text-xs px-2.5 py-1 rounded-md font-medium whitespace-nowrap ${
              statusStyles[opp.status] ?? 'bg-gray-100 text-slate'
            }`}
          >
            {statusLabel[opp.status] ?? opp.status}
          </span>
          {/* More options dropdown */}
          <div className="relative">
            <button
              onClick={(e) => {
                e.stopPropagation();
                setShowMenu(!showMenu);
              }}
              className="p-1 rounded-md hover:bg-cream-fill transition-colors"
            >
              <MoreVertical className="w-3.5 h-3.5 text-slate" />
            </button>
            {showMenu && (
              <>
                <div className="fixed inset-0 z-40" onClick={() => setShowMenu(false)} />
                <div className="absolute right-0 top-full mt-1 bg-card-white border border-card-border rounded-lg shadow-xl py-1 z-50 min-w-[140px]">
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onClick?.(opp);
                      setShowMenu(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-charcoal hover:bg-cream-fill transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    View More
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      if (trackedEntry) {
                        navigate(`/tracking?opp=${encodeURIComponent(opp.id)}`);
                      } else {
                        startTrackingOpportunity(user?.id, opp.id, { stage: 'considering' });
                      }
                      setShowMenu(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-charcoal hover:bg-cream-fill transition-colors"
                  >
                    <Target className="w-3.5 h-3.5 text-burnt-orange" />
                    {trackedEntry ? 'Open in Tracking' : 'Start tracking'}
                  </button>
                  <div className="border-t border-card-border mx-2" />
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      updateOpportunity(opp.id, { archived: !opp.archived });
                      setShowMenu(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-charcoal hover:bg-cream-fill transition-colors"
                  >
                    {opp.archived ? <ArchiveRestore className="w-3.5 h-3.5" /> : <Archive className="w-3.5 h-3.5" />}
                    {opp.archived ? 'Unarchive' : 'Archive'}
                  </button>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteOpportunity(opp.id);
                      setShowMenu(false);
                    }}
                    className="w-full flex items-center gap-2 px-3 py-2 text-sm text-red-600 hover:bg-red-50 transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Monitor status */}
      {(opp.monitorStatus === 'watching' || opp.monitorStatus === 'changed') && (
        <div
          className={`mb-3 px-2.5 py-2 rounded-lg text-xs ${
            opp.monitorStatus === 'changed'
              ? 'bg-amber-50 border border-amber-200 text-amber-800'
              : 'bg-cream-fill border border-card-border text-slate'
          }`}
        >
          {opp.monitorStatus === 'changed' ? (
            <>
              <span className="font-semibold">Something changed</span>
              {opp.changeSummary && <p className="mt-0.5 leading-snug">{opp.changeSummary}</p>}
              <button
                className="mt-1 text-burnt-orange font-semibold hover:underline"
                onClick={(e) => {
                  e.stopPropagation();
                  if (opp.link) window.open(opp.link, '_blank');
                }}
              >
                Check now →
              </button>
            </>
          ) : (
            <span>
              Watching — last checked {opp.lastCheckedAt ?? 'recently'}
            </span>
          )}
        </div>
      )}

      {/* Org name */}
      <h3 className="font-bold text-[18px] text-charcoal mb-2.5 leading-snug">
        {opp.org}
      </h3>

      {/* Title */}
      <p className="text-sm text-slate mb-3 line-clamp-1">{opp.title}</p>

      {/* Requirements preview */}
      {opp.requirements && opp.requirements.length > 0 && (
        <ul className="space-y-1 mb-4">
          {opp.requirements.slice(0, 3).map((req, i) => (
            <li key={i} className="flex items-start gap-1.5 text-xs text-slate">
              <span className="text-burnt-orange mt-0.5 flex-shrink-0">•</span>
              <span className="line-clamp-1">{req}</span>
            </li>
          ))}
        </ul>
      )}

      {/* Bottom row */}
      <div className="flex items-center justify-between gap-2 pt-2 border-t border-card-border/60">
        <span
          className={`text-xs font-medium ${
            opp.deadline
              ? opp.daysLeft <= 7
                ? 'text-red-500'
                : opp.daysLeft <= 14
                ? 'text-amber-600'
                : 'text-slate'
              : 'text-slate'
          }`}
        >
          {opp.deadline ? `${opp.daysLeft} days remaining` : 'No deadline set'}
        </span>
        <div className="flex items-center gap-3">
          {!trackedEntry && !opp.archived && (
            <button
              type="button"
              className="text-xs font-medium text-charcoal/80 hover:text-burnt-orange transition-colors cursor-pointer"
              onClick={(e) => {
                e.stopPropagation();
                startTrackingOpportunity(user?.id, opp.id, { stage: 'considering' });
              }}
            >
              Start tracking
            </button>
          )}
          <button
            className="text-xs font-semibold text-burnt-orange hover:text-burnt-orange/80 transition-colors cursor-pointer"
            onClick={(e) => {
              e.stopPropagation();
              onClick?.(opp);
            }}
          >
            View More →
          </button>
        </div>
      </div>
    </div>
  );
}
