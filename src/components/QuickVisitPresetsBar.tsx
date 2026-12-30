import React, { useMemo, useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Plus, Check, X, ChevronDown, Search } from 'lucide-react';
import {
  DEFAULT_CLINICAL_VISIT_PRESETS,
  type MedicineStatus,
  type VisitPresetRecord,
} from '../utils/nurseLogic';
import { computeSimilarSpellingScore } from '../utils/smartAutocomplete';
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
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedIdx, setHighlightedIdx] = useState(0);
  const [menuCoords, setMenuCoords] = useState<{
    top?: number;
    bottom?: number;
    left: number;
    width: number;
    maxHeight: number;
  } | null>(null);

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
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const triggerWrapRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const menuPortalRef = useRef<HTMLDivElement | null>(null);

  const allTemplates = useMemo<VisitPresetRecord[]>(
    () => [
      ...DEFAULT_CLINICAL_VISIT_PRESETS,
      ...customPresets.map((c) => ({ ...c, isCustom: true })),
    ],
    [customPresets]
  );

  const activeTemplate = useMemo(
    () => allTemplates.find((t) => t.id === activeTemplateId) || null,
    [allTemplates, activeTemplateId]
  );

  const filteredTemplates = useMemo<VisitPresetRecord[]>(() => {
    const q = searchQuery.trim();
    if (!q) return allTemplates;
    const scored: Array<{ tpl: VisitPresetRecord; score: number }> = [];
    for (const tpl of allTemplates) {
      const sLabel = computeSimilarSpellingScore(q, tpl.label);
      const sReason = computeSimilarSpellingScore(q, tpl.reason);
      const sMed = tpl.medicineName ? computeSimilarSpellingScore(q, tpl.medicineName) : 0;
      const sAction = computeSimilarSpellingScore(q, tpl.actionTaken);
      const best = Math.max(sLabel, sReason, sMed, sAction);
      if (best > 0) {
        scored.push({ tpl, score: best });
      }
    }
    scored.sort((a, b) => b.score - a.score);
    return scored.map((s) => s.tpl);
  }, [allTemplates, searchQuery]);

  const updateMenuPosition = useCallback(() => {
    const el = triggerWrapRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (rect.bottom < 0 || rect.top > vh) {
      setIsMenuOpen(false);
      return;
    }
    const gutter = 8;
    const width = Math.min(Math.max(rect.width, 280), vw - gutter * 2);
    const left = Math.max(gutter, Math.min(rect.left, vw - width - gutter));
    const spaceBelow = vh - rect.bottom - 12;
    const spaceAbove = rect.top - 12;
    const openBelow = spaceBelow >= 210 || spaceBelow >= spaceAbove;
    if (openBelow) {
      setMenuCoords({
        top: rect.bottom + 6,
        left,
        width,
        maxHeight: Math.max(150, Math.min(300, spaceBelow)),
      });
    } else {
      setMenuCoords({
        bottom: vh - rect.top + 6,
        left,
        width,
        maxHeight: Math.max(150, Math.min(300, spaceAbove)),
      });
    }
  }, []);

  useLayoutEffect(() => {
    if (!isMenuOpen) {
      setMenuCoords(null);
      return;
    }
    updateMenuPosition();
  }, [isMenuOpen, updateMenuPosition]);

  useEffect(() => {
    if (!isMenuOpen) {
      setPendingDeleteId(null);
      return;
    }
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (triggerWrapRef.current?.contains(target)) return;
      if (menuPortalRef.current?.contains(target)) return;
      setIsMenuOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsMenuOpen(false);
        searchInputRef.current?.focus();
      }
    };
    const handleScrollOrResize = (e: Event) => {
      if (e.target && menuPortalRef.current?.contains(e.target as Node)) return;
      updateMenuPosition();
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleScrollOrResize, { passive: true });
    window.addEventListener('scroll', handleScrollOrResize, { passive: true, capture: true });
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleScrollOrResize);
      window.removeEventListener('scroll', handleScrollOrResize, { capture: true });
    };
  }, [isMenuOpen, updateMenuPosition]);

  const normalizePresetRouteOption = (r: string): string => {
    const clean = r.trim();
    if (/otic|ear/i.test(clean)) return 'Otic (Ear Drops)';
    if (/ophthalmic|eye/i.test(clean)) return 'Ophthalmic (Eye Drops)';
    if (/inhal|steam/i.test(clean)) return 'Inhalation / Steam';
    if (/topical|cutaneous/i.test(clean)) return 'Topical / Cutaneous';
    return 'Oral';
  };

  const handleOpenAddPreset = (initialLabel = '') => {
    if (showAddPreset && !initialLabel) {
      setShowAddPreset(false);
      setPresetError('');
      return;
    }
    setPresetLabel(initialLabel);
    setPresetReason(currentDraft.reason.trim());
    setPresetAction(currentDraft.actionTaken.trim());
    setPresetObservations(currentDraft.observations.trim());
    setPresetMedStatus(currentDraft.medicineStatus === 'given' ? 'given' : 'none');
    setPresetMedName(currentDraft.medicineStatus === 'given' ? currentDraft.medicineName.trim() : '');
    setPresetDosage(currentDraft.medicineStatus === 'given' ? currentDraft.dosage.trim() : '');
    setPresetDosageUnit(currentDraft.dosageUnit || 'ml');
    setPresetRoute(normalizePresetRouteOption(currentDraft.route || 'Oral'));
    setPresetError('');
    setIsMenuOpen(false);
    setShowAddPreset(true);
  };

  const handleSaveCustomPreset = async () => {
    if (isSavingPreset) return;
    const cleanLabel = presetLabel.trim();
    const cleanReason = presetReason.trim();
    const cleanAction = presetAction.trim();
    const cleanMedName = presetMedName.trim();
    if (!cleanLabel) {
      setPresetError('Enter a short name for this preset (e.g. Cold + Steam).');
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
      setPendingDeleteId(null);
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

  const trimmedQuery = searchQuery.trim();
  const hasExactPresetMatch = useMemo(() => {
    if (!trimmedQuery) return true;
    const lower = trimmedQuery.toLowerCase();
    return allTemplates.some((t) => t.label.trim().toLowerCase() === lower);
  }, [allTemplates, trimmedQuery]);

  const menuPortal =
    isMenuOpen && menuCoords && typeof document !== 'undefined'
      ? createPortal(
          <div
            ref={menuPortalRef}
            role="listbox"
            aria-label="Quick Visit Presets"
            style={{
              position: 'fixed',
              top: menuCoords.top !== undefined ? `${menuCoords.top}px` : undefined,
              bottom: menuCoords.bottom !== undefined ? `${menuCoords.bottom}px` : undefined,
              left: `${menuCoords.left}px`,
              width: `${menuCoords.width}px`,
              maxHeight: `${menuCoords.maxHeight}px`,
            }}
            className={`z-[125] flex flex-col bg-white border border-zinc-200 rounded-xl shadow-[0_14px_34px_-10px_rgba(15,23,42,0.18)] overflow-hidden ${
              menuCoords.top !== undefined ? 'dropdown-enter-down' : 'dropdown-enter-up'
            }`}
          >
            <div className="overflow-y-auto overscroll-contain no-scrollbar p-1 space-y-0.5">
              {filteredTemplates.map((tpl, idx) => {
                const isSelected = activeTemplateId === tpl.id;
                const isHighlighted = idx === highlightedIdx;
                return (
                  <div
                    key={tpl.id}
                    onMouseEnter={() => setHighlightedIdx(idx)}
                    className={`w-full rounded-lg flex items-center justify-between gap-2 px-2.5 py-2 transition-colors ${
                      isSelected
                        ? 'bg-zinc-900 text-white'
                        : isHighlighted
                          ? 'bg-zinc-100 text-zinc-950'
                          : 'text-zinc-700 hover:bg-zinc-50'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onApplyPreset(tpl);
                        setIsMenuOpen(false);
                        setSearchQuery('');
                      }}
                      className="min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold truncate">{tpl.label}</span>
                        {tpl.medicineStatus === 'given' && tpl.medicineName && (
                          <span
                            className={`text-[11px] px-1.5 py-0.5 rounded font-medium truncate ${
                              isSelected
                                ? 'bg-white/80 text-[#14593C] border border-[#B0DEC5]'
                                : 'bg-zinc-100 text-zinc-600'
                            }`}
                          >
                            {tpl.medicineName}
                          </span>
                        )}
                      </div>
                      <p
                        className={`text-xs truncate mt-0.5 ${
                          isSelected ? 'text-[#14593C]/80' : 'text-zinc-500'
                        }`}
                      >
                        {tpl.reason} · {tpl.actionTaken}
                      </p>
                    </button>

                    <div className="flex items-center gap-1 shrink-0">
                      {isSelected && pendingDeleteId !== tpl.id && (
                        <Check className="w-3.5 h-3.5 shrink-0" />
                      )}
                      {tpl.isCustom &&
                        (pendingDeleteId === tpl.id ? (
                          <div
                            className="flex items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              disabled={isSavingPreset}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleDeleteCustomPreset(tpl.id);
                              }}
                              className="h-8 sm:h-7 px-2 rounded-md text-xs font-semibold bg-rose-600 text-white hover:bg-rose-700 transition-colors cursor-pointer disabled:opacity-50"
                            >
                              Remove
                            </button>
                            <button
                              type="button"
                              disabled={isSavingPreset}
                              onClick={(e) => {
                                e.stopPropagation();
                                setPendingDeleteId(null);
                              }}
                              className={`h-8 sm:h-7 px-2 rounded-md text-xs font-medium transition-colors cursor-pointer disabled:opacity-50 ${
                                isSelected
                                  ? 'bg-white/80 text-[#14593C] hover:bg-white border border-[#B0DEC5]'
                                  : 'bg-zinc-100 text-zinc-700 hover:bg-zinc-200'
                              }`}
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={isSavingPreset}
                            onClick={(e) => {
                              e.stopPropagation();
                              setPendingDeleteId(tpl.id);
                            }}
                            aria-label={`Remove ${tpl.label} preset`}
                            title="Remove custom preset"
                            className={`w-9 h-9 sm:w-7 sm:h-7 rounded-md inline-flex items-center justify-center transition-colors cursor-pointer disabled:opacity-50 ${
                              isSelected
                                ? 'text-[#14593C]/75 hover:text-[#14593C] hover:bg-white/70'
                                : 'text-zinc-500 hover:text-rose-600 hover:bg-rose-50'
                            }`}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}

              {trimmedQuery.length > 0 && !hasExactPresetMatch && (
                <button
                  type="button"
                  onClick={() => handleOpenAddPreset(trimmedQuery)}
                  className="w-full px-3 py-2.5 sm:py-2 rounded-lg text-left text-xs font-medium text-zinc-900 bg-zinc-50 hover:bg-zinc-100 flex items-center justify-between gap-2 border-t border-zinc-100 mt-0.5 cursor-pointer"
                >
                  <span className="flex items-center gap-1.5 min-w-0 truncate">
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">
                      Create new preset &ldquo;{trimmedQuery}&rdquo;
                    </span>
                  </span>
                  <span className="text-xs text-zinc-500 shrink-0">Save preset</span>
                </button>
              )}

              {filteredTemplates.length === 0 && !trimmedQuery && (
                <div className="px-3 py-2.5 text-xs text-zinc-500 text-center">
                  No presets available
                </div>
              )}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-zinc-700">
            Quick Presets
          </span>
          {activeTemplate && (
            <span className="text-xs text-zinc-800 font-medium truncate">
              ✓ {activeTemplate.label}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => handleOpenAddPreset('')}
          disabled={isSavingPreset}
          className="text-xs font-medium text-zinc-600 hover:text-zinc-950 flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
        >
          {showAddPreset ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          <span>{showAddPreset ? 'Cancel' : 'New Preset'}</span>
        </button>
      </div>

      {/* Compact single-row searchable preset dropdown trigger */}
      <div ref={triggerWrapRef} className="relative">
        <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          ref={searchInputRef}
          type="text"
          id={`${idPrefix}-combobox`}
          aria-label="Search or select a quick visit preset"
          value={isMenuOpen ? searchQuery : activeTemplate ? activeTemplate.label : searchQuery}
          onFocus={() => {
            setHighlightedIdx(0);
            setIsMenuOpen(true);
          }}
          onClick={() => {
            if (!isMenuOpen) {
              setHighlightedIdx(0);
              setIsMenuOpen(true);
            }
          }}
          onChange={(e) => {
            setSearchQuery(e.target.value);
            setHighlightedIdx(0);
            if (!isMenuOpen) setIsMenuOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setIsMenuOpen(false);
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              if (!isMenuOpen) {
                setIsMenuOpen(true);
              } else if (filteredTemplates.length > 0) {
                setHighlightedIdx((prev) => (prev + 1) % filteredTemplates.length);
              }
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              if (isMenuOpen && filteredTemplates.length > 0) {
                setHighlightedIdx(
                  (prev) => (prev - 1 + filteredTemplates.length) % filteredTemplates.length
                );
              }
            } else if (e.key === 'Enter' && isMenuOpen) {
              e.preventDefault();
              if (highlightedIdx >= 0 && highlightedIdx < filteredTemplates.length) {
                onApplyPreset(filteredTemplates[highlightedIdx]);
                setIsMenuOpen(false);
                setSearchQuery('');
              } else if (trimmedQuery && !hasExactPresetMatch) {
                handleOpenAddPreset(trimmedQuery);
              }
            }
          }}
          placeholder={`Search or pick a preset (${allTemplates.length} templates, e.g. Fever, Scrape, Cold)...`}
          className="w-full h-10 sm:h-9 pl-8 pr-10 text-xs bg-white border border-zinc-200/90 rounded-xl text-zinc-900 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10"
        />
        {activeTemplate && !isMenuOpen && onClearActivePreset ? (
          <button
            type="button"
            aria-label="Clear selected preset"
            onClick={() => {
              onClearActivePreset();
              setSearchQuery('');
            }}
            className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        ) : (
          <button
            type="button"
            tabIndex={-1}
            aria-label="Toggle quick presets list"
            onMouseDown={(e) => {
              e.preventDefault();
              if (isMenuOpen) {
                setIsMenuOpen(false);
              } else {
                setHighlightedIdx(0);
                setIsMenuOpen(true);
                searchInputRef.current?.focus();
              }
            }}
            className="w-9 h-9 sm:w-7 sm:h-7 rounded-lg absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center justify-center text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100 cursor-pointer"
          >
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                isMenuOpen ? 'rotate-180 text-zinc-800' : ''
              }`}
            />
          </button>
        )}
      </div>

      {menuPortal}

      {!showAddPreset && presetError && (
        <p className="text-xs font-medium text-rose-600">{presetError}</p>
      )}

      {showAddPreset && (
        <div className="p-3.5 bg-zinc-50 rounded-xl space-y-3 border border-zinc-200/80">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-zinc-800">
              New Visit Preset
            </span>
            <span className="text-xs text-zinc-500">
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
                className="block text-xs font-medium text-zinc-600 mb-1"
              >
                Preset Name *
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
                className="block text-xs font-medium text-zinc-600 mb-1"
              >
                Reason for Visit *
              </label>
              <SmartAutocompleteInput
                id={`${idPrefix}-reason`}
                domain="reason"
                multiValueSeparator=", "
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
                className="block text-xs font-medium text-zinc-600 mb-1"
              >
                Care Provided / Action Taken *
              </label>
              <SmartAutocompleteInput
                id={`${idPrefix}-action`}
                domain="action"
                multiValueSeparator=", "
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
                className="block text-xs font-medium text-zinc-600 mb-1"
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
              <span className="text-xs font-medium text-zinc-600">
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
                    customOptionKey="dosage_unit"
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
                    customOptionKey="medicine_route"
                    size="sm"
                    value={presetRoute}
                    onChange={setPresetRoute}
                    options={[
                      { value: 'Oral', label: 'Oral' },
                      { value: 'Topical / Cutaneous', label: 'Topical' },
                      { value: 'Inhalation / Steam', label: 'Inhalation' },
                      { value: 'Ophthalmic (Eye Drops)', label: 'Eye Drops' },
                      { value: 'Otic (Ear Drops)', label: 'Ear Drops' },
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
              className="h-9 sm:h-8 px-3.5 sm:px-3 text-xs font-medium text-zinc-600 hover:text-zinc-900 bg-white border border-zinc-200/90 rounded-lg cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={isSavingPreset}
              onClick={() => void handleSaveCustomPreset()}
              className="h-9 sm:h-8 px-4 sm:px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-lg inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isSavingPreset ? 'Saving...' : 'Save Preset'}</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
