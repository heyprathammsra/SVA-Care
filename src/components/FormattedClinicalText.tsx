import React from 'react';
import { parseRichTextRuns } from '../utils/richText';
import { getHighlightSegments } from '../utils/uiHelpers';

interface FormattedClinicalTextProps {
  text?: string | null;
  query?: string;
  className?: string;
  emptyFallback?: React.ReactNode;
}

/**
 * Safely renders clinical text containing inline bold (**text**), italic (*text*),
 * and underline (__text__) markers using pure React elements (no innerHTML).
 * Also supports optional search-term highlighting without breaking style runs.
 */
export const FormattedClinicalText: React.FC<FormattedClinicalTextProps> = ({
  text,
  query = '',
  className,
  emptyFallback = null,
}) => {
  const raw = String(text ?? '');
  if (!raw) {
    return emptyFallback ? <>{emptyFallback}</> : null;
  }

  const runs = parseRichTextRuns(raw);
  if (runs.length === 0) {
    return emptyFallback ? <>{emptyFallback}</> : null;
  }

  const trimmedQuery = query.trim();

  const renderRunText = (segmentText: string, keyPrefix: string) => {
    if (!trimmedQuery) return segmentText;
    const hl = getHighlightSegments(segmentText, trimmedQuery);
    if (hl.length === 1 && !hl[0].match) return hl[0].text;
    return hl.map((part, pIdx) =>
      part.match ? (
        <mark
          key={`${keyPrefix}-m-${pIdx}`}
          className="bg-teal-100/90 text-teal-950 font-semibold rounded-[3px] px-0.5"
        >
          {part.text}
        </mark>
      ) : (
        <React.Fragment key={`${keyPrefix}-t-${pIdx}`}>{part.text}</React.Fragment>
      )
    );
  };

  return (
    <span className={className}>
      {runs.map((run, idx) => {
        let content: React.ReactNode = renderRunText(run.text, `r-${idx}`);
        if (run.underline) {
          content = <u className="underline decoration-current underline-offset-2">{content}</u>;
        }
        if (run.italic) {
          content = <em className="italic">{content}</em>;
        }
        if (run.bold) {
          content = <strong className="font-bold">{content}</strong>;
        }
        return <React.Fragment key={idx}>{content}</React.Fragment>;
      })}
    </span>
  );
};
