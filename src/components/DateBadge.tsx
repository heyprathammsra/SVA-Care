import React from 'react';

interface DateBadgeProps {
  /** YYYY-MM-DD or ISO datetime string */
  date: string;
  tone?: 'default' | 'green';
  size?: 'sm' | 'md';
  className?: string;
}

const SHORT_MONTHS = [
  'JAN',
  'FEB',
  'MAR',
  'APR',
  'MAY',
  'JUN',
  'JUL',
  'AUG',
  'SEP',
  'OCT',
  'NOV',
  'DEC',
];

function parseDateParts(input: string): { month: string; day: string } | null {
  const ymd = String(input || '').slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return null;
  const monthIdx = Number(match[2]) - 1;
  const dayNum = Number(match[3]);
  if (monthIdx < 0 || monthIdx > 11 || Number.isNaN(dayNum)) return null;
  return {
    month: SHORT_MONTHS[monthIdx],
    day: String(dayNum).padStart(2, '0'),
  };
}

/**
 * Compact editorial calendar date chip (e.g. DEC / 28) using IBM Plex Mono
 * tabular numerals for calm vertical alignment across visit & program lists.
 */
export const DateBadge: React.FC<DateBadgeProps> = ({
  date,
  tone = 'default',
  size = 'sm',
  className = '',
}) => {
  const parts = parseDateParts(date);
  if (!parts) return null;

  const toneClass =
    tone === 'green'
      ? 'bg-[#E4F5EC] border-[#B0DEC5] text-[#14593C]'
      : 'bg-[#F2F5F7] border-slate-200/80 text-slate-800';

  const monthTone = tone === 'green' ? 'text-[#2E8B63]' : 'text-slate-500';
  const boxSize = size === 'md' ? 'w-11 h-11 rounded-xl' : 'w-10 h-10 rounded-[11px]';

  return (
    <div
      aria-hidden="true"
      className={`${boxSize} ${toneClass} border flex flex-col items-center justify-center shrink-0 leading-none select-none ${className}`}
    >
      <span className={`font-mono text-[9px] font-medium tracking-[0.06em] ${monthTone}`}>
        {parts.month}
      </span>
      <span className="font-mono text-[14px] font-semibold tabular-nums mt-0.5">
        {parts.day}
      </span>
    </div>
  );
};
