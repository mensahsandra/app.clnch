import { useCallback, useEffect, useState, useRef } from 'react';
import { useOnboarding } from '../context/OnboardingContext';
import { X, ArrowRight, ArrowLeft, RotateCcw, MapPin } from 'lucide-react';

export interface TourStep {
  id: string;
  title: string;
  description: string;
  targetSelector: string;
  placement?: 'top' | 'bottom' | 'left' | 'right';
}

export const DEFAULT_TOUR_STEPS: TourStep[] = [
  {
    id: 'workspace',
    title: 'Workspace',
    description: 'Your main CLNCH workspace brings saved context, daily priorities, and memory search together in one calm view.',
    targetSelector: '[data-tour="workspace"]',
    placement: 'bottom',
  },
  {
    id: 'fast-capture',
    title: 'Fast Capture',
    description: 'Copy any link or note, then press Ctrl+Shift+V or click + to save it straight into your workspace.',
    targetSelector: '[data-tour="fast-capture"]',
    placement: 'left',
  },
  {
    id: 'discover',
    title: 'Discover',
    description: 'Explore curated fellowships, grants, roles, and events matched to your profile and interests.',
    targetSelector: '[data-tour="discover"]',
    placement: 'right',
  },
  {
    id: 'goals',
    title: 'Goals',
    description: 'Track what you are working toward, view connected captures, and see what needs your attention next.',
    targetSelector: '[data-tour="goals"]',
    placement: 'top',
  },
];

interface SpotlightTourProps {
  steps?: TourStep[];
  onComplete?: () => void;
  onSkip?: () => void;
}

export default function SpotlightTour({ steps = DEFAULT_TOUR_STEPS, onComplete, onSkip }: SpotlightTourProps) {
  const { spotlightStep, spotlightCompleted, setSpotlightStep, setSpotlightCompleted, saveProfile } = useOnboarding();
  const [active, setActive] = useState(false);
  const clampStep = useCallback(
    (raw: number) => Math.min(Math.max(0, raw), Math.max(0, steps.length - 1)),
    [steps.length]
  );
  const [currentStep, setCurrentStep] = useState(() => clampStep(spotlightStep));
  const [targetRect, setTargetRect] = useState<DOMRect | null>(null);
  const [tooltipPos, setTooltipPos] = useState({ x: 0, y: 0 });
  const stepRef = useRef(currentStep);
  stepRef.current = currentStep;
  const completedRef = useRef(spotlightCompleted);

  useEffect(() => {
    setCurrentStep(clampStep(spotlightStep));
  }, [spotlightStep, clampStep]);

  // Only activate once, after profile has loaded and tour hasn't been completed
  useEffect(() => {
    if (!spotlightCompleted && !completedRef.current) {
      const timer = setTimeout(() => setActive(true), 600);
      return () => clearTimeout(timer);
    }
  }, [spotlightCompleted]);

  const totalSteps = steps.length;
  const step = steps[currentStep];

  const calculateTooltipPos = useCallback((rect: DOMRect | null, placement: string) => {
    const tooltipWidth = 320;
    const tooltipHeight = 178;
    const padding = 16;

    if (!rect || (rect.width === 0 && rect.height === 0)) {
      setTooltipPos({
        x: Math.max(padding, (window.innerWidth - tooltipWidth) / 2),
        y: Math.max(padding, (window.innerHeight - tooltipHeight) / 2),
      });
      return;
    }

    let x = 0;
    let y = 0;

    switch (placement) {
      case 'bottom':
        x = rect.left + rect.width / 2 - tooltipWidth / 2;
        y = rect.bottom + padding;
        break;
      case 'top':
        x = rect.left + rect.width / 2 - tooltipWidth / 2;
        y = rect.top - tooltipHeight - padding;
        break;
      case 'left':
        x = rect.left - tooltipWidth - padding;
        y = rect.top + rect.height / 2 - tooltipHeight / 2;
        break;
      case 'right':
        x = rect.right + padding;
        y = rect.top + rect.height / 2 - tooltipHeight / 2;
        break;
      default:
        x = rect.left + rect.width / 2 - tooltipWidth / 2;
        y = rect.bottom + padding;
    }

    x = Math.max(padding, Math.min(x, window.innerWidth - tooltipWidth - padding));
    y = Math.max(padding, Math.min(y, window.innerHeight - tooltipHeight - padding));

    setTooltipPos({ x, y });
  }, []);

  const updateTarget = useCallback(() => {
    if (!step) return;
    const el = document.querySelector(step.targetSelector);
    if (el) {
      const rect = el.getBoundingClientRect();
      setTargetRect(rect);
      calculateTooltipPos(rect, step.placement || 'bottom');
    } else {
      setTargetRect(null);
      calculateTooltipPos(null, 'center');
    }
  }, [step, calculateTooltipPos]);

  useEffect(() => {
    if (!active || !step) return;
    const el = document.querySelector(step.targetSelector);
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    }
    updateTarget();
    const delayedMeasure = window.setTimeout(updateTarget, 220);
    const handleResize = () => updateTarget();
    const handleScroll = () => updateTarget();
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.clearTimeout(delayedMeasure);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [active, step, updateTarget]);

  const handleNext = useCallback(async () => {
    if (currentStep < totalSteps - 1) {
      const next = currentStep + 1;
      setCurrentStep(next);
      setSpotlightStep(next);
      await saveProfile({ spotlightStep: next });
    } else {
      setSpotlightCompleted(true);
      setActive(false);
      await saveProfile({ spotlightCompleted: true, spotlightStep: totalSteps - 1 });
      onComplete?.();
    }
  }, [currentStep, totalSteps, setSpotlightStep, setSpotlightCompleted, saveProfile, onComplete]);

  const handleBack = useCallback(async () => {
    if (currentStep > 0) {
      const prev = currentStep - 1;
      setCurrentStep(prev);
      setSpotlightStep(prev);
      await saveProfile({ spotlightStep: prev });
    }
  }, [currentStep, setSpotlightStep, saveProfile]);

  const handleSkip = useCallback(async () => {
    setSpotlightCompleted(true);
    setActive(false);
    await saveProfile({ spotlightCompleted: true });
    onSkip?.();
  }, [setSpotlightCompleted, saveProfile, onSkip]);

  if (!active || !step) return null;

  return (
    <div className="fixed inset-0 z-[9999] pointer-events-none" role="dialog" aria-modal="true" aria-label={`Workspace tour: ${step.title}`}>
      {/* Dimmed overlay with spotlight cutout */}
      <svg className="absolute inset-0 w-full h-full pointer-events-auto">
        <defs>
          <mask id="spotlight-mask">
            <rect x="0" y="0" width="100%" height="100%" fill="white" />
            {targetRect && (
              <rect
                x={targetRect.left - 4}
                y={targetRect.top - 4}
                width={targetRect.width + 8}
                height={targetRect.height + 8}
                rx={10}
                fill="black"
              />
            )}
          </mask>
        </defs>
        <rect x="0" y="0" width="100%" height="100%" fill="rgba(23, 59, 53, 0.52)" mask="url(#spotlight-mask)" />
      </svg>

      {/* Warm amber highlight border around target */}
      {targetRect && (
        <div
          className="absolute pointer-events-auto border-2 border-warm-accent rounded-[10px] shadow-lg transition-all duration-300"
          style={{
            left: targetRect.left - 4,
            top: targetRect.top - 4,
            width: targetRect.width + 8,
            height: targetRect.height + 8,
            boxShadow: '0 0 0 4px var(--color-warm-accent-subtle, rgba(209, 138, 69, 0.2))',
          }}
        />
      )}

      {/* Tooltip Card */}
      <div
        className="absolute pointer-events-auto bg-card-white border border-card-border rounded-xl shadow-2xl p-4 w-80 transition-all duration-300"
        style={{ left: tooltipPos.x, top: tooltipPos.y }}
      >
        {/* Step indicator */}
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-warm-accent/15 flex items-center justify-center">
              <MapPin className="w-3 h-3 text-warm-accent" aria-hidden="true" />
            </div>
            <span className="text-xs font-semibold text-warm-accent tabular-nums">
              Step {currentStep + 1} of {totalSteps}
            </span>
          </div>
          <button
            type="button"
            onClick={handleSkip}
            aria-label="Close workspace tour"
            className="text-slate hover:text-charcoal transition-colors pointer-events-auto cursor-pointer rounded p-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <h3 className="text-sm font-bold text-charcoal mb-1.5">{step.title}</h3>
        <p className="text-xs text-body leading-relaxed mb-4">{step.description}</p>

        {/* Progress dots */}
        <div className="flex items-center gap-1.5 mb-4">
          {steps.map((s, i) => (
            <div
              key={s.id}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                i <= currentStep ? 'bg-warm-accent w-4' : 'bg-card-border w-1.5'
              }`}
            />
          ))}
        </div>

        {/* Actions */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={handleBack}
            disabled={currentStep === 0}
            className={`flex items-center gap-1 text-xs font-medium transition-colors rounded px-1 py-0.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
              currentStep === 0
                ? 'text-slate/45 cursor-not-allowed'
                : 'text-body hover:text-charcoal cursor-pointer'
            }`}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back
          </button>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleSkip}
              className="text-xs text-slate hover:text-charcoal transition-colors cursor-pointer rounded px-1.5 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              Skip tour
            </button>
            <button
              type="button"
              onClick={handleNext}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-primary hover:bg-primary-hover text-white text-xs font-semibold rounded-lg transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/50"
            >
              {currentStep === totalSteps - 1 ? 'Finish' : 'Next'}
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function TourRestartButton({ onClick }: { onClick?: () => void }) {
  const { spotlightCompleted, setSpotlightCompleted, setSpotlightStep, saveProfile } = useOnboarding();

  const handleRestart = useCallback(async () => {
    setSpotlightStep(0);
    setSpotlightCompleted(false);
    await saveProfile({ spotlightCompleted: false, spotlightStep: 0 });
    onClick?.();
  }, [setSpotlightStep, setSpotlightCompleted, saveProfile, onClick]);

  if (!spotlightCompleted) return null;

  return (
    <button
      type="button"
      onClick={handleRestart}
      className="flex items-center gap-2 text-xs text-body hover:text-primary transition-colors cursor-pointer"
    >
      <RotateCcw className="w-3.5 h-3.5" />
      Restart tour
    </button>
  );
}
