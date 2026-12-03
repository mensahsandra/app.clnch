import { useState } from 'react';
import {
  X,
  Calendar,
  Clock,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  HelpCircle,
  RotateCcw,
  Ban,
  UserX,
  MessageSquare,
  ArrowRight,
  Plus,
} from 'lucide-react';
import type {
  InterviewRecord,
  InterviewEventStatus,
  AttendanceStatus,
  CancelledBy,
  WithdrawalStatus,
} from '../types/activity';
import {
  saveInterviewRecord,
  getUniversityRecords,
  getJobOpportunityRecords,
  getUserTimezone,
} from '../services/activityLogService';

interface ManualInterviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  initialInterview?: InterviewRecord | null;
  defaultLinkedRecordId?: string;
}

export default function ManualInterviewModal({
  isOpen,
  onClose,
  onSaved,
  initialInterview,
  defaultLinkedRecordId,
}: ManualInterviewModalProps) {
  if (!isOpen) return null;

  const userTz = getUserTimezone();
  const uniApps = getUniversityRecords();
  const jobOpps = getJobOpportunityRecords();

  const linkedCandidates = [
    ...uniApps.map((u) => ({
      id: u.application_id,
      title: `${u.university} - ${u.program_degree}`,
      type: 'university' as const,
    })),
    ...jobOpps.map((j) => ({
      id: j.record_id,
      title: `${j.organization} - ${j.title}`,
      type: (j.record_type as any) || 'job',
    })),
  ];

  const defaultRecord =
    initialInterview?.linked_record_id ||
    defaultLinkedRecordId ||
    linkedCandidates[0]?.id ||
    '';

  // Core required fields
  const [linkedRecordId, setLinkedRecordId] = useState(defaultRecord);
  const [interviewEventStatus, setInterviewEventStatus] = useState<InterviewEventStatus>(
    initialInterview?.interview_event_status || 'Scheduled'
  );

  // Optional editable fields
  const [roundLabel, setRoundLabel] = useState(
    initialInterview?.round_label || 'Round 1 - Technical Screen'
  );
  const [interviewType, setInterviewType] = useState(
    initialInterview?.interview_type || 'Video'
  );
  const [scheduledAt, setScheduledAt] = useState(() => {
    if (initialInterview?.scheduled_at) {
      return initialInterview.scheduled_at.slice(0, 16);
    }
    const d = new Date(Date.now() + 86400000 * 3);
    d.setMinutes(0);
    return d.toISOString().slice(0, 16);
  });
  const [timezone, setTimezone] = useState(initialInterview?.timezone || userTz);
  const [attendanceStatus, setAttendanceStatus] = useState<AttendanceStatus>(
    initialInterview?.attendance_status || 'Not recorded'
  );

  // Cancellation & Rescheduling
  const [cancelledBy, setCancelledBy] = useState<CancelledBy>(
    initialInterview?.cancelled_by || 'Not applicable'
  );
  const [cancellationReason, setCancellationReason] = useState(
    initialInterview?.cancellation_reason || ''
  );
  const [rescheduledAt, setRescheduledAt] = useState(
    initialInterview?.rescheduled_at?.slice(0, 16) || ''
  );

  // Withdrawal
  const [withdrawalStatus, setWithdrawalStatus] = useState<WithdrawalStatus>(
    initialInterview?.withdrawal_status || 'Not withdrawn'
  );
  const [withdrawnAt, setWithdrawnAt] = useState(
    initialInterview?.withdrawn_at?.slice(0, 10) || ''
  );
  const [withdrawalReason, setWithdrawalReason] = useState(
    initialInterview?.withdrawal_reason || ''
  );

  // Result / Feedback
  const [resultOrFeedback, setResultOrFeedback] = useState(
    initialInterview?.result_or_feedback || ''
  );

  // Reflection (separate, skippable prompts)
  const [showReflection, setShowReflection] = useState(
    Boolean(
      initialInterview?.reflection_what_went_well ||
        initialInterview?.reflection_what_felt_difficult ||
        initialInterview?.reflection_role_learnings ||
        initialInterview?.reflection_questions_and_unanswered ||
        initialInterview?.reflection_feedback_commitments ||
        initialInterview?.reflection_chosen_next_step ||
        initialInterview?.interview_event_status === 'Completed'
    )
  );
  const [reflectionWhatWentWell, setReflectionWhatWentWell] = useState(
    initialInterview?.reflection_what_went_well || ''
  );
  const [reflectionWhatFeltDifficult, setReflectionWhatFeltDifficult] = useState(
    initialInterview?.reflection_what_felt_difficult || ''
  );
  const [reflectionRoleLearnings, setReflectionRoleLearnings] = useState(
    initialInterview?.reflection_role_learnings || ''
  );
  const [reflectionQuestions, setReflectionQuestions] = useState(
    initialInterview?.reflection_questions_and_unanswered || ''
  );
  const [reflectionFeedback, setReflectionFeedback] = useState(
    initialInterview?.reflection_feedback_commitments || ''
  );
  const [reflectionChosenNextStep, setReflectionChosenNextStep] = useState(
    initialInterview?.reflection_chosen_next_step || ''
  );

  // Explicit user confirmation to create next task
  const [createTaskFromNextStep, setCreateTaskFromNextStep] = useState(false);

  // Correction note if editing existing record
  const [isCorrection, setIsCorrection] = useState(Boolean(initialInterview));
  const [correctionReason, setCorrectionReason] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkedRecordId) return;

    const matched = linkedCandidates.find((c) => c.id === linkedRecordId);
    const title = matched?.title || 'Tracked Application / Opportunity';
    const type = matched?.type || 'other';

    const record: InterviewRecord = {
      interview_id: initialInterview?.interview_id || `int-${Date.now()}`,
      linked_record_id: linkedRecordId,
      linked_record_title: title,
      linked_record_type: type,
      round_label: roundLabel.trim() || 'Interview Round',
      interview_type: interviewType,
      scheduled_at: scheduledAt ? new Date(scheduledAt).toISOString() : new Date().toISOString(),
      timezone,
      interview_event_status: interviewEventStatus,
      attendance_status: attendanceStatus,
      cancelled_by: interviewEventStatus === 'Cancelled' ? cancelledBy : 'Not applicable',
      cancellation_reason: interviewEventStatus === 'Cancelled' ? cancellationReason : undefined,
      rescheduled_at: interviewEventStatus === 'Rescheduled' && rescheduledAt ? new Date(rescheduledAt).toISOString() : undefined,
      withdrawal_status: withdrawalStatus,
      withdrawn_at: withdrawalStatus === 'User withdrew' && withdrawnAt ? withdrawnAt : undefined,
      withdrawal_reason: withdrawalStatus === 'User withdrew' ? withdrawalReason : undefined,
      result_or_feedback: resultOrFeedback.trim() || undefined,
      reflection_what_went_well: reflectionWhatWentWell.trim() || undefined,
      reflection_what_felt_difficult: reflectionWhatFeltDifficult.trim() || undefined,
      reflection_role_learnings: reflectionRoleLearnings.trim() || undefined,
      reflection_questions_and_unanswered: reflectionQuestions.trim() || undefined,
      reflection_feedback_commitments: reflectionFeedback.trim() || undefined,
      reflection_chosen_next_step: reflectionChosenNextStep.trim() || undefined,
      created_at: initialInterview?.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    saveInterviewRecord(record, {
      isCorrection,
      reason: correctionReason.trim() || (initialInterview ? 'User updated interview details' : undefined),
      createNextTask: createTaskFromNextStep,
    });

    onSaved();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-charcoal/50 backdrop-blur-xs animate-fade-in">
      <div
        className="bg-card-white border border-card-border rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-xl overflow-hidden animate-scale-in"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-card-border flex items-center justify-between bg-card-white flex-shrink-0">
          <div>
            <h2 className="text-base font-bold text-charcoal">
              {initialInterview ? 'Edit Interview Record' : 'Log Interview Record'}
            </h2>
            <p className="text-xs text-slate mt-0.5">
              User-authored only. Never inferred from email, and does not alter application stage.
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate hover:text-charcoal hover:bg-cream transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
          {/* Section 1: Required Quick Log */}
          <div className="space-y-4">
            <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal block">
              1. Core Identification (Required)
            </span>

            {/* Linked Record Selector */}
            <div>
              <label className="block text-xs font-semibold text-charcoal mb-1">
                Linked Application or Opportunity *
              </label>
              <select
                value={linkedRecordId}
                onChange={(e) => setLinkedRecordId(e.target.value)}
                required
                className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs font-medium text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
              >
                {linkedCandidates.map((c) => (
                  <option key={c.id} value={c.id}>
                    [{c.type.toUpperCase()}] {c.title}
                  </option>
                ))}
              </select>
            </div>

            {/* Interview Event Status */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-charcoal mb-1">
                  Interview Event Status *
                </label>
                <select
                  value={interviewEventStatus}
                  onChange={(e) => setInterviewEventStatus(e.target.value as InterviewEventStatus)}
                  required
                  className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs font-semibold text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
                >
                  <option value="Scheduled">Scheduled</option>
                  <option value="Completed">Completed</option>
                  <option value="Rescheduled">Rescheduled</option>
                  <option value="Cancelled">Cancelled</option>
                  <option value="Unknown">Unknown</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-charcoal mb-1">
                  Attendance Status
                </label>
                <select
                  value={attendanceStatus}
                  onChange={(e) => setAttendanceStatus(e.target.value as AttendanceStatus)}
                  className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
                >
                  <option value="Not recorded">Not recorded</option>
                  <option value="Attended">Attended</option>
                  <option value="Did not attend">Did not attend</option>
                  <option value="Not applicable">Not applicable</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 2: Details & Scheduling */}
          <div className="space-y-4 pt-2 border-t border-card-border">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate block">
              2. Round Details & Timing (Optional)
            </span>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate mb-1">Round Label</label>
                <input
                  type="text"
                  value={roundLabel}
                  onChange={(e) => setRoundLabel(e.target.value)}
                  placeholder="e.g. Technical Screen, Panel, Faculty Interview"
                  className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate mb-1">Interview Format</label>
                <select
                  value={interviewType}
                  onChange={(e) => setInterviewType(e.target.value)}
                  className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
                >
                  <option value="Video">Video (Google Meet / Zoom / Teams)</option>
                  <option value="In-person">In-person</option>
                  <option value="Phone">Phone</option>
                  <option value="Technical">Technical / Live Coding</option>
                  <option value="Panel">Panel Interview</option>
                  <option value="Other">Other</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate mb-1">Scheduled Date & Time</label>
                <input
                  type="datetime-local"
                  value={scheduledAt}
                  onChange={(e) => setScheduledAt(e.target.value)}
                  className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate mb-1">Timezone</label>
                <input
                  type="text"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-charcoal"
                />
              </div>
            </div>

            {/* Conditional Cancellation info if status === 'Cancelled' */}
            {interviewEventStatus === 'Cancelled' && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-xl space-y-3">
                <span className="text-[11px] font-bold text-red-800 uppercase block">Cancellation Details</span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-red-900 mb-1">Cancelled By</label>
                    <select
                      value={cancelledBy}
                      onChange={(e) => setCancelledBy(e.target.value as CancelledBy)}
                      className="w-full bg-white border border-red-200 rounded-lg px-3 py-1.5 text-xs text-charcoal"
                    >
                      <option value="User/Candidate">User / Candidate</option>
                      <option value="Organization">Organization</option>
                      <option value="Other">Other</option>
                      <option value="Unknown">Unknown</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-red-900 mb-1">Cancellation Reason</label>
                    <input
                      type="text"
                      value={cancellationReason}
                      onChange={(e) => setCancellationReason(e.target.value)}
                      placeholder="Optional reason for cancellation"
                      className="w-full bg-white border border-red-200 rounded-lg px-3 py-1.5 text-xs text-charcoal"
                    />
                  </div>
                </div>
              </div>
            )}

            {/* Conditional Reschedule info if status === 'Rescheduled' */}
            {interviewEventStatus === 'Rescheduled' && (
              <div className="p-3 bg-blue-50 border border-blue-200 rounded-xl space-y-2">
                <span className="text-[11px] font-bold text-blue-800 uppercase block">Rescheduled Date</span>
                <input
                  type="datetime-local"
                  value={rescheduledAt}
                  onChange={(e) => setRescheduledAt(e.target.value)}
                  className="w-full bg-white border border-blue-200 rounded-lg px-3 py-1.5 text-xs text-charcoal"
                />
              </div>
            )}

            {/* Withdrawal Section */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-slate mb-1">Candidate Withdrawal Status</label>
                <select
                  value={withdrawalStatus}
                  onChange={(e) => setWithdrawalStatus(e.target.value as WithdrawalStatus)}
                  className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal"
                >
                  <option value="Not withdrawn">Not withdrawn</option>
                  <option value="User withdrew">User withdrew</option>
                  <option value="Unknown">Unknown</option>
                </select>
              </div>

              {withdrawalStatus === 'User withdrew' && (
                <div>
                  <label className="block text-xs font-medium text-slate mb-1">Withdrawal Reason</label>
                  <input
                    type="text"
                    value={withdrawalReason}
                    onChange={(e) => setWithdrawalReason(e.target.value)}
                    placeholder="e.g. accepted another offer"
                    className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal"
                  />
                </div>
              )}
            </div>

            {/* Result / Feedback */}
            <div>
              <label className="block text-xs font-medium text-slate mb-1">
                Result or Feedback (User-entered, kept separate from pipeline stage)
              </label>
              <textarea
                value={resultOrFeedback}
                onChange={(e) => setResultOrFeedback(e.target.value)}
                rows={2}
                placeholder="e.g. Positive discussion on research agenda; awaiting committee review."
                className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal resize-none"
              />
            </div>
          </div>

          {/* Section 3: Optional Post-Interview Reflection */}
          <div className="pt-2 border-t border-card-border space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-charcoal block">
                  3. Post-Interview Reflection (Optional & Skippable)
                </span>
                <p className="text-[11px] text-slate">
                  Structured prompts to capture personal insights immediately after the interview.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowReflection(!showReflection)}
                className="text-xs font-semibold text-burnt-orange hover:underline"
              >
                {showReflection ? 'Collapse Prompts' : 'Open Prompts'}
              </button>
            </div>

            {showReflection && (
              <div className="space-y-3 pt-2 bg-cream/50 p-4 rounded-xl border border-card-border">
                <div>
                  <label className="block text-xs font-semibold text-charcoal mb-1">
                    What went well?
                  </label>
                  <textarea
                    value={reflectionWhatWentWell}
                    onChange={(e) => setReflectionWhatWentWell(e.target.value)}
                    rows={2}
                    placeholder="Highlights, well-received answers, positive rapport..."
                    className="w-full bg-card-white border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal resize-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-charcoal mb-1">
                    What felt difficult or unclear?
                  </label>
                  <textarea
                    value={reflectionWhatFeltDifficult}
                    onChange={(e) => setReflectionWhatFeltDifficult(e.target.value)}
                    rows={2}
                    placeholder="Tough technical questions, ambiguous expectations..."
                    className="w-full bg-card-white border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal resize-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-charcoal mb-1">
                    What did you learn about the role or program?
                  </label>
                  <textarea
                    value={reflectionRoleLearnings}
                    onChange={(e) => setReflectionRoleLearnings(e.target.value)}
                    rows={2}
                    placeholder="Team dynamics, faculty lab focus, day-to-day reality..."
                    className="w-full bg-card-white border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal resize-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-charcoal mb-1">
                    What questions did you ask, and what remains unanswered?
                  </label>
                  <textarea
                    value={reflectionQuestions}
                    onChange={(e) => setReflectionQuestions(e.target.value)}
                    rows={2}
                    placeholder="Pending answers, follow-up queries for recruiter..."
                    className="w-full bg-card-white border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal resize-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-charcoal mb-1">
                    What feedback or commitments do you want to record?
                  </label>
                  <textarea
                    value={reflectionFeedback}
                    onChange={(e) => setReflectionFeedback(e.target.value)}
                    rows={2}
                    placeholder="Work samples to send, promised follow-up date..."
                    className="w-full bg-card-white border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal resize-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-charcoal mb-1">
                    What next step, if any, do you choose?
                  </label>
                  <textarea
                    value={reflectionChosenNextStep}
                    onChange={(e) => setReflectionChosenNextStep(e.target.value)}
                    rows={2}
                    placeholder="e.g. Email thank-you note with link to research repo by tomorrow morning"
                    className="w-full bg-card-white border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal resize-none"
                  />
                </div>

                {/* Explicit Checkbox: Never turn next step into a task without confirmation */}
                {reflectionChosenNextStep.trim() && (
                  <label className="flex items-center gap-2 pt-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createTaskFromNextStep}
                      onChange={(e) => setCreateTaskFromNextStep(e.target.checked)}
                      className="rounded border-card-border text-charcoal focus:ring-0"
                    />
                    <span className="text-xs font-medium text-charcoal">
                      Create a scheduled task from my chosen next step
                    </span>
                  </label>
                )}
              </div>
            )}
          </div>

          {/* Section 4: Audit note for corrections */}
          {initialInterview && (
            <div className="pt-2 border-t border-card-border">
              <label className="block text-xs font-semibold text-charcoal mb-1">
                Audit Reason for Correction (Appended as new event)
              </label>
              <input
                type="text"
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="e.g. Updated interview time following rescheduling notice"
                className="w-full bg-cream border border-card-border rounded-lg px-3 py-2 text-xs text-charcoal focus:outline-none"
              />
            </div>
          )}

          {/* Footer Controls */}
          <div className="pt-4 border-t border-card-border flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-card-border bg-card-white rounded-lg text-xs font-semibold text-slate hover:text-charcoal hover:bg-cream transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-charcoal text-white rounded-lg text-xs font-bold hover:bg-charcoal/90 transition-colors shadow-xs"
            >
              {initialInterview ? 'Save Changes & Append Event' : 'Save Interview Record'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
