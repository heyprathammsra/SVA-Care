import React from 'react';
import { ChevronRight } from 'lucide-react';
import type { BreadcrumbItem, WorkspaceScreenId } from '../utils/uiHelpers';

interface WorkspaceBreadcrumbsProps {
  items: BreadcrumbItem[];
  onNavigate: (targetScreen: WorkspaceScreenId, clearSelectedStudent?: boolean) => void;
  onOpenCommandPalette?: () => void;
}

export const WorkspaceBreadcrumbs: React.FC<WorkspaceBreadcrumbsProps> = ({
  items,
  onNavigate,
  onOpenCommandPalette,
}) => {
  if (!items || items.length === 0) return null;

  return (
    <div
      data-testid="workspace-breadcrumbs"
      className="no-print mb-3.5 sm:mb-4 flex items-center justify-between gap-3 text-xs"
    >
      <nav aria-label="Breadcrumb" className="min-w-0 flex items-center gap-1 overflow-x-auto">
        <ol className="flex items-center gap-1 min-w-0">
          {items.map((item, idx) => (
            <li key={item.id} className="flex items-center gap-1 min-w-0">
              {idx > 0 && (
                <ChevronRight
                  aria-hidden="true"
                  className="w-3.5 h-3.5 text-zinc-300 shrink-0"
                />
              )}
              {item.isCurrent || !item.targetScreen ? (
                <span
                  aria-current={item.isCurrent ? 'page' : undefined}
                  className={`truncate max-w-[200px] sm:max-w-[280px] ${
                    item.isCurrent
                      ? 'font-medium text-zinc-900'
                      : 'text-zinc-500'
                  }`}
                >
                  {item.label}
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate(item.targetScreen!, item.clearSelectedStudent)}
                  className="text-zinc-500 hover:text-zinc-950 hover:underline underline-offset-4 transition-colors whitespace-nowrap shrink-0 cursor-pointer rounded-sm"
                >
                  {item.label}
                </button>
              )}
            </li>
          ))}
        </ol>
      </nav>

      {onOpenCommandPalette && (
        <button
          type="button"
          onClick={onOpenCommandPalette}
          className="hidden md:inline-flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-zinc-700 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>Quick jump</span>
          <kbd className="px-1.5 py-0.5 text-[10px] font-mono font-medium text-zinc-500 bg-white border border-zinc-200/80 rounded">
            Ctrl K
          </kbd>
        </button>
      )}
    </div>
  );
};
