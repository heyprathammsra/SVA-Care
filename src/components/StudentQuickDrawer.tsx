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

  useEffect(() => {
    if (!student) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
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
        className="modal-backdrop-enter fixed inset-0 bg-zinc-950/25 backdrop-blur-[1px]"
        onClick={onClose}
        aria-hidden="true"
      />

      {/* Right Slide-Over Clinical Peek Panel */}
      <aside className="drawer-enter-right relative z-10 w-full max-w-[460px] h-full bg-white border-l border-zinc-200/90 shadow-[0_24px_60px_-16px_rgba(9,9,11,0.18)] flex flex-col">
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
                    <span className="text-teal-700 font-medium">Seen today</span>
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
            className="w-8 h-8 rounded-lg text-zinc-400 hover:text-zinc-900 hover:bg-zinc-100 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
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
            className="h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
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
              <Send className="w-3.5 h-3.5 text-zinc-400" />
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
              <Printer className="w-3.5 h-3.5 text-zinc-400" />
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
                <span className="text-xs font-medium text-amber-800 tabular-nums">
                  {activeConditions.length} active
                </span>
              )}
            </div>

            {activeConditions.length === 0 ? (
              <p className="text-xs text-zinc-500 leading-relaxed">
                No active allergies or chronic medical notes on file.
              </p>
            ) : (
              <div className="space-y-2">
                {activeConditions.map((cond) => (
                  <div
                    key={cond.health_record_id}
                    className="p-3 rounded-xl bg-amber-50/85 border border-amber-200/90 text-xs text-amber-950 flex items-start gap-2.5"
                  >
                    <HeartPulse className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="font-medium leading-snug">{cond.condition_or_note}</p>
                      <p className="text-xs text-amber-800/80 tabular-nums">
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
                <span className="text-xs text-zinc-400 tabular-nums inline-flex items-center gap-1">
                  <Calendar className="w-3 h-3" />
                  {latestMeas.measurement_date}
                </span>
              )}
            </div>

            {latestMeas ? (
              <div className="space-y-2.5">
                <div className="grid grid-cols-3 border border-zinc-200/80 rounded-xl divide-x divide-zinc-100 bg-zinc-50/40 overflow-hidden">
                  <div className="px-3 py-2.5">
                    <div className="text-[11px] text-zinc-500">Height</div>
                    <div className="text-sm font-semibold text-zinc-950 tabular-nums mt-0.5">
                      {latestMeas.height_cm > 0 ? `${latestMeas.height_cm} cm` : '—'}
                    </div>
                  </div>
                  <div className="px-3 py-2.5">
                    <div className="text-[11px] text-zinc-500">Weight</div>
                    <div className="text-sm font-semibold text-zinc-950 tabular-nums mt-0.5">
                      {latestMeas.weight_kg > 0 ? `${latestMeas.weight_kg} kg` : '—'}
                    </div>
                  </div>
                  <div className="px-3 py-2.5">
                    <div className="text-[11px] text-zinc-500">BMI</div>
                    <div className="text-sm font-semibold text-zinc-950 tabular-nums mt-0.5">
                      {bmiSummary ? bmiSummary.bmi : '—'}
                    </div>
                    {bmiSummary && (
                      <div
                        className={`text-[11px] mt-0.5 ${
                          bmiSummary.tone === 'teal' ? 'text-teal-700' : 'text-amber-700'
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
                  className="text-xs font-medium text-teal-700 hover:text-teal-900 cursor-pointer"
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
              <div className="divide-y divide-zinc-100 border border-zinc-200/80 rounded-xl overflow-hidden">
                {studentVisits.slice(0, 5).map((visit) => (
                  <div
                    key={visit.visit_id}
                    className="p-3.5 bg-white hover:bg-zinc-50/70 transition-colors space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs text-zinc-400 tabular-nums">
                        {extractDatePart(visit.visit_datetime)} ·{' '}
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
                          className="h-6 px-2 text-[11px] font-medium text-teal-800 hover:text-teal-950 bg-teal-50/80 hover:bg-teal-100/80 border border-teal-200/80 rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer"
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
                          className="h-6 px-2 text-[11px] font-medium text-zinc-600 hover:text-zinc-950 bg-white hover:bg-zinc-100 border border-zinc-200/80 rounded-md inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Printer className="w-3 h-3" />
                          <span>Slip</span>
                        </button>
                      </div>
                    </div>
                    <p className="text-xs font-medium text-zinc-950">
                      <FormattedClinicalText text={visit.reason} />
                    </p>
                    <p className="text-xs text-zinc-500 leading-relaxed">
                      <FormattedClinicalText text={visit.action_taken} /> ·{' '}
                      <span className="font-medium text-zinc-700">
                        <FormattedClinicalText text={formatMedicineDisplay(visit)} />
                      </span>
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Quiet Keyboard Hint Footer */}
        <div className="px-5 py-2.5 border-t border-zinc-100 bg-zinc-50/60 flex items-center justify-between text-[11px] text-zinc-400 shrink-0">
          <span>Quick clinical snapshot</span>
          <span>
            Press <kbd className="px-1 py-0.5 font-mono text-zinc-500 bg-white border border-zinc-200 rounded">Esc</kbd> to close
          </span>
        </div>
      </aside>
    </div>
  );
};
