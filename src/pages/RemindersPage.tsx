import { useState, useMemo } from 'react';
import {
  Bell,
  Search,
  Plus,
  Clock,
  CheckCircle2,
  Calendar,
  AlertCircle,
  Repeat,
  Trash2,
  Edit3,
  Check,
  Pause,
  Play,
  MessageCircle,
  Mail,
  Smartphone,
  ChevronRight,
} from 'lucide-react';
import { useMemory, type ReminderItem } from '../context/MemoryContext';

const REMINDER_FILTERS = [
  { id: 'all', label: 'All Reminders' },
  { id: 'pending', label: 'Pending' },
  { id: 'today', label: 'Due Soon' },
  { id: 'recurring', label: 'Recurring' },
  { id: 'completed', label: 'Completed' },
];

export default function RemindersPage() {
  const { reminders, addReminder, updateReminder, deleteReminder, toggleReminderStatus } = useMemory();

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState<string>('all');
  const [selectedReminderId, setSelectedReminderId] = useState<string | null>(
    () => reminders[0]?.id ?? null
  );
  const [showAddModal, setShowAddModal] = useState(false);
  const [isEditing, setIsEditing] = useState(false);

  // Form State
  const [newTitle, setNewTitle] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [newDueDate, setNewDueDate] = useState(new Date().toISOString().split('T')[0]);
  const [newDueTime, setNewDueTime] = useState('12:00');
  const [newPriority, setNewPriority] = useState<ReminderItem['priority']>('medium');
  const [newRecurring, setNewRecurring] = useState<ReminderItem['recurring']>('none');
  const [newChannel, setNewChannel] = useState<ReminderItem['channel']>('whatsapp');
  const [newLinkedTitle, setNewLinkedTitle] = useState('');

  const filteredReminders = useMemo(() => {
    const todayStr = new Date().toISOString().split('T')[0];
    return reminders.filter((r) => {
      let matchesFilter = true;
      if (selectedFilter === 'pending') matchesFilter = r.status === 'pending';
      else if (selectedFilter === 'completed') matchesFilter = r.status === 'completed';
      else if (selectedFilter === 'recurring') matchesFilter = r.recurring !== 'none';
      else if (selectedFilter === 'today') matchesFilter = r.dueDate <= todayStr && r.status === 'pending';

      const matchesSearch =
        searchQuery.trim() === '' ||
        r.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
        (r.description && r.description.toLowerCase().includes(searchQuery.toLowerCase()));

      return matchesFilter && matchesSearch;
    });
  }, [reminders, selectedFilter, searchQuery]);

  const selectedReminder =
    reminders.find((r) => r.id === selectedReminderId) || filteredReminders[0] || null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    addReminder({
      title: newTitle.trim(),
      description: newDescription.trim(),
      dueDate: newDueDate,
      dueTime: newDueTime,
      priority: newPriority,
      recurring: newRecurring,
      channel: newChannel,
      status: 'pending',
      linkedTitle: newLinkedTitle.trim() || undefined,
    });

    setNewTitle('');
    setNewDescription('');
    setShowAddModal(false);
  };

  const getChannelIcon = (channel: ReminderItem['channel']) => {
    switch (channel) {
      case 'whatsapp':
        return <MessageCircle className="w-3.5 h-3.5 text-green-600" />;
      case 'email':
        return <Mail className="w-3.5 h-3.5 text-blue-500" />;
      default:
        return <Smartphone className="w-3.5 h-3.5 text-burnt-orange" />;
    }
  };

  return (
    <div className="flex h-full bg-cream overflow-hidden">
      {/* ── PANEL 2: Middle Section (Reminders List) ── */}
      <div className="w-[360px] flex-shrink-0 bg-card-white border-r border-card-border flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="p-4 border-b border-card-border flex-shrink-0">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <Bell className="w-5 h-5 text-burnt-orange" />
              <h1 className="text-base font-bold text-charcoal">Reminders & Tasks</h1>
            </div>
            <button
              onClick={() => setShowAddModal(true)}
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
              placeholder="Search reminders & milestones..."
              className="w-full bg-cream border border-card-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-charcoal placeholder:text-slate/50 focus:outline-none focus:ring-1 focus:ring-burnt-orange"
            />
          </div>

          {/* Filter Tabs */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5">
            {REMINDER_FILTERS.map((f) => (
              <button
                key={f.id}
                onClick={() => setSelectedFilter(f.id)}
                className={`px-2.5 py-1 rounded-md text-[11px] whitespace-nowrap transition-colors ${
                  selectedFilter === f.id
                    ? 'bg-burnt-orange text-white font-semibold shadow-xs'
                    : 'bg-cream text-slate hover:text-charcoal'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>
        </div>

        {/* List of Reminders */}
        <div className="flex-1 overflow-y-auto divide-y divide-card-border/60">
          {filteredReminders.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate">No reminders found.</div>
          ) : (
            filteredReminders.map((rem) => {
              const isSelected = selectedReminder?.id === rem.id;
              const isDone = rem.status === 'completed';

              return (
                <div
                  key={rem.id}
                  onClick={() => setSelectedReminderId(rem.id)}
                  className={`p-3.5 cursor-pointer text-left transition-colors flex items-start gap-3 ${
                    isSelected
                      ? 'bg-burnt-orange/8 border-l-2 border-burnt-orange'
                      : 'hover:bg-cream-fill'
                  }`}
                >
                  {/* Status checkbox */}
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleReminderStatus(rem.id);
                    }}
                    className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center transition-colors flex-shrink-0 ${
                      isDone
                        ? 'bg-green-600 border-green-600 text-white'
                        : 'border-card-border hover:border-burnt-orange bg-card-white'
                    }`}
                  >
                    {isDone && <Check className="w-3 h-3 stroke-[3]" />}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1 mb-0.5">
                      <span
                        className={`text-xs font-semibold truncate ${
                          isDone ? 'line-through text-slate/60' : 'text-charcoal'
                        }`}
                      >
                        {rem.title}
                      </span>
                    </div>

                    <div className="flex items-center gap-2 text-[10px] text-slate/70">
                      <span>{rem.dueDate}</span>
                      {rem.dueTime && <span>at {rem.dueTime}</span>}
                      {rem.recurring !== 'none' && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="capitalize flex items-center gap-0.5">
                            <Repeat className="w-2.5 h-2.5" />
                            {rem.recurring}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* ── PANEL 3: Main Workspace (Selected Reminder Details) ── */}
      <div className="flex-1 flex flex-col h-full bg-cream overflow-hidden">
        {selectedReminder ? (
          <div className="flex-1 flex flex-col overflow-y-auto p-8 max-w-3xl">
            {/* Header */}
            <div className="flex items-start justify-between gap-4 mb-6 pb-4 border-b border-card-border">
              <div>
                <div className="flex items-center gap-2 mb-1.5">
                  <span
                    className={`text-[10px] uppercase font-bold tracking-wider px-2 py-0.5 rounded-full ${
                      selectedReminder.priority === 'high'
                        ? 'bg-red-50 text-red-600'
                        : selectedReminder.priority === 'medium'
                        ? 'bg-amber-50 text-amber-600'
                        : 'bg-slate/10 text-slate'
                    }`}
                  >
                    {selectedReminder.priority} Priority
                  </span>
                  <span className="text-xs text-slate">
                    Status: <strong className="capitalize">{selectedReminder.status}</strong>
                  </span>
                </div>
                <h2 className="text-xl font-bold text-charcoal">{selectedReminder.title}</h2>
              </div>

              {/* Actions */}
              <div className="flex items-center gap-1.5">
                <button
                  onClick={() => toggleReminderStatus(selectedReminder.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors shadow-xs ${
                    selectedReminder.status === 'completed'
                      ? 'bg-card-white border border-card-border text-slate hover:text-charcoal'
                      : 'bg-green-600 text-white hover:bg-green-700'
                  }`}
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>
                    {selectedReminder.status === 'completed' ? 'Reopen Task' : 'Mark Complete'}
                  </span>
                </button>
                <button
                  onClick={() => deleteReminder(selectedReminder.id)}
                  title="Delete reminder"
                  className="p-2 rounded-lg text-red-500 hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Content card */}
            <div className="bg-card-white rounded-2xl border border-card-border p-6 shadow-xs mb-6 space-y-4">
              <div>
                <h3 className="text-xs font-bold text-slate uppercase tracking-wider mb-2">
                  Description & Context
                </h3>
                <p className="text-sm text-charcoal leading-relaxed whitespace-pre-wrap">
                  {selectedReminder.description || 'No additional instructions recorded.'}
                </p>
              </div>

              {selectedReminder.linkedTitle && (
                <div className="pt-4 border-t border-card-border">
                  <span className="text-xs text-slate block mb-1 font-medium">Associated Opportunity / Target:</span>
                  <span className="text-xs font-bold text-burnt-orange">
                    {selectedReminder.linkedTitle}
                  </span>
                </div>
              )}
            </div>

            {/* Notification Schedule Card */}
            <div className="bg-card-white rounded-2xl border border-card-border p-6 shadow-xs space-y-4">
              <h3 className="text-xs font-bold text-slate uppercase tracking-wider">
                Schedule & Notification Channels
              </h3>

              <div className="grid grid-cols-2 gap-4 text-xs">
                <div className="p-3 bg-cream rounded-xl">
                  <span className="text-slate block mb-1">Due Date & Time</span>
                  <span className="font-semibold text-charcoal text-sm">
                    {selectedReminder.dueDate} {selectedReminder.dueTime ? `@ ${selectedReminder.dueTime}` : ''}
                  </span>
                </div>

                <div className="p-3 bg-cream rounded-xl">
                  <span className="text-slate block mb-1">Recurrence</span>
                  <span className="font-semibold text-charcoal text-sm capitalize">
                    {selectedReminder.recurring}
                  </span>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-between text-xs">
                <div className="flex items-center gap-2">
                  {getChannelIcon(selectedReminder.channel)}
                  <span className="text-slate">Primary Delivery Channel:</span>
                  <span className="font-bold text-charcoal capitalize">{selectedReminder.channel}</span>
                </div>
                <span className="text-[11px] text-slate/70">Runs on scheduled interval</span>
              </div>
            </div>
          </div>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center text-slate">
            <Bell className="w-10 h-10 text-slate/40 mb-3" />
            <h3 className="text-sm font-bold text-charcoal mb-1">No reminder selected</h3>
            <p className="text-xs text-slate/80 max-w-sm mb-4">
              Create a milestone, deadline alert, or recurring check-in.
            </p>
            <button
              onClick={() => setShowAddModal(true)}
              className="px-4 py-2 bg-burnt-orange text-white rounded-xl text-xs font-semibold hover:bg-burnt-orange/90 transition-colors shadow-xs"
            >
              Add New Reminder
            </button>
          </div>
        )}
      </div>

      {/* ── Add Reminder Modal ── */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-card-white rounded-2xl border border-card-border p-6 w-full max-w-md shadow-2xl">
            <h3 className="text-base font-bold text-charcoal mb-1">Create Reminder</h3>
            <p className="text-xs text-slate mb-4">
              Schedule application deadlines or scheduled check-in alerts.
            </p>

            <form onSubmit={handleCreate} className="space-y-3.5">
              <div>
                <label className="text-xs font-semibold text-slate block mb-1">Reminder Title</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="e.g. Submit Rhodes Reference Letters"
                  className="w-full bg-cream border border-card-border rounded-xl px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                />
              </div>

              <div>
                <label className="text-xs font-semibold text-slate block mb-1">Description</label>
                <textarea
                  rows={3}
                  value={newDescription}
                  onChange={(e) => setNewDescription(e.target.value)}
                  placeholder="What needs to be finished before this cutoff?"
                  className="w-full bg-cream border border-card-border rounded-xl p-3 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange resize-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-semibold text-slate block mb-1">Due Date</label>
                  <input
                    type="date"
                    required
                    value={newDueDate}
                    onChange={(e) => setNewDueDate(e.target.value)}
                    className="w-full bg-cream border border-card-border rounded-xl px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-slate block mb-1">Due Time</label>
                  <input
                    type="time"
                    value={newDueTime}
                    onChange={(e) => setNewDueTime(e.target.value)}
                    className="w-full bg-cream border border-card-border rounded-xl px-3 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="text-xs font-semibold text-slate block mb-1">Priority</label>
                  <select
                    value={newPriority}
                    onChange={(e) => setNewPriority(e.target.value as any)}
                    className="w-full bg-cream border border-card-border rounded-xl px-2 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                  >
                    <option value="low">Low</option>
                    <option value="medium">Medium</option>
                    <option value="high">High</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate block mb-1">Recurrence</label>
                  <select
                    value={newRecurring}
                    onChange={(e) => setNewRecurring(e.target.value as any)}
                    className="w-full bg-cream border border-card-border rounded-xl px-2 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                  >
                    <option value="none">One-off</option>
                    <option value="daily">Daily</option>
                    <option value="weekly">Weekly</option>
                    <option value="monthly">Monthly</option>
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold text-slate block mb-1">Channel</label>
                  <select
                    value={newChannel}
                    onChange={(e) => setNewChannel(e.target.value as any)}
                    className="w-full bg-cream border border-card-border rounded-xl px-2 py-2 text-xs text-charcoal focus:outline-none focus:ring-1 focus:ring-burnt-orange"
                  >
                    <option value="whatsapp">WhatsApp</option>
                    <option value="email">Email</option>
                    <option value="in_app">In-App</option>
                  </select>
                </div>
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
                  Save Reminder
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
