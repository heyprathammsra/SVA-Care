import React, { useMemo } from 'react';
import { Calendar, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  formatYearMonthLabel,
  shiftYearMonth,
  getCurrentLocalYearMonth,
} from '../utils/nurseLogic';
import { CustomSelect } from './CustomSelect';

export type ExportPeriodMode = 'all' | 'month';

interface ExportPeriodPickerProps {
  mode: ExportPeriodMode;
  month: string;
  availableMonths: string[];
  onModeChange: (mode: ExportPeriodMode) => void;
  onMonthChange: (month: string) => void;
  compact?: boolean;
  disabled?: boolean;
}

export const ExportPeriodPicker: React.FC<ExportPeriodPickerProps> = ({
  mode,
  month,
  availableMonths,
  onModeChange,
  onMonthChange,
  compact = false,
  disabled = false,
}) => {
  const currentYm = getCurrentLocalYearMonth();
  const options = useMemo(() => {
    const list = availableMonths.includes(month)
      ? availableMonths
      : [month, ...availableMonths].sort((a, b) => b.localeCompare(a));
    return list.map((ym) => ({
      value: ym,
      label: formatYearMonthLabel(ym, compact),
    }));
  }, [availableMonths, month, compact]);

  const handleStepMonth = (delta: number) => {
    const next = shiftYearMonth(month, delta);
    // Do not step into future months beyond current calendar month
    if (delta > 0 && next > currentYm) return;
    onMonthChange(next);
  };

  const canStepForward = shiftYearMonth(month, 1) <= currentYm;

  return (
    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
      {/* Segmented Mode Control */}
      <div
        role="group"
        aria-label="Export period"
        className="inline-flex items-center p-0.5 rounded-xl bg-zinc-100/90 border border-zinc-200/80"
      >
        <button
          type="button"
          disabled={disabled}
          onClick={() => onModeChange('all')}
          className="h-[30px] px-3 text-xs font-medium rounded-[9px] transition-all duration-150 whitespace-nowrap cursor-pointer disabled:opacity-60 text-zinc-500 hover:text-zinc-900 data-[active=true]:bg-white data-[active=true]:text-zinc-950 data-[active=true]:shadow-[0_1px_2px_rgba(0,0,0,0.06)] no-press"
          data-active={mode === 'all'}
        >
          All Time
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={() => onModeChange('month')}
          className="h-[30px] px-3 text-xs font-medium rounded-[9px] transition-all duration-150 whitespace-nowrap cursor-pointer disabled:opacity-60 text-zinc-500 hover:text-zinc-900 data-[active=true]:bg-white data-[active=true]:text-zinc-950 data-[active=true]:shadow-[0_1px_2px_rgba(0,0,0,0.06)] no-press"
          data-active={mode === 'month'}
        >
          Monthly
        </button>
      </div>

      {/* Month Navigator matching CustomSelect UI */}
      {mode === 'month' && (
        <div className="inline-flex items-center gap-1.5 panel-enter">
          <button
            type="button"
            disabled={disabled}
            onClick={() => handleStepMonth(-1)}
            aria-label="Previous month"
            title="Previous month"
            className="w-9 h-9 flex items-center justify-center rounded-xl bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-500 hover:text-zinc-950 transition-colors duration-150 cursor-pointer disabled:opacity-50 shrink-0"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>

          <div className={compact ? 'w-[144px]' : 'w-[168px]'}>
            <CustomSelect
              ariaLabel="Select export month"
              disabled={disabled}
              value={month}
              onChange={onMonthChange}
              options={options}
              size="sm"
              leadingIcon={<Calendar className="w-3.5 h-3.5 text-zinc-500" />}
              menuMinWidth={176}
            />
          </div>

          <button
            type="button"
            disabled={disabled || !canStepForward}
            onClick={() => handleStepMonth(1)}
            aria-label="Next month"
            title="Next month"
            className="w-9 h-9 flex items-center justify-center rounded-xl bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-500 hover:text-zinc-950 transition-colors duration-150 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed shrink-0"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
