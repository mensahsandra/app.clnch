import { useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Brain,
  Search,
  Plus,
  UploadCloud,
  Tag,
  Link as LinkIcon,
  Archive,
  Trash2,
  Edit3,
  Check,
  Calendar,
  ExternalLink,
  ShieldCheck,
  FolderOpen,
  Sparkles,
  ArrowRight,
} from 'lucide-react';
import { useMemory, type MemoryItem } from '../context/MemoryContext';

const CATEGORIES = [
  { id: 'all', label: 'All Items' },
  { id: 'facts', label: 'Verified Facts' },
  { id: 'career', label: 'Career & Skills' },
  { id: 'credentials', label: 'Credentials' },
  { id: 'web_context', label: 'Web Context' },
  { id: 'preferences', label: 'Preferences' },
  { id: 'source_excerpts', label: 'Excerpts' },
];

export default function MemoryPage() {
  const navigate = useNavigate();
  const { memories, addMemory, updateMemory, deleteMemory, toggleArchiveMemory } = useMemory();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [selectedMemoryId, setSelectedMemoryId] = useState<string | null>(() => memories[0]?.id ?? null);
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingContent, setEditingContent] = useState<string | null>(null);

  // New Memory Form State
  const [newTitle, setNewTitle] = useState('');
  const [newContent, setNewContent] = useState('');
  const [newCategory, setNewCategory] = useState<MemoryItem['category']>('facts');
  const [newSourceName, setNewSourceName] = useState('');

  const filteredMemories = useMemo(() => {
    return memories.filter((m) => {
      const matchesCat = selectedCategory === 'all' || m.category === selectedCategory;
      const matchesQuery =
        searchQuery.trim() === '' ||
        m.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        m.content.toLowerCase().includes(searchQuery.toLowerCase());
      return matchesCat && matchesQuery;
    });
  }, [memories, selectedCategory, searchQuery]);

  const selectedMemory = memories.find((m) => m.id === selectedMemoryId) || filteredMemories[0] || null;

  const handleSaveEdit = () => {
    if (selectedMemory && editingContent !== null) {
      updateMemory(selectedMemory.id, { content: editingContent });
      setEditingContent(null);
    }
  };

  const handleCreateMemory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim() || !newContent.trim()) return;

    addMemory({
      title: newTitle.trim(),
      content: newContent.trim(),
      category: newCategory,
      sourceType: 'user_provided',
      sourceName: newSourceName.trim() || 'User Fact',
      connections: [],
    });

    setNewTitle('');
    setNewContent('');
    setNewSourceName('');
    setShowAddModal(false);
  };

  return (
    <div className="flex h-full bg-cream overflow-hidden">
      {/* ── PANEL 2: Middle Section (Memory Navigation & Items) ── */}
      <div className="w-[360px] flex-shrink-0 bg-card-white border-r border-card-border flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-card-border flex-shrink-0">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Brain className="w-5 h-5 text-burnt-orange" />
              <h1 className="text-base font-bold text-charcoal">Memory Workspace</h1>
            </div>
            <button
              onClick={() => setShowAddModal(true)}
              className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-burnt-orange text-white hover:bg-burnt-orange/90 transition-all shadow-xs"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add</span>
            </button>
          </div>

          {/* Search */}
          <div className="relative mb-2.5">
            <Search className="w-3.5 h-3.5 text-slate/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search stored facts and context..."
              className="w-full bg-cream border border-card-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-charcoal placeholder:text-slate/50 focus:outline-none focus:ring-1 focus:ring-burnt-orange"
            />
          </div>

          {/* Category Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
            {CATEGORIES.map((cat) => (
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

          {/* Import & Uploads Banner */}
          <div className="mt-3 p-2.5 bg-cream rounded-xl border border-card-border flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UploadCloud className="w-4 h-4 text-burnt-orange" />
              <span className="text-xs font-medium text-charcoal">Import docs & flyers</span>
            </div>
            <button
              onClick={() => navigate('/imports')}
              className="text-xs font-semibold text-burnt-orange hover:underline flex items-center gap-0.5"
            >
              <span>Upload</span>
              <ArrowRight className="w-3 h-3" />
            </button>
          </div>
        </div>

        {/* Memories List */}
        <div className="flex-1 overflow-y-auto divide-y divide-card-border/60">
          {filteredMemories.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate">
              {memories.length === 0
                ? 'No memories yet. Add a fact you want CLNCH to remember.'
                : 'No memory items match your filter.'}
            </div>
          ) : (
            filteredMemories.map((mem) => {
              const isSelected = selectedMemory?.id === mem.id;
              const dateStr = new Date(mem.createdAt).toLocaleDateString([], {
                month: 'short',
                day: 'numeric',
              });
              return (
                <div
                  key={mem.id}
                  onClick={() => {
                    setSelectedMemoryId(mem.id);
                    setEditingContent(null);
                  }}
                  className={`p-3.5 cursor-pointer transition-colors flex flex-col gap-1 text-left ${
                    isSelected
                      ? 'bg-burnt-orange/8 border-l-2 border-burnt-orange'
                      : 'hover:bg-cream-fill'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-charcoal truncate">
                      {mem.title}
                    </span>
                    <span className="text-[10px] text-slate/60 flex-shrink-0">{dateStr}</span>
                  </div>
                  <p className="text-[11px] text-slate line-clamp-2 leading-relaxed">
                    {mem.content}
                  </p>
                  <div className="flex items-center gap-2 mt-1 text-[10px] text-slate/70">
                    <span className="capitalize">{mem.category.replace('_', ' ')}</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize">{mem.sourceType.replace('_', ' ')}</span>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* ── PANEL 3: Main Workspace (Selected Memory Item) ── */}
      <div className="flex-1 flex flex-col h-full bg-cream overflow-hidden">
        {selectedMemory ? (
          <div className="flex-1 flex flex-col overflow-y-auto p-8 max-w-3xl">
            {/* Header / Actions bar */}
            <div className="flex items-start justify-between gap-4 mb-6 pb-4 border-b border-card-border">
              <div>
                <div className="flex items-center gap-2 mb-1.5">
                  <ShieldCheck className="w-4 h-4 text-burnt-orange" />
                  <span className="text-xs font-semibold text-slate uppercase tracking-wider">
                    {selectedMemory.sourceType.replace('_', ' ')}
                  </span>
                  {selectedMemory.archived && (
                    <span className="text-[10px] bg-slate/10 text-slate px-2 py-0.5 rounded-full font-medium">
                      Archived
                    </span>
                  )}
                </div>
                <h2 className="text-xl font-bold text-charcoal">{selectedMemory.title}</h2>
              </div>

              {/* Utility actions */}
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => toggleArchiveMemory(selectedMemory.id)}
                  title={selectedMemory.archived ? 'Unarchive' : 'Archive'}
                  className="p-2 rounded-lg text-slate hover:text-charcoal hover:bg-card-white border border-transparent hover:border-card-border transition-colors"
                >
                  <Archive className="w-4 h-4" />
                </button>
                <button
                  onClick={() => deleteMemory(selectedMemory.id)}
                  title="Delete memory"
                  className="p-2 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Content card */}
            <div className="bg-card-white rounded-2xl border border-card-border p-6 shadow-xs mb-6">
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-xs font-bold text-slate uppercase tracking-wider">
                  Stored Content & Context
                </h3>
                {editingContent === null ? (
                  <button
                    onClick={() => setEditingContent(selectedMemory.content)}
                    className="flex items-center gap-1 text-xs text-burnt-orange hover:underline font-medium"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>Edit Content</span>
                  </button>
                ) : (
                  <button
                    onClick={handleSaveEdit}
                    className="flex items-center gap-1 text-xs text-green-600 hover:underline font-medium"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Save Changes</span>
                  </button>
                )}
              </div>

              {editingContent !== null ? (
                <textarea
                  value={editingContent}
                  onChange={(e) => setEditingContent(e.target.value)}
                  rows={6}
                  className="w-full bg-cream border border-card-border rounded-xl p-3 text-sm text-charcoal leading-relaxed focus:outline-none focus:ring-1 focus:ring-burnt-orange resize-none"
                />
              ) : (
                <div className="text-sm text-charcoal leading-relaxed whitespace-pre-wrap">
                  {selectedMemory.content}
                </div>
              )}
            </div>

            {/* Provenance & Connections */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Origin metadata */}
              <div className="bg-card-white rounded-2xl border border-card-border p-5 shadow-xs">
                <h4 className="text-xs font-bold text-slate uppercase tracking-wider mb-3">
                  Provenance & Source
                </h4>
                <div className="space-y-2 text-xs text-charcoal">
                  <div className="flex justify-between">
                    <span className="text-slate">Source Name:</span>
                    <span className="font-medium">{selectedMemory.sourceName || 'Direct Input'}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate">Category:</span>
                    <span className="font-medium capitalize">{selectedMemory.category.replace('_', ' ')}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate">Saved On:</span>
                    <span className="font-medium">
                      {new Date(selectedMemory.createdAt).toLocaleDateString()}
                    </span>
                  </div>
                  {selectedMemory.sourceUrl && (
                    <div className="pt-2 border-t border-card-border flex items-center justify-between">
                      <span className="text-slate">Origin Link:</span>
                      <a
                        href={selectedMemory.sourceUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-burnt-orange hover:underline flex items-center gap-1 font-medium truncate max-w-[180px]"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open Source</span>
                      </a>
                    </div>
                  )}
                </div>
              </div>

              {/* Connected Contexts */}
              <div className="bg-card-white rounded-2xl border border-card-border p-5 shadow-xs">
                <h4 className="text-xs font-bold text-slate uppercase tracking-wider mb-3">
                  Connected Entities
                </h4>
                {selectedMemory.connections.length === 0 ? (
                  <p className="text-xs text-slate">No associated connections recorded.</p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {selectedMemory.connections.map((conn) => (
                      <span
                        key={conn}
                        className="px-2.5 py-1 bg-cream border border-card-border rounded-lg text-xs font-medium text-charcoal"
                      >
                        {conn}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate">
            <Brain className="w-10 h-10 text-slate/40 mb-3" />
            <h3 className="text-sm font-bold text-charcoal mb-1">No memory item selected</h3>
            <p className="text-xs text-slate/80 max-w-sm mb-4">
              Select an item from the middle list or add a verified fact.
            </p>
            <button
              onClick={() => setShowAddModal(true)}
              className="px-4 py-2 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors shadow-xs"
            >
              Add New Memory
            </button>
          </div>
        )}
      </div>

      {/* ── Add Memory Modal ── */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-card-white rounded-2xl border border-card-border p-6 w-full max-w-md shadow-2xl">
            <h3 className="text-base font-bold text-charcoal mb-1">Store Verified Memory</h3>
            <p className="text-xs text-slate mb-4">
              Add explicit facts, goals, or context for CLNCH to remember.
            </p>

            <form onSubmit={handleCreateMemory} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate block mb-1">Title</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Master's Degree Thesis Topic"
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
                  <option value="facts">Verified Fact</option>
                  <option value="career">Career & Skills</option>
                  <option value="credentials">Credentials & Degrees</option>
                  <option value="web_context">Web Context</option>
                  <option value="preferences">User Preferences</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-semibold text-slate block mb-1">Source / Attribution</label>
                <input
                  type="text"
                  value={newSourceName}
                  onChange={(e) => setNewSourceName(e.target.value)}
                  placeholder="e.g. University Transcript / Self-reported"
                  className="w-full bg-cream border border-card-border rounded-xl px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate block mb-1">Content</label>
                <textarea
                  required
                  rows={4}
                  value={newContent}
                  onChange={(e) => setNewContent(e.target.value)}
                  placeholder="Write the exact details or context here..."
                  className="w-full bg-cream border border-card-border rounded-xl p-3 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange resize-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium text-slate hover:bg-cream-fill transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors shadow-xs"
                >
                  Save to Memory
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
