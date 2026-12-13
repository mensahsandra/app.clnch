import type {
  CaptureChecklistItem,
  CaptureChecklistStatus,
  AssessmentResultData,
} from '../types/intelligence';

export type NormalizedCaptureKind =
  | 'opportunity'
  | 'event'
  | 'research_paper'
  | 'webpage'
  | 'screenshot'
  | 'document'
  | 'note';

export function deriveDefaultChecklistItems(opts: {
  kind: NormalizedCaptureKind;
  isOpportunity: boolean;
  requirements?: string[];
  deadline?: string;
}): CaptureChecklistItem[] {
  if (opts.kind === 'event') {
    return [
      {
        id: 'chk_event_schedule',
        label: opts.deadline
          ? `Confirm event date (${opts.deadline}) and schedule`
          : 'Confirm event date and schedule',
        required: true,
        completed: false,
      },
      {
        id: 'chk_event_register',
        label: 'Complete registration or RSVP on official page',
        required: true,
        completed: false,
      },
      {
        id: 'chk_event_prep',
        label: 'Save attendance link, venue notes, or questions',
        required: false,
        completed: false,
      },
    ];
  }

  if (opts.isOpportunity || opts.kind === 'opportunity') {
    const reqHint =
      opts.requirements && opts.requirements.length > 0
        ? ` (${opts.requirements.length} extracted criteria)`
        : '';
    return [
      {
        id: 'chk_opp_eligibility',
        label: `Confirm eligibility${reqHint}`,
        required: true,
        completed: false,
      },
      {
        id: 'chk_opp_documents',
        label: 'Review the required documents',
        required: true,
        completed: false,
      },
      {
        id: 'chk_opp_materials',
        label: 'Prepare CV and supporting statement',
        required: true,
        completed: false,
      },
      {
        id: 'chk_opp_complete',
        label: 'Complete the application',
        required: true,
        completed: false,
      },
      {
        id: 'chk_opp_record',
        label: 'Submit and retain a record',
        required: false,
        completed: false,
      },
    ];
  }

  return [];
}

export function deriveRecommendedSteps(opts: {
  kind: NormalizedCaptureKind;
  isOpportunity: boolean;
  assessment?: AssessmentResultData | null;
  checklistItems?: CaptureChecklistItem[];
  customSteps?: string[];
}): string[] {
  if (opts.customSteps && opts.customSteps.length > 0) {
    return opts.customSteps;
  }
  if (opts.assessment?.recommendations && opts.assessment.recommendations.length > 0) {
    return opts.assessment.recommendations;
  }
  if (opts.kind === 'event') {
    return [
      'Verify event date, timezone, and registration window.',
      'Complete registration through the official source.',
      'Note key sessions or speakers relevant to your goals.',
    ];
  }
  if (opts.isOpportunity || opts.kind === 'opportunity') {
    return [
      'Confirm eligibility.',
      'Review the required documents.',
      'Prepare the CV and supporting statement.',
      'Complete the application.',
      'Submit and retain a record.',
    ];
  }
  return [];
}

export function computeChecklistSummary(items: CaptureChecklistItem[]): {
  total: number;
  completedCount: number;
  requiredTotal: number;
  requiredCompletedCount: number;
  status: CaptureChecklistStatus;
} {
  const total = items.length;
  const completedCount = items.filter((i) => i.completed).length;
  const requiredItems = items.filter((i) => i.required);
  const requiredTotal = requiredItems.length;
  const requiredCompletedCount = requiredItems.filter((i) => i.completed).length;

  let status: CaptureChecklistStatus = 'not_started';
  if (
    (requiredTotal > 0 && requiredCompletedCount === requiredTotal) ||
    (requiredTotal === 0 && total > 0 && completedCount === total)
  ) {
    status = 'complete';
  } else if (completedCount > 0) {
    status = 'in_progress';
  }

  return {
    total,
    completedCount,
    requiredTotal,
    requiredCompletedCount,
    status,
  };
}
