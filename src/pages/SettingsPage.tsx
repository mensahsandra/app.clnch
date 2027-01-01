import { useState, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  User,
  Shield,
  Link2,
  Settings,
  ChevronRight,
  AlertTriangle,
  Download,
  Brain,
  Trash2,
  Bell,
  Check,
  FileText,
  Link as LinkIcon,
  Target,
  ArchiveRestore,
  Zap,
  Loader2,
} from 'lucide-react';
import { useMonitoring } from '../context/MonitoringContext';
import { useTheme, ACCENT_OPTIONS } from '../context/ThemeContext';
import { useOnboarding } from '../context/OnboardingContext';
import { useAuth } from '../context/AuthContext';
import { analytics } from '../services/analytics';
import { getValidAccessToken } from '../services/supabase';
import {
  getArchivedGoals,
  restoreArchivedGoal,
  GOALS_ARCHIVE_EVENT,
  getArchivedAttentionItems,
  restoreArchivedAttentionItem,
  ATTENTION_ARCHIVE_EVENT,
  type ArchivedGoalEntry,
  type ArchivedAttentionEntry,
} from '../utils/goalArchive';
import MemoryPage from './MemoryPage';
import MemoryMapPage from './MemoryMapPage';
import WikiPage from './WikiPage';
import RemindersPage from './RemindersPage';
import AboutYouPage from './AboutYouPage';
import ImportsPage from './ImportsPage';
import WrapPage from './WrapPage';
import ConnectorsManager from '../components/ConnectorsManager';
import AiProvidersManager from '../components/AiProvidersManager';

type SettingsGroupId = 'general' | 'context' | 'tools' | 'privacy' | 'account';

interface SubTabSpec {
  id: string;
  label: string;
}

interface SettingsGroupSpec {
  id: SettingsGroupId;
  label: string;
  icon: typeof Settings;
  subTabs: SubTabSpec[];
}

const SETTINGS_CATEGORIES: SettingsGroupSpec[] = [
  {
    id: 'general',
    label: 'General',
    icon: Settings,
    subTabs: [
      { id: 'general', label: 'Profile & Knowledge' },
      { id: 'appearance', label: 'Appearance' },
      { id: 'goals', label: 'Goals Archive' },
    ],
  },
  {
    id: 'context',
    label: 'Context & Memory',
    icon: Brain,
    subTabs: [
      { id: 'memory', label: 'Memory' },
      { id: 'memory-map', label: 'Memory Map' },
      { id: 'wiki', label: 'Wiki' },
      { id: 'reminders', label: 'Reminders' },
      { id: 'about-you', label: 'About You' },
      { id: 'imports', label: 'Imports' },
      { id: 'wrap', label: 'Wrap & Recap' },
    ],
  },
  {
    id: 'tools',
    label: 'Tools & AI',
    icon: Link2,
    subTabs: [
      { id: 'connectors', label: 'Integrations' },
      { id: 'ai-providers', label: 'AI Providers' },
    ],
  },
  {
    id: 'privacy',
    label: 'Privacy & Safety',
    icon: Shield,
    subTabs: [
      { id: 'privacy', label: 'Privacy & Data' },
      { id: 'capabilities', label: 'Capabilities' },
      { id: 'monitoring', label: 'Monitoring' },
    ],
  },
  {
    id: 'account',
    label: 'Account & Billing',
    icon: User,
    subTabs: [
      { id: 'account', label: 'Account' },
      { id: 'billing', label: 'Billing' },
    ],
  },
];

// Backward-compatible mapping from any ?tab=... query parameter to { group, subTab }
const TAB_ROUTE_MAP: Record<string, { group: SettingsGroupId; subTab: string }> = {
  general: { group: 'general', subTab: 'general' },
  knowledge: { group: 'general', subTab: 'general' },
  appearance: { group: 'general', subTab: 'appearance' },
  goals: { group: 'general', subTab: 'goals' },

  memory: { group: 'context', subTab: 'memory' },
  'memory-map': { group: 'context', subTab: 'memory-map' },
  wiki: { group: 'context', subTab: 'wiki' },
  reminders: { group: 'context', subTab: 'reminders' },
  'about-you': { group: 'context', subTab: 'about-you' },
  imports: { group: 'context', subTab: 'imports' },
  wrap: { group: 'context', subTab: 'wrap' },

  connectors: { group: 'tools', subTab: 'connectors' },
  'ai-providers': { group: 'tools', subTab: 'ai-providers' },
  'custom-connectors': { group: 'tools', subTab: 'connectors' },
  extensions: { group: 'tools', subTab: 'connectors' },

  privacy: { group: 'privacy', subTab: 'privacy' },
  capabilities: { group: 'privacy', subTab: 'capabilities' },
  monitoring: { group: 'privacy', subTab: 'monitoring' },

  account: { group: 'account', subTab: 'account' },
  billing: { group: 'account', subTab: 'billing' },
};

const CONTEXT_FULLSCREEN_TABS = new Set([
  'memory',
  'memory-map',
  'wiki',
  'reminders',
  'about-you',
  'imports',
  'wrap',
]);

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className={`relative w-10 h-5 rounded-full transition-colors flex-shrink-0 ${
        checked ? 'bg-burnt-orange' : 'bg-card-border'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 w-4 h-4 bg-white rounded-full shadow-sm transition-transform ${
          checked ? 'translate-x-5' : ''
        }`}
      />
    </button>
  );
}

function SettingRow({
  label,
  description,
  checked,
  onChange,
  disabled,
  action,
}: {
  label: string;
  description?: string;
  checked?: boolean;
  onChange?: (v: boolean) => void;
  disabled?: boolean;
  action?: React.ReactNode;
}) {
  return (
    <div className={`flex items-center justify-between gap-4 py-3 ${disabled ? 'opacity-40' : ''}`}>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-medium text-charcoal">{label}</p>
        {description && <p className="text-xs text-slate mt-0.5">{description}</p>}
      </div>
      {action ??
        (checked !== undefined && onChange && (
          <Toggle checked={checked} onChange={disabled ? () => {} : onChange} />
        ))}
    </div>
  );
}

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-card-white border border-card-border rounded-xl overflow-hidden mb-4">
      <div className="px-5 py-3 border-b border-card-border bg-cream/40">
        <h3 className="text-sm font-semibold text-charcoal">{title}</h3>
      </div>
      <div className="px-5 divide-y divide-card-border/60">{children}</div>
    </div>
  );
}

export default function SettingsPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { enabled, setEnabled, monitors, removeMonitor } = useMonitoring();
  const { theme, setTheme, accent, setAccent } = useTheme();
  const { profile, updateProfile, saveProfile, saveError, clearSaveError } = useOnboarding();
  const { user, signOut } = useAuth();

  const initialTabParam = searchParams.get('tab') || 'general';
  const initialRoute = TAB_ROUTE_MAP[initialTabParam] || { group: 'general', subTab: 'general' };
  const [activeGroup, setActiveGroup] = useState<SettingsGroupId>(initialRoute.group);
  const [activeSubTab, setActiveSubTab] = useState<string>(initialRoute.subTab);

  // Sync URL ?tab= changes into nested group + subTab
  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab && TAB_ROUTE_MAP[tab]) {
      setActiveGroup(TAB_ROUTE_MAP[tab].group);
      setActiveSubTab(TAB_ROUTE_MAP[tab].subTab);
    }
  }, [searchParams]);

  const selectGroup = (group: SettingsGroupSpec) => {
    const firstTab = group.subTabs[0].id;
    setActiveGroup(group.id);
    setActiveSubTab(firstTab);
    navigate(`/settings?tab=${firstTab}`, { replace: true });
  };

  const selectSubTab = (subTabId: string) => {
    const mapped = TAB_ROUTE_MAP[subTabId];
    if (mapped) {
      setActiveGroup(mapped.group);
    }
    setActiveSubTab(subTabId);
    navigate(`/settings?tab=${subTabId}`, { replace: true });
  };

  // Archived goals & attention items
  const [archivedGoals, setArchivedGoals] = useState<ArchivedGoalEntry[]>(() =>
    getArchivedGoals(user?.id)
  );
  const [archivedAttention, setArchivedAttention] = useState<ArchivedAttentionEntry[]>(() =>
    getArchivedAttentionItems(user?.id)
  );

  useEffect(() => {
    setArchivedGoals(getArchivedGoals(user?.id));
    setArchivedAttention(getArchivedAttentionItems(user?.id));
    const onArchiveUpdated = () => setArchivedGoals(getArchivedGoals(user?.id));
    const onAttentionArchiveUpdated = () =>
      setArchivedAttention(getArchivedAttentionItems(user?.id));
    window.addEventListener(GOALS_ARCHIVE_EVENT, onArchiveUpdated);
    window.addEventListener(ATTENTION_ARCHIVE_EVENT, onAttentionArchiveUpdated);
    return () => {
      window.removeEventListener(GOALS_ARCHIVE_EVENT, onArchiveUpdated);
      window.removeEventListener(ATTENTION_ARCHIVE_EVENT, onAttentionArchiveUpdated);
    };
  }, [user?.id]);

  // General & Knowledge state
  const [fullName, setFullName] = useState(profile.fullName || '');
  const [preferredName, setPreferredName] = useState(profile.preferredName || '');
  const [background, setBackground] = useState(profile.background || '');
  const [systemPrompt, setSystemPrompt] = useState(profile.systemInstructions || '');
  const [linkedinUrl, setLinkedinUrl] = useState(profile.linkedinUrl || '');
  const [githubUrl, setGithubUrl] = useState(profile.socialProfiles?.github || '');
  const [savingGeneral, setSavingGeneral] = useState(false);
  const [savedGeneralToast, setSavedGeneralToast] = useState(false);
  const [generalSaveError, setGeneralSaveError] = useState<string | null>(null);
  const [cvParsing, setCvParsing] = useState(false);
  const [cvUploadError, setCvUploadError] = useState<string | null>(null);
  const [cvSaveFailed, setCvSaveFailed] = useState(false);
  const [language, setLanguage] = useState('English');

  useEffect(() => {
    setFullName(profile.fullName || '');
    setPreferredName(profile.preferredName || '');
    setBackground(profile.background || '');
    setSystemPrompt(profile.systemInstructions || '');
    setLinkedinUrl(profile.linkedinUrl || '');
    setGithubUrl(profile.socialProfiles?.github || '');
  }, [
    profile.fullName,
    profile.preferredName,
    profile.background,
    profile.systemInstructions,
    profile.linkedinUrl,
    profile.socialProfiles?.github,
  ]);

  // Privacy state
  const [locationTracking, setLocationTracking] = useState(false);
  const [dataTraining, setDataTraining] = useState(true);
  const [analyticsConsent, setAnalyticsConsent] = useState(() => analytics.hasConsent());
  const [mem0Enabled, setMem0Enabled] = useState(false);
  const [mem0ServerEnabled, setMem0ServerEnabled] = useState(false);
  const [mem0Busy, setMem0Busy] = useState(false);
  const [mem0Message, setMem0Message] = useState<string | null>(null);

  useEffect(() => {
    return analytics.onConsentChange((state) => {
      setAnalyticsConsent(state === 'granted');
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const token = await getValidAccessToken();
        if (!token) return;
        const res = await fetch('/api/memory/settings', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const payload = await res.json();
        if (cancelled) return;
        setMem0Enabled(payload.mem0Enabled === true);
        setMem0ServerEnabled(payload.serverEnabled === true);
      } catch {
        // Setting stays off when the API is unavailable.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const saveMem0Enabled = async (checked: boolean) => {
    setMem0Busy(true);
    setMem0Message(null);
    try {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Sign in to change the Mem0 setting.');
      const res = await fetch('/api/memory/settings', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ mem0Enabled: checked }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error || 'Could not save the Mem0 setting.');
      setMem0Enabled(payload.mem0Enabled === true);
      setMem0ServerEnabled(payload.serverEnabled === true);
    } catch (err) {
      setMem0Message(err instanceof Error ? err.message : 'Could not save the Mem0 setting.');
    } finally {
      setMem0Busy(false);
    }
  };

  const purgeMem0 = async () => {
    setMem0Busy(true);
    setMem0Message(null);
    try {
      const token = await getValidAccessToken();
      if (!token) throw new Error('Sign in to purge Mem0 data.');
      const res = await fetch('/api/memory/purge', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ confirm: true, disable: true }),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error || 'Could not purge Mem0 data.');
      setMem0Enabled(false);
      setMem0Message(`Purged ${payload.deleted ?? 0} Mem0 ${payload.deleted === 1 ? 'memory' : 'memories'}. Supabase records were not changed.`);
    } catch (err) {
      setMem0Message(err instanceof Error ? err.message : 'Could not purge Mem0 data.');
    } finally {
      setMem0Busy(false);
    }
  };

  // Capabilities state
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [toolAccess, setToolAccess] = useState('needed');
  const [webSearch, setWebSearch] = useState(false);
  const [sandboxArtifacts, setSandboxArtifacts] = useState(true);
  const [aiArtifacts, setAiArtifacts] = useState(false);
  const [inlineViz, setInlineViz] = useState(true);
  const [codeExec, setCodeExec] = useState(false);
  const [networkEgress, setNetworkEgress] = useState(false);

  // Account state
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  const currentGroup =
    SETTINGS_CATEGORIES.find((g) => g.id === activeGroup) || SETTINGS_CATEGORIES[0];

  const THEMES: Array<{
    id: 'warm' | 'forest' | 'clay' | 'system';
    label: string;
    description: string;
    swatches: string[];
  }> = [
    {
      id: 'warm',
      label: 'Warm Editorial',
      description: 'Default. Warm paper & CLNCH blue.',
      swatches: ['#F7F6F0', '#E5F3FC', '#0066D6'],
    },
    {
      id: 'forest',
      label: 'Forest',
      description: 'Deep greens and sage.',
      swatches: ['#d3d6d1', '#bcd1ca', '#0a1611'],
    },
    {
      id: 'clay',
      label: 'Clay',
      description: 'Warm terracotta & earth.',
      swatches: ['#c3b6a9', '#655b4d', '#d4b096'],
    },
    {
      id: 'system',
      label: 'System',
      description: 'Follows your OS setting.',
      swatches: ['#f0f0f0', '#888888', '#1a1a1a'],
    },
  ];

  const handleSaveGeneral = async () => {
    setSavingGeneral(true);
    setGeneralSaveError(null);
    setSavedGeneralToast(false);
    clearSaveError();
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    const saveRes = await saveProfile({
      profilePatch: {
        fullName: fullName.trim(),
        firstName: parts[0] || profile.firstName,
        lastName: parts.slice(1).join(' ') || profile.lastName,
        preferredName: preferredName.trim(),
        background: background.trim(),
        systemInstructions: systemPrompt.trim(),
        linkedinUrl: linkedinUrl.trim(),
        socialProfiles: {
          ...profile.socialProfiles,
          github: githubUrl.trim(),
        },
      },
    });
    setSavingGeneral(false);
    if (!saveRes.ok) {
      setGeneralSaveError(
        saveRes.error || 'Could not save your profile changes. Please try again.'
      );
      return;
    }
    setSavedGeneralToast(true);
    window.setTimeout(() => setSavedGeneralToast(false), 2200);
  };

  const handleSettingsCvUpload = async (file: File) => {
    setCvUploadError(null);
    setCvSaveFailed(false);
    if (file.size > 10 * 1024 * 1024) {
      setCvUploadError('File exceeds 10 MB limit.');
      return;
    }
    setCvParsing(true);
    try {
      const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
      const body: Record<string, string> = {
        fileName: file.name,
        mimeType: isPdf ? 'application/pdf' : 'text/plain',
      };
      if (isPdf) {
        body.dataBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => {
            const res = String(reader.result || '');
            const idx = res.indexOf(',');
            resolve(idx >= 0 ? res.slice(idx + 1) : res);
          };
          reader.onerror = () => reject(new Error('Failed to read file'));
          reader.readAsDataURL(file);
        });
      } else {
        body.textContent = await file.text();
      }
      const token = await getValidAccessToken();
      if (!token) throw new Error('Please sign in again to upload and parse your resume.');
      const res = await fetch('/api/profile/parse-cv', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      const payload = await res.json();
      if (!res.ok) throw new Error(payload?.error || 'Could not parse CV');
      const parsed = payload.data || payload.parsed || {};
      const cvPatch = {
        fullName: parsed.fullName || fullName,
        firstName: parsed.firstName || profile.firstName,
        lastName: parsed.lastName || profile.lastName,
        background: parsed.background || background,
        linkedinUrl: parsed.linkedinUrl || linkedinUrl,
        socialProfiles: {
          ...profile.socialProfiles,
          ...(parsed.socialProfiles || {}),
        },
        experiences: Array.isArray(parsed.experiences)
          ? parsed.experiences.map((exp: any, i: number) => ({
              id: `exp-${Date.now()}-${i}`,
              title: String(exp.title || ''),
              organization: String(exp.organization || ''),
              startDate: String(exp.startDate || ''),
              endDate: String(exp.endDate || ''),
              description: String(exp.description || ''),
            }))
          : profile.experiences,
        educations: Array.isArray(parsed.educations)
          ? parsed.educations.map((edu: any, i: number) => ({
              id: `edu-${Date.now()}-${i}`,
              degree: String(edu.degree || ''),
              institution: String(edu.institution || ''),
              startDate: String(edu.startDate || ''),
              endDate: String(edu.endDate || ''),
              description: String(edu.description || ''),
            }))
          : profile.educations,
        cvFileName: file.name,
        cvUploadedAt: new Date().toISOString(),
      };

      // Retain parsed draft locally even if Supabase write fails
      updateProfile(cvPatch);

      const cvSaveRes = await saveProfile({ profilePatch: cvPatch });
      if (!cvSaveRes.ok) {
        setCvSaveFailed(true);
        setCvUploadError(
          cvSaveRes.error ||
            'Resume parsed and kept locally, but database saving failed. Retry save without re-uploading.'
        );
      } else {
        setCvSaveFailed(false);
        setSavedGeneralToast(true);
        window.setTimeout(() => setSavedGeneralToast(false), 2200);
      }
    } catch (err) {
      setCvSaveFailed(false);
      setCvUploadError(err instanceof Error ? err.message : 'Failed to parse resume');
    } finally {
      setCvParsing(false);
    }
  };

  const handleRetryCvSave = async () => {
    setSavingGeneral(true);
    setCvUploadError(null);
    const res = await saveProfile({ profile });
    setSavingGeneral(false);
    if (!res.ok) {
      setCvSaveFailed(true);
      setCvUploadError(res.error || 'Could not save parsed resume details. Please retry.');
    } else {
      setCvSaveFailed(false);
      setSavedGeneralToast(true);
      window.setTimeout(() => setSavedGeneralToast(false), 2200);
    }
  };

  const isFullscreenContext = CONTEXT_FULLSCREEN_TABS.has(activeSubTab);

  return (
    <div className="flex flex-col md:flex-row h-full overflow-hidden">
      {/* Compact Left Category Rail (Desktop) */}
      <aside className="hidden md:flex md:flex-col w-[220px] flex-shrink-0 bg-card-white border-r border-card-border overflow-y-auto">
        <div className="px-3.5 py-5 space-y-4">
          <h1 className="text-base font-bold text-charcoal px-2">Settings</h1>
          <nav className="space-y-1" aria-label="Settings Categories">
            {SETTINGS_CATEGORIES.map((group) => {
              const Icon = group.icon;
              const isActive = activeGroup === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => selectGroup(group)}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors text-left ${
                    isActive
                      ? 'bg-cream-fill text-charcoal font-semibold'
                      : 'text-body hover:bg-cream-fill/60 hover:text-charcoal'
                  }`}
                >
                  <Icon
                    className={`w-4 h-4 flex-shrink-0 ${isActive ? 'text-primary' : 'text-slate'}`}
                  />
                  <span className="truncate flex-1">{group.label}</span>
                  {isActive && (
                    <ChevronRight className="w-3.5 h-3.5 text-primary/80 flex-shrink-0" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </aside>

      {/* Main Content Area with Nested Sub-tabs */}
      <div className="flex-1 min-w-0 flex flex-col h-full overflow-hidden bg-cream">
        {/* Top Nested Navigation Header */}
        <header className="bg-card-white border-b border-card-border px-4 sm:px-6 pt-3.5 pb-0 flex-shrink-0 space-y-2.5">
          {/* Mobile category switcher */}
          <div className="flex md:hidden items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {SETTINGS_CATEGORIES.map((group) => {
              const isActive = activeGroup === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => selectGroup(group)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${
                    isActive
                      ? 'bg-charcoal text-white'
                      : 'bg-cream text-slate hover:text-charcoal'
                  }`}
                >
                  {group.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-charcoal hidden md:block">
              {currentGroup.label}
            </h2>
          </div>

          {/* Nested Sub-tabs */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
            {currentGroup.subTabs.map((sub) => {
              const isSubActive = activeSubTab === sub.id;
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => selectSubTab(sub.id)}
                  className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors whitespace-nowrap ${
                    isSubActive
                      ? 'border-warm-accent text-charcoal'
                      : 'border-transparent text-slate hover:text-charcoal'
                  }`}
                >
                  {sub.label}
                </button>
              );
            })}
          </div>
        </header>

        {/* Active Sub-tab Content */}
        {isFullscreenContext ? (
          <div className="flex-1 min-h-0 overflow-hidden bg-cream">
            {activeSubTab === 'memory' && <MemoryPage />}
            {activeSubTab === 'memory-map' && <MemoryMapPage />}
            {activeSubTab === 'wiki' && <WikiPage />}
            {activeSubTab === 'reminders' && <RemindersPage />}
            {activeSubTab === 'about-you' && <AboutYouPage />}
            {activeSubTab === 'imports' && <ImportsPage />}
            {activeSubTab === 'wrap' && <WrapPage />}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto scrollbar-thin p-6 pb-24">
            <div className="max-w-3xl space-y-6">
              {/* ── GENERAL: PROFILE & KNOWLEDGE ── */}
              {activeSubTab === 'general' && (
                <>
                  <SectionCard title="Profile Configuration">
                    <div className="py-3 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs font-medium text-slate mb-1 block">Full Name</label>
                          <input
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            className="input-field"
                          />
                        </div>
                        <div>
                          <label className="text-xs font-medium text-slate mb-1 block">Preferred Name</label>
                          <input
                            value={preferredName}
                            onChange={(e) => setPreferredName(e.target.value)}
                            className="input-field"
                            placeholder="What should we call you?"
                          />
                        </div>
                      </div>
                      <div>
                        <label className="text-xs font-medium text-slate mb-1 block">
                          Work / Builder Background
                        </label>
                        <textarea
                          value={background}
                          onChange={(e) => setBackground(e.target.value)}
                          className="input-field resize-none"
                          rows={3}
                          placeholder="Describe your professional background, current role, and areas of focus..."
                        />
                      </div>
                    </div>
                  </SectionCard>

                  <SectionCard title="Instructions for CLNCH">
                    <div className="py-3">
                      <label className="text-xs font-medium text-slate mb-1.5 block">
                        System Prompt Instructions
                      </label>
                      <p className="text-xs text-slate/70 mb-2">
                        Persistent context your AI Coach remembers across workspace sessions.
                      </p>
                      <textarea
                        value={systemPrompt}
                        onChange={(e) => setSystemPrompt(e.target.value)}
                        className="input-field font-mono text-xs resize-none"
                        rows={4}
                        placeholder="e.g. Always draft responses in a confident, first-person voice. Lead with quantifiable outcomes."
                      />
                    </div>
                  </SectionCard>

                  <SectionCard title="Links & Resume">
                    <div className="py-3 space-y-3">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="text-xs font-medium text-slate mb-1 block">LinkedIn Profile</label>
                          <div className="relative">
                            <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate" />
                            <input
                              value={linkedinUrl}
                              onChange={(e) => setLinkedinUrl(e.target.value)}
                              className="input-field pl-8"
                              placeholder="linkedin.com/in/..."
                            />
                          </div>
                        </div>
                        <div>
                          <label className="text-xs font-medium text-slate mb-1 block">GitHub Profile</label>
                          <div className="relative">
                            <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate" />
                            <input
                              value={githubUrl}
                              onChange={(e) => setGithubUrl(e.target.value)}
                              className="input-field pl-8"
                              placeholder="github.com/..."
                            />
                          </div>
                        </div>
                      </div>

                      <label className="block border-2 border-dashed border-card-border rounded-xl p-5 text-center hover:border-burnt-orange/30 transition-colors cursor-pointer">
                        <input
                          type="file"
                          accept=".pdf,.txt,.md,application/pdf,text/plain"
                          className="hidden"
                          onChange={(e) => {
                            const file = e.target.files?.[0];
                            if (file) void handleSettingsCvUpload(file);
                            e.target.value = '';
                          }}
                        />
                        {cvParsing ? (
                          <Loader2 className="w-6 h-6 text-burnt-orange mx-auto mb-1.5 animate-spin" />
                        ) : (
                          <FileText className="w-7 h-7 text-slate/30 mx-auto mb-1.5" />
                        )}
                        <p className="text-xs text-slate font-medium">
                          {cvParsing
                            ? 'Reading your resume...'
                            : profile.cvFileName
                            ? `Current CV: ${profile.cvFileName} — click to replace`
                            : 'Drop your CV or resume here (PDF, up to 10 MB)'}
                        </p>
                      </label>
                      {cvUploadError && (
                        <div className="flex items-start justify-between gap-3 rounded-xl bg-red-50 border border-red-200 px-3 py-2 text-xs text-red-700">
                          <span>{cvUploadError}</span>
                          {cvSaveFailed && (
                            <button
                              type="button"
                              onClick={() => void handleRetryCvSave()}
                              disabled={savingGeneral}
                              className="font-semibold underline whitespace-nowrap hover:text-red-900"
                            >
                              Retry save
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </SectionCard>

                  {(generalSaveError || saveError) && (
                    <div className="flex items-start justify-between gap-3 px-4 py-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
                      <span>{generalSaveError || saveError}</span>
                      <button
                        type="button"
                        onClick={() => void handleSaveGeneral()}
                        disabled={savingGeneral}
                        className="font-semibold underline whitespace-nowrap hover:text-red-900"
                      >
                        Retry save
                      </button>
                    </div>
                  )}

                  <div className="flex items-center justify-end gap-3">
                    {savedGeneralToast && (
                      <span className="text-xs font-medium text-emerald-700 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" />
                        Saved
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleSaveGeneral()}
                      disabled={savingGeneral}
                      className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-semibold transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {savingGeneral ? 'Saving...' : 'Save profile changes'}
                    </button>
                  </div>
                </>
              )}

              {/* ── GENERAL: APPEARANCE ── */}
              {activeSubTab === 'appearance' && (
                <>
                  <SectionCard title="Appearance & Accent">
                    <div className="py-3 space-y-4">
                      <div>
                        <p className="text-xs font-semibold text-charcoal mb-1">Canvas & Theme</p>
                        <p className="text-xs text-slate mb-3">
                          Choose a quiet, warm palette for your workspace canvas.
                        </p>
                        <div className="grid grid-cols-2 gap-3">
                          {THEMES.map((t) => (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => setTheme(t.id)}
                              className={`relative p-3 rounded-xl border-2 text-left transition-all duration-200 ${
                                theme === t.id
                                  ? 'border-primary shadow-sm shadow-primary/15 bg-cream-fill/25'
                                  : 'border-card-border hover:border-sage-accent/60'
                              }`}
                            >
                              <div className="flex gap-1 mb-2">
                                {t.swatches.map((color, i) => (
                                  <div
                                    key={i}
                                    className="h-5 rounded-md flex-1 border border-black/5"
                                    style={{ backgroundColor: color }}
                                  />
                                ))}
                              </div>
                              <p className="text-xs font-semibold text-charcoal">{t.label}</p>
                              <p className="text-[10px] text-slate mt-0.5">{t.description}</p>
                              {theme === t.id && (
                                <div className="absolute top-2 right-2 w-4 h-4 rounded-full bg-primary flex items-center justify-center">
                                  <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />
                                </div>
                              )}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="pt-3 border-t border-card-border/60">
                        <p className="text-xs font-semibold text-charcoal mb-1">Accent Colour</p>
                        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 mt-2">
                          {ACCENT_OPTIONS.map((opt) => {
                            const isSelected = accent === opt.id;
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => setAccent(opt.id)}
                                className={`flex flex-col items-center gap-2 p-2.5 rounded-xl border transition-all text-center ${
                                  isSelected
                                    ? 'border-charcoal bg-cream-fill/60 ring-1 ring-charcoal/20'
                                    : 'border-card-border hover:bg-cream-fill/30'
                                }`}
                              >
                                <div
                                  className="w-7 h-7 rounded-full shadow-inner flex items-center justify-center"
                                  style={{ backgroundColor: opt.hex }}
                                >
                                  {isSelected && (
                                    <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />
                                  )}
                                </div>
                                <span className="text-[11px] font-medium text-charcoal leading-tight">
                                  {opt.label}
                                </span>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  </SectionCard>

                  <SectionCard title="Language">
                    <div className="py-3">
                      <select
                        value={language}
                        onChange={(e) => setLanguage(e.target.value)}
                        className="input-field"
                      >
                        {[
                          'English',
                          'French',
                          'Spanish',
                          'Portuguese',
                          'Arabic',
                          'Swahili',
                          'Hausa',
                          'Yoruba',
                        ].map((l) => (
                          <option key={l}>{l}</option>
                        ))}
                      </select>
                    </div>
                  </SectionCard>
                </>
              )}

              {/* ── GENERAL: GOALS ARCHIVE ── */}
              {activeSubTab === 'goals' && (
                <>
                  <SectionCard title="Archived Goals">
                    {archivedGoals.length === 0 ? (
                      <div className="py-5 text-center">
                        <Target className="w-7 h-7 text-slate/30 mx-auto mb-2" />
                        <p className="text-sm text-slate">No archived goals</p>
                        <p className="text-xs text-slate/65 mt-1">
                          Goals you archive from Today&apos;s context move here so you can restore them anytime.
                        </p>
                      </div>
                    ) : (
                      archivedGoals.map((goal) => (
                        <div key={goal.id} className="py-3 flex items-center justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-charcoal truncate">{goal.title}</p>
                            <p className="text-xs text-slate mt-0.5 truncate">
                              {goal.subtitle ? `${goal.subtitle} · ` : ''}
                              Archived{' '}
                              {new Date(goal.archivedAt).toLocaleDateString([], {
                                month: 'short',
                                day: 'numeric',
                              })}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setArchivedGoals(restoreArchivedGoal(user?.id, goal.id))}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-card-border text-xs font-medium text-charcoal hover:border-burnt-orange/40 hover:text-burnt-orange transition-colors flex-shrink-0"
                          >
                            <ArchiveRestore className="w-3.5 h-3.5" />
                            <span>Restore</span>
                          </button>
                        </div>
                      ))
                    )}
                  </SectionCard>

                  <SectionCard title="Archived Keep Going Items">
                    {archivedAttention.length === 0 ? (
                      <div className="py-5 text-center">
                        <p className="text-sm text-slate">No archived context items</p>
                      </div>
                    ) : (
                      archivedAttention.map((item) => (
                        <div key={item.id} className="py-3 flex items-center justify-between gap-4">
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-medium text-charcoal truncate">{item.title}</p>
                            <p className="text-xs text-slate mt-0.5 truncate">
                              {item.subtitle ? `${item.subtitle} · ` : ''}
                              Archived{' '}
                              {new Date(item.archivedAt).toLocaleDateString([], {
                                month: 'short',
                                day: 'numeric',
                              })}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              setArchivedAttention(restoreArchivedAttentionItem(user?.id, item.id))
                            }
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-card-border text-xs font-medium text-charcoal hover:border-burnt-orange/40 hover:text-burnt-orange transition-colors flex-shrink-0"
                          >
                            <ArchiveRestore className="w-3.5 h-3.5" />
                            <span>Restore</span>
                          </button>
                        </div>
                      ))
                    )}
                  </SectionCard>
                </>
              )}

              {/* ── TOOLS & AI ── */}
              {activeSubTab === 'connectors' && (
                <ConnectorsManager
                  initialOpenCustom={searchParams.get('tab') === 'custom-connectors'}
                />
              )}
              {activeSubTab === 'ai-providers' && <AiProvidersManager />}

              {/* ── PRIVACY & SAFETY ── */}
              {activeSubTab === 'privacy' && (
                <>
                  <SectionCard title="Data Tracking Controls">
                    <SettingRow
                      label="Product Analytics & Session Telemetry"
                      description="Allow privacy-masked PostHog analytics to improve CLNCH reliability (inputs remain masked)"
                      checked={analyticsConsent}
                      onChange={(checked) => {
                        setAnalyticsConsent(checked);
                        if (checked) {
                          analytics.grantConsent();
                        } else {
                          analytics.denyConsent();
                        }
                      }}
                    />
                    <SettingRow
                      label="Location Metadata Tracking"
                      description="Enables geo-targeted event data processing"
                      checked={locationTracking}
                      onChange={setLocationTracking}
                    />
                    <SettingRow
                      label="Help Improve CLNCH Model Processing"
                      description="Toggles data training logging metrics"
                      checked={dataTraining}
                      onChange={setDataTraining}
                    />
                  </SectionCard>

                  <SectionCard title="Optional Mem0 retrieval">
                    <SettingRow
                      label="Mem0 extraction and retrieval"
                      description={
                        mem0ServerEnabled
                          ? 'Off by default. When on, CLNCH writes to Mem0 only after you confirm a save, and labels recalled lines with their Supabase ids. Supabase stays the source of truth.'
                          : 'The server memory layer is off (MEMORY_LAYER=off). This switch stores your preference only.'
                      }
                      checked={mem0Enabled}
                      disabled={mem0Busy}
                      onChange={saveMem0Enabled}
                    />
                    <SettingRow
                      label="Purge my Mem0 data"
                      description="Deletes this account's Mem0 memories and turns the setting off. Confirmed Supabase items stay in place."
                      action={
                        <button
                          type="button"
                          disabled={mem0Busy}
                          onClick={purgeMem0}
                          className="text-xs font-medium text-burnt-orange hover:underline flex items-center gap-1 disabled:opacity-40"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Purge
                        </button>
                      }
                    />
                    {mem0Message && (
                      <p className="py-3 text-xs text-slate">{mem0Message}</p>
                    )}
                  </SectionCard>

                  <SectionCard title="Data Management">
                    <SettingRow
                      label="Export Full User Data Ledger"
                      action={
                        <button
                          type="button"
                          className="text-xs font-medium text-burnt-orange hover:underline flex items-center gap-1"
                        >
                          <Download className="w-3.5 h-3.5" />
                          Export
                        </button>
                      }
                    />
                    <SettingRow
                      label="Edit/Clear Core Memory Vector Ledger"
                      action={
                        <button
                          type="button"
                          onClick={() => selectSubTab('memory')}
                          className="text-xs font-medium text-slate hover:text-burnt-orange flex items-center gap-1 transition-colors"
                        >
                          <Brain className="w-3.5 h-3.5" />
                          Open Memory
                        </button>
                      }
                    />
                  </SectionCard>
                </>
              )}

              {activeSubTab === 'capabilities' && (
                <>
                  <SectionCard title="Memory & Tool Access">
                    <SettingRow
                      label="Memory"
                      description="Generate active memory logs from chat history"
                      checked={memoryEnabled}
                      onChange={setMemoryEnabled}
                    />
                    <div className="py-3">
                      <label className="text-xs font-medium text-slate mb-1.5 block">
                        Tool Access Pipeline
                      </label>
                      <select
                        value={toolAccess}
                        onChange={(e) => setToolAccess(e.target.value)}
                        className="input-field"
                      >
                        <option value="needed">Load when explicitly needed</option>
                        <option value="always">Always run in background</option>
                        <option value="never">Never activate</option>
                      </select>
                    </div>
                  </SectionCard>

                  <SectionCard title="Data & Rendering">
                    <SettingRow
                      label="Live Connector Web Search Sync"
                      description="Toggles real-time background search engine loops"
                      checked={webSearch}
                      onChange={setWebSearch}
                    />
                    <SettingRow
                      label="Enable Sandbox Artifact Panels"
                      checked={sandboxArtifacts}
                      onChange={setSandboxArtifacts}
                    />
                    <SettingRow
                      label="AI-Powered Live Interactive Artifact Mockups"
                      checked={aiArtifacts}
                      onChange={setAiArtifacts}
                    />
                    <SettingRow
                      label="Inline UI Visualizations"
                      description="Control layout charting renders"
                      checked={inlineViz}
                      onChange={setInlineViz}
                    />
                  </SectionCard>

                  <SectionCard title="Code Execution Sandbox">
                    <SettingRow
                      label="Allow Sandbox Script Compilation"
                      description="Enable temporary file output processing"
                      checked={codeExec}
                      onChange={setCodeExec}
                    />
                    <div
                      className={`pl-4 border-l-2 ${
                        codeExec ? 'border-burnt-orange/30' : 'border-card-border'
                      }`}
                    >
                      <SettingRow
                        label="Allow Network Egress Transmission"
                        description="Permit active code scripts to request external server resources"
                        checked={networkEgress}
                        onChange={setNetworkEgress}
                        disabled={!codeExec}
                      />
                    </div>
                  </SectionCard>
                </>
              )}

              {activeSubTab === 'monitoring' && (
                <>
                  <SectionCard title="Web Change Detection">
                    <SettingRow
                      label="Enable opportunity monitoring"
                      description="Detect when content changes on tracked websites and get notified via Firecrawl monitors"
                      checked={enabled}
                      onChange={setEnabled}
                    />
                  </SectionCard>

                  {enabled && (
                    <SectionCard title="Monitored websites">
                      {monitors.length === 0 ? (
                        <div className="py-6 text-center">
                          <Bell className="w-8 h-8 text-slate/30 mx-auto mb-2" />
                          <p className="text-sm text-slate">No monitors yet</p>
                          <p className="text-xs text-slate/60 mt-1">
                            Track opportunities on Discover to monitor openings and deadline changes.
                          </p>
                        </div>
                      ) : (
                        monitors.map((m) => (
                          <div key={m.id} className="py-3 flex items-start justify-between gap-4">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm font-medium text-charcoal">{m.name}</p>
                              <p className="text-xs text-slate truncate">{m.url}</p>
                              <p className="text-xs text-slate/70 mt-1 italic">&ldquo;{m.goal}&rdquo;</p>
                              {m.changeSummary && (
                                <p className="text-xs text-amber-700 mt-1 font-medium">
                                  {m.changeSummary}
                                </p>
                              )}
                              <p className="text-[10px] text-slate/50 mt-1 uppercase tracking-wide">
                                {m.status === 'changed'
                                  ? 'Change detected'
                                  : `Watching · ${m.lastCheckedAt}`}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => removeMonitor(m.id)}
                              className="p-1.5 text-slate hover:text-red-500 transition-colors flex-shrink-0"
                              title="Remove monitor"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))
                      )}
                    </SectionCard>
                  )}
                </>
              )}

              {/* ── ACCOUNT & BILLING ── */}
              {activeSubTab === 'account' && (
                <>
                  <SectionCard title="Primary Identifier">
                    <div className="py-3">
                      <input
                        disabled
                        value={user?.email || 'Not signed in'}
                        className="input-field bg-cream-fill text-slate cursor-not-allowed"
                      />
                    </div>
                  </SectionCard>

                  <SectionCard title="Current Session">
                    <div className="py-3 flex items-center justify-between gap-4">
                      <div>
                        <p className="text-sm font-medium text-charcoal">This Browser Session</p>
                        <p className="text-xs text-slate">
                          Signed in as {user?.email || 'Workspace user'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => signOut()}
                        className="text-xs font-semibold text-red-600 hover:underline flex-shrink-0"
                      >
                        Sign out
                      </button>
                    </div>
                  </SectionCard>

                  <div className="bg-red-50 border border-red-100 rounded-xl p-4">
                    <p className="text-sm font-semibold text-red-700 mb-1">Danger Zone</p>
                    <p className="text-xs text-red-600/80 mb-3">
                      This action is permanent and cannot be undone.
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowDeleteModal(true)}
                      className="flex items-center gap-2 text-xs font-semibold text-red-600 hover:text-red-700 transition-colors"
                    >
                      <AlertTriangle className="w-3.5 h-3.5" />
                      Permanent Account Deletion
                    </button>
                  </div>
                </>
              )}

              {activeSubTab === 'billing' && (
                <>
                  {searchParams.get('tab') === 'billing' && (
                    <div className="flex items-start gap-3 p-4 rounded-xl bg-burnt-orange/10 border border-burnt-orange/30">
                      <Zap className="w-5 h-5 text-burnt-orange flex-shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-semibold text-charcoal">
                          Unlock the full CLNCH experience
                        </p>
                        <p className="text-xs text-slate mt-0.5">
                          Upgrade your tier for unlimited captures, voice profiling, and priority AI coaching.
                        </p>
                      </div>
                    </div>
                  )}

                  <div className="bg-card-white border border-card-border rounded-xl p-5">
                    <p className="text-xs font-bold uppercase tracking-wider text-burnt-orange mb-1">
                      Pro Edition
                    </p>
                    <h3 className="text-sm font-bold text-charcoal mb-3">Current Plan Features</h3>
                    <ul className="space-y-1.5">
                      {[
                        'Unlimited Firecrawl URL Parsing',
                        'Continuous Cross-Device Sync',
                        'Native Voice Analysis Model Access',
                        'Priority AI Coach Response Queue',
                        'Advanced Pipeline Analytics',
                      ].map((feature) => (
                        <li key={feature} className="flex items-center gap-2 text-xs text-charcoal">
                          <span className="w-1.5 h-1.5 rounded-full bg-burnt-orange flex-shrink-0" />
                          {feature}
                        </li>
                      ))}
                    </ul>
                  </div>

                  <button
                    type="button"
                    className="w-full py-3 px-4 bg-primary hover:bg-primary-hover text-white font-semibold rounded-xl transition-colors text-sm cursor-pointer"
                  >
                    Upgrade Subscription Tier / Manage Workspace Seats
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Delete confirmation modal */}
      {showDeleteModal && (
        <div className="fixed inset-0 bg-charcoal/50 flex items-center justify-center z-[100] animate-fade-in">
          <div className="bg-card-white border border-card-border rounded-2xl p-6 shadow-2xl max-w-sm w-full mx-4">
            <div className="w-12 h-12 bg-red-100 rounded-xl flex items-center justify-center mb-4">
              <AlertTriangle className="w-6 h-6 text-red-600" />
            </div>
            <h3 className="text-base font-bold text-charcoal mb-2">Delete Account Permanently</h3>
            <p className="text-sm text-slate mb-5 leading-relaxed">
              This will permanently delete all your opportunities, sessions, voice profiles, and data. This action cannot be undone.
            </p>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="flex-1 py-2.5 border border-card-border rounded-lg text-sm font-medium text-charcoal hover:bg-cream-fill transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => setShowDeleteModal(false)}
                className="flex-1 py-2.5 bg-red-600 text-white rounded-lg text-sm font-semibold hover:bg-red-700 transition-colors"
              >
                Delete Account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
