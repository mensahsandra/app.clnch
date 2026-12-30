import {
  useState,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  type DragEvent,
  type ChangeEvent,
} from 'react';
import { useNavigate } from 'react-router-dom';
import { getValidAccessToken } from '../services/supabase';
import {
  Upload,
  Check,
  ChevronRight,
  ChevronDown,
  Briefcase,
  GraduationCap,
  Pencil,
  Lock,
  Search,
  X,
  Plus,
  Loader2,
  Trash2,
  Clock,
  FileText,
  UserCheck,
  Lightbulb,
  Mic,
  Award,
  Rocket,
  Globe,
  Compass,
  BookOpen,
  Sparkles,
  ArrowLeft,
  AlertCircle,
  ExternalLink,
  Camera,
} from 'lucide-react';
import {
  useOnboarding,
  ONBOARDING_STEPS,
  type ProfileExperience,
  type ProfileEducation,
  type SocialProfiles,
} from '../context/OnboardingContext';
import OrgLogoBadge from '../components/OrgLogoBadge';
import ClnchMemberCard from '../components/ClnchMemberCard';
import { resizeImageToDataUrl } from '../utils/imageResize';
import { resolvePublicHandle, sanitizePublicHandle } from '../utils/publicProfile';
import { useAuth } from '../context/AuthContext';
import { analytics } from '../services/analytics';

interface CountryOption {
  code: string;
  name: string;
  dial: string;
  flag: string;
}

const COUNTRIES: CountryOption[] = [
  { code: 'GH', name: 'Ghana', dial: '+233', flag: '🇬🇭' },
  { code: 'NG', name: 'Nigeria', dial: '+234', flag: '🇳🇬' },
  { code: 'KE', name: 'Kenya', dial: '+254', flag: '🇰🇪' },
  { code: 'ZA', name: 'South Africa', dial: '+27', flag: '🇿🇦' },
  { code: 'EG', name: 'Egypt', dial: '+20', flag: '🇪🇬' },
  { code: 'RW', name: 'Rwanda', dial: '+250', flag: '🇷🇼' },
  { code: 'ET', name: 'Ethiopia', dial: '+251', flag: '🇪🇹' },
  { code: 'TZ', name: 'Tanzania', dial: '+255', flag: '🇹🇿' },
  { code: 'UG', name: 'Uganda', dial: '+256', flag: '🇺🇬' },
  { code: 'SN', name: 'Senegal', dial: '+221', flag: '🇸🇳' },
  { code: 'MA', name: 'Morocco', dial: '+212', flag: '🇲🇦' },
  { code: 'CI', name: "Côte d'Ivoire", dial: '+225', flag: '🇨🇮' },
  { code: 'GB', name: 'United Kingdom', dial: '+44', flag: '🇬🇧' },
  { code: 'US', name: 'United States', dial: '+1', flag: '🇺🇸' },
  { code: 'CA', name: 'Canada', dial: '+1', flag: '🇨🇦' },
  { code: 'DE', name: 'Germany', dial: '+49', flag: '🇩🇪' },
  { code: 'FR', name: 'France', dial: '+33', flag: '🇫🇷' },
  { code: 'NL', name: 'Netherlands', dial: '+31', flag: '🇳🇱' },
  { code: 'ES', name: 'Spain', dial: '+34', flag: '🇪🇸' },
  { code: 'IT', name: 'Italy', dial: '+39', flag: '🇮🇹' },
  { code: 'CH', name: 'Switzerland', dial: '+41', flag: '🇨🇭' },
  { code: 'SE', name: 'Sweden', dial: '+46', flag: '🇸🇪' },
  { code: 'BE', name: 'Belgium', dial: '+32', flag: '🇧🇪' },
  { code: 'PT', name: 'Portugal', dial: '+351', flag: '🇵🇹' },
  { code: 'IE', name: 'Ireland', dial: '+353', flag: '🇮🇪' },
  { code: 'IN', name: 'India', dial: '+91', flag: '🇮🇳' },
  { code: 'SG', name: 'Singapore', dial: '+65', flag: '🇸🇬' },
  { code: 'AE', name: 'United Arab Emirates', dial: '+971', flag: '🇦🇪' },
  { code: 'AU', name: 'Australia', dial: '+61', flag: '🇦🇺' },
  { code: 'BR', name: 'Brazil', dial: '+55', flag: '🇧🇷' },
  { code: 'JP', name: 'Japan', dial: '+81', flag: '🇯🇵' },
  { code: 'KR', name: 'South Korea', dial: '+82', flag: '🇰🇷' },
];

const SOCIAL_PLATFORMS: Array<{
  key: keyof SocialProfiles;
  label: string;
  prefix: string;
  placeholder: string;
}> = [
  { key: 'x', label: 'X', prefix: 'x.com/', placeholder: 'username' },
  { key: 'instagram', label: 'Instagram', prefix: 'instagram.com/', placeholder: 'username' },
  { key: 'youtube', label: 'YouTube', prefix: 'youtube.com/@', placeholder: 'channel' },
  { key: 'tiktok', label: 'TikTok', prefix: 'tiktok.com/@', placeholder: 'username' },
  { key: 'github', label: 'GitHub', prefix: 'github.com/', placeholder: 'username' },
  { key: 'scholar', label: 'Google Scholar', prefix: 'scholar.google.com/', placeholder: 'username or user ID' },
  { key: 'website', label: 'Website', prefix: 'https://', placeholder: 'yoursite.com' },
];

function normalizeSocialHandle(key: keyof SocialProfiles, raw: string): string {
  let val = raw.trim();
  if (!val) return '';
  if (key === 'website') {
    return val.replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  }
  if (key === 'scholar') {
    const userMatch = val.match(/[?&]user=([^&]+)/i);
    if (userMatch?.[1]) return userMatch[1];
    return val.replace(/^https?:\/\/(www\.)?scholar\.google\.[^/]+\/?/i, '').replace(/\/+$/, '');
  }
  if (key === 'x') {
    val = val.replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, '');
  } else if (key === 'instagram') {
    val = val.replace(/^https?:\/\/(www\.)?instagram\.com\//i, '');
  } else if (key === 'youtube') {
    val = val.replace(/^https?:\/\/(www\.)?(youtube\.com\/(c\/|channel\/|user\/|@)?|youtu\.be\/)/i, '');
  } else if (key === 'tiktok') {
    val = val.replace(/^https?:\/\/(www\.)?tiktok\.com\/@?/i, '');
  } else if (key === 'github') {
    val = val.replace(/^https?:\/\/(www\.)?github\.com\//i, '');
  }
  return val.replace(/^@+/, '').split(/[?#]/)[0].replace(/\/+$/, '');
}

interface GoalCategoryDef {
  id: string;
  label: string;
  description: string;
  icon: typeof Briefcase;
  nestedHeading: string;
  options: Array<{
    id: string;
    label: string;
    description: string;
    icon: typeof Briefcase;
  }>;
}

const GOAL_CATEGORIES: GoalCategoryDef[] = [
  {
    id: 'career',
    label: 'Career & Work',
    description: 'Full-time roles, contracts, freelance, and advisory opportunities',
    icon: Briefcase,
    nestedHeading: 'Career-wise opportunities',
    options: [
      { id: 'Part-Time', label: 'Part-Time', description: 'Flexible roles in your field', icon: Clock },
      { id: 'Full-Time', label: 'Full-Time', description: 'High-value permanent positions', icon: Briefcase },
      { id: 'Contracts', label: 'Contracts', description: 'Fixed-term project work', icon: FileText },
      { id: 'Freelance', label: 'Freelance', description: 'Independent consulting work', icon: UserCheck },
      { id: 'Advisory', label: 'Advisory', description: 'Advise companies in your field', icon: Lightbulb },
      { id: 'Internships', label: 'Internships', description: 'Industry placements & graduate roles', icon: Compass },
    ],
  },
  {
    id: 'school',
    label: 'School & Academic',
    description: 'Scholarships, fellowships, graduate programmes, and research',
    icon: GraduationCap,
    nestedHeading: 'School & academic opportunities',
    options: [
      { id: 'Scholarships', label: 'Scholarships', description: 'Funded undergraduate & graduate awards', icon: Award },
      { id: 'Fellowships', label: 'Fellowships', description: 'Policy, leadership & research fellowships', icon: Sparkles },
      { id: "Master's & PhD Programmes", label: "Master's & PhD Programmes", description: 'Degree & doctoral admissions', icon: GraduationCap },
      { id: 'Summer Schools', label: 'Summer Schools', description: 'Short intensive academic programmes', icon: BookOpen },
      { id: 'Research Grants', label: 'Research Grants', description: 'Thesis, lab & academic funding', icon: Globe },
    ],
  },
  {
    id: 'ventures',
    label: 'Ventures & Funding',
    description: 'Accelerators, startup grants, competitions, and founder support',
    icon: Rocket,
    nestedHeading: 'Ventures & funding opportunities',
    options: [
      { id: 'Accelerators', label: 'Accelerators', description: 'Cohort-based startup programmes', icon: Rocket },
      { id: 'Grants', label: 'Grants', description: 'Non-dilutive innovation & impact funding', icon: Award },
      { id: 'Competitions', label: 'Competitions & Prizes', description: 'Pitch challenges & innovation awards', icon: Sparkles },
    ],
  },
  {
    id: 'events',
    label: 'Events & Speaking',
    description: 'Conferences, industry summits, residencies, and community',
    icon: Mic,
    nestedHeading: 'Events & community opportunities',
    options: [
      { id: 'Speaking Events', label: 'Speaking Events', description: 'Conferences and industry events', icon: Mic },
      { id: 'Conferences & Summits', label: 'Conferences & Summits', description: 'Curated fellowships & peer gatherings', icon: Globe },
      { id: 'Residencies', label: 'Residencies', description: 'Focused creative & technical cohorts', icon: Compass },
    ],
  },
  {
    id: 'other',
    label: 'Other Goals',
    description: 'Custom milestones or other opportunities you are pursuing',
    icon: Plus,
    nestedHeading: 'Describe your custom goal',
    options: [],
  },
];

interface CityResult {
  name: string;
  region: string;
  country: string;
  countryCode: string;
  displayLabel: string;
}

function makeLocalId(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve(commaIdx >= 0 ? result.slice(commaIdx + 1) : result);
    };
    reader.onerror = () => reject(new Error('Failed to read file'));
    reader.readAsDataURL(file);
  });
}

const CONFETTI_PIECES = Array.from({ length: 34 }, (_, idx) => {
  const colors = ['#0066D6', '#00b4d8', '#14e8c4', '#0066eb', '#ffffff'];
  return {
    id: idx,
    left: `${(idx * 29) % 100}%`,
    delay: `${((idx * 17) % 30) / 10}s`,
    duration: `${3.6 + ((idx * 13) % 24) / 10}s`,
    rotate: `${(idx * 47) % 360}deg`,
    color: colors[idx % colors.length],
    width: idx % 3 === 0 ? 9 : 7,
    height: idx % 2 === 0 ? 4 : 6,
  };
});

export default function OnboardingWizard() {
  const { profile, step, setStep, updateProfile, saveProfile } = useOnboarding();
  const { user } = useAuth();
  const navigate = useNavigate();

  const fileInputRef = useRef<HTMLInputElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [parsingCv, setParsingCv] = useState(false);
  const [cvError, setCvError] = useState<string | null>(null);
  const [cvSaveError, setCvSaveError] = useState<string | null>(null);
  const [retryingCvSave, setRetryingCvSave] = useState(false);
  const [cvSavedOk, setCvSavedOk] = useState<boolean>(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [savingStep, setSavingStep] = useState(false);
  const [finishError, setFinishError] = useState<string | null>(null);
  const [stepSyncWarning, setStepSyncWarning] = useState<string | null>(null);

  // Step 2: active social platform inputs
  const [openSocialKeys, setOpenSocialKeys] = useState<Array<keyof SocialProfiles>>(() => {
    const keys: Array<keyof SocialProfiles> = [];
    for (const p of SOCIAL_PLATFORMS) {
      if (profile.socialProfiles?.[p.key]) keys.push(p.key);
    }
    return keys;
  });
  const [countryDialOpen, setCountryDialOpen] = useState(false);

  // Step 3: Experience / Education modal editor
  const [editingExp, setEditingExp] = useState<ProfileExperience | null>(null);
  const [isNewExp, setIsNewExp] = useState(false);
  const [editingEdu, setEditingEdu] = useState<ProfileEducation | null>(null);
  const [isNewEdu, setIsNewEdu] = useState(false);

  // Step 4: Member card headline edit + policy viewer modal
  const [editingMemberHeadline, setEditingMemberHeadline] = useState(false);
  const [memberRoleDraft, setMemberRoleDraft] = useState(
    profile.roleType || profile.experiences[0]?.title || ''
  );
  const [memberOrgDraft, setMemberOrgDraft] = useState(
    profile.experiences[0]?.organization || ''
  );
  const [policyModal, setPolicyModal] = useState<'privacy' | 'terms' | null>(null);

  // Step 5: Country & Town/City modals
  const [countryModalOpen, setCountryModalOpen] = useState(false);
  const [countryQuery, setCountryQuery] = useState('');
  const [cityModalOpen, setCityModalOpen] = useState(false);
  const [cityQuery, setCityQuery] = useState('');
  const [cityResults, setCityResults] = useState<CityResult[]>([]);
  const [citySearching, setCitySearching] = useState(false);
  const [cityError, setCityError] = useState<string | null>(null);

  const totalSteps = ONBOARDING_STEPS.length; // 7
  const safeStep = Math.max(0, Math.min(step || 0, totalSteps - 1));

  useEffect(() => {
    analytics.trackOnboardingEvent('step_viewed', {
      step_number: safeStep + 1,
      step_name: ONBOARDING_STEPS[safeStep],
    });
  }, [safeStep]);

  // Keep member card drafts synced when CV parses
  useEffect(() => {
    if (!memberRoleDraft && (profile.roleType || profile.experiences[0]?.title)) {
      setMemberRoleDraft(profile.roleType || profile.experiences[0]?.title || '');
    }
    if (!memberOrgDraft && profile.experiences[0]?.organization) {
      setMemberOrgDraft(profile.experiences[0]?.organization || '');
    }
  }, [profile.roleType, profile.experiences, memberRoleDraft, memberOrgDraft]);

  // Open social inputs if CV extracted them
  useEffect(() => {
    const detected: Array<keyof SocialProfiles> = [];
    for (const p of SOCIAL_PLATFORMS) {
      if (profile.socialProfiles?.[p.key]) detected.push(p.key);
    }
    if (detected.length > 0) {
      setOpenSocialKeys((prev) => Array.from(new Set([...prev, ...detected])));
    }
  }, [profile.socialProfiles]);

  const firstName =
    profile.firstName ||
    profile.preferredName ||
    profile.fullName.trim().split(/\s+/)[0] ||
    user?.email?.split('@')[0] ||
    '';

  const fullName =
    profile.fullName ||
    [profile.firstName, profile.lastName].filter(Boolean).join(' ').trim() ||
    firstName;

  const initials = useMemo(() => {
    const parts = fullName.trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return 'CL';
  }, [fullName]);

  const activeDialCountry = useMemo(() => {
    return (
      COUNTRIES.find((c) => c.dial === profile.phoneCountryCode) ||
      COUNTRIES.find((c) => c.code === profile.countryCode) ||
      COUNTRIES[0]
    );
  }, [profile.phoneCountryCode, profile.countryCode]);

  const resolvedCountry = useMemo(() => {
    if (!profile.country && !profile.countryCode) return COUNTRIES[0];
    return (
      COUNTRIES.find(
        (c) =>
          (profile.countryCode && c.code.toLowerCase() === profile.countryCode.toLowerCase()) ||
          (profile.country && c.name.toLowerCase() === profile.country.toLowerCase())
      ) || {
        code: (profile.countryCode || profile.country.slice(0, 2) || 'GH').toUpperCase(),
        name: profile.country || 'Ghana',
        dial: profile.phoneCountryCode || '+233',
        flag: '🌍',
      }
    );
  }, [profile.country, profile.countryCode, profile.phoneCountryCode]);

  const goToStep = useCallback(
    async (nextStep: number) => {
      setSavingStep(true);
      setStepSyncWarning(null);
      setStep(nextStep);
      const res = await saveProfile({ step: nextStep });
      if (!res.ok) {
        setStepSyncWarning(
          res.error || 'Could not sync this step to your account yet. We will retry when you finish.'
        );
      }
      setSavingStep(false);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    },
    [setStep, saveProfile]
  );

  // ── Step 1: CV Upload & Parsing ─────────────────────────
  const handleCvFile = async (file: File) => {
    setCvError(null);
    setCvSaveError(null);
    setCvSavedOk(false);
    if (file.size > 10 * 1024 * 1024) {
      setCvError('File exceeds 10 MB limit. Please upload a smaller PDF.');
      return;
    }

    const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
    const isText =
      file.type.startsWith('text/') ||
      file.name.toLowerCase().endsWith('.txt') ||
      file.name.toLowerCase().endsWith('.md');

    if (!isPdf && !isText) {
      setCvError('Please upload a PDF resume (up to 10 MB).');
      return;
    }

    setParsingCv(true);
    try {
      let body: Record<string, string> = {
        fileName: file.name,
        mimeType: isPdf ? 'application/pdf' : 'text/plain',
      };

      if (isPdf) {
        body.dataBase64 = await fileToBase64(file);
      } else {
        body.textContent = await file.text();
      }

      const token = await getValidAccessToken();
      if (!token) {
        throw new Error('Please sign in again before uploading and parsing your resume.');
      }

      const res = await fetch('/api/profile/parse-cv', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });

      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || 'Could not parse your resume. Please try again.');
      }

      const parsed = payload.data || payload.parsed || {};
      const parsedFirst = parsed.firstName || '';
      const parsedLast = parsed.lastName || '';
      const parsedFull =
        parsed.fullName || [parsedFirst, parsedLast].filter(Boolean).join(' ').trim();

      const mappedExperiences: ProfileExperience[] = Array.isArray(parsed.experiences)
        ? parsed.experiences.map((exp: any, i: number) => ({
            id: makeLocalId(`exp-${i}`),
            title: String(exp.title || ''),
            organization: String(exp.organization || ''),
            startDate: String(exp.startDate || ''),
            endDate: String(exp.endDate || ''),
            description: String(exp.description || ''),
          }))
        : [];

      const mappedEducations: ProfileEducation[] = Array.isArray(parsed.educations)
        ? parsed.educations.map((edu: any, i: number) => ({
            id: makeLocalId(`edu-${i}`),
            degree: String(edu.degree || ''),
            institution: String(edu.institution || ''),
            startDate: String(edu.startDate || ''),
            endDate: String(edu.endDate || ''),
            description: String(edu.description || ''),
          }))
        : [];

      const matchedCountry = COUNTRIES.find(
        (c) =>
          (parsed.countryCode && c.code.toLowerCase() === String(parsed.countryCode).toLowerCase()) ||
          (parsed.country && c.name.toLowerCase() === String(parsed.country).toLowerCase())
      );

      const normalizedSocials: SocialProfiles = {};
      if (parsed.socialProfiles && typeof parsed.socialProfiles === 'object') {
        for (const p of SOCIAL_PLATFORMS) {
          const rawVal = parsed.socialProfiles[p.key];
          if (typeof rawVal === 'string' && rawVal.trim()) {
            normalizedSocials[p.key] = normalizeSocialHandle(p.key, rawVal);
          }
        }
      }

      const patch = {
        firstName: parsedFirst,
        lastName: parsedLast,
        fullName: parsedFull,
        preferredName: parsedFirst,
        phoneCountryCode: parsed.phoneCountryCode || matchedCountry?.dial || profile.phoneCountryCode,
        phoneNumber: parsed.phoneNumber || '',
        linkedinUrl: parsed.linkedinUrl || '',
        socialProfiles: normalizedSocials,
        country: parsed.country || matchedCountry?.name || '',
        countryCode: parsed.countryCode || matchedCountry?.code || '',
        city: parsed.city || '',
        region: parsed.region || '',
        roleType: parsed.headline || mappedExperiences[0]?.title || '',
        background: parsed.background || '',
        experiences: mappedExperiences,
        educations: mappedEducations,
        skills: Array.isArray(parsed.skills) ? parsed.skills : [],
        cvFileName: file.name,
        cvUploadedAt: new Date().toISOString(),
      };

      updateProfile(patch);
      setMemberRoleDraft(patch.roleType || mappedExperiences[0]?.title || '');
      setMemberOrgDraft(mappedExperiences[0]?.organization || '');
      const saveRes = await saveProfile({ profilePatch: patch });
      if (!saveRes.ok) {
        setCvSavedOk(false);
        setCvSaveError(
          saveRes.error ||
            'Resume parsed and kept locally, but saving to your account failed.'
        );
      } else {
        setCvSavedOk(true);
        setCvSaveError(null);
      }
    } catch (err) {
      setCvSavedOk(false);
      setCvError(err instanceof Error ? err.message : 'Failed to parse resume');
    } finally {
      setParsingCv(false);
    }
  };

  const handleRetryCvSave = async () => {
    setRetryingCvSave(true);
    try {
      const saveRes = await saveProfile({ profile });
      if (!saveRes.ok) {
        setCvSaveError(
          saveRes.error || 'Could not save your parsed resume details yet. Please retry.'
        );
      } else {
        setCvSaveError(null);
        setCvSavedOk(true);
      }
    } finally {
      setRetryingCvSave(false);
    }
  };

  const onFileInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handleCvFile(file);
    e.target.value = '';
  };

  const onDropFile = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleCvFile(file);
  };

  const handlePhotoFile = async (file: File) => {
    setPhotoError(null);
    if (file.size > 8 * 1024 * 1024) {
      setPhotoError('Photo exceeds 8 MB limit. Please pick a smaller image.');
      return;
    }
    setUploadingPhoto(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file, 640, 0.86);
      updateProfile({ avatarUrl: dataUrl });
    } catch (err) {
      setPhotoError(err instanceof Error ? err.message : 'Could not process image');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const onPhotoInputChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) void handlePhotoFile(file);
    e.target.value = '';
  };

  // ── Step 5: OpenStreetMap / Overture City Search ────────
  useEffect(() => {
    if (!cityModalOpen) return;
    const q = cityQuery.trim();
    if (q.length < 2) {
      setCityResults([]);
      setCityError(null);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setCitySearching(true);
      setCityError(null);
      try {
        const params = new URLSearchParams({
          q,
          country: resolvedCountry.name,
          countryCode: resolvedCountry.code,
        });
        const res = await fetch(`/api/geocode/cities?${params.toString()}`, {
          signal: controller.signal,
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Could not look up places');
        }
        setCityResults(Array.isArray(data.results) ? data.results : []);
      } catch (err: any) {
        if (err?.name !== 'AbortError') {
          setCityError('Could not search places right now. Please try again.');
        }
      } finally {
        setCitySearching(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [cityModalOpen, cityQuery, resolvedCountry.name, resolvedCountry.code]);

  // ── Step 6: Goals & Nested Opportunity Toggles ──────────
  const synthesizeGoalsText = (
    categories: string[],
    oppTypes: string[],
    customNote: string
  ) => {
    const catNames = GOAL_CATEGORIES.filter((c) => categories.includes(c.id)).map((c) => c.label);
    const parts: string[] = [];
    if (catNames.length > 0) parts.push(`Focus: ${catNames.join(', ')}`);
    if (oppTypes.length > 0) parts.push(`Opportunities: ${oppTypes.join(', ')}`);
    if (customNote.trim()) parts.push(customNote.trim());
    return parts.join(' · ');
  };

  const toggleGoalCategory = (catId: string) => {
    const exists = profile.goalCategories.includes(catId);
    const nextCats = exists
      ? profile.goalCategories.filter((c) => c !== catId)
      : [...profile.goalCategories, catId];
    const nextGoals = synthesizeGoalsText(nextCats, profile.opportunityTypes, profile.customGoalNote);
    updateProfile({ goalCategories: nextCats, goals: nextGoals });
  };

  const toggleOpportunityOption = (optId: string) => {
    const exists = profile.opportunityTypes.includes(optId);
    const nextOps = exists
      ? profile.opportunityTypes.filter((o) => o !== optId)
      : [...profile.opportunityTypes, optId];
    const nextGoals = synthesizeGoalsText(profile.goalCategories, nextOps, profile.customGoalNote);
    updateProfile({ opportunityTypes: nextOps, goals: nextGoals });
  };

  const handleFinish = async () => {
    setFinishError(null);
    if (!profile.acceptedPrivacy || !profile.acceptedTerms) {
      setFinishError('Please accept the Privacy Policy and Terms before finishing.');
      return;
    }

    setSavingStep(true);
    try {
      const finalProfile = {
        ...profile,
        acceptedPoliciesAt: profile.acceptedPoliciesAt || new Date().toISOString(),
        goals:
          profile.goals ||
          synthesizeGoalsText(profile.goalCategories, profile.opportunityTypes, profile.customGoalNote),
      };

      const saveRes = await saveProfile({
        completed: true,
        step: totalSteps - 1,
        profile: finalProfile,
      });

      if (!saveRes.ok || !saveRes.state?.completed) {
        setFinishError(
          saveRes.error ||
            'Could not save and confirm your profile with Supabase. Your details are still here—please retry.'
        );
        return;
      }

      analytics.trackOnboardingEvent('completed', {
        steps_total: totalSteps,
        opportunity_types_count: finalProfile.opportunityTypes.length,
        goal_categories_count: finalProfile.goalCategories.length,
        has_cv: Boolean(finalProfile.cvFileName),
      });
      analytics.capture('onboarding_completed');

      navigate('/');
    } finally {
      setSavingStep(false);
    }
  };

  // ── Step 7: Confetti Completion Screen ──────────────────
  if (safeStep === 6) {
    return (
      <div
        className="min-h-[100dvh] w-full flex flex-col items-center justify-center px-6 py-12 relative overflow-hidden select-none"
        style={{
          background: 'linear-gradient(155deg, #ecfafe 0%, #c6f4fb 48%, #9ae9f7 100%)',
        }}
      >
        <style>{`
          @keyframes clnch-confetti-fall {
            0% { transform: translateY(-10vh) rotate(0deg); opacity: 0; }
            15% { opacity: 1; }
            85% { opacity: 1; }
            100% { transform: translateY(105vh) rotate(540deg); opacity: 0; }
          }
        `}</style>

        {/* Confetti Particles */}
        <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
          {CONFETTI_PIECES.map((piece) => (
            <span
              key={piece.id}
              style={{
                position: 'absolute',
                left: piece.left,
                top: '-12px',
                width: `${piece.width}px`,
                height: `${piece.height}px`,
                backgroundColor: piece.color,
                borderRadius: '2px',
                transform: `rotate(${piece.rotate})`,
                animation: `clnch-confetti-fall ${piece.duration} linear ${piece.delay} infinite`,
              }}
            />
          ))}
        </div>

        <div className="relative z-10 max-w-md w-full text-center flex flex-col items-center">
          {/* Party Popper Icon */}
          <div className="mb-6 flex items-center justify-center">
            <svg width="64" height="64" viewBox="0 0 64 64" fill="none" aria-hidden="true">
              <path
                d="M14 50L25 22L42 39L14 50Z"
                fill="#28C8F4"
                stroke="#0066D6"
                strokeWidth="3"
                strokeLinejoin="round"
              />
              <path d="M21 32L32 43" stroke="#0066D6" strokeWidth="2.5" strokeLinecap="round" />
              <path d="M18 40L24 46" stroke="#0066D6" strokeWidth="2.5" strokeLinecap="round" />
              <path
                d="M36 16C39 12 43 13 44 17C45 21 49 20 51 17"
                stroke="#0066D6"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M42 29C47 26 51 28 53 31"
                stroke="#18A4E0"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <path
                d="M29 14C28 10 30 7 33 6"
                stroke="#14D6B8"
                strokeWidth="3"
                strokeLinecap="round"
              />
              <circle cx="48" cy="11" r="2.5" fill="#0066D6" />
              <circle cx="53" cy="24" r="2.5" fill="#18A4E0" />
              <circle cx="37" cy="24" r="2" fill="#28C8F4" />
            </svg>
          </div>

          <h1 className="font-editorial text-[42px] sm:text-[48px] leading-[1.08] tracking-[-0.02em] text-[#05283d] mb-4">
            You&apos;re in, {firstName || 'friend'}.
          </h1>

          <p className="text-[15px] text-[#174861] leading-relaxed max-w-sm mb-8">
            One profile, built around your experience. CLNCH now organizes opportunities, scholarships,
            and work that fit your goals and your life.
          </p>

          {finishError && (
            <div className="w-full max-w-[360px] mb-4 rounded-xl bg-[#fef2f2] border border-[#fecaca] p-3.5 text-left text-xs text-[#991b1b] flex items-start gap-2.5">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="flex-1 space-y-1">
                <p className="font-semibold">Could not finish setup</p>
                <p className="leading-relaxed">{finishError}</p>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleFinish()}
            disabled={savingStep}
            className="w-full max-w-[320px] py-3.5 px-8 rounded-full bg-[#0066D6] hover:bg-[#0052B0] text-white font-semibold text-sm transition-all cursor-pointer active:scale-[0.98] flex items-center justify-center gap-2 shadow-sm disabled:opacity-60"
          >
            {savingStep ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : finishError ? (
              'Retry & Finish'
            ) : (
              'Continue'
            )}
          </button>

          {finishError && (
            <button
              type="button"
              disabled={savingStep}
              onClick={() => {
                setFinishError(null);
                setStep(5);
              }}
              className="mt-3 text-xs font-medium text-[#0066D6] underline hover:no-underline cursor-pointer"
            >
              Review my answers
            </button>
          )}
        </div>
      </div>
    );
  }

  const canContinueStep0 = Boolean(profile.cvFileName) && !parsingCv;
  const canContinueStep1 = Boolean(profile.firstName.trim()) && Boolean(profile.lastName.trim());
  const canContinueStep2 = profile.experiences.length > 0 || profile.educations.length > 0;
  const canContinueStep3 = profile.acceptedPrivacy && profile.acceptedTerms;
  const canContinueStep4 = Boolean(resolvedCountry.name) && Boolean(profile.city.trim());
  const canContinueStep5 =
    profile.goalCategories.length > 0 ||
    profile.opportunityTypes.length > 0 ||
    profile.customGoalNote.trim().length > 0;

  const liveCardHeadline =
    profile.roleType ||
    memberRoleDraft ||
    profile.experiences[0]?.title ||
    profile.educations[0]?.degree ||
    '';

  const liveCardOrganization =
    memberOrgDraft ||
    profile.experiences[0]?.organization ||
    profile.educations[0]?.institution ||
    (profile.opportunityTypes[0] ? `Exploring ${profile.opportunityTypes[0]}` : '');

  const liveCardLocation = [profile.city, profile.country].filter(Boolean).join(', ');
  const suggestedPublicHandle = resolvePublicHandle(
    profile.publicHandle,
    fullName,
    user?.email
  );

  return (
    <div className="min-h-[100dvh] bg-[#f4f9fc] text-[#062438] flex flex-col items-center px-4 sm:px-6 py-8 sm:py-10 overflow-y-auto">
      <input
        ref={photoInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/*"
        onChange={onPhotoInputChange}
        className="hidden"
      />

      {/* 7-Step Progress Segments */}
      <div className="w-full max-w-[520px] flex items-center gap-2 mb-10 sm:mb-12" aria-label="Onboarding progress">
        {ONBOARDING_STEPS.map((label, idx) => {
          const filled = idx <= safeStep;
          return (
            <div
              key={label}
              title={label}
              className={`h-[3px] flex-1 rounded-full transition-colors duration-300 ${
                filled ? 'bg-[#009CE0]' : 'bg-[#d8e8f0]'
              }`}
            />
          );
        })}
      </div>

      {/* Main Centered Container (expands cleanly on Step 2 to host live two-sided CLNCH card preview) */}
      <div
        className={`w-full flex-1 flex flex-col pb-12 transition-[max-width] duration-200 ${
          safeStep === 1
            ? 'max-w-[960px]'
            : safeStep === 3
            ? 'max-w-[520px]'
            : 'max-w-[490px]'
        }`}
      >
        {stepSyncWarning && (
          <div className="mb-5 rounded-xl bg-[#fef3c7] border border-[#fcd34d] px-3.5 py-2.5 text-xs text-[#92400e] flex items-center justify-between gap-3">
            <span className="leading-snug">{stepSyncWarning}</span>
            <button
              type="button"
              disabled={savingStep}
              onClick={async () => {
                setSavingStep(true);
                const res = await saveProfile({ step: safeStep });
                setSavingStep(false);
                if (res.ok) setStepSyncWarning(null);
              }}
              className="shrink-0 font-semibold underline hover:no-underline cursor-pointer"
            >
              Retry sync
            </button>
          </div>
        )}
        {/* ── STEP 1: UPLOAD RESUME ───────────────────────────── */}
        {safeStep === 0 && (
          <div className="space-y-6 animate-fade-in">
            <div>
              <h1 className="font-editorial text-[34px] sm:text-[38px] leading-[1.12] tracking-[-0.02em] text-[#062438]">
                Let&apos;s build your profile
              </h1>
              <p className="text-[14px] text-[#4a6475] mt-2">
                Upload your resume and we&apos;ll fill in the rest.
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf,.txt,.md,application/pdf,text/plain"
              onChange={onFileInputChange}
              className="hidden"
            />

            <div
              onDragOver={(e) => {
                e.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDropFile}
              onClick={() => !parsingCv && fileInputRef.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if ((e.key === 'Enter' || e.key === ' ') && !parsingCv) {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              className={`bg-white rounded-2xl border-2 border-dashed p-10 sm:p-12 text-center transition-all cursor-pointer select-none ${
                dragging
                  ? 'border-[#0066D6] bg-[#E5F3FC]'
                  : profile.cvFileName
                  ? 'border-[#0066D6]/50 hover:border-[#0066D6]'
                  : 'border-[#c8dce7] hover:border-[#7eb9d1]'
              }`}
            >
              <div className="w-11 h-11 rounded-xl bg-[#E5F3FC] text-[#0066D6] flex items-center justify-center mx-auto mb-4">
                {parsingCv ? (
                  <Loader2 className="w-5 h-5 animate-spin" />
                ) : profile.cvFileName ? (
                  <Check className="w-5 h-5 text-[#0066D6]" />
                ) : (
                  <Upload className="w-5 h-5" />
                )}
              </div>

              {parsingCv ? (
                <>
                  <p className="text-[15px] font-semibold text-[#062438]">Reading your resume...</p>
                  <p className="text-xs text-[#4a6475] mt-1">
                    Extracting your experience, education, and contact details
                  </p>
                </>
              ) : profile.cvFileName ? (
                <>
                  <p className="text-[15px] font-semibold text-[#062438] break-all">
                    {profile.cvFileName}
                  </p>
                  <p
                    className={`text-xs font-medium mt-1 ${
                      cvSaveError ? 'text-[#92400e]' : 'text-[#0066D6]'
                    }`}
                  >
                    {cvSaveError
                      ? 'Resume parsed locally (waiting to save to your account) — click to replace file'
                      : cvSavedOk
                        ? 'Resume parsed and saved to your account — click to replace file'
                        : 'Resume loaded — click to replace file'}
                  </p>
                </>
              ) : (
                <>
                  <p className="text-[15px] font-semibold text-[#062438]">Upload your resume</p>
                  <p className="text-xs text-[#4a6475] mt-1">PDF, up to 10 MB</p>
                </>
              )}
            </div>

            {cvSaveError && (
              <div className="rounded-xl bg-[#fef3c7] border border-[#fcd34d] p-3.5 text-xs text-[#78350f] flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-[#b45309]" />
                <div className="flex-1 space-y-2">
                  <div>
                    <p className="font-semibold">
                      Resume parsed, but saving to your account failed
                    </p>
                    <p className="leading-relaxed mt-0.5">{cvSaveError}</p>
                    <p className="leading-relaxed mt-1 text-[#92400e]">
                      Your extracted profile details are safely kept in your local draft — you do
                      not need to re-upload your resume.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={retryingCvSave}
                      onClick={() => void handleRetryCvSave()}
                      className="px-3 py-1.5 rounded-lg bg-[#0066D6] hover:bg-[#0052B0] text-white font-semibold cursor-pointer disabled:opacity-60"
                    >
                      {retryingCvSave ? 'Retrying save...' : 'Retry save'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void goToStep(1)}
                      className="font-semibold underline hover:no-underline cursor-pointer"
                    >
                      Continue reviewing extracted details
                    </button>
                  </div>
                </div>
              </div>
            )}

            {cvError && (
              <div className="rounded-xl bg-[#fef2f2] border border-[#fecaca] p-3.5 text-xs text-[#991b1b] flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="flex-1 space-y-1.5">
                  <p className="font-semibold">Could not parse resume file</p>
                  <p className="leading-relaxed">{cvError}</p>
                  <button
                    type="button"
                    onClick={() => void goToStep(1)}
                    className="font-semibold underline hover:no-underline cursor-pointer"
                  >
                    Enter my details manually instead
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={!canContinueStep0 || savingStep}
              onClick={() => void goToStep(1)}
              className={`w-full py-3.5 rounded-full text-sm font-semibold transition-all cursor-pointer flex items-center justify-center gap-2 ${
                canContinueStep0
                  ? 'bg-[#0066D6] hover:bg-[#0052B0] text-white shadow-xs'
                  : 'bg-[#8BBCEB] text-white/95 cursor-not-allowed'
              }`}
            >
              {savingStep ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Continue'}
            </button>
          </div>
        )}

        {/* ── STEP 2: YOUR DETAILS + LIVE TWO-SIDED CLNCH CARD ── */}
        {safeStep === 1 && (
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_420px] gap-8 lg:gap-10 items-start animate-fade-in">
            <div className="space-y-6">
              <div>
                <h1 className="font-editorial text-[34px] sm:text-[38px] leading-[1.12] tracking-[-0.02em] text-[#062438]">
                  Your details
                </h1>
                <p className="text-[14px] text-[#4a6475] mt-1.5">
                  Nice to meet you, {(profile.firstName || 'FRIEND').toUpperCase()}.
                </p>
              </div>

              <div className="space-y-4">
                {/* Profile Photo Picker */}
                <div className="rounded-xl bg-white border border-[#d8e7ef] p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {profile.avatarUrl ? (
                      <img
                        src={profile.avatarUrl}
                        alt={fullName || 'Profile photo'}
                        className="w-12 h-12 rounded-full object-cover object-top border border-[#b5dce9] shrink-0"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-[#E5F3FC] border border-[#8CCCF2] text-[#0066D6] flex items-center justify-center font-semibold text-base shrink-0">
                        {initials}
                      </div>
                    )}
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[#062438]">Profile photo</p>
                      <p className="text-[11.5px] text-[#4a6475] truncate">
                        JPG, PNG or WebP · Appears on your CLNCH card
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {profile.avatarUrl && (
                      <button
                        type="button"
                        onClick={() => updateProfile({ avatarUrl: '' })}
                        className="px-2.5 py-1.5 rounded-lg text-[12px] font-medium text-[#4a6475] hover:bg-[#eef6fa] transition-colors cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={uploadingPhoto}
                      onClick={() => photoInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E5F3FC] hover:bg-[#D4ECFA] text-[#004B9E] text-[12px] font-semibold transition-colors cursor-pointer"
                    >
                      {uploadingPhoto ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Camera className="w-3.5 h-3.5" />
                      )}
                      <span>{profile.avatarUrl ? 'Change' : 'Upload'}</span>
                    </button>
                  </div>
                </div>
                {photoError && (
                  <p className="text-xs text-[#991b1b]">{photoError}</p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-[13px] font-medium text-[#1b3b50] mb-1.5">
                      First name
                    </label>
                    <input
                      type="text"
                      value={profile.firstName}
                      onChange={(e) => {
                        const nextFirst = e.target.value;
                        updateProfile({
                          firstName: nextFirst,
                          preferredName: nextFirst,
                          fullName: [nextFirst, profile.lastName].filter(Boolean).join(' ').trim(),
                        });
                      }}
                      placeholder="First name"
                      className="w-full rounded-xl bg-white border border-[#d8e7ef] px-4 py-3 text-[14px] text-[#062438] placeholder:text-[#8ea6b5] focus:outline-none focus:border-[#027ea6]"
                    />
                  </div>

                  <div>
                    <label className="block text-[13px] font-medium text-[#1b3b50] mb-1.5">
                      Last name
                    </label>
                    <input
                      type="text"
                      value={profile.lastName}
                      onChange={(e) => {
                        const nextLast = e.target.value;
                        updateProfile({
                          lastName: nextLast,
                          fullName: [profile.firstName, nextLast].filter(Boolean).join(' ').trim(),
                        });
                      }}
                      placeholder="Last name"
                      className="w-full rounded-xl bg-white border border-[#d8e7ef] px-4 py-3 text-[14px] text-[#062438] placeholder:text-[#8ea6b5] focus:outline-none focus:border-[#027ea6]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-[#1b3b50] mb-1.5">
                    Headline or current role
                  </label>
                  <input
                    type="text"
                    value={profile.roleType}
                    onChange={(e) => {
                      const val = e.target.value;
                      setMemberRoleDraft(val);
                      updateProfile({ roleType: val });
                    }}
                    placeholder="e.g. Energy Systems Researcher, Product Builder"
                    className="w-full rounded-xl bg-white border border-[#d8e7ef] px-4 py-3 text-[14px] text-[#062438] placeholder:text-[#8ea6b5] focus:outline-none focus:border-[#027ea6]"
                  />
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-[#1b3b50] mb-1.5">
                    Phone number
                  </label>
                  <div className="relative flex rounded-xl bg-white border border-[#d8e7ef] focus-within:border-[#027ea6]">
                    <button
                      type="button"
                      onClick={() => setCountryDialOpen((o) => !o)}
                      className="flex items-center gap-1.5 px-3.5 py-3 border-r border-[#e4eff5] text-sm cursor-pointer hover:bg-[#f4f9fc] rounded-l-xl shrink-0"
                    >
                      <span className="text-base leading-none">{activeDialCountry.flag}</span>
                      <ChevronDown className="w-3.5 h-3.5 text-[#4a6475]" />
                    </button>

                    <div className="flex items-center flex-1 px-3.5 gap-1.5">
                      <span className="text-[14px] font-medium text-[#062438] shrink-0">
                        {profile.phoneCountryCode || activeDialCountry.dial}
                      </span>
                      <input
                        type="tel"
                        value={profile.phoneNumber}
                        onChange={(e) => updateProfile({ phoneNumber: e.target.value })}
                        placeholder="547303736"
                        className="w-full py-3 text-[14px] text-[#062438] placeholder:text-[#8ea6b5] focus:outline-none bg-transparent"
                      />
                    </div>

                    {countryDialOpen && (
                      <div className="absolute left-0 top-full mt-1.5 w-64 max-h-60 overflow-y-auto rounded-xl bg-white border border-[#d8e7ef] shadow-xl z-40 py-1">
                        {COUNTRIES.map((c) => (
                          <button
                            key={`${c.code}-${c.dial}`}
                            type="button"
                            onClick={() => {
                              updateProfile({ phoneCountryCode: c.dial });
                              setCountryDialOpen(false);
                            }}
                            className="w-full flex items-center justify-between px-3 py-2 text-left text-xs hover:bg-[#eef6fa] cursor-pointer"
                          >
                            <span className="flex items-center gap-2 text-[#062438]">
                              <span>{c.flag}</span>
                              <span>{c.name}</span>
                            </span>
                            <span className="text-[#4a6475] font-medium">{c.dial}</span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-[#1b3b50] mb-1.5">
                    LinkedIn URL (optional)
                  </label>
                  <input
                    type="url"
                    value={profile.linkedinUrl}
                    onChange={(e) => updateProfile({ linkedinUrl: e.target.value })}
                    placeholder="https://www.linkedin.com/in/..."
                    className="w-full rounded-xl bg-white border border-[#d8e7ef] px-4 py-3 text-[14px] text-[#062438] placeholder:text-[#8ea6b5] focus:outline-none focus:border-[#027ea6]"
                  />
                </div>

                <div>
                  <label className="block text-[13px] font-medium text-[#1b3b50] mb-2">
                    Other profiles
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {SOCIAL_PLATFORMS.map((platform) => {
                      const isOpen = openSocialKeys.includes(platform.key);
                      const hasVal = Boolean(profile.socialProfiles?.[platform.key]);
                      return (
                        <button
                          key={platform.key}
                          type="button"
                          onClick={() =>
                            setOpenSocialKeys((prev) =>
                              prev.includes(platform.key)
                                ? prev.filter((k) => k !== platform.key)
                                : [...prev, platform.key]
                            )
                          }
                          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-[13px] font-medium border transition-colors cursor-pointer ${
                            isOpen || hasVal
                              ? 'bg-[#0066D6] text-white border-[#0066D6]'
                              : 'bg-white text-[#1b3b50] border-[#d8e7ef] hover:border-[#8CCCF2]'
                          }`}
                        >
                          {hasVal ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                          <span>{platform.label}</span>
                        </button>
                      );
                    })}
                  </div>

                  {openSocialKeys.length > 0 && (
                    <div className="mt-3 space-y-2.5">
                      {openSocialKeys.map((key) => {
                        const def = SOCIAL_PLATFORMS.find((p) => p.key === key);
                        if (!def) return null;
                        const currentUsername = normalizeSocialHandle(
                          key,
                          profile.socialProfiles?.[key] || ''
                        );
                        return (
                          <div key={key}>
                            <label className="block text-[11px] font-semibold text-[#4a6475] uppercase tracking-wider mb-1">
                              {def.label}
                            </label>
                            <div className="flex items-center rounded-xl bg-white border border-[#d8e7ef] focus-within:border-[#027ea6] overflow-hidden">
                              <span className="pl-3.5 pr-1 py-2.5 text-[13px] text-[#5e7c8f] select-none shrink-0">
                                {def.prefix}
                              </span>
                              <input
                                type="text"
                                value={currentUsername}
                                onChange={(e) =>
                                  updateProfile({
                                    socialProfiles: {
                                      ...profile.socialProfiles,
                                      [key]: normalizeSocialHandle(key, e.target.value),
                                    },
                                  })
                                }
                                placeholder={def.placeholder}
                                className="w-full pr-3.5 py-2.5 text-[13px] text-[#062438] placeholder:text-[#8ea6b5] focus:outline-none bg-transparent"
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Card Reverse Privacy & Handle Preferences */}
                <div className="rounded-xl bg-white border border-[#d8e7ef] p-4 space-y-3">
                  <div>
                    <label className="block text-[12px] font-semibold text-[#062438] mb-1">
                      Public CLNCH profile link
                    </label>
                    <div className="flex items-center rounded-xl bg-[#f4f9fc] border border-[#d8e7ef] focus-within:border-[#027ea6] overflow-hidden">
                      <span className="pl-3 pr-0.5 py-2 text-[12.5px] text-[#4a6475] select-none shrink-0">
                        clnch.tech/u/
                      </span>
                      <input
                        type="text"
                        value={profile.publicHandle}
                        onChange={(e) =>
                          updateProfile({ publicHandle: sanitizePublicHandle(e.target.value) })
                        }
                        placeholder={suggestedPublicHandle}
                        className="w-full pr-3 py-2 text-[12.5px] text-[#062438] placeholder:text-[#7c9ab0] focus:outline-none bg-transparent"
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    {user?.email && (
                      <label className="flex items-start gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={profile.showEmailOnCard}
                          onChange={(e) => updateProfile({ showEmailOnCard: e.target.checked })}
                          className="mt-0.5 w-4 h-4 rounded border-[#b9d3e1] accent-[#0066D6] cursor-pointer"
                        />
                        <span className="text-[12.5px] text-[#1b3b50] leading-snug">
                          Display verified email on card back ({user.email})
                        </span>
                      </label>
                    )}

                    <label className="flex items-start gap-2.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={profile.showLocationOnCard}
                        onChange={(e) => updateProfile({ showLocationOnCard: e.target.checked })}
                        className="mt-0.5 w-4 h-4 rounded border-[#b9d3e1] accent-[#0066D6] cursor-pointer"
                      />
                      <span className="text-[12.5px] text-[#1b3b50] leading-snug">
                        Display my location on card back
                        {liveCardLocation ? ` (${liveCardLocation})` : ''}
                      </span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5 pt-2">
                <button
                  type="button"
                  disabled={!canContinueStep1 || savingStep}
                  onClick={() => void goToStep(2)}
                  className={`w-full py-3.5 rounded-full text-sm font-semibold transition-all cursor-pointer flex items-center justify-center ${
                    canContinueStep1
                      ? 'bg-[#0066D6] hover:bg-[#0052B0] text-white'
                      : 'bg-[#8BBCEB] text-white/95 cursor-not-allowed'
                  }`}
                >
                  {savingStep ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Continue'}
                </button>
                <button
                  type="button"
                  onClick={() => void goToStep(0)}
                  className="w-full py-3.5 rounded-full bg-[#E5F3FC] hover:bg-[#D4ECFA] text-[#004B9E] text-sm font-medium transition-colors cursor-pointer"
                >
                  Back
                </button>
              </div>
            </div>

            {/* Right Column: Live Two-Sided CLNCH Membership Card Preview */}
            <div className="lg:sticky lg:top-8 flex flex-col items-center">
              <div className="text-center mb-3">
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#4a6475]">
                  Live identity preview
                </p>
                <p className="text-[11.5px] text-[#5e7c8f] mt-0.5">
                  Hover or click card to preview both sides
                </p>
              </div>
              <ClnchMemberCard
                fullName={fullName}
                headline={liveCardHeadline}
                organization={liveCardOrganization}
                location={liveCardLocation}
                showLocation={profile.showLocationOnCard}
                verifiedEmail={user?.email || ''}
                showEmail={profile.showEmailOnCard}
                publicHandle={profile.publicHandle}
                avatarUrl={profile.avatarUrl}
                memberSince={profile.memberSince}
                onOpenPublicProfile={(handle) => navigate(`/u/${handle}`)}
              />
            </div>
          </div>
        )}

        {/* ── STEP 3: YOUR EXPERIENCE ─────────────────────────── */}
        {safeStep === 2 && (
          <div className="space-y-6 animate-fade-in">
            <div>
              <h1 className="font-editorial text-[34px] sm:text-[38px] leading-[1.12] tracking-[-0.02em] text-[#062438]">
                Your experience
              </h1>
              <p className="text-[14px] text-[#4a6475] mt-1.5">
                Check what we read from your resume.
              </p>
            </div>

            {/* Experience Card */}
            <div className="space-y-2.5">
              <h2 className="font-editorial text-[20px] text-[#062438]">Experience</h2>
              <div className="bg-white border border-[#d8e7ef] rounded-2xl p-4 sm:p-5 space-y-4">
                {profile.experiences.length === 0 ? (
                  <p className="text-xs text-[#4a6475] py-2 text-center">
                    No experience entries detected yet. Add your roles below.
                  </p>
                ) : (
                  <div className="divide-y divide-[#eaf3f8]">
                    {profile.experiences.map((exp) => (
                      <button
                        key={exp.id}
                        type="button"
                        onClick={() => {
                          setEditingExp({ ...exp });
                          setIsNewExp(false);
                        }}
                        className="w-full py-3.5 first:pt-1 last:pb-1 flex items-center gap-3.5 text-left group cursor-pointer"
                      >
                        <OrgLogoBadge name={exp.organization} kind="experience" />
                        <div className="flex-1 min-w-0">
                          <p className="text-[14px] font-semibold text-[#062438] truncate group-hover:text-[#0066D6]">
                            {exp.title}
                          </p>
                          <p className="text-[13px] text-[#35566b] truncate">{exp.organization}</p>
                          {(exp.startDate || exp.endDate) && (
                            <p className="text-[12px] text-[#5e7c8f] mt-0.5">
                              {[exp.startDate, exp.endDate].filter(Boolean).join(' to ')}
                            </p>
                          )}
                          {exp.description && (
                            <p className="text-[12.5px] text-[#4a6475] line-clamp-2 mt-1 leading-relaxed">
                              {exp.description}
                            </p>
                          )}
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#7d99ab] group-hover:text-[#0066D6] shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setEditingExp({
                      id: makeLocalId('exp'),
                      title: '',
                      organization: '',
                      startDate: '',
                      endDate: '',
                      description: '',
                    });
                    setIsNewExp(true);
                  }}
                  className="w-full py-3 rounded-full bg-[#E5F3FC] hover:bg-[#D4ECFA] text-[#004B9E] text-[13.5px] font-semibold transition-colors cursor-pointer"
                >
                  Add experience
                </button>
              </div>
            </div>

            {/* Education Card */}
            <div className="space-y-2.5">
              <h2 className="font-editorial text-[20px] text-[#062438]">Education</h2>
              <div className="bg-white border border-[#d8e7ef] rounded-2xl p-4 sm:p-5 space-y-4">
                {profile.educations.length === 0 ? (
                  <p className="text-xs text-[#4a6475] py-2 text-center">
                    No education entries detected yet. Add your school or university below.
                  </p>
                ) : (
                  <div className="divide-y divide-[#eaf3f8]">
                    {profile.educations.map((edu) => (
                      <button
                        key={edu.id}
                        type="button"
                        onClick={() => {
                          setEditingEdu({ ...edu });
                          setIsNewEdu(false);
                        }}
                        className="w-full py-3.5 first:pt-1 last:pb-1 flex items-center gap-3.5 text-left group cursor-pointer"
                      >
                        <OrgLogoBadge name={edu.institution} kind="education" />
                        <div className="flex-1 min-w-0">
                          <p className="text-[14px] font-semibold text-[#062438] truncate group-hover:text-[#0066D6]">
                            {edu.degree}
                          </p>
                          <p className="text-[13px] text-[#35566b] truncate">{edu.institution}</p>
                          {(edu.startDate || edu.endDate) && (
                            <p className="text-[12px] text-[#5e7c8f] mt-0.5">
                              {[edu.startDate, edu.endDate].filter(Boolean).join(' to ')}
                            </p>
                          )}
                          {edu.description && (
                            <p className="text-[12.5px] text-[#4a6475] line-clamp-2 mt-1 leading-relaxed">
                              {edu.description}
                            </p>
                          )}
                        </div>
                        <ChevronRight className="w-4 h-4 text-[#7d99ab] group-hover:text-[#0066D6] shrink-0" />
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setEditingEdu({
                      id: makeLocalId('edu'),
                      degree: '',
                      institution: '',
                      startDate: '',
                      endDate: '',
                      description: '',
                    });
                    setIsNewEdu(true);
                  }}
                  className="w-full py-3 rounded-full bg-[#E5F3FC] hover:bg-[#D4ECFA] text-[#004B9E] text-[13.5px] font-semibold transition-colors cursor-pointer"
                >
                  Add education
                </button>
              </div>
            </div>

            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                disabled={savingStep}
                onClick={() => void goToStep(3)}
                className={`w-full py-3.5 rounded-full text-sm font-semibold transition-all cursor-pointer flex items-center justify-center ${
                  canContinueStep2
                    ? 'bg-[#0066D6] hover:bg-[#0052B0] text-white'
                    : 'bg-[#0066D6] hover:bg-[#0052B0] text-white'
                }`}
              >
                {savingStep ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Continue'}
              </button>
              <button
                type="button"
                onClick={() => void goToStep(1)}
                className="w-full py-3.5 rounded-full bg-[#E5F3FC] hover:bg-[#D4ECFA] text-[#004B9E] text-sm font-medium transition-colors cursor-pointer"
              >
                Back
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 4: WELCOME & POLICIES ──────────────────────── */}
        {safeStep === 3 && (
          <div className="space-y-6 animate-fade-in">
            <div className="text-center sm:text-left">
              <h1 className="font-editorial text-[34px] sm:text-[38px] leading-[1.12] tracking-[-0.02em] text-[#062438]">
                Welcome to CLNCH, {firstName || 'Friend'}
              </h1>
              <p className="text-[14px] text-[#4a6475] mt-1.5">
                Hover or tap your two-sided CLNCH membership card to inspect both faces.
              </p>
            </div>

            {/* Interactive Two-Sided Horizontal CLNCH Membership Card */}
            <div className="flex flex-col items-center">
              <ClnchMemberCard
                fullName={fullName}
                headline={liveCardHeadline}
                organization={liveCardOrganization}
                location={liveCardLocation}
                showLocation={profile.showLocationOnCard}
                verifiedEmail={user?.email || ''}
                showEmail={profile.showEmailOnCard}
                publicHandle={profile.publicHandle}
                avatarUrl={profile.avatarUrl}
                memberSince={profile.memberSince}
                onOpenPublicProfile={(handle) => navigate(`/u/${handle}`)}
              />

              {/* Quick Live Card Controls */}
              <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={uploadingPhoto}
                  onClick={() => photoInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#d8e7ef] hover:border-[#0066D6] text-[12.5px] font-medium text-[#062438] transition-colors cursor-pointer"
                >
                  <Camera className="w-3.5 h-3.5 text-[#0066D6]" />
                  <span>{profile.avatarUrl ? 'Change photo' : 'Upload photo'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setEditingMemberHeadline((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white border border-[#d8e7ef] hover:border-[#0066D6] text-[12.5px] font-medium text-[#062438] transition-colors cursor-pointer"
                >
                  <Pencil className="w-3.5 h-3.5 text-[#4a6475]" />
                  <span>{editingMemberHeadline ? 'Done editing' : 'Edit card details'}</span>
                </button>
              </div>

              {photoError && (
                <p className="text-xs text-[#991b1b] mt-2 text-center">{photoError}</p>
              )}

              {editingMemberHeadline && (
                <div className="mt-4 w-full bg-white border border-[#d8e7ef] rounded-2xl p-4 space-y-3 shadow-xs">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4a6475] mb-1">
                        First name
                      </label>
                      <input
                        type="text"
                        value={profile.firstName}
                        onChange={(e) => {
                          const nextFirst = e.target.value;
                          updateProfile({
                            firstName: nextFirst,
                            preferredName: nextFirst,
                            fullName: [nextFirst, profile.lastName].filter(Boolean).join(' ').trim(),
                          });
                        }}
                        placeholder="First name"
                        className="w-full rounded-xl bg-[#f4f9fc] border border-[#d8e7ef] px-3 py-2 text-[13px] text-[#062438] focus:outline-none focus:border-[#027ea6]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4a6475] mb-1">
                        Last name
                      </label>
                      <input
                        type="text"
                        value={profile.lastName}
                        onChange={(e) => {
                          const nextLast = e.target.value;
                          updateProfile({
                            lastName: nextLast,
                            fullName: [profile.firstName, nextLast].filter(Boolean).join(' ').trim(),
                          });
                        }}
                        placeholder="Last name"
                        className="w-full rounded-xl bg-[#f4f9fc] border border-[#d8e7ef] px-3 py-2 text-[13px] text-[#062438] focus:outline-none focus:border-[#027ea6]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4a6475] mb-1">
                      Headline or current role
                    </label>
                    <input
                      type="text"
                      value={profile.roleType}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMemberRoleDraft(val);
                        updateProfile({ roleType: val });
                      }}
                      placeholder="e.g. Energy Systems Researcher"
                      className="w-full rounded-xl bg-[#f4f9fc] border border-[#d8e7ef] px-3 py-2 text-[13px] text-[#062438] focus:outline-none focus:border-[#027ea6]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4a6475] mb-1">
                      Organisation, institution or focus (optional)
                    </label>
                    <input
                      type="text"
                      value={memberOrgDraft}
                      onChange={(e) => {
                        const val = e.target.value;
                        setMemberOrgDraft(val);
                        if (profile.experiences.length > 0) {
                          const updatedExps = [...profile.experiences];
                          updatedExps[0] = { ...updatedExps[0], organization: val };
                          updateProfile({ experiences: updatedExps });
                        }
                      }}
                      placeholder="e.g. University, company, or research area"
                      className="w-full rounded-xl bg-[#f4f9fc] border border-[#d8e7ef] px-3 py-2 text-[13px] text-[#062438] focus:outline-none focus:border-[#027ea6]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#4a6475] mb-1">
                      Public profile handle
                    </label>
                    <div className="flex items-center rounded-xl bg-[#f4f9fc] border border-[#d8e7ef] focus-within:border-[#027ea6] overflow-hidden">
                      <span className="pl-3 pr-0.5 py-2 text-[12.5px] text-[#4a6475] select-none shrink-0">
                        clnch.tech/u/
                      </span>
                      <input
                        type="text"
                        value={profile.publicHandle}
                        onChange={(e) =>
                          updateProfile({ publicHandle: sanitizePublicHandle(e.target.value) })
                        }
                        placeholder={suggestedPublicHandle}
                        className="w-full pr-3 py-2 text-[12.5px] text-[#062438] focus:outline-none bg-transparent"
                      />
                    </div>
                  </div>

                  <div className="space-y-2 pt-1">
                    {user?.email && (
                      <label className="flex items-center gap-2.5 cursor-pointer text-[12.5px] text-[#1b3b50]">
                        <input
                          type="checkbox"
                          checked={profile.showEmailOnCard}
                          onChange={(e) => updateProfile({ showEmailOnCard: e.target.checked })}
                          className="w-4 h-4 rounded border-[#b9d3e1] accent-[#0066D6] cursor-pointer"
                        />
                        <span>Display verified email on card back ({user.email})</span>
                      </label>
                    )}

                    <label className="flex items-center gap-2.5 cursor-pointer text-[12.5px] text-[#1b3b50]">
                      <input
                        type="checkbox"
                        checked={profile.showLocationOnCard}
                        onChange={(e) => updateProfile({ showLocationOnCard: e.target.checked })}
                        className="w-4 h-4 rounded border-[#b9d3e1] accent-[#0066D6] cursor-pointer"
                      />
                      <span>
                        Display location on card back
                        {liveCardLocation ? ` (${liveCardLocation})` : ''}
                      </span>
                    </label>
                  </div>
                </div>
              )}
            </div>

            {/* Policy Checkboxes */}
            <div className="bg-white border border-[#d8e7ef] rounded-2xl divide-y divide-[#eaf3f8] overflow-hidden">
              <label className="flex items-center gap-3.5 px-4 py-3.5 cursor-pointer hover:bg-[#f4f9fc] transition-colors">
                <input
                  type="checkbox"
                  checked={profile.acceptedPrivacy}
                  onChange={(e) => updateProfile({ acceptedPrivacy: e.target.checked })}
                  className="w-4 h-4 rounded border-[#b9d3e1] accent-[#0066D6] cursor-pointer"
                />
                <span className="text-[13.5px] text-[#062438]">
                  I agree to the{' '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setPolicyModal('privacy');
                    }}
                    className="underline font-medium hover:text-[#0066D6] cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                </span>
              </label>

              <label className="flex items-center gap-3.5 px-4 py-3.5 cursor-pointer hover:bg-[#f4f9fc] transition-colors">
                <input
                  type="checkbox"
                  checked={profile.acceptedTerms}
                  onChange={(e) => updateProfile({ acceptedTerms: e.target.checked })}
                  className="w-4 h-4 rounded border-[#b9d3e1] accent-[#0066D6] cursor-pointer"
                />
                <span className="text-[13.5px] text-[#062438]">
                  I agree to the{' '}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.preventDefault();
                      setPolicyModal('terms');
                    }}
                    className="underline font-medium hover:text-[#0066D6] cursor-pointer"
                  >
                    Terms and Conditions
                  </button>
                </span>
              </label>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={!canContinueStep3 || savingStep}
                onClick={async () => {
                  updateProfile({ acceptedPoliciesAt: new Date().toISOString() });
                  await goToStep(4);
                }}
                className={`w-full py-3.5 rounded-full text-sm font-semibold transition-all cursor-pointer flex items-center justify-center ${
                  canContinueStep3
                    ? 'bg-[#0066D6] hover:bg-[#0052B0] text-white'
                    : 'bg-[#8BBCEB] text-white/95 cursor-not-allowed'
                }`}
              >
                {savingStep ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Continue'}
              </button>
              <button
                type="button"
                onClick={() => void goToStep(2)}
                className="w-full py-3.5 rounded-full bg-[#E5F3FC] hover:bg-[#D4ECFA] text-[#004B9E] text-sm font-medium transition-colors cursor-pointer"
              >
                Back
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 5: LOCATION ────────────────────────────────── */}
        {safeStep === 4 && (
          <div className="space-y-5 animate-fade-in">
            <div>
              <h1 className="font-editorial text-[34px] sm:text-[38px] leading-[1.12] tracking-[-0.02em] text-[#062438]">
                Where are you based?
              </h1>
              <p className="text-[14px] text-[#4a6475] mt-2 leading-relaxed">
                Where you stay helps CLNCH personalize your goals, local events, and global opportunities.
              </p>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-[13px] font-medium text-[#1b3b50] mb-1.5">
                  Country
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setCountryQuery('');
                    setCountryModalOpen(true);
                  }}
                  className="w-full rounded-xl bg-white border border-[#d8e7ef] hover:border-[#b9d3e1] px-4 py-3.5 flex items-center justify-between text-left transition-colors cursor-pointer"
                >
                  <span className="flex items-center gap-3">
                    <span className="text-xs font-bold tracking-wider text-[#062438]">
                      {resolvedCountry.code}
                    </span>
                    <span className="text-[14px] text-[#062438]">{resolvedCountry.name}</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#648294]" />
                </button>
              </div>

              <div>
                <label className="block text-[13px] font-medium text-[#1b3b50] mb-1.5">
                  City
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setCityQuery(profile.city || '');
                    setCityModalOpen(true);
                  }}
                  className="w-full rounded-xl bg-white border border-[#d8e7ef] hover:border-[#b9d3e1] px-4 py-3.5 flex items-center justify-between text-left transition-colors cursor-pointer"
                >
                  <span
                    className={`text-[14px] ${
                      profile.city ? 'text-[#062438]' : 'text-[#5a7688]'
                    }`}
                  >
                    {profile.city || 'Select your town or city'}
                  </span>
                  <ChevronRight className="w-4 h-4 text-[#648294]" />
                </button>
              </div>
            </div>

            <div className="flex items-start gap-2.5 text-[12px] text-[#4a6475] leading-relaxed">
              <Lock className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#5a7688]" />
              <p>
                We use your location to tailor opportunities, fellowships, and events that match your
                goals. Other users will not see your location unless you choose to display it on your
                CLNCH card. You can update it anytime in your profile.
              </p>
            </div>

            {profile.city && (
              <div className="bg-white border border-[#d8e7ef] rounded-2xl p-4 space-y-3">
                <p className="text-[13.5px] text-[#062438]">
                  You&apos;re based in{' '}
                  <strong className="font-semibold">
                    {[profile.city, profile.region, resolvedCountry.name].filter(Boolean).join(', ')}
                  </strong>
                </p>
                <label className="flex items-center gap-3 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={profile.primaryLocationConfirmed}
                    onChange={(e) =>
                      updateProfile({ primaryLocationConfirmed: e.target.checked })
                    }
                    className="w-4 h-4 rounded border-[#b9d3e1] accent-[#0066D6] cursor-pointer"
                  />
                  <span className="text-[13.5px] text-[#062438]">
                    This is where I primarily live / work from
                  </span>
                </label>
              </div>
            )}

            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                disabled={!canContinueStep4 || savingStep}
                onClick={() => void goToStep(5)}
                className={`w-full py-3.5 rounded-full text-sm font-semibold transition-all cursor-pointer flex items-center justify-center ${
                  canContinueStep4
                    ? 'bg-[#0066D6] hover:bg-[#0052B0] text-white'
                    : 'bg-[#8BBCEB] text-white/95 cursor-not-allowed'
                }`}
              >
                {savingStep ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Continue'}
              </button>
              <button
                type="button"
                onClick={() => void goToStep(3)}
                className="w-full py-3.5 rounded-full bg-[#E5F3FC] hover:bg-[#D4ECFA] text-[#004B9E] text-sm font-medium transition-colors cursor-pointer"
              >
                Back
              </button>
            </div>
          </div>
        )}

        {/* ── STEP 6: GOALS + NESTED OPPORTUNITY INTERESTS ─────── */}
        {safeStep === 5 && (
          <div className="space-y-5 animate-fade-in">
            <div>
              <h1 className="font-editorial text-[34px] sm:text-[38px] leading-[1.12] tracking-[-0.02em] text-[#062438]">
                What are your goals?
              </h1>
              <p className="text-[14px] text-[#4a6475] mt-1.5">
                Select all areas you&apos;re pursuing to unlock relevant opportunities.
              </p>
            </div>

            {/* Primary Goal Categories */}
            <div className="space-y-2.5">
              {GOAL_CATEGORIES.map((cat) => {
                const Icon = cat.icon;
                const selected = profile.goalCategories.includes(cat.id);
                return (
                  <div
                    key={cat.id}
                    className={`rounded-2xl border transition-all overflow-hidden ${
                      selected
                        ? 'bg-white border-[#0066D6] shadow-xs'
                        : 'bg-white border-[#d8e7ef] hover:border-[#8CCCF2]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleGoalCategory(cat.id)}
                      className="w-full p-4 flex items-center gap-3.5 text-left cursor-pointer"
                    >
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                          selected ? 'bg-[#0066D6] text-white' : 'bg-[#E5F3FC] text-[#0066D6]'
                        }`}
                      >
                        <Icon className="w-4 h-4" />
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-[14.5px] font-semibold text-[#062438]">{cat.label}</p>
                        <p className="text-[12.5px] text-[#4a6475] leading-snug">{cat.description}</p>
                      </div>
                      <div
                        className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border transition-colors ${
                          selected
                            ? 'bg-[#0066D6] border-[#0066D6] text-white'
                            : 'border-[#b9d3e1] bg-white'
                        }`}
                      >
                        {selected && <Check className="w-3 h-3" strokeWidth={3} />}
                      </div>
                    </button>

                    {/* Nested Opportunities Inside Selected Category */}
                    {selected && cat.options.length > 0 && (
                      <div className="px-4 pb-4 pt-2 border-t border-[#e8f2f7] bg-[#f4f9fc]/70 space-y-2">
                        <p className="text-[11px] font-bold uppercase tracking-wider text-[#4a6475]">
                          What {cat.nestedHeading} interest you?
                        </p>
                        <div className="space-y-2">
                          {cat.options.map((opt) => {
                            const OptIcon = opt.icon;
                            const optSelected = profile.opportunityTypes.includes(opt.id);
                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => toggleOpportunityOption(opt.id)}
                                className={`w-full px-3.5 py-2.5 rounded-xl border flex items-center gap-3 text-left transition-colors cursor-pointer ${
                                  optSelected
                                    ? 'bg-[#E5F3FC] border-[#8CCCF2]'
                                    : 'bg-white border-[#dceaf1] hover:border-[#8CCCF2]'
                                }`}
                              >
                                <div className="w-8 h-8 rounded-lg bg-[#E5F3FC] text-[#0066D6] flex items-center justify-center shrink-0">
                                  <OptIcon className="w-3.5 h-3.5" />
                                </div>
                                <div className="flex-1 min-w-0">
                                  <p className="text-[13.5px] font-semibold text-[#062438]">
                                    {opt.label}
                                  </p>
                                  <p className="text-[11.5px] text-[#4a6475]">{opt.description}</p>
                                </div>
                                <div
                                  className={`w-5 h-5 rounded-full flex items-center justify-center shrink-0 border ${
                                    optSelected
                                      ? 'bg-[#0066D6] border-[#0066D6] text-white'
                                      : 'border-[#b9d3e1] bg-white'
                                  }`}
                                >
                                  {optSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Custom Goal Note for "Other" */}
                    {selected && cat.id === 'other' && (
                      <div className="px-4 pb-4 pt-2 border-t border-[#e8f2f7] bg-[#f4f9fc]/70">
                        <label className="block text-[11px] font-bold uppercase tracking-wider text-[#4a6475] mb-1.5">
                          Tell CLNCH what you are pursuing
                        </label>
                        <textarea
                          rows={3}
                          value={profile.customGoalNote}
                          onChange={(e) => {
                            const customNote = e.target.value;
                            updateProfile({
                              customGoalNote: customNote,
                              goals: synthesizeGoalsText(
                                profile.goalCategories,
                                profile.opportunityTypes,
                                customNote
                              ),
                            });
                          }}
                          placeholder="e.g. Launch an AI energy monitoring tool, win a European clean-tech grant..."
                          className="w-full rounded-xl bg-white border border-[#d8e7ef] p-3 text-[13px] text-[#062438] placeholder:text-[#7a97a8] focus:outline-none focus:border-[#0066D6] resize-none"
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="space-y-2.5 pt-2">
              <button
                type="button"
                disabled={!canContinueStep5 || savingStep}
                onClick={() => void goToStep(6)}
                className={`w-full py-3.5 rounded-full text-sm font-semibold transition-all cursor-pointer flex items-center justify-center ${
                  canContinueStep5
                    ? 'bg-[#0066D6] hover:bg-[#0052B0] text-white'
                    : 'bg-[#8BBCEB] text-white/95 cursor-not-allowed'
                }`}
              >
                {savingStep ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Continue'}
              </button>
              <button
                type="button"
                onClick={() => void goToStep(4)}
                className="w-full py-3.5 rounded-full bg-[#E5F3FC] hover:bg-[#D4ECFA] text-[#004B9E] text-sm font-medium transition-colors cursor-pointer"
              >
                Back
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ── MODAL: EDIT / ADD EXPERIENCE ─────────────────────── */}
      {editingExp && (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#062438]">
                {isNewExp ? 'Add experience' : 'Edit experience'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingExp(null)}
                className="p-1.5 rounded-lg hover:bg-[#edf6fa] text-[#4a6475] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#4a6475] mb-1">Role / Title</label>
                <input
                  value={editingExp.title}
                  onChange={(e) => setEditingExp({ ...editingExp, title: e.target.value })}
                  className="w-full rounded-xl border border-[#d8e7ef] px-3 py-2 text-sm text-[#062438] focus:outline-none focus:border-[#027ea6]"
                  placeholder="e.g. IT Support Specialist"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4a6475] mb-1">Organization</label>
                <input
                  value={editingExp.organization}
                  onChange={(e) => setEditingExp({ ...editingExp, organization: e.target.value })}
                  className="w-full rounded-xl border border-[#d8e7ef] px-3 py-2 text-sm text-[#062438] focus:outline-none focus:border-[#027ea6]"
                  placeholder="e.g. Beacon Power Services"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#4a6475] mb-1">Start date</label>
                  <input
                    value={editingExp.startDate}
                    onChange={(e) => setEditingExp({ ...editingExp, startDate: e.target.value })}
                    className="w-full rounded-xl border border-[#d8e7ef] px-3 py-2 text-sm text-[#062438] focus:outline-none focus:border-[#027ea6]"
                    placeholder="Oct 2023"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4a6475] mb-1">End date</label>
                  <input
                    value={editingExp.endDate}
                    onChange={(e) => setEditingExp({ ...editingExp, endDate: e.target.value })}
                    className="w-full rounded-xl border border-[#d8e7ef] px-3 py-2 text-sm text-[#062438] focus:outline-none focus:border-[#027ea6]"
                    placeholder="Present"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4a6475] mb-1">Description</label>
                <textarea
                  rows={3}
                  value={editingExp.description}
                  onChange={(e) => setEditingExp({ ...editingExp, description: e.target.value })}
                  className="w-full rounded-xl border border-[#d8e7ef] px-3 py-2 text-sm text-[#062438] focus:outline-none focus:border-[#027ea6] resize-none"
                  placeholder="Key responsibilities and achievements..."
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              {!isNewExp ? (
                <button
                  type="button"
                  onClick={() => {
                    updateProfile({
                      experiences: profile.experiences.filter((x) => x.id !== editingExp.id),
                    });
                    setEditingExp(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:text-red-700 cursor-pointer px-2 py-2"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingExp(null)}
                  className="px-4 py-2 rounded-full text-xs font-semibold bg-[#E5F3FC] text-[#004B9E] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!editingExp.title.trim()}
                  onClick={() => {
                    const nextList = isNewExp
                      ? [...profile.experiences, editingExp]
                      : profile.experiences.map((x) => (x.id === editingExp.id ? editingExp : x));
                    updateProfile({ experiences: nextList });
                    setEditingExp(null);
                  }}
                  className="px-5 py-2 rounded-full text-xs font-semibold bg-[#0066D6] hover:bg-[#0052B0] text-white disabled:opacity-50 cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: EDIT / ADD EDUCATION ──────────────────────── */}
      {editingEdu && (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#062438]">
                {isNewEdu ? 'Add education' : 'Edit education'}
              </h3>
              <button
                type="button"
                onClick={() => setEditingEdu(null)}
                className="p-1.5 rounded-lg hover:bg-[#edf6fa] text-[#4a6475] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block text-xs font-medium text-[#4a6475] mb-1">
                  Degree / Programme
                </label>
                <input
                  value={editingEdu.degree}
                  onChange={(e) => setEditingEdu({ ...editingEdu, degree: e.target.value })}
                  className="w-full rounded-xl border border-[#d8e7ef] px-3 py-2 text-sm text-[#062438] focus:outline-none focus:border-[#0066D6]"
                  placeholder="e.g. BSc Computer Science"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4a6475] mb-1">
                  Institution
                </label>
                <input
                  value={editingEdu.institution}
                  onChange={(e) => setEditingEdu({ ...editingEdu, institution: e.target.value })}
                  className="w-full rounded-xl border border-[#d8e7ef] px-3 py-2 text-sm text-[#062438] focus:outline-none focus:border-[#0066D6]"
                  placeholder="e.g. Kwame Nkrumah University of Science and Technology"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-xs font-medium text-[#4a6475] mb-1">Start date</label>
                  <input
                    value={editingEdu.startDate}
                    onChange={(e) => setEditingEdu({ ...editingEdu, startDate: e.target.value })}
                    className="w-full rounded-xl border border-[#d8e7ef] px-3 py-2 text-sm text-[#062438] focus:outline-none focus:border-[#0066D6]"
                    placeholder="2018"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#4a6475] mb-1">End date</label>
                  <input
                    value={editingEdu.endDate}
                    onChange={(e) => setEditingEdu({ ...editingEdu, endDate: e.target.value })}
                    className="w-full rounded-xl border border-[#d8e7ef] px-3 py-2 text-sm text-[#062438] focus:outline-none focus:border-[#0066D6]"
                    placeholder="2022"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#4a6475] mb-1">Details</label>
                <textarea
                  rows={2}
                  value={editingEdu.description}
                  onChange={(e) => setEditingEdu({ ...editingEdu, description: e.target.value })}
                  className="w-full rounded-xl border border-[#d8e7ef] px-3 py-2 text-sm text-[#062438] focus:outline-none focus:border-[#0066D6] resize-none"
                  placeholder="Honors, thesis, or coursework..."
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              {!isNewEdu ? (
                <button
                  type="button"
                  onClick={() => {
                    updateProfile({
                      educations: profile.educations.filter((x) => x.id !== editingEdu.id),
                    });
                    setEditingEdu(null);
                  }}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600 hover:text-red-700 cursor-pointer px-2 py-2"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              ) : (
                <div />
              )}

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setEditingEdu(null)}
                  className="px-4 py-2 rounded-full text-xs font-semibold bg-[#E5F3FC] text-[#004B9E] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!editingEdu.degree.trim()}
                  onClick={() => {
                    const nextList = isNewEdu
                      ? [...profile.educations, editingEdu]
                      : profile.educations.map((x) => (x.id === editingEdu.id ? editingEdu : x));
                    updateProfile({ educations: nextList });
                    setEditingEdu(null);
                  }}
                  className="px-5 py-2 rounded-full text-xs font-semibold bg-[#0066D6] hover:bg-[#0052B0] text-white disabled:opacity-50 cursor-pointer"
                >
                  Save
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: POLICY DETAILS ────────────────────────────── */}
      {policyModal && (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#062438]">
                {policyModal === 'privacy' ? 'CLNCH Privacy Policy' : 'CLNCH Terms and Conditions'}
              </h3>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="p-1.5 rounded-lg hover:bg-[#edf6fa] text-[#4a6475] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-[#4a6475] leading-relaxed space-y-2 max-h-64 overflow-y-auto">
              {policyModal === 'privacy' ? (
                <>
                  <p>
                    CLNCH stores your resume, experience, education, location, and goals strictly to
                    personalize opportunity discovery, eligibility insights, and application preparation.
                  </p>
                  <p>
                    Your personal details and location are never shared publicly with other users
                    unless you explicitly opt in on your public CLNCH card. You can edit or export
                    your profile data anytime in Profile &amp; Settings.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    By using CLNCH, you confirm the accuracy of your profile information and agree to
                    review all generated application materials before submission.
                  </p>
                  <p>
                    CLNCH acts as your workspace assistant to organize, verify, and remember web
                    opportunities while leaving final decisions and submissions in your hands.
                  </p>
                </>
              )}
            </div>
            <div className="flex items-center justify-between pt-2">
              <a
                href="https://docs.clnch.tech/"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0066D6] hover:underline"
              >
                Read full docs at docs.clnch.tech
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <button
                type="button"
                onClick={() => setPolicyModal(null)}
                className="px-4 py-2 rounded-full bg-[#0066D6] hover:bg-[#0052B0] text-white text-xs font-semibold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: COUNTRY PICKER ────────────────────────────── */}
      {countryModalOpen && (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-md p-5 shadow-2xl space-y-3.5">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#062438]">Country</h3>
              <button
                type="button"
                onClick={() => setCountryModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#edf6fa] text-[#4a6475] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-[#5a7688] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                autoFocus
                value={countryQuery}
                onChange={(e) => setCountryQuery(e.target.value)}
                placeholder="Search country..."
                className="w-full rounded-xl border border-[#0066D6] pl-10 pr-8 py-2.5 text-sm text-[#062438] focus:outline-none"
              />
              {countryQuery && (
                <button
                  type="button"
                  onClick={() => setCountryQuery('')}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#5a7688] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-[#eaf3f8]">
              {COUNTRIES.filter(
                (c) =>
                  !countryQuery.trim() ||
                  c.name.toLowerCase().includes(countryQuery.toLowerCase()) ||
                  c.code.toLowerCase().includes(countryQuery.toLowerCase())
              ).map((c) => {
                const selected = c.code === resolvedCountry.code;
                return (
                  <button
                    key={c.code}
                    type="button"
                    onClick={() => {
                      updateProfile({
                        country: c.name,
                        countryCode: c.code,
                        city: c.code === resolvedCountry.code ? profile.city : '',
                        region: c.code === resolvedCountry.code ? profile.region : '',
                      });
                      setCountryModalOpen(false);
                    }}
                    className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between text-left cursor-pointer ${
                      selected ? 'bg-[#E5F3FC]' : 'hover:bg-[#f4f9fc]'
                    }`}
                  >
                    <span className="flex items-center gap-2.5 text-sm text-[#062438]">
                      <span>{c.flag}</span>
                      <span className="font-medium">{c.name}</span>
                    </span>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center border ${
                        selected
                          ? 'bg-[#0066D6] border-[#0066D6] text-white'
                          : 'border-[#b9d3e1]'
                      }`}
                    >
                      {selected && <Check className="w-3 h-3" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ── MODAL: TOWN OR CITY (OpenStreetMap / Overture) ───── */}
      {cityModalOpen && (
        <div className="fixed inset-0 bg-black/45 backdrop-blur-[2px] flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-2xl w-full max-w-[490px] p-5 shadow-2xl space-y-3.5 min-h-[340px] flex flex-col">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#062438]">Town or city</h3>
              <button
                type="button"
                onClick={() => setCityModalOpen(false)}
                className="p-1.5 rounded-lg hover:bg-[#edf6fa] text-[#4a6475] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-[#0066D6] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                autoFocus
                type="text"
                value={cityQuery}
                onChange={(e) => setCityQuery(e.target.value)}
                placeholder="Type your town or city..."
                className="w-full rounded-xl border-2 border-[#0066D6] pl-10 pr-9 py-2.5 text-sm text-[#062438] focus:outline-none"
              />
              {cityQuery && (
                <button
                  type="button"
                  onClick={() => setCityQuery('')}
                  aria-label="Clear city search"
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#4a6475] hover:text-[#062438] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <div className="flex-1 overflow-y-auto space-y-1.5">
              {citySearching && (
                <div className="py-4 flex items-center justify-center gap-2 text-xs text-[#4a6475]">
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Searching places...</span>
                </div>
              )}

              {cityError && (
                <p className="text-xs text-red-600 px-2 py-2">{cityError}</p>
              )}

              {!citySearching && cityQuery.trim().length >= 2 && cityResults.length === 0 && !cityError && (
                <p className="text-xs text-[#5a7688] px-2 py-3">
                  No matching places found in {resolvedCountry.name}. Try another spelling.
                </p>
              )}

              {cityResults.map((place, idx) => {
                const isSelected =
                  profile.city.toLowerCase() === place.name.toLowerCase() &&
                  profile.region.toLowerCase() === place.region.toLowerCase();
                return (
                  <button
                    key={`${place.name}-${place.region}-${idx}`}
                    type="button"
                    onClick={() => {
                      updateProfile({
                        city: place.name,
                        region: place.region,
                        country: place.country || resolvedCountry.name,
                        countryCode: place.countryCode || resolvedCountry.code,
                      });
                      setCityModalOpen(false);
                    }}
                    className={`w-full px-3.5 py-2.5 rounded-xl flex items-center justify-between text-left transition-colors cursor-pointer ${
                      isSelected ? 'bg-[#E5F3FC]' : 'hover:bg-[#f4f9fc]'
                    }`}
                  >
                    <span className="text-[13.5px] text-[#062438]">
                      <strong className="font-semibold">{place.name}</strong>
                      {place.region ? (
                        <span className="text-[#4a6475]">, {place.region}</span>
                      ) : null}
                    </span>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center border shrink-0 ${
                        isSelected
                          ? 'bg-[#0066D6] border-[#0066D6] text-white'
                          : 'border-[#b9d3e1] bg-white'
                      }`}
                    >
                      {isSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                    </span>
                  </button>
                );
              })}

              <p className="text-[11px] text-[#5a7688] pt-2 px-1">
                Place names © OpenStreetMap contributors, Overture Maps Foundation
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
