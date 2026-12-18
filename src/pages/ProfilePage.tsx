import { useState, useMemo, useRef, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Settings,
  ArrowLeft,
  Target,
  Briefcase,
  GraduationCap,
  Link2,
  StickyNote,
  ChevronDown,
  ChevronUp,
  MapPin,
  Phone,
  Mail,
  Plus,
  Pencil,
  Trash2,
  Check,
  X,
  FileText,
  Sparkles,
  ExternalLink,
  Loader2,
  Network,
  Camera,
} from 'lucide-react';
import {
  useOnboarding,
  type ProfileExperience,
  type ProfileEducation,
  type SocialProfiles,
} from '../context/OnboardingContext';
import { useAuth } from '../context/AuthContext';
import { useMemory } from '../context/MemoryContext';
import OrgLogoBadge from '../components/OrgLogoBadge';
import { resizeImageToDataUrl } from '../utils/imageResize';
import { sanitizePublicHandle, resolvePublicHandle } from '../utils/publicProfile';
import { getValidAccessToken } from '../services/supabase';

const GOAL_TRACKS = [
  { id: 'career', label: 'Career & Work' },
  { id: 'school', label: 'School & Academic' },
  { id: 'ventures', label: 'Ventures & Funding' },
  { id: 'events', label: 'Events & Speaking' },
  { id: 'other', label: 'Other Goals' },
];

const OPPORTUNITY_CHOICES = [
  'Full-Time',
  'Part-Time',
  'Contracts',
  'Freelance',
  'Advisory',
  'Internships',
  'Scholarships',
  'Fellowships',
  "Master's & PhD Programmes",
  'Summer Schools',
  'Research Grants',
  'Accelerators',
  'Grants',
  'Competitions',
  'Speaking Events',
  'Conferences & Summits',
  'Residencies',
];

const HANDLE_LABELS: Array<{ key: keyof SocialProfiles; label: string; placeholder: string }> = [
  { key: 'x', label: 'X / Twitter', placeholder: 'username' },
  { key: 'github', label: 'GitHub', placeholder: 'username' },
  { key: 'instagram', label: 'Instagram', placeholder: 'username' },
  { key: 'youtube', label: 'YouTube', placeholder: 'channel' },
  { key: 'tiktok', label: 'TikTok', placeholder: 'username' },
  { key: 'scholar', label: 'Google Scholar', placeholder: 'scholar user ID' },
  { key: 'website', label: 'Website', placeholder: 'yoursite.com' },
];

function buildSocialHref(key: keyof SocialProfiles, rawValue: string): string {
  const val = rawValue.trim();
  if (/^https?:\/\//i.test(val)) return val;
  const handle = val.replace(/^@+/, '');
  switch (key) {
    case 'x':
      return `https://x.com/${handle}`;
    case 'github':
      return `https://github.com/${handle}`;
    case 'instagram':
      return `https://instagram.com/${handle}`;
    case 'youtube':
      return `https://youtube.com/@${handle}`;
    case 'tiktok':
      return `https://tiktok.com/@${handle}`;
    case 'scholar':
      return handle.includes('scholar.google.')
        ? `https://${handle}`
        : `https://scholar.google.com/citations?user=${encodeURIComponent(handle)}`;
    case 'website':
      return `https://${val}`;
  }
}

function makeId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

type KnowledgeSectionId =
  | 'identity'
  | 'professional'
  | 'experience'
  | 'vision'
  | 'graph';

export default function ProfilePage() {
  const { profile, updateProfile, saveProfile, saveError, clearSaveError } = useOnboarding();
  const { user } = useAuth();
  const { facts, syntheses } = useMemory();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [showKnowledge, setShowKnowledge] = useState(
    () => searchParams.get('view') === 'knowledge'
  );
  const [openSections, setOpenSections] = useState<Record<KnowledgeSectionId, boolean>>({
    identity: false,
    professional: false,
    experience: false,
    vision: false,
    graph: false,
  });

  // Modals / Inline editors
  const [editingGoals, setEditingGoals] = useState(false);
  const [editingHandles, setEditingHandles] = useState(false);
  const [editingExp, setEditingExp] = useState<ProfileExperience | null>(null);
  const [isNewExp, setIsNewExp] = useState(false);
  const [editingEdu, setEditingEdu] = useState<ProfileEducation | null>(null);
  const [isNewEdu, setIsNewEdu] = useState(false);

  // Notes + Knowledge Identity draft
  const [notesDraft, setNotesDraft] = useState(profile.notes || '');
  const [backgroundDraft, setBackgroundDraft] = useState(profile.background || '');
  const [systemDraft, setSystemDraft] = useState(profile.systemInstructions || '');
  const [savingNotice, setSavingNotice] = useState<string | null>(null);
  const [localSaveError, setLocalSaveError] = useState<string | null>(null);
  const [parsingCv, setParsingCv] = useState(false);
  const [cvError, setCvError] = useState<string | null>(null);
  const cvInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setNotesDraft(profile.notes || '');
    setBackgroundDraft(profile.background || '');
    setSystemDraft(profile.systemInstructions || '');
  }, [profile.notes, profile.background, profile.systemInstructions]);

  useEffect(() => {
    setShowKnowledge(searchParams.get('view') === 'knowledge');
  }, [searchParams]);

  const toggleKnowledgeView = (open: boolean) => {
    setShowKnowledge(open);
    if (open) {
      setSearchParams({ view: 'knowledge' }, { replace: true });
    } else {
      setSearchParams({}, { replace: true });
    }
  };

  const toggleAccordion = (id: KnowledgeSectionId) => {
    setOpenSections((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const flashSaved = (msg = 'Saved') => {
    setLocalSaveError(null);
    clearSaveError();
    setSavingNotice(msg);
    window.setTimeout(() => setSavingNotice(null), 2200);
  };

  const persistAndReport = async (
    args?: Parameters<typeof saveProfile>[0],
    successMsg = 'Saved'
  ): Promise<boolean> => {
    setLocalSaveError(null);
    const res = await saveProfile(args);
    if (!res.ok) {
      setLocalSaveError(res.error || 'Could not save changes to Supabase.');
      return false;
    }
    flashSaved(successMsg);
    return true;
  };

  const fullName =
    profile.fullName ||
    [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() ||
    user?.email?.split('@')[0] ||
    'CLNCH Member';

  const initials = useMemo(() => {
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    return fullName.slice(0, 2).toUpperCase();
  }, [fullName]);

  const locationDisplay = [profile.city, profile.region, profile.country]
    .filter(Boolean)
    .join(', ');

  const resolvedPublicHandle = useMemo(
    () => resolvePublicHandle(profile.publicHandle, fullName, user?.email),
    [profile.publicHandle, fullName, user?.email]
  );

  const activeHandles = useMemo(() => {
    const items: Array<{ label: string; display: string; href: string }> = [];
    if (profile.linkedinUrl) {
      const href = profile.linkedinUrl.startsWith('http')
        ? profile.linkedinUrl
        : `https://${profile.linkedinUrl}`;
      items.push({ label: 'LinkedIn', display: profile.linkedinUrl, href });
    }
    for (const def of HANDLE_LABELS) {
      const val = profile.socialProfiles?.[def.key];
      if (val && val.trim()) {
        const clean = val.trim();
        const display =
          def.key === 'website' || def.key === 'scholar' || clean.startsWith('http')
            ? clean
            : `@${clean.replace(/^@+/, '')}`;
        items.push({
          label: def.label,
          display,
          href: buildSocialHref(def.key, clean),
        });
      }
    }
    return items;
  }, [profile.linkedinUrl, profile.socialProfiles]);

  const handleCvReplace = async (file: File) => {
    setCvError(null);
    if (file.size > 10 * 1024 * 1024) {
      setCvError('File exceeds 10 MB limit.');
      return;
    }
    setParsingCv(true);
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
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Failed to parse resume');
      const parsed = data.data || data.parsed || {};
      const patch = {
        fullName: parsed.fullName || profile.fullName,
        firstName: parsed.firstName || profile.firstName,
        lastName: parsed.lastName || profile.lastName,
        background: parsed.background || profile.background,
        linkedinUrl: parsed.linkedinUrl || profile.linkedinUrl,
        socialProfiles: {
          ...profile.socialProfiles,
          ...(parsed.socialProfiles || {}),
        },
        experiences: Array.isArray(parsed.experiences)
          ? parsed.experiences.map((exp: any, i: number) => ({
              id: makeId(`exp-${i}`),
              title: String(exp.title || ''),
              organization: String(exp.organization || ''),
              startDate: String(exp.startDate || ''),
              endDate: String(exp.endDate || ''),
              description: String(exp.description || ''),
            }))
          : profile.experiences,
        educations: Array.isArray(parsed.educations)
          ? parsed.educations.map((edu: any, i: number) => ({
              id: makeId(`edu-${i}`),
              degree: String(edu.degree || ''),
              institution: String(edu.institution || ''),
              startDate: String(edu.startDate || ''),
              endDate: String(edu.endDate || ''),
              description: String(edu.description || ''),
            }))
          : profile.educations,
        skills: Array.isArray(parsed.skills) ? parsed.skills : profile.skills,
        cvFileName: file.name,
        cvUploadedAt: new Date().toISOString(),
      };
      await persistAndReport({ profilePatch: patch }, 'Resume synced');
    } catch (err) {
      setCvError(err instanceof Error ? err.message : 'Failed to parse resume');
    } finally {
      setParsingCv(false);
    }
  };

  const activeError = localSaveError || saveError;

  return (
    <div className="h-full bg-cream overflow-y-auto scrollbar-thin">
      <div className="max-w-4xl mx-auto px-5 sm:px-8 py-8 pb-24 space-y-6">
        {activeError && (
          <div className="rounded-xl bg-[#fef2f2] border border-[#fecaca] px-4 py-3 text-xs text-[#991b1b] flex items-center justify-between gap-3">
            <span>{activeError}</span>
            <button
              type="button"
              onClick={() => void persistAndReport(undefined, 'Synced')}
              className="shrink-0 font-semibold underline hover:no-underline cursor-pointer"
            >
              Retry save
            </button>
          </div>
        )}
        {/* ── TOP HEADER ──────────────────────────────────── */}
        <input
          ref={photoInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/*"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            try {
              const dataUrl = await resizeImageToDataUrl(file, 640, 0.86);
              await persistAndReport({ profilePatch: { avatarUrl: dataUrl } }, 'Photo updated');
            } catch {
              /* ignore invalid image */
            }
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-4 bg-card-white border border-card-border rounded-2xl p-5 sm:p-6 shadow-xs">
          <div className="flex items-center gap-4 min-w-0">
            {profile.avatarUrl ? (
              <img
                src={profile.avatarUrl}
                alt={fullName}
                className="w-14 h-14 rounded-2xl object-cover object-top border border-card-border shrink-0"
              />
            ) : (
              <div className="w-14 h-14 rounded-2xl bg-[#0066D6] text-white flex items-center justify-center font-bold text-lg shrink-0">
                {initials}
              </div>
            )}
            <div className="min-w-0">
              <h1 className="font-editorial text-2xl sm:text-[28px] text-charcoal leading-tight truncate">
                {fullName}
              </h1>
              <p className="text-xs text-slate mt-0.5 truncate">
                {profile.roleType || profile.experiences[0]?.title || 'CLNCH Member'}
                {profile.experiences[0]?.organization
                  ? ` · ${profile.experiences[0].organization}`
                  : ''}
              </p>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[11.5px] text-slate/80">
                {locationDisplay && (
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-burnt-orange" />
                    {locationDisplay}
                  </span>
                )}
                <span className="inline-flex items-center gap-1">
                  Member since {profile.memberSince}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {savingNotice && (
              <span className="text-xs font-medium text-emerald-700 inline-flex items-center gap-1 mr-1">
                <Check className="w-3.5 h-3.5" />
                {savingNotice}
              </span>
            )}
            {showKnowledge ? (
              <button
                type="button"
                onClick={() => toggleKnowledgeView(false)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-card-border bg-cream hover:bg-cream-fill text-xs font-semibold text-charcoal transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Profile</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => toggleKnowledgeView(true)}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-[#8CCCF2] bg-[#E5F3FC]/75 hover:bg-[#D4ECFA] text-xs font-semibold text-[#004B9E] transition-colors cursor-pointer shadow-2xs"
              >
                <Settings className="w-4 h-4 text-[#0066D6]" />
                <span>Knowledge</span>
              </button>
            )}
          </div>
        </div>

        {/* ── KNOWLEDGE ACCORDION VIEW ────────────────────── */}
        {showKnowledge ? (
          <div className="space-y-4 animate-fade-in">
            <div className="flex items-center justify-between px-1">
              <div>
                <h2 className="font-editorial text-xl text-charcoal">Knowledge</h2>
                <p className="text-xs text-slate mt-0.5">
                  Structured identity, experience, goals, and memory graph powering your CLNCH workspace.
                </p>
              </div>
              <input
                ref={cvInputRef}
                type="file"
                accept=".pdf,.txt,.md,application/pdf,text/plain"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void handleCvReplace(f);
                  e.target.value = '';
                }}
              />
            </div>

            {/* 5 Structured Accordion Sections matching reference */}
            <div className="space-y-3">
              {/* 01 / IDENTITY SELECTION */}
              <div className="rounded-xl border border-[#e6dfd3] bg-[#faf7f2] overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleAccordion('identity')}
                  aria-expanded={openSections.identity}
                  className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-[#f5f0e7] transition-colors cursor-pointer"
                >
                  <span className="font-mono text-[12px] font-semibold tracking-[0.14em] uppercase text-[#5c5346]">
                    01 / IDENTITY SELECTION
                  </span>
                  {openSections.identity ? (
                    <ChevronUp className="w-4 h-4 text-[#5c5346]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#5c5346]" />
                  )}
                </button>
                {openSections.identity && (
                  <div className="px-5 pb-5 pt-2 border-t border-[#ece5d9] bg-white space-y-4">
                    <div className="flex items-center justify-between gap-3 py-2 border-b border-[#f2eee7]">
                      <div className="flex items-center gap-3">
                        {profile.avatarUrl ? (
                          <img
                            src={profile.avatarUrl}
                            alt={fullName}
                            className="w-11 h-11 rounded-xl object-cover object-top border border-card-border"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-xl bg-[#e7f6fa] text-[#054569] flex items-center justify-center font-editorial text-base">
                            {initials}
                          </div>
                        )}
                        <div>
                          <p className="text-xs font-semibold text-charcoal">Profile photo</p>
                          <p className="text-[11px] text-slate">Shown on your CLNCH identity card</p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {profile.avatarUrl && (
                          <button
                            type="button"
                            onClick={async () => {
                              await persistAndReport({ profilePatch: { avatarUrl: '' } }, 'Photo removed');
                            }}
                            className="px-2.5 py-1.5 rounded-lg text-xs text-slate hover:bg-cream cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => photoInputRef.current?.click()}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-card-border bg-cream hover:bg-cream-fill text-xs font-semibold text-charcoal cursor-pointer"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          <span>{profile.avatarUrl ? 'Change' : 'Upload'}</span>
                        </button>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="text-[11px] font-semibold text-slate uppercase tracking-wider mb-1 block">
                          First Name
                        </label>
                        <input
                          value={profile.firstName}
                          onChange={(e) =>
                            updateProfile({
                              firstName: e.target.value,
                              fullName: [e.target.value, profile.lastName].filter(Boolean).join(' '),
                            })
                          }
                          className="input-field"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate uppercase tracking-wider mb-1 block">
                          Last Name
                        </label>
                        <input
                          value={profile.lastName}
                          onChange={(e) =>
                            updateProfile({
                              lastName: e.target.value,
                              fullName: [profile.firstName, e.target.value].filter(Boolean).join(' '),
                            })
                          }
                          className="input-field"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate uppercase tracking-wider mb-1 block">
                          Primary Role / Headline
                        </label>
                        <input
                          value={profile.roleType}
                          onChange={(e) => updateProfile({ roleType: e.target.value })}
                          className="input-field"
                          placeholder="e.g. Energy & AI Builder"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] font-semibold text-slate uppercase tracking-wider mb-1 block">
                          Location
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          <input
                            value={profile.city}
                            onChange={(e) => updateProfile({ city: e.target.value })}
                            className="input-field"
                            placeholder="City"
                          />
                          <input
                            value={profile.country}
                            onChange={(e) => updateProfile({ country: e.target.value })}
                            className="input-field"
                            placeholder="Country"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Public Card & Reverse-Side Privacy */}
                    <div className="rounded-xl border border-[#ece5d9] bg-[#faf7f2] p-3.5 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="text-xs font-semibold text-charcoal">
                            Public CLNCH Card &amp; QR Visibility
                          </p>
                          <p className="text-[11px] text-slate">
                            Control what appears on the back of your card and at your public link.
                          </p>
                        </div>
                        <a
                          href={`/u/${resolvedPublicHandle}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#0066D6] hover:underline"
                        >
                          <span>View public card</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>

                      <div>
                        <label className="text-[11px] font-semibold text-slate uppercase tracking-wider mb-1 block">
                          Public Handle
                        </label>
                        <div className="flex items-center rounded-xl border border-card-border bg-white overflow-hidden">
                          <span className="pl-3 pr-0.5 py-2 text-xs text-slate select-none shrink-0">
                            clnch.tech/u/
                          </span>
                          <input
                            value={profile.publicHandle}
                            onChange={(e) =>
                              updateProfile({ publicHandle: sanitizePublicHandle(e.target.value) })
                            }
                            placeholder={resolvedPublicHandle}
                            className="w-full pr-3 py-2 text-xs text-charcoal bg-transparent focus:outline-none"
                          />
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        {user?.email && (
                          <label className="flex items-center gap-2.5 cursor-pointer text-xs text-charcoal">
                            <input
                              type="checkbox"
                              checked={profile.showEmailOnCard}
                              onChange={(e) => updateProfile({ showEmailOnCard: e.target.checked })}
                              className="w-4 h-4 rounded border-card-border accent-[#0066D6] cursor-pointer"
                            />
                            <span>Display verified email on card back ({user.email})</span>
                          </label>
                        )}
                        <label className="flex items-center gap-2.5 cursor-pointer text-xs text-charcoal">
                          <input
                            type="checkbox"
                            checked={profile.showLocationOnCard}
                            onChange={(e) => updateProfile({ showLocationOnCard: e.target.checked })}
                            className="w-4 h-4 rounded border-card-border accent-[#0066D6] cursor-pointer"
                          />
                          <span>
                            Display location on card back
                            {locationDisplay ? ` (${locationDisplay})` : ''}
                          </span>
                        </label>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={async () => {
                          await persistAndReport(undefined, 'Identity updated');
                        }}
                        className="px-4 py-2 rounded-lg bg-[#0066D6] hover:bg-[#0052B0] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Save Identity
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 02 / PROFESSIONAL PROFILE */}
              <div className="rounded-xl border border-[#e6dfd3] bg-[#faf7f2] overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleAccordion('professional')}
                  aria-expanded={openSections.professional}
                  className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-[#f5f0e7] transition-colors cursor-pointer"
                >
                  <span className="font-mono text-[12px] font-semibold tracking-[0.14em] uppercase text-[#5c5346]">
                    02 / PROFESSIONAL PROFILE
                  </span>
                  {openSections.professional ? (
                    <ChevronUp className="w-4 h-4 text-[#5c5346]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#5c5346]" />
                  )}
                </button>
                {openSections.professional && (
                  <div className="px-5 pb-5 pt-3 border-t border-[#ece5d9] bg-white space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-[#f7f5ef] border border-[#eae4d8]">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-[#0066D6] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-charcoal truncate">
                            {profile.cvFileName || 'No resume uploaded yet'}
                          </p>
                          <p className="text-[11px] text-slate">
                            {profile.cvUploadedAt
                              ? `Last synced ${new Date(profile.cvUploadedAt).toLocaleDateString()}`
                              : 'Upload a PDF to keep your professional record up to date'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={parsingCv}
                        onClick={() => cvInputRef.current?.click()}
                        className="px-3 py-1.5 rounded-lg border border-[#d6d0c4] bg-white hover:bg-cream text-xs font-semibold text-charcoal cursor-pointer inline-flex items-center gap-1.5"
                      >
                        {parsingCv && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        <span>{profile.cvFileName ? 'Replace CV' : 'Upload CV'}</span>
                      </button>
                    </div>
                    {cvError && <p className="text-xs text-red-600">{cvError}</p>}

                    <div>
                      <label className="text-[11px] font-semibold text-slate uppercase tracking-wider mb-1 block">
                        Professional Background Summary
                      </label>
                      <textarea
                        rows={3}
                        value={backgroundDraft}
                        onChange={(e) => setBackgroundDraft(e.target.value)}
                        className="input-field resize-none"
                        placeholder="Summary of your expertise and trajectory..."
                      />
                    </div>

                    <div>
                      <label className="text-[11px] font-semibold text-slate uppercase tracking-wider mb-1 block">
                        System Instructions for CLNCH
                      </label>
                      <textarea
                        rows={2}
                        value={systemDraft}
                        onChange={(e) => setSystemDraft(e.target.value)}
                        className="input-field font-mono text-xs resize-none"
                        placeholder="Guidance for how CLNCH drafts and evaluates opportunities for you..."
                      />
                    </div>

                    {profile.skills.length > 0 && (
                      <div>
                        <p className="text-[11px] font-semibold text-slate uppercase tracking-wider mb-1.5">
                          Extracted Skills
                        </p>
                        <div className="flex flex-wrap gap-1.5">
                          {profile.skills.map((skill) => (
                            <span
                              key={skill}
                              className="px-2.5 py-1 rounded-md bg-[#E5F3FC] text-[#004B9E] text-xs font-medium"
                            >
                              {skill}
                            </span>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={async () => {
                          await persistAndReport(
                            {
                              profilePatch: {
                                background: backgroundDraft,
                                systemInstructions: systemDraft,
                              },
                            },
                            'Profile updated'
                          );
                        }}
                        className="px-4 py-2 rounded-lg bg-[#0066D6] hover:bg-[#0052B0] text-white text-xs font-semibold transition-colors cursor-pointer"
                      >
                        Save Professional Profile
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 03 / EXPERIENCE DATA */}
              <div className="rounded-xl border border-[#e6dfd3] bg-[#faf7f2] overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleAccordion('experience')}
                  aria-expanded={openSections.experience}
                  className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-[#f5f0e7] transition-colors cursor-pointer"
                >
                  <span className="font-mono text-[12px] font-semibold tracking-[0.14em] uppercase text-[#5c5346]">
                    03 / EXPERIENCE DATA
                  </span>
                  {openSections.experience ? (
                    <ChevronUp className="w-4 h-4 text-[#5c5346]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#5c5346]" />
                  )}
                </button>
                {openSections.experience && (
                  <div className="px-5 pb-5 pt-3 border-t border-[#ece5d9] bg-white space-y-4">
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate">
                          Work Experience ({profile.experiences.length})
                        </h4>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingExp({
                              id: makeId('exp'),
                              title: '',
                              organization: '',
                              startDate: '',
                              endDate: '',
                              description: '',
                            });
                            setIsNewExp(true);
                          }}
                          className="text-xs font-semibold text-[#0066D6] hover:underline cursor-pointer"
                        >
                          + Add role
                        </button>
                      </div>
                      {profile.experiences.length === 0 ? (
                        <p className="text-xs text-slate">No work experience recorded.</p>
                      ) : (
                        <div className="divide-y divide-card-border/60">
                          {profile.experiences.map((exp) => (
                            <div key={exp.id} className="py-2.5 flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-charcoal">{exp.title}</p>
                                <p className="text-xs text-slate">
                                  {exp.organization}
                                  {(exp.startDate || exp.endDate) &&
                                    ` · ${[exp.startDate, exp.endDate].filter(Boolean).join(' – ')}`}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingExp({ ...exp });
                                  setIsNewExp(false);
                                }}
                                className="p-1 text-slate hover:text-charcoal cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="space-y-2 pt-2 border-t border-card-border/60">
                      <div className="flex items-center justify-between">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-slate">
                          Education ({profile.educations.length})
                        </h4>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingEdu({
                              id: makeId('edu'),
                              degree: '',
                              institution: '',
                              startDate: '',
                              endDate: '',
                              description: '',
                            });
                            setIsNewEdu(true);
                          }}
                          className="text-xs font-semibold text-[#0066D6] hover:underline cursor-pointer"
                        >
                          + Add education
                        </button>
                      </div>
                      {profile.educations.length === 0 ? (
                        <p className="text-xs text-slate">No education entries recorded.</p>
                      ) : (
                        <div className="divide-y divide-card-border/60">
                          {profile.educations.map((edu) => (
                            <div key={edu.id} className="py-2.5 flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-charcoal">{edu.degree}</p>
                                <p className="text-xs text-slate">
                                  {edu.institution}
                                  {(edu.startDate || edu.endDate) &&
                                    ` · ${[edu.startDate, edu.endDate].filter(Boolean).join(' – ')}`}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingEdu({ ...edu });
                                  setIsNewEdu(false);
                                }}
                                className="p-1 text-slate hover:text-charcoal cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {/* 04 / VISION & GOALS */}
              <div className="rounded-xl border border-[#e6dfd3] bg-[#faf7f2] overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleAccordion('vision')}
                  aria-expanded={openSections.vision}
                  className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-[#f5f0e7] transition-colors cursor-pointer"
                >
                  <span className="font-mono text-[12px] font-semibold tracking-[0.14em] uppercase text-[#5c5346]">
                    04 / VISION &amp; GOALS
                  </span>
                  {openSections.vision ? (
                    <ChevronUp className="w-4 h-4 text-[#5c5346]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#5c5346]" />
                  )}
                </button>
                {openSections.vision && (
                  <div className="px-5 pb-5 pt-3 border-t border-[#ece5d9] bg-white space-y-3">
                    <div className="flex flex-wrap gap-1.5">
                      {profile.goalCategories.map((catId) => {
                        const found = GOAL_TRACKS.find((t) => t.id === catId);
                        return (
                          <span
                            key={catId}
                            className="px-2.5 py-1 rounded-md bg-[#0066D6] text-white text-xs font-medium"
                          >
                            {found?.label || catId}
                          </span>
                        );
                      })}
                      {profile.opportunityTypes.map((opp) => (
                        <span
                          key={opp}
                          className="px-2.5 py-1 rounded-md bg-[#E5F3FC] text-[#004B9E] border border-[#8CCCF2] text-xs font-medium"
                        >
                          {opp}
                        </span>
                      ))}
                    </div>
                    {profile.goals && (
                      <p className="text-xs text-slate leading-relaxed">{profile.goals}</p>
                    )}
                    <button
                      type="button"
                      onClick={() => setEditingGoals(true)}
                      className="text-xs font-semibold text-[#0066D6] hover:underline cursor-pointer"
                    >
                      Edit goals &amp; opportunity interests
                    </button>
                  </div>
                )}
              </div>

              {/* 05 / KNOWLEDGE GRAPH PREVIEW */}
              <div className="rounded-xl border border-[#e6dfd3] bg-[#faf7f2] overflow-hidden">
                <button
                  type="button"
                  onClick={() => toggleAccordion('graph')}
                  aria-expanded={openSections.graph}
                  className="w-full px-5 py-4 flex items-center justify-between text-left hover:bg-[#f5f0e7] transition-colors cursor-pointer"
                >
                  <span className="font-mono text-[12px] font-semibold tracking-[0.14em] uppercase text-[#5c5346]">
                    05 / KNOWLEDGE GRAPH PREVIEW
                  </span>
                  {openSections.graph ? (
                    <ChevronUp className="w-4 h-4 text-[#5c5346]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#5c5346]" />
                  )}
                </button>
                {openSections.graph && (
                  <div className="px-5 pb-5 pt-4 border-t border-[#ece5d9] bg-white space-y-4">
                    <div className="rounded-xl border border-[#ebe6da] bg-[#fbfaf6] p-4 space-y-4">
                      <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
                        <div className="px-4 py-2.5 rounded-xl bg-[#0066D6] text-white text-center shadow-xs">
                          <p className="text-xs font-bold">{fullName}</p>
                          <p className="text-[10px] text-white/80">
                            {locationDisplay || 'Profile Anchor'}
                          </p>
                        </div>

                        <div className="hidden sm:block flex-1 h-px bg-gradient-to-r from-[#0066D6]/45 via-[#18A4E0]/45 to-[#14D6B8]/45" />

                        <div className="grid grid-cols-2 gap-2.5 flex-shrink-0 w-full sm:w-auto">
                          <div className="px-3 py-2 rounded-lg bg-white border border-card-border text-xs">
                            <p className="font-semibold text-charcoal">
                              {profile.experiences.length} Roles · {profile.educations.length} Degrees
                            </p>
                            <p className="text-[10px] text-slate">Experience Graph</p>
                          </div>
                          <div className="px-3 py-2 rounded-lg bg-white border border-card-border text-xs">
                            <p className="font-semibold text-charcoal">
                              {profile.opportunityTypes.length} Interests
                            </p>
                            <p className="text-[10px] text-slate">Opportunity Targets</p>
                          </div>
                          <div className="px-3 py-2 rounded-lg bg-white border border-card-border text-xs">
                            <p className="font-semibold text-charcoal">{facts.length} Facts</p>
                            <p className="text-[10px] text-slate">Verified Memory</p>
                          </div>
                          <div className="px-3 py-2 rounded-lg bg-white border border-card-border text-xs">
                            <p className="font-semibold text-charcoal">{syntheses.length} Syntheses</p>
                            <p className="text-[10px] text-slate">Context Views</p>
                          </div>
                        </div>
                      </div>

                      {facts.length > 0 && (
                        <div className="pt-2 border-t border-[#ede8dc] space-y-1.5">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate">
                            Recent Connected Facts
                          </p>
                          <div className="flex flex-wrap gap-1.5">
                            {facts.slice(0, 6).map((fact) => (
                              <span
                                key={fact.id}
                                className="px-2.5 py-1 rounded-md bg-white border border-[#e6dfd3] text-[11px] text-charcoal"
                              >
                                {fact.content.slice(0, 56)}
                                {fact.content.length > 56 ? '…' : ''}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => navigate('/settings?tab=memory-map')}
                        className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0066D6] hover:underline cursor-pointer"
                      >
                        <Network className="w-3.5 h-3.5" />
                        <span>Open full Memory Map</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          /* ── MAIN PROFILE VIEW: GOALS, EXPERIENCE, EDUCATION, HANDLES, NOTES ── */
          <div className="space-y-5 animate-fade-in">
            {/* 1. GOALS */}
            <section className="bg-card-white border border-card-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Target className="w-4 h-4 text-[#0066D6]" />
                  <h2 className="text-sm font-bold text-charcoal">Goals</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingGoals(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0066D6] hover:underline cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit</span>
                </button>
              </div>

              {profile.goalCategories.length === 0 &&
              profile.opportunityTypes.length === 0 &&
              !profile.goals ? (
                <p className="text-xs text-slate">
                  No goals set yet. Click Edit to choose your focus areas and opportunity interests.
                </p>
              ) : (
                <div className="space-y-3">
                  {profile.goalCategories.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {profile.goalCategories.map((catId) => {
                        const found = GOAL_TRACKS.find((t) => t.id === catId);
                        return (
                          <span
                            key={catId}
                            className="px-3 py-1 rounded-lg bg-[#0066D6] text-white text-xs font-semibold"
                          >
                            {found?.label || catId}
                          </span>
                        );
                      })}
                    </div>
                  )}

                  {profile.opportunityTypes.length > 0 && (
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate mb-1.5">
                        Opportunity Interests
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {profile.opportunityTypes.map((opp) => (
                          <span
                            key={opp}
                            className="px-2.5 py-1 rounded-lg bg-[#E5F3FC] text-[#004B9E] border border-[#8CCCF2] text-xs font-medium"
                          >
                            {opp}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {(profile.customGoalNote || profile.goals) && (
                    <p className="text-xs text-slate leading-relaxed">
                      {profile.customGoalNote || profile.goals}
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* 2. EXPERIENCE */}
            <section className="bg-card-white border border-card-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-[#0066D6]" />
                  <h2 className="text-sm font-bold text-charcoal">Experience</h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingExp({
                      id: makeId('exp'),
                      title: '',
                      organization: '',
                      startDate: '',
                      endDate: '',
                      description: '',
                    });
                    setIsNewExp(true);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0066D6] hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add experience</span>
                </button>
              </div>

              {profile.experiences.length === 0 ? (
                <p className="text-xs text-slate">No work experience added yet.</p>
              ) : (
                <div className="divide-y divide-card-border/70">
                  {profile.experiences.map((exp) => (
                    <div
                      key={exp.id}
                      className="py-3.5 first:pt-1 last:pb-1 flex items-start justify-between gap-4"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <OrgLogoBadge
                          name={exp.organization}
                          kind="experience"
                          sizeClass="w-9 h-9 rounded-xl mt-0.5"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-charcoal">{exp.title}</p>
                          <p className="text-xs text-slate">{exp.organization}</p>
                          {(exp.startDate || exp.endDate) && (
                            <p className="text-[11px] text-slate/75 mt-0.5">
                              {[exp.startDate, exp.endDate].filter(Boolean).join(' to ')}
                            </p>
                          )}
                          {exp.description && (
                            <p className="text-xs text-slate mt-1.5 leading-relaxed">
                              {exp.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingExp({ ...exp });
                          setIsNewExp(false);
                        }}
                        aria-label={`Edit ${exp.title}`}
                        className="p-1.5 rounded-lg text-slate hover:text-charcoal hover:bg-cream-fill cursor-pointer shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 3. EDUCATION */}
            <section className="bg-card-white border border-card-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GraduationCap className="w-4 h-4 text-[#0066D6]" />
                  <h2 className="text-sm font-bold text-charcoal">Education</h2>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setEditingEdu({
                      id: makeId('edu'),
                      degree: '',
                      institution: '',
                      startDate: '',
                      endDate: '',
                      description: '',
                    });
                    setIsNewEdu(true);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0066D6] hover:underline cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add education</span>
                </button>
              </div>

              {profile.educations.length === 0 ? (
                <p className="text-xs text-slate">No education entries added yet.</p>
              ) : (
                <div className="divide-y divide-card-border/70">
                  {profile.educations.map((edu) => (
                    <div
                      key={edu.id}
                      className="py-3.5 first:pt-1 last:pb-1 flex items-start justify-between gap-4"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <OrgLogoBadge
                          name={edu.institution}
                          kind="education"
                          sizeClass="w-9 h-9 rounded-xl mt-0.5"
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-charcoal">{edu.degree}</p>
                          <p className="text-xs text-slate">{edu.institution}</p>
                          {(edu.startDate || edu.endDate) && (
                            <p className="text-[11px] text-slate/75 mt-0.5">
                              {[edu.startDate, edu.endDate].filter(Boolean).join(' to ')}
                            </p>
                          )}
                          {edu.description && (
                            <p className="text-xs text-slate mt-1.5 leading-relaxed">
                              {edu.description}
                            </p>
                          )}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingEdu({ ...edu });
                          setIsNewEdu(false);
                        }}
                        aria-label={`Edit ${edu.degree}`}
                        className="p-1.5 rounded-lg text-slate hover:text-charcoal hover:bg-cream-fill cursor-pointer shrink-0"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* 4. HANDLES */}
            <section className="bg-card-white border border-card-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Link2 className="w-4 h-4 text-[#0066D6]" />
                  <h2 className="text-sm font-bold text-charcoal">Handles</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingHandles(true)}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#0066D6] hover:underline cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>Edit handles</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {user?.email && (
                  <div className="flex items-center gap-2.5 p-3 rounded-xl bg-cream border border-card-border">
                    <Mail className="w-4 h-4 text-slate shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate">
                        Email
                      </p>
                      <p className="font-medium text-charcoal truncate">{user.email}</p>
                    </div>
                  </div>
                )}

                {profile.phoneNumber && (
                  <div className="flex items-center gap-2.5 p-3 rounded-xl bg-cream border border-card-border">
                    <Phone className="w-4 h-4 text-slate shrink-0" />
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate">
                        Phone
                      </p>
                      <p className="font-medium text-charcoal truncate">
                        {[profile.phoneCountryCode, profile.phoneNumber].filter(Boolean).join(' ')}
                      </p>
                    </div>
                  </div>
                )}

                {activeHandles.map((h) => (
                  <a
                    key={h.label}
                    href={h.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 p-3 rounded-xl bg-cream border border-card-border hover:border-[#0066D6]/45 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-slate">
                        {h.label}
                      </p>
                      <p className="font-medium text-charcoal truncate">{h.display}</p>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-slate shrink-0" />
                  </a>
                ))}
              </div>

              {activeHandles.length === 0 && !profile.phoneNumber && (
                <p className="text-xs text-slate">
                  No social handles added yet. Click Edit handles to add LinkedIn, GitHub, X, or your website.
                </p>
              )}
            </section>

            {/* 5. NOTES */}
            <section className="bg-card-white border border-card-border rounded-2xl p-5 sm:p-6 shadow-xs space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <StickyNote className="w-4 h-4 text-[#0066D6]" />
                  <h2 className="text-sm font-bold text-charcoal">Notes</h2>
                </div>
                <span className="text-[11px] text-slate">Personal context &amp; reminders</span>
              </div>

              <textarea
                rows={4}
                value={notesDraft}
                onChange={(e) => setNotesDraft(e.target.value)}
                placeholder="Keep personal notes about your applications, story angles, references, or target programmes..."
                className="w-full rounded-xl bg-cream border border-card-border p-3.5 text-xs text-charcoal placeholder:text-slate/55 focus:outline-none focus:border-[#0066D6] resize-y"
              />

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={async () => {
                    await persistAndReport({ profilePatch: { notes: notesDraft } }, 'Notes saved');
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0066D6] hover:bg-[#0052B0] text-white text-xs font-semibold transition-colors cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Save notes</span>
                </button>
              </div>
            </section>
          </div>
        )}
      </div>

      {/* ── MODAL: EDIT GOALS ───────────────────────────────── */}
      {editingGoals && (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-charcoal">Edit Goals &amp; Interests</h3>
              <button
                type="button"
                onClick={() => setEditingGoals(false)}
                className="p-1.5 rounded-lg hover:bg-cream-fill text-slate cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate">
                Goal Categories
              </p>
              <div className="flex flex-wrap gap-2">
                {GOAL_TRACKS.map((track) => {
                  const active = profile.goalCategories.includes(track.id);
                  return (
                    <button
                      key={track.id}
                      type="button"
                      onClick={() => {
                        const next = active
                          ? profile.goalCategories.filter((c) => c !== track.id)
                          : [...profile.goalCategories, track.id];
                        updateProfile({ goalCategories: next });
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#0066D6] text-white border-[#0066D6]'
                          : 'bg-cream text-charcoal border-card-border hover:border-[#8CCCF2]'
                      }`}
                    >
                      {track.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate">
                Opportunity Interests
              </p>
              <div className="flex flex-wrap gap-1.5">
                {OPPORTUNITY_CHOICES.map((opp) => {
                  const active = profile.opportunityTypes.includes(opp);
                  return (
                    <button
                      key={opp}
                      type="button"
                      onClick={() => {
                        const next = active
                          ? profile.opportunityTypes.filter((o) => o !== opp)
                          : [...profile.opportunityTypes, opp];
                        updateProfile({ opportunityTypes: next });
                      }}
                      className={`px-2.5 py-1 rounded-lg text-xs font-medium border cursor-pointer transition-colors ${
                        active
                          ? 'bg-[#E5F3FC] text-[#004B9E] border-[#0066D6]'
                          : 'bg-white text-slate border-card-border hover:border-[#8CCCF2]'
                      }`}
                    >
                      {opp}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate mb-1">
                Goal Note
              </label>
              <textarea
                rows={3}
                value={profile.customGoalNote}
                onChange={(e) => updateProfile({ customGoalNote: e.target.value })}
                className="input-field resize-none"
                placeholder="Describe what you're aiming for..."
              />
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingGoals(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-cream-fill text-charcoal cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={async () => {
                  const synthesized = [
                    profile.goalCategories.length
                      ? `Focus: ${profile.goalCategories.join(', ')}`
                      : '',
                    profile.opportunityTypes.length
                      ? `Opportunities: ${profile.opportunityTypes.join(', ')}`
                      : '',
                    profile.customGoalNote,
                  ]
                    .filter(Boolean)
                    .join(' · ');
                  const ok = await persistAndReport({ profilePatch: { goals: synthesized } }, 'Goals updated');
                  if (ok) setEditingGoals(false);
                }}
                className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#0066D6] hover:bg-[#0052B0] text-white transition-colors cursor-pointer"
              >
                Save Goals
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: EDIT HANDLES ─────────────────────────────── */}
      {editingHandles && (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-charcoal">Edit Handles</h3>
              <button
                type="button"
                onClick={() => setEditingHandles(false)}
                className="p-1.5 rounded-lg hover:bg-cream-fill text-slate cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-slate mb-1">LinkedIn URL</label>
                <input
                  value={profile.linkedinUrl}
                  onChange={(e) => updateProfile({ linkedinUrl: e.target.value })}
                  className="input-field"
                  placeholder="https://www.linkedin.com/in/..."
                />
              </div>
              {HANDLE_LABELS.map((h) => (
                <div key={h.key}>
                  <label className="block text-xs font-medium text-slate mb-1">{h.label}</label>
                  <input
                    value={profile.socialProfiles?.[h.key] || ''}
                    onChange={(e) =>
                      updateProfile({
                        socialProfiles: {
                          ...profile.socialProfiles,
                          [h.key]: e.target.value,
                        },
                      })
                    }
                    className="input-field"
                    placeholder={h.placeholder}
                  />
                </div>
              ))}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingHandles(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-cream-fill text-charcoal cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={async () => {
                  const ok = await persistAndReport(undefined, 'Handles saved');
                  if (ok) setEditingHandles(false);
                }}
                className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#0066D6] hover:bg-[#0052B0] text-white transition-colors cursor-pointer"
              >
                Save Handles
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: ADD / EDIT EXPERIENCE ────────────────────── */}
      {editingExp && (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-charcoal">
                {isNewExp ? 'Add experience' : 'Edit experience'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingExp(null)}
                className="p-1.5 rounded-lg hover:bg-cream-fill text-slate cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <input
                value={editingExp.title}
                onChange={(e) => setEditingExp({ ...editingExp, title: e.target.value })}
                className="input-field"
                placeholder="Role / Title"
              />
              <input
                value={editingExp.organization}
                onChange={(e) => setEditingExp({ ...editingExp, organization: e.target.value })}
                className="input-field"
                placeholder="Organization"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={editingExp.startDate}
                  onChange={(e) => setEditingExp({ ...editingExp, startDate: e.target.value })}
                  className="input-field"
                  placeholder="Start date"
                />
                <input
                  value={editingExp.endDate}
                  onChange={(e) => setEditingExp({ ...editingExp, endDate: e.target.value })}
                  className="input-field"
                  placeholder="End date"
                />
              </div>
              <textarea
                rows={3}
                value={editingExp.description}
                onChange={(e) => setEditingExp({ ...editingExp, description: e.target.value })}
                className="input-field resize-none"
                placeholder="Description..."
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              {!isNewExp ? (
                <button
                  type="button"
                  onClick={async () => {
                    const nextList = profile.experiences.filter((x) => x.id !== editingExp.id);
                    const ok = await persistAndReport({ profilePatch: { experiences: nextList } }, 'Removed');
                    if (ok) setEditingExp(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              ) : (
                <div />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingExp(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-cream-fill text-charcoal cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!editingExp.title.trim()}
                  onClick={async () => {
                    const nextList = isNewExp
                      ? [...profile.experiences, editingExp]
                      : profile.experiences.map((x) => (x.id === editingExp.id ? editingExp : x));
                    const ok = await persistAndReport({ profilePatch: { experiences: nextList } }, 'Experience saved');
                    if (ok) setEditingExp(null);
                  }}
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#0066D6] hover:bg-[#0052B0] text-white disabled:opacity-50 transition-colors cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: ADD / EDIT EDUCATION ─────────────────────── */}
      {editingEdu && (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-charcoal">
                {isNewEdu ? 'Add education' : 'Edit education'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingEdu(null)}
                className="p-1.5 rounded-lg hover:bg-cream-fill text-slate cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <input
                value={editingEdu.degree}
                onChange={(e) => setEditingEdu({ ...editingEdu, degree: e.target.value })}
                className="input-field"
                placeholder="Degree / Programme"
              />
              <input
                value={editingEdu.institution}
                onChange={(e) => setEditingEdu({ ...editingEdu, institution: e.target.value })}
                className="input-field"
                placeholder="Institution"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  value={editingEdu.startDate}
                  onChange={(e) => setEditingEdu({ ...editingEdu, startDate: e.target.value })}
                  className="input-field"
                  placeholder="Start date"
                />
                <input
                  value={editingEdu.endDate}
                  onChange={(e) => setEditingEdu({ ...editingEdu, endDate: e.target.value })}
                  className="input-field"
                  placeholder="End date"
                />
              </div>
              <textarea
                rows={2}
                value={editingEdu.description}
                onChange={(e) => setEditingEdu({ ...editingEdu, description: e.target.value })}
                className="input-field resize-none"
                placeholder="Details..."
              />
            </div>

            <div className="flex items-center justify-between pt-1">
              {!isNewEdu ? (
                <button
                  type="button"
                  onClick={async () => {
                    const nextList = profile.educations.filter((x) => x.id !== editingEdu.id);
                    const ok = await persistAndReport({ profilePatch: { educations: nextList } }, 'Removed');
                    if (ok) setEditingEdu(null);
                  }}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-red-600 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              ) : (
                <div />
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setEditingEdu(null)}
                  className="px-4 py-2 rounded-xl text-xs font-semibold bg-cream-fill text-charcoal cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!editingEdu.degree.trim()}
                  onClick={async () => {
                    const nextList = isNewEdu
                      ? [...profile.educations, editingEdu]
                      : profile.educations.map((x) => (x.id === editingEdu.id ? editingEdu : x));
                    const ok = await persistAndReport({ profilePatch: { educations: nextList } }, 'Education saved');
                    if (ok) setEditingEdu(null);
                  }}
                  className="px-5 py-2 rounded-xl text-xs font-semibold bg-[#0066D6] hover:bg-[#0052B0] text-white disabled:opacity-50 transition-colors cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
