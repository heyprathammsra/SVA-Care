import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  FileText,
  Plus,
  Upload,
  X,
  Image as ImageIcon,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Pencil,
  Trash2,
  Loader2,
  Calendar,
  Building2,
  Stethoscope,
} from 'lucide-react';
import {
  getMedicalReportImages,
  getAttachmentDisplayName,
  formatStudentName,
  type MedicalReportCategory,
  type MedicalReportRecord,
  type OpdImageAttachment,
  type StudentRecord,
} from '../utils/nurseLogic';
import { getTodayLocalDateString } from '../utils/seedData';
import { CustomSelect } from './CustomSelect';
import { DateTimePicker } from './DateTimePicker';
import { ModalDialog } from './ModalDialog';
import {
  DriveAttachmentImage as ReportImageDisplay,
  ClinicalAttachmentViewer,
  CLINICAL_FILE_ACCEPT,
  isSupportedClinicalUploadFile,
  prepareClinicalUploadFile,
} from './DriveAttachmentImage';
import { SmartAutocompleteInput, SmartAutocompleteTextarea } from './SmartAutocomplete';

export interface MedicalReportActionResult {
  ok: boolean;
  message: string;
}

const REPORT_CATEGORIES: MedicalReportCategory[] = [
  'Lab Test',
  'Prescription',
  'Scan / X-Ray',
  'Vaccination',
  'Specialist Note',
  'Discharge Summary',
  'Other',
];

const MAX_REPORT_PHOTOS = 10;

function isSafeExternalLink(url: string | undefined): boolean {
  if (!url) return false;
  return /^https:\/\/[^\s]+$/i.test(url.trim());
}

function formatReadableDate(dateStr: string | undefined): string {
  if (!dateStr) return '—';
  const clean = dateStr.slice(0, 10);
  const parts = clean.split('-');
  if (parts.length !== 3) return clean;
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  if (Number.isNaN(d.getTime())) return clean;
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

interface DraftPhotoItem extends OpdImageAttachment {
  sizeKb?: number;
}

interface StudentMedicalReportsSectionProps {
  student: StudentRecord;
  reports: MedicalReportRecord[];
  expanded: boolean;
  authToken?: string | null;
  onCreateMedicalReport: (
    report: Partial<MedicalReportRecord>
  ) => Promise<MedicalReportActionResult>;
  onUpdateMedicalReport: (
    report: Partial<MedicalReportRecord>
  ) => Promise<MedicalReportActionResult>;
  onDeleteMedicalReport: (reportId: string) => Promise<MedicalReportActionResult>;
}

export const StudentMedicalReportsSection: React.FC<StudentMedicalReportsSectionProps> = ({
  student,
  reports,
  expanded,
  authToken,
  onCreateMedicalReport,
  onUpdateMedicalReport,
  onDeleteMedicalReport,
}) => {
  const [categoryFilter, setCategoryFilter] = useState<'All' | MedicalReportCategory>('All');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingReport, setEditingReport] = useState<MedicalReportRecord | null>(null);

  // Upload / Edit Form State
  const [reportTitle, setReportTitle] = useState('');
  const [reportDate, setReportDate] = useState(getTodayLocalDateString);
  const [category, setCategory] = useState<MedicalReportCategory>('Lab Test');
  const [hospitalOrLab, setHospitalOrLab] = useState('');
  const [doctorName, setDoctorName] = useState('');
  const [summaryNotes, setSummaryNotes] = useState('');
  const [draftImages, setDraftImages] = useState<DraftPhotoItem[]>([]);
  const [compressing, setCompressing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Viewer Lightbox State
  const [viewerReportId, setViewerReportId] = useState<string | null>(null);
  const [viewerPageIndex, setViewerPageIndex] = useState(0);
  const [viewerMode, setViewerMode] = useState<'single' | 'all'>('single');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const studentReports = useMemo(() => {
    return reports
      .filter((r) => r.student_id === student.student_id)
      .sort((a, b) =>
        (b.report_date || b.created_at || '').localeCompare(a.report_date || a.created_at || '')
      );
  }, [reports, student.student_id]);

  const filteredReports = useMemo(() => {
    if (categoryFilter === 'All') return studentReports;
    return studentReports.filter((r) => r.category === categoryFilter);
  }, [studentReports, categoryFilter]);

  const viewerReport = useMemo(
    () => studentReports.find((r) => r.report_id === viewerReportId) || null,
    [studentReports, viewerReportId]
  );

  // Reset modal & filters when switching students
  useEffect(() => {
    setCategoryFilter('All');
    setViewerReportId(null);
    setConfirmDeleteId(null);
    setDeleteError('');
    setModalOpen(false);
  }, [student.student_id]);

  // Keyboard arrow stepping inside multi-page report viewer
  useEffect(() => {
    if (!viewerReport || viewerMode !== 'single') return;
    const allImgs = getMedicalReportImages(viewerReport);
    if (allImgs.length <= 1) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')) {
        return;
      }
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setViewerPageIndex((prev) => (prev <= 0 ? allImgs.length - 1 : prev - 1));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setViewerPageIndex((prev) => (prev >= allImgs.length - 1 ? 0 : prev + 1));
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [viewerReport, viewerMode]);

  const openCreateModal = () => {
    setEditingReport(null);
    setReportTitle('');
    setReportDate(getTodayLocalDateString());
    setCategory('Lab Test');
    setHospitalOrLab('');
    setDoctorName('');
    setSummaryNotes('');
    setDraftImages([]);
    setFormError('');
    setModalOpen(true);
  };

  const openEditModal = (report: MedicalReportRecord) => {
    setEditingReport(report);
    setReportTitle(report.report_title);
    setReportDate(report.report_date ? report.report_date.slice(0, 10) : getTodayLocalDateString());
    setCategory(report.category || 'Lab Test');
    setHospitalOrLab(report.hospital_or_lab || '');
    setDoctorName(report.doctor_name || '');
    setSummaryNotes(report.summary_notes || '');
    setDraftImages(
      getMedicalReportImages(report).map((img) => ({
        drive_file_id: img.drive_file_id,
        image_url: img.image_url,
        image_data_url: img.image_data_url,
        label: img.label,
        mime_type: img.mime_type,
        file_name: img.file_name,
      }))
    );
    setFormError('');
    setModalOpen(true);
  };

  const handleSelectFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    const remainingSlots = MAX_REPORT_PHOTOS - draftImages.length;
    if (remainingSlots <= 0) {
      setFormError(`Maximum ${MAX_REPORT_PHOTOS} files allowed per medical report.`);
      return;
    }

    const validFiles = files.filter((f) => isSupportedClinicalUploadFile(f));
    if (validFiles.length === 0) {
      setFormError('Please select valid files (JPG, PNG, WebP, PDF, or Word .doc / .docx).');
      return;
    }

    const filesToProcess = validFiles.slice(0, remainingSlots);
    const skippedCount = validFiles.length - filesToProcess.length;
    setFormError('');
    setCompressing(true);

    try {
      const processed: DraftPhotoItem[] = [];
      for (const file of filesToProcess) {
        const res = await prepareClinicalUploadFile(file, 1400, 0.8);
        processed.push({
          image_data_url: res.dataUrl,
          sizeKb: res.sizeKb,
          mime_type: res.mimeType,
          file_name: res.fileName,
          label: res.label,
        });
      }
      setDraftImages((prev) => [...prev, ...processed]);
      if (skippedCount > 0) {
        setFormError(
          `Attached ${filesToProcess.length} file(s). Maximum ${MAX_REPORT_PHOTOS} files per report (${skippedCount} extra skipped).`
        );
      }
    } catch (err) {
      setFormError(
        err instanceof Error ? err.message : 'Unable to process the selected report file.'
      );
    } finally {
      setCompressing(false);
    }
  };

  const handleSubmitReport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reportTitle.trim()) {
      setFormError('Please enter a report title (e.g., CBC Blood Test, Dental Checkup).');
      return;
    }
    if (!reportDate.trim()) {
      setFormError('Please select a report date.');
      return;
    }
    if (draftImages.length === 0) {
      setFormError('Please attach at least one report photo, PDF, or Word document.');
      return;
    }

    setFormError('');
    setSaving(true);
    try {
      const cleanedImages: OpdImageAttachment[] = draftImages.map(
        ({ drive_file_id, image_url, image_data_url, label, mime_type, file_name }) => ({
          drive_file_id,
          image_url,
          image_data_url,
          label,
          mime_type,
          file_name,
        })
      );
      const firstImg = cleanedImages[0];
      const payload: Partial<MedicalReportRecord> = {
        ...(editingReport ? { report_id: editingReport.report_id } : {}),
        student_id: student.student_id,
        report_date: reportDate || getTodayLocalDateString(),
        report_title: reportTitle.trim(),
        category,
        hospital_or_lab: hospitalOrLab.trim() || undefined,
        doctor_name: doctorName.trim() || undefined,
        summary_notes: summaryNotes.trim() || undefined,
        drive_file_id: firstImg?.drive_file_id,
        image_url: firstImg?.image_url,
        image_data_url: firstImg?.image_data_url,
        images: cleanedImages,
      };

      const res = editingReport
        ? await onUpdateMedicalReport(payload)
        : await onCreateMedicalReport(payload);

      if (res.ok) {
        setModalOpen(false);
      } else {
        setFormError(res.message || 'Unable to save medical report.');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmDelete = async (reportId: string) => {
    setDeleting(true);
    setDeleteError('');
    try {
      const res = await onDeleteMedicalReport(reportId);
      if (res.ok) {
        setConfirmDeleteId(null);
        setDeleteError('');
        if (viewerReportId === reportId) {
          setViewerReportId(null);
        }
      } else {
        setDeleteError(res.message || 'Unable to delete medical report. Please try again.');
      }
    } catch (err) {
      setDeleteError(
        err instanceof Error ? err.message : 'Unable to delete medical report. Please try again.'
      );
    } finally {
      setDeleting(false);
    }
  };

  const openReportViewer = (report: MedicalReportRecord, startIdx = 0) => {
    setViewerReportId(report.report_id);
    setViewerPageIndex(startIdx);
    setViewerMode('single');
    setConfirmDeleteId(null);
    setDeleteError('');
  };

  const displayStudentName = formatStudentName(student.full_name) || student.full_name;

  return (
    <>
      <div className="bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-zinc-100">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-zinc-700" />
            <h2 className="text-base font-semibold text-zinc-950 font-display">
              Medical Reports ({studentReports.length})
            </h2>
          </div>
          <button
            type="button"
            onClick={openCreateModal}
            className="h-9 sm:h-8 px-2.5 sm:px-2 -mr-1.5 text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg flex items-center gap-1 transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Upload Report
          </button>
        </div>

        {/* Category Filter Strip when viewing full Medical Reports tab and reports exist */}
        {expanded && studentReports.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto sm:flex-wrap no-scrollbar pb-1">
            {(['All', ...REPORT_CATEGORIES] as const).map((cat) => {
              const count =
                cat === 'All'
                  ? studentReports.length
                  : studentReports.filter((r) => r.category === cat).length;
              if (cat !== 'All' && count === 0) return null;
              const isSelected = categoryFilter === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1 text-xs font-medium rounded-lg whitespace-nowrap transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-zinc-900 text-white'
                      : 'bg-zinc-100/80 text-zinc-600 hover:text-zinc-900 hover:bg-zinc-200/70'
                  }`}
                >
                  {cat} ({count})
                </button>
              );
            })}
          </div>
        )}

        {filteredReports.length === 0 ? (
          <div className="py-3 space-y-2.5">
            <p className="text-xs text-zinc-500">
              {studentReports.length === 0
                ? 'No medical reports or lab documents uploaded for this student yet.'
                : `No reports matching category "${categoryFilter}".`}
            </p>
            {studentReports.length === 0 && (
              <button
                type="button"
                onClick={openCreateModal}
                className="h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload First Report
              </button>
            )}
          </div>
        ) : (
          <div className="divide-y divide-zinc-100">
            {filteredReports.map((report) => {
              const imgs = getMedicalReportImages(report);
              const primaryAttachment = imgs[0];
              const pageCount = imgs.length;

              return (
                <div
                  key={report.report_id}
                  role="button"
                  tabIndex={0}
                  onClick={() => openReportViewer(report, 0)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openReportViewer(report, 0);
                    }
                  }}
                  className="group py-3 first:pt-0 last:pb-0 flex items-start justify-between gap-3 hover:bg-zinc-50/70 -mx-2 px-2 rounded-xl transition-colors cursor-pointer select-none"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    {/* Thumbnail */}
                    <div className="relative w-12 h-12 rounded-xl overflow-hidden border border-zinc-200/90 bg-zinc-50 shrink-0">
                      <ReportImageDisplay
                        attachment={primaryAttachment}
                        authToken={authToken}
                        alt={report.report_title}
                        className="w-full h-full object-cover"
                      />
                      {pageCount > 1 && (
                        <span className="absolute bottom-0.5 right-0.5 px-1 text-[11px] font-semibold tabular-nums bg-zinc-900/80 text-white rounded leading-tight">
                          +{pageCount - 1}
                        </span>
                      )}
                    </div>

                    {/* Report Summary */}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <p className="text-xs sm:text-sm font-semibold text-zinc-900 group-hover:text-zinc-700 transition-colors truncate">
                        {report.report_title}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500">
                        <span className="font-medium text-zinc-700">{report.category}</span>
                        <span className="text-zinc-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="tabular-nums">{formatReadableDate(report.report_date)}</span>
                        <span className="text-zinc-300" aria-hidden="true">
                          ·
                        </span>
                        <span className="tabular-nums">
                          {pageCount} {pageCount === 1 ? 'file' : 'files'}
                        </span>
                      </div>
                      {(report.hospital_or_lab || report.doctor_name) && (
                        <p className="text-xs text-zinc-500 truncate">
                          {[report.hospital_or_lab, report.doctor_name ? `Dr. ${report.doctor_name}` : '']
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                      {expanded && report.summary_notes && (
                        <p className="text-xs text-zinc-600 line-clamp-2 pt-0.5 leading-relaxed">
                          {report.summary_notes}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Quick Actions */}
                  <div className="flex items-center gap-1 shrink-0 pt-0.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditModal(report);
                      }}
                      title="Edit report details or photos"
                      aria-label={`Edit ${report.report_title}`}
                      className="w-9 h-9 sm:w-8 sm:h-8 flex items-center justify-center text-zinc-500 hover:text-zinc-900 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Upload / Edit Medical Report Modal */}
      <ModalDialog
        open={modalOpen}
        onClose={() => {
          if (!saving) setModalOpen(false);
        }}
        title={editingReport ? 'Edit Medical Report' : 'Upload Medical Report'}
        titleId="medical-report-form-title"
        subtitle={`${displayStudentName} · ${student.section} · Roll #${student.roll_number}`}
        icon={<FileText className="w-4 h-4 text-zinc-700" />}
        maxWidthClass="max-w-lg"
        footer={
          <>
            <button
              type="button"
              disabled={saving}
              onClick={() => setModalOpen(false)}
              className="h-9 px-3.5 text-xs font-medium text-zinc-600 bg-white border border-zinc-200/90 hover:bg-zinc-100 rounded-xl transition-colors cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="student-medical-report-form"
              disabled={saving || compressing}
              className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              {(saving || compressing) && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>
                {compressing
                  ? 'Processing files...'
                  : saving
                    ? 'Saving & archiving...'
                    : editingReport
                      ? 'Save Changes'
                      : 'Save Report'}
              </span>
            </button>
          </>
        }
      >
        <form id="student-medical-report-form" noValidate onSubmit={handleSubmitReport} className="space-y-4">
          {formError && (
            <div className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700">
              {formError}
            </div>
          )}

          <div>
            <label
              htmlFor="medical-report-title"
              className="block text-xs font-semibold text-zinc-700 mb-1.5"
            >
              Report Title *
            </label>
            <SmartAutocompleteInput
              id="medical-report-title"
              domain="report_title"
              value={reportTitle}
              onValueChange={setReportTitle}
              placeholder="e.g. Complete Blood Count (CBC), Dental Checkup, Eye Prescription"
              className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="medical-report-date"
                className="block text-xs font-semibold text-zinc-700 mb-1.5"
              >
                Report Date *
              </label>
              <DateTimePicker
                id="medical-report-date"
                mode="date"
                ariaLabel="Report Date"
                value={reportDate}
                onChange={setReportDate}
                required
              />
            </div>

            <div>
              <label
                htmlFor="medical-report-category"
                className="block text-xs font-semibold text-zinc-700 mb-1.5"
              >
                Category *
              </label>
              <CustomSelect
                id="medical-report-category"
                ariaLabel="Medical report category"
                variant="subtle"
                value={category}
                onChange={(val) => setCategory(val as MedicalReportCategory)}
                options={REPORT_CATEGORIES.map((c) => ({ value: c, label: c }))}
                className="w-full"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label
                htmlFor="medical-report-lab"
                className="block text-xs font-semibold text-zinc-700 mb-1.5"
              >
                Hospital / Diagnostic Lab
              </label>
              <SmartAutocompleteInput
                id="medical-report-lab"
                domain="hospital"
                value={hospitalOrLab}
                onValueChange={setHospitalOrLab}
                placeholder="Optional lab or clinic name"
                className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>

            <div>
              <label
                htmlFor="medical-report-doctor"
                className="block text-xs font-semibold text-zinc-700 mb-1.5"
              >
                Doctor Name
              </label>
              <SmartAutocompleteInput
                id="medical-report-doctor"
                domain="doctor"
                value={doctorName}
                onValueChange={setDoctorName}
                placeholder="Optional physician name"
                className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="medical-report-notes"
              className="block text-xs font-semibold text-zinc-700 mb-1.5"
            >
              Summary / Findings Notes
            </label>
            <SmartAutocompleteTextarea
              id="medical-report-notes"
              domain={['notes', 'observation']}
              rows={2}
              value={summaryNotes}
              onValueChange={setSummaryNotes}
              placeholder="Optional key findings, follow-up date, or nurse notes"
              className="w-full p-3 text-xs bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>

          {/* Report File Attachments (Images, PDF, Word) */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-zinc-700">
                Report Files — Photos, PDF or Word ({draftImages.length}/{MAX_REPORT_PHOTOS}) *
              </span>
              {draftImages.length > 0 && draftImages.length < MAX_REPORT_PHOTOS && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="text-xs font-medium text-zinc-700 hover:text-zinc-950 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add More Files
                </button>
              )}
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept={CLINICAL_FILE_ACCEPT}
              multiple
              onChange={handleSelectFiles}
              className="hidden"
            />

            {draftImages.length === 0 ? (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={compressing}
                className="w-full py-6 px-4 rounded-xl border border-dashed border-zinc-300 bg-zinc-50/70 hover:bg-zinc-100/80 transition-colors flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer"
              >
                <Upload className="w-5 h-5 text-zinc-500" />
                <span className="text-xs font-semibold text-zinc-800">
                  Tap to select photos, PDF, or Word documents
                </span>
                <span className="text-xs text-zinc-500">
                  Supports JPG, PNG, WebP, PDF, and Word (.doc, .docx) up to {MAX_REPORT_PHOTOS} files per report (saved to Google Drive)
                </span>
              </button>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {draftImages.map((img, idx) => {
                  const displayName = getAttachmentDisplayName(img, idx);
                  return (
                    <div
                      key={`${img.drive_file_id || img.image_url || 'draft'}-${idx}`}
                      className="relative rounded-xl border border-zinc-200/90 bg-zinc-50 overflow-hidden"
                    >
                      <div className="aspect-[4/3] w-full bg-white overflow-hidden">
                        <ReportImageDisplay
                          attachment={img}
                          authToken={authToken}
                          alt={displayName}
                          className="w-full h-full object-cover"
                        />
                      </div>
                      <div className="px-2 py-1.5 flex items-center justify-between gap-1 text-xs text-zinc-600 bg-white border-t border-zinc-100">
                        <span className="truncate font-medium tabular-nums" title={displayName}>
                          {displayName}
                          {img.sizeKb ? ` · ${img.sizeKb} KB` : ''}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setDraftImages((prev) => prev.filter((_, pIdx) => pIdx !== idx))
                          }
                          aria-label={`Remove attachment ${idx + 1}`}
                          className="w-7 h-7 sm:w-6 sm:h-6 shrink-0 flex items-center justify-center text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-md cursor-pointer transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </form>
      </ModalDialog>

      {/* Multi-Page Medical Report Viewer Modal */}
      <ModalDialog
        open={Boolean(viewerReport)}
        onClose={() => {
          setViewerReportId(null);
          setConfirmDeleteId(null);
          setDeleteError('');
        }}
        title={viewerReport?.report_title || 'Medical Report'}
        titleId="medical-report-viewer-title"
        subtitle={
          viewerReport
            ? `${displayStudentName} · ${viewerReport.category} · ${formatReadableDate(viewerReport.report_date)}`
            : undefined
        }
        icon={<FileText className="w-4 h-4 text-zinc-700" />}
        maxWidthClass="max-w-2xl"
        footer={
          viewerReport ? (
            confirmDeleteId === viewerReport.report_id ? (
              <div className="w-full space-y-2">
                {deleteError && (
                  <p role="alert" className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-1.5">
                    {deleteError}
                  </p>
                )}
                <div className="w-full flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-rose-700">
                    Delete this medical report permanently?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => {
                        setConfirmDeleteId(null);
                        setDeleteError('');
                      }}
                      className="h-9 px-3 text-xs font-medium text-zinc-600 bg-white border border-zinc-200 rounded-xl hover:bg-zinc-50 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={deleting}
                      onClick={() => void handleConfirmDelete(viewerReport.report_id)}
                      className="h-9 px-3.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                    >
                      {deleting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      Confirm Delete
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="w-full flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      const target = viewerReport;
                      setViewerReportId(null);
                      openEditModal(target);
                    }}
                    className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(viewerReport.report_id)}
                    className="h-9 px-3 text-xs font-medium text-rose-600 bg-white border border-zinc-200/90 hover:bg-rose-50 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setViewerReportId(null)}
                  className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl cursor-pointer"
                >
                  Close
                </button>
              </div>
            )
          ) : undefined
        }
      >
        {viewerReport &&
          (() => {
            const allImgs = getMedicalReportImages(viewerReport);
            const safeIdx = Math.min(viewerPageIndex, Math.max(0, allImgs.length - 1));
            const activeImg = allImgs[safeIdx];
            const activeDriveLink = isSafeExternalLink(activeImg?.image_url)
              ? activeImg?.image_url
              : activeImg?.drive_file_id
                ? `https://drive.google.com/file/d/${encodeURIComponent(activeImg.drive_file_id)}/view`
                : undefined;

            return (
              <div className="space-y-3.5">
                {/* Metadata Strip */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 p-3 rounded-xl bg-zinc-50 border border-zinc-200/70 text-xs">
                  <div className="flex items-center gap-2 text-zinc-700">
                    <Calendar className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span className="tabular-nums font-medium">
                      {formatReadableDate(viewerReport.report_date)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-zinc-700 truncate">
                    <Building2 className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span className="truncate">
                      {viewerReport.hospital_or_lab || 'Lab / clinic not specified'}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-zinc-700 truncate">
                    <Stethoscope className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
                    <span className="truncate">
                      {viewerReport.doctor_name ? `Dr. ${viewerReport.doctor_name}` : 'Doctor not listed'}
                    </span>
                  </div>
                </div>

                {viewerReport.summary_notes && (
                  <p className="text-xs text-zinc-700 leading-relaxed bg-white px-3 py-2 rounded-xl border border-zinc-200/70">
                    {viewerReport.summary_notes}
                  </p>
                )}

                {/* Multi-page controls */}
                {allImgs.length > 1 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-zinc-600 tabular-nums">
                    <div className="flex items-center gap-2">
                      <span>
                        {viewerMode === 'all'
                          ? `All ${allImgs.length} Pages`
                          : `Page ${safeIdx + 1} of ${allImgs.length}`}
                      </span>
                      <div className="inline-flex items-center p-0.5 rounded-lg bg-zinc-100 border border-zinc-200/80">
                        <button
                          type="button"
                          onClick={() => setViewerMode('single')}
                          className={`h-8 sm:h-7 px-2.5 text-xs rounded-md transition-colors cursor-pointer ${
                            viewerMode === 'single'
                              ? 'bg-white text-zinc-900 shadow-2xs'
                              : 'text-zinc-500 hover:text-zinc-900'
                          }`}
                        >
                          Single Page
                        </button>
                        <button
                          type="button"
                          onClick={() => setViewerMode('all')}
                          className={`h-8 sm:h-7 px-2.5 text-xs rounded-md transition-colors cursor-pointer ${
                            viewerMode === 'all'
                              ? 'bg-white text-zinc-900 shadow-2xs'
                              : 'text-zinc-500 hover:text-zinc-900'
                          }`}
                        >
                          All Pages ({allImgs.length})
                        </button>
                      </div>
                    </div>

                    {viewerMode === 'single' && (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setViewerPageIndex((prev) =>
                              prev <= 0 ? allImgs.length - 1 : prev - 1
                            )
                          }
                          className="h-8 px-2.5 rounded-lg border border-zinc-200/90 bg-white hover:bg-zinc-50 text-zinc-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ArrowLeft className="w-3.5 h-3.5" />
                          <span>Prev</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setViewerPageIndex((prev) =>
                              prev >= allImgs.length - 1 ? 0 : prev + 1
                            )
                          }
                          className="h-8 px-2.5 rounded-lg border border-zinc-200/90 bg-white hover:bg-zinc-50 text-zinc-700 inline-flex items-center gap-1 cursor-pointer"
                        >
                          <span>Next</span>
                          <ArrowRight className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* Main Image Canvas (Single Page vs All Pages stacked gallery) */}
                {viewerMode === 'all' && allImgs.length > 1 ? (
                  <div className="space-y-3 max-h-[58vh] overflow-y-auto pr-1">
                    {allImgs.map((img, idx) => {
                      const pageDriveLink = isSafeExternalLink(img.image_url)
                        ? img.image_url
                        : img.drive_file_id
                          ? `https://drive.google.com/file/d/${encodeURIComponent(img.drive_file_id)}/view`
                          : undefined;
                      return (
                        <div
                          key={`${img.drive_file_id || img.image_url || 'all-page'}-${idx}`}
                          className="rounded-xl overflow-hidden border border-zinc-200/90 bg-zinc-900/5"
                        >
                          <div className="px-3 py-1.5 bg-white border-b border-zinc-100 flex items-center justify-between text-xs font-medium text-zinc-600 tabular-nums">
                            <span>
                              Page {idx + 1} of {allImgs.length}
                              {img.label ? ` · ${img.label}` : ''}
                            </span>
                            {pageDriveLink && (
                              <a
                                href={pageDriveLink}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-zinc-700 hover:text-zinc-950"
                              >
                                <ExternalLink className="w-3 h-3" />
                                Drive
                              </a>
                            )}
                          </div>
                          <div className="flex items-center justify-center p-2 bg-zinc-50 min-h-[200px]">
                            <ClinicalAttachmentViewer
                              attachment={img}
                              authToken={authToken}
                              alt={`${viewerReport.report_title} file ${idx + 1}`}
                              imageClassName="max-h-[52vh] w-auto object-contain rounded"
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <>
                    <div className="rounded-xl overflow-hidden border border-zinc-200/90 bg-zinc-900/5 flex items-center justify-center min-h-[240px] max-h-[62vh]">
                      {activeImg ? (
                        <ClinicalAttachmentViewer
                          attachment={activeImg}
                          authToken={authToken}
                          alt={`${viewerReport.report_title} file ${safeIdx + 1}`}
                          imageClassName="max-h-[56vh] w-auto object-contain"
                        />
                      ) : (
                        <div className="py-12 text-center text-zinc-500 text-xs flex flex-col items-center gap-2">
                          <ImageIcon className="w-8 h-8" />
                          <span>Preview unavailable</span>
                        </div>
                      )}
                    </div>

                    {/* Page Thumbnails */}
                    {allImgs.length > 1 && (
                      <div className="flex items-center gap-2 overflow-x-auto pb-1">
                        {allImgs.map((img, idx) => {
                          const isCurrent = idx === safeIdx;
                          return (
                            <button
                              key={`${img.drive_file_id || img.image_url || 'thumb'}-${idx}`}
                              type="button"
                              aria-label={`View page ${idx + 1} of ${allImgs.length}`}
                              aria-pressed={isCurrent}
                              onClick={() => setViewerPageIndex(idx)}
                              className={`relative w-14 h-14 rounded-lg overflow-hidden border-2 shrink-0 cursor-pointer transition-all ${
                                isCurrent
                                  ? 'border-zinc-900'
                                  : 'border-zinc-200 opacity-75 hover:opacity-100'
                              }`}
                            >
                              <ReportImageDisplay
                                attachment={img}
                                authToken={authToken}
                                alt={`Thumbnail ${idx + 1}`}
                                className="w-full h-full object-cover bg-white"
                              />
                              <span className="absolute bottom-0.5 right-0.5 px-1 text-[11px] font-semibold tabular-nums bg-zinc-900/75 text-white rounded leading-tight">
                                {idx + 1}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </>
                )}

                {/* Drive Link / Sync Status */}
                <div className="flex items-center justify-between gap-2 pt-0.5 text-xs">
                  {activeDriveLink ? (
                    <a
                      href={activeDriveLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-white border border-zinc-200/90 text-zinc-700 hover:bg-zinc-50 font-medium"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open Original in Google Drive
                    </a>
                  ) : (
                    <span className="text-zinc-500">
                      Saved locally (pending Google Drive sync)
                    </span>
                  )}
                  <span className="text-zinc-500">
                    Uploaded by {viewerReport.recorded_by || 'School Nurse'}
                  </span>
                </div>
              </div>
            );
          })()}
      </ModalDialog>
    </>
  );
};
