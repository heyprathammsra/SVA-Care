import React, { useMemo, useState } from 'react';
import { Plus, Check, X } from 'lucide-react';
import {
  DEFAULT_CLINICAL_VISIT_PRESETS,
  type MedicineStatus,
  type VisitPresetRecord,
} from '../utils/nurseLogic';
import { CustomSelect } from './CustomSelect';
import { SmartAutocompleteInput } from './SmartAutocomplete';

interface QuickVisitPresetsBarProps {
  customPresets: VisitPresetRecord[];
  activeTemplateId: string | null;
  currentDraft: {
    reason: string;
    actionTaken: string;
    observations: string;
    medicineStatus: MedicineStatus;
    medicineName: string;
    dosage: string;
    dosageUnit: string;
    route: string;
  };
  onApplyPreset: (preset: VisitPresetRecord) => void;
  onSaveCustomPresets: (nextPresets: VisitPresetRecord[]) => Promise<void>;
  onClearActivePreset?: () => void;
  idPrefix?: string;
}

export const QuickVisitPresetsBar: React.FC<QuickVisitPresetsBarProps> = ({
  customPresets,
  activeTemplateId,
  currentDraft,
  onApplyPreset,
  onSaveCustomPresets,
  onClearActivePreset,
  idPrefix = 'visit-preset',
}) => {
  const [showAddPreset, setShowAddPreset] = useState(false);
  const [presetLabel, setPresetLabel] = useState('');
  const [presetReason, setPresetReason] = useState('');
  const [presetAction, setPresetAction] = useState('');
  const [presetObservations, setPresetObservations] = useState('');
  const [presetMedStatus, setPresetMedStatus] = useState<'none' | 'given'>('none');
  const [presetMedName, setPresetMedName] = useState('');
  const [presetDosage, setPresetDosage] = useState('');
  const [presetDosageUnit, setPresetDosageUnit] = useState('ml');
  const [presetRoute, setPresetRoute] = useState('Oral');
  const [presetError, setPresetError] = useState('');
  const [isSavingPreset, setIsSavingPreset] = useState(false);

  const allTemplates = useMemo<VisitPresetRecord[]>(
    () => [
      ...DEFAULT_CLINICAL_VISIT_PRESETS,
      ...customPresets.map((c) => ({ ...c, isCustom: true })),
    ],
    [customPresets]
  );

  const normalizePresetRouteOption = (r: string): string => {
    const clean = r.trim();
    if (/ophthalmic|eye/i.test(clean)) return 'Ophthalmic (Eye Drops)';
    if (/inhal|steam/i.test(clean)) return 'Inhalation';
    if (/topical|cutaneous/i.test(clean)) return 'Topical / Cutaneous';
    return 'Oral';
  };

  const handleOpenAddPreset = () => {
    if (showAddPreset) {
      setShowAddPreset(false);
      setPresetError('');
      return;
    }
    setPresetLabel('');
    setPresetReason(currentDraft.reason.trim());
    setPresetAction(currentDraft.actionTaken.trim());
    setPresetObservations(currentDraft.observations.trim());
    setPresetMedStatus(currentDraft.medicineStatus === 'given' ? 'given' : 'none');
    setPresetMedName(currentDraft.medicineStatus === 'given' ? currentDraft.medicineName.trim() : '');
    setPresetDosage(currentDraft.medicineStatus === 'given' ? currentDraft.dosage.trim() : '');
    setPresetDosageUnit(currentDraft.dosageUnit || 'ml');
    setPresetRoute(normalizePresetRouteOption(currentDraft.route || 'Oral'));
    setPresetError('');
    setShowAddPreset(true);
  };

  const handleSaveCustomPreset = async () => {
    if (isSavingPreset) return;
    const cleanLabel = presetLabel.trim();
    const cleanReason = presetReason.trim();
    const cleanAction = presetAction.trim();
    const cleanMedName = presetMedName.trim();
    if (!cleanLabel) {
      setPresetError('Enter a short button name for this preset (e.g. Cold + Steam).');
      return;
    }
    if (!cleanReason) {
      setPresetError('Enter the Reason for Visit for this preset.');
      return;
    }
    if (!cleanAction) {
      setPresetError('Enter the Care Provided / Action Taken for this preset.');
      return;
    }
    if (presetMedStatus === 'given' && !cleanMedName) {
      setPresetError('Enter the Medicine Name (or switch to No Medicine).');
      return;
    }

    const nowIso = new Date().toISOString();
    const newTpl: VisitPresetRecord = {
      id: `custom-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      label: cleanLabel.slice(0, 48),
      reason: cleanReason.slice(0, 240),
      observations: presetObservations.trim().slice(0, 300),
      actionTaken: cleanAction.slice(0, 300),
      medicineStatus: presetMedStatus,
      medicineName: presetMedStatus === 'given' ? cleanMedName.slice(0, 120) : '',
      dosage: presetMedStatus === 'given' ? presetDosage.trim().slice(0, 40) : '',
      dosageUnit: presetMedStatus === 'given' ? presetDosageUnit : 'ml',
      route: presetMedStatus === 'given' ? presetRoute : 'Oral',
      isCustom: true,
      updated_at: nowIso,
    };

    const nextCustom = [...customPresets, newTpl];
    setIsSavingPreset(true);
    setPresetError('');
    try {
      await onSaveCustomPresets(nextCustom);
      setShowAddPreset(false);
      onApplyPreset(newTpl);
    } catch (err) {
      setPresetError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not save preset to server. Please try again.'
      );
    } finally {
      setIsSavingPreset(false);
    }
  };

  const handleDeleteCustomPreset = async (presetId: string) => {
    if (isSavingPreset) return;
    const nextCustom = customPresets.filter((t) => t.id !== presetId);
    setIsSavingPreset(true);
    setPresetError('');
    try {
      await onSaveCustomPresets(nextCustom);
      if (activeTemplateId === presetId && onClearActivePreset) {
        onClearActivePreset();
      }
    } catch (err) {
      setPresetError(
        err instanceof Error && err.message
          ? err.message
          : 'Could not remove preset. Please try again.'
      );
    } finally {
      setIsSavingPreset(false);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-zinc-700">
            Quick Presets
          </span>
          {activeTemplateId && (
            <span className="text-xs text-teal-700 font-medium whitespace-nowrap">
              ✓ Applied
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={handleOpenAddPreset}
          disabled={isSavingPreset}
          className="text-xs font-medium text-teal-700 hover:text-teal-800 flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
        >
          {showAddPreset ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          <span>{showAddPreset ? 'Cancel' : 'New Preset'}</span>
        </button>
      </div>

      {!showAddPreset && presetError && (
        <p className="text-xs font-medium text-rose-600">{presetError}</p>
      )}

      {showAddPreset && (
        <div className="p-3.5 bg-zinc-50 rounded-xl space-y-3 border border-zinc-200/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-800">
              New Visit Preset
            </span>
            <span className="text-[11px] text-zinc-500">
              Saved for all visits
            </span>
          </div>

          {presetError && (
            <p className="text-xs font-medium text-rose-600">{presetError}</p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor={`${idPrefix}-label`}
                className="block text-[11px] font-medium text-zinc-600 mb-1"
              >
                Preset Button Name *
              </label>
              <SmartAutocompleteInput
                id={`${idPrefix}-label`}
                domain="preset_label"
                value={presetLabel}
                onValueChange={(val) => {
                  setPresetLabel(val);
                  if (presetError) setPresetError('');
                }}
                placeholder="e.g. Cold + Steam Inhalation"
                className="w-full h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
              />
            </div>
            <div>
              <label
                htmlFor={`${idPrefix}-reason`}
                className="block text-[11px] font-medium text-zinc-600 mb-1"
              >
                Reason for Visit *
              </label>
              <SmartAutocompleteInput
                id={`${idPrefix}-reason`}
                domain="reason"
                value={presetReason}
                onValueChange={(val) => {
                  setPresetReason(val);
                  if (presetError) setPresetError('');
                }}
                placeholder="e.g. Nasal congestion and mild cold"
                className="w-full h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
              />
            </div>
            <div>
              <label
                htmlFor={`${idPrefix}-action`}
                className="block text-[11px] font-medium text-zinc-600 mb-1"
              >
                Care Provided / Action Taken *
              </label>
              <SmartAutocompleteInput
                id={`${idPrefix}-action`}
                domain="action"
                value={presetAction}
                onValueChange={(val) => {
                  setPresetAction(val);
                  if (presetError) setPresetError('');
                }}
                placeholder="e.g. Steam inhalation for 10 mins and warm water"
                className="w-full h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
              />
            </div>
            <div>
              <label
                htmlFor={`${idPrefix}-obs`}
                className="block text-[11px] font-medium text-zinc-600 mb-1"
              >
                Observations (Optional)
              </label>
              <SmartAutocompleteInput
                id={`${idPrefix}-obs`}
                domain="observation"
                value={presetObservations}
                onValueChange={setPresetObservations}
                placeholder="e.g. Afebrile, chest clear"
                className="w-full h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
              />
            </div>
          </div>

          <div className="pt-1 border-t border-zinc-200/70 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-zinc-600">
                Include Medicine in Preset?
              </span>
              <div className="inline-flex items-center gap-1 p-0.5 bg-zinc-200/70 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => setPresetMedStatus('none')}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    presetMedStatus === 'none'
                      ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                      : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  No Medicine
                </button>
                <button
                  type="button"
                  onClick={() => setPresetMedStatus('given')}
                  className={`px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                    presetMedStatus === 'given'
                      ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                      : 'text-zinc-600 hover:text-zinc-950'
                  }`}
                >
                  Medicine Given
                </button>
              </div>
            </div>

            {presetMedStatus === 'given' && (
              <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                <div className="col-span-2 sm:col-span-3">
                  <SmartAutocompleteInput
                    domain="medicine"
                    aria-label="Preset medicine name"
                    value={presetMedName}
                    onValueChange={(val) => {
                      setPresetMedName(val);
                      if (presetError) setPresetError('');
                    }}
                    placeholder="Medicine name (e.g. Paracetamol)"
                    className="w-full h-9 px-3 text-xs bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                  />
                </div>
                <div className="col-span-1">
                  <input
                    type="text"
                    aria-label="Preset medicine dosage"
                    value={presetDosage}
                    onChange={(e) => setPresetDosage(e.target.value)}
                    placeholder="Dose (e.g. 5)"
                    className="w-full h-9 px-2.5 text-xs tabular-nums bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                  />
                </div>
                <div className="col-span-1">
                  <CustomSelect
                    ariaLabel="Preset medicine unit"
                    size="sm"
                    value={presetDosageUnit}
                    onChange={setPresetDosageUnit}
                    options={[
                      { value: 'ml', label: 'ml' },
                      { value: 'mg', label: 'mg' },
                      { value: 'g', label: 'g' },
                      { value: 'tablet', label: 'tablet(s)' },
                      { value: 'sachet', label: 'sachet(s)' },
                      { value: 'drops', label: 'drops' },
                      { value: 'application', label: 'topical' },
                    ]}
                    className="w-full"
                  />
                </div>
                <div className="col-span-2 sm:col-span-1">
                  <CustomSelect
                    ariaLabel="Preset medicine route"
                    size="sm"
                    value={presetRoute}
                    onChange={setPresetRoute}
                    options={[
                      { value: 'Oral', label: 'Oral' },
                      { value: 'Topical / Cutaneous', label: 'Topical' },
                      { value: 'Inhalation', label: 'Inhalation' },
                      { value: 'Ophthalmic (Eye Drops)', label: 'Eye Drops' },
                    ]}
                    className="w-full"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              disabled={isSavingPreset}
              onClick={() => {
                setShowAddPreset(false);
                setPresetError('');
              }}
              className="h-8 px-3 text-xs font-medium text-zinc-600 hover:text-zinc-900 bg-white border border-zinc-200/90 rounded-lg cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSavingPreset}
              onClick={() => void handleSaveCustomPreset()}
              className="h-8 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isSavingPreset ? 'Saving...' : 'Save Preset'}</span>
            </button>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5 pb-1">
        {allTemplates.map((tpl) => {
          const isSelected = activeTemplateId === tpl.id;
          return (
            <div
              key={tpl.id}
              className={`inline-flex items-center rounded-xl border transition-colors shrink-0 ${
                isSelected
                  ? 'bg-zinc-900 border-zinc-900 text-white'
                  : 'bg-white border-zinc-200/90 text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950'
              }`}
            >
              <button
                type="button"
                onClick={() => onApplyPreset(tpl)}
                className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  isSelected ? 'font-semibold' : ''
                } ${tpl.isCustom ? 'pr-1.5' : ''}`}
              >
                {tpl.label}
              </button>
              {tpl.isCustom && (
                <button
                  type="button"
                  disabled={isSavingPreset}
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteCustomPreset(tpl.id);
                  }}
                  aria-label={`Remove ${tpl.label} preset`}
                  title="Remove custom preset"
                  className={`pr-2 pl-1 py-1.5 text-xs transition-colors cursor-pointer disabled:opacity-50 ${
                    isSelected
                      ? 'text-zinc-300 hover:text-white'
                      : 'text-zinc-400 hover:text-rose-600'
                  }`}
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
