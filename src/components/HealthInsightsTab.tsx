import React, { useMemo, useState, useEffect } from 'react';
import { matchesFuzzySearch } from '../utils/fuzzySearch';
import {
  ChevronDown,
  ChevronUp,
  ArrowUpRight,
  Search,
  X,
  FileText,
} from 'lucide-react';
import {
  computeFrequentVisitors,
  computeCommonIssues,
  formatStudentName,
  type StudentRecord,
  type VisitRecord,
  type DoctorVisitSession,
  type DoctorVisitCase,
  type OpdRecord,
  type HealthInsightsTimeframe,
} from '../utils/nurseLogic';
import { getTodayLocalDateString } from '../utils/seedData';
import { CustomSelect } from './CustomSelect';

interface HealthInsightsTabProps {
  students: StudentRecord[];
  classes: string[];
  visits: VisitRecord[];
  doctorVisits: DoctorVisitSession[];
  doctorVisitCases: DoctorVisitCase[];
  opdRecords: OpdRecord[];
  onSelectStudent?: (student: StudentRecord) => void;
  onOpenPrincipalReport?: () => void;
}

const TIMEFRAME_OPTIONS: Array<{
  value: HealthInsightsTimeframe;
  label: string;
  subtitle: string;
}> = [
  { value: '7d', label: '7 Days', subtitle: 'Last 7 days' },
  { value: '30d', label: '30 Days', subtitle: 'Last 30 days' },
  { value: 'term', label: 'This Term', subtitle: 'Current term' },
  { value: 'all', label: 'All Time', subtitle: 'All recorded history' },
];

function formatShortDate(dateStr?: string): string {
  if (!dateStr) return '—';
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return clean;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export const HealthInsightsTab: React.FC<HealthInsightsTabProps> = ({
  students,
  classes,
  visits,
  doctorVisits,
  doctorVisitCases,
  opdRecords,
  onSelectStudent,
  onOpenPrincipalReport,
}) => {
  const [timeframe, setTimeframe] = useState<HealthInsightsTimeframe>('30d');
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [includePrograms, setIncludePrograms] = useState<boolean>(true);
  const [minVisitsFilter, setMinVisitsFilter] = useState<number>(2);
  const [activeView, setActiveView] = useState<'both' | 'visitors' | 'issues'>('both');
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIssueKey, setExpandedIssueKey] = useState<string | null>(null);
  const [visibleVisitorsCount, setVisibleVisitorsCount] = useState<number>(30);

  const todayRef = useMemo(() => getTodayLocalDateString(), []);

  useEffect(() => {
    setVisibleVisitorsCount(30);
  }, [timeframe, selectedClass, includePrograms, minVisitsFilter, searchQuery]);

  const activeTimeframeMeta =
    TIMEFRAME_OPTIONS.find((t) => t.value === timeframe) || TIMEFRAME_OPTIONS[1];

  const allVisitorsInRange = useMemo(
    () =>
      computeFrequentVisitors({
        students,
        visits,
        doctorVisits,
        doctorVisitCases,
        opdRecords,
        timeframe,
        sectionFilter: selectedClass,
        includePrograms,
        minVisits: 1,
        referenceDate: todayRef,
      }),
    [
      students,
      visits,
      doctorVisits,
      doctorVisitCases,
      opdRecords,
      timeframe,
      selectedClass,
      includePrograms,
      todayRef,
    ]
  );

  const frequentVisitors = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allVisitorsInRange
      .filter((v) => v.totalVisits >= minVisitsFilter)
      .filter((v) => {
        if (!q) return true;
        return matchesFuzzySearch(q, [
          v.student.full_name,
          v.student.section,
          v.student.roll_number,
          ...v.topReasons.map((r) => r.label),
          ...v.recentReasons,
        ]);
      });
  }, [allVisitorsInRange, minVisitsFilter, searchQuery]);

  const commonIssues = useMemo(() => {
    const raw = computeCommonIssues({
      students,
      visits,
      doctorVisits,
      doctorVisitCases,
      opdRecords,
      timeframe,
      sectionFilter: selectedClass,
      includePrograms,
      referenceDate: todayRef,
    });
    const q = searchQuery.trim();
    if (!q) return raw;
    return raw.filter((issue) =>
      matchesFuzzySearch(q, [
        issue.label,
        ...issue.affectedStudents.flatMap((a) => [a.student.full_name, a.student.section]),
      ])
    );
  }, [
    students,
    visits,
    doctorVisits,
    doctorVisitCases,
    opdRecords,
    timeframe,
    selectedClass,
    includePrograms,
    todayRef,
    searchQuery,
  ]);

  const summary = useMemo(() => {
    const totalCases = commonIssues.reduce((sum, i) => sum + i.totalCases, 0);
    const repeatVisitors = allVisitorsInRange.filter((v) => v.totalVisits >= 2).length;
    const topIssue = commonIssues[0] || null;
    return { totalCases, repeatVisitors, topIssue };
  }, [commonIssues, allVisitorsInRange]);

  return (
    <div className="space-y-5">
      {/* Minimal 3-Card Summary Row */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-white border border-zinc-200/80 rounded-2xl px-5 py-4">
          <div className="text-xs font-medium text-zinc-500">Clinical Cases</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight text-zinc-950 font-display tabular-nums leading-none">
            {summary.totalCases}
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            {activeTimeframeMeta.subtitle}
            {selectedClass !== 'ALL' ? ` · ${selectedClass}` : ''}
          </p>
        </div>

        <div className="bg-white border border-zinc-200/80 rounded-2xl px-5 py-4">
          <div className="text-xs font-medium text-zinc-500">Repeat Visitors</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight text-zinc-950 font-display tabular-nums leading-none">
            {summary.repeatVisitors}
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Students with 2 or more visits
          </p>
        </div>

        <div className="bg-white border border-zinc-200/80 rounded-2xl px-5 py-4 min-w-0">
          <div className="text-xs font-medium text-zinc-500">Top Common Issue</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight text-zinc-950 font-display leading-none truncate">
            {summary.topIssue ? summary.topIssue.label.split(' / ')[0] : '—'}
          </div>
          <p className="mt-1.5 text-xs text-zinc-500 tabular-nums truncate">
            {summary.topIssue
              ? `${summary.topIssue.totalCases} ${
                  summary.topIssue.totalCases === 1 ? 'case' : 'cases'
                } · ${summary.topIssue.uniqueStudentCount} ${
                  summary.topIssue.uniqueStudentCount === 1 ? 'student' : 'students'
                }`
              : 'No recorded complaints'}
          </p>
        </div>
      </div>

      {/* Clean Filter Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div
          role="group"
          aria-label="Timeframe filter"
          className="inline-flex items-center gap-1 p-1 bg-zinc-200/60 rounded-xl w-fit max-w-full overflow-x-auto no-scrollbar"
        >
          {TIMEFRAME_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              aria-pressed={timeframe === opt.value}
              onClick={() => setTimeframe(opt.value)}
              className={`h-8 px-3 text-xs font-medium rounded-lg transition-colors duration-100 whitespace-nowrap shrink-0 cursor-pointer ${
                timeframe === opt.value
                  ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[180px] sm:w-56 sm:flex-none">
            <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              aria-label="Search insights by student or symptom"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search student or symptom..."
              className={`w-full h-10 sm:h-9 pl-8.5 ${
                searchQuery ? 'pr-9 sm:pr-8' : 'pr-3'
              } rounded-xl border border-zinc-200/90 bg-white text-xs text-zinc-950 placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear filter"
                className="absolute right-1 top-1/2 -translate-y-1/2 w-8 h-8 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="w-36 shrink-0">
            <CustomSelect
              ariaLabel="Filter by class"
              value={selectedClass}
              onChange={setSelectedClass}
              options={[
                { value: 'ALL', label: 'All Classes' },
                ...classes.map((c) => ({ value: c, label: c })),
              ]}
              size="sm"
            />
          </div>

          <button
            type="button"
            onClick={() => setIncludePrograms((v) => !v)}
            className={`h-10 sm:h-9 px-3 rounded-xl border text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-100 ${
              includePrograms
                ? 'bg-zinc-100 text-zinc-950 border-zinc-200/90 hover:bg-zinc-200/70 font-semibold'
                : 'bg-white text-zinc-600 border-zinc-200/90 hover:text-zinc-950 hover:bg-zinc-50'
            }`}
          >
            {includePrograms ? 'Visits + Doctor + OPD' : 'Infirmary Only'}
          </button>

          {onOpenPrincipalReport && (
            <button
              type="button"
              onClick={onOpenPrincipalReport}
              className="h-10 sm:h-9 px-3 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-100"
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Principal Report</span>
            </button>
          )}
        </div>
      </div>

      {/* Mobile / Tablet Panel Switcher */}
      <div className="flex lg:hidden items-center gap-1 p-1 bg-zinc-200/60 rounded-xl">
        {(
          [
            ['both', 'Overview'],
            ['visitors', 'Frequent Visitors'],
            ['issues', 'Common Issues'],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setActiveView(val)}
            className={`flex-1 py-1.5 text-xs font-medium rounded-lg transition-colors duration-100 whitespace-nowrap cursor-pointer ${
              activeView === val
                ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                : 'text-zinc-600 hover:text-zinc-950'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Balanced Two-Column Minimalist Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-start">
        {/* PANEL 1: FREQUENT VISITORS */}
        {(activeView === 'both' || activeView === 'visitors') && (
          <section className="bg-white rounded-2xl border border-zinc-200/80 overflow-hidden flex flex-col lg:h-[600px]">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-zinc-950 font-display truncate">
                  Frequent Visitors
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Students visiting the infirmary most often
                </p>
              </div>

              <div className="inline-flex items-center p-0.5 bg-zinc-100 rounded-lg shrink-0">
                {[1, 2, 3].map((minCount) => (
                  <button
                    key={minCount}
                    type="button"
                    onClick={() => setMinVisitsFilter(minCount)}
                      className={`px-2.5 py-1 text-xs font-medium rounded-md whitespace-nowrap transition-colors duration-100 cursor-pointer ${
                      minVisitsFilter === minCount
                        ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                        : 'text-zinc-500 hover:text-zinc-900'
                    }`}
                  >
                    {minCount === 1 ? 'All' : `${minCount}+`}
                  </button>
                ))}
              </div>
            </div>

            {frequentVisitors.length === 0 ? (
              <div className="flex-1 px-6 py-14 flex flex-col items-center justify-center text-center">
                <p className="text-sm font-medium text-zinc-800">
                  No students with {minVisitsFilter}+ visits in this period
                </p>
                <p className="text-xs text-zinc-500 mt-1 max-w-xs">
                  Try widening the timeframe or switching the threshold to All.
                </p>
                {minVisitsFilter > 1 && allVisitorsInRange.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMinVisitsFilter(1)}
                    className="mt-4 h-8 px-3.5 text-xs font-medium text-zinc-800 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-lg transition-colors duration-100 cursor-pointer"
                  >
                    Show all {allVisitorsInRange.length} visitors
                  </button>
                )}
              </div>
            ) : (
              <>
                <div className="divide-y divide-zinc-100 flex-1 overflow-y-auto overscroll-contain">
                  {frequentVisitors.slice(0, visibleVisitorsCount).map((item, idx) => {
                    const displayName =
                      formatStudentName(item.student.full_name) || item.student.full_name;
                    return (
                      <div
                        key={item.student.student_id}
                        className="px-5 py-3.5 hover:bg-zinc-50 transition-colors duration-75 flex items-start justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline gap-2 flex-wrap">
                            <span className="text-xs tabular-nums text-zinc-500 w-5 shrink-0">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span className="text-sm font-medium text-zinc-950">
                              {displayName}
                            </span>
                            <span className="text-xs text-zinc-500 tabular-nums">
                              {item.student.section} · Roll {item.student.roll_number}
                            </span>
                          </div>

                          <div className="mt-1 pl-7 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
                            <span className="font-semibold tabular-nums text-zinc-900">
                              {item.totalVisits} {item.totalVisits === 1 ? 'visit' : 'visits'}
                            </span>
                            {(item.doctorCaseCount > 0 || item.opdCount > 0) && (
                              <>
                                <span aria-hidden="true" className="text-zinc-300">·</span>
                                <span>
                                  {[
                                    item.visitCount > 0 ? `${item.visitCount} infirmary` : '',
                                    item.doctorCaseCount > 0 ? `${item.doctorCaseCount} doctor` : '',
                                    item.opdCount > 0 ? `${item.opdCount} OPD` : '',
                                  ]
                                    .filter(Boolean)
                                    .join(', ')}
                                </span>
                              </>
                            )}
                            <span aria-hidden="true" className="text-zinc-300">·</span>
                            <span>Last {formatShortDate(item.lastVisitDate)}</span>
                          </div>

                          {item.topReasons.length > 0 && (
                            <p className="mt-1 pl-7 text-xs text-zinc-500 truncate">
                              {item.topReasons
                                .map((r) => `${r.label.split(' / ')[0]} (${r.count})`)
                                .join(' · ')}
                            </p>
                          )}
                        </div>

                        {onSelectStudent && (
                          <button
                            type="button"
                            onClick={() => onSelectStudent(item.student)}
                            className="h-9 sm:h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 bg-zinc-100 hover:bg-zinc-200/70 rounded-lg inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors duration-75"
                          >
                            <span>Profile</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="px-5 py-2.5 border-t border-zinc-100 bg-zinc-50/70 flex items-center justify-between gap-2 shrink-0 text-xs">
                  <span className="text-zinc-500 tabular-nums">
                    Showing {Math.min(visibleVisitorsCount, frequentVisitors.length)} of{' '}
                    {frequentVisitors.length}
                  </span>
                  {visibleVisitorsCount < frequentVisitors.length && (
                    <button
                      type="button"
                      onClick={() => setVisibleVisitorsCount((c) => c + 40)}
                      className="h-8 px-2 text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-200/50 rounded-md transition-colors duration-75 cursor-pointer"
                    >
                      Load more
                    </button>
                  )}
                </div>
              </>
            )}
          </section>
        )}

        {/* PANEL 2: COMMON ISSUES & ILLNESSES */}
        {(activeView === 'both' || activeView === 'issues') && (
          <section className="bg-white rounded-2xl border border-zinc-200/80 overflow-hidden flex flex-col lg:h-[600px]">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-zinc-950 font-display truncate">
                  Common Issues
                </h2>
                <p className="text-xs text-zinc-500 mt-0.5">
                  Grouped symptoms and class-wise breakdown
                </p>
              </div>
              <span className="text-xs tabular-nums text-zinc-500 shrink-0">
                {commonIssues.length} {commonIssues.length === 1 ? 'category' : 'categories'}
              </span>
            </div>

            {commonIssues.length === 0 ? (
              <div className="flex-1 px-6 py-14 flex flex-col items-center justify-center text-center">
                <p className="text-sm font-medium text-zinc-800">
                  No health complaints recorded in this timeframe
                </p>
                <p className="text-xs text-zinc-500 mt-1 max-w-xs">
                  Recurring complaints and class patterns appear here automatically once visits are logged.
                </p>
              </div>
            ) : (
              <>
                <div className="divide-y divide-zinc-100 flex-1 overflow-y-auto overscroll-contain">
                  {commonIssues.map((issue) => {
                    const isExpanded = expandedIssueKey === issue.issueKey;

                    return (
                      <div key={issue.issueKey}>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedIssueKey(isExpanded ? null : issue.issueKey)
                          }
                          aria-expanded={isExpanded}
                          className="w-full px-5 py-3.5 text-left hover:bg-zinc-50 transition-colors duration-75 cursor-pointer"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex items-baseline justify-between gap-3">
                                <span className="text-sm font-medium text-zinc-950 truncate">
                                  {issue.label}
                                </span>
                                <span className="text-xs font-semibold text-zinc-900 tabular-nums whitespace-nowrap shrink-0">
                                  {issue.totalCases}{' '}
                                  <span className="font-normal text-zinc-500">
                                    {issue.totalCases === 1 ? 'case' : 'cases'}
                                  </span>
                                </span>
                              </div>

                              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
                                <span className="tabular-nums">
                                  {issue.uniqueStudentCount}{' '}
                                  {issue.uniqueStudentCount === 1 ? 'student' : 'students'}
                                </span>
                                {issue.recent7dCount > 0 && (
                                  <>
                                    <span aria-hidden="true" className="text-zinc-300">·</span>
                                    <span className="tabular-nums text-zinc-700">
                                      {issue.recent7dCount} in last 7d
                                    </span>
                                  </>
                                )}
                              </div>

                              <p className="mt-1 text-xs text-zinc-500 truncate">
                                {issue.classBreakdown
                                  .slice(0, 5)
                                  .map((c) => `${c.section} (${c.count})`)
                                  .join(' · ')}
                                {issue.classBreakdown.length > 5
                                  ? ` · +${issue.classBreakdown.length - 5} more`
                                  : ''}
                              </p>
                            </div>

                            <span className="text-zinc-500 mt-0.5 shrink-0">
                              {isExpanded ? (
                                <ChevronUp className="w-4 h-4" />
                              ) : (
                                <ChevronDown className="w-4 h-4" />
                              )}
                            </span>
                          </div>
                        </button>

                        {/* Clean Flat Expandable Affected Students List */}
                        {isExpanded && (
                          <div className="px-5 py-3 bg-zinc-50/70 border-t border-zinc-100">
                            <div className="text-xs font-medium text-zinc-500 mb-2">
                              Affected Students ({issue.affectedStudents.length})
                            </div>
                            <div className="divide-y divide-zinc-200/60">
                              {issue.affectedStudents.map((entry) => {
                                const studentName =
                                  formatStudentName(entry.student.full_name) ||
                                  entry.student.full_name;
                                return (
                                  <div
                                    key={entry.student.student_id}
                                    className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs"
                                  >
                                    <div className="min-w-0">
                                      <div className="flex items-baseline gap-1.5 flex-wrap">
                                        <span className="font-medium text-zinc-950">
                                          {studentName}
                                        </span>
                                        <span className="text-xs tabular-nums text-zinc-500">
                                          {entry.student.section} · Roll {entry.student.roll_number}
                                        </span>
                                      </div>
                                      <div className="text-xs text-zinc-500 mt-0.5 truncate">
                                        <span className="tabular-nums font-medium text-zinc-700">
                                          {entry.count}×
                                        </span>{' '}
                                        · Last {formatShortDate(entry.lastDate)}
                                        {entry.sampleReasons.length > 0
                                          ? ` · ${entry.sampleReasons.join(', ')}`
                                          : ''}
                                      </div>
                                    </div>

                                    {onSelectStudent && (
                                      <button
                                        type="button"
                                        onClick={() => onSelectStudent(entry.student)}
                                        className="h-8 sm:h-7 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/60 rounded-md inline-flex items-center gap-0.5 shrink-0 transition-colors duration-75 cursor-pointer"
                                      >
                                        <span>Profile</span>
                                        <ArrowUpRight className="w-3 h-3" />
                                      </button>
                                    )}
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                <div className="px-5 py-2.5 border-t border-zinc-100 bg-zinc-50/70 flex items-center justify-between gap-2 shrink-0 text-xs text-zinc-500">
                  <span className="tabular-nums">
                    {commonIssues.length} {commonIssues.length === 1 ? 'issue category' : 'issue categories'}
                  </span>
                  <span className="text-zinc-500">Click any row to inspect students</span>
                </div>
              </>
            )}
          </section>
        )}
      </div>
    </div>
  );
};
