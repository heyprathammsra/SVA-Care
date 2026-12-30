import React, { useState } from 'react';
import { Smartphone, Download, Share, PlusSquare } from 'lucide-react';
import { usePWAInstall } from '../utils/usePWAInstall';
import { ModalDialog } from './ModalDialog';

export function PWAInstallButton({ variant = 'desktop' }: { variant?: 'desktop' | 'mobile' }) {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  // If already running as installed standalone PWA, hide
  if (isInstalled) {
    return null;
  }

  // Chromium / Android / Chrome / Edge flow
  if (isInstallable) {
    if (variant === 'mobile') {
      return (
        <button
          type="button"
          onClick={install}
          aria-label="Install Staff App"
          className="h-10 px-3 rounded-lg bg-white border border-zinc-200/90 text-zinc-700 hover:text-zinc-950 hover:bg-zinc-50 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <Download className="w-3.5 h-3.5 text-zinc-500" />
          <span>Install</span>
        </button>
      );
    }

    return (
      <button
        type="button"
        onClick={install}
        aria-label="Install Staff App"
        className="h-9 px-3 rounded-xl bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-700 hover:text-zinc-950 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer"
      >
        <Smartphone className="w-3.5 h-3.5 text-zinc-500" />
        <span>Install App</span>
      </button>
    );
  }

  // iOS Safari flow (WebKit uses Share > Add to Home Screen)
  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          aria-label="Add to Home Screen"
          className={
            variant === 'mobile'
              ? 'h-10 px-3 rounded-lg bg-white border border-zinc-200/90 text-zinc-700 text-xs font-medium flex items-center gap-1.5 cursor-pointer'
              : 'h-9 px-3 rounded-xl bg-white hover:bg-zinc-50 border border-zinc-200/90 text-zinc-700 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer'
          }
        >
          <Smartphone className="w-3.5 h-3.5 text-zinc-500" />
          <span>{variant === 'mobile' ? 'App' : 'Add to Home'}</span>
        </button>

        <ModalDialog
          open={showIOSGuide}
          onClose={() => setShowIOSGuide(false)}
          title="Add to iPhone / iPad"
          subtitle="Install as a standalone staff app"
          icon={<Smartphone className="w-4 h-4 text-zinc-700" />}
          maxWidthClass="max-w-sm"
          footer={
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full h-9 px-4 bg-zinc-900 text-white rounded-xl text-xs font-semibold hover:bg-zinc-800 transition-colors cursor-pointer"
            >
              Got it
            </button>
          }
        >
          <div className="space-y-3 text-xs text-zinc-700 bg-zinc-50/70 p-4 rounded-xl border border-zinc-200/80">
            <div className="flex items-start gap-2.5">
              <span className="font-semibold text-zinc-700 tabular-nums">1.</span>
              <span className="leading-relaxed">
                Tap the <Share className="w-3.5 h-3.5 inline mx-1 text-zinc-700" />{' '}
                <strong>Share</strong> button in the Safari bottom bar.
              </span>
            </div>
            <div className="flex items-start gap-2.5">
              <span className="font-semibold text-zinc-700 tabular-nums">2.</span>
              <span className="leading-relaxed">
                Scroll down and tap <PlusSquare className="w-3.5 h-3.5 inline mx-1 text-zinc-700" />{' '}
                <strong>Add to Home Screen</strong>.
              </span>
            </div>
          </div>
        </ModalDialog>
      </>
    );
  }

  return null;
}
