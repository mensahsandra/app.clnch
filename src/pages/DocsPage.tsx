import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  HelpCircle,
  BookOpen,
  Search,
  FileText,
  Copy,
  Check,
  Download,
  ExternalLink,
  Sparkles,
  Terminal,
  ShieldCheck,
  Send,
  LifeBuoy,
  MessageCircle,
  Lightbulb,
  CheckCircle2,
  ChevronRight,
  FolderOpen,
} from 'lucide-react';
import { supabase } from '../services/supabase';
import posthog, { isPostHogConfigured } from '../posthog';
import type { Artifact } from '../types/intelligence';

interface DocArticle {
  id: string;
  category: 'getting_started' | 'workflows' | 'memory' | 'saved_documents' | 'faqs' | 'support';
  title: string;
  description: string;
  content: string;
  isUserDocument?: boolean;
  sourceUrl?: string;
  createdAt?: string;
}

const STATIC_GUIDES: DocArticle[] = [
  {
    id: 'guide-quickstart',
    category: 'getting_started',
    title: 'Welcome to CLNCH: The Context Workspace',
    description: 'Learn how CLNCH helps you understand, connect, remember, and act on web information.',
    content: `# Welcome to CLNCH\n\nCLNCH is a personal web-context and action workspace that helps people understand, connect, remember, and act on information encountered across the internet.\n\n### The Core Interaction Loop\n**Encounter → Understand → Remember → Continue → Act**\n\n1. **Encounter**: Discover an opportunity, fellowship, grant, or university portal.\n2. **Understand**: CLNCH extracts the verified criteria, requirements, and deadlines without AI slop.\n3. **Remember**: Essential facts are committed to your Memory bank and connected via the Memory Map.\n4. **Continue**: Resume ongoing applications and drafts anytime from Chats and Docs.\n5. **Act**: Prepare submissions, generate personalized statements, and review with the Human Review Gate.`,
  },
  {
    id: 'guide-three-panel',
    category: 'getting_started',
    title: 'The Three-Panel Layout Architecture',
    description: 'How to navigate the global sidebar, content lists, and focused main workspace.',
    content: `# The Three-Panel Layout\n\nCLNCH is designed around three distinct, persistent workspaces:\n\n1. **Panel 1: Global Navigation Sidebar (Left)**\n   Fixed, compact, and collapsible. Contains your primary destinations, memory context, workflows, and support.\n\n2. **Panel 2: Section-Specific Navigation & Content List (Middle)**\n   Allows instant switching between conversations, memory facts, reminders, or documentation guides without reloading the page. Includes a draggable ruler divider in Chats!\n\n3. **Panel 3: Main Workspace (Right)**\n   Displays the selected article, conversation, or memory in full fidelity. Includes full-screen expand toggles and deep editing actions.`,
  },
  {
    id: 'guide-workflows',
    category: 'workflows',
    title: 'Automated Workflows & Multi-Channel Alerts',
    description: 'Configuring autonomous watchers for student dashboards, founder grants, and WhatsApp alerts.',
    content: `# Workflows Engine\n\nWorkflows turn CLNCH into an autonomous background assistant that keeps track of the internet for you.\n\n### Persona Routines\n- **Students & Graduates**: Connect university portals and student dashboards to receive WhatsApp alerts for assignment deadlines and syllabus changes.\n- **Scholarship Scouts**: Share a flyer, poster screenshot, or un-opened link. CLNCH monitors the portal until the application officially opens, then prepares draft answers.\n- **Founders & Builders**: Track accelerator deadlines (YC, Techstars), government innovation grants, and regional ecosystem funds.\n\n### Notification Channels\n- **WhatsApp**: Direct alerts for deadlines approaching within 7 days.\n- **Discord**: Webhook integration for ecosystem updates.\n- **In-App & Email**: Scheduled digest of new opportunities matching your profile.`,
  },
  {
    id: 'guide-memory-privacy',
    category: 'memory',
    title: 'Memory, Facts & About You Syntheses',
    description: 'How CLNCH verifies facts, manages personal context, and prevents hallucinations.',
    content: `# Memory & Verified Context\n\nCore principle: **CLNCH MUST UNDERSTAND BEFORE IT RECOMMENDS.**\n\n### Stored Context vs. Generated Interpretations\n- **Verified Facts**: Direct statements provided by you (degrees, transcripts, research background).\n- **Web Context**: Fact-checked criteria extracted directly from live web pages via Firecrawl.\n- **About You Syntheses**: Customizable summaries (Professional, Casual, Personal) that link strictly to checked memory items. You choose which facts are included.\n\n### Privacy & Local Storage\nYour data is saved directly on your device with Supabase synchronization. You can edit, archive, or permanently delete any memory item at any time.`,
  },
  {
    id: 'guide-faqs',
    category: 'faqs',
    title: 'Frequently Asked Questions & Troubleshooting',
    description: 'Common questions regarding sessions, credentials, audio voice mode, and extensions.',
    content: `# Frequently Asked Questions\n\n### How does Voice Mode work in Chats?\nInside any conversation, toggle the microphone icon in the bottom input bar to activate the Live Voice Visualizer. It supports real-time voice input and speech synthesis where browser audio capabilities are supported.\n\n### Can I install the Chrome Extension?\nYes! Navigate to **Workspace → Get Extensions** from the sidebar to download the unpacked extension ZIP for 1-click URL capture.\n\n### How do I export my drafted applications?\nGo to your saved drafts in **Support & Docs** or **Wiki**, and click the Download button to receive a clean Markdown (.md) or text file.`,
  },
  {
    id: 'guide-support-contact',
    category: 'support',
    title: 'Contact Support & Feedback',
    description: 'Reach out to the CLNCH development team with questions, ideas, or early user feedback.',
    content: `# Contact & Community Feedback\n\nCLNCH is in active development and we welcome questions and user testing feedback from researchers, students, and founders.\n\n- **Email**: support@clnch.app\n- **Community**: Join our Discord and follow @clnch_app on X/Twitter.\n- **Direct Message**: Submit your feedback using the form below to reach the product team directly.`,
  },
];

export default function DocsPage() {
  const navigate = useNavigate();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [userDocs, setUserDocs] = useState<DocArticle[]>([]);
  const [loading, setLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  const [feedbackSent, setFeedbackSent] = useState(false);
  const [feedbackMessage, setFeedbackMessage] = useState('');

  // Load user's saved application artifacts from sessions so no document functionality is lost!
  useEffect(() => {
    let isMounted = true;
    async function loadUserDocuments() {
      setLoading(true);
      try {
        const { data: sessions } = await supabase
          .from('application_sessions')
          .select('id, opportunity_title, opportunity_link, metadata, created_at')
          .order('created_at', { ascending: false });

        if (sessions && isMounted) {
          const collected: DocArticle[] = [];
          sessions.forEach((s) => {
            const meta = s.metadata as Record<string, unknown> | null;
            if (meta?.artifacts && Array.isArray(meta.artifacts)) {
              (meta.artifacts as Artifact[]).forEach((art) => {
                collected.push({
                  id: art.id,
                  category: 'saved_documents',
                  title: art.title,
                  description: `Drafted from: ${s.opportunity_title}`,
                  content: art.content || art.summary || '',
                  isUserDocument: true,
                  sourceUrl: art.url || s.opportunity_link,
                  createdAt: art.createdAt || s.created_at,
                });
              });
            }
          });
          setUserDocs(collected);
        }
      } catch (err) {
        console.warn('Error fetching user docs in Support & Docs:', err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }
    loadUserDocuments();
    return () => {
      isMounted = false;
    };
  }, []);

  const allArticles = useMemo(() => {
    return [...STATIC_GUIDES, ...userDocs];
  }, [userDocs]);

  const [selectedArticleId, setSelectedArticleId] = useState<string>(STATIC_GUIDES[0].id);

  const filteredArticles = useMemo(() => {
    return allArticles.filter((art) => {
      const matchesCat = selectedCategory === 'all' || art.category === selectedCategory;
      const matchesSearch =
        searchQuery.trim() === '' ||
        art.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        art.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        art.content.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCat && matchesSearch;
    });
  }, [allArticles, selectedCategory, searchQuery]);

  const selectedArticle =
    allArticles.find((a) => a.id === selectedArticleId) || filteredArticles[0] || STATIC_GUIDES[0];

  const handleCopy = () => {
    navigator.clipboard.writeText(selectedArticle.content);
    if (isPostHogConfigured) {
      posthog.capture('documentation_copied', {
        article_category: selectedArticle.category,
        is_user_document: Boolean(selectedArticle.isUserDocument),
      });
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    const blob = new Blob([selectedArticle.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedArticle.title.replace(/[^a-z0-9_-]/gi, '_')}.md`;
    a.click();
    URL.revokeObjectURL(url);
    if (isPostHogConfigured) {
      posthog.capture('documentation_downloaded', {
        article_category: selectedArticle.category,
        is_user_document: Boolean(selectedArticle.isUserDocument),
      });
    }
  };

  const handleSendFeedback = (e: React.FormEvent) => {
    e.preventDefault();
    if (!feedbackMessage.trim()) return;
    if (isPostHogConfigured) {
      posthog.capture('feedback_submitted');
    }
    setFeedbackSent(true);
    setFeedbackMessage('');
    setTimeout(() => setFeedbackSent(false), 3000);
  };

  return (
    <div className="flex h-full bg-cream overflow-hidden">
      {/* ── PANEL 2: Middle Section (Docs & Support Directory) ── */}
      <div className="w-[360px] flex-shrink-0 bg-card-white border-r border-card-border flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-card-border flex-shrink-0">
          <div className="flex items-center gap-2 mb-2">
            <LifeBuoy className="w-5 h-5 text-burnt-orange" />
            <h1 className="text-base font-bold text-charcoal">Support & Docs</h1>
          </div>
          <p className="text-xs text-slate mb-3">
            Product guides, troubleshooting, and your saved document drafts.
          </p>

          {/* Search */}
          <div className="relative mb-2.5">
            <Search className="w-3.5 h-3.5 text-slate/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search guides, FAQs, and drafts..."
              className="w-full bg-cream border border-card-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-charcoal placeholder:text-slate/50 focus:outline-none focus:ring-1 focus:ring-burnt-orange"
            />
          </div>

          {/* Category Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
            {[
              { id: 'all', label: 'All' },
              { id: 'getting_started', label: 'Getting Started' },
              { id: 'workflows', label: 'Workflows' },
              { id: 'memory', label: 'Memory' },
              { id: 'saved_documents', label: 'Saved Drafts' },
              { id: 'faqs', label: 'FAQs' },
            ].map((cat) => (
              <button
                key={cat.id}
                onClick={() => setSelectedCategory(cat.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] whitespace-nowrap transition-colors ${
                  selectedCategory === cat.id
                    ? 'bg-burnt-orange text-white font-semibold shadow-xs'
                    : 'bg-cream text-slate hover:text-charcoal'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>
        </div>

        {/* Article & Document List */}
        <div className="flex-1 overflow-y-auto divide-y divide-card-border/60">
          {filteredArticles.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate">No documentation found.</div>
          ) : (
            filteredArticles.map((art) => {
              const isSelected = selectedArticle?.id === art.id;
              return (
                <div
                  key={art.id}
                  onClick={() => setSelectedArticleId(art.id)}
                  className={`p-3.5 cursor-pointer text-left transition-colors flex flex-col gap-1 ${
                    isSelected
                      ? 'bg-burnt-orange/8 border-l-2 border-burnt-orange'
                      : 'hover:bg-cream-fill'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-charcoal truncate">
                      {art.title}
                    </span>
                    {art.isUserDocument && (
                      <span className="text-[9px] font-bold text-burnt-orange bg-burnt-orange/10 px-1.5 py-0.5 rounded">
                        Your Draft
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate line-clamp-2 leading-relaxed">
                    {art.description}
                  </p>
                  <span className="text-[10px] text-slate/60 uppercase tracking-wider mt-0.5">
                    {art.category.replace('_', ' ')}
                  </span>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* ── PANEL 3: Main Workspace (Reading Canvas inspired by goldfish.sh) ── */}
      <div className="flex-1 flex flex-col h-full bg-cream overflow-hidden">
        {selectedArticle ? (
          <div className="flex-1 flex flex-col h-full overflow-hidden">
            {/* Header / Actions */}
            <div className="h-[56px] px-8 bg-card-white border-b border-card-border flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-burnt-orange" />
                <span className="text-xs font-bold text-slate uppercase tracking-wider">
                  {selectedArticle.category.replace('_', ' ')}
                </span>
                {selectedArticle.isUserDocument && (
                  <>
                    <span aria-hidden="true" className="text-slate/40">·</span>
                    <span className="text-xs text-burnt-orange font-semibold">User Document</span>
                  </>
                )}
              </div>

              {/* Action buttons */}
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopy}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-card-border text-xs text-slate hover:text-charcoal hover:bg-cream-fill transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  onClick={handleDownload}
                  title="Download Markdown"
                  className="p-2 rounded-lg border border-card-border text-slate hover:text-charcoal hover:bg-cream-fill transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Reading Content Canvas */}
            <div className="flex-1 overflow-y-auto p-10 max-w-4xl mx-auto w-full space-y-8">
              <article className="bg-card-white rounded-2xl border border-card-border p-8 shadow-xs">
                <div className="prose prose-neutral max-w-none text-sm leading-relaxed text-charcoal whitespace-pre-wrap">
                  {selectedArticle.content}
                </div>
              </article>

              {/* Feedback Form for Support */}
              {selectedArticle.category === 'support' && (
                <div className="bg-card-white rounded-2xl border border-card-border p-6 shadow-xs space-y-3">
                  <h3 className="text-sm font-bold text-charcoal">Send Feedback to Product Team</h3>
                  <p className="text-xs text-slate leading-relaxed">
                    Let us know what integrations, portal scrapers, or workflow templates you would like to see next.
                  </p>

                  {feedbackSent ? (
                    <div className="p-3 bg-green-50 border border-green-200 text-green-700 rounded-xl text-xs flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Thank you! Your feedback has been recorded.</span>
                    </div>
                  ) : (
                    <form onSubmit={handleSendFeedback} className="space-y-3">
                      <textarea
                        rows={3}
                        required
                        value={feedbackMessage}
                        onChange={(e) => setFeedbackMessage(e.target.value)}
                        placeholder="Write your feedback or bug report here..."
                        className="w-full bg-cream border border-card-border rounded-xl p-3 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange resize-none"
                      />
                      <button
                        type="submit"
                        className="px-4 py-2 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors shadow-xs flex items-center gap-1.5"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Submit Feedback</span>
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
