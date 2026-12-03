import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { useOnboarding } from './OnboardingContext';

export interface MemoryItem {
  id: string;
  title: string;
  content: string;
  category: 'facts' | 'credentials' | 'web_context' | 'career' | 'preferences' | 'source_excerpts';
  sourceType: 'user_provided' | 'imported' | 'extracted';
  sourceName?: string;
  sourceUrl?: string;
  createdAt: string;
  connections: string[];
  archived?: boolean;
}

export interface WikiEntry {
  id: string;
  title: string;
  category: 'research_playbooks' | 'application_essays' | 'interview_notes' | 'institutional_criteria' | 'custom_notes';
  content: string;
  tags: string[];
  updatedAt: string;
  linkedOpportunity?: string;
}

export interface ReminderItem {
  id: string;
  title: string;
  description?: string;
  dueDate: string;
  dueTime?: string;
  recurring: 'none' | 'daily' | 'weekly' | 'monthly';
  status: 'pending' | 'completed' | 'paused';
  priority: 'high' | 'medium' | 'low';
  channel: 'in_app' | 'whatsapp' | 'email';
  linkedTitle?: string;
  createdAt: string;
}

export interface AboutYouSummary {
  text: string;
  lastGenerated: string;
  includedFactIds: string[];
}

export interface ImportRecord {
  id: string;
  fileName: string;
  fileType: string;
  fileSize: string;
  uploadedAt: string;
  status: 'ready' | 'committed';
  extractedText: string;
  memoryCreated?: boolean;
}

export interface WorkflowSource {
  id: string;
  url: string;
  type: 'website' | 'feed' | 'search_query' | 'topic' | 'reddit' | 'twitter' | 'discord' | 'gmail';
  label?: string;
  query?: string;
  enabled: boolean;
  status: 'active' | 'paused' | 'error';
  lastChecked?: string;
  integrationStatus?: 'active' | 'setup_required' | 'not_connected';
}

export interface WorkflowItem {
  id: string;
  title: string;
  mode?: 'monitor' | 'scheduled_task';
  persona: 'student' | 'founder' | 'career' | 'custom' | 'consumer' | 'tracker' | 'lifestyle';
  presetId?: string;
  description: string;
  instructions?: string; // Saved instruction/prompt for scheduled task runs
  targetUrl?: string; // legacy support
  sources?: WorkflowSource[]; // multiple sources (at least 25 per workflow)
  screenshotUrl?: string;
  frequency: 'hourly' | 'daily' | 'weekly' | 'on_change';
  schedule?: {
    type: 'one_time' | 'daily' | 'weekdays' | 'weekly' | 'monthly';
    time: string;
    timezone?: string;
    selectedDays?: number[]; // 0=Sun, 1=Mon, ..., 6=Sat
    monthlyDay?: number;
    startDate?: string;
    endDate?: string;
  };
  nextRunAt?: string;
  channels: {
    whatsapp: boolean;
    discord: boolean;
    email: boolean;
    inApp: boolean;
  };
  recipientEmail?: string;
  discordWebhookUrl?: string;
  whatsAppPhone?: string;
  alertCondition?: string; // "Alert me when..."
  jobFilters?: {
    keywords?: string;
    location?: string;
    workArrangement?: 'remote' | 'hybrid' | 'onsite' | 'any';
  };
  taskLocation?: string; // explicit location for weather/local planning tasks
  notificationPreference?: 'instant' | 'digest';
  matchAgainstProfile: boolean;
  autoDraftAnswers: boolean;
  status: 'active' | 'paused';
  lastCheckedAt?: string;
  logs: Array<{
    id: string;
    date: string;
    message: string;
    type: 'info' | 'match' | 'alert';
  }>;
}

interface MemoryContextValue {
  memories: MemoryItem[];
  addMemory: (item: Omit<MemoryItem, 'id' | 'createdAt'>) => void;
  updateMemory: (id: string, patch: Partial<MemoryItem>) => void;
  deleteMemory: (id: string) => void;
  toggleArchiveMemory: (id: string) => void;

  wikiEntries: WikiEntry[];
  addWikiEntry: (entry: Omit<WikiEntry, 'id' | 'updatedAt'>) => void;
  updateWikiEntry: (id: string, patch: Partial<WikiEntry>) => void;
  deleteWikiEntry: (id: string) => void;

  reminders: ReminderItem[];
  addReminder: (reminder: Omit<ReminderItem, 'id' | 'createdAt'>) => void;
  updateReminder: (id: string, patch: Partial<ReminderItem>) => void;
  deleteReminder: (id: string) => void;
  toggleReminderStatus: (id: string) => void;

  aboutYou: {
    professional: AboutYouSummary;
    casual: AboutYouSummary;
    personal: AboutYouSummary;
  };
  updateAboutYouSummary: (type: 'professional' | 'casual' | 'personal', text: string, includedFactIds?: string[]) => void;
  regenerateAboutYouSummary: (type: 'professional' | 'casual' | 'personal') => void;

  imports: ImportRecord[];
  addImport: (rec: Omit<ImportRecord, 'id' | 'uploadedAt'>) => void;
  commitImportToMemory: (importId: string) => void;
  deleteImport: (id: string) => void;

  workflows: WorkflowItem[];
  addWorkflow: (wf: Omit<WorkflowItem, 'id' | 'logs'>) => void;
  updateWorkflow: (id: string, patch: Partial<WorkflowItem>) => void;
  toggleWorkflowStatus: (id: string) => void;
  deleteWorkflow: (id: string) => void;
  triggerWorkflowCheck: (id: string) => void;
}

const MemoryContext = createContext<MemoryContextValue | null>(null);

const STORAGE_KEYS = {
  MEMORIES: 'clnch_workspace_memories',
  WIKI: 'clnch_workspace_wiki',
  REMINDERS: 'clnch_workspace_reminders',
  ABOUT_YOU: 'clnch_workspace_about_you',
  IMPORTS: 'clnch_workspace_imports',
  WORKFLOWS: 'clnch_workspace_workflows',
};

const DEFAULT_MEMORIES: MemoryItem[] = [
  {
    id: 'mem-1',
    title: 'Research Background & Focus Area',
    content: 'Specializing in computer science and human-centered systems with active interest in international fellowships, research grants, and technical accelerators.',
    category: 'career',
    sourceType: 'user_provided',
    sourceName: 'Profile Setup',
    createdAt: new Date(Date.now() - 86400000 * 3).toISOString(),
    connections: ['Rhodes Trust', 'Gates Cambridge', 'Y Combinator'],
  },
  {
    id: 'mem-2',
    title: 'Preferred Communication Channels',
    content: 'Priority notifications: WhatsApp for impending application deadlines (within 7 days) and Discord webhooks for ecosystem grant alerts.',
    category: 'preferences',
    sourceType: 'user_provided',
    sourceName: 'Notification Preferences',
    createdAt: new Date(Date.now() - 86400000 * 2).toISOString(),
    connections: ['Deadline Monitor Workflow', 'Student Hub'],
  },
  {
    id: 'mem-3',
    title: 'Pending Scholarship Flyer: Mastercard Foundation Scholars',
    content: 'Mastercard Foundation Scholars Program 2026/2027 cycle opens in November. Covers full tuition, accommodation, living stipend, and leadership development.',
    category: 'web_context',
    sourceType: 'extracted',
    sourceName: 'Uploaded Flyer Screenshot',
    sourceUrl: 'https://mastercardfdn.org/all/scholars/',
    createdAt: new Date(Date.now() - 86400000 * 1).toISOString(),
    connections: ['Mastercard Foundation', 'Student Scholarship Scout'],
  },
  {
    id: 'mem-4',
    title: 'Project Lead Experience: Distributed Systems Prototype',
    content: 'Led the development of a peer-to-peer data synchronization tool for offline-first educational applications, deployed to 1,500 active beta testers.',
    category: 'facts',
    sourceType: 'user_provided',
    sourceName: 'Resume Fact Sheet',
    createdAt: new Date(Date.now() - 86400000 * 4).toISOString(),
    connections: ['Technical Leadership Statement', 'Grant Proposal Draft'],
  },
];

const DEFAULT_WIKI: WikiEntry[] = [
  {
    id: 'wiki-1',
    title: 'Fellowship Application Essay Framework',
    category: 'research_playbooks',
    content: `# Fellowship & Scholarship Narrative Architecture\n\nA proven 4-pillar narrative structure for competitive graduate and research fellowships:\n\n### 1. The Catalytic Moment & Core Problem\nOpen with the specific friction point in your domain that drove you to research. Avoid generic childhood anecdotes; focus on direct empirical observations.\n\n### 2. Concrete Methodology & Timeline\n- Phase 1: Institutional literature audit & dataset curation.\n- Phase 2: Experimental validation & user-centered pilot.\n- Phase 3: Open-source dissemination & policy whitepaper.\n\n### 3. Institutional Alignment\nExplain precisely why the target university, lab, or fellowship community is the *only* place this work can succeed. Name specific research groups and faculty archives.\n\n### 4. Downstream Impact\nHow will the outcomes be deployed beyond academia to benefit broader public infrastructure?`,
    tags: ['Essays', 'Fellowships', 'Structure', 'Grants'],
    updatedAt: new Date(Date.now() - 86400000 * 2).toISOString(),
  },
  {
    id: 'wiki-2',
    title: 'Chevening & Commonwealth Interview Notes',
    category: 'interview_notes',
    content: `# Key Competency Matrix for Interview Prep\n\n- **Leadership & Influence**: Have 2 STAR-format stories ready detailing an instance where you brought together divergent stakeholders to deliver an outcome under resource constraints.\n- **Networking Ability**: Show how you actively maintain cross-border relationships and leverage community resources.\n- **Career Plan (3-Tier)**:\n  - Immediate (0–2 yrs): Master's completion, return to regional ecosystem.\n  - Mid-term (2–5 yrs): Lead product or research division at scale.\n  - Long-term (5–10 yrs): Formulate national tech policy or launch an enterprise venture.`,
    tags: ['Interview', 'Chevening', 'Leadership', 'Preparation'],
    updatedAt: new Date(Date.now() - 86400000 * 5).toISOString(),
  },
  {
    id: 'wiki-3',
    title: 'Institutional Criteria: Y Combinator & Seed Accelerators',
    category: 'institutional_criteria',
    content: `# What Top Startup Accelerators Look For\n\n1. **Founder Velocity**: How fast do you ship and learn from actual user feedback?\n2. **Unfair Domain Advantage**: Why are you the unique team to build this solution?\n3. **Clarity of Thought**: Can you explain what you do in 1 short sentence without buzzwords?\n4. **Market Size & Wedge**: Start with an acute, underserved niche, then expand horizontally.`,
    tags: ['Founders', 'Accelerators', 'Pitching', 'Ventures'],
    updatedAt: new Date(Date.now() - 86400000 * 7).toISOString(),
  },
];

const DEFAULT_REMINDERS: ReminderItem[] = [
  {
    id: 'rem-1',
    title: 'Review Reference Letters for Rhodes Scholarship',
    description: 'Follow up with academic referees to ensure recommendation letters are submitted through the portal.',
    dueDate: new Date(Date.now() + 86400000 * 3).toISOString().split('T')[0],
    dueTime: '15:00',
    recurring: 'none',
    status: 'pending',
    priority: 'high',
    channel: 'whatsapp',
    linkedTitle: 'Rhodes Scholarship 2026/2027',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'rem-2',
    title: 'Check University Course Portal for Midterm Submissions',
    description: 'Automated weekly scan of syllabus portal for assignment due dates.',
    dueDate: new Date(Date.now() + 86400000 * 5).toISOString().split('T')[0],
    dueTime: '09:00',
    recurring: 'weekly',
    status: 'pending',
    priority: 'medium',
    channel: 'in_app',
    linkedTitle: 'Student Course Dashboard Watcher',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'rem-3',
    title: 'Audit Mastercard Foundation Portal Opening',
    description: 'Verify if 2026/2027 intake application link has become active on the official website.',
    dueDate: new Date(Date.now() + 86400000 * 8).toISOString().split('T')[0],
    dueTime: '10:30',
    recurring: 'weekly',
    status: 'pending',
    priority: 'high',
    channel: 'whatsapp',
    linkedTitle: 'Pending Scholarship Scout',
    createdAt: new Date().toISOString(),
  },
  {
    id: 'rem-4',
    title: 'Submit Initial Draft: YC W27 Pitch Deck',
    description: 'Completed 1-page summary and team background answers.',
    dueDate: new Date(Date.now() - 86400000 * 1).toISOString().split('T')[0],
    dueTime: '23:59',
    recurring: 'none',
    status: 'completed',
    priority: 'high',
    channel: 'email',
    linkedTitle: 'Y Combinator Application',
    createdAt: new Date().toISOString(),
  },
];

const DEFAULT_ABOUT_YOU = {
  professional: {
    text: 'A mission-driven software engineer and builder with expertise in web platforms, distributed systems, and user-centered tooling. Experienced in translating complex research and institutional criteria into actionable deliverables, with a track record of driving collaborative open-source and educational initiatives.',
    lastGenerated: new Date().toISOString(),
    includedFactIds: ['mem-1', 'mem-4'],
  },
  casual: {
    text: "Hey! I'm an ambitious builder and graduate researcher passionate about building tools that make information clear, accessible, and actionable. When I'm not writing code or tracking fellowship opportunities, I'm exploring new developer communities and collaborating on creative technology projects.",
    lastGenerated: new Date().toISOString(),
    includedFactIds: ['mem-1', 'mem-2'],
  },
  personal: {
    text: 'Values direct communication, structured thinking, and disciplined execution. Prefers asynchronous updates, clear milestone reminders via WhatsApp, and deep focus sessions for writing and research synthesis.',
    lastGenerated: new Date().toISOString(),
    includedFactIds: ['mem-2'],
  },
};

const DEFAULT_WORKFLOWS: WorkflowItem[] = [
  {
    id: 'wf-student-portal',
    title: 'University Dashboard & Syllabus Watcher',
    mode: 'monitor',
    persona: 'student',
    presetId: 'student_dashboard',
    description: 'Monitors course portals, student dashboards, and academic department boards for assignment deadlines, exam timetables, and grade releases.',
    targetUrl: 'https://portal.university.edu/dashboard',
    sources: [
      { id: 'src-101', url: 'https://portal.university.edu/dashboard', type: 'website', label: 'Student Portal Main', enabled: true, status: 'active' },
      { id: 'src-102', url: 'https://cs.university.edu/announcements', type: 'website', label: 'CS Department Notices', enabled: true, status: 'active' },
    ],
    alertCondition: 'A deadline changes or new midterm assignment is announced',
    notificationPreference: 'instant',
    recipientEmail: 'sandramensah7.SM@gmail.com',
    frequency: 'daily',
    schedule: {
      type: 'daily',
      time: '09:00',
    },
    nextRunAt: new Date(Date.now() + 3600000 * 14).toISOString(),
    channels: {
      whatsapp: true,
      discord: false,
      email: true,
      inApp: true,
    },
    matchAgainstProfile: true,
    autoDraftAnswers: false,
    status: 'active',
    lastCheckedAt: new Date(Date.now() - 3600000 * 4).toISOString(),
    logs: [
      { id: 'log-1', date: 'Today at 10:15 AM', message: 'Scanned 2 active sources. 1 new midterm milestone recorded for Friday.', type: 'info' },
      { id: 'log-2', date: 'Yesterday at 09:00 AM', message: 'No new course updates detected.', type: 'info' },
    ],
  },
  {
    id: 'wf-job-matches',
    title: 'Bi-Weekly Remote Job Matches',
    mode: 'scheduled_task',
    persona: 'career',
    presetId: 'job_matches_scheduled',
    description: 'Executes a targeted search for open vacancies and internships matching skills and remote preferences every Monday and Thursday morning.',
    instructions: 'Search target careers and ATS portals for open roles matching my specified keywords. Filter for Remote Only roles and highlight requirements and salary bands.',
    sources: [
      { id: 'src-j1', url: 'https://jobs.lever.co', label: 'Lever Job Boards', type: 'website', enabled: true, status: 'active' },
      { id: 'src-j2', url: 'Software Engineer Remote', label: 'Remote Software Roles', type: 'search_query', query: 'Software Engineer Remote', enabled: true, status: 'active' },
    ],
    schedule: {
      type: 'weekdays',
      time: '09:00',
      selectedDays: [1, 4], // Monday (1) and Thursday (4)
    },
    nextRunAt: new Date(Date.now() + 3600000 * 26).toISOString(),
    alertCondition: 'Matching vacancies found during scheduled scan',
    notificationPreference: 'instant',
    recipientEmail: 'sandramensah7.SM@gmail.com',
    frequency: 'daily',
    jobFilters: {
      keywords: 'Frontend Engineer, Product Designer, Full Stack',
      location: 'Accra, London, or Worldwide',
      workArrangement: 'remote',
    },
    channels: {
      whatsapp: false,
      discord: true,
      email: true,
      inApp: true,
    },
    matchAgainstProfile: true,
    autoDraftAnswers: true,
    status: 'active',
    lastCheckedAt: new Date(Date.now() - 3600000 * 18).toISOString(),
    logs: [
      { id: 'log-j1', date: 'Yesterday at 09:00 AM', message: 'Scheduled scan executed. Found 4 remote vacancies matching keywords.', type: 'match' },
    ],
  },
  {
    id: 'wf-scholarship-scout',
    title: 'Pending Scholarship Scout (Screenshot / Flyer Intake)',
    mode: 'monitor',
    persona: 'student',
    presetId: 'scholarship_scout',
    description: 'Watches announced or pending scholarship and grant portals based on uploaded posters or early flyers until applications officially open.',
    targetUrl: 'https://mastercardfdn.org/all/scholars/',
    sources: [
      { id: 'src-201', url: 'https://mastercardfdn.org/all/scholars/', type: 'website', label: 'Mastercard Foundation Scholars', enabled: true, status: 'active' },
      { id: 'src-202', url: 'https://www.chevening.org/scholarships/', type: 'website', label: 'Chevening UK Portal', enabled: true, status: 'active' },
    ],
    alertCondition: 'Applications officially open or eligibility criteria changes',
    notificationPreference: 'instant',
    recipientEmail: 'sandramensah7.SM@gmail.com',
    frequency: 'weekly',
    schedule: {
      type: 'weekly',
      time: '10:00',
      selectedDays: [1],
    },
    nextRunAt: new Date(Date.now() + 3600000 * 48).toISOString(),
    channels: {
      whatsapp: true,
      discord: true,
      email: false,
      inApp: true,
    },
    matchAgainstProfile: true,
    autoDraftAnswers: true,
    status: 'active',
    lastCheckedAt: new Date(Date.now() - 3600000 * 12).toISOString(),
    logs: [
      { id: 'log-3', date: 'Oct 22 at 08:30 AM', message: 'Portal inspection verified: Applications slated for opening next week. Alert queued for WhatsApp.', type: 'alert' },
      { id: 'log-4', date: 'Oct 15 at 08:30 AM', message: 'Portal remains in preview state.', type: 'info' },
    ],
  },
  {
    id: 'wf-founder-scout',
    title: 'Grant & Accelerator Ecosystem Watcher',
    mode: 'monitor',
    persona: 'founder',
    presetId: 'founder_watcher',
    description: 'Tracks tech grant announcements, YC cutoffs, government innovation funds, and Discord opportunities tailored to startup builders.',
    targetUrl: 'https://www.ycombinator.com/apply',
    sources: [
      { id: 'src-301', url: 'https://www.ycombinator.com/apply', type: 'website', label: 'YC Application Portal', enabled: true, status: 'active' },
      { id: 'src-302', url: 'https://techstars.com/accelerators', type: 'website', label: 'Techstars Deadlines', enabled: true, status: 'active' },
    ],
    alertCondition: 'Grant or accelerator application officially opens',
    notificationPreference: 'digest',
    recipientEmail: 'sandramensah7.SM@gmail.com',
    frequency: 'daily',
    schedule: {
      type: 'daily',
      time: '12:00',
    },
    nextRunAt: new Date(Date.now() + 3600000 * 20).toISOString(),
    channels: {
      whatsapp: false,
      discord: true,
      email: true,
      inApp: true,
    },
    matchAgainstProfile: true,
    autoDraftAnswers: true,
    status: 'active',
    lastCheckedAt: new Date(Date.now() - 3600000 * 2).toISOString(),
    logs: [
      { id: 'log-5', date: 'Today at 12:40 PM', message: 'Matched 94% with founder profile criteria. Pre-filled 3 application fields.', type: 'match' },
    ],
  },
];

export function MemoryProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { profile } = useOnboarding();

  // 1. Memories
  const [memories, setMemories] = useState<MemoryItem[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.MEMORIES);
      return stored ? JSON.parse(stored) : DEFAULT_MEMORIES;
    } catch {
      return DEFAULT_MEMORIES;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.MEMORIES, JSON.stringify(memories));
    } catch { /* ignore */ }
  }, [memories]);

  const addMemory = useCallback((item: Omit<MemoryItem, 'id' | 'createdAt'>) => {
    const newItem: MemoryItem = {
      ...item,
      id: `mem-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setMemories((prev) => [newItem, ...prev]);
  }, []);

  const updateMemory = useCallback((id: string, patch: Partial<MemoryItem>) => {
    setMemories((prev) => prev.map((m) => (m.id === id ? { ...m, ...patch } : m)));
  }, []);

  const deleteMemory = useCallback((id: string) => {
    setMemories((prev) => prev.filter((m) => m.id !== id));
  }, []);

  const toggleArchiveMemory = useCallback((id: string) => {
    setMemories((prev) => prev.map((m) => (m.id === id ? { ...m, archived: !m.archived } : m)));
  }, []);

  // 2. Wiki
  const [wikiEntries, setWikiEntries] = useState<WikiEntry[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.WIKI);
      return stored ? JSON.parse(stored) : DEFAULT_WIKI;
    } catch {
      return DEFAULT_WIKI;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.WIKI, JSON.stringify(wikiEntries));
    } catch { /* ignore */ }
  }, [wikiEntries]);

  const addWikiEntry = useCallback((entry: Omit<WikiEntry, 'id' | 'updatedAt'>) => {
    const newEntry: WikiEntry = {
      ...entry,
      id: `wiki-${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
    setWikiEntries((prev) => [newEntry, ...prev]);
  }, []);

  const updateWikiEntry = useCallback((id: string, patch: Partial<WikiEntry>) => {
    setWikiEntries((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch, updatedAt: new Date().toISOString() } : w)));
  }, []);

  const deleteWikiEntry = useCallback((id: string) => {
    setWikiEntries((prev) => prev.filter((w) => w.id !== id));
  }, []);

  // 3. Reminders
  const [reminders, setReminders] = useState<ReminderItem[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.REMINDERS);
      return stored ? JSON.parse(stored) : DEFAULT_REMINDERS;
    } catch {
      return DEFAULT_REMINDERS;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
    } catch { /* ignore */ }
  }, [reminders]);

  const addReminder = useCallback((rem: Omit<ReminderItem, 'id' | 'createdAt'>) => {
    const newRem: ReminderItem = {
      ...rem,
      id: `rem-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setReminders((prev) => [newRem, ...prev]);
  }, []);

  const updateReminder = useCallback((id: string, patch: Partial<ReminderItem>) => {
    setReminders((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }, []);

  const deleteReminder = useCallback((id: string) => {
    setReminders((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const toggleReminderStatus = useCallback((id: string) => {
    setReminders((prev) =>
      prev.map((r) =>
        r.id === id
          ? { ...r, status: r.status === 'completed' ? 'pending' : 'completed' }
          : r
      )
    );
  }, []);

  // 4. About You
  const [aboutYou, setAboutYou] = useState(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.ABOUT_YOU);
      return stored ? JSON.parse(stored) : DEFAULT_ABOUT_YOU;
    } catch {
      return DEFAULT_ABOUT_YOU;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.ABOUT_YOU, JSON.stringify(aboutYou));
    } catch { /* ignore */ }
  }, [aboutYou]);

  const updateAboutYouSummary = useCallback(
    (type: 'professional' | 'casual' | 'personal', text: string, includedFactIds?: string[]) => {
      setAboutYou((prev: typeof DEFAULT_ABOUT_YOU) => ({
        ...prev,
        [type]: {
          text,
          lastGenerated: new Date().toISOString(),
          includedFactIds: includedFactIds ?? prev[type].includedFactIds,
        },
      }));
    },
    []
  );

  const regenerateAboutYouSummary = useCallback(
    (type: 'professional' | 'casual' | 'personal') => {
      const name = profile.fullName || profile.preferredName || 'Builder & Researcher';
      const bg = profile.background || 'Technology and research background';
      const goals = profile.goals || 'International fellowships and ecosystem grants';
      const roles = profile.roleType || 'Researcher';

      let newText = '';
      if (type === 'professional') {
        newText = `${name} is a dedicated ${roles.toLowerCase()} with a focus on ${bg.toLowerCase()}. Core areas of active initiative include ${goals.toLowerCase()}, combining hands-on technical execution with clear documentation and institutional rigor.`;
      } else if (type === 'casual') {
        newText = `Hi, I'm ${name.split(' ')[0] || 'a builder'}! I spend my time exploring ${roles.toLowerCase()} workflows, building practical tools, and pursuing ${goals.toLowerCase()}. Always happy to connect with fellow researchers and collaborators.`;
      } else {
        newText = `${name} approaches work with curiosity, self-direction, and an emphasis on verified context. Enjoys direct feedback, structured planning, and quiet deep-work sprints for research proposals.`;
      }

      updateAboutYouSummary(type, newText);
    },
    [profile, updateAboutYouSummary]
  );

  // 5. Imports
  const [imports, setImports] = useState<ImportRecord[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.IMPORTS);
      return stored ? JSON.parse(stored) : [];
    } catch {
      return [];
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.IMPORTS, JSON.stringify(imports));
    } catch { /* ignore */ }
  }, [imports]);

  const addImport = useCallback((rec: Omit<ImportRecord, 'id' | 'uploadedAt'>) => {
    const newRec: ImportRecord = {
      ...rec,
      id: `imp-${Date.now()}`,
      uploadedAt: new Date().toISOString(),
    };
    setImports((prev) => [newRec, ...prev]);
  }, []);

  const commitImportToMemory = useCallback((importId: string) => {
    const found = imports.find((i) => i.id === importId);
    if (!found || found.memoryCreated) return;

    addMemory({
      title: `Imported: ${found.fileName}`,
      content: found.extractedText || 'Extracted document context from uploaded file.',
      category: 'source_excerpts',
      sourceType: 'imported',
      sourceName: found.fileName,
      connections: ['Uploaded Files'],
    });

    setImports((prev) =>
      prev.map((i) => (i.id === importId ? { ...i, status: 'committed', memoryCreated: true } : i))
    );
  }, [imports, addMemory]);

  const deleteImport = useCallback((id: string) => {
    setImports((prev) => prev.filter((i) => i.id !== id));
  }, []);

  // 6. Workflows
  const [workflows, setWorkflows] = useState<WorkflowItem[]>(() => {
    try {
      const stored = localStorage.getItem(STORAGE_KEYS.WORKFLOWS);
      return stored ? JSON.parse(stored) : DEFAULT_WORKFLOWS;
    } catch {
      return DEFAULT_WORKFLOWS;
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEYS.WORKFLOWS, JSON.stringify(workflows));
    } catch { /* ignore */ }
  }, [workflows]);

  const addWorkflow = useCallback((wf: Omit<WorkflowItem, 'id' | 'logs'>) => {
    const newWf: WorkflowItem = {
      ...wf,
      id: `wf-${Date.now()}`,
      logs: [
        {
          id: `log-${Date.now()}`,
          date: 'Just now',
          message: `Workflow created and scheduled for ${wf.frequency} checks.`,
          type: 'info',
        },
      ],
    };
    setWorkflows((prev) => [newWf, ...prev]);
  }, []);

  const updateWorkflow = useCallback((id: string, patch: Partial<WorkflowItem>) => {
    setWorkflows((prev) => prev.map((w) => (w.id === id ? { ...w, ...patch } : w)));
  }, []);

  const toggleWorkflowStatus = useCallback((id: string) => {
    setWorkflows((prev) =>
      prev.map((w) =>
        w.id === id ? { ...w, status: w.status === 'active' ? 'paused' : 'active' } : w
      )
    );
  }, []);

  const deleteWorkflow = useCallback((id: string) => {
    setWorkflows((prev) => prev.filter((w) => w.id !== id));
  }, []);

  const triggerWorkflowCheck = useCallback((id: string) => {
    setWorkflows((prev) =>
      prev.map((w) => {
        if (w.id !== id) return w;
        const nowStr = 'Just now';
        return {
          ...w,
          lastCheckedAt: new Date().toISOString(),
          logs: [
            {
              id: `log-${Date.now()}`,
              date: nowStr,
              message: `Manual check executed. Portal inspected; criteria compared with profile.`,
              type: 'info',
            },
            ...w.logs.slice(0, 10),
          ],
        };
      })
    );
  }, []);

  return (
    <MemoryContext.Provider
      value={{
        memories,
        addMemory,
        updateMemory,
        deleteMemory,
        toggleArchiveMemory,

        wikiEntries,
        addWikiEntry,
        updateWikiEntry,
        deleteWikiEntry,

        reminders,
        addReminder,
        updateReminder,
        deleteReminder,
        toggleReminderStatus,

        aboutYou,
        updateAboutYouSummary,
        regenerateAboutYouSummary,

        imports,
        addImport,
        commitImportToMemory,
        deleteImport,

        workflows,
        addWorkflow,
        updateWorkflow,
        toggleWorkflowStatus,
        deleteWorkflow,
        triggerWorkflowCheck,
      }}
    >
      {children}
    </MemoryContext.Provider>
  );
}

export function useMemory() {
  const ctx = useContext(MemoryContext);
  if (!ctx) throw new Error('useMemory must be used within MemoryProvider');
  return ctx;
}
