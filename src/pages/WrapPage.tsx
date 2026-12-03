import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  Clock,
  Download,
  Filter,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  ChevronDown,
  Layers,
  ArrowRight,
  RefreshCw,
  Search,
  Sparkles,
  Bookmark,
  Send,
  FileSpreadsheet,
  FileText,
  Eye,
  GitCommit,
  Info,
  CheckSquare,
  Square,
  Tag,
  Plus,
  MessageSquare,
  UserCheck,
  Edit2,
  CalendarCheck,
} from 'lucide-react';
import {
  getActivityEvents,
  getGoals,
  getTasks,
  getUniversityRecords,
  getJobOpportunityRecords,
  getInterviewRecords,
  saveTask,
  logActivityEvent,
} from '../services/activityLogService';
import {
  exportMultiTabExcelWorkbook,
  exportAllInUnifiedCSV,
  exportSheetAsCSV,
} from '../utils/workbookExport';
import type {
  ActivityEvent,
  GoalRecord,
  TaskRecord,
  PreferenceType,
  FitStatusType,
  InterviewRecord,
} from '../types/activity';
import ManualInterviewModal from '../components/ManualInterviewModal';

type PeriodMode = '7d' | '14d' | 'month' | 'custom';

export default function WrapPage() {
  const navigate = useNavigate();

  // State
  const [selectedGoalId, setSelectedGoalId] = useState<string>('all');
  const [periodMode, setPeriodMode] = useState<PeriodMode>('14d');
  const [customStartDate, setCustomStartDate] = useState<string>(() => {
    const d = new Date();
    d.setDate(d.getDate() - 14);
    return d.toISOString().split('T')[0];
  });
  const [customEndDate, setCustomEndDate] = useState<string>(() => {
    return new Date().toISOString().split('T')[0];
  });
  const [lastRefreshed, setLastRefreshed] = useState<Date>(new Date());
  const [showExportMenu, setShowExportMenu] = useState(false);

  // Manual Interview Modal state
  const [isInterviewModalOpen, setIsInterviewModalOpen] = useState(false);
  const [editingInterview, setEditingInterview] = useState<InterviewRecord | null>(null);

  // Data loaded from persistent store
  const [events, setEvents] = useState<ActivityEvent[]>([]);
  const [goals, setGoals] = useState<GoalRecord[]>([]);
  const [tasks, setTasks] = useState<TaskRecord[]>([]);
  const [interviews, setInterviews] = useState<InterviewRecord[]>([]);

  const reloadData = () => {
    setEvents(getActivityEvents());
    setGoals(getGoals());
    setTasks(getTasks());
    setInterviews(getInterviewRecords());
    setLastRefreshed(new Date());
  };

  useEffect(() => {
    reloadData();
  }, []);

  const userTimezone = useMemo(() => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
    } catch {
      return 'UTC';
    }
  }, []);

  // Compute active date range based on period mode
  const { startDate, endDate, dateRangeLabel } = useMemo(() => {
    const now = new Date();
    let start: Date;
    let end: Date = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);

    if (periodMode === '7d') {
      start = new Date(now.getTime() - 7 * 86400000);
      start.setHours(0, 0, 0, 0);
    } else if (periodMode === '14d') {
      start = new Date(now.getTime() - 14 * 86400000);
      start.setHours(0, 0, 0, 0);
    } else if (periodMode === 'month') {
      start = new Date(now.getTime() - 30 * 86400000);
      start.setHours(0, 0, 0, 0);
    } else {
      start = new Date(customStartDate + 'T00:00:00');
      end = new Date(customEndDate + 'T23:59:59');
    }

    const fmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    const label = `${fmt.format(start)} – ${fmt.format(end)} (${userTimezone})`;

    return { startDate: start, endDate: end, dateRangeLabel: label };
  }, [periodMode, customStartDate, customEndDate, userTimezone]);

  // Filter events within active period and goal
  const filteredEvents = useMemo(() => {
    return events.filter((e) => {
      const t = new Date(e.timestamp).getTime();
      const inRange = t >= startDate.getTime() && t <= endDate.getTime();
      if (!inRange) return false;
      if (selectedGoalId !== 'all') {
        return e.goal_id === selectedGoalId;
      }
      return true;
    });
  }, [events, startDate, endDate, selectedGoalId]);

  // Selected goal object
  const activeGoal = useMemo(() => {
    if (selectedGoalId === 'all') return null;
    return goals.find((g) => g.goal_id === selectedGoalId) || null;
  }, [selectedGoalId, goals]);

  // Summary Metrics calculated strictly from filtered events
  const metrics = useMemo(() => {
    let viewed = 0;
    let saved = 0;
    let compared = 0;
    let inProgress = 0;
    let submitted = 0;
    let responses = 0;
    let interviewEvents = 0;
    let offers = 0;
    let rejections = 0;

    for (const ev of filteredEvents) {
      if (ev.event_type === 'viewed') viewed++;
      else if (ev.event_type === 'saved' || ev.event_type === 'captured') saved++;
      else if (ev.event_type === 'compared') compared++;
      else if (ev.event_type === 'application_started') inProgress++;
      else if (ev.event_type === 'submitted') submitted++;
      else if (ev.event_type === 'response_received') responses++;
      else if (ev.event_type === 'interview') interviewEvents++;
      else if (ev.event_type === 'offer') offers++;
      else if (ev.event_type === 'rejection') rejections++;
      else if (ev.event_type === 'status_changed') {
        if (ev.new_status === 'in_progress' || ev.new_status === 'preparing') inProgress++;
        if (ev.new_status === 'submitted' || ev.new_status === 'applied') submitted++;
      }
    }

    const relevantTasks = tasks.filter((t) => {
      if (t.status === 'completed') return false;
      if (selectedGoalId !== 'all' && t.linked_goal_id !== selectedGoalId) return false;
      return true;
    });

    return {
      viewed,
      saved,
      compared,
      inProgress,
      submitted,
      outcomes: interviewEvents + offers + rejections + responses,
      interviews: interviewEvents || interviews.length,
      offers,
      rejections,
      responses,
      tasksDueCount: relevantTasks.length,
      tasksDueHighCount: relevantTasks.filter((t) => t.priority === 'high').length,
    };
  }, [filteredEvents, tasks, selectedGoalId, interviews]);

  // Tasks due list (up to 3 real tasks)
  const upcomingTasks = useMemo(() => {
    return tasks
      .filter((t) => {
        if (t.status === 'completed') return false;
        if (selectedGoalId !== 'all' && t.linked_goal_id !== selectedGoalId) return false;
        return true;
      })
      .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())
      .slice(0, 3);
  }, [tasks, selectedGoalId]);

  // Handle task completion toggle
  const handleToggleTask = (task: TaskRecord) => {
    const updatedStatus = task.status === 'completed' ? 'pending' : 'completed';
    const updated: TaskRecord = {
      ...task,
      status: updatedStatus,
      completed_at: updatedStatus === 'completed' ? new Date().toISOString() : undefined,
    };
    saveTask(updated);
    reloadData();
  };

  // Pipeline status aggregation
  const pipelineItems = useMemo(() => {
    const uni = getUniversityRecords();
    const jobs = getJobOpportunityRecords();

    const stages = {
      saved: [] as Array<{ id: string; title: string; org: string; pref: PreferenceType; fit: FitStatusType; type: string }>,
      evaluating: [] as Array<{ id: string; title: string; org: string; pref: PreferenceType; fit: FitStatusType; type: string }>,
      preparing: [] as Array<{ id: string; title: string; org: string; pref: PreferenceType; fit: FitStatusType; type: string }>,
      submitted: [] as Array<{ id: string; title: string; org: string; pref: PreferenceType; fit: FitStatusType; type: string }>,
      outcome: [] as Array<{ id: string; title: string; org: string; pref: PreferenceType; fit: FitStatusType; type: string }>,
    };

    uni.forEach((u) => {
      const item = {
        id: u.application_id,
        title: `${u.university} - ${u.program_degree}`,
        org: u.university,
        pref: u.preference,
        fit: u.fit_status,
        type: 'Degree Program',
      };
      if (u.applied_date) {
        stages.submitted.push(item);
      } else if (u.application_started_date || u.sop_status !== 'Not required' && u.sop_status !== 'Needed') {
        stages.preparing.push(item);
      } else if (u.fit_status === 'Check fit') {
        stages.evaluating.push(item);
      } else {
        stages.saved.push(item);
      }
    });

    jobs.forEach((j) => {
      const item = {
        id: j.record_id,
        title: j.title,
        org: j.organization,
        pref: j.preference,
        fit: j.fit_status,
        type: j.record_type,
      };
      const st = j.pipeline_status.toLowerCase();
      if (st === 'offer' || st === 'interview' || st === 'rejection') {
        stages.outcome.push(item);
      } else if (st === 'applied' || st === 'submitted') {
        stages.submitted.push(item);
      } else if (st === 'preparing' || st === 'in progress') {
        stages.preparing.push(item);
      } else if (st === 'evaluating') {
        stages.evaluating.push(item);
      } else {
        stages.saved.push(item);
      }
    });

    return stages;
  }, []);

  // Events grouped chronologically by day
  const eventsByDay = useMemo(() => {
    const map = new Map<string, ActivityEvent[]>();
    for (const ev of filteredEvents) {
      const day = new Date(ev.timestamp).toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
      if (!map.has(day)) {
        map.set(day, []);
      }
      map.get(day)!.push(ev);
    }
    return Array.from(map.entries());
  }, [filteredEvents]);

  const handleOpenNewInterview = () => {
    setEditingInterview(null);
    setIsInterviewModalOpen(true);
  };

  const handleEditInterview = (inv: InterviewRecord) => {
    setEditingInterview(inv);
    setIsInterviewModalOpen(true);
  };

  return (
    <div className="flex-1 flex flex-col h-full overflow-hidden bg-cream">
      {/* Top Header Bar */}
      <header className="bg-card-white border-b border-card-border px-6 py-4 flex flex-col md:flex-row md:items-center md:justify-between gap-4 flex-shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-charcoal text-white flex items-center justify-center shadow-xs">
            <Layers className="w-5 h-5 text-burnt-orange" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-charcoal tracking-tight">Wrap & Progress Recap</h1>
              <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200">
                Logged Facts
              </span>
            </div>
            <p className="text-xs text-slate mt-0.5 flex items-center gap-2">
              <span>{dateRangeLabel}</span>
              <span>•</span>
              <span className="flex items-center gap-1">
                <Clock className="w-3 h-3 text-slate/60" />
                Updated {lastRefreshed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </p>
          </div>
        </div>

        {/* Global Controls: Goal Filter, Period Selector, Interview Log, Refresh & Export */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Goal Selector */}
          <div className="relative">
            <select
              value={selectedGoalId}
              onChange={(e) => setSelectedGoalId(e.target.value)}
              className="appearance-none bg-cream border border-card-border rounded-lg pl-3 pr-8 py-2 text-xs font-semibold text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal cursor-pointer"
            >
              <option value="all">All Active Goals</option>
              {goals.map((g) => (
                <option key={g.goal_id} value={g.goal_id}>
                  {g.title.length > 36 ? g.title.slice(0, 34) + '…' : g.title}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3.5 h-3.5 text-slate pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2" />
          </div>

          {/* Period Selector */}
          <div className="inline-flex rounded-lg border border-card-border bg-cream p-0.5">
            <button
              onClick={() => setPeriodMode('7d')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                periodMode === '7d' ? 'bg-card-white text-charcoal shadow-2xs' : 'text-slate hover:text-charcoal'
              }`}
            >
              7 Days
            </button>
            <button
              onClick={() => setPeriodMode('14d')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                periodMode === '14d' ? 'bg-card-white text-charcoal shadow-2xs' : 'text-slate hover:text-charcoal'
              }`}
            >
              14 Days
            </button>
            <button
              onClick={() => setPeriodMode('month')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                periodMode === 'month' ? 'bg-card-white text-charcoal shadow-2xs' : 'text-slate hover:text-charcoal'
              }`}
            >
              Month
            </button>
            <button
              onClick={() => setPeriodMode('custom')}
              className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                periodMode === 'custom' ? 'bg-card-white text-charcoal shadow-2xs' : 'text-slate hover:text-charcoal'
              }`}
            >
              Custom
            </button>
          </div>

          {/* Custom Date Pickers if selected */}
          {periodMode === 'custom' && (
            <div className="flex items-center gap-1.5 bg-card-white border border-card-border rounded-lg px-2 py-1 text-xs">
              <input
                type="date"
                value={customStartDate}
                onChange={(e) => setCustomStartDate(e.target.value)}
                className="bg-transparent text-charcoal text-xs font-medium focus:outline-none"
              />
              <span className="text-slate">to</span>
              <input
                type="date"
                value={customEndDate}
                onChange={(e) => setCustomEndDate(e.target.value)}
                className="bg-transparent text-charcoal text-xs font-medium focus:outline-none"
              />
            </div>
          )}

          {/* Log Interview Button */}
          <button
            onClick={handleOpenNewInterview}
            className="inline-flex items-center gap-1.5 px-3 py-2 bg-card-white border border-card-border text-charcoal rounded-lg text-xs font-semibold hover:border-burnt-orange/50 hover:bg-cream transition-colors shadow-2xs"
          >
            <CalendarCheck className="w-3.5 h-3.5 text-burnt-orange" />
            <span>Log Interview</span>
          </button>

          {/* Refresh Button */}
          <button
            onClick={reloadData}
            title="Reload recent activity"
            className="p-2 border border-card-border bg-card-white rounded-lg text-slate hover:text-charcoal hover:bg-cream transition-colors"
          >
            <RefreshCw className="w-3.5 h-3.5" />
          </button>

          {/* Export Workbook Dropdown */}
          <div className="relative">
            <button
              onClick={() => setShowExportMenu(!showExportMenu)}
              className="inline-flex items-center gap-2 px-3.5 py-2 bg-charcoal text-white rounded-lg text-xs font-bold hover:bg-charcoal/90 transition-colors shadow-xs"
            >
              <Download className="w-3.5 h-3.5 text-burnt-orange" />
              <span>Export Workbook</span>
              <ChevronDown className="w-3.5 h-3.5 text-slate-300" />
            </button>

            {showExportMenu && (
              <div
                className="absolute right-0 mt-2 w-72 bg-card-white border border-card-border rounded-xl shadow-lg p-2 z-50 animate-fade-in"
                onClick={() => setShowExportMenu(false)}
              >
                <div className="px-2 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate">
                  Multi-Tab Excel (.xlsx)
                </div>
                <button
                  onClick={() => exportMultiTabExcelWorkbook()}
                  className="w-full text-left px-2.5 py-2 hover:bg-cream rounded-lg text-xs font-semibold text-charcoal flex items-center gap-2.5 transition-colors"
                >
                  <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                  <div>
                    <p className="leading-tight">All 6 Sheets in Excel (.xlsx)</p>
                    <p className="text-[10px] text-slate font-normal mt-0.5">
                      Read Me, Uni Apps, Jobs, Goals, Tasks, Log
                    </p>
                  </div>
                </button>

                <div className="my-1 border-t border-card-border" />
                <div className="px-2 py-1.5 text-[11px] font-bold uppercase tracking-wider text-slate">
                  CSV Formats (RFC 4180)
                </div>
                <button
                  onClick={() => exportAllInUnifiedCSV()}
                  className="w-full text-left px-2.5 py-2 hover:bg-cream rounded-lg text-xs font-semibold text-charcoal flex items-center gap-2.5 transition-colors"
                >
                  <FileText className="w-4 h-4 text-burnt-orange" />
                  <div>
                    <p className="leading-tight">Unified Master CSV</p>
                    <p className="text-[10px] text-slate font-normal mt-0.5">All tables clearly sectioned</p>
                  </div>
                </button>
                <button
                  onClick={() => exportSheetAsCSV('Activity Log')}
                  className="w-full text-left px-2.5 py-2 hover:bg-cream rounded-lg text-xs font-medium text-charcoal flex items-center gap-2.5 transition-colors"
                >
                  <Clock className="w-4 h-4 text-slate" />
                  <span>Activity Log CSV</span>
                </button>
                <button
                  onClick={() => exportSheetAsCSV('University Applications')}
                  className="w-full text-left px-2.5 py-2 hover:bg-cream rounded-lg text-xs font-medium text-charcoal flex items-center gap-2.5 transition-colors"
                >
                  <Bookmark className="w-4 h-4 text-slate" />
                  <span>University Applications CSV</span>
                </button>
                <button
                  onClick={() => exportSheetAsCSV('Jobs & Opportunities')}
                  className="w-full text-left px-2.5 py-2 hover:bg-cream rounded-lg text-xs font-medium text-charcoal flex items-center gap-2.5 transition-colors"
                >
                  <Tag className="w-4 h-4 text-slate" />
                  <span>Jobs & Opportunities CSV</span>
                </button>
                <button
                  onClick={() => exportSheetAsCSV('Goals')}
                  className="w-full text-left px-2.5 py-2 hover:bg-cream rounded-lg text-xs font-medium text-charcoal flex items-center gap-2.5 transition-colors"
                >
                  <Layers className="w-4 h-4 text-slate" />
                  <span>Goals CSV</span>
                </button>
                <button
                  onClick={() => exportSheetAsCSV('Tasks')}
                  className="w-full text-left px-2.5 py-2 hover:bg-cream rounded-lg text-xs font-medium text-charcoal flex items-center gap-2.5 transition-colors"
                >
                  <CheckSquare className="w-4 h-4 text-slate" />
                  <span>Tasks CSV</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main Scrollable Content */}
      <main className="flex-1 overflow-y-auto px-6 py-6 space-y-6">
        <div className="max-w-6xl mx-auto space-y-6">

          {/* 1. Summary Cards (4 Core Dimensions) */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* Card 1: Viewed / Saved / Compared */}
            <div className="bg-card-white border border-card-border rounded-xl p-4 shadow-2xs flex flex-col justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate flex items-center gap-1.5">
                  <Eye className="w-3.5 h-3.5 text-slate/70" />
                  Discovery & Evaluation
                </span>
                <div className="mt-3 flex items-baseline gap-3">
                  <div>
                    <span className="text-2xl font-bold text-charcoal">{metrics.viewed}</span>
                    <span className="text-[11px] text-slate ml-1">viewed</span>
                  </div>
                  <span className="text-slate/30">/</span>
                  <div>
                    <span className="text-2xl font-bold text-charcoal">{metrics.saved}</span>
                    <span className="text-[11px] text-slate ml-1">saved</span>
                  </div>
                  <span className="text-slate/30">/</span>
                  <div>
                    <span className="text-2xl font-bold text-charcoal">{metrics.compared}</span>
                    <span className="text-[11px] text-slate ml-1">compared</span>
                  </div>
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-card-border/60">
                <p className="text-[11px] text-slate/80 italic flex items-center gap-1">
                  <Info className="w-3 h-3 text-burnt-orange flex-shrink-0" />
                  Audit rule: A view is not an application.
                </p>
              </div>
            </div>

            {/* Card 2: In Progress / Submitted */}
            <div className="bg-card-white border border-card-border rounded-xl p-4 shadow-2xs flex flex-col justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate flex items-center gap-1.5">
                  <Send className="w-3.5 h-3.5 text-blue-600" />
                  Active Execution
                </span>
                <div className="mt-3 flex items-baseline gap-3">
                  <div>
                    <span className="text-2xl font-bold text-charcoal">{metrics.inProgress}</span>
                    <span className="text-[11px] text-slate ml-1">in progress</span>
                  </div>
                  <span className="text-slate/30">/</span>
                  <div>
                    <span className="text-2xl font-bold text-emerald-800">{metrics.submitted}</span>
                    <span className="text-[11px] text-emerald-800 ml-1">submitted</span>
                  </div>
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-card-border/60">
                <p className="text-[11px] text-slate">
                  {metrics.submitted > 0
                    ? `${metrics.submitted} verified applications recorded`
                    : 'Applications are only counted when submitted'}
                </p>
              </div>
            </div>

            {/* Card 3: Replies / Outcomes & Interviews */}
            <div className="bg-card-white border border-card-border rounded-xl p-4 shadow-2xs flex flex-col justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                  Verified Outcomes
                </span>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-charcoal">{metrics.outcomes}</span>
                  <span className="text-xs text-slate">logged responses & rounds</span>
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-card-border/60 flex items-center gap-2 text-[11px] text-slate">
                <span className="font-semibold text-charcoal">{metrics.interviews} interviews</span>
                <span>•</span>
                <span>{metrics.offers} offers</span>
                <span>•</span>
                <span>{metrics.rejections} closed</span>
              </div>
            </div>

            {/* Card 4: Next Actions Due */}
            <div className="bg-card-white border border-card-border rounded-xl p-4 shadow-2xs flex flex-col justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate flex items-center gap-1.5">
                  <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                  Next Actions Due
                </span>
                <div className="mt-3 flex items-baseline gap-2">
                  <span className="text-2xl font-bold text-charcoal">{metrics.tasksDueCount}</span>
                  <span className="text-xs text-slate">scheduled tasks</span>
                </div>
              </div>
              <div className="mt-3 pt-2.5 border-t border-card-border/60">
                <p className="text-[11px] text-slate">
                  {metrics.tasksDueHighCount > 0 ? (
                    <span className="text-amber-800 font-semibold">{metrics.tasksDueHighCount} high priority</span>
                  ) : (
                    'No urgent deadlines currently overdue'
                  )}
                </p>
              </div>
            </div>
          </section>

          {/* 2. Main View Grid: Measurable Goal Progress + Next Actions Due */}
          <section className="grid grid-cols-1 lg:grid-cols-3 gap-6">

            {/* Measurable Goal Progress (2 Cols) */}
            <div className="lg:col-span-2 bg-card-white border border-card-border rounded-xl p-5 shadow-2xs space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-card-border">
                <div className="flex items-center gap-2">
                  <Layers className="w-4 h-4 text-charcoal" />
                  <h2 className="text-sm font-bold text-charcoal">
                    {activeGoal ? activeGoal.title : 'Active Goals & Quantifiable Targets'}
                  </h2>
                </div>
                {activeGoal && (
                  <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-cream text-charcoal border border-card-border">
                    {activeGoal.category}
                  </span>
                )}
              </div>

              {/* Strict Measurable Evaluation: Only when user set a target! */}
              {activeGoal ? (
                activeGoal.target !== undefined && activeGoal.current_value !== undefined ? (
                  <div className="space-y-4 py-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-charcoal">
                        Verified Metric: {activeGoal.current_value} of {activeGoal.target} {activeGoal.measure_unit}
                      </span>
                      <span className="font-bold text-burnt-orange">
                        {Math.round((activeGoal.current_value / activeGoal.target) * 100)}% of target
                      </span>
                    </div>

                    <div className="w-full bg-cream-fill rounded-full h-2.5 overflow-hidden border border-card-border">
                      <div
                        className="bg-burnt-orange h-full rounded-full transition-all duration-500"
                        style={{
                          width: `${Math.min(100, (activeGoal.current_value / activeGoal.target) * 100)}%`,
                        }}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs pt-1">
                      <div className="p-2.5 bg-cream rounded-lg border border-card-border">
                        <span className="text-[10px] uppercase font-bold text-slate block">Cycle Target Window</span>
                        <span className="font-semibold text-charcoal">
                          {activeGoal.start_date} → {activeGoal.target_date}
                        </span>
                      </div>
                      <div className="p-2.5 bg-cream rounded-lg border border-card-border">
                        <span className="text-[10px] uppercase font-bold text-slate block">Remaining to Target</span>
                        <span className="font-semibold text-charcoal">
                          {Math.max(0, activeGoal.target - activeGoal.current_value)} {activeGoal.measure_unit} to go
                        </span>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="py-4 px-4 bg-cream rounded-lg border border-card-border text-xs text-charcoal leading-relaxed">
                    <div className="flex items-start gap-2.5">
                      <Info className="w-4 h-4 text-slate flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold text-charcoal">Exploratory / Non-numeric Goal</p>
                        <p className="text-slate mt-1">
                          You have not assigned a quantitative numerical quota to this goal. Progress is monitored
                          honestly via research milestones, captured opportunities, and active inquiries rather than
                          artificial percentages.
                        </p>
                      </div>
                    </div>
                  </div>
                )
              ) : (
                /* All Goals Overview */
                <div className="space-y-3">
                  <p className="text-xs text-slate">
                    Reviewing all tracked pursuits across education, career, and funding streams:
                  </p>
                  <div className="space-y-2.5">
                    {goals.map((g) => {
                      const hasTarget = g.target !== undefined && g.current_value !== undefined;
                      return (
                        <div
                          key={g.goal_id}
                          onClick={() => setSelectedGoalId(g.goal_id)}
                          className="p-3 bg-cream hover:bg-cream-fill rounded-lg border border-card-border transition-colors cursor-pointer flex items-center justify-between gap-3 group"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-bold text-charcoal truncate">{g.title}</span>
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-card-white border border-card-border text-slate">
                                {g.category}
                              </span>
                            </div>
                            <p className="text-[11px] text-slate mt-0.5">
                              {hasTarget
                                ? `Progress: ${g.current_value} / ${g.target} ${g.measure_unit} (${Math.round(
                                    (g.current_value! / g.target!) * 100
                                  )}%)`
                                : 'Exploratory milestone tracking (no numeric quota)'}
                            </p>
                          </div>
                          <ArrowRight className="w-3.5 h-3.5 text-slate group-hover:text-burnt-orange group-hover:translate-x-0.5 transition-all" />
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            {/* Up to 3 Real Existing Next Actions Due (1 Col) */}
            <div className="bg-card-white border border-card-border rounded-xl p-5 shadow-2xs space-y-4 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between pb-3 border-b border-card-border">
                  <div className="flex items-center gap-2">
                    <CheckSquare className="w-4 h-4 text-burnt-orange" />
                    <h2 className="text-sm font-bold text-charcoal">Real Next Actions Due</h2>
                  </div>
                  <span className="text-[11px] text-slate font-medium">Max 3 displayed</span>
                </div>

                <div className="mt-3 space-y-2.5">
                  {upcomingTasks.length > 0 ? (
                    upcomingTasks.map((t) => (
                      <div
                        key={t.task_id}
                        className="p-3 bg-cream rounded-lg border border-card-border space-y-1.5 hover:border-burnt-orange/30 transition-colors"
                      >
                        <div className="flex items-start gap-2.5">
                          <button
                            onClick={() => handleToggleTask(t)}
                            className="mt-0.5 text-slate hover:text-emerald-700 transition-colors"
                            title="Mark as completed"
                          >
                            <Square className="w-4 h-4" />
                          </button>
                          <div className="flex-1 min-w-0">
                            <p className="text-xs font-semibold text-charcoal leading-snug">{t.description}</p>
                            <p className="text-[11px] text-slate truncate mt-0.5">{t.linked_title}</p>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-1 border-t border-card-border/40 text-[10px]">
                          <span className="text-slate">Due: {t.due_at}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded font-semibold uppercase ${
                              t.priority === 'high'
                                ? 'bg-red-50 text-red-700 border border-red-200'
                                : 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {t.priority}
                          </span>
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="py-8 text-center text-xs text-slate space-y-1">
                      <p className="font-semibold text-charcoal">No pending tasks due</p>
                      <p>All scheduled next steps for this period are complete.</p>
                    </div>
                  )}
                </div>
              </div>

              <div className="pt-3 border-t border-card-border/60 text-center">
                <p className="text-[11px] text-slate/80 italic">
                  Honest rule: Only real tasks saved by the user are shown.
                </p>
              </div>
            </div>
          </section>

          {/* 3. Manual Interview Records & Reflections Section */}
          <section className="bg-card-white border border-card-border rounded-xl p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-card-border">
              <div className="flex items-center gap-2">
                <CalendarCheck className="w-4 h-4 text-charcoal" />
                <h2 className="text-sm font-bold text-charcoal">Manual Interview Records & Reflections</h2>
              </div>
              <button
                onClick={handleOpenNewInterview}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-cream hover:bg-cream-fill border border-card-border rounded-lg text-xs font-semibold text-charcoal transition-colors"
              >
                <Plus className="w-3.5 h-3.5 text-burnt-orange" />
                <span>Log New Interview</span>
              </button>
            </div>

            <p className="text-xs text-slate">
              User-authored records and reflections. Never inferred from external calendars or emails, and logging an interview does not automatically advance an application stage.
            </p>

            {interviews.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-1">
                {interviews.map((inv) => (
                  <div
                    key={inv.interview_id}
                    className="p-4 bg-cream rounded-xl border border-card-border space-y-3 hover:border-burnt-orange/40 transition-colors"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                              inv.interview_event_status === 'Scheduled'
                                ? 'bg-blue-100 text-blue-800'
                                : inv.interview_event_status === 'Completed'
                                ? 'bg-emerald-100 text-emerald-800'
                                : inv.interview_event_status === 'Rescheduled'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-red-100 text-red-800'
                            }`}
                          >
                            {inv.interview_event_status}
                          </span>
                          <span className="text-[11px] text-slate">
                            {inv.interview_type} • {inv.attendance_status}
                          </span>
                        </div>
                        <h3 className="text-xs font-bold text-charcoal mt-1 leading-snug">{inv.round_label}</h3>
                        <p className="text-[11px] text-slate truncate mt-0.5">{inv.linked_record_title}</p>
                      </div>

                      <button
                        onClick={() => handleEditInterview(inv)}
                        className="p-1.5 text-slate hover:text-charcoal bg-card-white border border-card-border rounded-lg hover:bg-cream transition-colors flex-shrink-0"
                        title="Edit Record or Reflections"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {/* Scheduled time info */}
                    <div className="text-[11px] text-slate flex items-center gap-1.5">
                      <Clock className="w-3 h-3 text-slate/70" />
                      <span>Scheduled: {new Date(inv.scheduled_at).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' })} at {new Date(inv.scheduled_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ({inv.timezone})</span>
                    </div>

                    {/* Result or feedback if recorded */}
                    {inv.result_or_feedback && (
                      <div className="p-2.5 bg-card-white rounded-lg border border-card-border text-xs">
                        <span className="text-[10px] uppercase font-bold text-slate block mb-0.5">Recorded Feedback</span>
                        <p className="text-charcoal">{inv.result_or_feedback}</p>
                      </div>
                    )}

                    {/* Skippable reflection takeaways */}
                    {(inv.reflection_what_went_well || inv.reflection_role_learnings || inv.reflection_chosen_next_step) && (
                      <div className="p-2.5 bg-card-white/80 rounded-lg border border-card-border/60 text-xs space-y-1.5">
                        <span className="text-[10px] uppercase font-bold text-charcoal flex items-center gap-1">
                          <MessageSquare className="w-3 h-3 text-burnt-orange" />
                          Personal Reflection Notes
                        </span>
                        {inv.reflection_what_went_well && (
                          <p className="text-[11px] text-slate">
                            <span className="font-semibold text-charcoal">Went well:</span> {inv.reflection_what_went_well}
                          </p>
                        )}
                        {inv.reflection_role_learnings && (
                          <p className="text-[11px] text-slate">
                            <span className="font-semibold text-charcoal">Learnings:</span> {inv.reflection_role_learnings}
                          </p>
                        )}
                        {inv.reflection_chosen_next_step && (
                          <p className="text-[11px] text-slate">
                            <span className="font-semibold text-charcoal">Chosen Next Step:</span> {inv.reflection_chosen_next_step}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-6 text-center text-xs text-slate space-y-1 bg-cream rounded-xl border border-card-border">
                <p className="font-semibold text-charcoal">No interview rounds currently logged</p>
                <p>Click "Log New Interview" to manually record an upcoming or past conversation.</p>
              </div>
            )}
          </section>

          {/* 4. Pipeline Status Board (Saved -> Evaluating -> Preparing -> Submitted -> Decision) */}
          <section className="bg-card-white border border-card-border rounded-xl p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-card-border">
              <div className="flex items-center gap-2">
                <Filter className="w-4 h-4 text-charcoal" />
                <h2 className="text-sm font-bold text-charcoal">Pipeline Status & Opportunity Fit</h2>
              </div>
              <div className="flex items-center gap-3 text-[11px] text-slate">
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-emerald-600" /> Good fit (verified)
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-amber-500" /> Check fit (unknowns)
                </span>
                <span className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-red-600" /> Not eligible (closed)
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
              {/* Stage: Saved */}
              <div className="p-3 bg-cream rounded-lg border border-card-border flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold uppercase text-slate">1. Saved</span>
                    <span className="text-xs font-bold text-charcoal">{pipelineItems.saved.length}</span>
                  </div>
                  <div className="space-y-1.5">
                    {pipelineItems.saved.map((item) => (
                      <div key={item.id} className="p-2 bg-card-white rounded border border-card-border text-xs">
                        <p className="font-semibold text-charcoal truncate">{item.title}</p>
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-slate">{item.pref}</span>
                          <span
                            className={`px-1 py-0.2 rounded font-medium ${
                              item.fit === 'Good fit'
                                ? 'bg-emerald-50 text-emerald-800'
                                : item.fit === 'Check fit'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-red-50 text-red-800'
                            }`}
                          >
                            {item.fit}
                          </span>
                        </div>
                      </div>
                    ))}
                    {pipelineItems.saved.length === 0 && (
                      <p className="text-[11px] text-slate/60 italic py-2 text-center">Empty</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Stage: Evaluating */}
              <div className="p-3 bg-cream rounded-lg border border-card-border flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold uppercase text-slate">2. Evaluating</span>
                    <span className="text-xs font-bold text-charcoal">{pipelineItems.evaluating.length}</span>
                  </div>
                  <div className="space-y-1.5">
                    {pipelineItems.evaluating.map((item) => (
                      <div key={item.id} className="p-2 bg-card-white rounded border border-card-border text-xs">
                        <p className="font-semibold text-charcoal truncate">{item.title}</p>
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-slate">{item.pref}</span>
                          <span
                            className={`px-1 py-0.2 rounded font-medium ${
                              item.fit === 'Good fit'
                                ? 'bg-emerald-50 text-emerald-800'
                                : item.fit === 'Check fit'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-red-50 text-red-800'
                            }`}
                          >
                            {item.fit}
                          </span>
                        </div>
                      </div>
                    ))}
                    {pipelineItems.evaluating.length === 0 && (
                      <p className="text-[11px] text-slate/60 italic py-2 text-center">Empty</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Stage: Preparing */}
              <div className="p-3 bg-cream rounded-lg border border-card-border flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold uppercase text-slate">3. Preparing</span>
                    <span className="text-xs font-bold text-charcoal">{pipelineItems.preparing.length}</span>
                  </div>
                  <div className="space-y-1.5">
                    {pipelineItems.preparing.map((item) => (
                      <div key={item.id} className="p-2 bg-card-white rounded border border-card-border text-xs">
                        <p className="font-semibold text-charcoal truncate">{item.title}</p>
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-slate">{item.pref}</span>
                          <span
                            className={`px-1 py-0.2 rounded font-medium ${
                              item.fit === 'Good fit'
                                ? 'bg-emerald-50 text-emerald-800'
                                : item.fit === 'Check fit'
                                ? 'bg-amber-50 text-amber-800'
                                : 'bg-red-50 text-red-800'
                            }`}
                          >
                            {item.fit}
                          </span>
                        </div>
                      </div>
                    ))}
                    {pipelineItems.preparing.length === 0 && (
                      <p className="text-[11px] text-slate/60 italic py-2 text-center">Empty</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Stage: Submitted */}
              <div className="p-3 bg-cream rounded-lg border border-card-border flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold uppercase text-emerald-800">4. Submitted</span>
                    <span className="text-xs font-bold text-emerald-800">{pipelineItems.submitted.length}</span>
                  </div>
                  <div className="space-y-1.5">
                    {pipelineItems.submitted.map((item) => (
                      <div key={item.id} className="p-2 bg-card-white rounded border border-emerald-200 text-xs">
                        <p className="font-semibold text-charcoal truncate">{item.title}</p>
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-slate">{item.pref}</span>
                          <span className="px-1 py-0.2 rounded font-medium bg-emerald-50 text-emerald-800">
                            {item.fit}
                          </span>
                        </div>
                      </div>
                    ))}
                    {pipelineItems.submitted.length === 0 && (
                      <p className="text-[11px] text-slate/60 italic py-2 text-center">No submissions</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Stage: Outcome */}
              <div className="p-3 bg-cream rounded-lg border border-card-border flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[11px] font-bold uppercase text-slate">5. Decision</span>
                    <span className="text-xs font-bold text-charcoal">{pipelineItems.outcome.length}</span>
                  </div>
                  <div className="space-y-1.5">
                    {pipelineItems.outcome.map((item) => (
                      <div key={item.id} className="p-2 bg-card-white rounded border border-card-border text-xs">
                        <p className="font-semibold text-charcoal truncate">{item.title}</p>
                        <div className="flex items-center justify-between mt-1 text-[10px]">
                          <span className="text-slate">{item.pref}</span>
                          <span className="text-slate/80">{item.fit}</span>
                        </div>
                      </div>
                    ))}
                    {pipelineItems.outcome.length === 0 && (
                      <p className="text-[11px] text-slate/60 italic py-2 text-center">Awaiting response</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </section>

          {/* 5. Chronological Persistent Activity Timeline */}
          <section className="bg-card-white border border-card-border rounded-xl p-5 shadow-2xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-card-border">
              <div className="flex items-center gap-2">
                <GitCommit className="w-4 h-4 text-charcoal" />
                <h2 className="text-sm font-bold text-charcoal">Chronological Activity Log</h2>
              </div>
              <span className="text-xs text-slate">
                {filteredEvents.length} persistent events recorded in this period
              </span>
            </div>

            {filteredEvents.length > 0 ? (
              <div className="space-y-6 pt-1">
                {eventsByDay.map(([dayStr, dayEvents]) => (
                  <div key={dayStr} className="space-y-2">
                    <div className="sticky top-0 bg-card-white py-1 z-10 flex items-center gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal bg-cream px-2 py-0.5 rounded border border-card-border">
                        {dayStr}
                      </span>
                      <div className="flex-1 h-px bg-card-border/60" />
                    </div>

                    <div className="divide-y divide-card-border/40 pl-2">
                      {dayEvents.map((ev) => {
                        const timeStr = new Date(ev.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        });
                        return (
                          <div
                            key={ev.event_id}
                            className="py-2.5 flex items-start justify-between gap-3 hover:bg-cream/40 rounded px-1 transition-colors"
                          >
                            <div className="flex items-start gap-3 min-w-0 flex-1">
                              <span className="text-[11px] text-slate font-mono whitespace-nowrap mt-0.5">
                                {timeStr}
                              </span>
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2 flex-wrap">
                                  <span
                                    className={`px-1.5 py-0.2 rounded text-[10px] font-bold uppercase tracking-wider ${
                                      ev.event_type === 'submitted'
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : ev.event_type === 'application_started'
                                        ? 'bg-blue-100 text-blue-800'
                                        : ev.event_type === 'viewed'
                                        ? 'bg-slate-100 text-slate-700'
                                        : ev.event_type === 'interview'
                                        ? 'bg-indigo-100 text-indigo-800'
                                        : ev.event_type === 'saved' || ev.event_type === 'captured'
                                        ? 'bg-amber-100 text-amber-800'
                                        : 'bg-purple-100 text-purple-800'
                                    }`}
                                  >
                                    {ev.event_type.replace(/_/g, ' ')}
                                  </span>
                                  <span className="text-xs font-semibold text-charcoal truncate">{ev.title}</span>
                                </div>
                                <p className="text-xs text-slate mt-0.5">{ev.action_detail}</p>
                                {ev.note && (
                                  <p className="text-[11px] text-slate/70 italic mt-0.5">Note: {ev.note}</p>
                                )}
                              </div>
                            </div>

                            {ev.source_url && (
                              <a
                                href={ev.source_url}
                                target="_blank"
                                rel="noreferrer"
                                className="text-slate/60 hover:text-burnt-orange p-1 flex-shrink-0"
                                title="Open source"
                              >
                                <ExternalLink className="w-3.5 h-3.5" />
                              </a>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="py-12 text-center text-xs text-slate space-y-2">
                <Info className="w-6 h-6 text-slate/50 mx-auto" />
                <p className="font-semibold text-charcoal">No logged activity during this period</p>
                <p className="max-w-md mx-auto text-slate/80">
                  Select a wider date range or start capturing, comparing, and applying to opportunities. All
                  actions are automatically preserved.
                </p>
              </div>
            )}
          </section>

        </div>
      </main>

      {/* Manual Interview Modal */}
      <ManualInterviewModal
        isOpen={isInterviewModalOpen}
        onClose={() => setIsInterviewModalOpen(false)}
        onSaved={reloadData}
        initialInterview={editingInterview}
      />
    </div>
  );
}
