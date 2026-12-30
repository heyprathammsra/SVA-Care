import React from 'react';
import { SCHOOL_LOGO_FALLBACK_URL, SCHOOL_LOGO_URL, SCHOOL_NAME } from '../utils/seedData';
import type { AutoLoginPortalHint } from '../utils/autoLoginClient';

interface PortalBootSkeletonProps {
  portal: AutoLoginPortalHint;
}

export const PortalBootSkeleton: React.FC<PortalBootSkeletonProps> = ({ portal }) => {
  const isStore = portal === 'store';

  return (
    <div
      data-testid="portal-boot-skeleton"
      data-portal={portal}
      aria-busy="true"
      aria-label="Loading staff workspace"
      className="min-h-screen flex flex-col bg-[#F4F6F7] text-slate-900"
    >
      {/* DESKTOP STICKY HEADER SHELL */}
      <header className="hidden sm:flex sticky top-0 z-40 chrome-sticky bg-white/90 backdrop-blur-md border-b border-slate-200/70 px-4 lg:px-8 h-16 items-center justify-between gap-2.5 lg:gap-6">
        <div className="flex items-center gap-2 lg:gap-2.5 text-[15px] font-semibold tracking-tight text-zinc-950 whitespace-nowrap shrink-0 font-display min-w-0">
          <img
            src={SCHOOL_LOGO_URL}
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = SCHOOL_LOGO_FALLBACK_URL;
            }}
            alt={`${SCHOOL_NAME} logo`}
            className="h-9 w-auto object-contain shrink-0 sva-logo-crisp"
          />
          <span className="hidden lg:inline truncate">
            {isStore ? 'School Store' : SCHOOL_NAME}
          </span>
          <span className="lg:hidden truncate text-sm">
            {isStore ? 'Store' : 'Infirmary'}
          </span>
        </div>

        <div className="flex items-center justify-center gap-3 lg:gap-5 h-16 min-w-0">
          {(isStore ? [76, 68, 64, 78] : [68, 48, 68, 86, 66]).map((width, idx) => (
            <div
              key={idx}
              style={{ width }}
              className="h-3.5 rounded-md sva-skeleton-block"
            />
          ))}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="h-9 w-9 rounded-xl sva-skeleton-block" />
          <div className="h-9 w-9 rounded-xl sva-skeleton-block" />
          <div className="h-9 w-9 rounded-xl bg-[#E4F5EC] border border-[#B0DEC5]/80" />
          <div className="h-9 w-9 rounded-full sva-skeleton-block" />
        </div>
      </header>

      {/* MOBILE STICKY HEADER SHELL */}
      <header className="sm:hidden sticky top-0 z-40 chrome-sticky bg-white/90 backdrop-blur-md border-b border-zinc-200/80 px-3.5 h-15 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 flex-1 min-w-0">
          <img
            src={SCHOOL_LOGO_URL}
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = SCHOOL_LOGO_FALLBACK_URL;
            }}
            alt={`${SCHOOL_NAME} crest`}
            className="h-8 w-auto object-contain shrink-0 sva-logo-crisp"
          />
          <span className="text-sm font-semibold text-zinc-950 font-display tracking-tight truncate">
            {isStore ? 'School Store' : SCHOOL_NAME}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="h-10 w-10 rounded-xl sva-skeleton-block" />
          <div className="h-10 w-10 rounded-full sva-skeleton-block" />
        </div>
      </header>

      {/* PORTAL BODY SKELETON SHELL */}
      <main className="max-w-6xl w-full mx-auto px-4 sm:px-8 pt-4 pb-24 sm:py-6 flex-1 flex flex-col gap-5">
        {isStore ? (
          <>
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
              {[0, 1, 2, 3].map((idx) => (
                <div
                  key={idx}
                  className="bg-white border border-slate-200/75 rounded-2xl p-4 space-y-2.5"
                >
                  <div className="h-3 w-20 rounded sva-skeleton-block" />
                  <div className="h-6 w-14 rounded-md sva-skeleton-block" />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-8 bg-white border border-slate-200/75 rounded-2xl p-5 space-y-4">
                <div className="h-10 w-full rounded-xl sva-skeleton-block" />
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="h-10 rounded-xl sva-skeleton-block" />
                  <div className="h-10 rounded-xl sva-skeleton-block" />
                </div>
                <div className="space-y-2.5 pt-2">
                  {[0, 1, 2, 3, 4].map((row) => (
                    <div key={row} className="h-10 w-full rounded-xl sva-skeleton-block" />
                  ))}
                </div>
              </div>
              <div className="lg:col-span-4 bg-white border border-slate-200/75 rounded-2xl p-5 space-y-3.5">
                <div className="h-5 w-32 rounded sva-skeleton-block" />
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className="h-11 w-full rounded-xl sva-skeleton-block" />
                ))}
              </div>
            </div>
          </>
        ) : (
          <>
            <div className="hidden sm:grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
              <div className="h-[88px] rounded-2xl bg-[#E4F5EC]/75 border border-[#B0DEC5]/60 p-4 flex flex-col justify-between">
                <div className="h-3.5 w-24 rounded bg-[#CBEAD9]" />
                <div className="h-3 w-16 rounded bg-[#CBEAD9]" />
              </div>
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  className="h-[88px] bg-white border border-slate-200/75 rounded-2xl p-4 flex flex-col justify-between"
                >
                  <div className="h-3 w-20 rounded sva-skeleton-block" />
                  <div className="h-6 w-12 rounded-md sva-skeleton-block" />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              <section className="lg:col-span-8 bg-white border border-slate-200/75 rounded-2xl overflow-hidden">
              <div className="p-4 sm:p-5 border-b border-slate-100 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="h-10 w-full sm:w-80 rounded-xl sva-skeleton-block" />
                  <div className="flex items-center gap-2">
                    <div className="h-9 w-24 rounded-xl sva-skeleton-block" />
                    <div className="h-9 w-24 rounded-xl sva-skeleton-block" />
                  </div>
                </div>
                <div className="flex items-center gap-2 overflow-hidden">
                  {[52, 60, 56, 62, 58, 54].map((w, idx) => (
                    <div
                      key={idx}
                      style={{ width: w }}
                      className="h-8 rounded-xl shrink-0 sva-skeleton-block"
                    />
                  ))}
                </div>
              </div>
              <div className="divide-y divide-slate-100">
                {[0, 1, 2, 3, 4, 5, 6].map((row) => (
                  <div
                    key={row}
                    className="px-4 sm:px-5 h-13 flex items-center justify-between gap-4"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="h-8 w-8 rounded-full shrink-0 sva-skeleton-block" />
                      <div className="space-y-1.5 flex-1 max-w-[220px]">
                        <div className="h-3.5 w-3/4 rounded sva-skeleton-block" />
                        <div className="h-2.5 w-1/2 rounded sva-skeleton-block" />
                      </div>
                    </div>
                    <div className="h-7 w-20 rounded-lg shrink-0 sva-skeleton-block" />
                  </div>
                ))}
              </div>
            </section>

            <aside className="lg:col-span-4 space-y-5">
              <div className="bg-white border border-slate-200/75 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="h-4 w-28 rounded sva-skeleton-block" />
                  <div className="h-4 w-16 rounded sva-skeleton-block" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="h-16 rounded-xl sva-skeleton-block" />
                  <div className="h-16 rounded-xl sva-skeleton-block" />
                </div>
                <div className="h-10 w-full rounded-xl bg-[#E4F5EC]/75 border border-[#B0DEC5]/60" />
              </div>

              <div className="bg-white border border-slate-200/75 rounded-2xl p-5 space-y-3">
                <div className="h-4 w-32 rounded sva-skeleton-block" />
                {[0, 1, 2, 3].map((row) => (
                  <div key={row} className="h-11 w-full rounded-xl sva-skeleton-block" />
                ))}
              </div>
            </aside>
          </div>
          </>
        )}
      </main>
    </div>
  );
};
