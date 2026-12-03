import { useState, useMemo } from 'react';
import {
  BookOpen,
  Search,
  Plus,
  Tag,
  Copy,
  Check,
  Download,
  Edit3,
  Trash2,
  Clock,
  Sparkles,
  FileText,
} from 'lucide-react';
import { useMemory, type WikiEntry } from '../context/MemoryContext';

const WIKI_CATEGORIES = [
  { id: 'all', label: 'All Articles' },
  { id: 'research_playbooks', label: 'Research Playbooks' },
  { id: 'application_essays', label: 'Application Essays' },
  { id: 'interview_notes', label: 'Interview Notes' },
  { id: 'institutional_criteria', label: 'Criteria & Guidelines' },
  { id: 'custom_notes', label: 'Custom Notes' },
];

export default function WikiPage() {
  const { wikiEntries, addWikiEntry, updateWikiEntry, deleteWikiEntry } = useMemory();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedEntryId, setSelectedEntryId] = useState<string | null>(
    () => wikiEntries[0]?.id ?? null
  );
  const [isEditing, setIsEditing] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showNewModal, setShowNewModal] = useState(false);

  // Edit buffer
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editTags, setEditTags] = useState('');

  // New Article Form
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<WikiEntry['category']>('research_playbooks');
  const [newContent, setNewContent] = useState('');
  const [newTags, setNewTags] = useState('');

  const filteredEntries = useMemo(() => {
    return wikiEntries.filter((w) => {
      const matchesCat = selectedCategory === 'all' || w.category === selectedCategory;
      const matchesQuery =
        searchQuery.trim() === '' ||
        w.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        w.content.toLowerCase().includes(searchQuery.toLowerCase()) ||
        w.tags.some((t) => t.toLowerCase().includes(searchQuery.toLowerCase()));
      return matchesCat && matchesQuery;
    });
  }, [wikiEntries, selectedCategory, searchQuery]);

  const selectedEntry =
    wikiEntries.find((w) => w.id === selectedEntryId) || filteredEntries[0] || null;

  const startEdit = () => {
    if (!selectedEntry) return;
    setEditTitle(selectedEntry.title);
    setEditContent(selectedEntry.content);
    setEditTags(selectedEntry.tags.join(', '));
    setIsEditing(true);
  };

  const saveEdit = () => {
    if (!selectedEntry) return;
    updateWikiEntry(selectedEntry.id, {
      title: editTitle.trim(),
      content: editContent,
      tags: editTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    });
    setIsEditing(false);
  };

  const handleCopy = () => {
    if (!selectedEntry) return;
    navigator.clipboard.writeText(selectedEntry.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownload = () => {
    if (!selectedEntry) return;
    const blob = new Blob([selectedEntry.content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedEntry.title.replace(/[^a-z0-9_-]/gi, '_')}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateNew = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;

    addWikiEntry({
      title: newTitle.trim(),
      category: newCategory,
      content: newContent,
      tags: newTags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
    });

    setNewTitle('');
    setNewContent('');
    setNewTags('');
    setShowNewModal(false);
  };

  const wordCount = selectedEntry ? selectedEntry.content.split(/\s+/).filter(Boolean).length : 0;

  return (
    <div className="flex h-full bg-cream overflow-hidden">
      {/* ── PANEL 2: Middle Section (Wiki Navigation & Article List) ── */}
      <div className="w-[360px] flex-shrink-0 bg-card-white border-r border-card-border flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-card-border flex-shrink-0">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <BookOpen className="w-5 h-5 text-burnt-orange" />
              <h1 className="text-base font-bold text-charcoal">Wiki & Knowledge</h1>
            </div>
            <button
              onClick={() => setShowNewModal(true)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-burnt-orange text-white hover:bg-burnt-orange/90 transition-all shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
          </div>

          {/* Search */}
          <div className="relative mb-2.5">
            <Search className="w-3.5 h-3.5 text-slate/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search wiki playbooks & essays..."
              className="w-full bg-cream border border-card-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-charcoal placeholder:text-slate/50 focus:outline-none focus:ring-1 focus:ring-burnt-orange"
            />
          </div>

          {/* Categories */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
            {WIKI_CATEGORIES.map((cat) => (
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

        {/* Article entries list */}
        <div className="flex-1 overflow-y-auto divide-y divide-card-border/60">
          {filteredEntries.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate">No wiki entries found.</div>
          ) : (
            filteredEntries.map((entry) => {
              const isSelected = selectedEntry?.id === entry.id;
              const dateStr = new Date(entry.updatedAt).toLocaleDateString([], {
                month: 'short',
                day: 'numeric',
              });
              return (
                <div
                  key={entry.id}
                  onClick={() => {
                    setSelectedEntryId(entry.id);
                    setIsEditing(false);
                  }}
                  className={`p-3.5 cursor-pointer text-left transition-colors flex flex-col gap-1 ${
                    isSelected
                      ? 'bg-burnt-orange/8 border-l-2 border-burnt-orange'
                      : 'hover:bg-cream-fill'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-charcoal truncate">
                      {entry.title}
                    </span>
                    <span className="text-[10px] text-slate/60 flex-shrink-0">{dateStr}</span>
                  </div>
                  <div className="flex items-center gap-2 mt-1 text-[10px] text-slate/70">
                    <span className="capitalize">{entry.category.replace('_', ' ')}</span>
                    {entry.tags.length > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{entry.tags.slice(0, 2).join(', ')}</span>
                      </>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* ── PANEL 3: Main Workspace (Reading / Editing Canvas) ── */}
      <div className="flex-1 flex flex-col h-full bg-cream overflow-hidden">
        {selectedEntry ? (
          <div className="flex-1 flex flex-col h-full overflow-hidden">
            {/* Header / Actions */}
            <div className="h-[56px] px-8 bg-card-white border-b border-card-border flex items-center justify-between flex-shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <span className="text-xs font-bold text-slate uppercase tracking-wider">
                  {selectedEntry.category.replace('_', ' ')}
                </span>
                <span aria-hidden="true" className="text-slate/40">·</span>
                <span className="text-xs text-slate/70">{wordCount} words</span>
              </div>

              {/* Utility actions */}
              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopy}
                  title="Copy content"
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-card-border text-xs text-slate hover:text-charcoal hover:bg-cream-fill transition-colors"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  onClick={handleDownload}
                  title="Download Markdown file"
                  className="p-2 rounded-lg border border-card-border text-slate hover:text-charcoal hover:bg-cream-fill transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
                {isEditing ? (
                  <button
                    onClick={saveEdit}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-burnt-orange text-white text-xs font-semibold hover:bg-burnt-orange/90 transition-colors shadow-xs"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                ) : (
                  <button
                    onClick={startEdit}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-card-border text-xs text-charcoal hover:border-burnt-orange hover:text-burnt-orange transition-colors"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Article</span>
                  </button>
                )}
                <button
                  onClick={() => deleteWikiEntry(selectedEntry.id)}
                  title="Delete article"
                  className="p-2 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Content Area */}
            <div className="flex-1 overflow-y-auto p-10 max-w-4xl mx-auto w-full">
              {isEditing ? (
                <div className="space-y-4">
                  <div>
                    <label className="text-xs font-semibold text-slate block mb-1">Title</label>
                    <input
                      type="text"
                      value={editTitle}
                      onChange={(e) => setEditTitle(e.target.value)}
                      className="w-full bg-card-white border border-card-border rounded-xl px-4 py-2 text-base font-bold text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate block mb-1">Tags (comma-separated)</label>
                    <input
                      type="text"
                      value={editTags}
                      onChange={(e) => setEditTags(e.target.value)}
                      className="w-full bg-card-white border border-card-border rounded-xl px-4 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-semibold text-slate block mb-1">Markdown Body</label>
                    <textarea
                      rows={18}
                      value={editContent}
                      onChange={(e) => setEditContent(e.target.value)}
                      className="w-full bg-card-white border border-card-border rounded-xl p-4 font-mono text-xs text-charcoal leading-relaxed focus:outline-none focus:ring-1 focus:ring-burnt-orange resize-none"
                    />
                  </div>
                </div>
              ) : (
                <article className="prose prose-neutral max-w-none">
                  <h1 className="text-2xl font-black text-charcoal mb-4 tracking-tight">
                    {selectedEntry.title}
                  </h1>

                  {/* Tags */}
                  {selectedEntry.tags.length > 0 && (
                    <div className="flex items-center gap-1.5 mb-6 not-prose">
                      {selectedEntry.tags.map((tag) => (
                        <span
                          key={tag}
                          className="px-2.5 py-0.5 rounded-md text-[11px] font-medium bg-card-white border border-card-border text-slate"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Body */}
                  <div className="bg-card-white rounded-2xl border border-card-border p-8 shadow-xs leading-relaxed text-sm text-charcoal whitespace-pre-wrap">
                    {selectedEntry.content}
                  </div>
                </article>
              )}
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate">
            <BookOpen className="w-10 h-10 text-slate/40 mb-3" />
            <h3 className="text-sm font-bold text-charcoal mb-1">No article selected</h3>
            <p className="text-xs text-slate/80 max-w-sm mb-4">
              Select an entry from the list or write a new playbook.
            </p>
            <button
              onClick={() => setShowNewModal(true)}
              className="px-4 py-2 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors shadow-xs"
            >
              Write Wiki Article
            </button>
          </div>
        )}
      </div>

      {/* ── Create Article Modal ── */}
      {showNewModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-card-white rounded-2xl border border-card-border p-6 w-full max-w-lg shadow-2xl">
            <h3 className="text-base font-bold text-charcoal mb-1">Create Wiki Entry</h3>
            <p className="text-xs text-slate mb-4">
              Document an essay playbook, interview strategy, or evaluation rubric.
            </p>

            <form onSubmit={handleCreateNew} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate block mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Rhodes Personal Statement Core Thesis"
                  className="w-full bg-cream border border-card-border rounded-xl px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate block mb-1">Category</label>
                <select
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as any)}
                  className="w-full bg-cream border border-card-border rounded-xl px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                >
                  <option value="research_playbooks">Research Playbooks</option>
                  <option value="application_essays">Application Essays</option>
                  <option value="interview_notes">Interview Notes</option>
                  <option value="institutional_criteria">Institutional Criteria</option>
                  <option value="custom_notes">Custom Notes</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate block mb-1">Tags</label>
                <input
                  type="text"
                  value={newTags}
                  onChange={(e) => setNewTags(e.target.value)}
                  placeholder="e.g. Essays, Leadership, Scholarships"
                  className="w-full bg-cream border border-card-border rounded-xl px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate block mb-1">Markdown Body</label>
                <textarea
                  required
                  rows={8}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="Write in clean markdown..."
                  className="w-full bg-cream border border-card-border rounded-xl p-3 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange resize-none font-mono"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate hover:bg-cream-fill transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors shadow-xs"
                >
                  Publish Article
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
