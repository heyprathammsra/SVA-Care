import React, { useState, useMemo, useRef, useEffect } from 'react';
import { matchesFuzzySearch } from '../utils/fuzzySearch';
import {
  Pill,
  Package,
  Receipt,
  History,
  Plus,
  Search,
  Pencil,
  Trash2,
  SlidersHorizontal,
  Camera,
  ExternalLink,
  Eye,
  X,
  Check,
  AlertCircle,
  CheckCircle2,
  ArrowUpDown,
  Image as ImageIcon,
  FileText,
  Download,
  Loader2,
} from 'lucide-react';
import {
  getStockStatus,
  getExpiryStatus,
  mergeUniqueCategories,
  getAvailableMonths,
  getCurrentLocalYearMonth,
  formatYearMonthLabel,
  type MedicineInventoryRecord,
  type ItemInventoryRecord,
  type StockTransactionRecord,
  type BillRecord,
  type BillCategory,
  type NurseDatabase,
} from '../utils/nurseLogic';
import {
  downloadSheetPdf,
  type DownloadableExcelTab,
  type DownloadableSheetTab,
} from '../utils/pdfExport';
import { getTodayLocalDateString } from '../utils/seedData';
import { CustomSelect } from './CustomSelect';
import { DateTimePicker } from './DateTimePicker';
import { ModalDialog } from './ModalDialog';
import { ExportPeriodPicker, type ExportPeriodMode } from './ExportPeriodPicker';
import { SmartAutocompleteInput } from './SmartAutocomplete';
import {
  DriveAttachmentImage,
  hasRenderableAttachment,
  buildDriveViewLink,
} from './DriveAttachmentImage';

export interface OperationsActionResult {
  ok: boolean;
  message: string;
}

export interface BillRestockLine {
  target_type: 'medicine' | 'item';
  target_id: string;
  qty: number;
}

interface OperationsWorkspaceViewProps {
  medicines: MedicineInventoryRecord[];
  items: ItemInventoryRecord[];
  stockTransactions: StockTransactionRecord[];
  bills: BillRecord[];
  authToken?: string | null;
  onUpsertMedicine: (medicine: Partial<MedicineInventoryRecord>) => Promise<OperationsActionResult>;
  onDeleteMedicine: (medicineId: string) => Promise<OperationsActionResult>;
  onUpsertItem: (item: Partial<ItemInventoryRecord>) => Promise<OperationsActionResult>;
  onDeleteItem: (itemId: string) => Promise<OperationsActionResult>;
  onAdjustStock: (payload: {
    target_type: 'medicine' | 'item';
    target_id: string;
    change_qty: number;
    reason?: 'adjustment' | 'bill_restock';
    notes?: string;
  }) => Promise<OperationsActionResult>;
  onCreateBill: (
    bill: Partial<BillRecord>,
    restockLines?: BillRestockLine[]
  ) => Promise<OperationsActionResult>;
  onUpdateBill: (bill: Partial<BillRecord>) => Promise<OperationsActionResult>;
  onDeleteBill: (billId: string) => Promise<OperationsActionResult>;
  onDownloadExcelSheet?: (
    tab: DownloadableExcelTab,
    month?: string | null
  ) => Promise<OperationsActionResult>;
}

type OperationsTab = 'medicines' | 'items' | 'bills' | 'ledger';

const MEDICINE_CATEGORIES = [
  'Fever & Pain',
  'Hydration / ORS',
  'Allergy & Cold',
  'Stomach & Antacid',
  'Antiseptic / Topical',
  'Eye / Ear Drops',
  'General',
];

const MEDICINE_UNITS = ['tablets', 'bottles', 'sachets', 'strips', 'tubes', 'ml', 'vials'];

const ITEM_CATEGORIES = [
  'First Aid',
  'Dressing & Bandages',
  'Hygiene & Menstrual',
  'Diagnostic / Equipment',
  'Consumables',
  'Other',
];

const ITEM_UNITS = ['pcs', 'packs', 'rolls', 'boxes', 'bottles', 'pairs', 'kits'];

const BILL_CATEGORIES: BillCategory[] = ['Medicines', 'Items', 'Equipment', 'Camp', 'Other'];

const CUSTOM_CATEGORY_VALUE = '__CUSTOM_CATEGORY__';
const CUSTOM_MED_CATEGORIES_KEY = 'sva_custom_medicine_categories';
const CUSTOM_ITEM_CATEGORIES_KEY = 'sva_custom_item_categories';

function loadStoredCategories(storageKey: string): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => String(item ?? '').replace(/\s+/g, ' ').trim().slice(0, 60))
      .filter(Boolean);
  } catch {
    return [];
  }
}

function saveStoredCategories(storageKey: string, categories: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(categories));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

/**
 * Compresses an uploaded bill photo in the browser to a lightweight JPEG data URL
 * (max 1200px longest side, quality 0.78) so uploads are fast over school mobile data.
 */
async function compressBillImageFile(file: File): Promise<{ dataUrl: string; sizeKb: number }> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image file.'));
      el.src = objectUrl;
    });
    const maxDim = 1200;
    let width = img.naturalWidth || img.width;
    let height = img.naturalHeight || img.height;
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
    canvas.width = Math.max(1, width);
    canvas.height = Math.max(1, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Unable to prepare image preview.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
    const approxBytes = Math.round((dataUrl.length * 3) / 4);
    return { dataUrl, sizeKb: Math.max(1, Math.round(approxBytes / 1024)) };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

function formatInr(amount: number): string {
  const num = Number(amount) || 0;
  return `₹${num.toLocaleString('en-IN', {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatExpiryDetail(
  expiryDate: string | undefined,
  expiryState: ReturnType<typeof getExpiryStatus>
): string {
  if (!expiryDate || (expiryState !== 'expired' && expiryState !== 'expiring_soon')) return '';
  const parts = expiryDate.split('-').map(Number);
  if (parts.length === 3 && parts.every((n) => !Number.isNaN(n))) {
    const exp = new Date(parts[0], parts[1] - 1, parts[2]);
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const diffDays = Math.round((exp.getTime() - today.getTime()) / 86400000);
    if (expiryState === 'expired') {
      if (diffDays === 0) return ' (Expired today)';
      if (diffDays < 0) return ` (Expired ${Math.abs(diffDays)}d ago)`;
      return ' (Expired)';
    }
    if (expiryState === 'expiring_soon') {
      if (diffDays === 0) return ' (Expires today)';
      if (diffDays > 0) return ` (Expiring in ${diffDays}d)`;
      return ' (Expiring Soon)';
    }
  }
  return expiryState === 'expired' ? ' (Expired)' : ' (Expiring Soon)';
}

export const OperationsWorkspaceView: React.FC<OperationsWorkspaceViewProps> = ({
  medicines,
  items,
  stockTransactions,
  bills,
  authToken,
  onUpsertMedicine,
  onDeleteMedicine,
  onUpsertItem,
  onDeleteItem,
  onAdjustStock,
  onCreateBill,
  onUpdateBill,
  onDeleteBill,
  onDownloadExcelSheet,
}) => {
  const [activeTab, setActiveTab] = useState<OperationsTab>('medicines');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<'pdf' | 'xlsx' | null>(null);
  const [exportPeriodMode, setExportPeriodMode] = useState<ExportPeriodMode>('all');
  const [exportMonth, setExportMonth] = useState<string>(() => getCurrentLocalYearMonth());

  useEffect(() => {
    setFeedback(null);
  }, [activeTab]);

  useEffect(() => {
    if (!feedback || feedback.type !== 'success') return;
    const timer = window.setTimeout(() => setFeedback(null), 6000);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // Filters
  const [medSearch, setMedSearch] = useState('');
  const [medFilter, setMedFilter] = useState<'all' | 'attention' | 'low' | 'expiring'>('all');
  const [quickAdjustingId, setQuickAdjustingId] = useState<string | null>(null);

  const [itemSearch, setItemSearch] = useState('');
  const [itemFilter, setItemFilter] = useState<'all' | 'low'>('all');

  const [billSearch, setBillSearch] = useState('');
  const [billCatFilter, setBillCatFilter] = useState<string>('ALL');

  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'medicine' | 'item'>('all');

  // Medicine modal state
  const [showMedModal, setShowMedModal] = useState(false);
  const [editingMed, setEditingMed] = useState<MedicineInventoryRecord | null>(null);
  const [medName, setMedName] = useState('');
  const [medCategory, setMedCategory] = useState('Fever & Pain');
  const [isCustomMedCategory, setIsCustomMedCategory] = useState(false);
  const [customMedCategoryInput, setCustomMedCategoryInput] = useState('');
  const [storedCustomMedCategories, setStoredCustomMedCategories] = useState<string[]>(() =>
    loadStoredCategories(CUSTOM_MED_CATEGORIES_KEY)
  );
  const [medFormStrength, setMedFormStrength] = useState('');
  const [medUnit, setMedUnit] = useState('tablets');
  const [medBatch, setMedBatch] = useState('');
  const [medExpiry, setMedExpiry] = useState('');
  const [medStock, setMedStock] = useState('10');
  const [medMinAlert, setMedMinAlert] = useState('5');
  const [medNotes, setMedNotes] = useState('');
  const [confirmDeleteMedId, setConfirmDeleteMedId] = useState<string | null>(null);

  // Item modal state
  const [showItemModal, setShowItemModal] = useState(false);
  const [editingItem, setEditingItem] = useState<ItemInventoryRecord | null>(null);
  const [itemName, setItemName] = useState('');
  const [itemCategory, setItemCategory] = useState('First Aid');
  const [isCustomItemCategory, setIsCustomItemCategory] = useState(false);
  const [customItemCategoryInput, setCustomItemCategoryInput] = useState('');
  const [storedCustomItemCategories, setStoredCustomItemCategories] = useState<string[]>(() =>
    loadStoredCategories(CUSTOM_ITEM_CATEGORIES_KEY)
  );
  const [itemUnit, setItemUnit] = useState('pcs');
  const [itemStock, setItemStock] = useState('10');
  const [itemMinAlert, setItemMinAlert] = useState('5');
  const [itemNotes, setItemNotes] = useState('');
  const [confirmDeleteItemId, setConfirmDeleteItemId] = useState<string | null>(null);

  const availableMedCategories = useMemo(
    () =>
      mergeUniqueCategories(
        MEDICINE_CATEGORIES,
        medicines.map((m) => m.category),
        storedCustomMedCategories
      ),
    [medicines, storedCustomMedCategories]
  );

  const availableItemCategories = useMemo(
    () =>
      mergeUniqueCategories(
        ITEM_CATEGORIES,
        items.map((it) => it.category),
        storedCustomItemCategories
      ),
    [items, storedCustomItemCategories]
  );

  // Stock adjustment modal state
  const [adjustTarget, setAdjustTarget] = useState<{
    type: 'medicine' | 'item';
    id: string;
    name: string;
    currentStock: number;
    unit: string;
  } | null>(null);
  const [adjustDirection, setAdjustDirection] = useState<'add' | 'remove'>('add');
  const [adjustQty, setAdjustQty] = useState('1');
  const [adjustNotes, setAdjustNotes] = useState('');

  // Bill modal state
  const [showBillModal, setShowBillModal] = useState(false);
  const [editingBill, setEditingBill] = useState<BillRecord | null>(null);
  const [billVendor, setBillVendor] = useState('');
  const [billNumber, setBillNumber] = useState('');
  const [billDate, setBillDate] = useState(getTodayLocalDateString);
  const [billCategory, setBillCategory] = useState<BillCategory>('Medicines');
  const [billAmount, setBillAmount] = useState('');
  const [billNotes, setBillNotes] = useState('');
  const [billImageDataUrl, setBillImageDataUrl] = useState<string | undefined>(undefined);
  const [billImageSizeKb, setBillImageSizeKb] = useState<number | null>(null);
  const [compressingImage, setCompressingImage] = useState(false);
  const [restockLines, setRestockLines] = useState<BillRestockLine[]>([]);
  const [confirmDeleteBillId, setConfirmDeleteBillId] = useState<string | null>(null);
  const [previewBill, setPreviewBill] = useState<BillRecord | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = (res: OperationsActionResult) => {
    setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
  };

  const activeExportTab: DownloadableSheetTab & DownloadableExcelTab =
    activeTab === 'medicines'
      ? 'Medicines'
      : activeTab === 'items'
        ? 'Items'
        : activeTab === 'bills'
          ? 'Bills'
          : 'Stock Ledger';

  const availableExportMonths = useMemo(
    () =>
      getAvailableMonths({
        students: [],
        visits: [],
        measurements: [],
        healthProfiles: [],
        medicines,
        items,
        stockTransactions,
        bills,
      }),
    [medicines, items, stockTransactions, bills]
  );

  const activeExportMonth = exportPeriodMode === 'month' ? exportMonth : null;
  const activeExportMonthLabel = activeExportMonth
    ? formatYearMonthLabel(activeExportMonth)
    : null;

  const handleDownloadCurrentPdf = async () => {
    if (exportingFormat) return;
    setExportingFormat('pdf');
    try {
      const exportDb: NurseDatabase = {
        students: [],
        visits: [],
        measurements: [],
        healthProfiles: [],
        medicines,
        items,
        stockTransactions,
        bills,
      };
      const res = await downloadSheetPdf(activeExportTab, exportDb, {
        month: activeExportMonth,
      });
      showToast({ ok: res.ok, message: res.message });
    } finally {
      setExportingFormat(null);
    }
  };

  const handleDownloadCurrentExcel = async () => {
    if (!onDownloadExcelSheet || exportingFormat) return;
    setExportingFormat('xlsx');
    try {
      const res = await onDownloadExcelSheet(activeExportTab, activeExportMonth);
      showToast(res);
    } finally {
      setExportingFormat(null);
    }
  };

  // Computed KPIs
  const medStats = useMemo(() => {
    let lowOrOut = 0;
    let expiringOrExpired = 0;
    let needsAttention = 0;
    for (const m of medicines) {
      const s = getStockStatus(m.current_stock, m.min_stock_alert);
      const isLow = s !== 'ok';
      if (isLow) lowOrOut++;
      const exp = getExpiryStatus(m.expiry_date);
      const isExp = exp === 'expired' || exp === 'expiring_soon';
      if (isExp) expiringOrExpired++;
      if (isLow || isExp) needsAttention++;
    }
    return { total: medicines.length, lowOrOut, expiringOrExpired, needsAttention };
  }, [medicines]);

  const itemStats = useMemo(() => {
    let lowOrOut = 0;
    let totalUnits = 0;
    for (const it of items) {
      if (getStockStatus(it.current_stock, it.min_stock_alert) !== 'ok') lowOrOut++;
      totalUnits += Number(it.current_stock) || 0;
    }
    return { total: items.length, lowOrOut, totalUnits };
  }, [items]);

  const billStats = useMemo(() => {
    let totalSpend = 0;
    let photosCount = 0;
    for (const b of bills) {
      totalSpend += Number(b.total_amount) || 0;
      if (hasRenderableAttachment(b)) photosCount++;
    }
    return { total: bills.length, totalSpend, photosCount };
  }, [bills]);

  // Filtered lists
  const filteredMedicines = useMemo(() => {
    const q = medSearch.trim().toLowerCase();
    return medicines.filter((m) => {
      const isLow = getStockStatus(m.current_stock, m.min_stock_alert) !== 'ok';
      const exp = getExpiryStatus(m.expiry_date);
      const isExp = exp === 'expired' || exp === 'expiring_soon';
      if (medFilter === 'attention' && !isLow && !isExp) {
        return false;
      }
      if (medFilter === 'low' && !isLow) {
        return false;
      }
      if (medFilter === 'expiring' && !isExp) {
        return false;
      }
      if (!q) return true;
      return matchesFuzzySearch(q, [m.name, m.category, m.form_strength, m.batch_number]);
    });
  }, [medicines, medSearch, medFilter]);

  const filteredItems = useMemo(() => {
    const q = itemSearch.trim();
    return items.filter((it) => {
      if (itemFilter === 'low' && getStockStatus(it.current_stock, it.min_stock_alert) === 'ok') {
        return false;
      }
      if (!q) return true;
      return matchesFuzzySearch(q, [it.name, it.category, it.notes]);
    });
  }, [items, itemSearch, itemFilter]);

  const filteredBills = useMemo(() => {
    const q = billSearch.trim();
    return bills
      .filter((b) => {
        if (billCatFilter !== 'ALL' && b.category !== billCatFilter) return false;
        if (!q) return true;
        return matchesFuzzySearch(q, [b.vendor_name, b.bill_number, b.category, b.notes]);
      })
      .sort((a, b) => {
        const dateCmp = String(b.bill_date || '').localeCompare(String(a.bill_date || ''));
        if (dateCmp !== 0) return dateCmp;
        const createdCmp = String(b.created_at || '').localeCompare(String(a.created_at || ''));
        if (createdCmp !== 0) return createdCmp;
        return String(b.bill_id || '').localeCompare(String(a.bill_id || ''));
      });
  }, [bills, billSearch, billCatFilter]);

  const filteredLedger = useMemo(() => {
    const subset =
      ledgerFilter === 'all'
        ? [...stockTransactions]
        : stockTransactions.filter((t) => t.target_type === ledgerFilter);
    return subset.sort((a, b) => {
      const timeCmp = String(b.created_at || '').localeCompare(String(a.created_at || ''));
      if (timeCmp !== 0) return timeCmp;
      return String(b.txn_id || '').localeCompare(String(a.txn_id || ''));
    });
  }, [stockTransactions, ledgerFilter]);

  // Modal openers
  const openAddMedicine = () => {
    setEditingMed(null);
    setMedName('');
    setMedCategory('Fever & Pain');
    setIsCustomMedCategory(false);
    setCustomMedCategoryInput('');
    setMedFormStrength('');
    setMedUnit('tablets');
    setMedBatch('');
    setMedExpiry('');
    setMedStock('10');
    setMedMinAlert('5');
    setMedNotes('');
    setShowMedModal(true);
  };

  const openEditMedicine = (m: MedicineInventoryRecord) => {
    setEditingMed(m);
    setMedName(m.name);
    const existingCat = (m.category || 'General').trim() || 'General';
    const canonicalCat =
      availableMedCategories.find((c) => c.toLowerCase() === existingCat.toLowerCase()) || existingCat;
    setMedCategory(canonicalCat);
    setIsCustomMedCategory(false);
    setCustomMedCategoryInput('');
    setMedFormStrength(m.form_strength || '');
    setMedUnit(m.unit || 'tablets');
    setMedBatch(m.batch_number || '');
    setMedExpiry(m.expiry_date || '');
    setMedStock(String(m.current_stock));
    setMedMinAlert(String(m.min_stock_alert));
    setMedNotes(m.notes || '');
    setShowMedModal(true);
  };

  const openAddItem = () => {
    setEditingItem(null);
    setItemName('');
    setItemCategory('First Aid');
    setIsCustomItemCategory(false);
    setCustomItemCategoryInput('');
    setItemUnit('pcs');
    setItemStock('10');
    setItemMinAlert('5');
    setItemNotes('');
    setShowItemModal(true);
  };

  const openEditItem = (it: ItemInventoryRecord) => {
    setEditingItem(it);
    setItemName(it.name);
    const existingCat = (it.category || 'First Aid').trim() || 'First Aid';
    const canonicalCat =
      availableItemCategories.find((c) => c.toLowerCase() === existingCat.toLowerCase()) || existingCat;
    setItemCategory(canonicalCat);
    setIsCustomItemCategory(false);
    setCustomItemCategoryInput('');
    setItemUnit(it.unit || 'pcs');
    setItemStock(String(it.current_stock));
    setItemMinAlert(String(it.min_stock_alert));
    setItemNotes(it.notes || '');
    setShowItemModal(true);
  };

  const openAdjustStock = (
    type: 'medicine' | 'item',
    id: string,
    name: string,
    currentStock: number,
    unit: string
  ) => {
    setAdjustTarget({ type, id, name, currentStock, unit });
    setAdjustDirection('add');
    setAdjustQty('5');
    setAdjustNotes('');
  };

  const openAddBill = () => {
    setEditingBill(null);
    setBillVendor('');
    setBillNumber('');
    setBillDate(getTodayLocalDateString());
    setBillCategory('Medicines');
    setBillAmount('');
    setBillNotes('');
    setBillImageDataUrl(undefined);
    setBillImageSizeKb(null);
    setRestockLines([]);
    setShowBillModal(true);
  };

  const openEditBill = (b: BillRecord) => {
    setEditingBill(b);
    setBillVendor(b.vendor_name);
    setBillNumber(b.bill_number || '');
    setBillDate(b.bill_date || getTodayLocalDateString());
    setBillCategory(b.category);
    setBillAmount(String(b.total_amount));
    setBillNotes(b.notes || '');
    setBillImageDataUrl(b.image_data_url);
    setBillImageSizeKb(null);
    setRestockLines([]);
    setShowBillModal(true);
  };

  // Submit handlers
  const handleSaveMedicine = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!medName.trim()) {
      showToast({ ok: false, message: 'Medicine name is required.' });
      return;
    }
    const rawCategory = isCustomMedCategory ? customMedCategoryInput : medCategory;
    const cleanedCategory = rawCategory.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!cleanedCategory) {
      showToast({ ok: false, message: 'Please enter a category name.' });
      return;
    }
    const finalCategory =
      availableMedCategories.find((c) => c.toLowerCase() === cleanedCategory.toLowerCase()) ||
      cleanedCategory;

    setBusy(true);
    try {
      const res = await onUpsertMedicine({
        medicine_id: editingMed?.medicine_id,
        name: medName.trim(),
        category: finalCategory,
        form_strength: medFormStrength.trim(),
        unit: medUnit,
        batch_number: medBatch.trim(),
        expiry_date: medExpiry,
        current_stock: Math.max(0, Number(medStock) || 0),
        min_stock_alert: Math.max(0, Number(medMinAlert) || 0),
        notes: medNotes.trim() || undefined,
      });
      showToast(res);
      if (res.ok) {
        if (
          !MEDICINE_CATEGORIES.some((c) => c.toLowerCase() === finalCategory.toLowerCase()) &&
          !storedCustomMedCategories.some((c) => c.toLowerCase() === finalCategory.toLowerCase())
        ) {
          const nextStored = [...storedCustomMedCategories, finalCategory];
          setStoredCustomMedCategories(nextStored);
          saveStoredCategories(CUSTOM_MED_CATEGORIES_KEY, nextStored);
        }
        setShowMedModal(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!itemName.trim()) {
      showToast({ ok: false, message: 'Item name is required.' });
      return;
    }
    const rawCategory = isCustomItemCategory ? customItemCategoryInput : itemCategory;
    const cleanedCategory = rawCategory.replace(/\s+/g, ' ').trim().slice(0, 60);
    if (!cleanedCategory) {
      showToast({ ok: false, message: 'Please enter a category name.' });
      return;
    }
    const finalCategory =
      availableItemCategories.find((c) => c.toLowerCase() === cleanedCategory.toLowerCase()) ||
      cleanedCategory;

    setBusy(true);
    try {
      const res = await onUpsertItem({
        item_id: editingItem?.item_id,
        name: itemName.trim(),
        category: finalCategory,
        unit: itemUnit,
        current_stock: Math.max(0, Number(itemStock) || 0),
        min_stock_alert: Math.max(0, Number(itemMinAlert) || 0),
        notes: itemNotes.trim() || undefined,
      });
      showToast(res);
      if (res.ok) {
        if (
          !ITEM_CATEGORIES.some((c) => c.toLowerCase() === finalCategory.toLowerCase()) &&
          !storedCustomItemCategories.some((c) => c.toLowerCase() === finalCategory.toLowerCase())
        ) {
          const nextStored = [...storedCustomItemCategories, finalCategory];
          setStoredCustomItemCategories(nextStored);
          saveStoredCategories(CUSTOM_ITEM_CATEGORIES_KEY, nextStored);
        }
        setShowItemModal(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const handleSaveAdjustStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    const mag = Math.abs(Number(adjustQty) || 0);
    if (mag <= 0) {
      showToast({ ok: false, message: 'Enter a quantity greater than zero.' });
      return;
    }
    const delta = adjustDirection === 'add' ? mag : -mag;
    setBusy(true);
    try {
      const res = await onAdjustStock({
        target_type: adjustTarget.type,
        target_id: adjustTarget.id,
        change_qty: delta,
        reason: 'adjustment',
        notes: adjustNotes.trim() || (adjustDirection === 'add' ? 'Manual restock' : 'Manual stock usage'),
      });
      showToast(res);
      if (res.ok) setAdjustTarget(null);
    } finally {
      setBusy(false);
    }
  };

  const handleQuickAdjustStock = async (
    type: 'medicine' | 'item',
    id: string,
    delta: number
  ) => {
    if (busy || quickAdjustingId) return;
    setQuickAdjustingId(id);
    try {
      const res = await onAdjustStock({
        target_type: type,
        target_id: id,
        change_qty: delta,
        reason: 'adjustment',
        notes: delta > 0 ? `Quick +${delta} desk adjustment` : `Quick ${delta} desk adjustment`,
      });
      showToast(res);
    } finally {
      setQuickAdjustingId(null);
    }
  };

  const handleBillFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showToast({ ok: false, message: 'Please choose an image file (JPG, PNG, or WebP).' });
      return;
    }
    setCompressingImage(true);
    try {
      const { dataUrl, sizeKb } = await compressBillImageFile(file);
      setBillImageDataUrl(dataUrl);
      setBillImageSizeKb(sizeKb);
    } catch (err) {
      showToast({
        ok: false,
        message: err instanceof Error ? err.message : 'Unable to process bill photo.',
      });
    } finally {
      setCompressingImage(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleAddRestockLine = () => {
    const firstMed = medicines[0];
    const firstItem = items[0];
    if (firstMed) {
      setRestockLines((prev) => [
        ...prev,
        { target_type: 'medicine', target_id: firstMed.medicine_id, qty: 10 },
      ]);
    } else if (firstItem) {
      setRestockLines((prev) => [
        ...prev,
        { target_type: 'item', target_id: firstItem.item_id, qty: 10 },
      ]);
    }
  };

  const handleSaveBill = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!billVendor.trim()) {
      showToast({ ok: false, message: 'Vendor or pharmacy name is required.' });
      return;
    }
    const amountNum = Number(billAmount);
    if (billAmount.trim() === '' || Number.isNaN(amountNum) || amountNum < 0) {
      showToast({ ok: false, message: 'Enter a valid bill amount in ₹.' });
      return;
    }
    setBusy(true);
    try {
      const res = editingBill
        ? await onUpdateBill({
            bill_id: editingBill.bill_id,
            vendor_name: billVendor.trim(),
            bill_number: billNumber.trim(),
            bill_date: billDate,
            category: billCategory,
            total_amount: amountNum,
            notes: billNotes.trim(),
            image_data_url: billImageDataUrl,
          })
        : await onCreateBill(
            {
              vendor_name: billVendor.trim(),
              bill_number: billNumber.trim(),
              bill_date: billDate,
              category: billCategory,
              total_amount: amountNum,
              notes: billNotes.trim() || undefined,
              image_data_url: billImageDataUrl,
            },
            restockLines.filter((l) => l.target_id && l.qty > 0)
          );
      showToast(res);
      if (res.ok) setShowBillModal(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-4">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold text-zinc-950 font-display tracking-tight truncate">
            Stock &amp; Bills
          </h1>
          <span className="text-xs text-zinc-500 tabular-nums">
            {medicines.length} medicines · {items.length} supplies · {bills.length} bills
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 shrink-0">
          <ExportPeriodPicker
            compact
            mode={exportPeriodMode}
            month={exportMonth}
            availableMonths={availableExportMonths}
            onModeChange={setExportPeriodMode}
            onMonthChange={setExportMonth}
            disabled={exportingFormat !== null}
          />
          <button
            type="button"
            disabled={exportingFormat !== null}
            onClick={handleDownloadCurrentPdf}
            title={`Download ${activeExportTab} as PDF${activeExportMonthLabel ? ` (${activeExportMonthLabel})` : ''}`}
            className="h-9 sm:h-8 px-2.5 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-all disabled:opacity-60 cursor-pointer"
          >
            {exportingFormat === 'pdf' ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileText className="w-3.5 h-3.5 text-zinc-500" />
            )}
            <span>PDF</span>
          </button>

          {onDownloadExcelSheet && (
            <button
              type="button"
              disabled={exportingFormat !== null}
              onClick={() => void handleDownloadCurrentExcel()}
              title={`Download ${activeExportTab} Excel (.xlsx)${activeExportMonthLabel ? ` (${activeExportMonthLabel})` : ''}`}
              className="h-9 sm:h-8 px-2.5 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-all disabled:opacity-60 cursor-pointer"
            >
              {exportingFormat === 'xlsx' ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Download className="w-3.5 h-3.5 text-zinc-500" />
              )}
              <span>Excel</span>
            </button>
          )}

          {activeTab === 'medicines' && (
            <button
              type="button"
              onClick={openAddMedicine}
              className="h-8 px-3 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.18)]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span className="sm:hidden">Add Med</span>
              <span className="hidden sm:inline">Add Medicine</span>
            </button>
          )}
          {activeTab === 'items' && (
            <button
              type="button"
              onClick={openAddItem}
              className="h-8 px-3 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.18)]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Supply</span>
            </button>
          )}
          {activeTab === 'bills' && (
            <button
              type="button"
              onClick={openAddBill}
              className="h-8 px-3 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:scale-[0.98] rounded-xl inline-flex items-center gap-1.5 whitespace-nowrap transition-all cursor-pointer shadow-[0_1px_2px_rgba(0,0,0,0.18)]"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Bill</span>
            </button>
          )}
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`banner-enter p-3 rounded-xl border flex items-center justify-between gap-3 text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50/90 border-emerald-200 text-emerald-900'
              : 'bg-rose-50/90 border-rose-200 text-rose-900'
          }`}
        >
          <span className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            {feedback.text}
          </span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Dismiss message"
            className="text-zinc-500 hover:text-zinc-900 p-0.5 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* UNIFIED SINGLE-SURFACE WORKSPACE CARD */}
      <div className="bg-white border border-zinc-200/85 rounded-2xl overflow-hidden shadow-[0_1px_2px_rgba(15,23,42,0.025)]">
        {/* Strip 1: Underline Section Tabs */}
        <div
          role="tablist"
          aria-label="Inventory and bills sections"
          className="px-2.5 sm:px-4 pt-2 bg-zinc-50/75 border-b border-zinc-200/80 flex items-center gap-0.5 sm:gap-1 overflow-x-auto no-scrollbar"
        >
          {(
            [
              {
                id: 'medicines' as const,
                mobileLabel: 'Medicines',
                label: 'Medicines',
                count: medicines.length,
                alertCount: medStats.lowOrOut + medStats.expiringOrExpired,
              },
              {
                id: 'items' as const,
                mobileLabel: 'Supplies',
                label: 'Supplies & Items',
                count: items.length,
                alertCount: itemStats.lowOrOut,
              },
              {
                id: 'bills' as const,
                mobileLabel: 'Bills',
                label: 'Bills & Receipts',
                count: bills.length,
                alertCount: 0,
              },
              {
                id: 'ledger' as const,
                mobileLabel: 'History',
                label: 'Stock History',
                count: stockTransactions.length,
                alertCount: 0,
              },
            ]
          ).map((tab) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setActiveTab(tab.id)}
                className={`relative px-2.5 sm:px-3.5 py-2 text-xs whitespace-nowrap transition-all duration-150 inline-flex items-center gap-1 sm:gap-1.5 shrink-0 cursor-pointer rounded-t-lg border-b-2 ${
                  isSelected
                    ? 'border-zinc-900 text-zinc-900 font-semibold bg-white shadow-[0_-1px_2px_rgba(0,0,0,0.03)]'
                    : 'border-transparent text-zinc-500 hover:text-zinc-950 hover:bg-zinc-100/60 font-medium'
                }`}
              >
                <span className="sm:hidden">{tab.mobileLabel}</span>
                <span className="hidden sm:inline">{tab.label}</span>
                <span
                  className={`tabular-nums text-xs ${
                    isSelected ? 'text-zinc-900/70' : 'text-zinc-500'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div key={activeTab} className="panel-enter">
        {/* ====================================================================
            TAB 1: MEDICINES INVENTORY
        ==================================================================== */}
        {activeTab === 'medicines' && (
          <>
            {/* Integrated Search & Status Filter Strip */}
            <div className="px-3.5 py-2.5 border-b border-zinc-200/80 bg-zinc-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={medSearch}
                  onChange={(e) => setMedSearch(e.target.value)}
                  placeholder="Search medicine, category, or strength..."
                  className="w-full h-9 sm:h-8 pl-8.5 pr-8 text-xs bg-white border border-zinc-200/90 rounded-lg placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10 transition-colors"
                />
                {medSearch && (
                  <button
                    type="button"
                    onClick={() => setMedSearch('')}
                    aria-label="Clear medicine search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-4 sm:inline-flex items-center gap-0.5 p-0.5 bg-zinc-200/70 rounded-lg w-full sm:w-auto shrink-0">
                {(
                  [
                    { key: 'all', mobileLabel: `All (${medStats.total})`, label: `All (${medStats.total})` },
                    { key: 'attention', mobileLabel: `Alert (${medStats.needsAttention})`, label: `Low / Expiring (${medStats.needsAttention})` },
                    { key: 'low', mobileLabel: `Low (${medStats.lowOrOut})`, label: `Low Stock (${medStats.lowOrOut})` },
                    { key: 'expiring', mobileLabel: `Exp (${medStats.expiringOrExpired})`, label: `Expiring (${medStats.expiringOrExpired})` },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    data-testid={`med-filter-${opt.key}`}
                    onClick={() => setMedFilter(opt.key)}
                    className={`h-7 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap text-center cursor-pointer tabular-nums ${
                      medFilter === opt.key
                        ? 'bg-white text-zinc-900 shadow-2xs font-semibold'
                        : 'text-zinc-600 hover:text-zinc-950'
                    }`}
                  >
                    <span className="sm:hidden">{opt.mobileLabel}</span>
                    <span className="hidden sm:inline">{opt.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Medicines Register List */}
            {filteredMedicines.length === 0 ? (
              <div className="py-14 px-4 text-center max-w-sm mx-auto">
                <p className="text-sm font-semibold text-zinc-950 font-display">
                  {medicines.length === 0 ? 'No medicines in stock yet' : 'No matching medicines'}
                </p>
                <p className="text-xs text-zinc-500 mt-1">
                  {medicines.length === 0
                    ? 'Add your infirmary medicines so stock updates automatically when visits are logged.'
                    : 'Try clearing the search or filter above.'}
                </p>
                {medicines.length === 0 && (
                  <button
                    type="button"
                    onClick={openAddMedicine}
                    className="mt-4 h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add First Medicine
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-zinc-100">
                {filteredMedicines.map((med) => {
                  const stockState = getStockStatus(med.current_stock, med.min_stock_alert);
                  const expiryState = getExpiryStatus(med.expiry_date);
                  return (
                    <div
                      key={med.medicine_id}
                      className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50/70 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <h3 className="text-sm font-semibold text-zinc-950">
                            {med.name}
                          </h3>
                          {med.form_strength && (
                            <span className="text-xs text-zinc-500">
                              {med.form_strength}
                            </span>
                          )}
                          <span className="text-zinc-300" aria-hidden="true">·</span>
                          <span className="text-xs text-zinc-500">{med.category}</span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
                          <span className="tabular-nums">
                            Stock:{' '}
                            <strong
                              className={
                                stockState === 'out'
                                  ? 'text-rose-700'
                                  : stockState === 'low'
                                    ? 'text-amber-700'
                                    : 'text-zinc-950'
                              }
                            >
                              {med.current_stock} {med.unit}
                            </strong>
                          </span>
                          <span
                            className={`text-xs ${
                              stockState === 'out'
                                ? 'text-rose-700 font-semibold'
                                : stockState === 'low'
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-zinc-500 font-normal'
                            }`}
                          >
                            {stockState === 'out'
                              ? 'Out of Stock'
                              : stockState === 'low'
                                ? `Low Stock (min ${med.min_stock_alert})`
                                : 'In Stock'}
                          </span>
                          {med.expiry_date && (
                            <>
                              <span className="text-zinc-300">·</span>
                              <span
                                className={`tabular-nums text-xs ${
                                  expiryState === 'expired'
                                    ? 'text-rose-700 font-semibold'
                                    : expiryState === 'expiring_soon'
                                      ? 'text-amber-700 font-semibold'
                                      : 'text-zinc-500'
                                }`}
                              >
                                Exp {med.expiry_date}
                                {formatExpiryDetail(med.expiry_date, expiryState)}
                              </span>
                            </>
                          )}
                        </div>
                        {med.notes && (
                          <p className="text-xs text-zinc-500 truncate">{med.notes}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-1 pt-2 sm:pt-0 border-t sm:border-t-0 border-zinc-100 shrink-0 flex-wrap">
                        <div
                          className="inline-flex items-center bg-zinc-50/80 border border-zinc-200/80 rounded-lg overflow-hidden mr-0.5"
                          role="group"
                          aria-label={`Quick adjust stock for ${med.name}`}
                        >
                          <button
                            type="button"
                            data-testid="quick-med-stock-minus-btn"
                            disabled={busy || quickAdjustingId === med.medicine_id || med.current_stock <= 0}
                            onClick={() => void handleQuickAdjustStock('medicine', med.medicine_id, -1)}
                            className="h-8 sm:h-7 px-2 text-xs font-medium tabular-nums text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/60 disabled:opacity-35 transition-colors cursor-pointer"
                            title={`Deduct 1 ${med.unit}`}
                          >
                            -1
                          </button>
                          <span className="w-px h-3.5 bg-zinc-200" aria-hidden="true" />
                          <button
                            type="button"
                            data-testid="quick-med-stock-plus-btn"
                            disabled={busy || quickAdjustingId === med.medicine_id}
                            onClick={() => void handleQuickAdjustStock('medicine', med.medicine_id, 1)}
                            className="h-8 sm:h-7 px-2 text-xs font-medium tabular-nums text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/60 disabled:opacity-35 transition-colors cursor-pointer"
                            title={`Add 1 ${med.unit}`}
                          >
                            +1
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            openAdjustStock(
                              'medicine',
                              med.medicine_id,
                              med.name,
                              med.current_stock,
                              med.unit
                            )
                          }
                          className="h-8 sm:h-7 px-2 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <ArrowUpDown className="w-3 h-3 text-zinc-500" />
                          <span>Stock</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditMedicine(med)}
                          className="h-8 sm:h-7 px-2 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 text-zinc-500" />
                          <span>Edit</span>
                        </button>
                        {confirmDeleteMedId === med.medicine_id ? (
                          <div className="flex items-center gap-1 ml-auto sm:ml-0">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                try {
                                  const res = await onDeleteMedicine(med.medicine_id);
                                  showToast(res);
                                  setConfirmDeleteMedId(null);
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="h-8 sm:h-7 px-2.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMedId(null)}
                              className="h-8 sm:h-7 px-2 text-xs text-zinc-500 hover:text-zinc-900 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteMedId(med.medicine_id)}
                            aria-label={`Delete ${med.name}`}
                            className="h-9 sm:h-7 w-9 sm:w-7 ml-auto sm:ml-0 text-zinc-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ====================================================================
            TAB 2: ITEMS & SUPPLIES INVENTORY
        ==================================================================== */}
        {activeTab === 'items' && (
          <>
            {/* Integrated Search & Status Filter Strip */}
            <div className="px-3.5 py-2.5 border-b border-zinc-200/80 bg-zinc-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={itemSearch}
                  onChange={(e) => setItemSearch(e.target.value)}
                  placeholder="Search bandages, cotton, pads, thermometer, ice packs..."
                  className="w-full h-9 sm:h-8 pl-8.5 pr-8 text-xs bg-white border border-zinc-200/90 rounded-lg placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 transition-colors"
                />
                {itemSearch && (
                  <button
                    type="button"
                    onClick={() => setItemSearch('')}
                    aria-label="Clear item search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                <span className="hidden md:inline text-xs text-zinc-500 tabular-nums">
                  {itemStats.totalUnits} total units
                </span>
                <div className="grid grid-cols-2 sm:inline-flex items-center gap-0.5 p-0.5 bg-zinc-200/70 rounded-lg w-full sm:w-auto shrink-0">
                  {(
                    [
                      { key: 'all', label: `All (${itemStats.total})` },
                      { key: 'low', label: `Low Stock (${itemStats.lowOrOut})` },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.key}
                      type="button"
                      onClick={() => setItemFilter(opt.key)}
                      className={`h-7 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap text-center cursor-pointer tabular-nums ${
                        itemFilter === opt.key
                          ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                          : 'text-zinc-600 hover:text-zinc-950'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {filteredItems.length === 0 ? (
              <div className="py-14 px-4 text-center max-w-sm mx-auto">
                <p className="text-sm font-semibold text-zinc-950 font-display">
                  {items.length === 0 ? 'No supplies tracked yet' : 'No matching supplies'}
                </p>
                <p className="text-xs text-zinc-500 mt-1">
                  {items.length === 0
                    ? 'Add bandages, gauze, cotton, ice packs, sanitary pads, or thermometers.'
                    : 'Try clearing the search or filter above.'}
                </p>
                {items.length === 0 && (
                  <button
                    type="button"
                    onClick={openAddItem}
                    className="mt-4 h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add First Supply
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-zinc-100">
                {filteredItems.map((it) => {
                  const stockState = getStockStatus(it.current_stock, it.min_stock_alert);
                  return (
                    <div
                      key={it.item_id}
                      className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50/70 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <h3 className="text-sm font-semibold text-zinc-950">{it.name}</h3>
                          <span className="text-zinc-300" aria-hidden="true">·</span>
                          <span className="text-xs text-zinc-500">{it.category}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-zinc-500">
                          <span className="tabular-nums">
                            Stock:{' '}
                            <strong
                              className={
                                stockState === 'out'
                                  ? 'text-rose-700'
                                  : stockState === 'low'
                                    ? 'text-amber-700'
                                    : 'text-zinc-950'
                              }
                            >
                              {it.current_stock} {it.unit}
                            </strong>
                          </span>
                          <span
                            className={`text-xs ${
                              stockState === 'out'
                                ? 'text-rose-700 font-semibold'
                                : stockState === 'low'
                                  ? 'text-amber-700 font-semibold'
                                  : 'text-zinc-500 font-normal'
                            }`}
                          >
                            {stockState === 'out'
                              ? 'Out of Stock'
                              : stockState === 'low'
                                ? `Low Stock (min ${it.min_stock_alert})`
                                : 'In Stock'}
                          </span>
                          {it.notes && (
                            <>
                              <span className="text-zinc-300">·</span>
                              <span className="text-zinc-500 truncate">{it.notes}</span>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1 pt-2 sm:pt-0 border-t sm:border-t-0 border-zinc-100 shrink-0 flex-wrap">
                        <div
                          className="inline-flex items-center bg-zinc-50/80 border border-zinc-200/80 rounded-lg overflow-hidden mr-0.5"
                          role="group"
                          aria-label={`Quick adjust stock for ${it.name}`}
                        >
                          <button
                            type="button"
                            data-testid="quick-item-stock-minus-btn"
                            disabled={busy || quickAdjustingId === it.item_id || it.current_stock <= 0}
                            onClick={() => void handleQuickAdjustStock('item', it.item_id, -1)}
                            className="h-8 sm:h-7 px-2 text-xs font-medium tabular-nums text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/60 disabled:opacity-35 transition-colors cursor-pointer"
                            title={`Deduct 1 ${it.unit}`}
                          >
                            -1
                          </button>
                          <span className="w-px h-3.5 bg-zinc-200" aria-hidden="true" />
                          <button
                            type="button"
                            data-testid="quick-item-stock-plus-btn"
                            disabled={busy || quickAdjustingId === it.item_id}
                            onClick={() => void handleQuickAdjustStock('item', it.item_id, 1)}
                            className="h-8 sm:h-7 px-2 text-xs font-medium tabular-nums text-zinc-600 hover:text-zinc-950 hover:bg-zinc-200/60 disabled:opacity-35 transition-colors cursor-pointer"
                            title={`Add 1 ${it.unit}`}
                          >
                            +1
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            openAdjustStock(
                              'item',
                              it.item_id,
                              it.name,
                              it.current_stock,
                              it.unit
                            )
                          }
                          className="h-8 sm:h-7 px-2 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <ArrowUpDown className="w-3 h-3 text-zinc-500" />
                          <span>Stock</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditItem(it)}
                          className="h-8 sm:h-7 px-2 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                        >
                          <Pencil className="w-3 h-3 text-zinc-500" />
                          <span>Edit</span>
                        </button>
                        {confirmDeleteItemId === it.item_id ? (
                          <div className="flex items-center gap-1 ml-auto sm:ml-0">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                try {
                                  const res = await onDeleteItem(it.item_id);
                                  showToast(res);
                                  setConfirmDeleteItemId(null);
                                } finally {
                                  setBusy(false);
                                }
                              }}
                              className="h-8 sm:h-7 px-2.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteItemId(null)}
                              className="h-8 sm:h-7 px-2 text-xs text-zinc-500 hover:text-zinc-900 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteItemId(it.item_id)}
                            aria-label={`Delete ${it.name}`}
                            className="h-9 sm:h-7 w-9 sm:w-7 ml-auto sm:ml-0 text-zinc-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ====================================================================
            TAB 3: BILLS & RECEIPTS LEDGER
        ==================================================================== */}
        {activeTab === 'bills' && (
          <>
            {/* Integrated Search, Spend Summary & Category Filter Strip */}
            <div className="px-3.5 py-2.5 border-b border-zinc-200/80 bg-zinc-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="relative flex-1">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={billSearch}
                  onChange={(e) => setBillSearch(e.target.value)}
                  placeholder="Search pharmacy, vendor, bill number, or notes..."
                  className="w-full h-9 sm:h-8 pl-8.5 pr-8 text-xs bg-white border border-zinc-200/90 rounded-lg placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 transition-colors"
                />
                {billSearch && (
                  <button
                    type="button"
                    onClick={() => setBillSearch('')}
                    aria-label="Clear bill search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between sm:justify-end gap-2.5 shrink-0">
                <span className="text-xs text-zinc-500 tabular-nums whitespace-nowrap">
                  <strong className="font-semibold text-zinc-900">{formatInr(billStats.totalSpend)}</strong> total ·{' '}
                  {billStats.photosCount} {billStats.photosCount === 1 ? 'photo' : 'photos'}
                </span>
                <CustomSelect
                  ariaLabel="Filter bills by category"
                  size="xs"
                  value={billCatFilter}
                  onChange={setBillCatFilter}
                  className="w-40 shrink-0"
                  options={[
                    { value: 'ALL', label: 'All Categories' },
                    ...BILL_CATEGORIES.map((c) => ({ value: c, label: c })),
                  ]}
                />
              </div>
            </div>

            {filteredBills.length === 0 ? (
              <div className="py-14 px-4 text-center max-w-sm mx-auto">
                <p className="text-sm font-semibold text-zinc-950 font-display">
                  {bills.length === 0 ? 'No bills logged yet' : 'No matching bills'}
                </p>
                <p className="text-xs text-zinc-500 mt-1">
                  {bills.length === 0
                    ? 'Save pharmacy or supplier bills, attach receipt photos, and restock items in one step.'
                    : 'Try clearing the search or category filter above.'}
                </p>
                {bills.length === 0 && (
                  <button
                    type="button"
                    onClick={openAddBill}
                    className="mt-4 h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add First Bill
                  </button>
                )}
              </div>
            ) : (
              <div className="divide-y divide-zinc-100">
                {filteredBills.map((bill) => {
                  const hasPhoto = hasRenderableAttachment(bill);
                  const billDriveLink = buildDriveViewLink(bill);
                  return (
                    <div
                      key={bill.bill_id}
                      className="px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50/70 transition-colors"
                    >
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        {hasPhoto ? (
                          <button
                            type="button"
                            onClick={() => setPreviewBill(bill)}
                            aria-label={`View bill photo for ${bill.vendor_name}`}
                            className="w-10 h-10 rounded-xl overflow-hidden border border-zinc-200/90 bg-zinc-100 shrink-0 hover:opacity-90 transition-opacity cursor-pointer flex items-center justify-center"
                          >
                            <DriveAttachmentImage
                              attachment={bill}
                              authToken={authToken}
                              alt={`Receipt from ${bill.vendor_name}`}
                              className="w-full h-full object-cover"
                            />
                          </button>
                        ) : (
                          <div className="w-10 h-10 rounded-xl border border-zinc-200/80 bg-zinc-50 shrink-0 flex items-center justify-center text-zinc-500">
                            <Receipt className="w-4 h-4" />
                          </div>
                        )}

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <h3 className="text-sm font-semibold text-zinc-950">
                              {bill.vendor_name}
                            </h3>
                            {bill.bill_number && (
                              <span className="tabular-nums text-xs text-zinc-500">
                                #{bill.bill_number}
                              </span>
                            )}
                            <span className="text-zinc-300">·</span>
                            <span className="text-xs text-zinc-500">{bill.category}</span>
                          </div>

                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-zinc-500">
                            <span className="tabular-nums text-zinc-600">
                              {bill.bill_date}
                            </span>
                            {billDriveLink && (
                              <>
                                <span className="text-zinc-300">·</span>
                                <span className="text-xs text-zinc-700 font-medium">
                                  Saved on Drive
                                </span>
                              </>
                            )}
                          </div>

                          {bill.notes && (
                            <p className="text-xs text-zinc-500 truncate">{bill.notes}</p>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-3 pt-2 sm:pt-0 border-t sm:border-t-0 border-zinc-100 shrink-0">
                        <span className="tabular-nums text-sm font-semibold text-zinc-950">
                          {formatInr(bill.total_amount)}
                        </span>

                        <div className="flex items-center gap-1.5">
                          {hasPhoto && (
                            <button
                              type="button"
                              onClick={() => setPreviewBill(bill)}
                              className="h-8 sm:h-7 px-2.5 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-100 border border-zinc-200/90 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Eye className="w-3 h-3" />
                              <span>Photo</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditBill(bill)}
                            className="h-8 sm:h-7 px-2.5 text-xs font-medium text-zinc-700 bg-zinc-100 hover:bg-zinc-200/70 rounded-lg inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Edit</span>
                          </button>
                          {confirmDeleteBillId === bill.bill_id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={async () => {
                                  setBusy(true);
                                  try {
                                    const res = await onDeleteBill(bill.bill_id);
                                    showToast(res);
                                    setConfirmDeleteBillId(null);
                                  } finally {
                                    setBusy(false);
                                  }
                                }}
                                className="h-8 sm:h-7 px-2.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteBillId(null)}
                                className="h-8 sm:h-7 px-2 text-xs text-zinc-500 hover:text-zinc-900 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteBillId(bill.bill_id)}
                              aria-label={`Delete bill ${bill.bill_id}`}
                              className="h-8 sm:h-7 px-2 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 border border-rose-200/80 rounded-lg inline-flex items-center cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ====================================================================
            TAB 4: STOCK LEDGER (AUDIT TRAIL)
        ==================================================================== */}
        {activeTab === 'ledger' && (
          <>
            <div className="px-3.5 py-2.5 border-b border-zinc-200/80 bg-zinc-50/40 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <p className="text-xs text-zinc-500">
                Automatic history of visit deductions, bill restocks, and manual stock updates.
              </p>
              <div className="grid grid-cols-3 sm:inline-flex items-center gap-0.5 p-0.5 bg-zinc-200/70 rounded-lg w-full sm:w-auto shrink-0">
                {(
                  [
                    { key: 'all', label: 'All' },
                    { key: 'medicine', label: 'Medicines' },
                    { key: 'item', label: 'Supplies' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => setLedgerFilter(opt.key)}
                    className={`h-7 px-2.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap text-center cursor-pointer ${
                      ledgerFilter === opt.key
                        ? 'bg-white text-zinc-950 shadow-2xs font-semibold'
                        : 'text-zinc-600 hover:text-zinc-950'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredLedger.length === 0 ? (
              <div className="py-12 px-4 text-center text-xs text-zinc-500">
                No stock movements logged yet.
              </div>
            ) : (
              <div className="divide-y divide-zinc-100">
                {filteredLedger.slice(0, 120).map((txn) => {
                  const isAdd = txn.change_qty > 0;
                  const reasonLabel =
                    txn.reason === 'visit'
                      ? 'Student Visit'
                      : txn.reason === 'bill_restock'
                        ? 'Bill Restock'
                        : txn.reason === 'menstrual'
                          ? 'Hygiene Care'
                          : 'Manual Update';
                  return (
                    <div
                      key={txn.txn_id}
                      className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3 text-xs hover:bg-zinc-50/60 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-zinc-950">{txn.target_name}</span>
                          <span className="text-zinc-300">·</span>
                          <span className="text-zinc-500 capitalize">{txn.target_type}</span>
                          <span className="text-zinc-300">·</span>
                          <span className="text-zinc-800 font-medium">{reasonLabel}</span>
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2 text-xs text-zinc-500">
                          <span className="tabular-nums">
                            {txn.created_at.slice(0, 16).replace('T', ' ')}
                          </span>
                          <span>· {txn.recorded_by}</span>
                          {txn.notes && <span>· {txn.notes}</span>}
                        </div>
                      </div>

                      <div className="text-right shrink-0 tabular-nums">
                        <span
                          className={`block text-sm font-semibold ${
                            isAdd ? 'text-emerald-700' : 'text-rose-700'
                          }`}
                        >
                          {isAdd ? `+${txn.change_qty}` : `${txn.change_qty}`}
                        </span>
                        {txn.balance_after !== undefined && (
                          <span className="block text-xs text-zinc-500">
                            Bal: {txn.balance_after}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
        </div>
      </div>

      {/* ====================================================================
          MODAL: ADD / EDIT MEDICINE
      ==================================================================== */}
      <ModalDialog
        open={showMedModal}
        onClose={() => setShowMedModal(false)}
        title={editingMed ? `Edit Medicine · ${editingMed.medicine_id}` : 'Add Medicine to Stock'}
        subtitle="Updates automatically when used in visits or restocked"
        icon={<Pill className="w-4 h-4 text-zinc-700" />}
        titleId="medicine-modal-title"
        footer={
          <div className="flex items-center justify-end gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setShowMedModal(false)}
              className="flex-1 sm:flex-none h-10 sm:h-9 px-3.5 text-xs font-medium text-zinc-600 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="medicine-upsert-form"
              disabled={busy}
              className="flex-1 sm:flex-none h-10 sm:h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{editingMed ? 'Save Changes' : 'Add Medicine'}</span>
            </button>
          </div>
        }
      >
        <form id="medicine-upsert-form" onSubmit={handleSaveMedicine} className="space-y-3.5">
          <div>
            <label htmlFor="med-name" className="block text-xs font-medium text-zinc-700 mb-1">
              Medicine Name *
            </label>
            <SmartAutocompleteInput
              id="med-name"
              domain="medicine"
              required
              value={medName}
              onValueChange={setMedName}
              placeholder="e.g. Paracetamol Syrup, ORS Electoral"
              className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor={isCustomMedCategory ? 'med-category-custom' : 'med-category'}
                  className="block text-xs font-medium text-zinc-700"
                >
                  Category
                </label>
                {isCustomMedCategory && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomMedCategory(false);
                      setCustomMedCategoryInput('');
                    }}
                    className="text-xs font-medium text-zinc-700 hover:text-zinc-950 cursor-pointer"
                  >
                    Choose from list
                  </button>
                )}
              </div>
              {isCustomMedCategory ? (
                <div>
                  <SmartAutocompleteInput
                    id="med-category-custom"
                    domain="medicine_category"
                    required
                    autoFocus
                    maxLength={60}
                    value={customMedCategoryInput}
                    onValueChange={setCustomMedCategoryInput}
                    placeholder="Type new category name..."
                    className="w-full h-10 px-3 text-sm bg-white border border-zinc-900 rounded-xl focus:outline-none focus:border-zinc-900"
                  />
                  <p className="mt-1 text-xs text-zinc-500">
                    Saved to dropdown for future medicines
                  </p>
                </div>
              ) : (
                <CustomSelect
                  id="med-category"
                  ariaLabel="Medicine category"
                  value={medCategory}
                  onChange={(val) => {
                    if (val === CUSTOM_CATEGORY_VALUE) {
                      setIsCustomMedCategory(true);
                      setCustomMedCategoryInput('');
                    } else {
                      setMedCategory(val);
                    }
                  }}
                  variant="subtle"
                  className="w-full"
                  options={[
                    ...availableMedCategories.map((c) => ({ value: c, label: c })),
                    { value: CUSTOM_CATEGORY_VALUE, label: '+ Add custom category...' },
                  ]}
                />
              )}
            </div>
            <div>
              <label htmlFor="med-strength" className="block text-xs font-medium text-zinc-700 mb-1">
                Form &amp; Strength
              </label>
              <SmartAutocompleteInput
                id="med-strength"
                domain="medicine_form"
                value={medFormStrength}
                onValueChange={setMedFormStrength}
                placeholder="e.g. 500mg Tablet / 60ml"
                className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="med-stock" className="block text-xs font-medium text-zinc-700 mb-1">
                Current Stock
              </label>
              <input
                id="med-stock"
                type="number"
                min="0"
                step="any"
                value={medStock}
                onChange={(e) => setMedStock(e.target.value)}
                className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
            <div>
              <label htmlFor="med-unit" className="block text-xs font-medium text-zinc-700 mb-1">
                Unit
              </label>
              <CustomSelect
                id="med-unit"
                ariaLabel="Medicine stock unit"
                value={medUnit}
                onChange={setMedUnit}
                variant="subtle"
                className="w-full"
                options={MEDICINE_UNITS.map((u) => ({ value: u, label: u }))}
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="med-min" className="block text-xs font-medium text-zinc-700 mb-1">
                Low Stock Alert
              </label>
              <input
                id="med-min"
                type="number"
                min="0"
                step="any"
                value={medMinAlert}
                onChange={(e) => setMedMinAlert(e.target.value)}
                className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="med-expiry" className="block text-xs font-medium text-zinc-700 mb-1">
                Expiry Date
              </label>
              <DateTimePicker
                id="med-expiry"
                mode="date"
                ariaLabel="Expiry Date"
                value={medExpiry}
                onChange={setMedExpiry}
                clearable
                placeholder="Optional"
              />
            </div>
            <div>
              <label htmlFor="med-batch" className="block text-xs font-medium text-zinc-700 mb-1">
                Batch Number
              </label>
              <input
                id="med-batch"
                type="text"
                value={medBatch}
                onChange={(e) => setMedBatch(e.target.value)}
                placeholder="Optional"
                className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="med-notes" className="block text-xs font-medium text-zinc-700 mb-1">
              Notes (Optional)
            </label>
            <SmartAutocompleteInput
              id="med-notes"
              domain="notes"
              value={medNotes}
              onValueChange={setMedNotes}
              placeholder="Shelf location, dosage instructions..."
              className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>
        </form>
      </ModalDialog>

      {/* ====================================================================
          MODAL: ADD / EDIT ITEM
      ==================================================================== */}
      <ModalDialog
        open={showItemModal}
        onClose={() => setShowItemModal(false)}
        title={editingItem ? `Edit Item · ${editingItem.item_id}` : 'Add Infirmary Item'}
        subtitle="Bandages, gauze, cotton, ice packs, hygiene supplies, and equipment"
        icon={<Package className="w-4 h-4 text-zinc-700" />}
        titleId="item-modal-title"
        footer={
          <div className="flex items-center justify-end gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setShowItemModal(false)}
              className="flex-1 sm:flex-none h-10 sm:h-9 px-3.5 text-xs font-medium text-zinc-600 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="item-upsert-form"
              disabled={busy}
              className="flex-1 sm:flex-none h-10 sm:h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{editingItem ? 'Save Changes' : 'Add Item'}</span>
            </button>
          </div>
        }
      >
        <form id="item-upsert-form" onSubmit={handleSaveItem} className="space-y-3.5">
          <div>
            <label htmlFor="item-name" className="block text-xs font-medium text-zinc-700 mb-1">
              Item Name *
            </label>
            <SmartAutocompleteInput
              id="item-name"
              domain="item"
              required
              value={itemName}
              onValueChange={setItemName}
              placeholder="e.g. Sterile Cotton Roll, Crepe Bandage, Sanitary Pads"
              className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label
                  htmlFor={isCustomItemCategory ? 'item-cat-custom' : 'item-cat'}
                  className="block text-xs font-medium text-zinc-700"
                >
                  Category
                </label>
                {isCustomItemCategory && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsCustomItemCategory(false);
                      setCustomItemCategoryInput('');
                    }}
                    className="text-xs font-medium text-zinc-700 hover:text-zinc-950 cursor-pointer"
                  >
                    Choose from list
                  </button>
                )}
              </div>
              {isCustomItemCategory ? (
                <div>
                  <SmartAutocompleteInput
                    id="item-cat-custom"
                    domain="item_category"
                    required
                    autoFocus
                    maxLength={60}
                    value={customItemCategoryInput}
                    onValueChange={setCustomItemCategoryInput}
                    placeholder="Type new category name..."
                    className="w-full h-10 px-3 text-sm bg-white border border-zinc-900 rounded-xl focus:outline-none focus:border-zinc-900"
                  />
                  <p className="mt-1 text-xs text-zinc-500">
                    Saved to dropdown for future items
                  </p>
                </div>
              ) : (
                <CustomSelect
                  id="item-cat"
                  ariaLabel="Item category"
                  value={itemCategory}
                  onChange={(val) => {
                    if (val === CUSTOM_CATEGORY_VALUE) {
                      setIsCustomItemCategory(true);
                      setCustomItemCategoryInput('');
                    } else {
                      setItemCategory(val);
                    }
                  }}
                  variant="subtle"
                  className="w-full"
                  options={[
                    ...availableItemCategories.map((c) => ({ value: c, label: c })),
                    { value: CUSTOM_CATEGORY_VALUE, label: '+ Add custom category...' },
                  ]}
                />
              )}
            </div>
            <div>
              <label htmlFor="item-unit" className="block text-xs font-medium text-zinc-700 mb-1">
                Unit
              </label>
              <CustomSelect
                id="item-unit"
                ariaLabel="Item unit"
                value={itemUnit}
                onChange={setItemUnit}
                variant="subtle"
                className="w-full"
                options={ITEM_UNITS.map((u) => ({ value: u, label: u }))}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="item-stock" className="block text-xs font-medium text-zinc-700 mb-1">
                Current Stock
              </label>
              <input
                id="item-stock"
                type="number"
                min="0"
                step="any"
                value={itemStock}
                onChange={(e) => setItemStock(e.target.value)}
                className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
            <div>
              <label htmlFor="item-min" className="block text-xs font-medium text-zinc-700 mb-1">
                Low Stock Alert
              </label>
              <input
                id="item-min"
                type="number"
                min="0"
                step="any"
                value={itemMinAlert}
                onChange={(e) => setItemMinAlert(e.target.value)}
                className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
          </div>

          <div>
            <label htmlFor="item-notes" className="block text-xs font-medium text-zinc-700 mb-1">
              Notes / Storage Shelf (Optional)
            </label>
            <SmartAutocompleteInput
              id="item-notes"
              domain="notes"
              value={itemNotes}
              onValueChange={setItemNotes}
              placeholder="e.g. Cabinet B, First-Aid Kit #2"
              className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>
        </form>
      </ModalDialog>

      {/* ====================================================================
          MODAL: QUICK STOCK ADJUSTMENT
      ==================================================================== */}
      <ModalDialog
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        title={adjustTarget ? `Adjust Stock · ${adjustTarget.name}` : 'Adjust Stock'}
        subtitle={
          adjustTarget
            ? `Current balance: ${adjustTarget.currentStock} ${adjustTarget.unit}`
            : undefined
        }
        icon={<SlidersHorizontal className="w-4 h-4 text-zinc-700" />}
        titleId="adjust-stock-modal-title"
        maxWidthClass="max-w-md"
        footer={
          <div className="flex items-center justify-end gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setAdjustTarget(null)}
              className="flex-1 sm:flex-none h-10 sm:h-9 px-3.5 text-xs font-medium text-zinc-600 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="adjust-stock-form"
              disabled={busy}
              className="flex-1 sm:flex-none h-10 sm:h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Update Stock</span>
            </button>
          </div>
        }
      >
        <form id="adjust-stock-form" onSubmit={handleSaveAdjustStock} className="space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 bg-zinc-200/60 rounded-xl">
            <button
              type="button"
              onClick={() => setAdjustDirection('add')}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                adjustDirection === 'add'
                  ? 'bg-white text-emerald-800 shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              + Add Stock
            </button>
            <button
              type="button"
              onClick={() => setAdjustDirection('remove')}
              className={`py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer ${
                adjustDirection === 'remove'
                  ? 'bg-white text-rose-700 shadow-2xs'
                  : 'text-zinc-600 hover:text-zinc-950'
              }`}
            >
              − Deduct Stock
            </button>
          </div>

          <div>
            <label htmlFor="adj-qty" className="block text-xs font-medium text-zinc-700 mb-1">
              Quantity ({adjustTarget?.unit || 'units'}) *
            </label>
            <input
              id="adj-qty"
              type="number"
              min="0.1"
              step="any"
              required
              value={adjustQty}
              onChange={(e) => setAdjustQty(e.target.value)}
              className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
            {adjustTarget && (
              <p className="text-xs tabular-nums text-zinc-500 mt-1">
                New balance:{' '}
                <strong className="text-zinc-950">
                  {Math.max(
                    0,
                    Number(
                      (
                        adjustTarget.currentStock +
                        (adjustDirection === 'add'
                          ? Math.abs(Number(adjustQty) || 0)
                          : -Math.abs(Number(adjustQty) || 0))
                      ).toFixed(2)
                    )
                  )}{' '}
                  {adjustTarget.unit}
                </strong>
              </p>
            )}
          </div>

          <div>
            <label htmlFor="adj-notes" className="block text-xs font-medium text-zinc-700 mb-1">
              Reason / Notes
            </label>
            <SmartAutocompleteInput
              id="adj-notes"
              domain="notes"
              value={adjustNotes}
              onValueChange={setAdjustNotes}
              placeholder="e.g. Monthly restock, expired batch removed..."
              className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>
        </form>
      </ModalDialog>

      {/* ====================================================================
          MODAL: RECORD / EDIT BILL + PHOTO UPLOAD + OPTIONAL RESTOCK
      ==================================================================== */}
      <ModalDialog
        open={showBillModal}
        onClose={() => setShowBillModal(false)}
        title={editingBill ? `Edit Bill · ${editingBill.bill_id}` : 'Record Infirmary Bill'}
        subtitle="Bill photos are saved safely to Google Drive"
        icon={<Receipt className="w-4 h-4 text-zinc-700" />}
        titleId="bill-modal-title"
        maxWidthClass="max-w-xl"
        footer={
          <div className="flex items-center justify-end gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setShowBillModal(false)}
              className="flex-1 sm:flex-none h-10 sm:h-9 px-3.5 text-xs font-medium text-zinc-600 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="bill-upsert-form"
              disabled={busy || compressingImage}
              className="flex-1 sm:flex-none h-10 sm:h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{busy ? 'Saving...' : editingBill ? 'Save Changes' : 'Save Bill'}</span>
            </button>
          </div>
        }
      >
        <form id="bill-upsert-form" onSubmit={handleSaveBill} className="space-y-3.5 sm:space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="bill-vendor" className="block text-xs font-medium text-zinc-700 mb-1">
                Pharmacy / Vendor Name *
              </label>
              <SmartAutocompleteInput
                id="bill-vendor"
                domain="vendor"
                required
                value={billVendor}
                onValueChange={setBillVendor}
                placeholder="e.g. Apollo Pharmacy, Sai Medicals"
                className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
            <div>
              <label htmlFor="bill-number" className="block text-xs font-medium text-zinc-700 mb-1">
                Invoice / Bill Number
              </label>
              <input
                id="bill-number"
                type="text"
                value={billNumber}
                onChange={(e) => setBillNumber(e.target.value)}
                placeholder="e.g. INV-2026-412"
                className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="bill-date" className="block text-xs font-medium text-zinc-700 mb-1">
                Bill Date *
              </label>
              <DateTimePicker
                id="bill-date"
                mode="date"
                ariaLabel="Bill Date"
                value={billDate}
                onChange={setBillDate}
                required
              />
            </div>
            <div>
              <label htmlFor="bill-amount" className="block text-xs font-medium text-zinc-700 mb-1">
                Total Amount (₹) *
              </label>
              <input
                id="bill-amount"
                type="number"
                min="0"
                step="any"
                required
                value={billAmount}
                onChange={(e) => setBillAmount(e.target.value)}
                placeholder="0.00"
                className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
              />
            </div>
            <div className="col-span-2 sm:col-span-1">
              <label htmlFor="bill-cat" className="block text-xs font-medium text-zinc-700 mb-1">
                Category
              </label>
              <CustomSelect
                id="bill-cat"
                ariaLabel="Bill category"
                value={billCategory}
                onChange={(v) => setBillCategory(v as BillCategory)}
                variant="subtle"
                className="w-full"
                options={BILL_CATEGORIES.map((c) => ({ value: c, label: c }))}
              />
            </div>
          </div>

          {/* Bill Photo Upload (create & edit) */}
          <div className="space-y-2">
            <span className="block text-xs font-medium text-zinc-700">
              Bill / Receipt Photo (Optional)
            </span>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleBillFileSelect}
              className="hidden"
            />
            {billImageDataUrl || hasRenderableAttachment(editingBill || undefined) ? (
              <div className="p-3 bg-zinc-50 border border-zinc-200/90 rounded-xl flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-14 h-14 rounded-lg overflow-hidden border border-zinc-200/90 shrink-0 bg-white">
                    <DriveAttachmentImage
                      attachment={
                        billImageDataUrl
                          ? { image_data_url: billImageDataUrl }
                          : editingBill || undefined
                      }
                      authToken={authToken}
                      alt="Bill receipt preview"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-zinc-950">Receipt photo attached</p>
                    <p className="text-xs tabular-nums text-zinc-500">
                      {billImageSizeKb
                        ? `Compressed to ${billImageSizeKb} KB JPEG`
                        : editingBill && !billImageSizeKb
                          ? 'Existing receipt attached'
                          : 'Ready to upload'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="h-8 px-2.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-100 rounded-lg cursor-pointer"
                  >
                    Replace
                  </button>
                  {billImageDataUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setBillImageDataUrl(undefined);
                        setBillImageSizeKb(null);
                      }}
                      className="h-8 px-2 text-xs text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer"
                    >
                      Remove
                    </button>
                  )}
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={compressingImage}
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-4 px-4 border border-dashed border-zinc-300 hover:border-zinc-500 bg-zinc-50/70 hover:bg-zinc-100/70 rounded-xl flex items-center justify-center gap-2 text-xs font-medium text-zinc-700 transition-colors cursor-pointer"
              >
                <Camera className="w-4 h-4 text-zinc-700" />
                <span>
                  {compressingImage
                    ? 'Compressing photo...'
                    : 'Take Photo or Upload Receipt Image (JPG / PNG)'}
                </span>
              </button>
            )}
          </div>

          {/* Optional Restock Inventory Lines on new bills */}
          {!editingBill && (medicines.length > 0 || items.length > 0) && (
            <div className="pt-3 border-t border-zinc-100 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <span className="block text-xs font-semibold text-zinc-800">
                    Auto-Restock Inventory (Optional)
                  </span>
                  <span className="block text-xs text-zinc-500">
                    Link purchased medicines or items to increase stock automatically.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleAddRestockLine}
                  className="h-8 px-2.5 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-100 border border-zinc-200/90 rounded-lg inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Stock Line</span>
                </button>
              </div>

              {restockLines.length > 0 && (
                <div className="space-y-2">
                  {restockLines.map((line, idx) => {
                    const targetOptions =
                      line.target_type === 'medicine'
                        ? medicines.map((m) => ({
                            value: m.medicine_id,
                            label: `${m.name} (${m.current_stock} ${m.unit})`,
                          }))
                        : items.map((it) => ({
                            value: it.item_id,
                            label: `${it.name} (${it.current_stock} ${it.unit})`,
                          }));

                    return (
                      <div
                        key={idx}
                        className="p-2.5 bg-zinc-50 border border-zinc-200/80 rounded-xl grid grid-cols-12 gap-2 items-center"
                      >
                        <div className="col-span-4 sm:col-span-3">
                          <CustomSelect
                            ariaLabel="Restock target type"
                            size="sm"
                            value={line.target_type}
                            onChange={(val) => {
                              const nextType = val === 'item' ? 'item' : 'medicine';
                              const defaultId =
                                nextType === 'medicine'
                                  ? medicines[0]?.medicine_id || ''
                                  : items[0]?.item_id || '';
                              setRestockLines((prev) =>
                                prev.map((r, i) =>
                                  i === idx
                                    ? { ...r, target_type: nextType, target_id: defaultId }
                                    : r
                                )
                              );
                            }}
                            options={[
                              ...(medicines.length > 0 ? [{ value: 'medicine', label: 'Medicine' }] : []),
                              ...(items.length > 0 ? [{ value: 'item', label: 'Item' }] : []),
                            ]}
                          />
                        </div>
                        <div className="col-span-5 sm:col-span-6">
                          <CustomSelect
                            ariaLabel="Select inventory item to restock"
                            size="sm"
                            value={line.target_id}
                            onChange={(val) =>
                              setRestockLines((prev) =>
                                prev.map((r, i) => (i === idx ? { ...r, target_id: val } : r))
                              )
                            }
                            options={targetOptions}
                          />
                        </div>
                        <div className="col-span-2 sm:col-span-2">
                          <input
                            type="number"
                            min="1"
                            step="any"
                            aria-label="Restock quantity"
                            value={line.qty}
                            onChange={(e) =>
                              setRestockLines((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, qty: Math.max(0, Number(e.target.value) || 0) } : r
                                )
                              )
                            }
                            className="w-full h-9 px-2 text-xs tabular-nums bg-white border border-zinc-200/90 rounded-lg focus:outline-none focus:border-zinc-900"
                          />
                        </div>
                        <div className="col-span-1 flex justify-end">
                          <button
                            type="button"
                            onClick={() =>
                              setRestockLines((prev) => prev.filter((_, i) => i !== idx))
                            }
                            aria-label="Remove restock line"
                            className="p-1 text-zinc-400 hover:text-rose-600 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div>
            <label htmlFor="bill-notes" className="block text-xs font-medium text-zinc-700 mb-1">
              Notes (Optional)
            </label>
            <SmartAutocompleteInput
              id="bill-notes"
              domain="notes"
              value={billNotes}
              onValueChange={setBillNotes}
              placeholder="Items summary, medicines/supplies purchased, remarks..."
              className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
            />
          </div>
        </form>
      </ModalDialog>

      {/* ====================================================================
          MODAL: BILL PHOTO LIGHTBOX PREVIEW
      ==================================================================== */}
      <ModalDialog
        open={Boolean(previewBill)}
        onClose={() => setPreviewBill(null)}
        title={previewBill ? `${previewBill.vendor_name} · ${formatInr(previewBill.total_amount)}` : 'Bill Photo'}
        subtitle={
          previewBill
            ? `${previewBill.bill_date}${previewBill.bill_number ? ` · #${previewBill.bill_number}` : ''} · ${previewBill.category}`
            : undefined
        }
        icon={<Receipt className="w-4 h-4 text-zinc-700" />}
        titleId="bill-photo-preview-title"
        maxWidthClass="max-w-2xl"
        footer={
          <div className="w-full flex items-center justify-between gap-2">
            {buildDriveViewLink(previewBill || undefined) ? (
              <a
                href={buildDriveViewLink(previewBill || undefined)}
                target="_blank"
                rel="noopener noreferrer"
                className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white hover:bg-zinc-50 border border-zinc-200/90 rounded-xl inline-flex items-center gap-1.5"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>Open in Google Drive</span>
              </a>
            ) : (
              <span className="text-xs text-zinc-500">
                Stored locally; sync updated Code.gs to archive to Google Drive.
              </span>
            )}
            <button
              type="button"
              onClick={() => setPreviewBill(null)}
              className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl cursor-pointer"
            >
              Close
            </button>
          </div>
        }
      >
        {previewBill && (
          <div className="space-y-3">
            <div className="rounded-xl overflow-hidden border border-zinc-200/90 bg-zinc-100 flex items-center justify-center min-h-[16rem] max-h-[65vh]">
              {hasRenderableAttachment(previewBill) ? (
                <DriveAttachmentImage
                  attachment={previewBill}
                  authToken={authToken}
                  alt={`Bill receipt from ${previewBill.vendor_name}`}
                  className="max-h-[65vh] w-auto object-contain"
                  fallbackIconClassName="w-8 h-8 text-zinc-400"
                  loadingContainerClassName="w-full py-16 flex items-center justify-center text-zinc-400"
                  fallbackContainerClassName="w-full py-16 flex items-center justify-center text-zinc-400"
                />
              ) : (
                <div className="py-12 text-center text-xs text-zinc-500">Preview unavailable</div>
              )}
            </div>
            {previewBill.notes && (
              <p className="text-xs text-zinc-600 bg-zinc-50 p-3 rounded-xl border border-zinc-200/80">
                {previewBill.notes}
              </p>
            )}
          </div>
        )}
      </ModalDialog>
    </div>
  );
};
