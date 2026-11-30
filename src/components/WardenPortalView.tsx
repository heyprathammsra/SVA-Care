import React, { useState, useMemo, useDeferredValue, useRef, useEffect } from 'react';
import {
  Search,
  Send,
  Clock,
  HeartPulse,
  Ruler,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  FileText,
  LogOut,
  User,
  ShieldCheck,
  ChevronRight,
  Info,
} from 'lucide-react';
import {
  searchStudents,
  getStudentVisitHistory,
  getStudentMeasurements,
  formatMedicineDisplay,
  formatTimeFromDatetime,
  extractDatePart,
  getAllClassSections,
  formatStudentName,
  type StudentRecord,
  type VisitRecord,
  type MeasurementRecord,
  type HealthProfileRecord,
  type WardenDispatchRecord,
} from '../utils/nurseLogic';
import { type AuthUser } from '../utils/auth';
import { SCHOOL_NAME, SCHOOL_LOGO_URL, SCHOOL_LOGO_FALLBACK_URL } from '../utils/seedData';
import { CustomSelect } from './CustomSelect';
import { SmartAutocompleteInput } from './SmartAutocomplete';
import { FormattedClinicalText } from './FormattedClinicalText';

interface WardenPortalViewProps {
  currentUser: AuthUser;
  students: StudentRecord[];
  availableClasses?: string[];
  visits: VisitRecord[];
  measurements: MeasurementRecord[];
  healthProfiles: HealthProfileRecord[];
  dispatches: WardenDispatchRecord[];
  onDispatchStudent: (student: StudentRecord, reason: string, notes: string) => Promise<void>;
  onCancelDispatch: (dispatchId: string) => Promise<void>;
  onLogout: () => void;
}

const COMMON_REASONS = [
  'Headache / Dizziness',
  'Fever / Chills',
  'Stomach Pain / Vomiting',
  'Physical Injury / Sprain',
  'Cough / Cold / Throat',
  'Eye / Ear Issue',
  'Allergy / Skin Rash',
  'General Weakness / Fatigue',
  'Routine Dressing / Follow-up',
];

export const WardenPortalView: React.FC<WardenPortalViewProps> = ({
  currentUser,
  students,
  availableClasses,
  visits,
  measurements,
  healthProfiles,
  dispatches,
  onDispatchStudent,
  onCancelDispatch,
  onLogout,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [sectionFilter, setSectionFilter] = useState('ALL');
  const [selectedStudent, setSelectedStudent] = useState<StudentRecord | null>(null);
  const [dispatchReason, setDispatchReason] = useState(COMMON_REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [dispatchNotes, setDispatchNotes] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [successToast, setSuccessToast] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'send' | 'active' | 'history'>('send');

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const availableSections = useMemo(
    () => getAllClassSections(students, availableClasses),
    [students, availableClasses]
  );

  const alertStudentIds = useMemo(() => {
    const set = new Set<string>();
    for (const h of healthProfiles) {
      set.add(h.student_id);
    }
    return set;
  }, [healthProfiles]);

  const filteredStudents = useMemo(() => {
    return searchStudents(students, deferredSearchQuery, sectionFilter);
  }, [students, deferredSearchQuery, sectionFilter]);

  // Medical profile data for selected student
  const studentVisits = useMemo(() => {
    if (!selectedStudent) return [];
    return getStudentVisitHistory(visits, selectedStudent.student_id);
  }, [visits, selectedStudent]);

  const studentMeasurements = useMemo(() => {
    if (!selectedStudent) return [];
    return getStudentMeasurements(measurements, selectedStudent.student_id);
  }, [measurements, selectedStudent]);

  const studentHealthAlerts = useMemo(() => {
    if (!selectedStudent) return [];
    return healthProfiles.filter((h) => h.student_id === selectedStudent.student_id);
  }, [healthProfiles, selectedStudent]);

  // Dispatches breakdown
  const activeDispatches = useMemo(() => {
    return dispatches.filter((d) => d.status === 'in_transit');
  }, [dispatches]);

  const pastDispatches = useMemo(() => {
    return dispatches.filter((d) => d.status !== 'in_transit');
  }, [dispatches]);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedStudent) return;

    const finalReason = customReason.trim() ? customReason.trim() : dispatchReason;
    if (!finalReason) return;

    setActionError(null);
    setIsSubmitting(true);
    try {
      await onDispatchStudent(selectedStudent, finalReason, dispatchNotes.trim());
      setSuccessToast(`Sent ${formatStudentName(selectedStudent.full_name) || selectedStudent.full_name} to Infirmary. Nurse has been notified.`);
      setCustomReason('');
      setDispatchNotes('');
      setSelectedStudent(null);
      setSearchQuery('');
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        toastTimerRef.current = null;
        setSuccessToast(null);
      }, 5000);
    } catch (err) {
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not send student pass right now. Please try again.'
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCancelDispatch = async (dispatchId: string) => {
    if (cancellingId === dispatchId) return;
    setActionError(null);
    setCancellingId(dispatchId);
    try {
      await onCancelDispatch(dispatchId);
    } catch (err) {
      setActionError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not cancel this pass right now. Please try again.'
      );
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-950 flex flex-col font-sans selection:bg-zinc-900 selection:text-white">
      {/* Header matching Nurse Desk top bar */}
      <header className="sticky top-0 z-30 chrome-sticky bg-white border-b border-zinc-200/80 px-4 py-2.5 sm:px-8">
        <div className="max-w-6xl mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={SCHOOL_LOGO_URL}
              onError={(e) => {
                const target = e.currentTarget;
                if (target.src !== SCHOOL_LOGO_FALLBACK_URL) {
                  target.src = SCHOOL_LOGO_FALLBACK_URL;
                }
              }}
              alt={SCHOOL_NAME}
              className="h-11 w-auto object-contain select-none shrink-0 sva-logo-crisp"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-xs font-medium text-teal-700">
                  Hostel Warden Portal
                </span>
                <span className="hidden sm:inline text-zinc-300">·</span>
                <span className="hidden sm:inline-flex text-xs text-zinc-500 truncate">
                  {SCHOOL_NAME}
                </span>
              </div>
              <h1 className="text-base sm:text-lg font-semibold font-display text-zinc-950 tracking-tight leading-tight truncate">
                Student Infirmary Pass Desk
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <div className="hidden md:flex flex-col items-end text-right">
              <span className="text-xs font-medium text-zinc-800 flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-teal-700" />
                {currentUser.displayName}
              </span>
              <span className="text-xs text-zinc-400">Verified Staff</span>
            </div>
            <button
              onClick={onLogout}
              className="h-9 flex items-center gap-1.5 px-3 text-xs font-medium text-zinc-700 hover:text-zinc-950 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl transition-colors cursor-pointer"
              title="Log out"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Log Out</span>
            </button>
          </div>
        </div>
      </header>

      {/* Success Toast */}
      {successToast && (
        <div className="banner-enter fixed top-16 right-4 z-50 max-w-md bg-emerald-900 text-white text-xs font-medium px-4 py-3 rounded-xl shadow-lg border border-emerald-700 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
          <span>{successToast}</span>
        </div>
      )}

      {actionError && (
        <div
          role="alert"
          className="banner-enter max-w-6xl mx-auto w-full px-4 sm:px-8 pt-4"
        >
          <div className="px-4 py-3 rounded-xl bg-rose-50 border border-rose-200/80 text-xs font-medium text-rose-800 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              <span>{actionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-xs font-semibold text-rose-700 hover:text-rose-950 shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="max-w-6xl mx-auto w-full px-4 sm:px-8 py-6 flex-1 flex flex-col gap-5">
        {/* Segmented Navigation Tabs */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div role="tablist" aria-label="Warden sections" className="inline-flex items-center gap-1 p-1 bg-zinc-200/60 rounded-xl overflow-x-auto no-scrollbar w-full sm:w-auto">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'send'}
              onClick={() => setActiveTab('send')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer ${
                activeTab === 'send'
                  ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              Send Student to Infirmary
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'active'}
              onClick={() => setActiveTab('active')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all duration-150 flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                activeTab === 'active'
                  ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              <span>Students on the Way</span>
              {activeDispatches.length > 0 && (
                <span className="text-xs font-semibold tabular-nums text-amber-700">
                  ({activeDispatches.length})
                </span>
              )}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === 'history'}
              onClick={() => setActiveTab('history')}
              className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              Recent Pass Log
            </button>
          </div>

          <div className="text-xs text-zinc-500 tabular-nums hidden sm:block">
            {students.length} students enrolled
          </div>
        </div>

        <div key={activeTab} className="panel-enter">
        {/* TAB 1: SEND STUDENT TO INFIRMARY */}
        {activeTab === 'send' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Student Selector (5 cols) */}
            <div className="lg:col-span-5 bg-white border border-zinc-200/80 rounded-2xl p-5 flex flex-col gap-4">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 font-display flex items-center gap-2">
                  <User className="w-4 h-4 text-zinc-500" />
                  1. Select Student
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Search by student name, roll number, or class
                </p>
              </div>

              {/* Search Box */}
              <div className="relative">
                <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search name, roll number, or class..."
                  className="w-full h-10 pl-10 pr-4 bg-zinc-50/70 focus:bg-white text-zinc-950 text-sm rounded-xl border border-zinc-200/90 focus:border-zinc-900 outline-none transition-colors placeholder:text-zinc-400"
                />
              </div>

              {/* Class Filter Bar matching Nurse UI */}
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar py-0.5">
                <CustomSelect
                  ariaLabel="Filter by class section"
                  value={sectionFilter}
                  onChange={setSectionFilter}
                  size="sm"
                  menuMinWidth={170}
                  className="shrink-0 min-w-[132px]"
                  options={[
                    { value: 'ALL', label: `All Classes (${students.length})` },
                    ...availableSections.map((sec) => ({ value: sec, label: sec })),
                  ]}
                />

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setSectionFilter('ALL')}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      sectionFilter === 'ALL'
                        ? 'bg-zinc-100 text-zinc-950 font-semibold'
                        : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-50'
                    }`}
                  >
                    All
                  </button>
                  {availableSections.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      onClick={() => setSectionFilter(sec)}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                        sectionFilter === sec
                          ? 'bg-zinc-100 text-zinc-950 font-semibold'
                          : 'text-zinc-500 hover:text-zinc-900 hover:bg-zinc-50'
                      }`}
                    >
                      {sec}
                    </button>
                  ))}
                </div>
              </div>

              {/* Student List */}
              <div className="max-h-[380px] overflow-y-auto smooth-scroll-list pr-1 divide-y divide-zinc-100">
                {filteredStudents.length === 0 ? (
                  <div className="py-8 text-center text-xs text-zinc-400">
                    No matching students found
                  </div>
                ) : (
                  filteredStudents.map((s) => {
                    const isSelected = selectedStudent?.student_id === s.student_id;
                    const hasAlerts = alertStudentIds.has(s.student_id);
                    const displayName = formatStudentName(s.full_name) || s.full_name;
                    return (
                      <button
                        key={s.student_id}
                        type="button"
                        onClick={() => setSelectedStudent(s)}
                        className={`list-row-opt w-full text-left p-3 rounded-xl transition-colors flex items-center justify-between cursor-pointer ${
                          isSelected
                            ? 'bg-zinc-100/90 border border-zinc-300/80'
                            : 'hover:bg-zinc-50 border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span className="w-7 text-right tabular-nums text-xs font-medium text-zinc-400 shrink-0">
                            {s.roll_number}
                          </span>
                          <div className="min-w-0">
                            <div className="text-sm font-medium text-zinc-950 flex items-center gap-2 truncate">
                              <span className="truncate">{displayName}</span>
                              {hasAlerts && (
                                <span className="text-xs font-medium text-rose-700 shrink-0">
                                  · Alert
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-zinc-500">{s.section}</div>
                          </div>
                        </div>
                        <ChevronRight
                          className={`w-4 h-4 transition-transform shrink-0 ${
                            isSelected ? 'text-zinc-900 translate-x-0.5' : 'text-zinc-300'
                          }`}
                        />
                      </button>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right Column: Medical Review + Dispatch Form (7 cols) */}
            <div className="lg:col-span-7 flex flex-col gap-5">
              {selectedStudent ? (
                <>
                  {/* Student Dossier Summary */}
                  <div className="bg-white border border-zinc-200/80 rounded-2xl p-5">
                    <div className="flex items-start justify-between border-b border-zinc-100 pb-3.5 gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-medium text-zinc-400">
                          Student Medical Dossier
                        </div>
                        <h3 className="text-base font-semibold text-zinc-950 font-display mt-0.5">
                          {formatStudentName(selectedStudent.full_name) || selectedStudent.full_name}
                        </h3>
                        <div className="text-xs text-zinc-500 tabular-nums mt-0.5">
                          {selectedStudent.section} · Roll {selectedStudent.roll_number}
                        </div>
                      </div>

                      {studentMeasurements.length > 0 && (
                        <div className="text-right shrink-0">
                          <div className="text-xs text-zinc-400">Latest Vitals</div>
                          <div className="text-xs font-semibold tabular-nums text-zinc-800 mt-0.5">
                            {studentMeasurements[0].height_cm} cm · {studentMeasurements[0].weight_kg} kg
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Medical Alerts Banner */}
                    {studentHealthAlerts.length > 0 ? (
                      <div className="mt-3.5 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900">
                        <div className="flex items-center gap-2 text-xs font-semibold text-rose-800">
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                          Health Alert / Known Conditions
                        </div>
                        <ul className="mt-1.5 space-y-1 pl-6 list-disc text-xs text-rose-700">
                          {studentHealthAlerts.map((h) => (
                            <li key={h.health_record_id}>
                              <span className="font-semibold">{h.condition_or_note}</span>
                              <span className="text-xs text-rose-600 ml-1.5">
                                ({h.status} · Recorded {h.date_recorded})
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : (
                      <div className="mt-3.5 p-2.5 rounded-xl bg-zinc-50 border border-zinc-100 text-xs text-zinc-500 flex items-center gap-2">
                        <Info className="w-4 h-4 text-zinc-400 shrink-0" />
                        No chronic conditions or allergies on file for this student.
                      </div>
                    )}

                    {/* Recent Visit History for Warden Review */}
                    <div className="mt-4">
                      <div className="text-xs font-semibold text-zinc-900 flex items-center gap-1.5 mb-2">
                        <Clock className="w-3.5 h-3.5 text-zinc-400" />
                        Recent Infirmary Visits ({studentVisits.length})
                      </div>
                      {studentVisits.length === 0 ? (
                        <p className="text-xs text-zinc-400">No past infirmary visits recorded.</p>
                      ) : (
                        <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                          {studentVisits.slice(0, 3).map((v) => (
                            <div
                              key={v.visit_id}
                              className="p-3 bg-zinc-50/70 border border-zinc-100 rounded-xl text-xs space-y-0.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-medium text-zinc-900">
                                  <FormattedClinicalText text={v.reason} />
                                </span>
                                <span className="text-xs text-zinc-400 tabular-nums shrink-0">
                                  {extractDatePart(v.visit_datetime)} · {formatTimeFromDatetime(v.visit_datetime)}
                                </span>
                              </div>
                              <div className="text-zinc-600 text-xs">
                                Action:{' '}
                                {v.action_taken ? (
                                  <FormattedClinicalText text={v.action_taken} />
                                ) : (
                                  'Treated in nurse room'
                                )}
                              </div>
                              <div className="text-xs text-zinc-500">
                                Medicine: <FormattedClinicalText text={formatMedicineDisplay(v)} />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Dispatch Authorization Form */}
                  <form
                    onSubmit={handleSend}
                    className="bg-white border border-zinc-200/80 rounded-2xl p-5 flex flex-col gap-4"
                  >
                    <div>
                      <h2 className="text-sm font-semibold text-zinc-950 font-display flex items-center gap-2">
                        <Send className="w-4 h-4 text-zinc-500" />
                        2. Send to Nurse Infirmary
                      </h2>
                      <p className="text-xs text-zinc-500 mt-0.5">
                        Nurse will be notified discreetly that the student is on the way with your pass
                      </p>
                    </div>

                    {/* Reason Selector */}
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                        Visit Reason / Chief Complaint
                      </label>
                      <CustomSelect
                        ariaLabel="Visit reason"
                        value={dispatchReason}
                        onChange={setDispatchReason}
                        variant="subtle"
                        className="w-full"
                        options={COMMON_REASONS.map((r) => ({ value: r, label: r }))}
                      />
                    </div>

                    {/* Custom note or specific details */}
                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                        Specific Symptoms or Warden Note (Optional)
                      </label>
                      <SmartAutocompleteInput
                        domain="reason"
                        localSuggestions={COMMON_REASONS}
                        value={customReason}
                        onValueChange={setCustomReason}
                        placeholder="e.g. Has mild fever since 3 PM, vomiting sensation..."
                        className="w-full h-10 px-3.5 bg-zinc-50/70 focus:bg-white text-zinc-950 text-sm rounded-xl border border-zinc-200/90 focus:border-zinc-900 outline-none placeholder:text-zinc-400"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                        Escort / Accompaniment Note (Optional)
                      </label>
                      <SmartAutocompleteInput
                        domain={['escort', 'notes']}
                        value={dispatchNotes}
                        onValueChange={setDispatchNotes}
                        placeholder="e.g. Sent with student monitor Rohan from Hostel Block B"
                        className="w-full h-10 px-3.5 bg-zinc-50/70 focus:bg-white text-zinc-950 text-sm rounded-xl border border-zinc-200/90 focus:border-zinc-900 outline-none placeholder:text-zinc-400"
                      />
                    </div>

                    {/* Dispatch Action Button */}
                    <div className="flex items-center gap-2.5 pt-2">
                      <button
                        type="submit"
                        disabled={isSubmitting}
                        className="flex-1 h-10 px-4 bg-zinc-900 hover:bg-zinc-800 active:scale-[0.99] text-white text-xs sm:text-sm font-semibold rounded-xl transition-colors flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                      >
                        <Send className="w-4 h-4" />
                        <span>
                          {isSubmitting
                            ? 'Sending...'
                            : `Send ${formatStudentName(selectedStudent.full_name) || selectedStudent.full_name} to Infirmary`}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setSelectedStudent(null)}
                        className="h-10 px-4 text-xs font-medium text-zinc-700 hover:text-zinc-950 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl transition-colors cursor-pointer"
                      >
                        Cancel
                      </button>
                    </div>
                  </form>
                </>
              ) : (
                <div className="bg-white border border-zinc-200/80 rounded-2xl p-12 text-center flex flex-col items-center justify-center text-zinc-400">
                  <User className="w-10 h-10 mb-3 text-zinc-300" />
                  <h3 className="text-sm font-semibold text-zinc-800 font-display">No Student Selected</h3>
                  <p className="text-xs text-zinc-500 max-w-xs mt-1">
                    Select a student from the left panel to review their complete medical dossier and issue an infirmary pass.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}

        {/* TAB 2: ACTIVE DISPATCHES IN TRANSIT */}
        {activeTab === 'active' && (
          <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6">
            <div className="flex items-center justify-between mb-4 gap-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 font-display">
                  Students Currently on the Way to Infirmary
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  These passes are live on the Nurse screen. Once the nurse admits the student, status updates to Arrived.
                </p>
              </div>
              <span className="text-xs font-semibold tabular-nums text-amber-700 shrink-0">
                {activeDispatches.length} active {activeDispatches.length === 1 ? 'pass' : 'passes'}
              </span>
            </div>

            {activeDispatches.length === 0 ? (
              <div className="py-12 text-center text-zinc-400">
                <CheckCircle2 className="w-8 h-8 mx-auto mb-2 text-zinc-300" />
                <p className="text-xs">No students currently on the way.</p>
              </div>
            ) : (
              <div className="space-y-3">
                {activeDispatches.map((d) => (
                  <div
                    key={d.dispatch_id}
                    className="p-4 bg-amber-50/40 border border-amber-200/80 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                        <span className="text-sm font-semibold text-zinc-950">
                          {formatStudentName(d.student_name) || d.student_name}
                        </span>
                        <span className="text-zinc-300" aria-hidden="true">·</span>
                        <span className="text-xs tabular-nums text-zinc-500">
                          {d.section} · Roll {d.roll_number}
                        </span>
                        <span className="text-zinc-300" aria-hidden="true">·</span>
                        <span className="text-xs font-semibold text-amber-700">
                          On the way
                        </span>
                      </div>
                      <div className="text-xs text-zinc-700 mt-1">
                        <span className="font-semibold text-zinc-900">Reason:</span> {d.reason}
                      </div>
                      {d.notes && (
                        <div className="text-xs text-zinc-500 mt-0.5">
                          <span className="font-semibold">Note:</span> {d.notes}
                        </div>
                      )}
                      <div className="text-xs text-zinc-400 mt-1 tabular-nums">
                        Sent by {d.dispatched_by} at {new Date(d.dispatched_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={cancellingId === d.dispatch_id}
                        onClick={() => void handleCancelDispatch(d.dispatch_id)}
                        className="h-8 px-3 text-xs font-medium text-rose-700 hover:text-rose-900 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-lg transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {cancellingId === d.dispatch_id ? 'Cancelling...' : 'Cancel Pass'}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: PAST DISPATCH HISTORY */}
        {activeTab === 'history' && (
          <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6">
            <h2 className="text-sm font-semibold text-zinc-950 font-display mb-1">Recent Pass History</h2>
            <p className="text-xs text-zinc-500 mb-4">
              All students who were sent to the infirmary and either arrived or had their passes cancelled.
            </p>

            {pastDispatches.length === 0 ? (
              <div className="py-12 text-center text-zinc-400 text-xs">
                No past pass records logged yet.
              </div>
            ) : (
              <div className="divide-y divide-zinc-100">
                {pastDispatches.map((d) => (
                  <div key={d.dispatch_id} className="py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-zinc-950 flex items-center gap-2 flex-wrap">
                        <span>{formatStudentName(d.student_name) || d.student_name}</span>
                        <span className="text-xs text-zinc-400 tabular-nums font-normal">
                          {d.section} · Roll {d.roll_number}
                        </span>
                      </div>
                      <div className="text-xs text-zinc-600 mt-0.5">{d.reason}</div>
                      <div className="text-xs text-zinc-400 tabular-nums mt-0.5">
                        Sent {new Date(d.dispatched_at).toLocaleDateString()} at{' '}
                        {new Date(d.dispatched_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </div>
                    </div>

                    <div className="shrink-0">
                      {d.status === 'arrived' ? (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          Admitted by Nurse
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-500">
                          <XCircle className="w-3.5 h-3.5 text-zinc-400" />
                          Cancelled
                        </span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
        </div>
      </main>
    </div>
  );
};
