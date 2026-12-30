import React, { useMemo, useState } from 'react';
import {
  Activity,
  BedDouble,
  Bell,
  Building2,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  HeartHandshake,
  Lock,
  Plus,
  RotateCcw,
  Stethoscope,
  User,
} from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import {
  maskAlertStudentName,
  type InfirmaryAlertItem,
} from '../utils/alertsLogic';
import type { WardenDispatchRecord } from '../utils/nurseLogic';

export type AlertFilterTab = 'all' | 'ongoing' | 'menstrual';

interface AlertsCenterModalProps {
  open: boolean;
  onClose: () => void;
  alerts: InfirmaryAlertItem[];
  acknowledgedIds: Set<string>;
  onToggleAcknowledge: (alertId: string) => void;
  onClearAcknowledged: () => void;
  onOpenStudentProfile: (studentId: string) => void;
  onMarkBedRestReturned: (visitId: string) => void;
  onAdmitDispatch: (dispatch: WardenDispatchRecord) => void;
  onCancelDispatch: (dispatchId: string) => void;
  dispatches: WardenDispatchRecord[];
  onOpenOpdTab: () => void;
  onOpenDoctorTab: () => void;
  onOpenMenstrualTab: () => void;
}

function getKindIcon(alert: InfirmaryAlertItem) {
  switch (alert.kind) {
    case 'pass':
      return <Bell className="w-4 h-4 text-[#14593C]" />;
    case 'resting':
      return <BedDouble className="w-4 h-4 text-[#2E8B63]" />;
    case 'opd_followup':
      return <Building2 className="w-4 h-4 text-slate-600" />;
    case 'doctor_followup':
      return <Stethoscope className="w-4 h-4 text-slate-600" />;
    case 'health_concern':
      return <Activity className="w-4 h-4 text-slate-600" />;
    case 'menstrual_irregular':
    case 'menstrual_ongoing':
    case 'menstrual_overdue':
    case 'menstrual_upcoming':
      return <HeartHandshake className="w-4 h-4 text-rose-600" />;
  }
}

function getCardStyles(alert: InfirmaryAlertItem, isAcknowledged: boolean): string {
  if (isAcknowledged) {
    return 'border-slate-200/70 bg-[#F8FAFB] opacity-75';
  }
  if (alert.category === 'menstrual') {
    return alert.severity === 'high'
      ? 'border-rose-200/80 bg-rose-50/40'
      : alert.severity === 'medium'
        ? 'border-rose-200/60 bg-rose-50/20'
        : 'border-slate-200/80 bg-white';
  }
  if (alert.severity === 'high') {
    return 'border-[#B0DEC5]/80 bg-[#ECF8F1]/45';
  }
  return 'border-slate-200/80 bg-white';
}

function getTitleToneClass(alert: InfirmaryAlertItem, isAcknowledged: boolean): string {
  if (isAcknowledged) return 'text-slate-500';
  if (alert.category === 'menstrual') {
    return alert.severity === 'high' ? 'text-rose-800' : 'text-rose-700';
  }
  if (alert.severity === 'high') return 'text-[#14593C]';
  if (alert.kind === 'health_concern') return 'text-slate-800';
  return 'text-slate-700';
}

export const AlertsCenterModal: React.FC<AlertsCenterModalProps> = ({
  open,
  onClose,
  alerts,
  acknowledgedIds,
  onToggleAcknowledge,
  onClearAcknowledged,
  onOpenStudentProfile,
  onMarkBedRestReturned,
  onAdmitDispatch,
  onCancelDispatch,
  dispatches,
  onOpenOpdTab,
  onOpenDoctorTab,
  onOpenMenstrualTab,
}) => {
  const [tab, setTab] = useState<AlertFilterTab>('all');
  const [discreetMask, setDiscreetMask] = useState(false);
  const [showAcknowledged, setShowAcknowledged] = useState(false);

  const dispatchById = useMemo(
    () => new Map(dispatches.map((d) => [d.dispatch_id, d])),
    [dispatches]
  );

  const activeAlerts = useMemo(
    () => alerts.filter((a) => !a.canAcknowledge || !acknowledgedIds.has(a.id)),
    [alerts, acknowledgedIds]
  );

  const acknowledgedCount = useMemo(
    () => alerts.filter((a) => a.canAcknowledge && acknowledgedIds.has(a.id)).length,
    [alerts, acknowledgedIds]
  );

  const activeOngoingCount = useMemo(
    () => activeAlerts.filter((a) => a.category === 'ongoing').length,
    [activeAlerts]
  );
  const activeMenstrualCount = useMemo(
    () => activeAlerts.filter((a) => a.category === 'menstrual').length,
    [activeAlerts]
  );

  const visibleAlerts = useMemo(() => {
    const source = showAcknowledged ? alerts : activeAlerts;
    if (tab === 'ongoing') return source.filter((a) => a.category === 'ongoing');
    if (tab === 'menstrual') return source.filter((a) => a.category === 'menstrual');
    return source;
  }, [alerts, activeAlerts, showAcknowledged, tab]);

  const hasVisibleMenstrual =
    tab === 'menstrual' || visibleAlerts.some((a) => a.category === 'menstrual');

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Alerts & Reminders"
      titleId="alerts-center-title"
      subtitle="Live infirmary concerns, follow-ups, and confidential cycle reminders"
      icon={
        <Bell
          className={`w-4 h-4 ${activeAlerts.length > 0 ? 'text-[#2E8B63]' : 'text-slate-500'}`}
        />
      }
      maxWidthClass="max-w-xl"
      footer={
        <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
          <div className="flex items-center gap-3">
            <span className="tabular-nums">
              {activeAlerts.length} active alert{activeAlerts.length === 1 ? '' : 's'}
            </span>
            {acknowledgedCount > 0 && (
              <button
                type="button"
                onClick={() => setShowAcknowledged((v) => !v)}
                className="font-medium text-zinc-700 hover:text-zinc-950 underline underline-offset-2 cursor-pointer"
              >
                {showAcknowledged
                  ? 'Hide acknowledged'
                  : `Show acknowledged (${acknowledgedCount})`}
              </button>
            )}
            {showAcknowledged && acknowledgedCount > 0 && (
              <button
                type="button"
                onClick={onClearAcknowledged}
                className="font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
              >
                Restore all
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="h-10 sm:h-8 px-4 sm:px-3.5 font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-100 rounded-xl transition-colors cursor-pointer"
          >
            Close
          </button>
        </div>
      }
    >
      <div className="space-y-3.5">
        {/* Segmented Category Tabs + Discreet Mask Toggle */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div
            role="tablist"
            aria-label="Alert categories"
            className="inline-flex items-center gap-1 p-1 bg-[#EEF2F5] rounded-xl w-full sm:w-auto"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'all'}
              onClick={() => setTab('all')}
              className={`flex-1 sm:flex-none px-3 py-1.5 text-xs rounded-lg transition-all whitespace-nowrap cursor-pointer tabular-nums ${
                tab === 'all'
                  ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                  : 'text-zinc-600 font-medium hover:text-zinc-950'
              }`}
            >
              All ({activeAlerts.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'ongoing'}
              onClick={() => setTab('ongoing')}
              className={`flex-1 sm:flex-none px-3 py-1.5 text-xs rounded-lg transition-all whitespace-nowrap cursor-pointer tabular-nums ${
                tab === 'ongoing'
                  ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                  : 'text-zinc-600 font-medium hover:text-zinc-950'
              }`}
            >
              Ongoing ({activeOngoingCount})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'menstrual'}
              onClick={() => setTab('menstrual')}
              className={`flex-1 sm:flex-none px-3 py-1.5 text-xs rounded-lg transition-all whitespace-nowrap cursor-pointer tabular-nums ${
                tab === 'menstrual'
                  ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                  : 'text-zinc-600 font-medium hover:text-zinc-950'
              }`}
            >
              Menstrual ({activeMenstrualCount})
            </button>
          </div>

          {hasVisibleMenstrual && (
            <button
              type="button"
              onClick={() => setDiscreetMask((v) => !v)}
              className={`self-start sm:self-center h-10 sm:h-8 px-3 sm:px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                discreetMask
                  ? 'bg-zinc-900 text-white border-zinc-900'
                  : 'bg-white text-zinc-700 border-zinc-200/90 hover:bg-zinc-50'
              }`}
            >
              {discreetMask ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
              <span>{discreetMask ? 'Reveal Names' : 'Discreet Mask'}</span>
            </button>
          )}
        </div>

        {/* Privacy caption when viewing menstrual reminders */}
        {tab === 'menstrual' && (
          <div className="px-3.5 py-2.5 rounded-xl bg-zinc-50 border border-zinc-200/80 flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-600">
            <span className="inline-flex items-center gap-1.5 min-w-0">
              <Lock className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              <span className="leading-snug">
                Confidential — visible to Nurse &amp; Admin only.
              </span>
            </span>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenMenstrualTab();
              }}
              className="font-semibold text-zinc-900 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Open Menstrual Log
            </button>
          </div>
        )}

        {/* Alert List */}
        {visibleAlerts.length === 0 ? (
          <div className="py-10 text-center text-zinc-500 flex flex-col items-center">
            <div className="w-10 h-10 rounded-full bg-[#ECF8F1] border border-[#B0DEC5]/80 flex items-center justify-center mb-2.5">
              <CheckCircle2 className="w-5 h-5 text-[#2E8B63]" />
            </div>
            <p className="text-xs font-semibold text-zinc-800">
              {tab === 'menstrual'
                ? 'No menstrual cycle reminders right now'
                : tab === 'ongoing'
                  ? 'No active concerns or follow-ups waiting'
                  : 'All clear — no active alerts'}
            </p>
            <p className="text-xs text-zinc-500 mt-1 max-w-xs leading-relaxed">
              {tab === 'menstrual'
                ? 'Flagged irregular entries, open cycles, and upcoming estimated cycles appear here automatically.'
                : 'Students resting in bed, overdue OPD referrals, active health concerns, and cycle reminders appear here.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5 max-h-[55dvh] overflow-y-auto pr-0.5">
            {visibleAlerts.map((alert) => {
              const isAck = alert.canAcknowledge && acknowledgedIds.has(alert.id);
              const isMenstrual = alert.category === 'menstrual';
              const displayName =
                isMenstrual && discreetMask
                  ? maskAlertStudentName(alert.studentName)
                  : alert.studentName;
              const dispatch = alert.dispatchId ? dispatchById.get(alert.dispatchId) : undefined;

              return (
                <div
                  key={alert.id}
                  data-testid={`alert-row-${alert.kind}`}
                  className={`p-3.5 rounded-[16px] border transition-colors ${getCardStyles(alert, isAck)}`}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 mt-0.5 ${
                        isAck
                          ? 'bg-[#F2F5F7] border-slate-200/80'
                          : isMenstrual
                            ? 'bg-rose-50/80 border-rose-200/75'
                            : alert.severity === 'high'
                              ? 'bg-[#E4F5EC] border-[#B0DEC5]'
                              : 'bg-[#F4F7F9] border-slate-200/70'
                      }`}
                    >
                      {getKindIcon(alert)}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                            <span className="text-sm font-semibold text-zinc-950 truncate">
                              {displayName}
                            </span>
                            <span className="text-xs text-zinc-500 tabular-nums">
                              {alert.section} · #{isMenstrual && discreetMask ? '••' : alert.rollNumber}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs mt-0.5">
                            <span className={`font-semibold ${getTitleToneClass(alert, isAck)}`}>
                              {alert.title}
                            </span>
                            {alert.dateLabel && (
                              <span className="text-zinc-500 tabular-nums">
                                · {alert.dateLabel}
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <p className="text-xs text-zinc-600 mt-1 leading-relaxed">
                        {isMenstrual && discreetMask ? (
                          <span className="italic text-zinc-500">
                            Details hidden while Discreet Mask is active
                          </span>
                        ) : (
                          alert.detail
                        )}
                      </p>

                      {/* Action Row */}
                      <div className="flex flex-wrap items-center gap-1.5 mt-2.5">
                        {alert.kind === 'pass' && dispatch ? (
                          <>
                            <button
                              type="button"
                              onClick={() => onAdmitDispatch(dispatch)}
                              className="h-9 sm:h-7 px-3 sm:px-2.5 bg-[#E4F5EC] hover:bg-[#D2EEDF] border border-[#B0DEC5] text-[#14593C] hover:text-[#0F462F] text-xs font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Plus className="w-3 h-3" />
                              Admit &amp; Log Visit
                            </button>
                            <button
                              type="button"
                              onClick={() => onCancelDispatch(dispatch.dispatch_id)}
                              className="h-9 sm:h-7 px-3 sm:px-2.5 text-xs font-medium text-rose-700 hover:bg-rose-50 border border-rose-200/80 rounded-lg cursor-pointer transition-colors"
                            >
                              Dismiss
                            </button>
                          </>
                        ) : alert.kind === 'resting' && alert.visitId ? (
                          <button
                            type="button"
                            onClick={() => onMarkBedRestReturned(alert.visitId!)}
                            className="h-9 sm:h-7 px-3 sm:px-2.5 bg-[#E4F5EC] hover:bg-[#D2EEDF] border border-[#B0DEC5] text-[#14593C] hover:text-[#0F462F] text-xs font-semibold rounded-lg inline-flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Check className="w-3 h-3" />
                            Mark Returned
                          </button>
                        ) : null}

                        {alert.kind === 'opd_followup' && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenOpdTab();
                            }}
                            className="h-9 sm:h-7 px-3 sm:px-2.5 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-lg cursor-pointer"
                          >
                            Open OPD
                          </button>
                        )}

                        {alert.kind === 'doctor_followup' && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenDoctorTab();
                            }}
                            className="h-9 sm:h-7 px-3 sm:px-2.5 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-lg cursor-pointer"
                          >
                            Open Doctor Visits
                          </button>
                        )}

                        {isMenstrual && (
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenMenstrualTab();
                            }}
                            className="h-9 sm:h-7 px-3 sm:px-2.5 text-xs font-medium text-rose-800 bg-white hover:bg-rose-50 border border-rose-200/90 rounded-lg cursor-pointer"
                          >
                            Open Menstrual Log
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenStudentProfile(alert.studentId);
                          }}
                          className="h-9 sm:h-7 px-3 sm:px-2.5 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                        >
                          <User className="w-3 h-3 text-zinc-500" />
                          Profile
                        </button>

                        {alert.canAcknowledge && (
                          <button
                            type="button"
                            onClick={() => onToggleAcknowledge(alert.id)}
                            className="h-9 sm:h-7 px-3 sm:px-2.5 text-xs font-medium text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 ml-auto cursor-pointer"
                          >
                            {isAck ? (
                              <>
                                <RotateCcw className="w-3 h-3" />
                                Restore
                              </>
                            ) : (
                              <>
                                <Check className="w-3 h-3" />
                                Done today
                              </>
                            )}
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ModalDialog>
  );
};
