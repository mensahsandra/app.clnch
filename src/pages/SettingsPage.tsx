import { useState, useRef, useEffect } from 'react';
import { useSearchParams, useNavigate } from 'react-router-dom';
import {
  User,
  CreditCard,
  Shield,
  Zap,
  Link2,
  Settings,
  ChevronRight,
  Eye,
  EyeOff,
  AlertTriangle,
  Download,
  Brain,
  Globe,
  Mail,
  Calendar,
  Key,
  Trash2,
  Bell,
  Check,
  FileText,
  Link as LinkIcon,
  RotateCcw,
  Flag,
  Share2,
  BookOpen,
  UserCheck,
  UploadCloud,
  Layers,
  Target,
  ArchiveRestore,
} from 'lucide-react';
import { useMonitoring } from '../context/MonitoringContext';
import { useTheme, ACCENT_OPTIONS } from '../context/ThemeContext';
import { useOnboarding } from '../context/OnboardingContext';
import { useAuth } from '../context/AuthContext';
import { analytics } from '../services/analytics';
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
import ExtensionsPage from './ExtensionsPage';
import ConnectorsManager from '../components/ConnectorsManager';

const PERSONAL_CONTEXT_TABS = [
  'memory',
  'memory-map',
  'wiki',
  'reminders',
  'about-you',
  'imports',
  'wrap',
  'extensions',
] as const;

type PersonalContextTab = typeof PERSONAL_CONTEXT_TABS[number];

const SETTINGS_GROUPS = [
  {
    groupName: 'PERSONAL CONTEXT & MEMORY',
    items: [
      { id: 'memory', label: 'Memory', icon: Brain },
      { id: 'memory-map', label: 'Memory Map', icon: Share2 },
      { id: 'wiki', label: 'Wiki', icon: BookOpen },
      { id: 'reminders', label: 'Reminders', icon: Bell },
      { id: 'about-you', label: 'About You', icon: UserCheck },
      { id: 'imports', label: 'Import & Uploads', icon: UploadCloud },
    ],
  },
  {
    groupName: 'WORKSPACE TOOLS',
    items: [
      { id: 'wrap', label: 'Wrap & Recap', icon: Layers },
      { id: 'extensions', label: 'Get Extensions', icon: Download },
    ],
  },
  {
    groupName: 'PREFERENCES & SYSTEM',
    items: [
      { id: 'general', label: 'General', icon: Settings },
      { id: 'goals', label: 'Goals & Archive', icon: Target },
      { id: 'knowledge', label: 'Knowledge', icon: FileText },
      { id: 'account', label: 'Account', icon: User },
      { id: 'privacy', label: 'Privacy', icon: Shield },
      { id: 'billing', label: 'Billing', icon: CreditCard },
      { id: 'capabilities', label: 'Capabilities', icon: Zap },
      { id: 'monitoring', label: 'Monitoring', icon: Globe },
      { id: 'connectors', label: 'Connectors', icon: Link2 },
      { id: 'onboarding', label: 'Onboarding', icon: Flag },
    ],
  },
];

const PREFERENCE_SECTIONS = SETTINGS_GROUPS[2].items;
const SECTIONS = [
  ...SETTINGS_GROUPS[0].items,
  ...SETTINGS_GROUPS[1].items,
  ...SETTINGS_GROUPS[2].items,
];

function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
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
      {action ?? (
        checked !== undefined && onChange && (
          <Toggle checked={checked} onChange={disabled ? () => {} : onChange} />
        )
      )}
    </div>
  );
}

function SectionCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="bg-card-white border border-card-border rounded-xl overflow-hidden mb-4">
      <div className="px-5 py-3 border-b border-card-border bg-cream/40">
        <h2 className="text-sm font-semibold text-charcoal">{title}</h2>
      </div>
      <div className="px-5 divide-y divide-card-border/60">{children}</div>
    </div>
  );
}

export default function SettingsPage() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const [activeSection, setActiveSection] = useState('general');
  const sectionRefs = useRef<Record<string, HTMLElement | null>>({});
  const { enabled, setEnabled, monitors, removeMonitor } = useMonitoring();
  const { profile, resetOnboarding } = useOnboarding();
  const { user } = useAuth();
  const [archivedGoals, setArchivedGoals] = useState<ArchivedGoalEntry[]>(() =>
    getArchivedGoals(user?.id)
  );
  const [archivedAttention, setArchivedAttention] = useState<ArchivedAttentionEntry[]>(() =>
    getArchivedAttentionItems(user?.id)
  );

  // General state
  const [fullName, setFullName] = useState(profile.fullName || '');
  const [preferredName, setPreferredName] = useState(profile.preferredName || '');
  const [background, setBackground] = useState(profile.background || '');
  const [systemPrompt, setSystemPrompt] = useState('');
  const { theme, setTheme, accent, setAccent } = useTheme();
  const [language, setLanguage] = useState('English');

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

  // Synchronize activeSection with ?tab= query parameter
  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab && SECTIONS.some((s) => s.id === tab)) {
      setActiveSection(tab);
      if (!PERSONAL_CONTEXT_TABS.includes(tab as any)) {
        setTimeout(() => {
          sectionRefs.current[tab]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }, 100);
      }
    }
  }, [searchParams]);

  // Privacy state
  const [locationTracking, setLocationTracking] = useState(false);
  const [dataTraining, setDataTraining] = useState(true);
  const [analyticsConsent, setAnalyticsConsent] = useState(() => analytics.hasConsent());

  useEffect(() => {
    return analytics.onConsentChange((state) => {
      setAnalyticsConsent(state === 'granted');
    });
  }, []);

  // Capabilities state
  const [memoryEnabled, setMemoryEnabled] = useState(true);
  const [toolAccess, setToolAccess] = useState('needed');
  const [webSearch, setWebSearch] = useState(false);
  const [sandboxArtifacts, setSandboxArtifacts] = useState(true);
  const [aiArtifacts, setAiArtifacts] = useState(false);
  const [inlineViz, setInlineViz] = useState(true);
  const [codeExec, setCodeExec] = useState(false);
  const [networkEgress, setNetworkEgress] = useState(false);

  // Connectors / AI provider state
  const [useCustomKey, setUseCustomKey] = useState(false);
  const [apiProvider, setApiProvider] = useState('Anthropic');
  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiModel, setApiModel] = useState('claude-3-5-sonnet-20241022');

  // Account state
  const [showDeleteModal, setShowDeleteModal] = useState(false);

  const handleSelectTab = (id: string) => {
    setActiveSection(id);
    navigate(`/settings?tab=${id}`, { replace: true });
    if (!PERSONAL_CONTEXT_TABS.includes(id as any)) {
      setTimeout(() => {
        sectionRefs.current[id]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 50);
    }
  };

  const scrollTo = (id: string) => {
    handleSelectTab(id);
  };

  const isPersonalContext = PERSONAL_CONTEXT_TABS.includes(activeSection as any);

  const modelOptions: Record<string, string[]> = {
    Anthropic: ['claude-3-5-sonnet-20241022', 'claude-3-opus-20240229', 'claude-3-haiku-20240307'],
    OpenAI: ['gpt-4o', 'gpt-4o-mini', 'gpt-4-turbo'],
    OpenRouter: ['meta-llama/llama-3-70b-instruct', 'mistralai/mixtral-8x7b', 'google/gemini-pro'],
  };

  // Theme definitions for the visual picker
  const THEMES: Array<{
    id: 'warm' | 'forest' | 'clay' | 'system';
    label: string;
    description: string;
    swatches: string[];
  }> = [
    {
      id: 'warm',
      label: 'Warm Cream',
      description: 'Default. Soft warm tones.',
      swatches: ['#FDFBF7', '#F5F2ED', '#EBE8E2'],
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

  const handleResetOnboarding = async () => {
    if (confirm('This will reset your onboarding and clear all tips. Are you sure?')) {
      await resetOnboarding();
      window.location.href = '/onboarding';
    }
  };

  return (
    <div className="flex h-full">
      {/* Left Sidebar */}
      <aside className="w-[250px] flex-shrink-0 bg-card-white border-r border-card-border overflow-y-auto">
        <div className="px-3.5 py-5">
          <h1 className="text-base font-bold text-charcoal mb-4 px-2">Settings</h1>
          <div className="space-y-4">
            {SETTINGS_GROUPS.map((group) => (
              <div key={group.groupName}>
                <p className="text-[10px] font-bold text-slate/60 tracking-wider mb-1.5 px-2.5 uppercase">
                  {group.groupName}
                </p>
                <nav className="space-y-0.5">
                  {group.items.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      onClick={() => handleSelectTab(id)}
                      className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-all text-left ${
                        activeSection === id
                          ? 'bg-cream-fill text-burnt-orange font-semibold shadow-xs'
                          : 'text-slate hover:bg-cream-fill/60 hover:text-charcoal'
                      }`}
                    >
                      <Icon className="w-4 h-4 flex-shrink-0" />
                      <span className="truncate flex-1">{label}</span>
                      {activeSection === id && (
                        <ChevronRight className="w-3.5 h-3.5 ml-auto text-burnt-orange/70 flex-shrink-0" />
                      )}
                    </button>
                  ))}
                </nav>
              </div>
            ))}
          </div>
        </div>
      </aside>

      {/* Right Canvas: either Personal Context sub-workspace or Preferences Canvas */}
      {isPersonalContext ? (
        <div className="flex-1 h-full min-w-0 overflow-hidden bg-cream">
          {activeSection === 'memory' && <MemoryPage />}
          {activeSection === 'memory-map' && <MemoryMapPage />}
          {activeSection === 'wiki' && <WikiPage />}
          {activeSection === 'reminders' && <RemindersPage />}
          {activeSection === 'about-you' && <AboutYouPage />}
          {activeSection === 'imports' && <ImportsPage />}
          {activeSection === 'wrap' && <WrapPage />}
          {activeSection === 'extensions' && <ExtensionsPage />}
        </div>
      ) : (
        <div
          className="flex-1 overflow-y-auto scrollbar-thin p-6"
          onScroll={(e) => {
            const el = e.currentTarget;
            for (const item of PREFERENCE_SECTIONS) {
              const ref = sectionRefs.current[item.id];
              if (ref && ref.offsetTop - el.scrollTop < 200) {
                setActiveSection(item.id);
              }
            }
          }}
        >
        {/* ── GENERAL ── */}
        <section ref={(el) => { sectionRefs.current['general'] = el; }} className="mb-8">
          <h2 className="text-lg font-bold text-charcoal mb-4">General</h2>

          <SectionCard title="Profile Configuration">
            <div className="py-3 space-y-3">
              <div>
                <label className="text-xs font-medium text-slate mb-1 block">Full Name</label>
                <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="input-field" />
              </div>
              <div>
                <label className="text-xs font-medium text-slate mb-1 block">Preferred Name</label>
                <input value={preferredName} onChange={(e) => setPreferredName(e.target.value)} className="input-field" placeholder="What should we call you?" />
              </div>
              <div>
                <label className="text-xs font-medium text-slate mb-1 block">Work / Builder Background</label>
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
              <label className="text-xs font-medium text-slate mb-1.5 block">System Prompt Instructions</label>
              <p className="text-xs text-slate/70 mb-2">Provide persistent profile context that your AI Coach will remember across all workspace sessions.</p>
              <textarea
                value={systemPrompt}
                onChange={(e) => setSystemPrompt(e.target.value)}
                className="input-field font-mono text-xs resize-none"
                rows={5}
                placeholder="e.g. Always draft responses in a confident, first-person voice. Lead with quantifiable outcomes. Avoid jargon. My field is sustainable AI research..."
              />
            </div>
          </SectionCard>

          <SectionCard title="Appearance & Accent">
            <div className="py-3 space-y-4">
              <div>
                <p className="text-xs font-semibold text-charcoal mb-1">Canvas & Theme</p>
                <p className="text-xs text-slate mb-3">Choose a quiet, warm palette for your workspace canvas.</p>
                <div className="grid grid-cols-2 gap-3">
                  {THEMES.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => setTheme(t.id)}
                      className={`relative p-3 rounded-xl border-2 text-left transition-all duration-200 ${
                        theme === t.id
                          ? 'border-burnt-orange shadow-sm shadow-burnt-orange/20'
                          : 'border-card-border hover:border-card-border/80 hover:shadow-sm'
                      }`}
                    >
                      {/* Swatch row */}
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
                        <div className="absolute top-2 right-2 w-4 h-4 rounded-full bg-burnt-orange flex items-center justify-center">
                          <Check className="w-2.5 h-2.5 text-white" strokeWidth={3} />
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              </div>

              {/* Accent Colour Personalisation */}
              <div className="pt-3 border-t border-card-border/60">
                <p className="text-xs font-semibold text-charcoal mb-1">Accent Colour</p>
                <p className="text-xs text-slate mb-3">
                  Personalise interactive emphasis, active navigation, and focus rings. Burnt orange is the default.
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                  {ACCENT_OPTIONS.map((opt) => {
                    const isSelected = accent === opt.id;
                    return (
                      <button
                        key={opt.id}
                        onClick={() => setAccent(opt.id)}
                        className={`flex flex-col items-center gap-2 p-2.5 rounded-xl border transition-all text-center ${
                          isSelected
                            ? 'border-charcoal bg-cream-fill/60 shadow-xs ring-1 ring-charcoal/20'
                            : 'border-card-border hover:bg-cream-fill/30 hover:border-card-border/80'
                        }`}
                      >
                        <div
                          className="w-7 h-7 rounded-full shadow-inner flex items-center justify-center transition-transform"
                          style={{ backgroundColor: opt.hex }}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5 text-white" strokeWidth={3} />}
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
                {['English', 'French', 'Spanish', 'Portuguese', 'Arabic', 'Swahili', 'Hausa', 'Yoruba'].map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </div>
          </SectionCard>
        </section>

        {/* ── GOALS & ARCHIVE ── */}
        <section ref={(el) => { sectionRefs.current['goals'] = el; }} className="mb-8">
          <h2 className="text-lg font-bold text-charcoal mb-4">Goals &amp; Archive</h2>

          <SectionCard title="Archived Goals">
            {archivedGoals.length === 0 ? (
              <div className="py-5 text-center">
                <Target className="w-7 h-7 text-slate/30 mx-auto mb-2" />
                <p className="text-sm text-slate">No archived goals</p>
                <p className="text-xs text-slate/65 mt-1">
                  Goals you archive from Today&apos;s context move here so you can revisit or restore them anytime.
                </p>
              </div>
            ) : (
              archivedGoals.map((goal) => (
                <div key={goal.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-charcoal truncate">{goal.title}</p>
                    <p className="text-xs text-slate mt-0.5 truncate">
                      {goal.subtitle ? `${goal.subtitle} · ` : ''}
                      Archived {new Date(goal.archivedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setArchivedGoals(restoreArchivedGoal(user?.id, goal.id))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-card-border text-xs font-medium text-charcoal hover:border-burnt-orange/40 hover:text-burnt-orange transition-colors flex-shrink-0 cursor-pointer"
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
                <p className="text-xs text-slate/65 mt-1">
                  Items you archive from Ready to keep going on Home appear here so you can restore them anytime.
                </p>
              </div>
            ) : (
              archivedAttention.map((item) => (
                <div key={item.id} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-charcoal truncate">{item.title}</p>
                    <p className="text-xs text-slate mt-0.5 truncate">
                      {item.subtitle ? `${item.subtitle} · ` : ''}
                      Archived {new Date(item.archivedAt).toLocaleDateString([], { month: 'short', day: 'numeric' })}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setArchivedAttention(restoreArchivedAttentionItem(user?.id, item.id))}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-card-border text-xs font-medium text-charcoal hover:border-burnt-orange/40 hover:text-burnt-orange transition-colors flex-shrink-0 cursor-pointer"
                  >
                    <ArchiveRestore className="w-3.5 h-3.5" />
                    <span>Restore</span>
                  </button>
                </div>
              ))
            )}
          </SectionCard>
        </section>

        {/* ── KNOWLEDGE ── */}
        <section ref={(el) => { sectionRefs.current['knowledge'] = el; }} className="mb-8">
          <h2 className="text-lg font-bold text-charcoal mb-4">Knowledge</h2>
          <p className="text-sm text-slate mb-4">
            Add context about yourself so CLNCH can reference your background in coaching conversations and provide more personalised, relevant results.
          </p>

          <SectionCard title="Professional Profile">
            <div className="py-3 space-y-3">
              <div>
                <label className="text-xs font-medium text-slate mb-1 block">Current Role / Title</label>
                <input className="input-field" placeholder="e.g. Software Engineer, Founder, Student..." />
              </div>
              <div>
                <label className="text-xs font-medium text-slate mb-1 block">Background Summary</label>
                <textarea
                  className="input-field resize-none"
                  rows={3}
                  placeholder="Describe your professional background, skills, and experience..."
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate mb-1 block">LinkedIn Profile</label>
                  <div className="relative">
                    <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate" />
                    <input className="input-field pl-8" placeholder="linkedin.com/in/..." />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate mb-1 block">GitHub Profile</label>
                  <div className="relative">
                    <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate" />
                    <input className="input-field pl-8" placeholder="github.com/..." />
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-medium text-slate mb-1 block">Facebook / Portfolio</label>
                  <div className="relative">
                    <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate" />
                    <input className="input-field pl-8" placeholder="facebook.com/... or portfolio URL" />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-slate mb-1 block">Business Website</label>
                  <div className="relative">
                    <LinkIcon className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate" />
                    <input className="input-field pl-8" placeholder="yourcompany.com" />
                  </div>
                </div>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="CV / Resume">
            <div className="py-3">
              <p className="text-xs text-slate mb-2">Upload your latest CV or resume. CLNCH will use it to tailor coaching and application advice.</p>
              <div className="border-2 border-dashed border-card-border rounded-xl p-6 text-center hover:border-burnt-orange/30 transition-colors cursor-pointer">
                <FileText className="w-8 h-8 text-slate/30 mx-auto mb-2" />
                <p className="text-sm text-slate font-medium">Drop your CV here or click to upload</p>
                <p className="text-xs text-slate/60 mt-1">PDF or DOCX, up to 5MB</p>
              </div>
            </div>
          </SectionCard>

          <SectionCard title="Goals & Aspirations">
            <div className="py-3 space-y-3">
              <div>
                <label className="text-xs font-medium text-slate mb-1 block">What are you looking for?</label>
                <textarea
                  className="input-field resize-none"
                  rows={2}
                  placeholder="e.g. Fellowships in AI research, grants for climate startups, remote engineering roles..."
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate mb-1 block">Short-term Goals (3-6 months)</label>
                <textarea
                  className="input-field resize-none"
                  rows={2}
                  placeholder="e.g. Apply to 3 fellowships, secure funding for my startup, land a senior role..."
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate mb-1 block">Long-term Vision</label>
                <textarea
                  className="input-field resize-none"
                  rows={2}
                  placeholder="e.g. Build a sustainable AI company in Africa, become a research leader..."
                />
              </div>
            </div>
          </SectionCard>

          <SectionCard title="About You">
            <div className="py-3 space-y-3">
              <div>
                <label className="text-xs font-medium text-slate mb-1 block">Are you a founder, entrepreneur, or builder?</label>
                <div className="flex flex-wrap gap-2">
                  {['Founder', 'Entrepreneur', 'Builder', 'Student', 'Researcher', 'Professional', 'Freelancer'].map((role) => (
                    <button key={role} className="px-3 py-1.5 rounded-full border border-card-border text-xs text-slate hover:bg-cream-fill hover:text-charcoal transition-colors">
                      {role}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="text-xs font-medium text-slate mb-1 block">Current Projects / Ideas</label>
                <textarea
                  className="input-field resize-none"
                  rows={3}
                  placeholder="What are you working on right now? Any ideas, side projects, or ventures?"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate mb-1 block">Recent Achievements</label>
                <textarea
                  className="input-field resize-none"
                  rows={2}
                  placeholder="e.g. Published a paper, launched an MVP, won a hackathon, got a promotion..."
                />
              </div>
              <div>
                <label className="text-xs font-medium text-slate mb-1 block">Anything else CLNCH should know?</label>
                <textarea
                  className="input-field resize-none"
                  rows={3}
                  placeholder="Context that helps CLNCH coach you better — your writing style, communication preferences, specific challenges, etc."
                />
              </div>
            </div>
          </SectionCard>
        </section>

        {/* ── ACCOUNT ── */}
        <section ref={(el) => { sectionRefs.current['account'] = el; }} className="mb-8">
          <h2 className="text-lg font-bold text-charcoal mb-4">Account</h2>

          <SectionCard title="Primary Identifier">
            <div className="py-3">
              <input
                disabled
                value="sandramensah2437@gmail.com"
                className="input-field bg-cream-fill text-slate cursor-not-allowed"
              />
            </div>
          </SectionCard>

          <SectionCard title="Active Sessions">
            <div className="py-1 space-y-0">
              {[
                { device: 'Chrome on macOS', location: 'Accra, Ghana', created: '2026-05-10', active: 'Just now' },
                { device: 'Safari on iPhone', location: 'Accra, Ghana', created: '2026-05-18', active: '3h ago' },
                { device: 'Firefox on Windows', location: 'London, UK', created: '2026-06-01', active: '2d ago' },
              ].map((s, i) => (
                <div key={i} className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <p className="text-sm font-medium text-charcoal">{s.device}</p>
                    <p className="text-xs text-slate">{s.location} · Created {s.created}</p>
                    <p className="text-xs text-slate/60">Last active: {s.active}</p>
                  </div>
                  <button className="text-xs text-red-500 hover:underline flex-shrink-0">Revoke</button>
                </div>
              ))}
            </div>
          </SectionCard>

          <div className="bg-red-50 border border-red-100 rounded-xl p-4">
            <p className="text-sm font-semibold text-red-700 mb-1">Danger Zone</p>
            <p className="text-xs text-red-600/80 mb-3">This action is permanent and cannot be undone.</p>
            <button
              onClick={() => setShowDeleteModal(true)}
              className="flex items-center gap-2 text-xs font-semibold text-red-600 hover:text-red-700 transition-colors"
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              Permanent Account Deletion
            </button>
          </div>
        </section>

        {/* ── PRIVACY ── */}
        <section ref={(el) => { sectionRefs.current['privacy'] = el; }} className="mb-8">
          <h2 className="text-lg font-bold text-charcoal mb-4">Privacy</h2>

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

          <SectionCard title="Data Management">
            <SettingRow
              label="Export Full User Data Ledger"
              action={
                <button className="text-xs font-medium text-burnt-orange hover:underline flex items-center gap-1">
                  <Download className="w-3.5 h-3.5" />
                  Export
                </button>
              }
            />
            <SettingRow
              label="Manage Globally Shared Conversation Links"
              action={
                <button className="text-xs font-medium text-slate hover:text-burnt-orange flex items-center gap-1 transition-colors">
                  <Link2 className="w-3.5 h-3.5" />
                  Manage
                </button>
              }
            />
            <SettingRow
              label="Edit/Clear Core Memory Vector Ledger"
              action={
                <button className="text-xs font-medium text-slate hover:text-burnt-orange flex items-center gap-1 transition-colors">
                  <Brain className="w-3.5 h-3.5" />
                  Edit
                </button>
              }
            />
          </SectionCard>
        </section>

        {/* ── BILLING ── */}
        <section ref={(el) => { sectionRefs.current['billing'] = el; }} className="mb-8">
          <div className={`flex items-center gap-2 mb-4 ${searchParams.get('tab') === 'billing' ? 'animate-pulse' : ''}`}>
            <h2 className="text-lg font-bold text-charcoal">Billing</h2>
            {searchParams.get('tab') === 'billing' && (
              <span className="text-xs font-semibold px-2.5 py-0.5 rounded-full bg-burnt-orange/10 text-burnt-orange">
                Upgrade available
              </span>
            )}
          </div>

          {/* Highlight banner when arriving from Upgrade Tier */}
          {searchParams.get('tab') === 'billing' && (
            <div className="mb-4 flex items-start gap-3 p-4 rounded-xl bg-burnt-orange/10 border border-burnt-orange/30 animate-fade-in">
              <Zap className="w-5 h-5 text-burnt-orange flex-shrink-0 mt-0.5" />
              <div>
                <p className="text-sm font-semibold text-charcoal">Unlock the full CLNCH experience</p>
                <p className="text-xs text-slate mt-0.5">Upgrade your tier to get unlimited captures, voice profiling, and priority AI coaching.</p>
              </div>
            </div>
          )}

          <div className="bg-card-white border border-card-border rounded-xl p-5 mb-4">
            <div className="flex items-start gap-4">
              <div className="flex-1">
                <div className="inline-flex items-center gap-2 bg-burnt-orange/10 text-burnt-orange text-xs font-bold px-3 py-1 rounded-full mb-2">
                  PRO EDITION
                </div>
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
            </div>
          </div>

          <button className="w-full py-3 px-4 bg-burnt-orange text-white font-semibold rounded-xl hover:bg-burnt-orange/90 transition-colors text-sm">
            Upgrade Subscription Tier / Manage Workspace Seats
          </button>
        </section>

        {/* ── CAPABILITIES ── */}
        <section ref={(el) => { sectionRefs.current['capabilities'] = el; }} className="mb-8">
          <h2 className="text-lg font-bold text-charcoal mb-4">Capabilities</h2>

          <SectionCard title="Memory">
            <SettingRow
              label="Memory"
              description="Generate active memory logs from chat history"
              checked={memoryEnabled}
              onChange={setMemoryEnabled}
            />
            <SettingRow
              label="Import Memory Archive"
              action={
                <button className="text-xs font-medium text-burnt-orange hover:underline flex items-center gap-1">
                  <Download className="w-3.5 h-3.5" />
                  Import
                </button>
              }
            />
          </SectionCard>

          <SectionCard title="Tool Access">
            <div className="py-3">
              <label className="text-xs font-medium text-slate mb-1.5 block">Tool Access Pipeline</label>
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
            <div className={`pl-4 border-l-2 ${codeExec ? 'border-burnt-orange/30' : 'border-card-border'}`}>
              <SettingRow
                label="Allow Network Egress Transmission"
                description="Permit active code scripts to request external server resources"
                checked={networkEgress}
                onChange={setNetworkEgress}
                disabled={!codeExec}
              />
            </div>
          </SectionCard>
        </section>

        {/* ── MONITORING ── */}
        <section ref={(el) => { sectionRefs.current['monitoring'] = el; }} className="mb-8">
          <h2 className="text-lg font-bold text-charcoal mb-4">Monitoring</h2>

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
                    Track opportunities on Discover or add URLs from the Monitoring tab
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
                        <p className="text-xs text-amber-700 mt-1 font-medium">{m.changeSummary}</p>
                      )}
                      <p className="text-[10px] text-slate/50 mt-1 uppercase tracking-wide">
                        {m.status === 'changed' ? 'Change detected' : `Watching · ${m.lastCheckedAt}`}
                      </p>
                    </div>
                    <button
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

          <div className="bg-cream-fill border border-card-border rounded-xl p-4 text-xs text-slate leading-relaxed">
            <p className="font-semibold text-charcoal mb-1">How monitoring works</p>
            <p>
              When you track an opportunity, CLNCH watches the page for application openings, deadline
              changes, eligibility updates, or downtime. Firecrawl summarizes what changed — not the raw
              diff — so you know whether to act.
            </p>
          </div>
        </section>

        {/* ── CONNECTORS ── */}
        <section ref={(el) => { sectionRefs.current['connectors'] = el; }} className="mb-8 space-y-6">
          <ConnectorsManager />

          <SectionCard title="Custom AI Model Provider (BYOK)">
            <div className="py-3 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  onClick={() => setUseCustomKey(false)}
                  className={`py-2.5 px-3 rounded-lg border text-xs font-medium transition-all text-left ${
                    !useCustomKey
                      ? 'border-burnt-orange bg-burnt-orange/5 text-burnt-orange'
                      : 'border-card-border text-slate hover:bg-cream-fill'
                  }`}
                >
                  <div className="font-semibold mb-0.5">CLNCH Default</div>
                  <div className="text-slate text-[10px]">Claude 3.5 Sonnet via Pro</div>
                </button>
                <button
                  onClick={() => setUseCustomKey(true)}
                  className={`py-2.5 px-3 rounded-lg border text-xs font-medium transition-all text-left ${
                    useCustomKey
                      ? 'border-burnt-orange bg-burnt-orange/5 text-burnt-orange'
                      : 'border-card-border text-slate hover:bg-cream-fill'
                  }`}
                >
                  <div className="font-semibold mb-0.5">Custom Key</div>
                  <div className="text-slate text-[10px]">Bring your own API</div>
                </button>
              </div>

              {useCustomKey && (
                <div data-ph-mask="true" className="space-y-3 pt-2 animate-fade-in ph-no-capture">
                  <div>
                    <label className="text-xs font-medium text-slate mb-1 block">Provider</label>
                    <select
                      value={apiProvider}
                      onChange={(e) => { setApiProvider(e.target.value); setApiModel(modelOptions[e.target.value][0]); }}
                      className="input-field"
                    >
                      {Object.keys(modelOptions).map((p) => <option key={p}>{p}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate mb-1 block">API Key</label>
                    <div className="relative">
                      <Key className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-slate/50" />
                      <input
                        type={showApiKey ? 'text' : 'password'}
                        value={apiKey}
                        onChange={(e) => setApiKey(e.target.value)}
                        className="input-field pl-8 pr-10 font-mono text-xs"
                        placeholder="sk-ant-..."
                      />
                      <button
                        onClick={() => setShowApiKey(!showApiKey)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-slate/50 hover:text-slate transition-colors"
                      >
                        {showApiKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-slate mb-1 block">Model</label>
                    <select
                      value={apiModel}
                      onChange={(e) => setApiModel(e.target.value)}
                      className="input-field"
                    >
                      {(modelOptions[apiProvider] ?? []).map((m) => <option key={m}>{m}</option>)}
                    </select>
                  </div>
                  <button className="btn-primary text-sm py-2">Save API Configuration</button>
                </div>
              )}
            </div>
          </SectionCard>
        </section>

        {/* ── ONBOARDING ── */}
        <section ref={(el) => { sectionRefs.current['onboarding'] = el; }} className="mb-8">
          <h2 className="text-lg font-bold text-charcoal mb-4">Onboarding</h2>

          <SectionCard title="Reset Onboarding">
            <div className="py-3 space-y-3">
              <p className="text-sm text-slate leading-relaxed">
                This will reset your onboarding progress and clear all dismissed tips. You will be redirected to the onboarding wizard.
              </p>
              <button
                onClick={handleResetOnboarding}
                className="w-full flex items-center justify-center gap-2 py-2.5 px-4 border border-red-200 rounded-lg text-sm font-medium text-red-600 hover:bg-red-50 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                Restart Onboarding
              </button>
            </div>
          </SectionCard>
        </section>
      </div>
      )}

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
                onClick={() => setShowDeleteModal(false)}
                className="flex-1 py-2.5 border border-card-border rounded-lg text-sm font-medium text-charcoal hover:bg-cream-fill transition-colors"
              >
                Cancel
              </button>
              <button className="flex-1 py-2.5 bg-red-600 text-white rounded-lg text-sm font-semibold hover:bg-red-700 transition-colors">
                Delete Account
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
