import { createContext, useContext, useState, useEffect, useCallback, useRef, type ReactNode } from 'react';
import { useAuth } from './AuthContext';
import { useOnboarding } from './OnboardingContext';
import {
  hydrateWorkspace,
  persistAboutYou,
  persistImports,
  persistMemories,
  persistReminders,
  persistWiki,
  persistWorkflows,
  queuePersist,
} from '../services/workspacePersistence';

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

const EMPTY_ABOUT_YOU = {
  professional: { text: '', lastGenerated: '', includedFactIds: [] as string[] },
  casual: { text: '', lastGenerated: '', includedFactIds: [] as string[] },
  personal: { text: '', lastGenerated: '', includedFactIds: [] as string[] },
};

export function MemoryProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const { profile } = useOnboarding();
  const userId = user?.id || null;

  const [memories, setMemories] = useState<MemoryItem[]>([]);
  const [wikiEntries, setWikiEntries] = useState<WikiEntry[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [aboutYou, setAboutYou] = useState(EMPTY_ABOUT_YOU);
  const [imports, setImports] = useState<ImportRecord[]>([]);
  const [workflows, setWorkflows] = useState<WorkflowItem[]>([]);
  const hydratedFor = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!userId) {
      setMemories([]);
      setWikiEntries([]);
      setReminders([]);
      setAboutYou(EMPTY_ABOUT_YOU);
      setImports([]);
      setWorkflows([]);
      hydratedFor.current = null;
      return;
    }

    void hydrateWorkspace(userId).then((snapshot) => {
      if (cancelled) return;
      setMemories(snapshot.memories);
      setWikiEntries(snapshot.wikiEntries);
      setReminders(snapshot.reminders);
      setAboutYou(snapshot.aboutYou);
      setImports(snapshot.imports);
      setWorkflows(snapshot.workflows);
      hydratedFor.current = userId;
    });

    return () => {
      cancelled = true;
    };
  }, [userId]);

  const addMemory = useCallback((item: Omit<MemoryItem, 'id' | 'createdAt'>) => {
    const newItem: MemoryItem = {
      ...item,
      id: `mem-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setMemories((prev) => {
      const next = [newItem, ...prev];
      if (userId) queuePersist(() => persistMemories(userId, next));
      return next;
    });
  }, [userId]);

  const updateMemory = useCallback((id: string, patch: Partial<MemoryItem>) => {
    setMemories((prev) => {
      const next = prev.map((m) => (m.id === id ? { ...m, ...patch } : m));
      if (userId) queuePersist(() => persistMemories(userId, next));
      return next;
    });
  }, [userId]);

  const deleteMemory = useCallback((id: string) => {
    setMemories((prev) => {
      const next = prev.filter((m) => m.id !== id);
      if (userId) queuePersist(() => persistMemories(userId, next));
      return next;
    });
  }, [userId]);

  const toggleArchiveMemory = useCallback((id: string) => {
    setMemories((prev) => {
      const next = prev.map((m) => (m.id === id ? { ...m, archived: !m.archived } : m));
      if (userId) queuePersist(() => persistMemories(userId, next));
      return next;
    });
  }, [userId]);

  const addWikiEntry = useCallback((entry: Omit<WikiEntry, 'id' | 'updatedAt'>) => {
    const newEntry: WikiEntry = {
      ...entry,
      id: `wiki-${Date.now()}`,
      updatedAt: new Date().toISOString(),
    };
    setWikiEntries((prev) => {
      const next = [newEntry, ...prev];
      if (userId) queuePersist(() => persistWiki(userId, next));
      return next;
    });
  }, [userId]);

  const updateWikiEntry = useCallback((id: string, patch: Partial<WikiEntry>) => {
    setWikiEntries((prev) => {
      const next = prev.map((w) => (w.id === id ? { ...w, ...patch, updatedAt: new Date().toISOString() } : w));
      if (userId) queuePersist(() => persistWiki(userId, next));
      return next;
    });
  }, [userId]);

  const deleteWikiEntry = useCallback((id: string) => {
    setWikiEntries((prev) => {
      const next = prev.filter((w) => w.id !== id);
      if (userId) queuePersist(() => persistWiki(userId, next));
      return next;
    });
  }, [userId]);

  const addReminder = useCallback((rem: Omit<ReminderItem, 'id' | 'createdAt'>) => {
    const newRem: ReminderItem = {
      ...rem,
      id: `rem-${Date.now()}`,
      createdAt: new Date().toISOString(),
    };
    setReminders((prev) => {
      const next = [newRem, ...prev];
      if (userId) queuePersist(() => persistReminders(userId, next));
      return next;
    });
  }, [userId]);

  const updateReminder = useCallback((id: string, patch: Partial<ReminderItem>) => {
    setReminders((prev) => {
      const next = prev.map((r) => (r.id === id ? { ...r, ...patch } : r));
      if (userId) queuePersist(() => persistReminders(userId, next));
      return next;
    });
  }, [userId]);

  const deleteReminder = useCallback((id: string) => {
    setReminders((prev) => {
      const next = prev.filter((r) => r.id !== id);
      if (userId) queuePersist(() => persistReminders(userId, next));
      return next;
    });
  }, [userId]);

  const toggleReminderStatus = useCallback((id: string) => {
    setReminders((prev) => {
      const next = prev.map((r) =>
        r.id === id
          ? { ...r, status: r.status === 'completed' ? 'pending' : 'completed' }
          : r
      );
      if (userId) queuePersist(() => persistReminders(userId, next));
      return next;
    });
  }, [userId]);

  const updateAboutYouSummary = useCallback(
    (type: 'professional' | 'casual' | 'personal', text: string, includedFactIds?: string[]) => {
      setAboutYou((prev) => {
        const next = {
          ...prev,
          [type]: {
            text,
            lastGenerated: new Date().toISOString(),
            includedFactIds: includedFactIds ?? prev[type].includedFactIds,
          },
        };
        if (userId) queuePersist(() => persistAboutYou(userId, next));
        return next;
      });
    },
    [userId]
  );

  const regenerateAboutYouSummary = useCallback(
    (type: 'professional' | 'casual' | 'personal') => {
      const name = profile.fullName || profile.preferredName || '';
      const bg = profile.background || '';
      const goals = profile.goals || '';
      const roles = profile.roleType || '';
      if (!name && !bg && !goals && !roles) {
        updateAboutYouSummary(type, '');
        return;
      }

      let newText = '';
      if (type === 'professional') {
        newText = [name, roles, bg, goals].filter(Boolean).join('. ');
      } else if (type === 'casual') {
        newText = name ? `${name}${roles ? ` · ${roles}` : ''}` : roles;
      } else {
        newText = [name, goals].filter(Boolean).join(' — ');
      }
      updateAboutYouSummary(type, newText);
    },
    [profile, updateAboutYouSummary]
  );

  const addImport = useCallback((rec: Omit<ImportRecord, 'id' | 'uploadedAt'>) => {
    const newRec: ImportRecord = {
      ...rec,
      id: `imp-${Date.now()}`,
      uploadedAt: new Date().toISOString(),
    };
    setImports((prev) => {
      const next = [newRec, ...prev];
      if (userId) queuePersist(() => persistImports(userId, next));
      return next;
    });
  }, [userId]);

  const commitImportToMemory = useCallback((importId: string) => {
    const found = imports.find((i) => i.id === importId);
    if (!found || found.memoryCreated) return;

    addMemory({
      title: `Imported: ${found.fileName}`,
      content: found.extractedText || 'No extracted text was available for this file.',
      category: 'source_excerpts',
      sourceType: 'imported',
      sourceName: found.fileName,
      connections: ['Uploaded Files'],
    });

    setImports((prev) => {
      const next = prev.map((i) => (i.id === importId ? { ...i, status: 'committed' as const, memoryCreated: true } : i));
      if (userId) queuePersist(() => persistImports(userId, next));
      return next;
    });
  }, [imports, addMemory, userId]);

  const deleteImport = useCallback((id: string) => {
    setImports((prev) => {
      const next = prev.filter((i) => i.id !== id);
      if (userId) queuePersist(() => persistImports(userId, next));
      return next;
    });
  }, [userId]);

  const addWorkflow = useCallback((wf: Omit<WorkflowItem, 'id' | 'logs'>) => {
    const newWf: WorkflowItem = {
      ...wf,
      id: `wf-${Date.now()}`,
      logs: [
        {
          id: `log-${Date.now()}`,
          date: 'Just now',
          message: 'Workflow saved. Scheduled checks are not running yet.',
          type: 'info',
        },
      ],
    };
    setWorkflows((prev) => {
      const next = [newWf, ...prev];
      if (userId) queuePersist(() => persistWorkflows(userId, next));
      return next;
    });
  }, [userId]);

  const updateWorkflow = useCallback((id: string, patch: Partial<WorkflowItem>) => {
    setWorkflows((prev) => {
      const next = prev.map((w) => (w.id === id ? { ...w, ...patch } : w));
      if (userId) queuePersist(() => persistWorkflows(userId, next));
      return next;
    });
  }, [userId]);

  const toggleWorkflowStatus = useCallback((id: string) => {
    setWorkflows((prev) => {
      const next = prev.map((w) =>
        w.id === id ? { ...w, status: w.status === 'active' ? 'paused' : 'active' } : w
      );
      if (userId) queuePersist(() => persistWorkflows(userId, next));
      return next;
    });
  }, [userId]);

  const deleteWorkflow = useCallback((id: string) => {
    setWorkflows((prev) => {
      const next = prev.filter((w) => w.id !== id);
      if (userId) queuePersist(() => persistWorkflows(userId, next));
      return next;
    });
  }, [userId]);

  const triggerWorkflowCheck = useCallback((id: string) => {
    setWorkflows((prev) => {
      const next = prev.map((w) => {
        if (w.id !== id) return w;
        return {
          ...w,
          lastCheckedAt: new Date().toISOString(),
          logs: [
            {
              id: `log-${Date.now()}`,
              date: 'Just now',
              message: 'Manual check recorded. Live source monitoring is not connected yet.',
              type: 'info' as const,
            },
            ...w.logs.slice(0, 10),
          ],
        };
      });
      if (userId) queuePersist(() => persistWorkflows(userId, next));
      return next;
    });
  }, [userId]);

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
