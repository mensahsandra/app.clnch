import { useState } from 'react';
import {
  UserCheck,
  Sparkles,
  Copy,
  Check,
  RefreshCw,
  Edit3,
  ShieldCheck,
  CheckSquare,
  Square,
  FileText,
  User,
  Coffee,
  Heart,
  Save,
} from 'lucide-react';
import { useMemory } from '../context/MemoryContext';

type SummaryType = 'professional' | 'casual' | 'personal';

const SUMMARY_TABS = [
  {
    id: 'professional' as SummaryType,
    label: 'Professional Summary',
    icon: User,
    description: 'Skills, research experience, major projects, and career aspirations.',
  },
  {
    id: 'casual' as SummaryType,
    label: 'Casual Introduction',
    icon: Coffee,
    description: 'A natural, conversational intro suitable for networking and coffee chats.',
  },
  {
    id: 'personal' as SummaryType,
    label: 'Personal Context & Style',
    icon: Heart,
    description: 'Work style, values, asynchronous communication preferences, and focus habits.',
  },
];

export default function AboutYouPage() {
  const { aboutYou, memories, updateAboutYouSummary, regenerateAboutYouSummary } = useMemory();

  const [activeTab, setActiveTab] = useState<SummaryType>('professional');
  const [isEditing, setIsEditing] = useState(false);
  const [editText, setEditText] = useState('');
  const [copied, setCopied] = useState(false);

  const currentSummary = aboutYou[activeTab];

  const handleStartEdit = () => {
    setEditText(currentSummary.text);
    setIsEditing(true);
  };

  const handleSaveEdit = () => {
    updateAboutYouSummary(activeTab, editText.trim());
    setIsEditing(false);
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(currentSummary.text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const toggleFact = (factId: string) => {
    const current = currentSummary.includedFactIds || [];
    const next = current.includes(factId)
      ? current.filter((id) => id !== factId)
      : [...current, factId];
    updateAboutYouSummary(activeTab, currentSummary.text, next);
  };

  return (
    <div className="flex h-full bg-cream overflow-hidden">
      {/* ── PANEL 2: Middle Section (Summary Categories & Fact Selection) ── */}
      <div className="w-[340px] flex-shrink-0 bg-card-white border-r border-card-border flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-card-border flex-shrink-0">
          <div className="flex items-center gap-2 mb-1">
            <UserCheck className="w-5 h-5 text-burnt-orange" />
            <h1 className="text-base font-bold text-charcoal">About You</h1>
          </div>
          <p className="text-xs text-slate">
            Personal context synthesis based only on your verified memory items.
          </p>
        </div>

        {/* Summary Mode Selectors */}
        <div className="p-3 border-b border-card-border space-y-1">
          {SUMMARY_TABS.map((tab) => {
            const isSelected = activeTab === tab.id;
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id);
                  setIsEditing(false);
                }}
                className={`w-full p-3 rounded-xl text-left transition-all flex items-start gap-3 ${
                  isSelected
                    ? 'bg-burnt-orange/10 border border-burnt-orange text-charcoal'
                    : 'hover:bg-cream-fill border border-transparent text-slate'
                }`}
              >
                <div
                  className={`p-2 rounded-lg ${
                    isSelected ? 'bg-burnt-orange text-white' : 'bg-cream text-slate'
                  }`}
                >
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <span className="text-xs font-bold text-charcoal block mb-0.5">
                    {tab.label}
                  </span>
                  <span className="text-[10px] text-slate leading-tight line-clamp-2 block">
                    {tab.description}
                  </span>
                </div>
              </button>
            );
          })}
        </div>

        {/* Source Facts Selection Checklist */}
        <div className="flex-1 overflow-y-auto p-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-xs font-bold text-slate uppercase tracking-wider">
              Included Facts ({currentSummary.includedFactIds.length}/{memories.length})
            </h3>
            <span className="text-[10px] text-slate/70">Verified info</span>
          </div>

          <p className="text-[11px] text-slate mb-3">
            Check the verified facts below to include or exclude them from this summary synthesis:
          </p>

          <div className="space-y-2">
            {memories.map((mem) => {
              const isChecked = currentSummary.includedFactIds.includes(mem.id);
              return (
                <div
                  key={mem.id}
                  onClick={() => toggleFact(mem.id)}
                  className={`p-2.5 rounded-xl border text-left cursor-pointer transition-colors flex items-start gap-2.5 ${
                    isChecked
                      ? 'bg-cream border-burnt-orange/40 text-charcoal'
                      : 'bg-card-white border-card-border text-slate/80 hover:border-slate/40'
                  }`}
                >
                  <button className="mt-0.5 text-burnt-orange flex-shrink-0">
                    {isChecked ? (
                      <CheckSquare className="w-4 h-4" />
                    ) : (
                      <Square className="w-4 h-4 text-slate/40" />
                    )}
                  </button>
                  <div className="min-w-0 flex-1">
                    <span className="text-xs font-semibold text-charcoal block truncate">
                      {mem.title}
                    </span>
                    <span className="text-[10px] text-slate line-clamp-2 leading-relaxed">
                      {mem.content}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* ── PANEL 3: Main Workspace (Summary Editor & Export) ── */}
      <div className="flex-1 flex flex-col h-full bg-cream overflow-hidden">
        {/* Header bar */}
        <div className="h-[56px] px-8 bg-card-white border-b border-card-border flex items-center justify-between flex-shrink-0">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-burnt-orange" />
            <span className="text-xs font-semibold text-slate uppercase tracking-wider">
              {SUMMARY_TABS.find((t) => t.id === activeTab)?.label}
            </span>
            <span aria-hidden="true" className="text-slate/40">·</span>
            <span className="text-xs text-slate/60">
              {currentSummary.lastGenerated
                ? `Updated ${new Date(currentSummary.lastGenerated).toLocaleDateString()}`
                : 'No summary yet'}
            </span>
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
              onClick={() => regenerateAboutYouSummary(activeTab)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-card-border text-xs text-burnt-orange hover:bg-burnt-orange/10 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Regenerate</span>
            </button>

            {isEditing ? (
              <button
                onClick={handleSaveEdit}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-burnt-orange text-white text-xs font-semibold hover:bg-burnt-orange/90 transition-colors shadow-xs"
              >
                <Save className="w-3.5 h-3.5" />
                <span>Save</span>
              </button>
            ) : (
              <button
                onClick={handleStartEdit}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-card-border text-xs text-charcoal hover:border-burnt-orange hover:text-burnt-orange transition-colors"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            )}
          </div>
        </div>

        {/* Main reading / editing canvas */}
        <div className="flex-1 overflow-y-auto p-10 max-w-3xl mx-auto w-full">
          <div className="bg-card-white rounded-2xl border border-card-border p-8 shadow-xs">
            <h2 className="text-lg font-bold text-charcoal mb-4">
              {SUMMARY_TABS.find((t) => t.id === activeTab)?.label}
            </h2>

            {isEditing ? (
              <textarea
                rows={10}
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                className="w-full bg-cream border border-card-border rounded-xl p-4 text-sm text-charcoal leading-relaxed focus:outline-none focus:ring-1 focus:ring-burnt-orange resize-none"
              />
            ) : (
              <p className="text-sm text-charcoal leading-relaxed whitespace-pre-wrap">
                {currentSummary.text || 'No summary yet. Add confirmed memories, then write or regenerate a summary from your own facts.'}
              </p>
            )}

            <div className="mt-8 pt-6 border-t border-card-border flex items-center justify-between text-xs text-slate">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-green-600" />
                <span>Grounding verified against {currentSummary.includedFactIds.length} stored facts.</span>
              </div>
              <span className="text-[11px] text-slate/60">No AI hallucinations allowed</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
