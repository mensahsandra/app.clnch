import {
  GraduationCap,
  Sparkles,
  Briefcase,
  ClipboardCheck,
  Rocket,
  BookOpen,
  Newspaper,
  Tag,
  Calendar,
  Sliders,
  Film,
  Languages,
  CloudSun,
  Percent,
  Building2,
  Scale,
  TrendingDown,
  Compass,
  type LucideIcon,
} from 'lucide-react';
import type { WorkflowItem, WorkflowSource } from '../context/MemoryContext';
import type { ScheduleConfig } from '../utils/scheduleCalculator';

export interface WorkflowPreset {
  id: string;
  title: string;
  mode: 'monitor' | 'scheduled_task';
  category: 'academic' | 'career' | 'founders' | 'lifestyle' | 'consumer' | 'general';
  categoryLabel: string;
  icon: LucideIcon;
  badge?: string;
  summary: string;
  description: string;
  instructions?: string; // Pre-filled instructions for scheduled tasks
  persona: WorkflowItem['persona'];
  defaultAlertCondition?: string;
  alertSuggestions: string[];
  suggestedSources: Array<{
    url: string;
    label: string;
    type: WorkflowSource['type'];
    query?: string;
  }>;
  suggestedSchedule: ScheduleConfig;
  suggestedFrequency: WorkflowItem['frequency'];
  suggestedChannels: {
    whatsapp: boolean;
    discord: boolean;
    email: boolean;
    inApp: boolean;
  };
  jobFilters?: {
    keywords: string;
    location: string;
    workArrangement: 'remote' | 'hybrid' | 'onsite' | 'any';
  };
  requiresLocation?: boolean;
  honestyNote: string;
}

export const WORKFLOW_PRESETS: WorkflowPreset[] = [
  // ── POPULAR & EVERYDAY SCHEDULED TASKS ──
  {
    id: 'job_matches_scheduled',
    title: 'Job Matches (Mon & Thu)',
    mode: 'scheduled_task',
    category: 'career',
    categoryLabel: 'Career & Jobs',
    icon: Briefcase,
    badge: 'Popular',
    summary: 'Send me matching remote jobs every Monday and Thursday morning.',
    description: 'Executes a targeted search for open vacancies and internships matching your skills and remote preference every Monday and Thursday.',
    instructions: 'Search target careers and ATS portals for open roles matching my specified keywords. Filter for Remote Only roles and highlight requirements and salary bands.',
    persona: 'career',
    defaultAlertCondition: 'Matching vacancies found during scheduled scan',
    alertSuggestions: [
      'Matching vacancies found during scheduled scan',
      'New remote junior or mid-level roles posted',
      'Direct recruiter listing or email detected',
    ],
    suggestedSources: [
      { url: 'https://jobs.lever.co', label: 'Lever Job Boards', type: 'website' },
      { url: 'Software Engineer Remote', label: 'Remote Software Roles', type: 'search_query', query: 'Software Engineer Remote' },
    ],
    suggestedSchedule: {
      type: 'weekdays',
      time: '09:00',
      selectedDays: [1, 4], // Monday (1) and Thursday (4)
    },
    suggestedFrequency: 'daily',
    suggestedChannels: { whatsapp: false, discord: true, email: true, inApp: true },
    jobFilters: {
      keywords: 'Frontend Engineer, Product Designer, Full Stack',
      location: 'Accra, London, or Worldwide',
      workArrangement: 'remote',
    },
    honestyNote: 'Searches public boards at scheduled times. Does not apply on your behalf without your explicit confirmation.',
  },
  {
    id: 'news_roundup',
    title: 'Morning News Roundup',
    mode: 'scheduled_task',
    category: 'lifestyle',
    categoryLabel: 'Lifestyle & News',
    icon: Newspaper,
    badge: 'Popular',
    summary: 'Daily morning tech, science, and world news executive summary.',
    description: 'Compiles a concise, 5-minute morning briefing from trusted sources and RSS feeds before your day begins.',
    instructions: 'Compile an executive summary of the top 5 most important tech, AI, and global innovation developments from the last 24 hours. Keep each bullet under 3 sentences with links.',
    persona: 'lifestyle',
    defaultAlertCondition: 'Daily morning briefing compiled',
    alertSuggestions: [
      'Top 5 breakthrough tech stories',
      'Regulatory and market policy developments',
      'Open-source repository releases',
    ],
    suggestedSources: [
      { url: 'https://news.ycombinator.com/rss', label: 'Hacker News RSS', type: 'feed' },
      { url: 'https://techcrunch.com/feed/', label: 'TechCrunch Feed', type: 'feed' },
    ],
    suggestedSchedule: {
      type: 'daily',
      time: '08:00',
    },
    suggestedFrequency: 'daily',
    suggestedChannels: { whatsapp: false, discord: false, email: true, inApp: true },
    honestyNote: 'Aggregates content from specified feeds and queries. Does not fabricate breaking headlines.',
  },
  {
    id: 'movie_recommendations',
    title: 'Movie or Show Recommendations',
    mode: 'scheduled_task',
    category: 'lifestyle',
    categoryLabel: 'Lifestyle & News',
    icon: Film,
    badge: 'Popular',
    summary: 'Suggest three movies or shows every Friday evening.',
    description: 'Delivers three personalized film or television recommendations every Friday at 19:00 based on genres and streaming services you specify.',
    instructions: 'Suggest three high-quality movies or television series released recently or critically acclaimed, based on my specified taste in sci-fi, drama, and documentaries. Include where to stream.',
    persona: 'lifestyle',
    defaultAlertCondition: 'Weekly movie picks generated',
    alertSuggestions: [
      'Three sci-fi or thought-provoking drama films',
      'Newly released documentary series',
      'Critically acclaimed international cinema',
    ],
    suggestedSources: [
      { url: 'Sci-fi and independent drama films', label: 'Genre Preferences', type: 'topic', query: 'Sci-fi, Drama, Documentary' },
    ],
    suggestedSchedule: {
      type: 'weekly',
      time: '19:00',
      selectedDays: [5], // Friday
    },
    suggestedFrequency: 'weekly',
    suggestedChannels: { whatsapp: false, discord: true, email: true, inApp: true },
    honestyNote: 'Generates recommendations based on the genres and taste preferences you specify in this prompt. Does not assume personal taste.',
  },
  {
    id: 'new_research_digest',
    title: 'New Research Watcher',
    mode: 'scheduled_task',
    category: 'academic',
    categoryLabel: 'Academic & Learning',
    icon: Sparkles,
    badge: 'Popular',
    summary: 'Summarise new research on my chosen topic every Friday.',
    description: 'Inspects academic preprints, journals, and preprint servers on selected technical topics and delivers a clean synthesis.',
    instructions: 'Inspect recent preprints and conference papers in Human-Computer Interaction, Local LLMs, and Generative Audio. Summarise the top 3 papers with methodology and practical implications.',
    persona: 'student',
    defaultAlertCondition: 'Weekly research synthesis compiled',
    alertSuggestions: [
      'New preprints on arXiv matching chosen topic',
      'Breakthrough methodology papers published',
      'Benchmark results released',
    ],
    suggestedSources: [
      { url: 'https://arxiv.org/list/cs.AI/recent', label: 'arXiv AI Papers', type: 'feed' },
      { url: 'Human Computer Interaction and Local LLMs', label: 'Research Keywords', type: 'topic', query: 'HCI, Local LLMs' },
    ],
    suggestedSchedule: {
      type: 'weekly',
      time: '16:00',
      selectedDays: [5], // Friday
    },
    suggestedFrequency: 'weekly',
    suggestedChannels: { whatsapp: false, discord: true, email: true, inApp: true },
    honestyNote: 'Extracts abstracts and summaries from public feeds and topic searches.',
  },

  // ── CORE MONITORING WATCHERS ──
  {
    id: 'student_dashboard',
    title: 'Student Dashboard',
    mode: 'monitor',
    category: 'academic',
    categoryLabel: 'Academic & Learning',
    icon: GraduationCap,
    badge: 'Popular',
    summary: 'Academic announcements, assignment deadlines, and learning opportunities.',
    description: 'Monitors student portals, department boards, syllabus repositories, and LMS notices for deadline adjustments, exam timetables, and academic announcements.',
    persona: 'student',
    defaultAlertCondition: 'A deadline changes or new academic assignment is announced',
    alertSuggestions: [
      'A deadline changes or is extended',
      'New syllabus or assignment posted',
      'Midterm or final exam schedule published',
      'Department research stipend announcement',
    ],
    suggestedSources: [
      { url: 'https://news.mit.edu/topic/computer-science', label: 'Academic Announcements Feed', type: 'website' },
      { url: 'https://arxiv.org/list/cs.AI/recent', label: 'Department Preprint Notices', type: 'feed' },
    ],
    suggestedSchedule: { type: 'daily', time: '09:00' },
    suggestedFrequency: 'daily',
    suggestedChannels: { whatsapp: true, discord: false, email: true, inApp: true },
    honestyNote: 'Standard DOM & text diffing. Inspects public and permitted academic boards. Does not store student credentials.',
  },
  {
    id: 'scholarship_scout',
    title: 'Scholarship Scout',
    mode: 'monitor',
    category: 'academic',
    categoryLabel: 'Academic & Learning',
    icon: Sparkles,
    badge: 'Popular',
    summary: 'Funding opportunities, application openings, and eligibility changes.',
    description: 'Watches announced or pending scholarship, fellowship, and bursary portals. Keeps track of early flyers and un-opened program links until application windows declare open.',
    persona: 'student',
    defaultAlertCondition: 'Applications officially open or eligibility criteria changes',
    alertSuggestions: [
      'Applications officially open',
      'Eligibility criteria or nationality requirements change',
      'Deadline is extended or cut-off published',
      'Funding amount, quota, or stipend is updated',
    ],
    suggestedSources: [
      { url: 'https://mastercardfdn.org/all/scholars/', label: 'Mastercard Foundation Scholars', type: 'website' },
      { url: 'https://www.chevening.org/scholarships/', label: 'Chevening UK Portal', type: 'website' },
    ],
    suggestedSchedule: { type: 'weekly', time: '10:00', selectedDays: [1] },
    suggestedFrequency: 'weekly',
    suggestedChannels: { whatsapp: true, discord: true, email: false, inApp: true },
    honestyNote: 'Continuously verifies portal state against eligibility criteria in your memory profile.',
  },
  {
    id: 'application_tracker',
    title: 'Application Tracker',
    mode: 'monitor',
    category: 'career',
    categoryLabel: 'Career & Jobs',
    icon: ClipboardCheck,
    summary: 'Updates about applications the user has already submitted.',
    description: 'Tracks status updates and decision announcements for applications you have personally submitted. Monitors candidate confirmation pages, tracking links, and applicant portal dashboards.',
    persona: 'tracker',
    defaultAlertCondition: 'Application status moves from Submitted to Interview / Decision',
    alertSuggestions: [
      'Application status changes on candidate portal',
      'Interview request or assessment link posted',
      'Decision letter or final offer update published',
      'Action required notice appears on applicant dashboard',
    ],
    suggestedSources: [
      { url: 'https://careers.portal.com/candidate/my-applications', label: 'Candidate Portal Status', type: 'website' },
    ],
    suggestedSchedule: { type: 'daily', time: '11:00' },
    suggestedFrequency: 'daily',
    suggestedChannels: { whatsapp: true, discord: false, email: true, inApp: true },
    honestyNote: 'Tracks portals for applications you have already submitted. CLNCH does not submit applications or fabricate status without evidence from the target URL.',
  },
  {
    id: 'founder_watcher',
    title: 'Founder Watcher',
    mode: 'monitor',
    category: 'founders',
    categoryLabel: 'Founders & Builders',
    icon: Rocket,
    badge: 'Popular',
    summary: 'Grants, accelerators, competitions, and relevant industry updates.',
    description: 'Tracks non-dilutive equity-free grants, tech acceleration cutoffs, government innovation funds, and startup challenge registrations.',
    persona: 'founder',
    defaultAlertCondition: 'Grant application opens or accelerator deadline announced',
    alertSuggestions: [
      'Grant application opens',
      'Accelerator cohort deadline announced',
      'Competition rules or prize pool posted',
      'Government innovation RFP published',
    ],
    suggestedSources: [
      { url: 'https://www.ycombinator.com/apply', label: 'Y Combinator Application Portal', type: 'website' },
      { url: 'https://techstars.com/accelerators', label: 'Techstars Program Deadlines', type: 'website' },
    ],
    suggestedSchedule: { type: 'daily', time: '12:00' },
    suggestedFrequency: 'daily',
    suggestedChannels: { whatsapp: false, discord: true, email: true, inApp: true },
    honestyNote: 'Evaluates accelerator deadlines and matches your company/project background against grant criteria.',
  },

  // ── MORE EVERYDAY TASKS ──
  {
    id: 'book_recommendations',
    title: 'Book Recommendations',
    mode: 'scheduled_task',
    category: 'lifestyle',
    categoryLabel: 'Lifestyle & Learning',
    icon: BookOpen,
    summary: 'Monthly curated reading recommendations based on your goals.',
    description: 'Suggests two impactful books per month matching your learning trajectory and current intellectual pursuits.',
    instructions: 'Recommend 2 non-fiction or technical books focusing on systems engineering, product strategy, or behavioral economics, with a one-paragraph summary of why each is worthwhile.',
    persona: 'lifestyle',
    defaultAlertCondition: 'Monthly book curation ready',
    alertSuggestions: [
      'Monthly book curation ready',
      'Engineering leadership and product books',
      'Biographies and founder journeys',
    ],
    suggestedSources: [
      { url: 'Systems thinking and technology strategy books', label: 'Reading Focus', type: 'topic', query: 'Systems thinking, Technology strategy' },
    ],
    suggestedSchedule: {
      type: 'monthly',
      time: '10:00',
      monthlyDay: 1,
    },
    suggestedFrequency: 'weekly',
    suggestedChannels: { whatsapp: false, discord: false, email: true, inApp: true },
    honestyNote: 'Tailored to the reading topics you provide in the instruction field.',
  },
  {
    id: 'language_practice',
    title: 'Language Practice',
    mode: 'scheduled_task',
    category: 'lifestyle',
    categoryLabel: 'Lifestyle & Learning',
    icon: Languages,
    summary: 'Daily vocabulary words and conversation prompt.',
    description: 'Delivers daily bite-sized conversational practice, idioms, and grammar tips in your target language.',
    instructions: 'Provide 3 intermediate conversational phrases, 2 idioms, and 1 short speaking challenge in French with English translations and pronunciation tips.',
    persona: 'student',
    defaultAlertCondition: 'Daily language practice ready',
    alertSuggestions: [
      'Daily conversational phrases and idioms',
      'Grammar breakdown and exercise',
      'Business conversation scenario',
    ],
    suggestedSources: [
      { url: 'French language conversation practice', label: 'Language Topic', type: 'topic', query: 'French language learning' },
    ],
    suggestedSchedule: {
      type: 'daily',
      time: '07:30',
    },
    suggestedFrequency: 'daily',
    suggestedChannels: { whatsapp: true, discord: false, email: true, inApp: true },
    honestyNote: 'Generates language learning exercises based on your chosen language and level.',
  },
  {
    id: 'weather_planning',
    title: 'Weather-Based Planning',
    mode: 'scheduled_task',
    category: 'lifestyle',
    categoryLabel: 'Lifestyle & News',
    icon: CloudSun,
    summary: 'Weekly weather-based activity planning for your exact city.',
    description: 'Analyzes the weekly weather forecast for your explicit location and suggests optimal days for outdoor activities, travel, and deep focus.',
    instructions: 'Check the 7-day weather forecast for my location (Accra, Ghana). Highlight rainy vs sunny days and recommend best days for outdoor running and commuting.',
    persona: 'lifestyle',
    requiresLocation: true,
    defaultAlertCondition: 'Weekly weather planning digest ready',
    alertSuggestions: [
      'Weekly weather planning digest ready',
      'Severe weather or heavy rain alert',
      'Optimal days for outdoor exercise',
    ],
    suggestedSources: [
      { url: 'Accra, Ghana Weather Forecast', label: 'Location Weather Query', type: 'search_query', query: 'Accra Ghana weather forecast' },
    ],
    suggestedSchedule: {
      type: 'weekly',
      time: '18:00',
      selectedDays: [0], // Sunday
    },
    suggestedFrequency: 'weekly',
    suggestedChannels: { whatsapp: false, discord: true, email: true, inApp: true },
    honestyNote: 'Requires an explicit location (city/country). CLNCH does not infer your geographic location without permission.',
  },
  {
    id: 'discount_discovery',
    title: 'Discount & Deal Discovery',
    mode: 'scheduled_task',
    category: 'consumer',
    categoryLabel: 'Consumer & Commerce',
    icon: Percent,
    summary: 'Bi-weekly deal alerts for developer tools, courses, and electronics.',
    description: 'Scans developer communities and software deals for legitimate discounts on IDEs, cloud hosting, and technical hardware.',
    instructions: 'Check for verified software discounts, cloud credit vouchers, and developer hardware deals across trusted discount boards.',
    persona: 'consumer',
    defaultAlertCondition: 'Verified discount or deal detected',
    alertSuggestions: [
      'Verified discount or student voucher detected',
      'Cloud hosting credit program announced',
      'Hardware bundle promotion',
    ],
    suggestedSources: [
      { url: 'https://news.ycombinator.com/deals', label: 'Developer Deals Feed', type: 'website' },
      { url: 'Developer tool student discounts and coupons', label: 'Deals Search', type: 'search_query', query: 'Developer tool discounts coupons 2026' },
    ],
    suggestedSchedule: {
      type: 'weekdays',
      time: '11:00',
      selectedDays: [2, 5], // Tuesday and Friday
    },
    suggestedFrequency: 'weekly',
    suggestedChannels: { whatsapp: false, discord: true, email: true, inApp: true },
    honestyNote: 'Filters for legitimate publicly announced promotions. Verifies discount links before alerting.',
  },
  {
    id: 'company_news',
    title: 'Company News Tracker',
    mode: 'scheduled_task',
    category: 'career',
    categoryLabel: 'Career & Industry',
    icon: Building2,
    summary: 'Track corporate updates and key announcements for target employers.',
    description: 'Monitors press releases, product updates, and executive appointments for a specified list of target companies.',
    instructions: 'Monitor news announcements, engineering blog posts, and leadership changes for Stripe, Google, and Anthropic. Deliver a structured summary.',
    persona: 'career',
    defaultAlertCondition: 'New corporate announcement or blog post published',
    alertSuggestions: [
      'New product launch or API release',
      'Leadership appointment or hiring spree',
      'Quarterly earnings or funding round',
    ],
    suggestedSources: [
      { url: 'Stripe Engineering Blog and Announcements', label: 'Stripe News', type: 'search_query', query: 'Stripe engineering announcements 2026' },
    ],
    suggestedSchedule: {
      type: 'weekly',
      time: '09:00',
      selectedDays: [3], // Wednesday
    },
    suggestedFrequency: 'weekly',
    suggestedChannels: { whatsapp: false, discord: true, email: true, inApp: true },
    honestyNote: 'Tracks public news and press releases. Does not access confidential internal company info.',
  },
  {
    id: 'product_comparisons',
    title: 'Product Comparisons',
    mode: 'scheduled_task',
    category: 'consumer',
    categoryLabel: 'Consumer & Tech',
    icon: Scale,
    summary: 'Compare specs, pricing, and reviews for newly announced products.',
    description: 'Produces a side-by-side comparison matrix of specifications, pricing tiers, and expert reviews for items on your evaluation list.',
    instructions: 'Compare specifications, display quality, battery life, and pricing between M4 MacBook Air and ThinkPad X1 Carbon Gen 13.',
    persona: 'consumer',
    defaultAlertCondition: 'Comparison matrix compiled',
    alertSuggestions: [
      'Specification and benchmark comparison matrix',
      'Price-to-performance evaluation',
      'Critical user reviews synthesis',
    ],
    suggestedSources: [
      { url: 'M4 MacBook Air vs ThinkPad X1 Carbon Gen 13', label: 'Hardware Comparison', type: 'topic', query: 'M4 MacBook Air vs ThinkPad X1 Carbon' },
    ],
    suggestedSchedule: {
      type: 'one_time',
      time: '14:00',
    },
    suggestedFrequency: 'daily',
    suggestedChannels: { whatsapp: false, discord: false, email: true, inApp: true },
    honestyNote: 'Synthesizes published technical specs and verified reviews.',
  },
  {
    id: 'price_alerts',
    title: 'Price and Restock Watcher',
    mode: 'monitor',
    category: 'consumer',
    categoryLabel: 'Consumer & Commerce',
    icon: TrendingDown,
    summary: 'Price changes and product availability.',
    description: 'Tracks product listings, hardware components, textbooks, and software subscriptions for price reductions and restock alerts.',
    persona: 'consumer',
    defaultAlertCondition: 'A product drops below chosen target price',
    alertSuggestions: [
      'A product drops below chosen price',
      'Item marked back in stock',
      'Discount or promotional voucher code announced',
    ],
    suggestedSources: [
      { url: 'https://store.brand.com/products/hardware-lab-kit', label: 'Hardware Store Item', type: 'website' },
    ],
    suggestedSchedule: { type: 'daily', time: '10:00' },
    suggestedFrequency: 'daily',
    suggestedChannels: { whatsapp: true, discord: false, email: true, inApp: true },
    honestyNote: 'Specialized notice: Currently monitors text and DOM changes. Dedicated numeric price extraction and cookie-bypass backend required for anti-scraping storefronts.',
  },
  {
    id: 'competitor_updates',
    title: 'Competitor Updates',
    mode: 'scheduled_task',
    category: 'founders',
    categoryLabel: 'Founders & Market',
    icon: Rocket,
    summary: 'Weekly competitor feature launches and pricing changes.',
    description: 'Tracks competitor landing pages, changelogs, pricing tables, and public roadmaps to keep your team informed.',
    instructions: 'Review product changelogs, pricing page modifications, and blog posts from top 3 competitors in AI workflow automation. Highlight new feature launches.',
    persona: 'founder',
    defaultAlertCondition: 'Weekly competitor summary compiled',
    alertSuggestions: [
      'Competitor changelog or feature release',
      'Pricing page tier change detected',
      'Key customer case study published',
    ],
    suggestedSources: [
      { url: 'https://competitor.com/changelog', label: 'Competitor Changelog', type: 'website' },
      { url: 'AI workflow automation competitor releases', label: 'Market Search', type: 'search_query', query: 'AI workflow automation competitor releases 2026' },
    ],
    suggestedSchedule: {
      type: 'weekly',
      time: '10:00',
      selectedDays: [1], // Monday
    },
    suggestedFrequency: 'weekly',
    suggestedChannels: { whatsapp: false, discord: true, email: true, inApp: true },
    honestyNote: 'Tracks publicly accessible changelogs, marketing pages, and RSS announcements.',
  },
  {
    id: 'follow_topic',
    title: 'Follow a Topic',
    mode: 'scheduled_task',
    category: 'general',
    categoryLabel: 'General Topic',
    icon: Compass,
    summary: 'Track emerging developments in any custom topic or technology.',
    description: 'Continuously searches for thought pieces, expert podcasts, research papers, and discussions around a specific focus area.',
    instructions: 'Curate the most insightful articles, Twitter/X technical threads, and research papers about AI-assisted engineering and local agent architectures.',
    persona: 'custom',
    defaultAlertCondition: 'Weekly curated topic digest ready',
    alertSuggestions: [
      'New breakthrough article on topic',
      'Expert discussion or podcast release',
      'Open-source tool released',
    ],
    suggestedSources: [
      { url: 'AI-assisted engineering and local agent architectures', label: 'Topic Keywords', type: 'topic', query: 'AI-assisted engineering local agent architectures' },
    ],
    suggestedSchedule: {
      type: 'weekly',
      time: '15:00',
      selectedDays: [4], // Thursday
    },
    suggestedFrequency: 'weekly',
    suggestedChannels: { whatsapp: false, discord: true, email: true, inApp: true },
    honestyNote: 'Searches public web endpoints and preprints for selected topic keywords.',
  },
  {
    id: 'custom_task',
    title: 'Custom Workflow / Scheduled Task',
    mode: 'scheduled_task',
    category: 'general',
    categoryLabel: 'Custom',
    icon: Sliders,
    summary: 'Any user defined monitoring goal or recurring prompt execution.',
    description: 'Configure an open-ended routine to either watch target web pages for changes or execute an automated research task on a recurring schedule.',
    instructions: 'Execute custom instruction on schedule and deliver structured results.',
    persona: 'custom',
    defaultAlertCondition: 'Scheduled execution completed or significant change detected',
    alertSuggestions: [
      'Scheduled execution completed',
      'Specific keyword appears in document text',
      'Page title or header changes',
    ],
    suggestedSources: [
      { url: 'https://example.com/target-portal', label: 'Custom Target Portal', type: 'website' },
    ],
    suggestedSchedule: {
      type: 'daily',
      time: '09:00',
    },
    suggestedFrequency: 'daily',
    suggestedChannels: { whatsapp: false, discord: false, email: true, inApp: true },
    honestyNote: 'Flexible watcher for any publicly accessible or authorized web endpoint. Supports both web monitoring and recurring instruction execution.',
  },
];
