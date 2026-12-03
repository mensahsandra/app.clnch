import * as XLSX from 'xlsx';
import {
  getActivityEvents,
  getGoals,
  getTasks,
  getUniversityRecords,
  getJobOpportunityRecords,
  getInterviewRecords,
} from '../services/activityLogService';

function escapeCsvCell(val: string | number | undefined | null): string {
  if (val === undefined || val === null) return '""';
  const str = String(val).replace(/"/g, '""');
  return `"${str}"`;
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

/**
 * Builds the data model for the 6 standard sheets
 */
export function buildWorkbookData() {
  const exportDate = new Date().toISOString();
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const goals = getGoals();
  const tasks = getTasks();
  const uniApps = getUniversityRecords();
  const jobOpps = getJobOpportunityRecords();
  const activityEvents = getActivityEvents();
  const interviews = getInterviewRecords();

  // Map latest interview summaries
  const interviewSummaryByRecordId = new Map<string, string>();
  for (const inv of interviews) {
    const summary = `${inv.round_label} (${inv.interview_event_status}${
      inv.attendance_status !== 'Not recorded' ? `, ${inv.attendance_status}` : ''
    })${inv.result_or_feedback ? ` - Result: ${inv.result_or_feedback}` : ''}`;
    interviewSummaryByRecordId.set(inv.linked_record_id, summary);
  }

  // 1. Read Me Data
  const readMeRows = [
    ['CLNCH Application & Activity Export Workbook'],
    ['Generated at:', exportDate, 'Timezone:', timezone],
    [''],
    ['SHEET INDEX & PURPOSE'],
    ['1. Read Me', 'System definitions, preference scale, fit status legend, document statuses, and audit policies.'],
    ['2. University Applications', 'Tracked degree programs, SOP status, writing samples, recommendation letters, tests, and deadlines.'],
    ['3. Jobs & Opportunities', 'Tracked positions, grants, fellowships, compensation, eligibility, and pipeline stages.'],
    ['4. Goals', 'User goals with explicit measurable targets or qualitative progress tracking.'],
    ['5. Tasks', 'Next actions due with linked items, priorities, and completion state.'],
    ['6. Activity Log', 'Append-only event stream recording discovery, views, saves, comparisons, interviews, and status updates.'],
    [''],
    ['DATA INTEGRITY & AUDIT RULES'],
    ['Rule 1: A view is not an application', 'Viewing is strictly recorded as a discovery event, never an application.'],
    ['Rule 2: Unknowns are never marked red', 'Red is reserved exclusively for verified ineligibility or confirmed closed opportunities.'],
    ['Rule 3: Append-only history', 'All status corrections and edits are appended as new events, never silent overwrites.'],
    ['Rule 4: Honest measurable targets', 'Percentages and progress bars are only shown when a measurable target was explicitly set by the user.'],
    ['Rule 5: Uninferred interview records', 'Interview records and reflections are user-authored only; never inferred from email/calendars.'],
    [''],
    ['PREFERENCE DEFINITIONS'],
    ['Top choice', 'Primary focus. High-commitment candidate for upcoming cycle.'],
    ['Interested', 'Viable alternative being evaluated or prepared.'],
    ['Backup', 'Safety option or secondary consideration.'],
    ['Not pursuing', 'Archived or disqualified after evaluation.'],
    [''],
    ['FIT STATUS & COLOR LEGEND'],
    ['Good fit (Green)', 'Backed by verified positive evidence matching eligibility, experience, or requirements.'],
    ['Check fit (Yellow)', 'Unknowns or missing criteria require verification before committing effort. (Unknown is never red).'],
    ['Not eligible / closed (Red)', 'Verified closed deadline or unmet hard eligibility barrier.'],
    [''],
    ['DOCUMENT STATUS DEFINITIONS'],
    ['Not required', 'Document or testing requirement is not applicable for this program or position.'],
    ['Needed', 'Mandatory requirement identified but work has not yet started.'],
    ['Drafting', 'Work is currently in progress or under review.'],
    ['Ready', 'Document is fully finalized, verified, and ready for submission.'],
    ['Submitted', 'Document has been formally transmitted or uploaded through the official portal.'],
  ];

  // 2. University Applications Data
  const uniHeaders = [
    'application_id',
    'university',
    'program_degree',
    'intake',
    'preference',
    'fit_status',
    'fit_evidence',
    'unknowns',
    'official_url',
    'apply_url',
    'eligibility',
    'deadline',
    'timezone',
    'application_started_date',
    'sop_status',
    'writing_sample_status',
    'recommendations_status',
    'gre_status',
    'supplemental_materials_status',
    'fee_waiver_status',
    'applied_date',
    'next_task',
    'next_task_due',
    'last_verified',
    'interviews_summary',
  ];
  const uniRows = uniApps.map((u) => [
    u.application_id,
    u.university,
    u.program_degree,
    u.intake,
    u.preference,
    u.fit_status,
    u.fit_evidence,
    u.unknowns,
    u.official_url,
    u.apply_url,
    u.eligibility,
    u.deadline,
    u.timezone,
    u.application_started_date || '',
    u.sop_status,
    u.writing_sample_status,
    u.recommendations_status,
    u.gre_status,
    u.supplemental_materials_status,
    u.fee_waiver_status,
    u.applied_date || '',
    u.next_task || '',
    u.next_task_due || '',
    u.last_verified,
    interviewSummaryByRecordId.get(u.application_id) || u.latest_interview_summary || 'None recorded',
  ]);

  // 3. Jobs & Opportunities Data
  const jobHeaders = [
    'record_id',
    'record_type',
    'title',
    'organization',
    'function',
    'location_work_mode',
    'eligibility',
    'pay',
    'source_url',
    'apply_url',
    'deadline',
    'timezone',
    'preference',
    'fit_status',
    'fit_evidence',
    'goal_id',
    'pipeline_status',
    'next_task',
    'next_task_due',
    'last_verified',
    'interviews_summary',
  ];
  const jobRows = jobOpps.map((j) => [
    j.record_id,
    j.record_type,
    j.title,
    j.organization,
    j.function,
    j.location_work_mode,
    j.eligibility,
    j.pay,
    j.source_url,
    j.apply_url,
    j.deadline,
    j.timezone,
    j.preference,
    j.fit_status,
    j.fit_evidence,
    j.goal_id || '',
    j.pipeline_status,
    j.next_task || '',
    j.next_task_due || '',
    j.last_verified,
    interviewSummaryByRecordId.get(j.record_id) || j.latest_interview_summary || 'None recorded',
  ]);

  // 4. Goals Data
  const goalHeaders = [
    'goal_id',
    'title',
    'category',
    'measure_unit',
    'target',
    'current_value',
    'start_date',
    'target_date',
    'status',
  ];
  const goalRows = goals.map((g) => [
    g.goal_id,
    g.title,
    g.category,
    g.measure_unit || 'N/A (Exploratory)',
    g.target !== undefined ? g.target : 'N/A',
    g.current_value !== undefined ? g.current_value : 0,
    g.start_date,
    g.target_date,
    g.status,
  ]);

  // 5. Tasks Data
  const taskHeaders = [
    'task_id',
    'linked_goal_or_item',
    'description',
    'priority',
    'due_at',
    'status',
    'completed_at',
  ];
  const taskRows = tasks.map((t) => [
    t.task_id,
    t.linked_title,
    t.description,
    t.priority,
    t.due_at,
    t.status,
    t.completed_at || '',
  ]);

  // 6. Activity Log Data
  const activityHeaders = [
    'event_id',
    'timestamp',
    'timezone',
    'event_type',
    'record_type',
    'record_id',
    'title',
    'action_detail',
    'source_url',
    'goal_id',
    'previous_status',
    'new_status',
    'note',
    'outcome',
    'due_at',
  ];
  const activityRows = activityEvents.map((e) => [
    e.event_id,
    e.timestamp,
    e.timezone,
    e.event_type,
    e.record_type,
    e.record_id,
    e.title,
    e.action_detail,
    e.source_url || '',
    e.goal_id || '',
    e.previous_status || '',
    e.new_status || '',
    e.note || '',
    e.outcome || '',
    e.due_at || '',
  ]);

  return {
    exportDate,
    timezone,
    sheets: [
      { name: 'Read Me', headers: [], rows: readMeRows },
      { name: 'University Applications', headers: uniHeaders, rows: uniRows },
      { name: 'Jobs & Opportunities', headers: jobHeaders, rows: jobRows },
      { name: 'Goals', headers: goalHeaders, rows: goalRows },
      { name: 'Tasks', headers: taskHeaders, rows: taskRows },
      { name: 'Activity Log', headers: activityHeaders, rows: activityRows },
    ],
  };
}

/**
 * Generates and downloads a genuine binary .xlsx workbook with all 6 tabs
 */
export function exportMultiTabExcelWorkbook(): void {
  const { sheets } = buildWorkbookData();
  const wb = XLSX.utils.book_new();

  for (const sheet of sheets) {
    const data: any[][] = [];
    if (sheet.headers && sheet.headers.length > 0) {
      data.push(sheet.headers);
    }
    for (const r of sheet.rows) {
      data.push(r);
    }

    const ws = XLSX.utils.aoa_to_sheet(data);

    // Set column widths
    const colWidths = (sheet.headers.length > 0 ? sheet.headers : (sheet.rows[0] || [])).map(() => ({ wch: 24 }));
    ws['!cols'] = colWidths;

    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
  }

  const dateStr = new Date().toISOString().split('T')[0];
  XLSX.writeFile(wb, `CLNCH_Goal_Recap_Workbook_${dateStr}.xlsx`);
}

/**
 * Exports a specific sheet as standard RFC 4180 CSV
 */
export function exportSheetAsCSV(sheetName: string): void {
  const { sheets } = buildWorkbookData();
  const target = sheets.find((s) => s.name.toLowerCase() === sheetName.toLowerCase());
  if (!target) return;

  const lines: string[] = [];
  if (target.headers && target.headers.length > 0) {
    lines.push(target.headers.map(escapeCsvCell).join(','));
  }
  for (const row of target.rows) {
    lines.push(row.map(escapeCsvCell).join(','));
  }

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const dateStr = new Date().toISOString().split('T')[0];
  const safeName = target.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `clnch_${safeName}_${dateStr}.csv`);
}

/**
 * Exports a unified multi-section CSV file
 */
export function exportAllInUnifiedCSV(): void {
  const { sheets, exportDate, timezone } = buildWorkbookData();
  const lines: string[] = [
    `"CLNCH GOAL RECAP & PERSISTENT ACTIVITY WORKBOOK"`,
    `"Exported: ${exportDate} (${timezone})"`,
    `""`,
  ];

  for (const sheet of sheets) {
    lines.push(`"============================================================"`);
    lines.push(`"SECTION: ${sheet.name.toUpperCase()}"`);
    lines.push(`"============================================================"`);

    if (sheet.headers && sheet.headers.length > 0) {
      lines.push(sheet.headers.map(escapeCsvCell).join(','));
    }

    for (const row of sheet.rows) {
      lines.push(row.map(escapeCsvCell).join(','));
    }
    lines.push(`""`);
  }

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const dateStr = new Date().toISOString().split('T')[0];
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  triggerDownload(blob, `clnch_complete_workbook_${dateStr}.csv`);
}
