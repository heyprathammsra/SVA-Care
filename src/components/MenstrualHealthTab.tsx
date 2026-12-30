import React, { useMemo, useState } from 'react';
import { matchesFuzzySearch } from '../utils/fuzzySearch';
import {
  Lock,
  Plus,
  Search,
  Pencil,
  Trash2,
  Eye,
  EyeOff,
  AlertCircle,
  CheckCircle2,
  X,
} from 'lucide-react';
import {
  formatStudentName,
  type StudentRecord,
  type MenstrualLogRecord,
  type ItemInventoryRecord,
} from '../utils/nurseLogic';
import { getTodayLocalDateString } from '../utils/seedData';
import { CustomSelect } from './CustomSelect';
import { DateTimePicker } from './DateTimePicker';
import { ModalDialog } from './ModalDialog';
import type { ProgramsActionResult } from './ProgramsWorkspaceView';
import { SmartAutocompleteInput, SmartAutocompleteTextarea } from './SmartAutocomplete';

interface MenstrualHealthTabProps {
  students: StudentRecord[];
  classes: string[];
  menstrualLogs: MenstrualLogRecord[];
  items: ItemInventoryRecord[];
  onUpsertMenstrualLog: (record: Partial<MenstrualLogRecord>) => Promise<ProgramsActionResult>;
  onDeleteMenstrualLog: (menstrualId: string) => Promise<ProgramsActionResult>;
}

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return '—';
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return clean;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

function maskStudentName(name: string): string {
  const parts = name.trim().split(/\s+/);
  return parts
    .map((p) => (p.length <= 1 ? p : `${p[0]}${'•'.repeat(Math.min(5, p.length - 1))}`))
    .join(' ');
}

export const MenstrualHealthTab: React.FC<MenstrualHealthTabProps> = ({
  students,
  classes,
  menstrualLogs,
  items,
  onUpsertMenstrualLog,
  onDeleteMenstrualLog,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedClass, setSelectedClass] = useState('ALL');
  const [onlyIrregular, setOnlyIrregular] = useState(false);
  const [discreetMask, setDiscreetMask] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editingLog, setEditingLog] = useState<MenstrualLogRecord | null>(null);
  const [studentId, setStudentId] = useState('');
  const [pickerQuery, setPickerQuery] = useState('');
  const [pickerClass, setPickerClass] = useState('ALL');
  const [cycleStartDate, setCycleStartDate] = useState(getTodayLocalDateString());
  const [cycleEndDate, setCycleEndDate] = useState('');
  const [flowOrPainNotes, setFlowOrPainNotes] = useState('');
  const [padsIssued, setPadsIssued] = useState('');
  const [linkedItemId, setLinkedItemId] = useState('');
  const [irregularFlag, setIrregularFlag] = useState(false);
  const [privateNotes, setPrivateNotes] = useState('');

  const [deleteTarget, setDeleteTarget] = useState<MenstrualLogRecord | null>(null);

  const studentById = useMemo(
    () => new Map(students.map((s) => [s.student_id, s])),
    [students]
  );

  // Prioritize sanitary / hygiene supplies in the inventory selector
  const sanitaryItems = useMemo(() => {
    const available = items.filter((it) => it.current_stock > 0);
    return [...available].sort((a, b) => {
      const aSan = /pad|sanitary|hygiene|napkin/i.test(`${a.name} ${a.category}`) ? 0 : 1;
      const bSan = /pad|sanitary|hygiene|napkin/i.test(`${b.name} ${b.category}`) ? 0 : 1;
      if (aSan !== bSan) return aSan - bSan;
      return a.name.localeCompare(b.name);
    });
  }, [items]);

  const sortedLogs = useMemo(
    () =>
      [...menstrualLogs].sort((a, b) => {
        const d = (b.cycle_start_date || '').localeCompare(a.cycle_start_date || '');
        if (d !== 0) return d;
        return (b.created_at || '').localeCompare(a.created_at || '');
      }),
    [menstrualLogs]
  );

  const filteredLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return sortedLogs.filter((log) => {
      const stu = studentById.get(log.student_id);
      const sec = log.section || stu?.section || '';
      const name = log.student_name || stu?.full_name || '';
      const roll = log.roll_number || stu?.roll_number || '';
      if (selectedClass !== 'ALL' && sec !== selectedClass) return false;
      if (onlyIrregular && !log.irregular_flag) return false;
      if (!q) return true;
      return matchesFuzzySearch(q, [name, sec, roll, log.flow_or_pain_notes, log.private_notes]);
    });
  }, [sortedLogs, studentById, selectedClass, onlyIrregular, searchQuery]);

  const metrics = useMemo(() => {
    const totalEntries = menstrualLogs.length;
    const irregularCount = menstrualLogs.filter((m) => m.irregular_flag).length;
    const totalPads = menstrualLogs.reduce((sum, m) => sum + (Number(m.pads_issued) || 0), 0);
    return { totalEntries, irregularCount, totalPads };
  }, [menstrualLogs]);

  const openNewModal = () => {
    setFeedback(null);
    setEditingLog(null);
    setStudentId('');
    setPickerQuery('');
    setPickerClass('ALL');
    setCycleStartDate(getTodayLocalDateString());
    setCycleEndDate('');
    setFlowOrPainNotes('');
    setPadsIssued('');
    setLinkedItemId('');
    setIrregularFlag(false);
    setPrivateNotes('');
    setModalOpen(true);
  };

  const openEditModal = (log: MenstrualLogRecord) => {
    setFeedback(null);
    setEditingLog(log);
    setStudentId(log.student_id);
    setCycleStartDate(log.cycle_start_date || getTodayLocalDateString());
    setCycleEndDate(log.cycle_end_date || '');
    setFlowOrPainNotes(log.flow_or_pain_notes || '');
    setPadsIssued(log.pads_issued ? String(log.pads_issued) : '');
    setLinkedItemId(log.item_id || '');
    setIrregularFlag(Boolean(log.irregular_flag));
    setPrivateNotes(log.private_notes || '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!studentId) {
      setFeedback({ type: 'error', text: 'Please select a student.' });
      return;
    }
    if (cycleEndDate.trim() && cycleStartDate && cycleEndDate.trim() < cycleStartDate) {
      setFeedback({ type: 'error', text: 'Cycle end date cannot be before the start date.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const parsedPads = padsIssued.trim() ? parseInt(padsIssued, 10) : 0;
      const res = await onUpsertMenstrualLog({
        menstrual_id: editingLog?.menstrual_id,
        student_id: studentId,
        cycle_start_date: cycleStartDate,
        cycle_end_date: cycleEndDate.trim(),
        flow_or_pain_notes: flowOrPainNotes.trim(),
        pads_issued: Number.isFinite(parsedPads) && parsedPads > 0 ? parsedPads : 0,
        item_id: !editingLog && parsedPads > 0 && linkedItemId ? linkedItemId : undefined,
        irregular_flag: irregularFlag,
        private_notes: privateNotes.trim(),
      });
      setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
      if (res.ok) {
        setModalOpen(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setBusy(true);
    try {
      const res = await onDeleteMenstrualLog(deleteTarget.menstrual_id);
      setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
      if (res.ok) setDeleteTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const selectedStudentObj = useMemo(
    () => students.find((s) => s.student_id === studentId) || null,
    [students, studentId]
  );

  const pickerFiltered = useMemo(() => {
    const q = pickerQuery.trim().toLowerCase();
    return students
      .filter((s) => s.active_status !== 'Inactive')
      .filter((s) => (pickerClass === 'ALL' ? true : s.section === pickerClass))
      .filter((s) => {
        if (!q) return true;
        return matchesFuzzySearch(q, [s.full_name, s.section, s.roll_number]);
      })
      .slice(0, 25);
  }, [students, pickerClass, pickerQuery]);

  return (
    <div className="space-y-4">
      {/* Calm Clinical Privacy Notice */}
      <div className="px-4 py-3 rounded-2xl bg-zinc-50 border border-zinc-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start gap-2.5 min-w-0">
          <Lock className="w-4 h-4 text-zinc-600 shrink-0 mt-0.5" />
          <div className="text-xs text-zinc-700 leading-relaxed">
            <span className="font-semibold text-zinc-950">Restricted to Nurse &amp; Admin only.</span>{' '}
            Excluded from default shared exports.
          </div>
        </div>
        <button
          type="button"
          onClick={() => setDiscreetMask((v) => !v)}
          className={`self-start sm:self-center h-9 sm:h-8 px-3 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
            discreetMask
              ? 'bg-zinc-900 text-white border-zinc-900'
              : 'bg-white text-zinc-700 border-zinc-200/90 hover:bg-zinc-100'
          }`}
        >
          {discreetMask ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
          <span>{discreetMask ? 'Reveal Names' : 'Discreet Mask'}</span>
        </button>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`px-4 py-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-3 ${
            feedback.type === 'success'
              ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
              : 'bg-rose-50/90 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-start gap-2 min-w-0">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-700 shrink-0 mt-0.5" />
            )}
            <span className="leading-snug">{feedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="h-8 px-2 text-xs font-medium text-current opacity-80 hover:opacity-100 rounded-lg cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Unified 3-Column Metric Strip */}
      <div className="grid grid-cols-3 bg-white rounded-2xl border border-zinc-200/80 divide-x divide-zinc-100 overflow-hidden">
        <div className="px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-xs font-medium text-zinc-500 whitespace-nowrap truncate">
            Logged Entries
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight text-zinc-950 font-display tabular-nums leading-none">
            {metrics.totalEntries}
          </div>
        </div>
        <div className="px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-xs font-medium text-zinc-500 whitespace-nowrap truncate">
            Irregular Flagged
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight text-slate-900 font-display tabular-nums leading-none">
            {metrics.irregularCount}
          </div>
        </div>
        <div className="px-4 py-3.5 sm:px-5 sm:py-4">
          <div className="text-xs font-medium text-zinc-500 whitespace-nowrap truncate">
            Pads Issued
          </div>
          <div className="mt-1 text-xl sm:text-2xl font-semibold tracking-tight text-zinc-950 font-display tabular-nums leading-none">
            {metrics.totalPads}
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search menstrual care entries"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student, class, notes..."
              className={`w-full h-10 pl-9 ${searchQuery ? 'pr-9' : 'pr-3'} rounded-xl border border-zinc-200/90 bg-white text-sm text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          <div className="w-36 shrink-0">
            <CustomSelect
              value={selectedClass}
              onChange={setSelectedClass}
              options={[
                { value: 'ALL', label: 'All Classes' },
                ...classes.map((c) => ({ value: c, label: c })),
              ]}
              size="md"
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyIrregular((v) => !v)}
            className={`h-10 px-3 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
              onlyIrregular
                ? 'bg-amber-50 text-amber-900 border-amber-300'
                : 'bg-white text-zinc-700 border-zinc-200/90 hover:bg-zinc-50'
            }`}
          >
            {onlyIrregular ? 'Showing Irregular Only' : 'Filter: Irregular'}
          </button>
        </div>

        <button
          type="button"
          onClick={openNewModal}
          className="h-10 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Log Entry</span>
        </button>
      </div>

      {/* Private Log List */}
      <div className="bg-white rounded-2xl border border-zinc-200/80 overflow-hidden">
        {filteredLogs.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <Lock className="w-8 h-8 text-zinc-300 mx-auto mb-2.5" />
            <p className="text-sm font-medium text-zinc-800">
              {menstrualLogs.length === 0
                ? 'No menstrual care entries logged yet.'
                : 'No entries match your current filter.'}
            </p>
            <p className="text-xs text-zinc-500 mt-1">
              Records logged here remain private to Nurse and Admin accounts and can optionally deduct pads from inventory.
            </p>
            <button
              type="button"
              onClick={openNewModal}
              className="mt-4 h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Log First Entry</span>
            </button>
          </div>
        ) : (
          <div className="divide-y divide-zinc-100">
            {filteredLogs.map((log) => {
              const stu = studentById.get(log.student_id);
              const rawName = log.student_name || stu?.full_name || log.student_id;
              const formattedName = formatStudentName(rawName) || rawName;
              const displayName = discreetMask ? maskStudentName(formattedName) : formattedName;
              const sec = log.section || stu?.section || '—';
              const roll = log.roll_number || stu?.roll_number || '—';

              return (
                <div
                  key={log.menstrual_id}
                  className="px-4 sm:px-5 py-3.5 hover:bg-zinc-50/70 transition-colors flex flex-col sm:flex-row sm:items-start justify-between gap-3"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-sm font-semibold text-zinc-950">
                        {displayName}
                      </span>
                      <span className="text-xs text-zinc-500 tabular-nums">
                        {sec} · Roll {discreetMask ? '••' : roll}
                      </span>
                      {log.irregular_flag && (
                        <span className="text-xs font-semibold text-amber-700">
                          · Irregular Cycle Flagged
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-600">
                      <span className="tabular-nums">
                        Start: {formatShortDate(log.cycle_start_date)}
                      </span>
                      {log.cycle_end_date && (
                        <>
                          <span aria-hidden="true" className="text-zinc-300">·</span>
                          <span className="tabular-nums">
                            End: {formatShortDate(log.cycle_end_date)}
                          </span>
                        </>
                      )}
                      {log.pads_issued && log.pads_issued > 0 ? (
                        <>
                          <span aria-hidden="true" className="text-zinc-300">·</span>
                          <span className="font-medium text-zinc-900 tabular-nums">
                            {log.pads_issued} {log.pads_issued === 1 ? 'pad' : 'pads'} issued
                            {log.item_name ? ` (${log.item_name})` : ''}
                          </span>
                        </>
                      ) : null}
                    </div>

                    {(log.flow_or_pain_notes || log.private_notes) && (
                      <div className="text-xs text-zinc-600 leading-relaxed">
                        {discreetMask ? (
                          <span className="italic text-zinc-500">
                            Clinical notes hidden while Discreet Mask is active
                          </span>
                        ) : (
                          [
                            log.flow_or_pain_notes ? `Flow/Pain: ${log.flow_or_pain_notes}` : '',
                            log.private_notes ? `Notes: ${log.private_notes}` : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-center">
                    <button
                      type="button"
                      onClick={() => openEditModal(log)}
                      className="h-9 sm:h-8 px-3 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-lg inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Edit</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(log)}
                      aria-label="Delete menstrual log entry"
                      className="h-9 w-9 sm:h-8 sm:w-8 text-zinc-500 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 rounded-lg inline-flex items-center justify-center cursor-pointer transition-colors"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Create / Edit Modal */}
      <ModalDialog
        open={modalOpen}
        onClose={() => !busy && setModalOpen(false)}
        title={editingLog ? 'Edit Menstrual Care Entry' : 'Log Menstrual Care Entry'}
        subtitle="Confidential record visible only to School Nurse & Infirmary Administrator."
        maxWidthClass="max-w-lg"
      >
        <form onSubmit={handleSave} className="space-y-4">
          {selectedStudentObj ? (
            <div className="px-3.5 py-2.5 rounded-xl bg-zinc-50 border border-zinc-200/90 flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-semibold text-zinc-950">
                  {formatStudentName(selectedStudentObj.full_name) || selectedStudentObj.full_name}
                </div>
                <div className="text-xs text-zinc-500 tabular-nums">
                  {selectedStudentObj.section} · Roll {selectedStudentObj.roll_number}
                </div>
              </div>
              {!editingLog && (
                <button
                  type="button"
                  onClick={() => setStudentId('')}
                  className="text-xs font-medium text-zinc-700 hover:text-zinc-950 px-2.5 py-1 rounded-lg bg-white border border-zinc-200/90 hover:bg-zinc-50 cursor-pointer"
                >
                  Change
                </button>
              )}
            </div>
          ) : (
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Student *
              </label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 mb-2">
                <div className="relative sm:col-span-2">
                  <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={pickerQuery}
                    onChange={(e) => setPickerQuery(e.target.value)}
                    placeholder="Search student name or roll no..."
                    className="w-full h-9 pl-8.5 pr-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-xs text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900"
                  />
                </div>
                <CustomSelect
                  value={pickerClass}
                  onChange={setPickerClass}
                  variant="subtle"
                  options={[
                    { value: 'ALL', label: 'All Classes' },
                    ...classes.map((c) => ({ value: c, label: c })),
                  ]}
                  size="sm"
                />
              </div>
              <div className="max-h-36 overflow-y-auto rounded-xl border border-zinc-200/90 divide-y divide-zinc-100">
                {pickerFiltered.map((stu) => (
                  <button
                    key={stu.student_id}
                    type="button"
                    onClick={() => setStudentId(stu.student_id)}
                    className="w-full px-3 py-2 text-left hover:bg-zinc-50 text-xs flex items-center justify-between cursor-pointer"
                  >
                    <span className="font-medium text-zinc-950">
                      {formatStudentName(stu.full_name) || stu.full_name}
                    </span>
                    <span className="text-zinc-500 tabular-nums">
                      {stu.section} · Roll {stu.roll_number}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Cycle Start Date *
              </label>
              <DateTimePicker
                mode="date"
                ariaLabel="Cycle Start Date"
                value={cycleStartDate}
                onChange={setCycleStartDate}
                required
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Cycle End Date (Optional)
              </label>
              <DateTimePicker
                mode="date"
                ariaLabel="Cycle End Date"
                value={cycleEndDate}
                onChange={setCycleEndDate}
                clearable
                placeholder="Optional"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-start">
            <div className="sm:col-span-5">
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                Pads Issued
              </label>
              <input
                type="number"
                min="0"
                max="50"
                value={padsIssued}
                onChange={(e) => setPadsIssued(e.target.value)}
                placeholder="0"
                className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-sm tabular-nums text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900"
              />
              <div
                data-testid="menstrual-pad-quick-chips"
                className="flex items-center gap-1.5 mt-1.5"
              >
                {[
                  { label: '1 Pad', value: '1' },
                  { label: '2 Pads', value: '2' },
                  { label: '3 Pads', value: '3' },
                ].map((chip) => {
                  const isSelected = padsIssued.trim() === chip.value;
                  return (
                    <button
                      key={chip.value}
                      type="button"
                      onClick={() => setPadsIssued(chip.value)}
                      className={`h-8 sm:h-7 px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer tabular-nums whitespace-nowrap ${
                        isSelected
                          ? 'bg-zinc-900 text-white border border-zinc-900'
                          : 'bg-zinc-100/90 text-zinc-700 border border-zinc-200/80 hover:bg-zinc-200/70'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            </div>
            {!editingLog && (
              <div className="sm:col-span-7">
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Auto-Deduct From Supplies Inventory (Optional)
                </label>
                <CustomSelect
                  value={linkedItemId}
                  onChange={setLinkedItemId}
                  variant="subtle"
                  options={[
                    { value: '', label: 'Manual entry (no stock deduction)' },
                    ...sanitaryItems.map((it) => ({
                      value: it.item_id,
                      label: `${it.name} (${it.current_stock} ${it.unit})`,
                    })),
                  ]}
                  size="md"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">
              Flow / Cramps / Comfort Notes
            </label>
            <SmartAutocompleteInput
              domain={['notes', 'observation']}
              value={flowOrPainNotes}
              onValueChange={setFlowOrPainNotes}
              placeholder="e.g. Mild cramps, warm water bag provided, rested 30 mins"
              className="w-full h-10 px-3 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-sm text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900"
            />
            <div
              data-testid="menstrual-flow-quick-chips"
              className="flex flex-wrap items-center gap-1.5 mt-2"
            >
              {[
                'Issued sanitary pad · Returned to class',
                'Mild cramps · Hot water bag & 20 mins rest',
                'Dysmenorrhea · Rested & hydrated',
                'Heavy flow · Monitored in infirmary',
              ].map((preset) => {
                const isSelected = flowOrPainNotes.toLowerCase().includes(preset.toLowerCase());
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      setFlowOrPainNotes((prev) => {
                        const clean = prev.trim();
                        if (!clean) return preset;
                        if (clean.toLowerCase().includes(preset.toLowerCase())) return clean;
                        return `${clean}; ${preset}`;
                      });
                    }}
                    className={`h-8 sm:h-7 px-2.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-zinc-900 text-white border border-zinc-900 font-semibold'
                        : 'bg-zinc-100/80 text-zinc-700 border border-zinc-200/80 hover:bg-zinc-200/70 hover:text-zinc-950'
                    }`}
                  >
                    {preset}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-center gap-2.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={irregularFlag}
              onChange={(e) => setIrregularFlag(e.target.checked)}
              className="w-4 h-4 rounded border-zinc-300 text-zinc-900 focus:ring-zinc-900"
            />
            <span className="text-sm text-zinc-800 font-medium">
              Flag irregular cycle or severe pain for nurse follow-up
            </span>
          </label>

          <div>
            <label className="block text-xs font-medium text-zinc-700 mb-1.5">
              Private Clinical Notes
            </label>
            <SmartAutocompleteTextarea
              domain="notes"
              rows={2}
              value={privateNotes}
              onValueChange={setPrivateNotes}
              placeholder="Any discreet observations or follow-up guidance..."
              className="w-full px-3 py-2.5 rounded-xl border border-zinc-200/90 bg-zinc-50/70 text-sm text-zinc-950 focus:bg-white focus:outline-none focus:border-zinc-900 resize-none"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-zinc-100">
            <button
              type="button"
              disabled={busy}
              onClick={() => setModalOpen(false)}
              className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !studentId}
              className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl disabled:opacity-50 cursor-pointer"
            >
              {busy ? 'Saving...' : editingLog ? 'Save Changes' : 'Save Confidential Entry'}
            </button>
          </div>
        </form>
      </ModalDialog>

      {/* Delete Confirmation */}
      <ModalDialog
        open={Boolean(deleteTarget)}
        onClose={() => !busy && setDeleteTarget(null)}
        title="Delete Menstrual Log Entry"
        subtitle="This permanently removes the confidential entry."
        maxWidthClass="max-w-sm"
      >
        <div className="space-y-4">
          <p className="text-sm text-zinc-700">
            Remove the menstrual care entry dated{' '}
            <span className="font-semibold tabular-nums">{deleteTarget?.cycle_start_date}</span>?
          </p>
          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setDeleteTarget(null)}
              className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmDelete}
              className="h-9 px-4 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl disabled:opacity-60 cursor-pointer"
            >
              {busy ? 'Deleting...' : 'Delete Entry'}
            </button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
};
