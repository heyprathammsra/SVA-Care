import React, { useEffect, useRef } from 'react';
import {
  X,
  Plus,
  ArrowUpRight,
  Printer,
  HeartPulse,
  RotateCcw,
  Send,
  Calendar,
} from 'lucide-react';
import {
  extractDatePart,
  formatMedicineDisplay,
  formatStudentName,
  formatTimeFromDatetime,
  getStudentMeasurements,
  getStudentVisitHistory,
  type HealthProfileRecord,
  type MeasurementRecord,
  type StudentRecord,
  type VisitRecord,
} from '../utils/nurseLogic';
import { computeStudentBmiSummary } from '../utils/uiHelpers';
import { FormattedClinicalText } from './FormattedClinicalText';
import { DateBadge } from './DateBadge';

interface StudentQuickDrawerProps {
  student: StudentRecord | null;
  visits: VisitRecord[];
  measurements: MeasurementRecord[];
  healthProfiles: HealthProfileRecord[];
  seenToday: boolean;
  onClose: () => void;
  onStartVisit: (studentId: string, initialReason?: string) => void;
  onOpenFullProfile: (studentId: string) => void;
  onIssuePass?: (studentId: string) => void;
  onPrintSingleVisit: (student: StudentRecord, visit: VisitRecord) => void;
  onPrintStudentHistory: (student: StudentRecord, studentVisits: VisitRecord[]) => void;
}

export const StudentQuickDrawer: React.FC<StudentQuickDrawerProps> = ({
  student,
  visits,
  measurements,
  healthProfiles,
  seenToday,
  onClose,
  onStartVisit,
  onOpenFullProfile,
  onIssuePass,
  onPrintSingleVisit,
  onPrintStudentHistory,
}) => {
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!student) return;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const FOCUSABLE =
      'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === 'Tab') {
        const panel = drawerRef.current;
        if (!panel) return;
        const focusables = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
          (el) => el.offsetParent !== null
        );
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey) {
          if (!active || active === first || !panel.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (!active || active === last || !panel.contains(active)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    const focusTimer = window.setTimeout(() => {
      closeBtnRef.current?.focus();
    }, 30);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      window.clearTimeout(focusTimer);
      const prevEl = previousFocusRef.current;
      if (prevEl && prevEl.isConnected) {
        prevEl.focus();
      }
      previousFocusRef.current = null;
    };
  }, [student, onClose]);

  if (!student) return null;

  const displayName = formatStudentName(student.full_name) || student.full_name;
  const studentVisits = getStudentVisitHistory(visits, student.student_id);
  const studentMeasurements = getStudentMeasurements(measurements, student.student_id);
  const latestMeas = studentMeasurements[0] || null;
  const bmiSummary = latestMeas
    ? computeStudentBmiSummary(latestMeas.height_cm, latestMeas.weight_kg)
    : null;
  const studentConditions = healthProfiles.filter(
    (h) => h.student_id === student.student_id && h.condition_or_note?.trim()
  );
  const activeConditions = studentConditions.filter((h) => h.status !== 'Resolved');

  return (
    <div
      className="no-print fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="student-quick-drawer-title"
      data-testid="student-quick-drawer"
    >
      {/* Calm Dimmed Backdrop */}
      <div
        className="modal-backdrop-enter fixed inset-0 bg-slate-900/20 backdrop-blur-[2px]"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Right Slide-Over Clinical Peek Panel */}
      <aside
        ref={drawerRef}
        className="drawer-enter-right relative z-10 w-full max-w-[460px] h-full bg-white border-l border-slate-200/80 sm:rounded-l-[22px] overflow-hidden shadow-[0_24px_60px_-16px_rgba(15,23,42,0.18)] flex flex-col"
      >
        {/* Sticky Drawer Header */}
        <div className="px-5 py-4 border-b border-zinc-200/80 bg-white flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            <span className="w-10 h-10 rounded-xl bg-zinc-100 text-zinc-800 tabular-nums text-sm font-semibold flex items-center justify-center shrink-0">
              {student.roll_number}
            </span>
            <div className="min-w-0 flex-1">
              <h2
                id="student-quick-drawer-title"
                className="text-base font-semibold text-zinc-950 font-display tracking-tight truncate"
              >
                {displayName}
              </h2>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 mt-0.5 tabular-nums">
                <span>{student.section}</span>
                <span aria-hidden="true" className="text-zinc-300">·</span>
                <span>Roll #{student.roll_number}</span>
                {student.gr_number && (
                  <>
                    <span aria-hidden="true" className="text-zinc-300">·</span>
                    <span>
                      {/^gr\b/i.test(student.gr_number.trim())
                        ? student.gr_number.trim()
                        : `GR ${student.gr_number.trim()}`}
                    </span>
                  </>
                )}
                {seenToday && (
                  <>
                    <span aria-hidden="true" className="text-zinc-300">·</span>
                    <span className="text-zinc-900 font-medium">Seen today</span>
                  </>
                )}
              </div>
            </div>
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={onClose}
            aria-label="Close student quick view"
            className="w-10 h-10 sm:w-8 sm:h-8 rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Immediate Clinical Action Bar */}
        <div className="px-5 py-3 border-b border-zinc-100 bg-zinc-50/60 flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="drawer-record-visit-btn"
            onClick={() => {
              onClose();
              onStartVisit(student.student_id);
            }}
            className="h-9 px-3.5 text-xs font-semibold text-[#14593C] bg-[#E4F5EC] border border-[#B0DEC5] hover:bg-[#D2EEDF] hover:text-[#0F462F] rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.25]" />
            <span>Record Visit</span>
          </button>

          <button
            type="button"
            data-testid="drawer-full-profile-btn"
            onClick={() => {
              onClose();
              onOpenFullProfile(student.student_id);
            }}
            className="h-9 px-3 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-100 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <span>Full Profile</span>
            <ArrowUpRight className="w-3.5 h-3.5 text-zinc-500" />
          </button>

          {onIssuePass && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onIssuePass(student.student_id);
              }}
              className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-100 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Send className="w-3.5 h-3.5 text-zinc-500" />
              <span>Pass</span>
            </button>
          )}

          {studentVisits.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onPrintStudentHistory(student, studentVisits);
              }}
              aria-label={`Print visit history for ${displayName}`}
              title="Print full visit history"
              className="h-9 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 bg-white hover:bg-zinc-100 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer ml-auto"
            >
              <Printer className="w-3.5 h-3.5 text-zinc-500" />
              <span className="hidden sm:inline">Print</span>
            </button>
          )}
        </div>

        {/* Scrollable Clinical Snapshot Body */}
        <div className="flex-1 overflow-y-auto enterprise-scroll px-5 py-5 space-y-6">
          {/* 1. Allergies & Medical Conditions (Patient Safety First) */}
          <section className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-zinc-900">
                Medical Notes &amp; Allergies
              </h3>
              {activeConditions.length > 0 && (
                <span className="text-xs font-medium text-rose-700 tabular-nums">
                  {activeConditions.length} active
                </span>
              )}
            </div>

            {activeConditions.length === 0 ? (
              <p className="text-xs text-slate-500 italic leading-relaxed">
                No condition / no allergy
              </p>
            ) : (
              <div className="space-y-2">
                {activeConditions.map((cond) => (
                  <div
                    key={cond.health_record_id}
                    className="p-3.5 rounded-[16px] bg-rose-50/55 border border-rose-200/75 text-xs text-rose-950 flex items-start gap-2.5"
                  >
                    <HeartPulse className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="font-medium leading-snug">{cond.condition_or_note}</p>
                      <p className="text-xs text-rose-800/80 tabular-nums">
                        {cond.status} · Reviewed {cond.last_reviewed}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* 2. Latest Vitals & BMI Snapshot */}
          <section className="pt-5 border-t border-zinc-100 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-zinc-900">Latest Vitals</h3>
              {latestMeas && (
                <span className="text-xs text-zinc-500 tabular-nums inline-flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  {latestMeas.measurement_date}
                </span>
              )}
            </div>

            {latestMeas ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 rounded-[16px] divide-x divide-slate-200/70 bg-[#F4F7F9] overflow-hidden">
                  <div className="px-3.5 py-3">
                    <div className="text-xs text-slate-500">Height</div>
                    <div className="text-sm font-semibold font-mono text-slate-900 tabular-nums mt-0.5">
                      {latestMeas.height_cm > 0 ? `${latestMeas.height_cm} cm` : '—'}
                    </div>
                  </div>
                  <div className="px-3.5 py-3">
                    <div className="text-xs text-slate-500">Weight</div>
                    <div className="text-sm font-semibold font-mono text-slate-900 tabular-nums mt-0.5">
                      {latestMeas.weight_kg > 0 ? `${latestMeas.weight_kg} kg` : '—'}
                    </div>
                  </div>
                  <div className="px-3.5 py-3">
                    <div className="text-xs text-slate-500">BMI</div>
                    <div className="text-sm font-semibold font-mono text-slate-900 tabular-nums mt-0.5">
                      {bmiSummary ? bmiSummary.bmi : '—'}
                    </div>
                    {bmiSummary && (
                      <div
                        className={`text-xs mt-0.5 ${
                          bmiSummary.tone === 'teal' ? 'text-slate-500' : 'text-rose-700'
                        }`}
                      >
                        {bmiSummary.note}
                      </div>
                    )}
                  </div>
                </div>

                {(latestMeas.temperature ||
                  (typeof latestMeas.hb_g_dl === 'number' && latestMeas.hb_g_dl > 0) ||
                  latestMeas.skin_problem) && (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-zinc-600 tabular-nums">
                    {latestMeas.temperature && <span>Temp {latestMeas.temperature}</span>}
                    {typeof latestMeas.hb_g_dl === 'number' && latestMeas.hb_g_dl > 0 && (
                      <>
                        {latestMeas.temperature && (
                          <span aria-hidden="true" className="text-zinc-300">·</span>
                        )}
                        <span>HB {latestMeas.hb_g_dl} g/dl</span>
                      </>
                    )}
                    {latestMeas.skin_problem && (
                      <>
                        <span aria-hidden="true" className="text-zinc-300">·</span>
                        <span>Skin: {latestMeas.skin_problem}</span>
                      </>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-zinc-500">
                No height, weight, or screening vitals recorded yet.
              </p>
            )}
          </section>

          {/* 3. Recent Infirmary Visits */}
          <section className="pt-5 border-t border-zinc-100 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-zinc-900 tabular-nums">
                Recent Visits ({studentVisits.length})
              </h3>
              {studentVisits.length > 5 && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenFullProfile(student.student_id);
                  }}
                  className="text-xs font-medium text-zinc-600 hover:text-zinc-950 cursor-pointer"
                >
                  View all {studentVisits.length}
                </button>
              )}
            </div>

            {studentVisits.length === 0 ? (
              <div className="py-6 px-4 rounded-xl border border-dashed border-zinc-200 text-center space-y-2">
                <p className="text-xs text-zinc-500">
                  No prior infirmary visits recorded for {displayName}.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onStartVisit(student.student_id);
                  }}
                  className="h-8 px-3 text-xs font-semibold text-zinc-900 bg-zinc-100 hover:bg-zinc-200/80 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Record First Visit</span>
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200/75 rounded-[16px] overflow-hidden">
                {studentVisits.slice(0, 5).map((visit) => (
                  <div
                    key={visit.visit_id}
                    className="p-3.5 bg-white hover:bg-[#F8FAFB] transition-colors flex items-start gap-3"
                  >
                    <DateBadge date={visit.visit_datetime} size="sm" />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-slate-500 font-mono tabular-nums">
                          {formatTimeFromDatetime(visit.visit_datetime)}
                        </span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onStartVisit(student.student_id, visit.reason);
                            }}
                            title="Log a follow-up visit with this complaint"
                            className="h-8 sm:h-7 px-2 text-xs font-medium text-slate-700 hover:text-slate-950 hover:bg-[#EEF2F5] rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-3 h-3" />
                            <span>Follow-Up</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onPrintSingleVisit(student, visit);
                            }}
                            aria-label={`Print visit slip from ${extractDatePart(visit.visit_datetime)}`}
                            className="h-8 sm:h-7 px-2 text-xs font-medium text-slate-500 hover:text-slate-950 hover:bg-[#EEF2F5] rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Printer className="w-3 h-3" />
                            <span>Slip</span>
                          </button>
                        </div>
                      </div>
                      <p className="text-xs font-medium text-slate-900">
                        <FormattedClinicalText text={visit.reason} />
                      </p>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        <FormattedClinicalText text={visit.action_taken} /> ·{' '}
                        <span className="font-medium text-slate-700">
                          <FormattedClinicalText text={formatMedicineDisplay(visit)} />
                        </span>
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </aside>
    </div>
  );
};
