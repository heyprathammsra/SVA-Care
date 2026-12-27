import React, { useMemo, useRef, useState } from 'react';
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  ImagePlus,
  X,
  Printer,
  Check,
  Download,
} from 'lucide-react';
import {
  STORE_BILL_STATUS_OPTIONS,
  formatStoreCurrency,
  formatStoreDateOnly,
  getStoreTodayDate,
  roundStoreMoney,
  type StoreBillPaymentStatus,
  type StoreBillRecord,
  type StoreDatabase,
} from '../utils/storeLogic';
import { StoreSmartSelect } from './StoreSmartSelect';
import { ModalDialog } from './ModalDialog';

interface StoreBillsTabProps {
  db: StoreDatabase;
  onMutate: (
    action: string,
    payload: Record<string, unknown>
  ) => Promise<{ ok: boolean; message: string }>;
  onOpenSlip: (slipId: string) => void;
  onToast: (type: 'success' | 'error', message: string) => void;
}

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
  onMutate,
  onOpenSlip,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | StoreBillPaymentStatus>('ALL');
  const [editingBill, setEditingBill] = useState<StoreBillRecord | null>(null);
  const [showModal, setShowModal] = useState(false);
  const [previewBill, setPreviewBill] = useState<StoreBillRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<StoreBillRecord | null>(null);

  const [billNumber, setBillNumber] = useState('');
  const [vendorName, setVendorName] = useState('');
  const [billDate, setBillDate] = useState(() => getStoreTodayDate());
  const [category, setCategory] = useState(db.settings.categories[0] || 'General Supplies');
  const [totalAmount, setTotalAmount] = useState('');
  const [paymentStatus, setPaymentStatus] = useState<StoreBillPaymentStatus>('Recorded');
  const [notes, setNotes] = useState('');
  const [imageDataUrl, setImageDataUrl] = useState('');
  const [clearImage, setClearImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const currency = db.settings.currency_symbol || '₹';

  const summary = useMemo(() => {
    const totalBills = db.bills.length;
    const totalSpent = roundStoreMoney(
      db.bills.reduce((acc, b) => acc + Number(b.total_amount || 0), 0)
    );
    const pendingAmount = roundStoreMoney(
      db.bills
        .filter((b) => b.payment_status === 'Pending')
        .reduce((acc, b) => acc + Number(b.total_amount || 0), 0)
    );
    const pendingCount = db.bills.filter((b) => b.payment_status === 'Pending').length;
    const withPhotoCount = db.bills.filter((b) => Boolean(b.image_data_url)).length;
    return { totalBills, totalSpent, pendingAmount, pendingCount, withPhotoCount };
  }, [db.bills]);

  const filteredBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return db.bills.filter((bill) => {
      if (statusFilter !== 'ALL' && bill.payment_status !== statusFilter) return false;
      if (q) {
        const hay = `${bill.bill_number} ${bill.vendor_name} ${bill.category} ${bill.notes || ''} ${bill.slip_id || ''}`.toLowerCase();
        return hay.includes(q);
      }
      return true;
    });
  }, [db.bills, search, statusFilter]);

  const openCreate = () => {
    setEditingBill(null);
    setBillNumber('');
    setVendorName('');
    setBillDate(getStoreTodayDate());
    setCategory(db.settings.categories[0] || 'General Supplies');
    setTotalAmount('');
    setPaymentStatus('Recorded');
    setNotes('');
    setImageDataUrl('');
    setClearImage(false);
    setShowModal(true);
  };

  const openEdit = (bill: StoreBillRecord) => {
    setEditingBill(bill);
    setBillNumber(bill.bill_number);
    setVendorName(bill.vendor_name);
    setBillDate(bill.bill_date);
    setCategory(bill.category);
    setTotalAmount(String(bill.total_amount ?? 0));
    setPaymentStatus(bill.payment_status);
    setNotes(bill.notes || '');
    setImageDataUrl(bill.image_data_url || '');
    setClearImage(false);
    setShowModal(true);
  };

  const handleMarkPaid = async (bill: StoreBillRecord) => {
    setSaving(true);
    try {
      const res = await onMutate('upsertBill', {
        bill: {
          bill_id: bill.bill_id,
          bill_number: bill.bill_number,
          vendor_name: bill.vendor_name,
          bill_date: bill.bill_date,
          category: bill.category,
          total_amount: bill.total_amount,
          payment_status: 'Paid',
          notes: bill.notes,
        },
      });
      if (!res.ok) {
        onToast('error', res.message);
        return;
      }
      onToast('success', `Marked bill ${bill.bill_number} as Paid.`);
    } finally {
      setSaving(false);
    }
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
    if (!billNumber.trim() && !vendorName.trim()) {
      onToast('error', 'Enter a bill number or vendor name.');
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
          total_amount: Number(totalAmount || 0),
          payment_status: paymentStatus,
          notes: notes.trim(),
          image_data_url: imageDataUrl || undefined,
          clear_image: clearImage,
        },
      });
      if (!res.ok) {
        onToast('error', res.message);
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

  return (
    <div className="space-y-4">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold font-display text-zinc-950 tracking-tight">
            Bills &amp; Receipts
          </h1>
          <p className="text-sm text-zinc-500 mt-0.5 tabular-nums">
            Vendor purchase invoices linked automatically from stock receipts.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 self-start sm:self-auto shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5 stroke-[2.25]" />
          Add Bill
        </button>
      </div>

      {/* Single-Surface Summary Strip */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl grid grid-cols-2 sm:grid-cols-4 divide-y sm:divide-y-0 divide-x divide-zinc-100 overflow-hidden">
        <button
          type="button"
          onClick={() => setStatusFilter('ALL')}
          className={`p-4 text-left transition-colors cursor-pointer ${
            statusFilter === 'ALL' ? 'bg-zinc-50/80' : 'hover:bg-zinc-50/60'
          }`}
        >
          <div className="text-xs font-medium text-zinc-500">Total bills</div>
          <div className="text-2xl font-semibold text-zinc-950 tabular-nums mt-1 leading-none">
            {summary.totalBills}
          </div>
        </button>
        <div className="p-4">
          <div className="text-xs font-medium text-zinc-500">Total billed</div>
          <div className="text-2xl font-semibold text-zinc-950 tabular-nums mt-1 leading-none truncate">
            {formatStoreCurrency(summary.totalSpent, currency)}
          </div>
        </div>
        <button
          type="button"
          onClick={() => setStatusFilter((prev) => (prev === 'Pending' ? 'ALL' : 'Pending'))}
          className={`p-4 text-left transition-colors cursor-pointer ${
            statusFilter === 'Pending' ? 'bg-amber-50/70' : 'hover:bg-zinc-50/60'
          }`}
        >
          <div className="text-xs font-medium text-zinc-500">Pending payment</div>
          <div
            className={`text-2xl font-semibold tabular-nums mt-1 leading-none truncate ${
              summary.pendingCount > 0 ? 'text-amber-700' : 'text-zinc-950'
            }`}
          >
            {summary.pendingCount > 0
              ? formatStoreCurrency(summary.pendingAmount, currency)
              : '0'}
          </div>
        </button>
        <div className="p-4">
          <div className="text-xs font-medium text-zinc-500">Receipt photos</div>
          <div className="text-2xl font-semibold text-zinc-950 tabular-nums mt-1 leading-none">
            {summary.withPhotoCount}
          </div>
        </div>
      </div>

      {/* Unified Single-Surface Workspace Card */}
      <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
        {/* Integrated Filter Strip */}
        <div className="px-4 py-3 border-b border-zinc-200/80 bg-zinc-50/50 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search bill no., vendor, notes..."
              className="w-full h-9 pl-9 pr-8 text-xs bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 transition-colors"
            />
            {search && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setSearch('')}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-400 hover:text-zinc-700 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="inline-flex items-center gap-1 p-1 bg-zinc-200/60 rounded-xl overflow-x-auto no-scrollbar">
            {(['ALL', ...STORE_BILL_STATUS_OPTIONS] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`px-3 py-1 text-xs font-medium rounded-lg transition-all whitespace-nowrap cursor-pointer ${
                  statusFilter === status
                    ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                    : 'text-zinc-600 hover:text-zinc-950'
                }`}
              >
                {status === 'ALL' ? 'All' : status}
              </button>
            ))}
          </div>
        </div>

        {/* Empty State */}
        {filteredBills.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-semibold text-zinc-900 font-display">
              {db.bills.length === 0 ? 'No store bills recorded yet' : 'No bills match your filter'}
            </p>
            <p className="mt-1 text-xs text-zinc-500 max-w-md mx-auto">
              {db.bills.length === 0
                ? 'Bills are created automatically when you add a bill number, rate, or receipt photo while receiving goods — or add one manually here.'
                : 'Try clearing your search or switching back to All statuses.'}
            </p>
            {db.bills.length === 0 && (
              <button
                type="button"
                onClick={openCreate}
                className="mt-4 h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl cursor-pointer"
              >
                Add First Bill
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
                    <th className="py-3 px-3">Bill / Receipt</th>
                    <th className="py-3 px-3">Vendor</th>
                    <th className="py-3 px-3">Category</th>
                    <th className="py-3 px-3">Status</th>
                    <th className="py-3 px-3 text-right">Amount</th>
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
                          {bill.image_data_url && (
                            <button
                              type="button"
                              onClick={() => setPreviewBill(bill)}
                              title="View receipt photo"
                              className="shrink-0 cursor-pointer"
                            >
                              <img
                                src={bill.image_data_url}
                                alt={`Receipt ${bill.bill_number}`}
                                className="w-10 h-10 rounded-lg object-cover border border-zinc-200 hover:border-zinc-900 transition-colors"
                              />
                            </button>
                          )}
                          <div className="min-w-0">
                            <div className="font-semibold text-zinc-950 tabular-nums">
                              {bill.bill_number}
                            </div>
                            {bill.notes && (
                              <div className="text-xs text-zinc-500 truncate max-w-[220px] mt-0.5">
                                {bill.notes}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                      <td className="py-3.5 px-3 text-zinc-800 font-medium">{bill.vendor_name}</td>
                      <td className="py-3.5 px-3 text-zinc-600">{bill.category}</td>
                      <td className="py-3.5 px-3 text-xs font-semibold">
                        <span
                          className={
                            bill.payment_status === 'Paid' || bill.payment_status === 'Reimbursed'
                              ? 'text-teal-700'
                              : bill.payment_status === 'Pending'
                                ? 'text-amber-700'
                                : 'text-zinc-600'
                          }
                        >
                          {bill.payment_status}
                        </span>
                      </td>
                      <td className="py-3.5 px-3 text-right font-semibold text-zinc-950 tabular-nums whitespace-nowrap">
                        {formatStoreCurrency(bill.total_amount, currency)}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex items-center justify-end gap-1">
                          {bill.payment_status === 'Pending' && (
                            <button
                              type="button"
                              disabled={saving}
                              onClick={() => handleMarkPaid(bill)}
                              className="h-8 px-2.5 text-xs font-semibold text-teal-700 bg-teal-50 hover:bg-teal-100 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Mark Paid
                            </button>
                          )}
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
                            title="Edit bill"
                            onClick={() => openEdit(bill)}
                            className="p-1.5 text-zinc-400 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            title="Delete bill"
                            onClick={() => setDeleteTarget(bill)}
                            className="p-1.5 text-zinc-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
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
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2.5 min-w-0">
                      {bill.image_data_url && (
                        <button
                          type="button"
                          onClick={() => setPreviewBill(bill)}
                          className="shrink-0"
                        >
                          <img
                            src={bill.image_data_url}
                            alt={`Receipt ${bill.bill_number}`}
                            className="w-10 h-10 rounded-lg object-cover border border-zinc-200"
                          />
                        </button>
                      )}
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-zinc-950 truncate tabular-nums">
                          {bill.bill_number}
                        </div>
                        <div className="text-xs text-zinc-600 truncate">{bill.vendor_name}</div>
                        <div className="text-xs text-zinc-400 tabular-nums mt-0.5">
                          {formatStoreDateOnly(bill.bill_date)} · {bill.category}
                        </div>
                      </div>
                    </div>
                    <div className="text-right shrink-0 tabular-nums">
                      <div className="text-sm font-semibold text-zinc-950">
                        {formatStoreCurrency(bill.total_amount, currency)}
                      </div>
                      <div
                        className={`text-xs font-medium ${
                          bill.payment_status === 'Paid' || bill.payment_status === 'Reimbursed'
                            ? 'text-teal-700'
                            : bill.payment_status === 'Pending'
                              ? 'text-amber-700'
                              : 'text-zinc-500'
                        }`}
                      >
                        {bill.payment_status}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-1.5">
                      {bill.payment_status === 'Pending' && (
                        <button
                          type="button"
                          onClick={() => handleMarkPaid(bill)}
                          className="h-8 px-3 text-xs font-semibold text-teal-700 bg-teal-50 rounded-lg inline-flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Mark Paid
                        </button>
                      )}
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
                        aria-label="Edit bill"
                        onClick={() => openEdit(bill)}
                        className="p-2 text-zinc-500 hover:bg-zinc-100 rounded-lg"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        aria-label="Delete bill"
                        onClick={() => setDeleteTarget(bill)}
                        className="p-2 text-zinc-400 hover:text-rose-600 rounded-lg"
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

      {/* Add / Edit Bill Modal */}
      {showModal && (
        <ModalDialog
          open
          onClose={() => setShowModal(false)}
          title={editingBill ? 'Edit Bill' : 'Add Store Bill'}
          subtitle="Track vendor invoices and optional receipt photos."
          maxWidthClass="max-w-md"
        >
          <form onSubmit={handleSaveBill} className="space-y-3.5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Bill / Challan No.
                </label>
                <input
                  type="text"
                  autoFocus
                  value={billNumber}
                  onChange={(e) => setBillNumber(e.target.value)}
                  placeholder="e.g. INV-2026-014"
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Bill Date</label>
                <input
                  type="date"
                  value={billDate}
                  onChange={(e) => setBillDate(e.target.value)}
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-zinc-700 mb-1.5">Vendor / Supplier</label>
              <StoreSmartSelect
                value={vendorName}
                onChange={setVendorName}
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
                  value={category}
                  onChange={setCategory}
                  options={db.settings.categories.map((c) => ({ value: c, label: c }))}
                  allowCustom
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Amount ({currency})
                </label>
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={totalAmount}
                  onChange={(e) => setTotalAmount(e.target.value)}
                  placeholder="0"
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 focus:bg-white border border-zinc-200/90 rounded-xl focus:outline-none focus:border-zinc-900 tabular-nums transition-colors"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-zinc-700 mb-1.5">Payment Status</label>
                <StoreSmartSelect
                  value={paymentStatus}
                  onChange={(val) => setPaymentStatus(val as StoreBillPaymentStatus)}
                  options={STORE_BILL_STATUS_OPTIONS.map((s) => ({ value: s, label: s }))}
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
                {imageDataUrl ? (
                  <div className="h-10 px-2 border border-zinc-200/90 rounded-xl flex items-center justify-between bg-zinc-50/70">
                    <div className="flex items-center gap-2 min-w-0">
                      <img
                        src={imageDataUrl}
                        alt="Receipt preview"
                        className="w-7 h-7 rounded-md object-cover border border-zinc-200 shrink-0"
                      />
                      <span className="text-xs font-medium text-zinc-700 truncate">Attached</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setImageDataUrl('');
                        setClearImage(true);
                      }}
                      className="text-zinc-400 hover:text-rose-600 p-1 cursor-pointer"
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
                placeholder="Payment mode, remarks..."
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
                {saving ? 'Saving...' : editingBill ? 'Save Changes' : 'Save Bill'}
              </button>
            </div>
          </form>
        </ModalDialog>
      )}

      {/* Receipt Photo Preview */}
      {previewBill?.image_data_url && (
        <ModalDialog
          open
          onClose={() => setPreviewBill(null)}
          title={`Bill ${previewBill.bill_number}`}
          subtitle={`${previewBill.vendor_name} · ${formatStoreDateOnly(previewBill.bill_date)} · ${formatStoreCurrency(previewBill.total_amount, currency)}`}
          maxWidthClass="max-w-2xl"
          footer={
            <>
              <a
                href={previewBill.image_data_url}
                download={`bill-${previewBill.bill_number.replace(/[^a-zA-Z0-9_-]/g, '_')}.jpg`}
                className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 inline-flex items-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                Download Photo
              </a>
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
            <img
              src={previewBill.image_data_url}
              alt={`Receipt for ${previewBill.bill_number}`}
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
          title="Delete Store Bill?"
          subtitle={`${deleteTarget.bill_number} · ${deleteTarget.vendor_name}`}
          maxWidthClass="max-w-sm"
        >
          <p className="text-xs text-zinc-600 leading-relaxed">
            This removes the bill record only. Your stock counts and Stock History entries remain unchanged.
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
              {saving ? 'Deleting...' : 'Delete Bill'}
            </button>
          </div>
        </ModalDialog>
      )}
    </div>
  );
};
