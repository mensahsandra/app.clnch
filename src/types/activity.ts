export type EventType =
  | 'searched'
  | 'captured'
  | 'viewed'
  | 'saved'
  | 'compared'
  | 'application_started'
  | 'submitted'
  | 'follow_up_set'
  | 'follow_up_completed'
  | 'status_changed'
  | 'response_received'
  | 'interview'
  | 'offer'
  | 'rejection'
  | 'goal_created'
  | 'goal_completed'
  | 'task_created'
  | 'task_completed';

export type RecordCategory =
  | 'job'
  | 'grant'
  | 'fellowship'
  | 'university'
  | 'program'
  | 'goal'
  | 'task'
  | 'interview'
  | 'inquiry'
  | 'search'
  | 'other';

export type PreferenceType = 'Top choice' | 'Interested' | 'Backup' | 'Not pursuing';

export type FitStatusType = 'Good fit' | 'Check fit' | 'Not eligible / closed';

export type DocumentStatus = 'Not required' | 'Needed' | 'Drafting' | 'Ready' | 'Submitted';

export type InterviewEventStatus = 'Scheduled' | 'Completed' | 'Cancelled' | 'Rescheduled' | 'Unknown';

export type AttendanceStatus = 'Attended' | 'Did not attend' | 'Not recorded' | 'Not applicable';

export type CancelledBy = 'User/Candidate' | 'Organization' | 'Other' | 'Unknown' | 'Not applicable';

export type WithdrawalStatus = 'Not withdrawn' | 'User withdrew' | 'Unknown';

export interface InterviewRecord {
  interview_id: string;
  linked_record_id: string;
  linked_record_title: string;
  linked_record_type: 'university' | 'job' | 'grant' | 'fellowship' | 'other';
  round_label: string; // e.g. "Round 1 - Technical Screen", "Faculty Admissions Interview"
  interview_type: string; // e.g. "Video", "In-person", "Phone", "Technical", "Panel"
  scheduled_at: string; // ISO date/time or date
  timezone: string;
  interview_event_status: InterviewEventStatus;
  attendance_status: AttendanceStatus;
  cancelled_by?: CancelledBy;
  cancellation_reason?: string;
  rescheduled_at?: string;
  rescheduled_timezone?: string;
  withdrawal_status: WithdrawalStatus;
  withdrawn_at?: string;
  withdrawal_reason?: string;
  result_or_feedback?: string; // Kept strictly separate from application/opportunity stage
  // Skippable, separate reflection prompts
  reflection_what_went_well?: string;
  reflection_what_felt_difficult?: string;
  reflection_role_learnings?: string;
  reflection_questions_and_unanswered?: string;
  reflection_feedback_commitments?: string;
  reflection_chosen_next_step?: string;
  created_at: string;
  updated_at: string;
}

export interface ActivityEvent {
  event_id: string;
  timestamp: string; // ISO 8601
  timezone: string; // e.g. "America/New_York", "UTC", etc.
  event_type: EventType;
  record_type: RecordCategory;
  record_id: string;
  title: string;
  action_detail: string;
  source_url?: string;
  goal_id?: string;
  previous_status?: string;
  new_status?: string;
  note?: string;
  outcome?: string;
  due_at?: string;
}

export interface GoalRecord {
  goal_id: string;
  title: string;
  category: 'Education' | 'Career' | 'Funding' | 'Personal';
  measure_unit?: string; // e.g. "Applications", "Contacts", "Interviews", or undefined for non-numeric/exploratory
  target?: number; // strictly defined only if the user set a measurable target
  current_value?: number;
  start_date: string;
  target_date: string;
  status: 'active' | 'completed' | 'paused';
}

export interface TaskRecord {
  task_id: string;
  linked_goal_id?: string;
  linked_record_id?: string;
  linked_title: string;
  description: string;
  priority: 'high' | 'medium' | 'low';
  due_at: string; // YYYY-MM-DD or ISO
  status: 'pending' | 'completed' | 'cancelled';
  completed_at?: string;
}

export interface UniversityApplicationRecord {
  application_id: string;
  university: string;
  program_degree: string;
  intake: string;
  preference: PreferenceType;
  fit_status: FitStatusType;
  fit_evidence: string;
  unknowns: string;
  official_url: string;
  apply_url: string;
  eligibility: string;
  deadline: string;
  timezone: string;
  application_started_date?: string;
  sop_status: DocumentStatus | string;
  writing_sample_status: DocumentStatus | string;
  recommendations_status: string;
  gre_status: string;
  supplemental_materials_status: DocumentStatus | string;
  fee_waiver_status: string;
  applied_date?: string;
  next_task?: string;
  next_task_due?: string;
  last_verified: string;
  latest_interview_summary?: string;
}

export interface JobOpportunityRecord {
  record_id: string;
  record_type: string; // 'job' | 'grant' | 'fellowship' | 'accelerator' | 'conference'
  title: string;
  organization: string;
  function: string;
  location_work_mode: string;
  eligibility: string;
  pay: string;
  source_url: string;
  apply_url: string;
  deadline: string;
  timezone: string;
  preference: PreferenceType;
  fit_status: FitStatusType;
  fit_evidence: string;
  goal_id?: string;
  pipeline_status: string; // 'Saved' | 'Evaluating' | 'In Progress' | 'Applied' | 'Interview' | 'Offer' | 'Archived'
  next_task?: string;
  next_task_due?: string;
  last_verified: string;
  latest_interview_summary?: string;
}
