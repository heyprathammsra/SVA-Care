import React from 'react';
import { getHighlightSegments } from '../utils/uiHelpers';

interface HighlightedTextProps {
  text: string;
  query: string;
  className?: string;
}

export const HighlightedText: React.FC<HighlightedTextProps> = ({ text, query, className }) => {
  const segments = getHighlightSegments(text, query);
  if (segments.length === 0) return null;
  if (segments.length === 1 && !segments[0].match) {
    return <span className={className}>{segments[0].text}</span>;
  }

  return (
    <span className={className}>
      {segments.map((seg, idx) =>
        seg.match ? (
          <mark
            key={idx}
            className="bg-teal-100/90 text-teal-950 font-semibold rounded-[3px] px-0.5"
          >
            {seg.text}
          </mark>
        ) : (
          <React.Fragment key={idx}>{seg.text}</React.Fragment>
        )
      )}
    </span>
  );
};
