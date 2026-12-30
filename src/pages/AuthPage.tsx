import { useState, useCallback, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { motion, AnimatePresence } from 'framer-motion';
import { supabase, isSupabaseConfigured } from '../services/supabase';
import { analytics } from '../services/analytics';
import ClnchLogo from '../components/ClnchLogo';
import AuthStickerBackground from '../components/AuthStickerBackground';
import {
  Rocket,
  CheckCircle2,
  Menu,
  X as CloseIcon,
  Instagram,
  Twitter,
  Linkedin,
  AtSign,
  Mail,
  Lock,
  Eye,
  EyeOff,
  Loader2,
  ArrowUpRight,
} from 'lucide-react';

const SOCIAL_HUB = [
  { icon: Instagram, label: 'Instagram', handle: '@clnch.app', url: '#', color: 'hover:text-pink-400 hover:border-pink-400/30 hover:bg-pink-400/8' },
  { icon: Twitter,   label: 'X / Twitter', handle: '@clnch_app', url: '#', color: 'hover:text-sky-400 hover:border-sky-400/30 hover:bg-sky-400/8' },
  { icon: AtSign,    label: 'Threads',    handle: '@clnch',     url: '#', color: 'hover:text-emerald-400 hover:border-emerald-400/30 hover:bg-emerald-400/8' },
  { icon: Linkedin,  label: 'LinkedIn',   handle: 'CLNCH',      url: '#', color: 'hover:text-blue-400 hover:border-blue-400/30 hover:bg-blue-400/8' },
];


// ── Animated Logo (airplane middle → top-right takeoff) ─────────────────────
function AnimatedLogo() {
  const [isHovered, setIsHovered] = useState(false);
  const [isClicked, setIsClicked] = useState(false);

  const handleClick = () => {
    setIsClicked(true);
    setTimeout(() => setIsClicked(false), 800);
  };

  const active = isHovered || isClicked;

  return (
    <div
      className="flex items-center gap-2.5 cursor-pointer select-none group pointer-events-auto"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={handleClick}
    >
      <div className="relative w-8 h-8 md:w-9 md:h-9 rounded-lg bg-white border border-[#E6DFD4] shadow-sm flex items-center justify-center overflow-hidden">
        <motion.div
          animate={{
            scale: isClicked ? [1, 1.12, 0.96, 1] : active ? 1.06 : 1,
            y: active ? -1 : 0,
            x: active ? 1 : 0,
          }}
          transition={{ type: 'spring', stiffness: 320, damping: 18 }}
          className="w-7 h-7 flex items-center justify-center"
        >
          <ClnchLogo
            variant={active ? 'top-right' : 'middle'}
            alt="CLNCH"
            className="w-6 h-6 object-contain"
          />
        </motion.div>
      </div>

      <span className="text-lg md:text-xl font-black tracking-tighter text-[#222222] group-hover:text-[#0066D6] transition-colors duration-300">
        CLNCH.app
      </span>
    </div>
  );
}

// ── Kikai tooltip ────────────────────────────────────────────────────────────
function KikaiTranslation({ side = 'left' }: { side?: 'left' | 'right' }) {
  const [isOpen, setIsOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function outside(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setIsOpen(false);
    }
    document.addEventListener('mousedown', outside);
    return () => document.removeEventListener('mousedown', outside);
  }, []);

  const show = isOpen || isHovered;

  return (
    <div
      ref={ref}
      className="relative inline-block cursor-pointer select-none"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      onClick={(e) => { e.stopPropagation(); setIsOpen(!isOpen); }}
    >
      <span className="flex items-center gap-1.5 text-[#5c534a] hover:text-[#222222] transition-colors text-[9px] font-bold uppercase tracking-widest whitespace-nowrap">
        Kikai-tsukamu (機会をつかむ)
        <Rocket className="w-3 h-3 text-[#0066D6] shrink-0" />
      </span>
      <AnimatePresence>
        {show && (
          <motion.div
            initial={{ opacity: 0, y: 8, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.95 }}
            transition={{ duration: 0.15 }}
            className={`absolute bottom-full mb-3 z-[200] w-64 p-3.5 rounded-xl bg-neutral-900 border border-white/10 shadow-2xl ${side === 'right' ? 'right-0' : 'left-0'}`}
          >
            <div className={`absolute top-full w-3 h-3 bg-neutral-900 border-r border-b border-white/10 rotate-45 -translate-y-1.5 ${side === 'right' ? 'right-4' : 'left-4'}`} />
            <p className="text-[11px] leading-relaxed text-white/90">
              Translates to{' '}
              <span className="text-[#28C8F4] font-semibold">"to seize the opportunity"</span>{' '}
              or{' '}
              <span className="text-[#28C8F4] font-semibold">"clinch the chance"</span>.
            </p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

interface AuthPageProps {
  initialMode?: 'signup' | 'login';
}

export default function AuthPage({ initialMode }: AuthPageProps) {
  const [mode, setMode] = useState<'signup' | 'login'>(initialMode ?? 'login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState(false);
  const [showOnboardingPrompt, setShowOnboardingPrompt] = useState(false);
  const [showFeedbackForm, setShowFeedbackForm] = useState(false);
  const [feedbackName, setFeedbackName] = useState('');
  const [feedbackWhatsapp, setFeedbackWhatsapp] = useState('');
  const [feedbackSubmitting, setFeedbackSubmitting] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const { signIn, signUp } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (initialMode) {
      setMode(initialMode);
      setError('');
    }
  }, [initialMode]);

  const switchMode = useCallback(
    (nextMode: 'login' | 'signup') => {
      setMode(nextMode);
      setError('');
      navigate(nextMode === 'login' ? '/login' : '/register');
    },
    [navigate]
  );

  const handleGoogleSignIn = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setError('Supabase is not configured in this deployment build (missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).');
      return;
    }
    setSubmitting(true);
    setError('');
    analytics.trackAuthEvent('oauth_started', { provider: 'google' });
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin + '/' },
      });
      if (error) {
        analytics.trackAuthEvent('auth_failed', { mode: 'oauth', provider: 'google' });
        analytics.trackError('auth_google_oauth', error);
        setError(error.message);
        setSubmitting(false);
      }
    } catch (err) {
      analytics.trackAuthEvent('auth_failed', { mode: 'oauth', provider: 'google' });
      analytics.trackError('auth_google_oauth', err);
      setError('Failed to initiate Google sign in');
      setSubmitting(false);
    }
  }, []);

  const handleSubmit = useCallback(async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!isSupabaseConfigured) {
      setError('Supabase is not configured in this deployment build (missing VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY).');
      return;
    }
    if (password.length < 6) { setError('Password must be at least 6 characters'); return; }
    setSubmitting(true);
    try {
      if (mode === 'login') {
        const { error } = await signIn(email, password);
        if (error) {
          setError(error.message || 'Invalid credentials. Please try again.');
        } else {
          setSuccess(true);
        }
      } else {
        const { error, needsConfirmation } = await signUp(email, password);
        if (error) {
          setError(error.message || 'Sign up failed. Please try again.');
        } else if (needsConfirmation) {
          setError('Check your email for a confirmation link, then come back to sign in.');
        } else {
          setSuccess(true);
          setTimeout(() => navigate('/onboarding'), 400);
        }
      }
    } catch {
      setError('Could not reach the server. Check your connection and try again.');
    } finally { setSubmitting(false); }
  }, [mode, email, password, signIn, signUp]);

  const handleOnboardingChoice = useCallback((choice: 'yes' | 'no') => {
    if (choice === 'yes') {
      setShowFeedbackForm(true);
    } else {
      setSuccess(true);
      setTimeout(() => navigate('/'), 800);
    }
  }, [navigate]);

  const handleFeedbackSubmit = useCallback(async () => {
    setFeedbackSubmitting(true);
    try {
      const { data: { user: currentUser } } = await supabase.auth.getUser();
      if (currentUser) {
        await supabase
          .from('user_profiles')
          .update({ full_name: feedbackName || null, whatsapp_number: feedbackWhatsapp || null })
          .eq('user_id', currentUser.id);
      }
    } catch { /* non-critical — proceed */ } finally {
      setFeedbackSubmitting(false);
      setSuccess(true);
      setTimeout(() => navigate('/'), 800);
    }
  }, [feedbackName, feedbackWhatsapp, navigate]);

  return (
    <div className="relative h-screen w-full font-sans text-[#222222] selection:bg-[#0066D6]/15 bg-[#f6f1e8] overflow-hidden">

      <div className="absolute inset-0 z-0 overflow-hidden">
        <AuthStickerBackground />
      </div>

      {/* Split layout */}
      <div className="absolute inset-0 z-10 flex flex-col lg:flex-row">

        {/* ── LEFT PANEL ── */}
        <div
          className="relative w-full lg:w-1/2 h-full flex flex-col overflow-hidden border-b lg:border-b-0 lg:border-r border-[#e6dfd4]/80"
        >

          {/* Soft panel so the form stays readable over the illustrated field */}
          <div
            className="absolute inset-0 z-0 bg-transparent lg:bg-[#f6f1e8]/88 lg:backdrop-blur-[10px]"
            aria-hidden="true"
          />

          {/* Content layer */}
          <div
            className="relative z-10 flex flex-col h-full overflow-y-auto no-scrollbar pt-[196px] lg:pt-14"
          >
            <div className="flex flex-col px-6 md:px-10 pt-2 pb-8">

              <div className="relative mb-5">
                <div className="absolute left-0 top-0 bottom-0 w-px bg-[#cfc4b6]" />
                <span
                  className="block pointer-events-none select-none text-[#222222]"
                  style={{
                    fontSize: 'clamp(64px, 11.5vw, 148px)',
                    fontWeight: 900,
                    letterSpacing: '-0.04em',
                    lineHeight: 1,
                  }}
                >
                  CLNCH
                </span>
              </div>

              {/* Auth card zone */}
              <AnimatePresence mode="wait">

                {/* ── Main auth form ── */}
                {!showOnboardingPrompt && !success && (
                  <motion.div
                    key="form"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="w-full max-w-md rounded-2xl border border-[#e6dfd4] relative overflow-hidden shadow-[0_18px_40px_rgba(70,48,28,0.08)]"
                    style={{ background: 'rgba(255, 253, 249, 0.94)' }}
                  >
                    <div className="absolute top-0 right-0 w-32 h-32 bg-[#0066D6]/8 rounded-full blur-3xl pointer-events-none" />
                    <div className="p-5 flex flex-col gap-4">

                      {/* Header */}
                      <div>
                        <h2 className="text-xl font-bold tracking-tight text-[#222222] mb-1">
                          Welcome to CLNCH.
                        </h2>
                        <p className="text-xs text-[#5c534a] leading-relaxed">
                          {mode === 'signup'
                            ? 'Create your account to get started. CLNCH keeps your data on your device.'
                            : 'Sign in to get started. CLNCH keeps your data on your device.'}
                        </p>
                      </div>

                      {/* Login / Sign up selector */}
                      <div
                        className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[#f3eee6] border border-[#e6dfd4]"
                        role="tablist"
                        aria-label="Choose login or sign up"
                      >
                        <button
                          type="button"
                          role="tab"
                          aria-selected={mode === 'login'}
                          onClick={() => switchMode('login')}
                          className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            mode === 'login'
                              ? 'bg-[#0066D6] text-white shadow-sm'
                              : 'text-[#5c534a] hover:text-[#222222] hover:bg-[#f3eee6]'
                          }`}
                        >
                          Log in
                        </button>
                        <button
                          type="button"
                          role="tab"
                          aria-selected={mode === 'signup'}
                          onClick={() => switchMode('signup')}
                          className={`py-2 px-3 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                            mode === 'signup'
                              ? 'bg-[#0066D6] text-white shadow-sm'
                              : 'text-[#5c534a] hover:text-[#222222] hover:bg-[#f3eee6]'
                          }`}
                        >
                          Sign up
                        </button>
                      </div>

                      {/* Google button */}
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={handleGoogleSignIn}
                        className="w-full bg-white text-neutral-900 hover:bg-[#f7f3ec] border border-[#e6dfd4] py-3 px-4 rounded-xl font-semibold text-sm flex items-center justify-center gap-3 transition-all cursor-pointer active:scale-[0.98] disabled:opacity-60"
                      >
                        <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24">
                          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                        </svg>
                        Continue with Google
                      </button>

                      {/* Divider */}
                      <div className="flex items-center gap-3">
                        <div className="h-px flex-grow bg-[#e6dfd4]" />
                        <span className="text-[10px] text-[#6b6258]">or</span>
                        <div className="h-px flex-grow bg-[#e6dfd4]" />
                      </div>

                      {/* Email + password form */}
                      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
                        <div className="relative">
                          <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8a8076] pointer-events-none" />
                          <input
                            type="email"
                            required
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            placeholder="you@email.com"
                            className="auth-form-input w-full rounded-xl py-3 pl-11 pr-4 text-sm text-[#222222] placeholder-[#8a8076] focus:outline-none focus:border-[#0066D6]/70 transition-all caret-[#222222]"
                            style={{ background: '#fffdf9', border: '1px solid #e6dfd4', color: '#222222' }}
                          />
                        </div>
                        <div className="relative">
                          <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8a8076] pointer-events-none" />
                          <input
                            id="auth-password"
                            type={passwordVisible ? 'text' : 'password'}
                            required
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            placeholder="Password"
                            className="auth-form-input w-full rounded-xl py-3 pl-11 pr-12 text-sm text-[#222222] placeholder-[#8a8076] focus:outline-none focus:border-[#0066D6]/70 transition-all caret-[#222222]"
                            style={{ background: '#fffdf9', border: '1px solid #e6dfd4', color: '#222222' }}
                          />
                          <button
                            type="button"
                            onClick={() => setPasswordVisible((visible) => !visible)}
                            aria-label={passwordVisible ? 'Hide password' : 'Show password'}
                            aria-pressed={passwordVisible}
                            aria-controls="auth-password"
                            className="absolute right-3 top-1/2 z-10 -translate-y-1/2 rounded-md p-1 text-[#5c534a] hover:text-[#222222] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0066D6] transition-colors cursor-pointer"
                          >
                            {passwordVisible ? (
                              <EyeOff aria-hidden="true" className="w-4 h-4" />
                            ) : (
                              <Eye aria-hidden="true" className="w-4 h-4" />
                            )}
                          </button>
                        </div>

                        {error && (
                          <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} className="bg-red-50 border border-red-200 rounded-xl px-3 py-2 text-xs text-red-700">
                            {error}
                          </motion.p>
                        )}

                        <button
                          type="submit"
                          disabled={submitting}
                          className="w-full bg-[#0066D6] hover:bg-[#0052B0] text-white py-3 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] disabled:opacity-60"
                        >
                          {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : mode === 'signup' ? 'Create account' : 'Sign in'}
                        </button>

                        {/* Mode toggle link */}
                        <p className="text-center text-xs text-[#5c534a]">
                          {mode === 'signup' ? (
                            <>Already have an account?{' '}
                              <button type="button" onClick={() => switchMode('login')} className="text-[#0066D6] hover:underline cursor-pointer font-medium">Sign in</button>
                            </>
                          ) : (
                            <>Don&apos;t have an account?{' '}
                              <button type="button" onClick={() => switchMode('signup')} className="text-[#0066D6] hover:underline cursor-pointer font-medium">Create account</button>
                            </>
                          )}
                        </p>
                      </form>
                    </div>
                  </motion.div>
                )}

                {/* ── Onboarding prompt ── */}
                {showOnboardingPrompt && !showFeedbackForm && !success && (
                  <motion.div
                    key="onboarding-prompt"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="w-full max-w-md rounded-2xl border border-[#e6dfd4] overflow-hidden relative shadow-[0_18px_40px_rgba(70,48,28,0.08)]"
                    style={{ background: 'rgba(255, 253, 249, 0.94)' }}
                  >
                    <div className="absolute top-0 inset-x-0 h-0.5 bg-gradient-to-r from-[#0066D6] to-[#14D6B8]" />
                    <div className="p-5">
                      <h3 className="text-base font-bold tracking-tight mb-1 text-[#222222]">You&apos;re in!</h3>
                      <p className="text-xs text-[#5c534a] leading-relaxed mb-5">Before you dive in — would you like to help us shape CLNCH? It only takes 30 seconds.</p>
                      <div className="flex flex-col gap-2">
                        <button
                          onClick={() => handleOnboardingChoice('yes')}
                          className="w-full bg-[#0066D6] hover:bg-[#0052B0] text-white py-3 rounded-xl font-bold text-sm transition-all cursor-pointer active:scale-[0.98]"
                        >
                          Yes, happy to help
                        </button>
                        <button
                          onClick={() => handleOnboardingChoice('no')}
                          className="w-full bg-[#f3eee6] hover:bg-[#ebe4d8] border border-[#e6dfd4] text-[#5c534a] hover:text-[#222222] py-3 rounded-xl font-medium text-sm transition-all cursor-pointer"
                        >
                          No thanks, take me in
                        </button>
                      </div>
                    </div>
                  </motion.div>
                )}

                {/* ── Help us improve CLNCH feedback form ── */}
                {showFeedbackForm && !success && (
                  <motion.div
                    key="feedback"
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -10 }}
                    className="w-full max-w-md rounded-2xl border border-[#e6dfd4] overflow-hidden shadow-[0_18px_40px_rgba(70,48,28,0.08)]"
                    style={{ background: 'rgba(255, 253, 249, 0.94)' }}
                  >
                    <div className="p-5 flex flex-col gap-4">
                      <div>
                        <h3 className="text-lg font-bold tracking-tight text-[#222222] mb-2">Help us improve CLNCH</h3>
                        <p className="text-xs text-[#5c534a] leading-relaxed">
                          CLNCH is in active development and we talk to early users a lot. Leave your details if you&apos;re open to us reaching out for user testing and feedback. Both fields are optional, and that&apos;s all they&apos;re used for.
                        </p>
                      </div>

                      <div className="flex flex-col gap-3">
                        <div>
                          <label className="text-[9px] font-bold text-[#6b6258] uppercase tracking-widest mb-1.5 block">
                            Name <span className="text-[#8a8076] normal-case tracking-normal font-normal">(optional)</span>
                          </label>
                          <input
                            type="text"
                            value={feedbackName}
                            onChange={(e) => setFeedbackName(e.target.value)}
                            placeholder="Your name"
                            className="w-full rounded-xl py-3 px-4 text-sm placeholder-[#8a8076] focus:outline-none focus:border-[#0066D6]/70 transition-all caret-[#222222]"
                            style={{ background: '#fffdf9', border: '1px solid #e6dfd4', color: '#222222' }}
                          />
                        </div>
                        <div>
                          <label className="text-[9px] font-bold text-[#6b6258] uppercase tracking-widest mb-1.5 block">
                            WhatsApp Number <span className="text-[#8a8076] normal-case tracking-normal font-normal">(optional)</span>
                          </label>
                          <input
                            type="tel"
                            value={feedbackWhatsapp}
                            onChange={(e) => setFeedbackWhatsapp(e.target.value)}
                            placeholder="+1 234 567 8900"
                            className="w-full rounded-xl py-3 px-4 text-sm placeholder-[#8a8076] focus:outline-none focus:border-[#0066D6]/70 transition-all caret-[#222222]"
                            style={{ background: '#fffdf9', border: '1px solid #e6dfd4', color: '#222222' }}
                          />
                        </div>
                      </div>

                      <button
                        onClick={handleFeedbackSubmit}
                        disabled={feedbackSubmitting}
                        className="w-full bg-[#0066D6] hover:bg-[#0052B0] text-white py-3 rounded-xl font-bold text-sm transition-all flex items-center justify-center gap-2 cursor-pointer active:scale-[0.98] disabled:opacity-60"
                      >
                        {feedbackSubmitting ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Continue'}
                      </button>
                    </div>
                  </motion.div>
                )}

                {/* ── Redirecting ── */}
                {success && (
                  <motion.div
                    key="success"
                    initial={{ opacity: 0, scale: 0.95 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="w-full max-w-md rounded-2xl border border-[#0066D6]/25 p-6 text-center relative overflow-hidden shadow-[0_18px_40px_rgba(70,48,28,0.08)]"
                    style={{ background: 'rgba(255, 253, 249, 0.94)' }}
                  >
                    <div className="absolute top-0 inset-x-0 h-0.5 bg-gradient-to-r from-[#0066D6] to-[#14D6B8]" />
                    <div className="flex justify-center mb-3">
                      <div className="w-12 h-12 bg-[#0066D6]/10 rounded-full flex items-center justify-center border border-[#0066D6]/25">
                        <CheckCircle2 className="w-6 h-6 text-[#0066D6]" />
                      </div>
                    </div>
                    <h3 className="text-base font-bold tracking-tight mb-1 text-[#222222]">Welcome to CLNCH</h3>
                    <p className="text-xs text-[#5c534a] leading-relaxed">Taking you to your workspace...</p>
                  </motion.div>
                )}

              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* ── RIGHT PANEL ── */}
        <div className="relative hidden lg:flex w-1/2 h-full flex-col overflow-hidden">

          {/* CONNECT WITH US — vertical right edge label */}
          <div className="absolute right-6 top-1/2 -translate-y-1/2 z-10 pointer-events-none">
            <span
              className="text-[9px] font-bold uppercase tracking-[0.35em] text-[#8a8076]"
              style={{ writingMode: 'vertical-rl', transform: 'rotate(180deg)' }}
            >
              Connect With Us
            </span>
          </div>

          {/* Social hub — horizontal row at the bottom */}
          <div className="absolute bottom-0 inset-x-0 z-10">
            {/* Social cards row */}
            <div className="flex border-t border-[#e6dfd4]">
              {SOCIAL_HUB.map((item, i) => (
                <motion.a
                  key={item.label}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.15 + i * 0.07 }}
                  className={`group flex-1 flex flex-col items-center gap-1.5 py-4 px-3 border-r border-[#e6dfd4] last:border-r-0 backdrop-blur-md transition-all duration-300 hover:-translate-y-1 active:translate-y-0 ${item.color}`}
                  style={{ background: 'rgba(255, 253, 249, 0.82)' }}
                >
                  <div className="w-8 h-8 rounded-xl bg-white border border-[#e6dfd4] flex items-center justify-center group-hover:border-current transition-colors">
                    <item.icon className="w-4 h-4 text-[#3f3832] group-hover:text-inherit transition-colors" />
                  </div>
                  <span className="text-[9px] font-bold uppercase tracking-widest text-[#3f3832] group-hover:text-inherit transition-colors">{item.label}</span>
                  <span className="text-[10px] text-[#6b6258] font-mono group-hover:text-[#222222] transition-colors">{item.handle}</span>
                </motion.a>
              ))}
            </div>

            {/* Footer strip: Explore + Kikai */}
            <div className="flex items-center justify-between px-5 py-2.5 border-t border-[#e6dfd4] bg-[#fffdf9]/90 backdrop-blur-md">
              <a
                href="#"
                className="text-[9px] font-bold uppercase tracking-widest text-[#5c534a] hover:text-[#222222] transition-colors flex items-center gap-1"
              >
                Explore Our Page <ArrowUpRight className="w-3 h-3" />
              </a>
              <KikaiTranslation side="right" />
            </div>
          </div>
        </div>
      </div>

      {/* ── Fixed nav — minimal ── */}
      <nav className="fixed top-0 left-0 w-full z-50 flex items-center justify-between px-6 md:px-10 py-5 pointer-events-none">
        <AnimatedLogo />
        <button
          className="lg:hidden p-2 text-[#3f3832] hover:text-[#222222] pointer-events-auto"
          onClick={() => setIsMenuOpen(true)}
        >
          <Menu className="w-6 h-6" />
        </button>
      </nav>

      {/* ── Mobile menu ── */}
      <AnimatePresence>
        {isMenuOpen && (
          <motion.div
            initial={{ opacity: 0, x: '100%' }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: '100%' }}
            transition={{ type: 'spring', damping: 25, stiffness: 200 }}
            className="fixed inset-0 z-[100] bg-[#f6f1e8] pointer-events-auto flex flex-col"
          >
            <div className="flex items-center justify-between px-6 py-6">
              <AnimatedLogo />
              <button onClick={() => setIsMenuOpen(false)} className="p-2 text-[#3f3832] hover:text-[#222222]">
                <CloseIcon className="w-7 h-7" />
              </button>
            </div>
            <div className="flex-grow flex flex-col justify-center px-10 gap-4">
              {SOCIAL_HUB.map(({ icon: Icon, label, url, handle }, i) => (
                <motion.a
                  key={label}
                  initial={{ opacity: 0, x: -20 }}
                  animate={{ opacity: 1, x: 0 }}
                  transition={{ delay: 0.06 + i * 0.05 }}
                  href={url}
                  onClick={() => setIsMenuOpen(false)}
                  className="flex items-center gap-4 group"
                >
                  <div className="w-11 h-11 rounded-xl bg-white border border-[#e6dfd4] flex items-center justify-center group-hover:bg-[#0066D6]/10 group-hover:border-[#0066D6]/35 transition-colors">
                    <Icon className="w-5 h-5 text-[#0066D6]" />
                  </div>
                  <div className="flex flex-col">
                    <span className="text-xl font-bold tracking-tighter text-[#222222]">{label}</span>
                    <span className="text-xs text-[#6b6258] font-mono">{handle}</span>
                  </div>
                </motion.a>
              ))}
            </div>
            <div className="px-10 py-6 border-t border-[#e6dfd4] flex flex-col gap-3">
              <a href="#" className="text-[10px] font-bold uppercase tracking-widest text-[#6b6258] hover:text-[#222222] transition-colors flex items-center gap-1 w-fit">
                Explore Our Page <ArrowUpRight className="w-3 h-3" />
              </a>
              <KikaiTranslation side="left" />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
