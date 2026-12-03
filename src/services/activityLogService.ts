import type {
  ActivityEvent,
  EventType,
  GoalRecord,
  TaskRecord,
  UniversityApplicationRecord,
  JobOpportunityRecord,
  InterviewRecord,
} from '../types/activity';

const ACTIVITY_LOG_STORAGE_KEY = 'clnch_persistent_activity_events_v1';
const GOALS_STORAGE_KEY = 'clnch_persistent_goals_v1';
const TASKS_STORAGE_KEY = 'clnch_persistent_tasks_v1';
const UNI_APPS_STORAGE_KEY = 'clnch_persistent_uni_apps_v1';
const JOB_OPPS_STORAGE_KEY = 'clnch_persistent_job_opps_v1';
const INTERVIEWS_STORAGE_KEY = 'clnch_persistent_interviews_v1';

export function getUserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

// Initial default goals
const DEFAULT_GOALS: GoalRecord[] = [
  {
    goal_id: 'goal-grad-2025',
    title: 'Graduate Programs: Climate & Machine Learning 2025/2026',
    category: 'Education',
    measure_unit: 'Applications',
    target: 5,
    current_value: 2,
    start_date: '2025-09-01',
    target_date: '2025-12-15',
    status: 'active',
  },
  {
    goal_id: 'goal-research-grants',
    title: 'Non-dilutive Climate Tech Seed Grants',
    category: 'Funding',
    measure_unit: 'Proposals',
    target: 3,
    current_value: 1,
    start_date: '2025-10-01',
    target_date: '2026-01-31',
    status: 'active',
  },
  {
    goal_id: 'goal-career-switch',
    title: 'Staff / Lead Machine Learning Engineer Roles',
    category: 'Career',
    start_date: '2025-10-15',
    target_date: '2026-02-28',
    status: 'active',
  },
];

const DEFAULT_TASKS: TaskRecord[] = [
  {
    task_id: 'task-101',
    linked_goal_id: 'goal-grad-2025',
    linked_record_id: 'uni-oxford-ai',
    linked_title: 'Oxford MSc in AI for Environmental Sciences',
    description: 'Finalize Statement of Purpose (v3) focusing on carbon offset modeling',
    priority: 'high',
    due_at: new Date(Date.now() + 86400000 * 3).toISOString().split('T')[0],
    status: 'pending',
  },
  {
    task_id: 'task-102',
    linked_goal_id: 'goal-grad-2025',
    linked_record_id: 'uni-stanford-energy',
    linked_title: 'Stanford Earth & Energy Sciences Graduate Fellowship',
    description: 'Request formal recommendation letter from Professor Vance',
    priority: 'high',
    due_at: new Date(Date.now() + 86400000 * 5).toISOString().split('T')[0],
    status: 'pending',
  },
  {
    task_id: 'task-103',
    linked_goal_id: 'goal-research-grants',
    linked_record_id: 'grant-darpa-open',
    linked_title: 'National Science Foundation Climate Tech Seed Award',
    description: 'Review institutional eligibility and budget justifications worksheet',
    priority: 'medium',
    due_at: new Date(Date.now() + 86400000 * 8).toISOString().split('T')[0],
    status: 'pending',
  },
];

const DEFAULT_UNI_APPS: UniversityApplicationRecord[] = [
  {
    application_id: 'uni-oxford-ai',
    university: 'University of Oxford',
    program_degree: 'MSc in AI for Environmental Sciences',
    intake: 'Autumn 2026',
    preference: 'Top choice',
    fit_status: 'Good fit',
    fit_evidence: 'Academic background aligns with linear algebra and ML coursework; research proposal matches departmental labs.',
    unknowns: 'Departmental interview format; potential college endowment bursary availability.',
    official_url: 'https://www.ox.ac.uk/admissions/graduate/courses/msc-environmental-ai',
    apply_url: 'https://evision.ox.ac.uk/apply',
    eligibility: 'First-class honours degree or GPA 3.7+ equivalent',
    deadline: '2025-12-05',
    timezone: 'Europe/London',
    application_started_date: '2025-10-12',
    sop_status: 'Drafting',
    writing_sample_status: 'Not required',
    recommendations_status: '2 of 3 submitted',
    gre_status: 'Not required',
    supplemental_materials_status: 'Ready',
    fee_waiver_status: 'Not eligible',
    next_task: 'Incorporate advisor feedback on Statement of Purpose',
    next_task_due: '2025-11-06',
    last_verified: '2025-11-01',
    latest_interview_summary: 'Admissions interview scheduled for Nov 20, 2025',
  },
  {
    application_id: 'uni-stanford-energy',
    university: 'Stanford University',
    program_degree: 'MS in Earth & Energy Sciences',
    intake: 'Fall 2026',
    preference: 'Top choice',
    fit_status: 'Check fit',
    fit_evidence: 'Course requirements match STEM degree.',
    unknowns: 'Prerequisite requirement for advanced fluid dynamics unconfirmed with department chair.',
    official_url: 'https://earth.stanford.edu/academics/graduate-programs',
    apply_url: 'https://gradadmissions.stanford.edu',
    eligibility: 'Bachelor degree in engineering or physical sciences',
    deadline: '2025-12-15',
    timezone: 'America/Los_Angeles',
    application_started_date: '2025-10-20',
    sop_status: 'Drafting',
    writing_sample_status: 'Submitted',
    recommendations_status: '1 of 3 received',
    gre_status: 'Submitted (2025-10-15)',
    supplemental_materials_status: 'Needed',
    fee_waiver_status: 'Request submitted (Pending review)',
    next_task: 'Follow up with referee Professor Vance',
    next_task_due: '2025-11-08',
    last_verified: '2025-10-28',
  },
  {
    application_id: 'uni-tum-climate',
    university: 'Technical University of Munich (TUM)',
    program_degree: 'MSc Environmental Engineering & Sensing',
    intake: 'Winter 2026',
    preference: 'Interested',
    fit_status: 'Good fit',
    fit_evidence: 'Direct curriculum overlap; English-taught curriculum; no tuition fee tier.',
    unknowns: 'Uni-Assist certificate verification processing timeline.',
    official_url: 'https://www.tum.de/en/studies/degree-programs/detail/environmental-engineering-master-of-science-msc',
    apply_url: 'https://campus.tum.de',
    eligibility: 'B.Sc. in relevant engineering with grade 2.5 or better',
    deadline: '2026-05-31',
    timezone: 'Europe/Berlin',
    sop_status: 'Needed',
    writing_sample_status: 'Not required',
    recommendations_status: 'Not requested',
    gre_status: 'Not required',
    supplemental_materials_status: 'Drafting',
    fee_waiver_status: 'No application fee required',
    next_task: 'Prepare Uni-Assist documentation bundle',
    next_task_due: '2025-12-01',
    last_verified: '2025-10-25',
  },
];

const DEFAULT_JOB_OPPS: JobOpportunityRecord[] = [
  {
    record_id: 'job-deepmind-climateresearch',
    record_type: 'job',
    title: 'Research Scientist - Climate & Earth Intelligence',
    organization: 'Google DeepMind',
    function: 'Machine Learning Research',
    location_work_mode: 'London, UK / Hybrid',
    eligibility: 'PhD or equivalent industry research in statistical modeling or spatial data',
    pay: 'Competitive / £130,000 - £175,000 + equity',
    source_url: 'https://deepmind.google/careers',
    apply_url: 'https://careers.google.com/jobs/results/123456',
    deadline: '2025-11-28',
    timezone: 'Europe/London',
    preference: 'Top choice',
    fit_status: 'Good fit',
    fit_evidence: 'Demonstrated experience in spatio-temporal modeling and publication track record.',
    goal_id: 'goal-career-switch',
    pipeline_status: 'Evaluating',
    next_task: 'Benchmark latest published work against team recent preprint',
    next_task_due: '2025-11-09',
    last_verified: '2025-10-31',
    latest_interview_summary: 'Technical interview completed on Oct 28, 2025',
  },
  {
    record_id: 'grant-darpa-open',
    record_type: 'grant',
    title: 'NSF Seed Fund: Climate Adaptation & Modeling',
    organization: 'National Science Foundation',
    function: 'Research & Commercialization Grant',
    location_work_mode: 'United States / Remote Eligible',
    eligibility: 'US registered entity or sponsored institutional research laboratory',
    pay: '$275,000 Phase I non-dilutive award',
    source_url: 'https://seedfund.nsf.gov',
    apply_url: 'https://www.research.gov',
    deadline: '2025-12-18',
    timezone: 'America/New_York',
    preference: 'Interested',
    fit_status: 'Check fit',
    fit_evidence: 'Technology readiness level matches Phase I requirements.',
    goal_id: 'goal-research-grants',
    pipeline_status: 'Preparing',
    next_task: 'Draft executive summary & technical milestones',
    next_task_due: '2025-11-12',
    last_verified: '2025-10-29',
  },
  {
    record_id: 'fel-schmidt-science',
    record_type: 'fellowship',
    title: 'Schmidt Science Postdoctoral Fellowship',
    organization: 'Schmidt Sciences',
    function: 'Interdisciplinary Postdoctoral Grant',
    location_work_mode: 'Global Placement',
    eligibility: 'PhD conferred between June 2024 and July 2026',
    pay: '$110,000/year stipend for 2 years',
    source_url: 'https://schmidtsciencefellows.org',
    apply_url: 'https://schmidtsciencefellows.org/apply',
    deadline: '2025-11-14',
    timezone: 'America/New_York',
    preference: 'Backup',
    fit_status: 'Good fit',
    fit_evidence: 'Interdisciplinary pivot from pure computer science into environmental modeling matches program mission.',
    goal_id: 'goal-grad-2025',
    pipeline_status: 'Saved',
    last_verified: '2025-10-30',
  },
];

const DEFAULT_INTERVIEWS: InterviewRecord[] = [
  {
    interview_id: 'int-oxford-round1',
    linked_record_id: 'uni-oxford-ai',
    linked_record_title: 'University of Oxford - MSc in AI for Environmental Sciences',
    linked_record_type: 'university',
    round_label: 'Departmental Admissions Interview',
    interview_type: 'Video',
    scheduled_at: '2025-11-20T14:00:00Z',
    timezone: 'Europe/London',
    interview_event_status: 'Scheduled',
    attendance_status: 'Not recorded',
    withdrawal_status: 'Not withdrawn',
    result_or_feedback: '',
    reflection_what_went_well: '',
    reflection_what_felt_difficult: '',
    reflection_role_learnings: '',
    reflection_questions_and_unanswered: 'Inquire about GPU compute quota available for graduate students.',
    reflection_feedback_commitments: '',
    reflection_chosen_next_step: 'Review supervisor latest publication on graph neural networks',
    created_at: new Date(Date.now() - 86400000 * 2).toISOString(),
    updated_at: new Date(Date.now() - 86400000 * 2).toISOString(),
  },
  {
    interview_id: 'int-deepmind-tech',
    linked_record_id: 'job-deepmind-climateresearch',
    linked_record_title: 'Google DeepMind - Research Scientist (Climate)',
    linked_record_type: 'job',
    round_label: 'Technical Deep-Dive & Architecture',
    interview_type: 'Video',
    scheduled_at: '2025-10-28T10:30:00Z',
    timezone: 'Europe/London',
    interview_event_status: 'Completed',
    attendance_status: 'Attended',
    withdrawal_status: 'Not withdrawn',
    result_or_feedback: 'Positive discussion on spatio-temporal diffusion models; awaiting panel committee review.',
    reflection_what_went_well: 'Clearly explained mathematical foundation of climate priors and numerical stability tradeoffs.',
    reflection_what_felt_difficult: 'One question regarding real-time distributed inference latency optimization required clarification.',
    reflection_role_learnings: 'The team collaborates closely with meteorology institutes on sub-seasonal forecasting.',
    reflection_questions_and_unanswered: 'Asked about compute scaling budgets and release cycle for open-source benchmarks.',
    reflection_feedback_commitments: 'Send link to GitHub repo implementing the spatial convolution layer.',
    reflection_chosen_next_step: 'Email recruiter with link to reproducible benchmarking script.',
    created_at: new Date(Date.now() - 86400000 * 6).toISOString(),
    updated_at: new Date(Date.now() - 86400000 * 6).toISOString(),
  },
];

// Generate initial real activity events
function generateSeedEvents(): ActivityEvent[] {
  const tz = getUserTimezone();
  const now = Date.now();
  const day = 86400000;

  return [
    {
      event_id: 'evt-seed-1',
      timestamp: new Date(now - 13 * day).toISOString(),
      timezone: tz,
      event_type: 'goal_created',
      record_type: 'goal',
      record_id: 'goal-grad-2025',
      title: 'Graduate Programs: Climate & Machine Learning 2025/2026',
      action_detail: 'Created goal with explicit 5-application target',
      goal_id: 'goal-grad-2025',
      new_status: 'active',
      note: 'Target intake Autumn 2026',
    },
    {
      event_id: 'evt-seed-2',
      timestamp: new Date(now - 12 * day).toISOString(),
      timezone: tz,
      event_type: 'searched',
      record_type: 'search',
      record_id: 'srch-1',
      title: 'Oxford environmental AI graduate entry requirements',
      action_detail: 'Explored university entry criteria and admissions deadlines',
      goal_id: 'goal-grad-2025',
      source_url: 'https://www.ox.ac.uk/admissions/graduate/courses/msc-environmental-ai',
    },
    {
      event_id: 'evt-seed-3',
      timestamp: new Date(now - 11 * day).toISOString(),
      timezone: tz,
      event_type: 'captured',
      record_type: 'university',
      record_id: 'uni-oxford-ai',
      title: 'University of Oxford - MSc in AI for Environmental Sciences',
      action_detail: 'Captured program page and requirements into CLNCH',
      source_url: 'https://www.ox.ac.uk/admissions/graduate/courses/msc-environmental-ai',
      goal_id: 'goal-grad-2025',
      new_status: 'saved',
    },
    {
      event_id: 'evt-seed-4',
      timestamp: new Date(now - 10 * day).toISOString(),
      timezone: tz,
      event_type: 'viewed',
      record_type: 'university',
      record_id: 'uni-oxford-ai',
      title: 'University of Oxford - MSc in AI for Environmental Sciences',
      action_detail: 'Viewed program details and examined curriculum overlap',
      goal_id: 'goal-grad-2025',
      note: 'Note: viewing recorded for audit. Viewing is not an application.',
    },
    {
      event_id: 'evt-seed-5',
      timestamp: new Date(now - 8 * day).toISOString(),
      timezone: tz,
      event_type: 'compared',
      record_type: 'university',
      record_id: 'cmp-ox-stan',
      title: 'Oxford MSc vs Stanford MS Earth & Energy',
      action_detail: 'Compared prerequisite coursework, funding tiers, and deadlines',
      goal_id: 'goal-grad-2025',
      note: 'Oxford deadline Dec 5; Stanford deadline Dec 15',
    },
    {
      event_id: 'evt-seed-6',
      timestamp: new Date(now - 7 * day).toISOString(),
      timezone: tz,
      event_type: 'application_started',
      record_type: 'university',
      record_id: 'uni-oxford-ai',
      title: 'University of Oxford - MSc in AI for Environmental Sciences',
      action_detail: 'Opened application portal on eVision and created applicant profile',
      source_url: 'https://evision.ox.ac.uk/apply',
      goal_id: 'goal-grad-2025',
      previous_status: 'saved',
      new_status: 'in_progress',
    },
    {
      event_id: 'evt-seed-7',
      timestamp: new Date(now - 6 * day).toISOString(),
      timezone: tz,
      event_type: 'interview',
      record_type: 'interview',
      record_id: 'int-deepmind-tech',
      title: 'Google DeepMind - Research Scientist (Climate)',
      action_detail: 'Completed Technical Deep-Dive & Architecture interview round; reflection saved',
      note: 'Attendance: Attended. Result: Positive discussion, awaiting committee review.',
      goal_id: 'goal-career-switch',
    },
    {
      event_id: 'evt-seed-8',
      timestamp: new Date(now - 5 * day).toISOString(),
      timezone: tz,
      event_type: 'task_created',
      record_type: 'task',
      record_id: 'task-101',
      title: 'Finalize Statement of Purpose (v3)',
      action_detail: 'Created priority next task linked to Oxford MSc application',
      goal_id: 'goal-grad-2025',
      due_at: new Date(now + 3 * day).toISOString().split('T')[0],
      new_status: 'pending',
    },
    {
      event_id: 'evt-seed-9',
      timestamp: new Date(now - 4 * day).toISOString(),
      timezone: tz,
      event_type: 'captured',
      record_type: 'job',
      record_id: 'job-deepmind-climateresearch',
      title: 'Google DeepMind - Research Scientist (Climate)',
      action_detail: 'Captured open position from DeepMind careers',
      source_url: 'https://deepmind.google/careers',
      goal_id: 'goal-career-switch',
      new_status: 'saved',
    },
    {
      event_id: 'evt-seed-10',
      timestamp: new Date(now - 3 * day).toISOString(),
      timezone: tz,
      event_type: 'captured',
      record_type: 'grant',
      record_id: 'grant-darpa-open',
      title: 'NSF Seed Fund: Climate Adaptation & Modeling',
      action_detail: 'Captured non-dilutive grant opportunity',
      source_url: 'https://seedfund.nsf.gov',
      goal_id: 'goal-research-grants',
      new_status: 'saved',
    },
    {
      event_id: 'evt-seed-11',
      timestamp: new Date(now - 2 * day).toISOString(),
      timezone: tz,
      event_type: 'interview',
      record_type: 'interview',
      record_id: 'int-oxford-round1',
      title: 'University of Oxford - MSc in AI for Environmental Sciences',
      action_detail: 'Manually logged upcoming Departmental Admissions Interview for Nov 20, 2025',
      note: 'Status: Scheduled. Attendance: Not recorded.',
      goal_id: 'goal-grad-2025',
    },
    {
      event_id: 'evt-seed-12',
      timestamp: new Date(now - 1 * day).toISOString(),
      timezone: tz,
      event_type: 'follow_up_set',
      record_type: 'university',
      record_id: 'uni-stanford-energy',
      title: 'Stanford Earth & Energy Sciences Graduate Fellowship',
      action_detail: 'Scheduled follow up with academic referee',
      goal_id: 'goal-grad-2025',
      due_at: new Date(now + 5 * day).toISOString().split('T')[0],
    },
  ];
}

/* =========================================================
   Event Log Persistence
   ========================================================= */

export function getActivityEvents(): ActivityEvent[] {
  try {
    const raw = localStorage.getItem(ACTIVITY_LOG_STORAGE_KEY);
    if (!raw) {
      const seeded = generateSeedEvents();
      localStorage.setItem(ACTIVITY_LOG_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) {
      const seeded = generateSeedEvents();
      localStorage.setItem(ACTIVITY_LOG_STORAGE_KEY, JSON.stringify(seeded));
      return seeded;
    }
    return parsed;
  } catch (err) {
    console.error('Failed reading activity log:', err);
    return generateSeedEvents();
  }
}

/**
 * Append-only write. Never overwrites historical events.
 */
export function logActivityEvent(
  params: Omit<ActivityEvent, 'event_id' | 'timestamp' | 'timezone'> & {
    event_id?: string;
    timestamp?: string;
    timezone?: string;
  }
): ActivityEvent {
  const newEvent: ActivityEvent = {
    event_id: params.event_id || `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    timestamp: params.timestamp || new Date().toISOString(),
    timezone: params.timezone || getUserTimezone(),
    event_type: params.event_type,
    record_type: params.record_type,
    record_id: params.record_id,
    title: params.title,
    action_detail: params.action_detail,
    source_url: params.source_url,
    goal_id: params.goal_id,
    previous_status: params.previous_status,
    new_status: params.new_status,
    note: params.note,
    outcome: params.outcome,
    due_at: params.due_at,
  };

  try {
    const current = getActivityEvents();
    const updated = [newEvent, ...current];
    localStorage.setItem(ACTIVITY_LOG_STORAGE_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error('Failed appending to activity log:', err);
  }

  return newEvent;
}

/**
 * Record a correction as a new event, never overwriting historical facts.
 */
export function recordStatusCorrection(params: {
  record_id: string;
  record_type: ActivityEvent['record_type'];
  title: string;
  previous_status: string;
  new_status: string;
  reason: string;
  goal_id?: string;
}): ActivityEvent {
  return logActivityEvent({
    event_type: 'status_changed',
    record_type: params.record_type,
    record_id: params.record_id,
    title: params.title,
    action_detail: `Status corrected from "${params.previous_status}" to "${params.new_status}": ${params.reason}`,
    previous_status: params.previous_status,
    new_status: params.new_status,
    note: `Explicit audit correction. Reason: ${params.reason}`,
    goal_id: params.goal_id,
  });
}

/* =========================================================
   Interview Records Persistence (Manual & Reflection)
   ========================================================= */

export function getInterviewRecords(): InterviewRecord[] {
  try {
    const raw = localStorage.getItem(INTERVIEWS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(INTERVIEWS_STORAGE_KEY, JSON.stringify(DEFAULT_INTERVIEWS));
      return DEFAULT_INTERVIEWS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_INTERVIEWS;
  } catch {
    return DEFAULT_INTERVIEWS;
  }
}

export function saveInterviewRecord(
  record: InterviewRecord,
  options?: { isCorrection?: boolean; reason?: string; createNextTask?: boolean }
): void {
  try {
    const current = getInterviewRecords();
    const idx = current.findIndex((i) => i.interview_id === record.interview_id);
    let updated: InterviewRecord[];
    const nowIso = new Date().toISOString();

    if (idx >= 0) {
      const prev = current[idx];
      updated = [...current];
      updated[idx] = { ...record, updated_at: nowIso };

      // Append update / correction event to activity log
      logActivityEvent({
        event_type: 'interview',
        record_type: 'interview',
        record_id: record.interview_id,
        title: record.linked_record_title,
        action_detail: `Interview record updated (${record.round_label}): Status is ${record.interview_event_status}${
          options?.reason ? `. Reason: ${options.reason}` : ''
        }`,
        note: `Attendance: ${record.attendance_status}${
          record.result_or_feedback ? ` | Result/Feedback: ${record.result_or_feedback}` : ''
        }`,
      });
    } else {
      updated = [{ ...record, created_at: nowIso, updated_at: nowIso }, ...current];

      // Append create event to activity log
      logActivityEvent({
        event_type: 'interview',
        record_type: 'interview',
        record_id: record.interview_id,
        title: record.linked_record_title,
        action_detail: `Interview manually recorded (${record.round_label}): ${record.interview_event_status}`,
        note: `Type: ${record.interview_type} | Scheduled: ${record.scheduled_at} (${record.timezone})`,
      });
    }

    localStorage.setItem(INTERVIEWS_STORAGE_KEY, JSON.stringify(updated));

    // Optional user-confirmed task creation from chosen next step
    if (options?.createNextTask && record.reflection_chosen_next_step?.trim()) {
      const newTask: TaskRecord = {
        task_id: `task-int-${Date.now()}`,
        linked_record_id: record.linked_record_id,
        linked_title: record.linked_record_title,
        description: record.reflection_chosen_next_step.trim(),
        priority: 'high',
        due_at: new Date(Date.now() + 86400000 * 2).toISOString().split('T')[0],
        status: 'pending',
      };
      saveTask(newTask);
    }
  } catch (err) {
    console.error('Failed saving interview record:', err);
  }
}

/* =========================================================
   Goals Persistence
   ========================================================= */

export function getGoals(): GoalRecord[] {
  try {
    const raw = localStorage.getItem(GOALS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(GOALS_STORAGE_KEY, JSON.stringify(DEFAULT_GOALS));
      return DEFAULT_GOALS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_GOALS;
  } catch {
    return DEFAULT_GOALS;
  }
}

export function saveGoal(goal: GoalRecord): void {
  try {
    const current = getGoals();
    const existingIndex = current.findIndex((g) => g.goal_id === goal.goal_id);
    let updated: GoalRecord[];
    if (existingIndex >= 0) {
      updated = [...current];
      updated[existingIndex] = goal;
    } else {
      updated = [goal, ...current];
      logActivityEvent({
        event_type: 'goal_created',
        record_type: 'goal',
        record_id: goal.goal_id,
        title: goal.title,
        action_detail: `Created goal: ${goal.title}`,
        goal_id: goal.goal_id,
      });
    }
    localStorage.setItem(GOALS_STORAGE_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error('Failed saving goal:', err);
  }
}

/* =========================================================
   Tasks Persistence
   ========================================================= */

export function getTasks(): TaskRecord[] {
  try {
    const raw = localStorage.getItem(TASKS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(DEFAULT_TASKS));
      return DEFAULT_TASKS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_TASKS;
  } catch {
    return DEFAULT_TASKS;
  }
}

export function saveTask(task: TaskRecord): void {
  try {
    const current = getTasks();
    const existingIndex = current.findIndex((t) => t.task_id === task.task_id);
    let updated: TaskRecord[];
    if (existingIndex >= 0) {
      updated = [...current];
      const prev = updated[existingIndex];
      updated[existingIndex] = task;

      if (prev.status !== task.status && task.status === 'completed') {
        logActivityEvent({
          event_type: 'task_completed',
          record_type: 'task',
          record_id: task.task_id,
          title: task.linked_title,
          action_detail: `Completed task: ${task.description}`,
          goal_id: task.linked_goal_id,
          new_status: 'completed',
        });
      }
    } else {
      updated = [task, ...current];
      logActivityEvent({
        event_type: 'task_created',
        record_type: 'task',
        record_id: task.task_id,
        title: task.linked_title,
        action_detail: `Created task: ${task.description}`,
        goal_id: task.linked_goal_id,
        due_at: task.due_at,
      });
    }
    localStorage.setItem(TASKS_STORAGE_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error('Failed saving task:', err);
  }
}

/* =========================================================
   University Applications & Opportunities Records
   ========================================================= */

export function getUniversityRecords(): UniversityApplicationRecord[] {
  try {
    const raw = localStorage.getItem(UNI_APPS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(UNI_APPS_STORAGE_KEY, JSON.stringify(DEFAULT_UNI_APPS));
      return DEFAULT_UNI_APPS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_UNI_APPS;
  } catch {
    return DEFAULT_UNI_APPS;
  }
}

export function saveUniversityRecord(record: UniversityApplicationRecord): void {
  try {
    const current = getUniversityRecords();
    const idx = current.findIndex((r) => r.application_id === record.application_id);
    let updated: UniversityApplicationRecord[];
    if (idx >= 0) {
      updated = [...current];
      updated[idx] = record;
    } else {
      updated = [record, ...current];
    }
    localStorage.setItem(UNI_APPS_STORAGE_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error('Failed saving university record:', err);
  }
}

export function getJobOpportunityRecords(): JobOpportunityRecord[] {
  try {
    const raw = localStorage.getItem(JOB_OPPS_STORAGE_KEY);
    if (!raw) {
      localStorage.setItem(JOB_OPPS_STORAGE_KEY, JSON.stringify(DEFAULT_JOB_OPPS));
      return DEFAULT_JOB_OPPS;
    }
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_JOB_OPPS;
  } catch {
    return DEFAULT_JOB_OPPS;
  }
}

export function saveJobOpportunityRecord(record: JobOpportunityRecord): void {
  try {
    const current = getJobOpportunityRecords();
    const idx = current.findIndex((r) => r.record_id === record.record_id);
    let updated: JobOpportunityRecord[];
    if (idx >= 0) {
      updated = [...current];
      updated[idx] = record;
    } else {
      updated = [record, ...current];
    }
    localStorage.setItem(JOB_OPPS_STORAGE_KEY, JSON.stringify(updated));
  } catch (err) {
    console.error('Failed saving job opportunity record:', err);
  }
}
