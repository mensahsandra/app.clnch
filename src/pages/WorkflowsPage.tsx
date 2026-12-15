import { useState, useMemo, useEffect } from 'react';
import {
  GitBranch,
  Search,
  Plus,
  Play,
  Pause,
  Trash2,
  Clock,
  CheckCircle2,
  ExternalLink,
  Mail,
  Smartphone,
  MessageCircle,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  AlertCircle,
  GraduationCap,
  Rocket,
  Briefcase,
  Sliders,
  RefreshCw,
  Globe,
  Rss,
  X,
  ChevronDown,
  ChevronUp,
  Check,
  Info,
  Layers,
  Tag,
  Calendar,
  ClipboardCheck,
  BookOpen,
  Newspaper,
  AlertTriangle,
  Inbox,
  Filter,
  Eye,
  Film,
  Languages,
  CloudSun,
  Percent,
  Building2,
  Scale,
  TrendingDown,
  Compass,
  Edit2,
  List,
  ArrowLeft,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useMemory, type WorkflowItem, type WorkflowSource } from '../context/MemoryContext';
import { WORKFLOW_PRESETS, type WorkflowPreset } from '../data/workflowPresets';
import {
  type ScheduleConfig,
  getScheduleSummary,
  calculateNextRun,
  formatNextRunRelative,
  getUserTimezone,
} from '../utils/scheduleCalculator';
import ExecutionStepper from '../components/ExecutionStepper';
import { CLNCH_EXECUTION_SCENARIOS } from '../data/executionStepperSamples';
import type { ExecutionStep } from '../types/executionStepper';

const PERSONA_FILTERS = [
  { id: 'all', label: 'All Routines' },
  { id: 'student', label: 'Academic & Student', icon: GraduationCap },
  { id: 'career', label: 'Career & Jobs', icon: Briefcase },
  { id: 'tracker', label: 'Application Trackers', icon: ClipboardCheck },
  { id: 'founder', label: 'Founders & Builders', icon: Rocket },
  { id: 'lifestyle', label: 'Lifestyle & Tasks', icon: Film },
  { id: 'consumer', label: 'Consumer & Deals', icon: Tag },
  { id: 'custom', label: 'Custom', icon: Sliders },
];

const PRESET_CATEGORIES = [
  { id: 'all', label: 'All Presets' },
  { id: 'scheduled', label: 'Scheduled Tasks' },
  { id: 'academic', label: 'Academic & Student' },
  { id: 'career', label: 'Career & Jobs' },
  { id: 'founders', label: 'Founders' },
  { id: 'lifestyle', label: 'Lifestyle' },
  { id: 'consumer', label: 'Consumer' },
];

const SOURCE_TYPE_LABELS: Record<WorkflowSource['type'], { label: string; placeholder: string; icon: any; note?: string }> = {
  website: { label: 'Website URL', placeholder: 'https://company.com/careers', icon: Globe },
  feed: { label: 'RSS / Atom Feed', placeholder: 'https://news.ycombinator.com/rss', icon: Rss },
  search_query: { label: 'Web Search Query', placeholder: 'e.g. software engineer remote vacancies worldwide', icon: Search, note: 'Requires web search API or simulated search crawl.' },
  topic: { label: 'Topic / Keywords', placeholder: 'e.g. Generative Audio, Local LLMs', icon: Compass },
  reddit: { label: 'Reddit Subreddit / Query', placeholder: 'e.g. r/cscareerquestions', icon: MessageCircle, note: 'Setup required: Reddit API credentials needed.' },
  twitter: { label: 'X / Twitter Query', placeholder: 'e.g. @stripe OR #buildinpublic', icon: MessageCircle, note: 'Setup required: X Developer API token needed.' },
  discord: { label: 'Discord Channel', placeholder: 'e.g. Channel ID or Server invite', icon: MessageCircle, note: 'Setup required: Discord bot invite needed.' },
  gmail: { label: 'Gmail Mailbox Query', placeholder: 'e.g. label:application-confirmation', icon: Inbox, note: 'Setup required: Mailbox OAuth read permission needed.' },
};

const COMMON_TIMEZONES = [
  'UTC',
  'Africa/Accra',
  'Africa/Lagos',
  'Europe/London',
  'Europe/Paris',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Asia/Dubai',
  'Asia/Singapore',
  'Asia/Tokyo',
];

export default function WorkflowsPage() {
  const { user } = useAuth();
  const {
    workflows,
    addWorkflow,
    updateWorkflow,
    toggleWorkflowStatus,
    deleteWorkflow,
    triggerWorkflowCheck,
  } = useMemory();

  // Navigation state: "all" routines or "scheduled" upcoming runs
  const [activeView, setActiveView] = useState<'all' | 'scheduled'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedPersona, setSelectedPersona] = useState<string>('all');
  const [selectedWfId, setSelectedWfId] = useState<string | null>(() => workflows[0]?.id ?? null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showBrowseAllModal, setShowBrowseAllModal] = useState(false);
  const [runningId, setRunningId] = useState<string | null>(null);
  const [activityFeedTab, setActivityFeedTab] = useState<'routine' | 'simulator'>('routine');

  // Inspector quick source addition state
  const [inspectorNewSource, setInspectorNewSource] = useState('');
  const [inspectorSourceType, setInspectorSourceType] = useState<WorkflowSource['type']>('website');

  // 3-Stage Progressive Creation Modal State
  const [formStage, setFormStage] = useState<1 | 2 | 3>(1);
  const [showDiscardConfirm, setShowDiscardConfirm] = useState(false);

  // Creation Form State
  const [formMode, setFormMode] = useState<'monitor' | 'scheduled_task'>('scheduled_task');
  const [activePresetId, setActivePresetId] = useState<string>('job_matches_scheduled');
  const [formTitle, setFormTitle] = useState('Bi-Weekly Remote Job Matches');
  const [formPersona, setFormPersona] = useState<WorkflowItem['persona']>('career');
  const [formDescription, setFormDescription] = useState('Executes a targeted search for open vacancies and internships matching skills every Monday and Thursday morning.');
  const [formInstructions, setFormInstructions] = useState('Search target careers and ATS portals for open roles matching my specified keywords. Filter for Remote Only roles and highlight requirements and salary bands.');
  const [formAlertCondition, setFormAlertCondition] = useState('Matching vacancies found during scheduled scan');
  const [formTaskLocation, setFormTaskLocation] = useState('');

  // Schedule Engine State (Part 5)
  const [scheduleType, setScheduleType] = useState<ScheduleConfig['type']>('weekdays');
  const [scheduleTime, setScheduleTime] = useState<string>('09:00');
  const [scheduleTimezone, setScheduleTimezone] = useState<string>(() => getUserTimezone());
  const [scheduleSelectedDays, setScheduleSelectedDays] = useState<number[]>([1, 4]); // Monday and Thursday default!
  const [scheduleMonthlyDay, setScheduleMonthlyDay] = useState<number>(1);
  const [scheduleStartDate, setScheduleStartDate] = useState<string>('');
  const [scheduleEndDate, setScheduleEndDate] = useState<string>('');

  // Multiple sources state (supporting 25+ sources)
  const [formSources, setFormSources] = useState<WorkflowSource[]>([
    { id: 'src-1', url: 'https://jobs.lever.co', label: 'Lever Job Boards', type: 'website', enabled: true, status: 'active' },
    { id: 'src-2', url: 'Software Engineer Remote', label: 'Remote Software Roles', type: 'search_query', query: 'Software Engineer Remote', enabled: true, status: 'active' },
  ]);
  const [newUrlInput, setNewUrlInput] = useState('');
  const [newUrlLabel, setNewUrlLabel] = useState('');
  const [newUrlType, setNewUrlType] = useState<WorkflowSource['type']>('website');
  const [showBulkAdd, setShowBulkAdd] = useState(false);
  const [bulkUrlsText, setBulkUrlsText] = useState('');
  const [sourceError, setSourceError] = useState<string | null>(null);

  // Notification channels state
  const [formChannels, setFormChannels] = useState({
    inApp: true,
    email: true,
    whatsapp: false,
    discord: false,
  });
  const [formRecipientEmail, setFormRecipientEmail] = useState(() => user?.email || '');
  const [formWhatsAppPhone, setFormWhatsAppPhone] = useState('');
  const [formDiscordWebhook, setFormDiscordWebhook] = useState('');
  const [formNotificationPreference, setFormNotificationPreference] = useState<'instant' | 'digest'>('instant');

  // Job Search specific filters
  const [formJobKeywords, setFormJobKeywords] = useState('Frontend Engineer, Product Designer');
  const [formJobLocation, setFormJobLocation] = useState('Worldwide or Remote');
  const [formJobWorkArrangement, setFormJobWorkArrangement] = useState<'remote' | 'hybrid' | 'onsite' | 'any'>('remote');

  // Academic / Coursework specific filters
  const [formCourseName, setFormCourseName] = useState('Introduction to Computer Science');
  const [formCourseNotices, setFormCourseNotices] = useState('Assignment deadlines, grading rubrics, exam schedules');

  // Helper flags for conditional form rendering
  const isJobRelated = useMemo(() => {
    return (
      formPersona === 'career' ||
      activePresetId.includes('job') ||
      activePresetId.includes('internship') ||
      activePresetId === 'job_search' ||
      activePresetId === 'job_matches_scheduled'
    );
  }, [formPersona, activePresetId]);

  const isAcademicRelated = useMemo(() => {
    return (
      formPersona === 'student' ||
      activePresetId.includes('course') ||
      activePresetId.includes('student') ||
      activePresetId.includes('academic') ||
      activePresetId.includes('scholarship')
    );
  }, [formPersona, activePresetId]);

  // Advanced & Rules settings
  const [formFrequency, setFormFrequency] = useState<WorkflowItem['frequency']>('daily');
  const [formMatchProfile, setFormMatchProfile] = useState(true);
  const [formAutoDraft, setFormAutoDraft] = useState(true);
  const [showAdvanced, setShowAdvanced] = useState(false);

  // Preset browser modal state
  const [presetSearch, setPresetSearch] = useState('');
  const [presetCategoryFilter, setPresetCategoryFilter] = useState('all');

  // Active preset object
  const currentPreset = useMemo(() => {
    return WORKFLOW_PRESETS.find((p) => p.id === activePresetId) || WORKFLOW_PRESETS[0];
  }, [activePresetId]);

  // Computed schedule preview
  const currentScheduleConfig: ScheduleConfig = useMemo(() => ({
    type: scheduleType,
    time: scheduleTime,
    timezone: scheduleTimezone,
    selectedDays: scheduleSelectedDays,
    monthlyDay: scheduleMonthlyDay,
    startDate: scheduleStartDate || undefined,
    endDate: scheduleEndDate || undefined,
  }), [scheduleType, scheduleTime, scheduleTimezone, scheduleSelectedDays, scheduleMonthlyDay, scheduleStartDate, scheduleEndDate]);

  const scheduleSummaryText = useMemo(() => {
    return getScheduleSummary(currentScheduleConfig);
  }, [currentScheduleConfig]);

  const scheduleNextRunPreview = useMemo(() => {
    return calculateNextRun(currentScheduleConfig);
  }, [currentScheduleConfig]);

  // Filtered workflows for "All Routines" view
  const filteredWorkflows = useMemo(() => {
    return workflows.filter((w) => {
      const matchesPersona = selectedPersona === 'all' || w.persona === selectedPersona;
      const matchesQuery =
        searchQuery.trim() === '' ||
        w.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        w.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (w.instructions && w.instructions.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchesPersona && matchesQuery;
    });
  }, [workflows, selectedPersona, searchQuery]);

  // Scheduled workflows (Part 3 & 5: Unified routine records)
  const scheduledWorkflows = useMemo(() => {
    return workflows
      .filter((w) => {
        const matchesQuery =
          searchQuery.trim() === '' ||
          w.title.toLowerCase().includes(searchQuery.toLowerCase());
        return matchesQuery && (w.schedule || w.nextRunAt);
      })
      .sort((a, b) => {
        const aNext = a.nextRunAt ? new Date(a.nextRunAt).getTime() : Infinity;
        const bNext = b.nextRunAt ? new Date(b.nextRunAt).getTime() : Infinity;
        return aNext - bNext;
      });
  }, [workflows, searchQuery]);

  const selectedWf =
    workflows.find((w) => w.id === selectedWfId) || filteredWorkflows[0] || null;

  // Normalise sources for selected workflow
  const selectedSources: WorkflowSource[] = useMemo(() => {
    if (!selectedWf) return [];
    if (selectedWf.sources && selectedWf.sources.length > 0) {
      return selectedWf.sources;
    }
    if (selectedWf.targetUrl) {
      return [
        {
          id: 'src-default',
          url: selectedWf.targetUrl,
          type: 'website',
          label: 'Primary Target URL',
          enabled: true,
          status: 'active',
        },
      ];
    }
    return [];
  }, [selectedWf]);

  const selectedWorkflowSteps: ExecutionStep[] = useMemo(() => {
    if (!selectedWf) return [];
    const isCurrentlyRunning = runningId === selectedWf.id;
    const enabledSources = selectedSources.filter((s) => s.enabled);

    const steps: ExecutionStep[] = [
      {
        id: `wf-${selectedWf.id}-scan`,
        label: `Scan ${enabledSources.length || 1} configured ${
          enabledSources.length === 1 ? 'source' : 'sources'
        } for updates`,
        status: isCurrentlyRunning ? 'running' : 'completed',
        durationMs: isCurrentlyRunning ? 1_000 : 12_400,
        details: {
          toolOrModel: 'Cly Routine Watcher · Web Retriever',
          timestamp: selectedWf.lastCheckedAt
            ? new Date(selectedWf.lastCheckedAt).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
              })
            : 'Ready',
          summary:
            selectedWf.instructions ||
            selectedWf.description ||
            'Scanning attached sources for matching opportunities.',
          sources: enabledSources.slice(0, 5).map((src) => ({
            label: src.label || src.url,
            url: src.url.startsWith('http') ? src.url : undefined,
            note: src.type === 'search_query' ? 'Search query' : src.type,
          })),
          extractedFields: [
            { label: 'Active sources', value: `${enabledSources.length}` },
            { label: 'Mode', value: selectedWf.mode === 'scheduled_task' ? 'Scheduled task' : 'Watcher' },
          ],
          confidenceNote:
            enabledSources.length > 0
              ? 'All enabled sources verified cleanly.'
              : 'No active sources enabled on this routine.',
        },
        children:
          enabledSources.length > 0
            ? enabledSources.slice(0, 4).map((src, idx) => ({
                id: `wf-${selectedWf.id}-src-${src.id || idx}`,
                label: `Check ${src.label || src.url}`,
                status: isCurrentlyRunning && idx === 0 ? 'running' : 'completed',
                durationMs: isCurrentlyRunning && idx === 0 ? 1_000 : 3_200 + idx * 900,
                details: {
                  toolOrModel: SOURCE_TYPE_LABELS[src.type]?.label || 'Web Fetch',
                  timestamp: 'Latest run',
                  summary: `Checked "${src.label || src.url}" against routine criteria.`,
                  sources: src.url.startsWith('http')
                    ? [{ label: src.label || src.url, url: src.url }]
                    : undefined,
                },
              }))
            : undefined,
      },
      {
        id: `wf-${selectedWf.id}-fit`,
        label: 'Verify eligibility against profile context',
        status: isCurrentlyRunning
          ? 'queued'
          : selectedWf.matchAgainstProfile
            ? 'completed'
            : 'skipped',
        durationMs: isCurrentlyRunning ? 0 : selectedWf.matchAgainstProfile ? 8_600 : 0,
        details: {
          toolOrModel: 'Cly Profile Fit Evaluator',
          timestamp: 'Latest run',
          summary: selectedWf.matchAgainstProfile
            ? 'Cross-checked discovered leads against your uploaded CV, location, and active goals.'
            : 'Profile matching is toggled off for this routine.',
          confidenceNote: selectedWf.matchAgainstProfile
            ? 'Grounded in active CLNCH profile and Knowledge notes.'
            : undefined,
        },
      },
      ...(selectedWf.logs || []).slice(0, 3).map((log, idx) => {
        const lower = log.message.toLowerCase();
        const needsReview =
          lower.includes('missing') || lower.includes('conflict') || lower.includes('setup');
        return {
          id: `wf-log-${log.id || idx}`,
          label:
            log.message.length > 72
              ? `${log.message.slice(0, 69).trim()}...`
              : log.message,
          status: (needsReview ? 'needs_review' : 'completed') as ExecutionStep['status'],
          durationMs: 4_500 + idx * 1_800,
          details: {
            toolOrModel: 'Routine Delivery Log',
            timestamp: log.date,
            summary: log.message,
            conflictsOrMissing: needsReview ? [log.message] : undefined,
          },
        };
      }),
    ];

    return steps;
  }, [selectedWf, selectedSources, runningId]);

  const handleRunNow = (id: string) => {
    setRunningId(id);
    setTimeout(() => {
      triggerWorkflowCheck(id);
      setRunningId(null);
    }, 1800);
  };

  // Toggle single source inside inspector
  const handleToggleInspectorSource = (sourceId: string) => {
    if (!selectedWf) return;
    const updated = selectedSources.map((s) => {
      if (s.id === sourceId) {
        const nextEnabled = !s.enabled;
        return {
          ...s,
          enabled: nextEnabled,
          status: (nextEnabled ? 'active' : 'paused') as WorkflowSource['status'],
        };
      }
      return s;
    });
    updateWorkflow(selectedWf.id, { sources: updated });
  };

  // Add new source in inspector
  const handleAddSourceInInspector = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedWf || !inspectorNewSource.trim()) return;

    let cleanVal = inspectorNewSource.trim();
    if (inspectorSourceType === 'website' || inspectorSourceType === 'feed') {
      if (!cleanVal.startsWith('http://') && !cleanVal.startsWith('https://') && !cleanVal.startsWith('feed://')) {
        cleanVal = `https://${cleanVal}`;
      }
    }

    if (selectedSources.some((s) => s.url.toLowerCase() === cleanVal.toLowerCase())) {
      alert('This source is already in your sources list.');
      return;
    }

    const newSource: WorkflowSource = {
      id: `src-${Date.now()}`,
      url: cleanVal,
      type: inspectorSourceType,
      label: cleanVal.replace(/^https?:\/\//, '').split('/')[0],
      enabled: true,
      status: 'active',
    };

    updateWorkflow(selectedWf.id, { sources: [...selectedSources, newSource] });
    setInspectorNewSource('');
  };

  // Delete single source in inspector
  const handleDeleteSourceInInspector = (sourceId: string) => {
    if (!selectedWf) return;
    const updated = selectedSources.filter((s) => s.id !== sourceId);
    updateWorkflow(selectedWf.id, { sources: updated });
  };

  // Apply a template preset (prefills editable values without saving)
  const applyPreset = (preset: WorkflowPreset) => {
    setActivePresetId(preset.id);
    setFormMode(preset.mode);
    setFormTitle(preset.title);
    setFormPersona(preset.persona);
    setFormDescription(preset.description);
    setFormInstructions(preset.instructions || preset.description);
    setFormAlertCondition(preset.defaultAlertCondition || 'Conditions met during execution');
    setFormFrequency(preset.suggestedFrequency);
    setFormChannels(preset.suggestedChannels);

    if (preset.suggestedSchedule) {
      setScheduleType(preset.suggestedSchedule.type);
      setScheduleTime(preset.suggestedSchedule.time || '09:00');
      setScheduleSelectedDays(preset.suggestedSchedule.selectedDays || [1]);
      setScheduleMonthlyDay(preset.suggestedSchedule.monthlyDay || 1);
    }

    const mappedSources: WorkflowSource[] = preset.suggestedSources.map((s, idx) => ({
      id: `src-${Date.now()}-${idx}`,
      url: s.url,
      label: s.label,
      type: s.type,
      query: s.query,
      enabled: true,
      status: 'active',
    }));
    setFormSources(mappedSources);

    if (preset.jobFilters) {
      setFormJobKeywords(preset.jobFilters.keywords);
      setFormJobLocation(preset.jobFilters.location);
      setFormJobWorkArrangement(preset.jobFilters.workArrangement);
    }

    setShowBrowseAllModal(false);
  };

  // Add individual source in create modal
  const handleAddFormSource = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSourceError(null);

    let cleanVal = newUrlInput.trim();
    if (!cleanVal) return;

    if (newUrlType === 'website' || newUrlType === 'feed') {
      if (!cleanVal.startsWith('http://') && !cleanVal.startsWith('https://') && !cleanVal.startsWith('feed://')) {
        cleanVal = `https://${cleanVal}`;
      }
    }

    if (formSources.some((s) => s.url.toLowerCase() === cleanVal.toLowerCase())) {
      setSourceError('This source has already been added to this routine.');
      return;
    }

    if (formSources.length >= 35) {
      setSourceError('Maximum 35 sources per workflow routine reached.');
      return;
    }

    const newSource: WorkflowSource = {
      id: `src-${Date.now()}-${formSources.length}`,
      url: cleanVal,
      label: newUrlLabel.trim() || cleanVal.replace(/^https?:\/\//, '').split('/')[0],
      type: newUrlType,
      enabled: true,
      status: 'active',
    };

    setFormSources((prev) => [...prev, newSource]);
    setNewUrlInput('');
    setNewUrlLabel('');
  };

  // Bulk add sources in create modal
  const handleBulkAddSources = () => {
    setSourceError(null);
    if (!bulkUrlsText.trim()) return;

    const rawList = bulkUrlsText
      .split(/[\n,]+/)
      .map((u) => u.trim())
      .filter((u) => u.length > 2);

    const newItems: WorkflowSource[] = [];
    let duplicatesCount = 0;

    for (const raw of rawList) {
      let cleanVal = raw;
      if (!cleanVal.startsWith('http://') && !cleanVal.startsWith('https://') && !cleanVal.startsWith('feed://')) {
        cleanVal = `https://${cleanVal}`;
      }

      const isExisting =
        formSources.some((s) => s.url.toLowerCase() === cleanVal.toLowerCase()) ||
        newItems.some((s) => s.url.toLowerCase() === cleanVal.toLowerCase());

      if (isExisting) {
        duplicatesCount++;
        continue;
      }

      newItems.push({
        id: `src-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
        url: cleanVal,
        label: cleanVal.replace(/^https?:\/\//, '').split('/')[0],
        type: cleanVal.includes('/feed') || cleanVal.includes('.rss') || cleanVal.includes('.xml') ? 'feed' : 'website',
        enabled: true,
        status: 'active',
      });
    }

    if (newItems.length > 0) {
      setFormSources((prev) => [...prev, ...newItems].slice(0, 35));
      setBulkUrlsText('');
      setShowBulkAdd(false);
    }

    if (duplicatesCount > 0) {
      setSourceError(`Added ${newItems.length} source(s). Skipped ${duplicatesCount} duplicate(s).`);
    }
  };

  // Remove source in create modal
  const handleRemoveFormSource = (sourceId: string) => {
    setFormSources((prev) => prev.filter((s) => s.id !== sourceId));
  };

  // Toggle source in create modal
  const handleToggleFormSource = (sourceId: string) => {
    setFormSources((prev) =>
      prev.map((s) => (s.id === sourceId ? { ...s, enabled: !s.enabled } : s))
    );
  };

  // Weekday toggle handler
  const handleToggleWeekday = (dayNum: number) => {
    setScheduleSelectedDays((prev) => {
      if (prev.includes(dayNum)) {
        if (prev.length <= 1) return prev; // keep at least one day
        return prev.filter((d) => d !== dayNum);
      }
      return [...prev, dayNum].sort((a, b) => a - b);
    });
  };

  // Submit new workflow routine
  // Submit new workflow routine
  const handleCreateSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!formTitle.trim()) return;

    if (formSources.length === 0 && !formInstructions.trim()) {
      setSourceError('Please configure at least one source or specific instructions for this routine.');
      return;
    }

    // Validate email channel
    if (formChannels.email && !formRecipientEmail.includes('@')) {
      alert('Please provide a valid recipient email address for alerts.');
      return;
    }

    const calculatedNext = calculateNextRun(currentScheduleConfig);

    let finalInstructions = formInstructions.trim();
    if (isAcademicRelated && formCourseName.trim()) {
      if (!finalInstructions.toLowerCase().includes(formCourseName.trim().toLowerCase())) {
        finalInstructions += ` (Course: ${formCourseName.trim()}; Focus areas: ${formCourseNotices.trim()})`;
      }
    }

    addWorkflow({
      title: formTitle.trim(),
      mode: formMode,
      persona: formPersona,
      presetId: activePresetId,
      description: formDescription.trim() || 'Custom automated web routine.',
      instructions: finalInstructions,
      targetUrl: formSources[0]?.url || undefined,
      sources: formSources,
      frequency: formFrequency,
      schedule: currentScheduleConfig,
      nextRunAt: calculatedNext || undefined,
      channels: formChannels,
      recipientEmail: formChannels.email ? formRecipientEmail.trim() : undefined,
      whatsAppPhone: formChannels.whatsapp ? formWhatsAppPhone.trim() : undefined,
      discordWebhookUrl: formChannels.discord ? formDiscordWebhook.trim() : undefined,
      alertCondition: formAlertCondition.trim(),
      taskLocation: formTaskLocation.trim() || undefined,
      jobFilters: isJobRelated
        ? {
            keywords: formJobKeywords.trim(),
            location: formJobLocation.trim(),
            workArrangement: formJobWorkArrangement,
          }
        : undefined,
      notificationPreference: formNotificationPreference,
      matchAgainstProfile: formMatchProfile,
      autoDraftAnswers: formAutoDraft,
      status: 'active',
      lastCheckedAt: new Date().toISOString(),
    });

    setShowCreateModal(false);
    setFormStage(1);
    setShowDiscardConfirm(false);
  };

  // Lock body scroll when any modal is open
  useEffect(() => {
    if (showCreateModal || showBrowseAllModal) {
      const original = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = original;
      };
    }
  }, [showCreateModal, showBrowseAllModal]);

  // Handle escape key to dismiss or confirm discard
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showBrowseAllModal) {
          setShowBrowseAllModal(false);
        } else if (showCreateModal) {
          setShowDiscardConfirm(true);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [showCreateModal, showBrowseAllModal]);

  const handleRequestClose = () => {
    setShowDiscardConfirm(true);
  };

  const handleConfirmDiscard = () => {
    setShowDiscardConfirm(false);
    setShowCreateModal(false);
    setFormStage(1);
  };

  const handleNextStage = () => {
    if (formStage === 1) {
      if (!formTitle.trim()) {
        alert('Please provide a name for this routine.');
        return;
      }
      if (!formInstructions.trim()) {
        alert('Please describe what this routine should do.');
        return;
      }
      setFormStage(2);
    } else if (formStage === 2) {
      if (formSources.length === 0 && !formInstructions.trim()) {
        setSourceError('Please configure at least one source (or query) for this routine.');
        return;
      }
      setSourceError(null);
      setFormStage(3);
    }
  };

  // Filtered presets for Browse All modal
  const browsePresets = useMemo(() => {
    return WORKFLOW_PRESETS.filter((p) => {
      let matchesCat = true;
      if (presetCategoryFilter === 'scheduled') {
        matchesCat = p.mode === 'scheduled_task';
      } else if (presetCategoryFilter !== 'all') {
        matchesCat = p.category === presetCategoryFilter;
      }

      const matchesQ =
        presetSearch.trim() === '' ||
        p.title.toLowerCase().includes(presetSearch.toLowerCase()) ||
        p.summary.toLowerCase().includes(presetSearch.toLowerCase()) ||
        p.description.toLowerCase().includes(presetSearch.toLowerCase());
      return matchesCat && matchesQ;
    });
  }, [presetCategoryFilter, presetSearch]);

  return (
    <div className="flex h-full bg-cream overflow-hidden">
      {/* ── PANEL 2: Middle Section (Unified Routines & Scheduled Runs) ── */}
      <div className="w-[370px] flex-shrink-0 bg-card-white border-r border-card-border flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-card-border flex-shrink-0">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <GitBranch className="w-5 h-5 text-burnt-orange" />
              <h1 className="text-base font-bold text-charcoal">Routines & Tasks</h1>
            </div>
            <button
              onClick={() => {
                setShowCreateModal(true);
                setFormStage(1);
              }}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-burnt-orange text-white hover:bg-burnt-orange/90 transition-all shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Create</span>
            </button>
          </div>

          {/* PART 3: Primary View Switcher: All Routines vs Scheduled Tab */}
          <div className="flex items-center p-0.5 bg-cream rounded-xl mb-3 text-xs font-medium">
            <button
              onClick={() => setActiveView('all')}
              className={`flex-1 py-1.5 rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                activeView === 'all'
                  ? 'bg-card-white text-charcoal shadow-xs font-semibold'
                  : 'text-slate hover:text-charcoal'
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>All Routines ({workflows.length})</span>
            </button>
            <button
              onClick={() => setActiveView('scheduled')}
              className={`flex-1 py-1.5 rounded-lg transition-all flex items-center justify-center gap-1.5 ${
                activeView === 'scheduled'
                  ? 'bg-card-white text-burnt-orange shadow-xs font-semibold'
                  : 'text-slate hover:text-charcoal'
              }`}
            >
              <Calendar className="w-3.5 h-3.5" />
              <span>Scheduled ({scheduledWorkflows.length})</span>
            </button>
          </div>

          {/* Search */}
          <div className="relative mb-2">
            <Search className="w-3.5 h-3.5 text-slate/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={activeView === 'scheduled' ? 'Filter upcoming runs...' : 'Search routines & watchers...'}
              className="w-full bg-cream border border-card-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-charcoal placeholder:text-slate/50 focus:outline-none focus:ring-1 focus:ring-burnt-orange"
            />
          </div>

          {/* Persona Filter (when in All Routines view) */}
          {activeView === 'all' && (
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
              {PERSONA_FILTERS.map((cat) => (
                <button
                  key={cat.id}
                  onClick={() => setSelectedPersona(cat.id)}
                  className={`px-2 py-1 rounded-md text-[11px] whitespace-nowrap transition-colors ${
                    selectedPersona === cat.id
                      ? 'bg-burnt-orange text-white font-semibold shadow-xs'
                      : 'bg-cream text-slate hover:text-charcoal'
                  }`}
                >
                  {cat.label}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* List of Routines / Scheduled Runs */}
        <div className="flex-1 overflow-y-auto divide-y divide-card-border/60">
          {activeView === 'scheduled' ? (
            /* ── PART 3 & 5: SCHEDULED TAB VIEW ── */
            scheduledWorkflows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate">
                <Calendar className="w-8 h-8 text-slate/40 mx-auto mb-2" />
                <p className="font-semibold text-charcoal mb-1">No upcoming runs scheduled</p>
                <p className="text-[11px] text-slate/80 max-w-xs mx-auto mb-3">
                  Create a routine or edit an existing one with recurring schedule controls.
                </p>
                <button
                  onClick={() => {
                    setShowCreateModal(true);
                    setFormStage(1);
                  }}
                  className="px-3 py-1.5 bg-burnt-orange text-white rounded-lg text-xs font-semibold"
                >
                  Schedule a Routine
                </button>
              </div>
            ) : (
              scheduledWorkflows.map((wf) => {
                const isSelected = selectedWf?.id === wf.id;
                const isActive = wf.status === 'active';
                const nextRunStr = formatNextRunRelative(wf.nextRunAt);
                const summary = wf.schedule ? getScheduleSummary(wf.schedule) : 'Daily check';

                return (
                  <div
                    key={wf.id}
                    onClick={() => setSelectedWfId(wf.id)}
                    className={`p-3.5 cursor-pointer text-left transition-colors flex flex-col gap-1.5 ${
                      isSelected
                        ? 'bg-burnt-orange/8 border-l-2 border-burnt-orange'
                        : 'hover:bg-cream-fill'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <span className={`text-[9px] font-bold uppercase px-1.5 py-0.2 rounded ${
                            wf.mode === 'scheduled_task'
                              ? 'bg-purple-50 text-purple-700 border border-purple-200'
                              : 'bg-blue-50 text-blue-700 border border-blue-200'
                          }`}>
                            {wf.mode === 'scheduled_task' ? 'Task' : 'Watcher'}
                          </span>
                          <span className="text-xs font-semibold text-charcoal truncate">
                            {wf.title}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate line-clamp-1">{summary}</p>
                      </div>

                      <span
                        className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded flex-shrink-0 ${
                          isActive ? 'bg-green-50 text-green-700' : 'bg-slate/10 text-slate'
                        }`}
                      >
                        {wf.status}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px] pt-1 border-t border-card-border/40">
                      <span className="text-burnt-orange font-medium flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        <span>{nextRunStr}</span>
                      </span>

                      <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          onClick={() => toggleWorkflowStatus(wf.id)}
                          className="px-2 py-0.5 rounded text-[10px] font-semibold bg-card-white border border-card-border text-slate hover:text-charcoal"
                        >
                          {isActive ? 'Pause' : 'Resume'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )
          ) : (
            /* ── ALL ROUTINES VIEW ── */
            filteredWorkflows.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate">
                No routines found for this filter.
              </div>
            ) : (
              filteredWorkflows.map((wf) => {
                const isSelected = selectedWf?.id === wf.id;
                const isActive = wf.status === 'active';
                const sourceCount = (wf.sources && wf.sources.length) || (wf.targetUrl ? 1 : 0);

                return (
                  <div
                    key={wf.id}
                    onClick={() => setSelectedWfId(wf.id)}
                    className={`p-3.5 cursor-pointer text-left transition-colors flex flex-col gap-1.5 ${
                      isSelected
                        ? 'bg-burnt-orange/8 border-l-2 border-burnt-orange'
                        : 'hover:bg-cream-fill'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className={`text-[9px] font-bold uppercase px-1.5 py-0.2 rounded ${
                          wf.mode === 'scheduled_task' ? 'bg-purple-50 text-purple-700' : 'bg-blue-50 text-blue-700'
                        }`}>
                          {wf.mode === 'scheduled_task' ? 'Task' : 'Watcher'}
                        </span>
                        <span className="text-xs font-semibold text-charcoal truncate">{wf.title}</span>
                      </div>
                      <span
                        className={`text-[9px] font-bold uppercase px-1.5 py-0.5 rounded ${
                          isActive ? 'bg-green-50 text-green-700' : 'bg-slate/10 text-slate'
                        }`}
                      >
                        {wf.status}
                      </span>
                    </div>

                    <p className="text-[11px] text-slate line-clamp-2 leading-relaxed">
                      {wf.instructions || wf.description}
                    </p>

                    <div className="flex items-center gap-2 text-[10px] text-slate/70">
                      <span className="capitalize">{wf.persona}</span>
                      <span aria-hidden="true">·</span>
                      <span>{sourceCount} {sourceCount === 1 ? 'source' : 'sources'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{wf.schedule ? getScheduleSummary(wf.schedule) : `Every ${wf.frequency}`}</span>
                    </div>
                  </div>
                );
              })
            )
          )}
        </div>
      </div>

      {/* ── PANEL 3: Main Workspace (Selected Workflow Inspector) ── */}
      <div className="flex-1 flex flex-col h-full bg-cream overflow-hidden">
        {selectedWf ? (
          <div className="flex-1 flex flex-col overflow-y-auto p-8 max-w-4xl mx-auto w-full">
            {/* Header / Actions Bar */}
            <div className="flex items-start justify-between gap-4 mb-6 pb-4 border-b border-card-border">
              <div>
                <div className="flex items-center gap-2 mb-1.5">
                  <span className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                    selectedWf.mode === 'scheduled_task'
                      ? 'bg-purple-100 text-purple-800'
                      : 'bg-burnt-orange/10 text-burnt-orange'
                  }`}>
                    {selectedWf.mode === 'scheduled_task' ? 'Scheduled Task' : 'Change Watcher'}
                  </span>
                  <span aria-hidden="true" className="text-slate/40">·</span>
                  <span className="text-xs text-slate">
                    Persona: <strong className="capitalize">{selectedWf.persona}</strong>
                  </span>
                  <span aria-hidden="true" className="text-slate/40">·</span>
                  <span className="text-xs text-slate">
                    {selectedSources.filter((s) => s.enabled).length} active of {selectedSources.length} sources
                  </span>
                </div>
                <h2 className="text-xl font-bold text-charcoal">{selectedWf.title}</h2>
                <p className="text-xs text-slate mt-1 max-w-2xl">{selectedWf.description}</p>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-2 flex-shrink-0">
                <button
                  onClick={() => handleRunNow(selectedWf.id)}
                  disabled={runningId === selectedWf.id}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-card-border text-xs font-semibold text-charcoal hover:border-burnt-orange hover:text-burnt-orange transition-colors disabled:opacity-50 bg-card-white shadow-xs"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${runningId === selectedWf.id ? 'animate-spin' : ''}`} />
                  <span>{runningId === selectedWf.id ? 'Executing...' : 'Run Now'}</span>
                </button>

                <button
                  onClick={() => toggleWorkflowStatus(selectedWf.id)}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors shadow-xs ${
                    selectedWf.status === 'active'
                      ? 'bg-card-white border border-card-border text-slate hover:text-charcoal'
                      : 'bg-green-600 text-white hover:bg-green-700'
                  }`}
                >
                  {selectedWf.status === 'active' ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      <span>Pause Routine</span>
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      <span>Activate</span>
                    </>
                  )}
                </button>

                <button
                  onClick={() => deleteWorkflow(selectedWf.id)}
                  title="Delete routine"
                  className="p-2 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Schedule Cadence & Next Run Box */}
            <div className="bg-card-white rounded-2xl border border-card-border p-5 shadow-xs mb-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-2">
                <div>
                  <span className="text-[10px] font-bold text-slate/70 uppercase tracking-wider block">
                    Execution Schedule
                  </span>
                  <p className="text-sm font-semibold text-charcoal mt-0.5">
                    {selectedWf.schedule ? getScheduleSummary(selectedWf.schedule) : `Every ${selectedWf.frequency}`}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="px-3 py-1.5 rounded-xl bg-cream border border-card-border text-xs text-charcoal flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-burnt-orange" />
                    <span>Next run: <strong>{formatNextRunRelative(selectedWf.nextRunAt)}</strong></span>
                  </div>
                </div>
              </div>

              {/* Instructions / Trigger */}
              <div className="mt-3 pt-3 border-t border-card-border/60">
                <span className="text-[11px] font-bold text-slate block mb-1">
                  {selectedWf.mode === 'scheduled_task' ? 'Saved Instructions / Prompt:' : 'Trigger Criterion:'}
                </span>
                <p className="text-xs text-charcoal bg-cream/70 p-2.5 rounded-xl border border-card-border/60 leading-relaxed font-mono">
                  {selectedWf.instructions || selectedWf.alertCondition || 'Monitor sources and summarize changes.'}
                </p>
              </div>

              {selectedWf.jobFilters && (
                <div className="mt-3 pt-3 border-t border-card-border/60 flex flex-wrap gap-4 text-xs text-slate">
                  {selectedWf.jobFilters.keywords && (
                    <div>
                      <strong className="text-charcoal">Keywords:</strong> {selectedWf.jobFilters.keywords}
                    </div>
                  )}
                  {selectedWf.jobFilters.location && (
                    <div>
                      <strong className="text-charcoal">Location:</strong> {selectedWf.jobFilters.location}
                    </div>
                  )}
                  {selectedWf.jobFilters.workArrangement && (
                    <div>
                      <strong className="text-charcoal">Arrangement:</strong>{' '}
                      <span className="capitalize">{selectedWf.jobFilters.workArrangement}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Monitored Sources (Multiple Sources with Individual Enable/Pause Toggles) */}
            <div className="bg-card-white rounded-2xl border border-card-border p-5 shadow-xs mb-6">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Globe className="w-4 h-4 text-burnt-orange" />
                  <h3 className="text-xs font-bold text-slate uppercase tracking-wider">
                    Attached Sources & Queries ({selectedSources.length})
                  </h3>
                </div>
                <span className="text-[11px] text-slate/70">
                  {selectedSources.filter((s) => s.enabled).length} active / {selectedSources.length} total
                </span>
              </div>

              {/* Sources List */}
              <div className="space-y-2 mb-4">
                {selectedSources.length === 0 ? (
                  <p className="text-xs text-slate p-3 bg-cream rounded-xl">
                    No sources attached to this routine yet.
                  </p>
                ) : (
                  selectedSources.map((source) => {
                    const info = SOURCE_TYPE_LABELS[source.type] || SOURCE_TYPE_LABELS.website;
                    const Icon = info.icon;

                    return (
                      <div
                        key={source.id}
                        className={`p-3 rounded-xl border flex items-center justify-between gap-3 text-xs transition-colors ${
                          source.enabled
                            ? 'bg-cream border-card-border'
                            : 'bg-card-border/20 border-transparent opacity-60'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Icon className="w-3.5 h-3.5 text-burnt-orange flex-shrink-0" />
                          <div className="min-w-0">
                            <div className="flex items-center gap-2">
                              <span className="font-semibold text-charcoal truncate">
                                {source.label || source.url}
                              </span>
                              <span className="text-[9px] uppercase px-1.5 py-0.2 rounded bg-card-white border border-card-border text-slate font-medium">
                                {info.label}
                              </span>
                            </div>
                            <span className="text-[10px] text-slate/70 truncate block">{source.url}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-shrink-0">
                          <button
                            type="button"
                            onClick={() => handleToggleInspectorSource(source.id)}
                            className={`px-2 py-1 rounded-md text-[10px] font-semibold transition-colors ${
                              source.enabled
                                ? 'bg-card-white border border-card-border text-charcoal hover:bg-cream-fill'
                                : 'bg-slate/10 text-slate hover:bg-slate/20'
                            }`}
                          >
                            {source.enabled ? 'Pause' : 'Enable'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSourceInInspector(source.id)}
                            title="Remove source"
                            className="p-1 text-slate/50 hover:text-red-500 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {/* Add Source to Existing Routine */}
              <form onSubmit={handleAddSourceInInspector} className="flex gap-2">
                <input
                  type="text"
                  value={inspectorNewSource}
                  onChange={(e) => setInspectorNewSource(e.target.value)}
                  placeholder="Add another source, feed, or topic keyword..."
                  className="flex-1 bg-cream border border-card-border rounded-xl px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                />
                <select
                  value={inspectorSourceType}
                  onChange={(e) => setInspectorSourceType(e.target.value as any)}
                  className="bg-cream border border-card-border rounded-xl px-2.5 py-2 text-xs text-charcoal focus:outline-none"
                >
                  <option value="website">Website</option>
                  <option value="feed">Feed / RSS</option>
                  <option value="search_query">Search Query</option>
                  <option value="topic">Topic</option>
                  <option value="reddit">Reddit</option>
                  <option value="twitter">X / Twitter</option>
                </select>
                <button
                  type="submit"
                  disabled={!inspectorNewSource.trim()}
                  className="px-3 py-2 bg-charcoal text-white rounded-xl text-xs font-semibold hover:bg-charcoal/90 transition-colors disabled:opacity-50"
                >
                  Add Source
                </button>
              </form>
            </div>

            {/* Notification Channels & Statuses */}
            <div className="bg-card-white rounded-2xl border border-card-border p-5 shadow-xs mb-6">
              <h3 className="text-xs font-bold text-slate uppercase tracking-wider mb-3">
                Notification Delivery Channels
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {/* In App */}
                <div className="p-3 bg-cream rounded-xl border border-card-border flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 text-burnt-orange" />
                    <div>
                      <span className="font-semibold text-charcoal block">In-App Notifications</span>
                      <span className="text-[10px] text-slate/70">Delivered to notification center</span>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-green-700 bg-green-50 px-2 py-0.5 rounded">
                    Active
                  </span>
                </div>

                {/* Email */}
                <div className="p-3 bg-cream rounded-xl border border-card-border flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Mail className="w-4 h-4 text-blue-500" />
                    <div>
                      <span className="font-semibold text-charcoal block">Email Alerts</span>
                      <span className="text-[10px] text-slate/70">
                        {selectedWf.recipientEmail || 'sandramensah7.SM@gmail.com'}
                      </span>
                    </div>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                    selectedWf.channels.email ? 'text-green-700 bg-green-50' : 'text-slate bg-slate/10'
                  }`}>
                    {selectedWf.channels.email ? 'Ready' : 'Off'}
                  </span>
                </div>

                {/* WhatsApp */}
                <div className="p-3 bg-cream rounded-xl border border-card-border flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Smartphone className="w-4 h-4 text-green-600" />
                    <div>
                      <span className="font-semibold text-charcoal block">WhatsApp Alerts</span>
                      <span className="text-[10px] text-slate/70">
                        {selectedWf.whatsAppPhone || 'Twilio / Meta API webhook'}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                    {selectedWf.channels.whatsapp ? 'Setup required' : 'Off'}
                  </span>
                </div>

                {/* Discord */}
                <div className="p-3 bg-cream rounded-xl border border-card-border flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <MessageCircle className="w-4 h-4 text-indigo-500" />
                    <div>
                      <span className="font-semibold text-charcoal block">Discord Webhook</span>
                      <span className="text-[10px] text-slate/70">
                        {selectedWf.discordWebhookUrl ? 'Webhook configured' : 'Webhook needed'}
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded">
                    {selectedWf.channels.discord ? 'Setup required' : 'Off'}
                  </span>
                </div>
              </div>
            </div>

            {/* Cly Execution Stepper / Activity Feed */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <h3 className="text-xs font-bold text-slate uppercase tracking-wider">
                  Execution &amp; Activity Feed
                </h3>
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-card-white border border-card-border text-[11.5px]">
                  <button
                    type="button"
                    onClick={() => setActivityFeedTab('routine')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      activityFeedTab === 'routine'
                        ? 'bg-cream-fill text-charcoal font-semibold'
                        : 'text-slate hover:text-charcoal'
                    }`}
                  >
                    Routine runs
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivityFeedTab('simulator')}
                    className={`px-2.5 py-1 rounded-md font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      activityFeedTab === 'simulator'
                        ? 'bg-cream-fill text-charcoal font-semibold'
                        : 'text-slate hover:text-charcoal'
                    }`}
                  >
                    Pipeline simulator
                  </button>
                </div>
              </div>

              {activityFeedTab === 'routine' ? (
                <ExecutionStepper
                  steps={selectedWorkflowSteps}
                  title={selectedWf.title}
                  subtitle="Click any step row to inspect sources, extracted fields, gaps, and raw traces"
                />
              ) : (
                <ExecutionStepper
                  scenarios={CLNCH_EXECUTION_SCENARIOS}
                  enableSimulation
                  title="Cly Execution Stepper"
                />
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate">
            <GitBranch className="w-10 h-10 text-slate/40 mb-3" />
            <h3 className="text-sm font-bold text-charcoal mb-1">No routine selected</h3>
            <p className="text-xs text-slate/80 max-w-sm mb-4">
              Select an automated routine or create a new scheduled task.
            </p>
            <button
              onClick={() => {
                setShowCreateModal(true);
                setFormStage(1);
              }}
              className="px-4 py-2 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors shadow-xs"
            >
              Create New Routine
            </button>
          </div>
        )}
      </div>

      {/* ── CREATE ROUTINE PROGRESSIVE MODAL (3 STAGES) ── */}
      {showCreateModal && (
        <div
          className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-fade-in"
          onClick={(e) => {
            if (e.target === e.currentTarget) handleRequestClose();
          }}
        >
          <div className="bg-card-white rounded-2xl border border-card-border w-full max-w-2xl shadow-2xl max-h-[88vh] flex flex-col overflow-hidden relative">
            {/* Modal Header */}
            <div className="p-5 pb-3 flex items-start justify-between gap-3 border-b border-card-border/60 flex-shrink-0">
              <div>
                <h3 className="text-base font-bold text-charcoal">Create a routine</h3>
                <p className="text-xs text-slate mt-0.5">
                  Set up an autonomous intelligence watcher or recurring scheduled task.
                </p>
              </div>
              <button
                type="button"
                onClick={handleRequestClose}
                className="p-1 rounded-lg text-slate hover:text-charcoal hover:bg-cream transition-colors"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Stepper Progress Indicator */}
            <div className="px-5 py-2.5 bg-cream/50 border-b border-card-border/60 flex-shrink-0">
              <div className="flex items-center justify-between max-w-md mx-auto">
                {[
                  { num: 1, label: 'Purpose', sub: 'Mode & goal' },
                  { num: 2, label: 'Sources & Rules', sub: 'Inputs & filters' },
                  { num: 3, label: 'Timing & Delivery', sub: 'Schedule & alerts' },
                ].map((step, idx) => {
                  const isCurrent = formStage === step.num;
                  const isPast = formStage > step.num;
                  return (
                    <div key={step.num} className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={!isPast && !isCurrent}
                        onClick={() => isPast && setFormStage(step.num as any)}
                        className={`flex items-center gap-2 text-left group ${isPast ? 'cursor-pointer' : ''}`}
                      >
                        <div
                          className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                            isCurrent
                              ? 'bg-burnt-orange text-white shadow-xs'
                              : isPast
                              ? 'bg-green-600 text-white'
                              : 'bg-card-border/60 text-slate'
                          }`}
                        >
                          {isPast ? <Check className="w-3.5 h-3.5 stroke-[3]" /> : step.num}
                        </div>
                        <div className="hidden sm:block">
                          <span
                            className={`text-xs font-semibold block leading-tight ${
                              isCurrent ? 'text-charcoal' : isPast ? 'text-slate group-hover:text-charcoal' : 'text-slate/60'
                            }`}
                          >
                            {step.label}
                          </span>
                          <span className="text-[10px] text-slate/60 block leading-tight">{step.sub}</span>
                        </div>
                      </button>
                      {idx < 2 && (
                        <div
                          className={`w-6 sm:w-10 h-0.5 mx-1 transition-colors ${
                            formStage > step.num ? 'bg-green-600' : 'bg-card-border/70'
                          }`}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Scrollable Stage Content */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
              {/* ── STAGE 1: PURPOSE ── */}
              {formStage === 1 && (
                <div className="space-y-4">
                  {/* Mode explanation with concrete examples & honest disclosure */}
                  <div className="space-y-2">
                    <label className="text-xs font-semibold text-slate block">Choose routine mode</label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {/* Scheduled task */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setFormMode('scheduled_task')}
                        className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all ${
                          formMode === 'scheduled_task'
                            ? 'border-purple-600 bg-purple-50/70 shadow-xs ring-1 ring-purple-500/20'
                            : 'border-card-border bg-card-white hover:bg-cream'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-2">
                            <Clock className={`w-4 h-4 ${formMode === 'scheduled_task' ? 'text-purple-600' : 'text-slate'}`} />
                            <span className="text-xs font-bold text-charcoal">Run a scheduled task</span>
                          </div>
                          {formMode === 'scheduled_task' && <Check className="w-3.5 h-3.5 text-purple-600 stroke-[3]" />}
                        </div>
                        <p className="text-[11px] text-slate leading-relaxed">
                          Perform a defined task at chosen times (e.g. compile a remote job shortlist or briefing every Monday).
                        </p>
                      </div>

                      {/* Watch for changes */}
                      <div
                        role="button"
                        tabIndex={0}
                        onClick={() => setFormMode('monitor')}
                        className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all ${
                          formMode === 'monitor'
                            ? 'border-burnt-orange bg-burnt-orange/8 shadow-xs ring-1 ring-burnt-orange/20'
                            : 'border-card-border bg-card-white hover:bg-cream'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1.5">
                          <div className="flex items-center gap-2">
                            <Eye className={`w-4 h-4 ${formMode === 'monitor' ? 'text-burnt-orange' : 'text-slate'}`} />
                            <span className="text-xs font-bold text-charcoal">Watch for changes</span>
                          </div>
                          {formMode === 'monitor' && <Check className="w-3.5 h-3.5 text-burnt-orange stroke-[3]" />}
                        </div>
                        <p className="text-[11px] text-slate leading-relaxed">
                          Check selected sources periodically and alert you only when a relevant new or changed item is found (e.g. an assignment deadline or funding status changes).
                        </p>
                      </div>
                    </div>

                    <div className="p-2.5 rounded-xl bg-amber-50/80 border border-amber-200/70 text-[11px] text-amber-900 flex items-start gap-2">
                      <Info className="w-3.5 h-3.5 text-amber-700 flex-shrink-0 mt-0.5" />
                      <span>
                        <strong>Notice:</strong> Scheduled checks run periodically at specified recurring intervals; they are not real-time instant monitors.
                      </span>
                    </div>
                  </div>

                  {/* Template Presets Bar */}
                  <div className="p-3.5 rounded-xl bg-cream border border-card-border">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-bold text-slate uppercase tracking-wider block">
                        Quick Templates
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowBrowseAllModal(true)}
                        className="text-xs font-semibold text-burnt-orange hover:underline flex items-center gap-1"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        <span>Browse All (24 Presets)</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 mb-2">
                      {WORKFLOW_PRESETS.filter((p) => p.badge === 'Popular' && p.mode === formMode).slice(0, 4).map((preset) => {
                        const Icon = preset.icon;
                        const isSelected = activePresetId === preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => applyPreset(preset)}
                            className={`p-2.5 rounded-xl border text-left transition-all ${
                              isSelected
                                ? 'border-burnt-orange bg-card-white shadow-xs ring-1 ring-burnt-orange/30'
                                : 'border-card-border bg-card-white/60 hover:bg-card-white hover:border-slate/40'
                            }`}
                          >
                            <div className="flex items-center justify-between mb-1">
                              <Icon className={`w-4 h-4 ${isSelected ? 'text-burnt-orange' : 'text-slate'}`} />
                              {isSelected && <Check className="w-3 h-3 text-burnt-orange stroke-[3]" />}
                            </div>
                            <span className="font-semibold text-charcoal block text-[11px] truncate">
                              {preset.title}
                            </span>
                            <span className="text-[10px] text-slate/70 block truncate mt-0.5">
                              {preset.categoryLabel}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between pt-1.5 border-t border-card-border/60 text-xs">
                      <span className="text-slate text-[11px]">
                        Template: <strong className="text-charcoal">{currentPreset.title}</strong>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const customPreset = WORKFLOW_PRESETS.find((p) => p.id === 'custom_task');
                          if (customPreset) applyPreset(customPreset);
                        }}
                        className="text-[11px] font-medium text-slate hover:text-charcoal underline"
                      >
                        Start Custom
                      </button>
                    </div>
                  </div>

                  {/* Primary context: Desired Outcome */}
                  <div>
                    <label className="text-xs font-semibold text-slate block mb-1">
                      What should this routine do? <span className="text-burnt-orange">*</span>
                    </label>
                    <textarea
                      rows={2}
                      required
                      value={formInstructions}
                      onChange={(e) => {
                        setFormInstructions(e.target.value);
                        setFormDescription(e.target.value);
                      }}
                      placeholder={
                        formMode === 'scheduled_task'
                          ? 'e.g. Search open vacancies matching my keywords, filter for remote only, and highlight salary.'
                          : 'e.g. Check admissions deadlines and funding updates on the fellowship page and alert me if dates change.'
                      }
                      className="w-full bg-cream border border-card-border rounded-xl p-2.5 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange resize-none"
                    />
                  </div>

                  {/* Routine Name & Persona */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="sm:col-span-2">
                      <label className="text-xs font-semibold text-slate block mb-1">
                        Routine Name <span className="text-burnt-orange">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={formTitle}
                        onChange={(e) => setFormTitle(e.target.value)}
                        placeholder="e.g. Bi-Weekly Remote Job Matches"
                        className="w-full bg-cream border border-card-border rounded-xl px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                      />
                    </div>
                    <div>
                      <label className="text-xs font-semibold text-slate block mb-1">Persona Group (Optional)</label>
                      <select
                        value={formPersona}
                        onChange={(e) => setFormPersona(e.target.value as any)}
                        className="w-full bg-cream border border-card-border rounded-xl px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                      >
                        <option value="career">Career & Jobs</option>
                        <option value="student">Student & Academic</option>
                        <option value="tracker">Application Tracker</option>
                        <option value="founder">Founder & Builder</option>
                        <option value="lifestyle">Lifestyle & News</option>
                        <option value="consumer">Consumer & Deals</option>
                        <option value="custom">Custom Goal</option>
                      </select>
                    </div>
                  </div>

                  {/* Location Input (if weather-based planning) */}
                  {(currentPreset.requiresLocation || formTitle.toLowerCase().includes('weather')) && (
                    <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-1">
                      <label className="text-xs font-semibold text-amber-900 block">
                        Target Location (Required for weather planning):
                      </label>
                      <input
                        type="text"
                        required
                        value={formTaskLocation}
                        onChange={(e) => setFormTaskLocation(e.target.value)}
                        placeholder="e.g. Accra, Ghana or London, UK"
                        className="w-full bg-card-white border border-card-border rounded-lg px-3 py-1.5 text-xs text-charcoal focus:outline-none"
                      />
                      <p className="text-[10px] text-amber-800">
                        CLNCH requires an explicit location. We do not track or assume your geographic location.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* ── STAGE 2: SOURCES & RULES ── */}
              {formStage === 2 && (
                <div className="space-y-4">
                  {/* Sources Engine */}
                  <div className="p-4 rounded-xl bg-card-white border border-card-border space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Globe className="w-4 h-4 text-burnt-orange" />
                        <span className="text-xs font-semibold text-charcoal">
                          Sources & Targets ({formSources.length} of 35 supported)
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowBulkAdd(!showBulkAdd)}
                        className="text-xs text-burnt-orange hover:underline font-medium"
                      >
                        {showBulkAdd ? 'Single Add' : 'Bulk Paste URLs'}
                      </button>
                    </div>

                    {sourceError && (
                      <div className="p-2 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-center gap-2">
                        <AlertTriangle className="w-3.5 h-3.5 flex-shrink-0" />
                        <span>{sourceError}</span>
                      </div>
                    )}

                    {/* Bulk Add */}
                    {showBulkAdd ? (
                      <div className="space-y-2 p-3 bg-cream rounded-xl border border-card-border">
                        <label className="text-[11px] font-semibold text-slate block">
                          Paste multiple URLs (one per line or comma-separated):
                        </label>
                        <textarea
                          rows={3}
                          value={bulkUrlsText}
                          onChange={(e) => setBulkUrlsText(e.target.value)}
                          placeholder="https://company.com/careers&#10;https://university.edu/fellowships"
                          className="w-full bg-card-white border border-card-border rounded-lg p-2 text-xs font-mono text-charcoal focus:outline-none"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setShowBulkAdd(false)}
                            className="px-2 py-1 text-xs text-slate"
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            onClick={handleBulkAddSources}
                            className="px-3 py-1 bg-charcoal text-white rounded-lg text-xs font-semibold"
                          >
                            Add All URLs
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* Single Source Input with Source Type Selector */
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <select
                            value={newUrlType}
                            onChange={(e) => setNewUrlType(e.target.value as any)}
                            className="bg-cream border border-card-border rounded-xl px-2.5 py-1.5 text-xs text-charcoal focus:outline-none"
                          >
                            <option value="website">Website</option>
                            <option value="feed">Feed / RSS</option>
                            <option value="search_query">Search Query</option>
                            <option value="topic">Topic Keyword</option>
                            <option value="reddit">Reddit</option>
                            <option value="twitter">X / Twitter</option>
                            <option value="discord">Discord</option>
                            <option value="gmail">Gmail Mailbox</option>
                          </select>

                          <input
                            type="text"
                            value={newUrlInput}
                            onChange={(e) => setNewUrlInput(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleAddFormSource();
                              }
                            }}
                            placeholder={SOURCE_TYPE_LABELS[newUrlType]?.placeholder}
                            className="flex-1 bg-cream border border-card-border rounded-xl px-3 py-1.5 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                          />

                          <button
                            type="button"
                            onClick={() => handleAddFormSource()}
                            className="px-3 py-1.5 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors"
                          >
                            Add
                          </button>
                        </div>

                        {SOURCE_TYPE_LABELS[newUrlType]?.note && (
                          <p className="text-[10px] text-amber-700">
                            Notice: {SOURCE_TYPE_LABELS[newUrlType].note}
                          </p>
                        )}
                      </div>
                    )}

                    {/* Sources list */}
                    <div className="max-h-36 overflow-y-auto space-y-1.5 pr-1 divide-y divide-card-border/40">
                      {formSources.length === 0 ? (
                        <p className="text-xs text-slate/70 italic py-2">
                          No sources added yet. Add websites, feeds, or search queries above.
                        </p>
                      ) : (
                        formSources.map((source) => {
                          const info = SOURCE_TYPE_LABELS[source.type] || SOURCE_TYPE_LABELS.website;
                          const Icon = info.icon;
                          return (
                            <div
                              key={source.id}
                              className="pt-1.5 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={source.enabled}
                                  onChange={() => handleToggleFormSource(source.id)}
                                  className="accent-burnt-orange rounded"
                                  title={source.enabled ? 'Source enabled' : 'Source paused'}
                                />
                                <Icon className="w-3.5 h-3.5 text-burnt-orange flex-shrink-0" />
                                <span className={`truncate text-[11px] ${source.enabled ? 'text-charcoal' : 'text-slate/60 line-through'}`}>
                                  {source.label || source.url}
                                </span>
                              </div>
                              <div className="flex items-center gap-2 flex-shrink-0">
                                <span className="text-[10px] uppercase px-1.5 py-0.2 rounded bg-cream border border-card-border text-slate font-medium">
                                  {info.label}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleRemoveFormSource(source.id)}
                                  className="text-slate/40 hover:text-red-500 p-0.5"
                                  title="Remove source"
                                >
                                  <X className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </div>

                  {/* Trigger Condition (when in change watcher mode) */}
                  {formMode === 'monitor' && (
                    <div className="p-3.5 rounded-xl bg-card-white border border-card-border space-y-2">
                      <label className="text-xs font-semibold text-slate block">
                        Alert me when... (Condition) <span className="text-burnt-orange">*</span>
                      </label>
                      <input
                        type="text"
                        required
                        value={formAlertCondition}
                        onChange={(e) => setFormAlertCondition(e.target.value)}
                        placeholder="e.g. Applications officially open or deadline changes"
                        className="w-full bg-cream border border-card-border rounded-xl px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                      />
                      {/* Suggestions Chips */}
                      <div className="flex flex-wrap gap-1.5">
                        <span className="text-[10px] text-slate/70 self-center">Suggestions:</span>
                        {currentPreset.alertSuggestions.map((suggestion) => (
                          <button
                            key={suggestion}
                            type="button"
                            onClick={() => setFormAlertCondition(suggestion)}
                            className="text-[10px] px-2 py-0.5 rounded-full bg-cream hover:bg-cream-fill border border-card-border text-slate hover:text-charcoal transition-colors"
                          >
                            {suggestion}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Conditional: Job Search Criteria Filters ONLY when job related */}
                  {isJobRelated && (
                    <div className="p-3.5 bg-cream/70 rounded-xl border border-card-border space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-charcoal">
                        <Briefcase className="w-3.5 h-3.5 text-burnt-orange" />
                        <span>Job Search Criteria Filters</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div>
                          <label className="text-[11px] text-slate mb-1 block">Keywords / Roles</label>
                          <input
                            type="text"
                            value={formJobKeywords}
                            onChange={(e) => setFormJobKeywords(e.target.value)}
                            placeholder="e.g. Frontend Engineer, Product Designer"
                            className="w-full bg-card-white border border-card-border rounded-lg px-2.5 py-1.5 text-xs text-charcoal focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate mb-1 block">Target Location</label>
                          <input
                            type="text"
                            value={formJobLocation}
                            onChange={(e) => setFormJobLocation(e.target.value)}
                            placeholder="e.g. Worldwide, London, Accra"
                            className="w-full bg-card-white border border-card-border rounded-lg px-2.5 py-1.5 text-xs text-charcoal focus:outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-[11px] text-slate mb-1 block">Work Arrangement</label>
                        <div className="flex gap-2">
                          {(['remote', 'hybrid', 'onsite', 'any'] as const).map((mode) => (
                            <button
                              key={mode}
                              type="button"
                              onClick={() => setFormJobWorkArrangement(mode)}
                              className={`flex-1 py-1 rounded-lg text-xs font-medium border capitalize transition-colors ${
                                formJobWorkArrangement === mode
                                  ? 'border-burnt-orange bg-burnt-orange/10 text-burnt-orange font-semibold'
                                  : 'border-card-border bg-card-white text-slate'
                              }`}
                            >
                              {mode === 'remote' ? 'Remote Only' : mode}
                            </button>
                          ))}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Conditional: Academic & Coursework Filters ONLY when academic related */}
                  {isAcademicRelated && (
                    <div className="p-3.5 bg-cream/70 rounded-xl border border-card-border space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-semibold text-charcoal">
                        <GraduationCap className="w-3.5 h-3.5 text-burnt-orange" />
                        <span>Academic & Coursework Focus</span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                        <div>
                          <label className="text-[11px] text-slate mb-1 block">Course Name or Department</label>
                          <input
                            type="text"
                            value={formCourseName}
                            onChange={(e) => setFormCourseName(e.target.value)}
                            placeholder="e.g. CS 106A or Computer Science Dept"
                            className="w-full bg-card-white border border-card-border rounded-lg px-2.5 py-1.5 text-xs text-charcoal focus:outline-none"
                          />
                        </div>
                        <div>
                          <label className="text-[11px] text-slate mb-1 block">Notices to Prioritize</label>
                          <input
                            type="text"
                            value={formCourseNotices}
                            onChange={(e) => setFormCourseNotices(e.target.value)}
                            placeholder="e.g. Assignment deadlines, exam rubrics"
                            className="w-full bg-card-white border border-card-border rounded-lg px-2.5 py-1.5 text-xs text-charcoal focus:outline-none"
                          />
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* ── STAGE 3: TIMING & DELIVERY ── */}
              {formStage === 3 && (
                <div className="space-y-4">
                  {/* Recurrence & Timing */}
                  <div className="p-4 rounded-xl bg-card-white border border-card-border space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Clock className="w-4 h-4 text-burnt-orange" />
                        <span className="text-xs font-semibold text-charcoal">
                          Recurrence Schedule
                        </span>
                      </div>
                      <span className="text-[11px] font-medium text-burnt-orange">
                        {scheduleSummaryText}
                      </span>
                    </div>

                    {/* Recurrence Type Selector */}
                    <div className="grid grid-cols-3 sm:grid-cols-5 gap-1.5 text-xs">
                      {[
                        { id: 'one_time', label: 'One Time' },
                        { id: 'daily', label: 'Daily' },
                        { id: 'weekdays', label: 'Weekdays' },
                        { id: 'weekly', label: 'Weekly' },
                        { id: 'monthly', label: 'Monthly' },
                      ].map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setScheduleType(item.id as any)}
                          className={`py-1.5 px-2 rounded-lg border text-center transition-all ${
                            scheduleType === item.id
                              ? 'border-burnt-orange bg-burnt-orange/10 text-burnt-orange font-bold'
                              : 'border-card-border bg-cream hover:bg-cream-fill text-slate'
                          }`}
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>

                    {/* Weekdays Day Selector */}
                    {(scheduleType === 'weekdays' || scheduleType === 'weekly') && (
                      <div className="p-2.5 bg-cream rounded-xl border border-card-border space-y-1.5">
                        <label className="text-[11px] font-semibold text-slate block">
                          Select Days of the Week:
                        </label>
                        <div className="flex gap-1.5">
                          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((dayLabel, idx) => {
                            const isSelected = scheduleSelectedDays.includes(idx);
                            return (
                              <button
                                key={dayLabel}
                                type="button"
                                onClick={() => handleToggleWeekday(idx)}
                                className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                                  isSelected
                                    ? 'bg-burnt-orange text-white shadow-xs'
                                    : 'bg-card-white border border-card-border text-slate hover:text-charcoal'
                                }`}
                              >
                                {dayLabel}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Monthly Date Selector */}
                    {scheduleType === 'monthly' && (
                      <div className="p-2.5 bg-cream rounded-xl border border-card-border space-y-1">
                        <label className="text-[11px] font-semibold text-slate block">
                          Day of the Month (1–31):
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={1}
                            max={31}
                            value={scheduleMonthlyDay}
                            onChange={(e) => setScheduleMonthlyDay(parseInt(e.target.value, 10) || 1)}
                            className="w-20 bg-card-white border border-card-border rounded-lg px-2.5 py-1 text-xs text-charcoal font-semibold"
                          />
                          <span className="text-[11px] text-slate/80">
                            {scheduleMonthlyDay === 31 ? 'Runs on the last day of shorter months.' : 'Runs on this exact day each month.'}
                          </span>
                        </div>
                      </div>
                    )}

                    {/* Time & Timezone Inputs */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="text-[11px] font-semibold text-slate block mb-1">Execution Time</label>
                        <input
                          type="time"
                          value={scheduleTime}
                          onChange={(e) => setScheduleTime(e.target.value)}
                          className="w-full bg-cream border border-card-border rounded-xl px-3 py-1.5 text-xs text-charcoal focus:outline-none"
                        />
                      </div>

                      <div>
                        <label className="text-[11px] font-semibold text-slate block mb-1">Timezone</label>
                        <select
                          value={scheduleTimezone}
                          onChange={(e) => setScheduleTimezone(e.target.value)}
                          className="w-full bg-cream border border-card-border rounded-xl px-3 py-1.5 text-xs text-charcoal focus:outline-none"
                        >
                          {COMMON_TIMEZONES.map((tz) => (
                            <option key={tz} value={tz}>{tz}</option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Schedule Summary & Next Run Preview Box */}
                    <div className="p-2.5 rounded-xl bg-cream-fill/60 border border-card-border text-xs flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Clock className="w-3.5 h-3.5 text-burnt-orange" />
                        <span className="text-charcoal">
                          Next run preview: <strong>{formatNextRunRelative(scheduleNextRunPreview)}</strong>
                        </span>
                      </div>
                      <span className="text-[10px] text-slate/60">Verified calendar logic</span>
                    </div>
                  </div>

                  {/* Delivery Channels */}
                  <div className="p-4 rounded-xl bg-card-white border border-card-border space-y-3">
                    <span className="text-xs font-semibold text-slate block">
                      Notification Delivery Channels
                    </span>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      {/* Tile 1: In-App */}
                      <div
                        role="checkbox"
                        tabIndex={0}
                        aria-checked={formChannels.inApp}
                        onClick={() => setFormChannels((p) => ({ ...p, inApp: !p.inApp }))}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                          formChannels.inApp
                            ? 'border-burnt-orange bg-burnt-orange/5 shadow-xs'
                            : 'border-card-border bg-card-white hover:bg-cream'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <CheckCircle2 className={`w-4 h-4 ${formChannels.inApp ? 'text-burnt-orange' : 'text-slate'}`} />
                          {formChannels.inApp && <Check className="w-3 h-3 text-burnt-orange stroke-[3]" />}
                        </div>
                        <span className="font-semibold text-charcoal block text-[11px]">In-App Alerts</span>
                        <span className="text-[10px] text-green-700 font-medium block mt-0.5">Active</span>
                      </div>

                      {/* Tile 2: Email */}
                      <div
                        role="checkbox"
                        tabIndex={0}
                        aria-checked={formChannels.email}
                        onClick={() => setFormChannels((p) => ({ ...p, email: !p.email }))}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                          formChannels.email
                            ? 'border-burnt-orange bg-burnt-orange/5 shadow-xs'
                            : 'border-card-border bg-card-white hover:bg-cream'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <Mail className={`w-4 h-4 ${formChannels.email ? 'text-blue-500' : 'text-slate'}`} />
                          {formChannels.email && <Check className="w-3 h-3 text-burnt-orange stroke-[3]" />}
                        </div>
                        <span className="font-semibold text-charcoal block text-[11px]">Email Alerts</span>
                        <span className="text-[10px] text-blue-600 font-medium block mt-0.5">Ready</span>
                      </div>

                      {/* Tile 3: Discord */}
                      <div
                        role="checkbox"
                        tabIndex={0}
                        aria-checked={formChannels.discord}
                        onClick={() => setFormChannels((p) => ({ ...p, discord: !p.discord }))}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                          formChannels.discord
                            ? 'border-burnt-orange bg-burnt-orange/5 shadow-xs'
                            : 'border-card-border bg-card-white hover:bg-cream'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <MessageCircle className={`w-4 h-4 ${formChannels.discord ? 'text-indigo-500' : 'text-slate'}`} />
                          {formChannels.discord && <Check className="w-3 h-3 text-burnt-orange stroke-[3]" />}
                        </div>
                        <span className="font-semibold text-charcoal block text-[11px]">Discord</span>
                        <span className="text-[10px] text-indigo-600 font-medium block mt-0.5">Webhook</span>
                      </div>

                      {/* Tile 4: WhatsApp */}
                      <div
                        role="checkbox"
                        tabIndex={0}
                        aria-checked={formChannels.whatsapp}
                        onClick={() => setFormChannels((p) => ({ ...p, whatsapp: !p.whatsapp }))}
                        className={`p-3 rounded-xl border text-left cursor-pointer transition-all ${
                          formChannels.whatsapp
                            ? 'border-burnt-orange bg-burnt-orange/5 shadow-xs'
                            : 'border-card-border bg-card-white hover:bg-cream'
                        }`}
                      >
                        <div className="flex items-center justify-between mb-1">
                          <Smartphone className={`w-4 h-4 ${formChannels.whatsapp ? 'text-green-600' : 'text-slate'}`} />
                          {formChannels.whatsapp && <Check className="w-3 h-3 text-burnt-orange stroke-[3]" />}
                        </div>
                        <span className="font-semibold text-charcoal block text-[11px]">WhatsApp</span>
                        <span className="text-[10px] text-amber-700 font-medium block mt-0.5">Setup req.</span>
                      </div>
                    </div>

                    {/* Email Recipient Input */}
                    {formChannels.email && (
                      <div className="p-3 bg-cream rounded-xl border border-card-border space-y-1">
                        <label className="text-[11px] font-semibold text-slate block">
                          Recipient Email Address:
                        </label>
                        <input
                          type="email"
                          required={formChannels.email}
                          value={formRecipientEmail}
                          onChange={(e) => setFormRecipientEmail(e.target.value)}
                          placeholder="e.g. you@example.com"
                          className="w-full bg-card-white border border-card-border rounded-lg px-3 py-1.5 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                        />
                        <p className="text-[10px] text-slate/80">
                          Receiving alerts at your email address does NOT require connecting your mailbox.
                        </p>
                      </div>
                    )}

                    {/* Discord Webhook Input */}
                    {formChannels.discord && (
                      <div className="p-3 bg-cream rounded-xl border border-card-border space-y-1">
                        <label className="text-[11px] font-semibold text-slate block">
                          Discord Webhook URL:
                        </label>
                        <input
                          type="url"
                          value={formDiscordWebhook}
                          onChange={(e) => setFormDiscordWebhook(e.target.value)}
                          placeholder="https://discord.com/api/webhooks/..."
                          className="w-full bg-card-white border border-card-border rounded-lg px-3 py-1.5 text-xs text-charcoal font-mono focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                        />
                        <p className="text-[10px] text-slate/80">
                          Alerts will be dispatched via webhook directly to your designated Discord server/channel.
                        </p>
                      </div>
                    )}

                    {/* WhatsApp Notice Input */}
                    {formChannels.whatsapp && (
                      <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-xl space-y-1">
                        <label className="text-[11px] font-semibold text-amber-900 block">
                          WhatsApp Phone Number:
                        </label>
                        <input
                          type="tel"
                          value={formWhatsAppPhone}
                          onChange={(e) => setFormWhatsAppPhone(e.target.value)}
                          placeholder="e.g. +1 555 123 4567"
                          className="w-full bg-card-white border border-card-border rounded-lg px-3 py-1.5 text-xs text-charcoal focus:outline-none"
                        />
                        <p className="text-[10px] text-amber-800">
                          WhatsApp delivery requires registered Twilio or WhatsApp Business webhook credentials.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Review Summary Card */}
                  <div className="p-3.5 rounded-xl bg-cream border border-card-border space-y-1.5 text-xs">
                    <span className="text-[10px] font-bold text-slate uppercase tracking-wider block">
                      Routine Summary
                    </span>
                    <div className="flex items-center justify-between text-charcoal">
                      <span className="font-semibold truncate max-w-[280px]">{formTitle}</span>
                      <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${
                        formMode === 'scheduled_task' ? 'bg-purple-100 text-purple-700' : 'bg-blue-100 text-blue-700'
                      }`}>
                        {formMode === 'scheduled_task' ? 'Scheduled Task' : 'Watcher'}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate line-clamp-1">{formInstructions}</p>
                    <div className="flex items-center justify-between text-[11px] text-slate/80 pt-1 border-t border-card-border/50">
                      <span>{formSources.length} source(s) configured</span>
                      <span className="text-burnt-orange font-medium">{scheduleSummaryText}</span>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Modal Footer with Back / Cancel / Next / Save Actions */}
            <div className="sticky bottom-0 bg-card-white border-t border-card-border px-5 py-3.5 flex items-center justify-between flex-shrink-0 shadow-xs">
              {formStage > 1 ? (
                <button
                  type="button"
                  onClick={() => setFormStage((s) => (s - 1) as any)}
                  className="px-3.5 py-1.5 rounded-xl border border-card-border text-xs font-semibold text-slate hover:text-charcoal hover:bg-cream transition-colors flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>Back</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleRequestClose}
                  className="px-3.5 py-1.5 rounded-xl text-xs font-semibold text-slate hover:bg-cream transition-colors"
                >
                  Cancel
                </button>
              )}

              <div className="flex items-center gap-2">
                {formStage > 1 && (
                  <button
                    type="button"
                    onClick={handleRequestClose}
                    className="px-3 py-1.5 rounded-xl text-xs font-medium text-slate hover:bg-cream transition-colors"
                  >
                    Cancel
                  </button>
                )}

                {formStage < 3 ? (
                  <button
                    type="button"
                    onClick={handleNextStage}
                    className="px-4 py-1.5 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors shadow-xs flex items-center gap-1.5"
                  >
                    <span>Next</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleCreateSubmit()}
                    className="px-5 py-1.5 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors shadow-xs flex items-center gap-1.5"
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                    <span>Save Routine</span>
                  </button>
                )}
              </div>
            </div>

            {/* Discard Draft Confirmation Overlay */}
            {showDiscardConfirm && (
              <div className="absolute inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
                <div className="bg-card-white rounded-xl border border-card-border p-5 max-w-sm w-full shadow-2xl space-y-3">
                  <div className="flex items-center gap-2 text-charcoal font-bold text-sm">
                    <AlertTriangle className="w-4 h-4 text-amber-600" />
                    <span>Discard routine setup?</span>
                  </div>
                  <p className="text-xs text-slate">
                    You have an uncompleted routine draft. Any changes made in this session will be discarded.
                  </p>
                  <div className="flex items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setShowDiscardConfirm(false)}
                      className="px-3 py-1.5 text-xs font-medium text-slate hover:text-charcoal hover:bg-cream rounded-lg"
                    >
                      Keep editing
                    </button>
                    <button
                      type="button"
                      onClick={handleConfirmDiscard}
                      className="px-3 py-1.5 text-xs font-semibold bg-red-600 text-white rounded-lg hover:bg-red-700 shadow-xs"
                    >
                      Discard draft
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── BROWSE ALL PRESETS MODAL (24 PRESETS) ── */}
      {showBrowseAllModal && (
        <div className="fixed inset-0 z-[60] bg-black/50 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-card-white rounded-2xl border border-card-border p-6 w-full max-w-2xl shadow-2xl max-h-[88vh] flex flex-col">
            <div className="flex items-start justify-between gap-3 mb-3 flex-shrink-0">
              <div>
                <h3 className="text-base font-bold text-charcoal">Browse All Presets (24 Routines)</h3>
                <p className="text-xs text-slate">
                  Select a template to prefill instructions, sources, and suggested schedules.
                </p>
              </div>
              <button
                onClick={() => setShowBrowseAllModal(false)}
                className="p-1 rounded-lg text-slate hover:text-charcoal hover:bg-cream transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Filter & Search Bar */}
            <div className="flex flex-col sm:flex-row gap-2 mb-4 flex-shrink-0">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-slate/50 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={presetSearch}
                  onChange={(e) => setPresetSearch(e.target.value)}
                  placeholder="Search presets by keyword..."
                  className="w-full bg-cream border border-card-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                />
              </div>

              <div className="flex gap-1 overflow-x-auto no-scrollbar">
                {PRESET_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    onClick={() => setPresetCategoryFilter(cat.id)}
                    className={`px-2.5 py-1 rounded-lg text-xs whitespace-nowrap transition-colors ${
                      presetCategoryFilter === cat.id
                        ? 'bg-burnt-orange text-white font-semibold'
                        : 'bg-cream text-slate hover:text-charcoal'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Presets List */}
            <div className="flex-1 overflow-y-auto space-y-2 pr-1">
              {browsePresets.map((preset) => {
                const Icon = preset.icon;
                const isSelected = activePresetId === preset.id;

                return (
                  <div
                    key={preset.id}
                    onClick={() => applyPreset(preset)}
                    className={`p-3.5 rounded-xl border text-left cursor-pointer transition-all flex items-start gap-3.5 ${
                      isSelected
                        ? 'border-burnt-orange bg-burnt-orange/5 shadow-xs'
                        : 'border-card-border bg-card-white hover:bg-cream hover:border-slate/40'
                    }`}
                  >
                    <div className="w-8 h-8 rounded-xl bg-burnt-orange/10 flex items-center justify-center flex-shrink-0 text-burnt-orange">
                      <Icon className="w-4 h-4" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-xs text-charcoal">{preset.title}</span>
                          <span className={`text-[9px] uppercase px-1.5 py-0.2 rounded font-medium ${
                            preset.mode === 'scheduled_task'
                              ? 'bg-purple-50 text-purple-700 border border-purple-200'
                              : 'bg-blue-50 text-blue-700 border border-blue-200'
                          }`}>
                            {preset.mode === 'scheduled_task' ? 'Scheduled Task' : 'Watcher'}
                          </span>
                        </div>
                        {preset.badge && (
                          <span className="text-[9px] font-bold text-burnt-orange bg-burnt-orange/10 px-1.5 py-0.5 rounded">
                            {preset.badge}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate line-clamp-2 leading-relaxed mb-2">
                        {preset.description}
                      </p>

                      <div className="flex items-center justify-between text-[11px] text-slate/80 pt-1.5 border-t border-card-border/50">
                        <span className="truncate max-w-[320px]">
                          <strong>Schedule:</strong> {getScheduleSummary(preset.suggestedSchedule)}
                        </span>
                        <span className="text-burnt-orange font-semibold flex items-center gap-1 flex-shrink-0">
                          Use Template <ArrowRight className="w-3 h-3" />
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
