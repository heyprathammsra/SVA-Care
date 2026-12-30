import React from 'react';
import { Keyboard } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
  portal?: 'infirmary' | 'store';
}

const INFIRMARY_SHORTCUT_GROUPS: Array<{
  heading: string;
  items: Array<{ keys: string[]; label: string }>;
}> = [
  {
    heading: 'Navigation & Search',
    items: [
      { keys: ['Ctrl', 'K'], label: 'Open Quick Search / Command Palette' },
      { keys: ['Ctrl', '/'], label: 'Open Quick Search (Alternate)' },
      { keys: ['Ctrl', 'Shift', 'S'], label: 'Open Quick Search (Alternate)' },
      { keys: ['N'], label: 'Record a new Infirmary Visit' },
      { keys: ['B'], label: 'Open Group / Bulk Visit' },
      { keys: ['/'], label: 'Focus Infirmary Desk student search' },
      { keys: ['['], label: 'Daily Log: previous day' },
      { keys: [']'], label: 'Daily Log: next day' },
      { keys: ['?'], label: 'Open or close Keyboard Shortcuts' },
    ],
  },
  {
    heading: 'Infirmary Desk & Visit Charting',
    items: [
      { keys: ['↑', '↓'], label: 'Move highlight through Desk roster or Search' },
      { keys: ['Enter'], label: 'Quick-view highlighted student or run command' },
      { keys: ['Shift', 'Enter'], label: 'Start a new Visit directly for highlighted student' },
      { keys: ['Ctrl', 'Enter'], label: 'Save & complete the open Visit or Bulk Visit Form' },
      { keys: ['Ctrl', 'B'], label: 'Bold selected or typed text in Visit inputs' },
      { keys: ['Ctrl', 'I'], label: 'Italicize selected or typed text in Visit inputs' },
      { keys: ['Ctrl', 'U'], label: 'Underline selected or typed text in Visit inputs' },
      { keys: ['Tab'], label: 'Accept inline smart autocomplete suggestion' },
      { keys: ['Esc'], label: 'Close active drawer, dialog, or menu' },
    ],
  },
];

const STORE_SHORTCUT_GROUPS: Array<{
  heading: string;
  items: Array<{ keys: string[]; label: string }>;
}> = [
  {
    heading: 'School Store Navigation',
    items: [
      { keys: ['Ctrl', 'K'], label: 'Open Store Quick Search' },
      { keys: ['Ctrl', '/'], label: 'Open Store Quick Search (Alternate)' },
      { keys: ['Ctrl', 'Shift', 'S'], label: 'Open Store Quick Search (Alternate)' },
      { keys: ['?'], label: 'Open or close Keyboard Shortcuts' },
      { keys: ['Esc'], label: 'Close active search, dialog, or menu' },
    ],
  },
  {
    heading: 'Quick Search & Register',
    items: [
      { keys: ['↑', '↓'], label: 'Move highlight through search results or dropdowns' },
      { keys: ['Enter'], label: 'Open highlighted item, slip, or action' },
      { keys: ['Tab'], label: 'Move across spreadsheet cells or accept selection' },
    ],
  },
];

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  open,
  onClose,
  portal = 'infirmary',
}) => {
  const groups = portal === 'store' ? STORE_SHORTCUT_GROUPS : INFIRMARY_SHORTCUT_GROUPS;
  const subtitle =
    portal === 'store'
      ? 'Move across stock, slips, and quick search without lifting your hands from the keyboard'
      : 'Navigate and chart visits faster without lifting your hands from the keyboard';

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Keyboard Shortcuts"
      titleId="keyboard-shortcuts-title"
      subtitle={subtitle}
      icon={<Keyboard className="w-4 h-4 text-zinc-700" />}
      maxWidthClass="max-w-lg"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="h-10 sm:h-8 px-4 sm:px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-100 rounded-xl transition-colors cursor-pointer"
        >
          Done
        </button>
      }
    >
      <div data-testid="keyboard-shortcuts-modal" className="space-y-5">
        {groups.map((group) => (
          <div key={group.heading} className="space-y-2">
            <h3 className="text-xs font-semibold text-zinc-500">{group.heading}</h3>
            <div className="rounded-xl border border-zinc-200/80 divide-y divide-zinc-100">
              {group.items.map((item) => (
                <div
                  key={item.label}
                  className="px-3.5 py-2.5 flex items-center justify-between gap-4"
                >
                  <span className="text-xs text-zinc-800">{item.label}</span>
                  <div className="flex items-center gap-1 shrink-0">
                    {item.keys.map((k, idx) => (
                      <React.Fragment key={`${item.label}-${k}-${idx}`}>
                        {idx > 0 && <span className="text-xs text-zinc-500">+</span>}
                        <kbd className="px-1.5 py-0.5 text-xs font-mono font-semibold text-zinc-700 bg-zinc-50 border border-zinc-200/90 rounded-md leading-none">
                          {k}
                        </kbd>
                      </React.Fragment>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </ModalDialog>
  );
};
