import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  ImagePlus,
  Image as ImageIcon,
  X,
  Printer,
  Download,
  FileText,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import {
  buildStoreBillsCsv,
  downloadTextFile,
  formatStoreDateOnly,
  getStoreTodayDate,
  type StoreBillRecord,
  type StoreDatabase,
} from '../utils/storeLogic';
import {
  downloadStoreExcelReport,
  exportStoreBillsPdf,
} from '../utils/storeReportExport';
import { StoreSmartSelect } from './StoreSmartSelect';
import { DateTimePicker } from './DateTimePicker';
import { ModalDialog } from './ModalDialog';
import { computeSimilarSpellingScore } from '../utils/smartAutocomplete';

interface StoreBillsTabProps {
  db: StoreDatabase;
  authToken: string;
  onMutate: (
    action: string,
    payload: Record<string, unknown>
  ) => Promise<{ ok: boolean; message: string }>;
  onOpenSlip: (slipId: string) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

function extractStoreDriveId(bill: Pick<StoreBillRecord, 'drive_file_id' | 'image_url'> | null | undefined): string | undefined {
  const direct = bill?.drive_file_id?.trim();
  if (direct && /^[a-zA-Z0-9_-]{10,120}$/.test(direct)) return direct;
  const url = bill?.image_url?.trim();
  if (!url) return undefined;
  const q = url.match(/[?&]id=([a-zA-Z0-9_-]{10,120})/);
  if (q) return q[1];
  const p = url.match(/\/file\/d\/([a-zA-Z0-9_-]{10,120})/);
  return p ? p[1] : undefined;
}

function hasStoreBillPhoto(bill: Pick<StoreBillRecord, 'image_data_url' | 'drive_file_id' | 'image_url'> | null | undefined): boolean {
  if (!bill) return false;
  return Boolean(bill.image_data_url || extractStoreDriveId(bill) || bill.image_url);
}

function useResolvedStoreBillSrc(
  bill: Pick<StoreBillRecord, 'image_data_url' | 'drive_file_id' | 'image_url'> | null | undefined,
  authToken: string
): string | null {
  const [resolvedUrl, setResolvedUrl] = useState<string | null>(null);
  const dataUrl = bill?.image_data_url?.trim() || '';
  const driveId = extractStoreDriveId(bill);
  const directHttpUrl =
    bill?.image_url && /^https:\/\/[^\s]+$/i.test(bill.image_url.trim())
      ? bill.image_url.trim()
      : '';

  useEffect(() => {
    if (dataUrl) {
      setResolvedUrl(dataUrl);
      return;
    }
    if (!driveId || !authToken) {
      setResolvedUrl(directHttpUrl || null);
      return;
    }

    let cancelled = false;
    let objectUrl: string | null = null;
    const controller = new AbortController();

    (async () => {
      try {
        const res = await fetch(`/api/store/drive-image/${encodeURIComponent(driveId)}`, {
          headers: { Authorization: `Bearer ${authToken}` },
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Image fetch failed');
        const blob = await res.blob();
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setResolvedUrl(objectUrl);
      } catch {
        if (!cancelled) {
          setResolvedUrl(
            `https://drive.google.com/thumbnail?id=${encodeURIComponent(driveId)}&sz=w1600`
          );
        }
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [dataUrl, driveId, directHttpUrl, authToken]);

  return resolvedUrl;
}

const StoreBillImage: React.FC<{
  bill: Pick<StoreBillRecord, 'image_data_url' | 'drive_file_id' | 'image_url'>;
  authToken: string;
  alt: string;
  className: string;
}> = ({ bill, authToken, alt, className }) => {
  const src = useResolvedStoreBillSrc(bill, authToken);
  const [errored, setErrored] = useState(false);

  useEffect(() => {
    setErrored(false);
  }, [src]);

  if (!src || errored) {
    return (
      <div className={`${className} flex items-center justify-center bg-zinc-100 text-zinc-400`}>
        <ImageIcon className="w-4 h-4" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      className={className}
      onError={() => setErrored(true)}
    />
  );
};

function compressBillImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image'));
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return reject(new Error('Canvas error'));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const StoreBillsTab: React.FC<StoreBillsTabProps> = ({
  db,
  authToken,
  onMutate,
  onOpenSlip,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [docFilter, setDocFilter] = useState<'ALL' | 'PHOTO' | 'LINKED'>('ALL');
  const [editingBill, setEditingBill] = useState<StoreBillRecord | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [previewBill, setPreviewBill] = useState<StoreBillRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StoreBillRecord | null>(null);

  const [billNumber, setBillNumber] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [billDate, setBillDate] = useState(() => getStoreTodayDate());
  const [category, setCategory] = useState(db.settings.categories[0] || 'General Supplies');
  const [notes, setNotes] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [clearImage, setClearImage] = useState(false);
  const [billModalError, setBillModalError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [exportBusy, setExportBusy] = useState<'pdf' | 'xlsx' | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const billCategoryOptions = useMemo(() => {
    const set = new Set<string>(db.settings.categories);
    for (const it of db.items) if (it.category?.trim()) set.add(it.category.trim());
    return Array.from(set).map((c) => ({ value: c, label: c }));
  }, [db.settings.categories, db.items]);

  const previewSrc = useResolvedStoreBillSrc(previewBill, authToken);

  const summary = useMemo(() => {
    const currentMonth = getStoreTodayDate().slice(0, 7);
    const totalRecords = db.bills.length;
    const withPhotoCount = db.bills.filter((b) => hasStoreBillPhoto(b)).length;
    const linkedCount = db.bills.filter((b) => Boolean(b.slip_id)).length;
    const thisMonthCount = db.bills.filter(
      (b) => String(b.bill_date || '').slice(0, 7) === currentMonth
    ).length;
    return { totalRecords, withPhotoCount, linkedCount, thisMonthCount };
  }, [db.bills]);

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.bills.filter((bill) => {
      if (docFilter === 'PHOTO' && !hasStoreBillPhoto(bill)) return false;
      if (docFilter === 'LINKED' && !bill.slip_id) return false;
      if (q) {
        return Math.max(
          computeSimilarSpellingScore(q, bill.bill_id),
          computeSimilarSpellingScore(q, bill.bill_number),
          computeSimilarSpellingScore(q, bill.vendor_name),
          computeSimilarSpellingScore(q, bill.category),
          computeSimilarSpellingScore(q, bill.notes || ''),
          computeSimilarSpellingScore(q, bill.slip_id || '')
        ) > 0;
      }
      return true;
    });
  }, [db.bills, search, docFilter]);

  const openCreate = () => {
    setEditingBill(null);
    setBillNumber('');
    setVendorName('');
    setBillDate(getStoreTodayDate());
    setCategory(db.settings.categories[0] || 'General Supplies');
    setNotes('');
    setImageDataUrl('');
    setClearImage(false);
    setBillModalError(null);
    setShowModal(true);
  };

  const openEdit = (bill: StoreBillRecord) => {
    setEditingBill(bill);
    setBillNumber(bill.bill_number);
    setVendorName(bill.vendor_name);
    setBillDate(bill.bill_date);
    setCategory(bill.category);
    setNotes(bill.notes || '');
    setImageDataUrl(bill.image_data_url || '');
    setClearImage(false);
    setBillModalError(null);
    setShowModal(true);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressBillImage(file);
      setImageDataUrl(compressed);
      setClearImage(false);
    } catch {
      onToast('error', 'Could not read receipt photo.');
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setBillModalError(null);
    if (!billNumber.trim() && !vendorName.trim()) {
      setBillModalError('Enter a challan/receipt number or vendor name.');
      return;
    }
    setSaving(true);
    try {
      const res = await onMutate('upsertBill', {
        bill: {
          bill_id: editingBill?.bill_id,
          bill_number: billNumber.trim(),
          vendor_name: vendorName.trim(),
          bill_date: billDate,
          category: category.trim() || 'General Supplies',
          total_amount: editingBill?.total_amount ?? 0,
          payment_status: editingBill?.payment_status ?? 'Recorded',
          notes: notes.trim(),
          image_data_url: imageDataUrl || undefined,
          clear_image: clearImage,
        },
      });
      if (!res.ok) {
        setBillModalError(res.message);
        return;
      }
      onToast('success', res.message);
      setShowModal(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteBill = async () => {
    if (!deleteTarget) return;
    setSaving(true);
    try {
      const res = await onMutate('deleteBill', { bill_id: deleteTarget.bill_id });
      if (!res.ok) {
        onToast('error', res.message);
        return;
      }
      onToast('success', res.message);
      setDeleteTarget(null);
    } finally {
      setSaving(false);
    }
  };

  const handleExportCsv = () => {
    const csv = buildStoreBillsCsv(filteredBills);
    downloadTextFile(
      `school-store-receipts-${new Date().toISOString().slice(0, 10)}.csv`,
      `\uFEFF${csv}`,
      'text/csv;charset=utf-8'
    );
    onToast('success', `Exported ${filteredBills.length} receipt${filteredBills.length === 1 ? '' : 's'} to CSV.`);
  };

  const handleExportPdf = async () => {
    setExportBusy('pdf');
    try {
      const filename = await exportStoreBillsPdf(db, filteredBills);
      onToast('success', `Downloaded PDF: ${filename}`);
    } catch {
      onToast('error', 'Unable to generate Store Receipts PDF right now.');
    } finally {
      setExportBusy(null);
    }
  };

  const handleExportExcel = async () => {
    setExportBusy('xlsx');
    try {
      const res = await downloadStoreExcelReport(authToken, 'Bills');
      onToast(res.ok ? 'success' : 'error', res.message);
    } finally {
      setExportBusy(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold font-display text-zinc-950 tracking-tight">
            Receipts &amp; Challans
          </h1>
          <p className="text-sm text-zinc-500 mt-0.5 tabular-nums">
            Delivery challans and receipt photos linked from incoming stock entries.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={exportBusy !== null || filteredBills.length === 0}
            title="Download Receipts Register as PDF"
            className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            {exportBusy === 'pdf' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500" />
            ) : (
              <FileText className="w-3.5 h-3.5 text-zinc-500" />
            )}
            PDF
          </button>
          <button
            type="button"
            onClick={() => void handleExportExcel()}
            disabled={exportBusy !== null || db.bills.length === 0}
            title="Download Receipts Register as Excel (.xlsx)"
            className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            {exportBusy === 'xlsx' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin text-zinc-500" />
            ) : (
              <Download className="w-3.5 h-3.5 text-zinc-500" />
            )}
            Excel
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filteredBills.length === 0}
            title="Download filtered rows as CSV"
            className="h-9 px-3 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-zinc-500" />
            CSV
          </button>
          <button
            type="button"
            onClick={openCreate}
            className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 stroke-[2.25]" />
            Add Receipt
          </button>
        </div>
      </div>

      {/* Single-Surface Summary Strip */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x divide-zinc-100 overflow-hidden">
        <button
          type="button"
          onClick={() => setDocFilter('ALL')}
          className={`p-4 text-left transition-colors cursor-pointer ${
            docFilter === 'ALL' ? 'bg-zinc-50/80' : 'hover:bg-zinc-50/60'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">Total records</div>
          <div className="text-2xl font-medium font-mono text-slate-900 tabular-nums mt-1 leading-none">
            {summary.totalRecords}
          </div>
        </button>
        <button
          type="button"
          onClick={() => setDocFilter((prev) => (prev === 'PHOTO' ? 'ALL' : 'PHOTO'))}
          className={`p-4 text-left transition-colors cursor-pointer ${
            docFilter === 'PHOTO' ? 'bg-[#ECF8F1]' : 'hover:bg-[#F8FAFB]/70'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">With photo</div>
          <div className="text-2xl font-medium font-mono text-slate-900 tabular-nums mt-1 leading-none">
            {summary.withPhotoCount}
          </div>
        </button>
        <button
          type="button"
          onClick={() => setDocFilter((prev) => (prev === 'LINKED' ? 'ALL' : 'LINKED'))}
          className={`p-4 text-left transition-colors cursor-pointer ${
            docFilter === 'LINKED' ? 'bg-[#ECF8F1]' : 'hover:bg-[#F8FAFB]/70'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">Linked to stock</div>
          <div className="text-2xl font-medium font-mono text-slate-900 tabular-nums mt-1 leading-none">
            {summary.linkedCount}
          </div>
        </button>
        <div className="p-4">
          <div className="text-xs font-medium text-slate-500">This month</div>
          <div className="text-2xl font-medium font-mono text-slate-900 tabular-nums mt-1 leading-none">
            {summary.thisMonthCount}
          </div>
        </div>
      </div>

      {/* Unified Single-Surface Workspace Card */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
        {/* Integrated Filter Strip */}
        <div className="px-4 py-3 border-b border-zinc-200/80 bg-zinc-50/50 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search challan no., vendor, notes..."
              className="w-full h-10 sm:h-9 pl-9 pr-9 text-xs bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 transition-colors"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex max-w-full items-center gap-1 p-1 bg-zinc-200/60 rounded-xl overflow-x-auto no-scrollbar">
            {(
              [
                { key: 'ALL', label: 'All' },
                { key: 'PHOTO', label: 'With Photo' },
                { key: 'LINKED', label: 'Linked Slip' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => setDocFilter(opt.key)}
                className={`px-3 py-1 text-xs font-medium rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                  docFilter === opt.key
                    ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Empty State */}
        {filteredBills.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-zinc-900 font-display">
              {db.bills.length === 0 ? 'No receipts or challans yet' : 'No records match your filter'}
            </p>
            <p className="mt-1 text-xs text-zinc-500 max-w-md mx-auto">
              {db.bills.length === 0
                ? 'Delivery receipts are saved automatically when you add a challan number or photo while receiving stock — or add one manually here.'
                : 'Try clearing your search or switching back to All records.'}
            </p>
            {db.bills.length === 0 && (
              <button
                type="button"
                onClick={openCreate}
                className="mt-4 h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl cursor-pointer"
              >
                Add First Receipt
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-zinc-200/80 bg-zinc-50/40 text-xs font-semibold text-zinc-500">
                    <th className="py-3 px-4">Date</th>
                    <th className="py-3 px-3">Challan / Receipt</th>
                    <th className="py-3 px-3">Vendor</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-3">Stock Slip</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 text-sm">
                  {filteredBills.map((bill) => (
                    <tr key={bill.bill_id} className="hover:bg-zinc-50/80 transition-colors">
                      <td className="py-3.5 px-4 text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                        {formatStoreDateOnly(bill.bill_date)}
                      </td>
                      <td className="py-3.5 px-3">
                        <div className="flex items-center gap-2.5">
                          {hasStoreBillPhoto(bill) && (
                            <button
                              type="button"
                              onClick={() => setPreviewBill(bill)}
                              title="View receipt photo"
                              className="shrink-0 cursor-pointer"
                            >
                              <StoreBillImage
                                bill={bill}
                                authToken={authToken}
                                alt={`Receipt ${bill.bill_number || bill.vendor_name}`}
                                className="w-10 h-10 rounded-lg object-cover border border-zinc-200 hover:border-zinc-900 transition-colors"
                              />
                            </button>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-zinc-950 tabular-nums">
                              {bill.bill_number.trim() || 'No challan no.'}
                            </div>
                            {bill.notes && (
                              <div className="text-xs text-zinc-500 truncate max-w-[260px] mt-0.5">
                                {bill.notes}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-zinc-800 font-medium">{bill.vendor_name}</td>
                      <td className="py-3.5 px-3 text-zinc-600">{bill.category}</td>
                      <td className="py-3.5 px-3 text-xs text-zinc-600 tabular-nums whitespace-nowrap">
                        {bill.slip_id ? (
                          <span className="font-mono text-zinc-700">{bill.slip_id}</span>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1">
                          {bill.slip_id && (
                            <button
                              type="button"
                              title="View linked delivery slip"
                              onClick={() => onOpenSlip(bill.slip_id!)}
                              className="h-8 px-2.5 text-xs font-medium text-zinc-700 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              Slip
                            </button>
                          )}
                          <button
                            type="button"
                            title="Edit receipt"
                            aria-label={`Edit receipt ${bill.bill_number || bill.vendor_name}`}
                            onClick={() => openEdit(bill)}
                            className="w-8 h-8 flex items-center justify-center text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Delete receipt"
                            aria-label={`Delete receipt ${bill.bill_number || bill.vendor_name}`}
                            onClick={() => setDeleteTarget(bill)}
                            className="w-8 h-8 flex items-center justify-center text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Mobile Card List */}
            <div className="md:hidden divide-y divide-zinc-100">
              {filteredBills.map((bill) => (
                <div key={bill.bill_id} className="p-4 space-y-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    {hasStoreBillPhoto(bill) && (
                      <button
                        type="button"
                        onClick={() => setPreviewBill(bill)}
                        className="shrink-0"
                      >
                        <StoreBillImage
                          bill={bill}
                          authToken={authToken}
                          alt={`Receipt ${bill.bill_number || bill.vendor_name}`}
                          className="w-10 h-10 rounded-lg object-cover border border-zinc-200"
                        />
                      </button>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold text-zinc-950 truncate tabular-nums">
                        {bill.bill_number.trim() || 'No challan no.'}
                      </div>
                      <div className="text-xs text-zinc-600 truncate">{bill.vendor_name}</div>
                      <div className="text-xs text-zinc-500 tabular-nums mt-0.5">
                        {formatStoreDateOnly(bill.bill_date)} · {bill.category}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5">
                      {bill.slip_id && (
                        <button
                          type="button"
                          onClick={() => onOpenSlip(bill.slip_id!)}
                          className="h-8 px-3 text-xs font-medium text-zinc-700 bg-zinc-100 rounded-lg inline-flex items-center gap-1"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          View Slip
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        aria-label="Edit receipt"
                        onClick={() => openEdit(bill)}
                        className="p-2 text-zinc-500 hover:bg-zinc-100 rounded-lg"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete receipt"
                        onClick={() => setDeleteTarget(bill)}
                        className="w-9 h-9 flex items-center justify-center text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Add / Edit Receipt Modal */}
      {showModal && (
        <ModalDialog
          open
          onClose={() => {
            setShowModal(false);
            setBillModalError(null);
          }}
          title={editingBill ? 'Edit Receipt / Challan' : 'Add Receipt / Challan'}
          subtitle="Keep delivery challan numbers and optional receipt photos."
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleSaveBill} noValidate className="space-y-3.5">
            {billModalError && (
              <div
                role="alert"
                className="banner-enter px-3 py-2.5 bg-rose-50/90 border border-rose-200/80 rounded-xl flex items-start gap-2 text-xs text-rose-900"
              >
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="leading-relaxed">{billModalError}</span>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Challan / Receipt No.
                </label>
                <input
                  type="text"
                  autoFocus
                  value={billNumber}
                  onChange={(e) => {
                    setBillNumber(e.target.value);
                    if (billModalError) setBillModalError(null);
                  }}
                  placeholder="e.g. CH-2026-014"
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Date</label>
                <DateTimePicker
                  mode="date"
                  ariaLabel="Date"
                  value={billDate}
                  onChange={setBillDate}
                  required
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">Vendor / Supplier</label>
              <StoreSmartSelect
                ariaLabel="Vendor / Supplier"
                value={vendorName}
                onChange={(val) => {
                  setVendorName(val);
                  if (billModalError) setBillModalError(null);
                }}
                options={db.settings.vendor_names.map((v) => ({ value: v, label: v }))}
                allowCustom
                clearable
                placeholder="Type or select vendor"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Category</label>
                <StoreSmartSelect
                  ariaLabel="Category"
                  value={category}
                  onChange={setCategory}
                  options={billCategoryOptions}
                  allowCustom
                  customLabelPrefix="Add category"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Receipt Photo</label>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
                {imageDataUrl || (!clearImage && hasStoreBillPhoto(editingBill)) ? (
                  <div className="h-10 px-2 border border-zinc-200/90 rounded-xl flex items-center justify-between bg-zinc-50/70">
                    <div className="flex items-center gap-2 min-w-0">
                      <StoreBillImage
                        bill={{
                          image_data_url: imageDataUrl || undefined,
                          drive_file_id: clearImage ? undefined : editingBill?.drive_file_id,
                          image_url: clearImage ? undefined : editingBill?.image_url,
                        }}
                        authToken={authToken}
                        alt="Receipt preview"
                        className="w-7 h-7 rounded-md object-cover border border-zinc-200 shrink-0"
                      />
                      <span className="text-xs font-medium text-zinc-700 truncate">
                        {!imageDataUrl && editingBill?.drive_file_id ? 'Archived' : 'Attached'}
                      </span>
                    </div>
                    <button
                      type="button"
                      aria-label="Remove receipt photo"
                      onClick={() => {
                        setImageDataUrl('');
                        setClearImage(true);
                      }}
                      className="w-7 h-7 flex items-center justify-center rounded-md text-zinc-500 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="w-full h-10 px-3 border border-dashed border-zinc-300 rounded-xl text-xs font-medium text-zinc-600 hover:bg-zinc-50 inline-flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5" />
                    Upload
                  </button>
                )}
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">Notes (Optional)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Delivery notes, remarks..."
                className="w-full px-3.5 py-2.5 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 resize-none transition-colors"
              />
            </div>
            <div className="pt-2 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl disabled:opacity-50 cursor-pointer"
              >
                {saving ? 'Saving...' : editingBill ? 'Save Changes' : 'Save Receipt'}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}

      {/* Receipt Photo Preview */}
      {previewBill && hasStoreBillPhoto(previewBill) && (
        <ModalDialog
          open
          onClose={() => setPreviewBill(null)}
          title={previewBill.bill_number.trim() ? `Receipt ${previewBill.bill_number}` : 'Delivery Receipt'}
          subtitle={`${previewBill.vendor_name} · ${formatStoreDateOnly(previewBill.bill_date)}`}
          maxWidthClass="max-w-2xl"
          footer={
            <>
              {previewSrc && (
                <a
                  href={previewSrc}
                  download={`receipt-${(previewBill.bill_number.trim() || previewBill.vendor_name || 'store').replace(/[^a-zA-Z0-9_-]/g, '_')}.jpg`}
                  className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 inline-flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Photo
                </a>
              )}
              <button
                type="button"
                onClick={() => setPreviewBill(null)}
                className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl cursor-pointer"
              >
                Close
              </button>
            </>
          }
        >
          <div className="bg-zinc-50 border border-zinc-200/80 rounded-xl overflow-hidden flex items-center justify-center max-h-[68vh]">
            <StoreBillImage
              bill={previewBill}
              authToken={authToken}
              alt={`Receipt for ${previewBill.bill_number.trim() || previewBill.vendor_name}`}
              className="max-h-[68vh] w-auto object-contain"
            />
          </div>
        </ModalDialog>
      )}

      {/* Delete Confirm */}
      {deleteTarget && (
        <ModalDialog
          open
          onClose={() => setDeleteTarget(null)}
          title="Delete Receipt Record?"
          subtitle={`${deleteTarget.bill_number} · ${deleteTarget.vendor_name}`}
          maxWidthClass="max-w-sm"
        >
          <p className="text-xs text-zinc-600 leading-relaxed">
            This removes the receipt record only. Your stock counts and Stock History entries remain unchanged.
          </p>
          <div className="mt-5 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={saving}
              onClick={handleDeleteBill}
              className="h-9 px-4 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-xl disabled:opacity-50 cursor-pointer"
            >
              {saving ? 'Deleting...' : 'Delete Receipt'}
            </button>
          </div>
        </ModalDialog>
      )}
    </div>
  );
};
