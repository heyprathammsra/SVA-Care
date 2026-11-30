import React from 'react';
import { Keyboard } from 'lucide-react';
import { ModalDialog } from './ModalDialog';

interface KeyboardShortcutsModalProps {
  open: boolean;
  onClose: () => void;
}

const SHORTCUT_GROUPS: Array<{
  heading: string;
  items: Array<{ keys: string[]; label: string }>;
}> = [
  {
    heading: 'Navigation & Search',
    items: [
      { keys: ['Ctrl', 'K'], label: 'Open Command Palette (Students, Medicines & Screens)' },
      { keys: ['/'], label: 'Jump to Infirmary Desk student search' },
      { keys: ['N'], label: 'Start a new Infirmary Visit' },
      { keys: ['B'], label: 'Start a Group / Bulk Visit' },
      { keys: ['['], label: 'Daily Log: previous day' },
      { keys: [']'], label: 'Daily Log: next day' },
      { keys: ['?'], label: 'Open or close Keyboard Shortcuts' },
    ],
  },
  {
    heading: 'Infirmary Desk & Visit Charting',
    items: [
      { keys: ['↑', '↓'], label: 'Move highlight through Desk roster or Command Palette' },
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

export const KeyboardShortcutsModal: React.FC<KeyboardShortcutsModalProps> = ({
  open,
  onClose,
}) => {
  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Keyboard Shortcuts"
      titleId="keyboard-shortcuts-title"
      subtitle="Navigate and chart visits faster without lifting your hands from the keyboard"
      icon={<Keyboard className="w-4 h-4 text-zinc-700" />}
      maxWidthClass="max-w-lg"
      footer={
        <button
          type="button"
          onClick={onClose}
          className="h-8 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-100 rounded-xl transition-colors cursor-pointer"
        >
          Done
        </button>
      }
    >
      <div data-testid="keyboard-shortcuts-modal" className="space-y-5">
        {SHORTCUT_GROUPS.map((group) => (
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
                        {idx > 0 && <span className="text-[10px] text-zinc-400">+</span>}
                        <kbd className="px-1.5 py-0.5 text-[11px] font-mono font-semibold text-zinc-700 bg-zinc-50 border border-zinc-200/90 rounded-md">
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
