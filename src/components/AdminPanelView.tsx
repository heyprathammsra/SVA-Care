import React, { useState, useMemo, useDeferredValue, useEffect } from 'react';
import {
  Pencil,
  Trash2,
  Check,
  X,
  Eye,
  EyeOff,
  Search,
  FileSpreadsheet,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Plus,
  ShieldCheck,
  RefreshCw,
  Store,
} from 'lucide-react';
import {
  sanitizeClassSectionName,
  searchStudents,
  formatHHMMTo12h,
  formatStudentName,
  DEFAULT_INFIRMARY_SETTINGS,
  type StudentRecord,
  type AppUserRecord,
  type InfirmarySettings,
} from '../utils/nurseLogic';
import {
  filterAuditEvents,
  formatAuditEventMeta,
  type AuditEventCategory,
  type SecurityAuditEventItem,
} from '../utils/enterpriseHelpers';
import { type AuthRole, type AuthUser } from '../utils/auth';
import { CustomSelect } from './CustomSelect';
import { DateTimePicker } from './DateTimePicker';
import { ModalDialog } from './ModalDialog';

export interface AdminActionResult {
  ok: boolean;
  message: string;
}

export interface SecurityAuditPayload {
  ok: boolean;
  activeSessions?: number;
  hashedUsersCount?: number;
  totalUsersCount?: number;
  recentEvents?: SecurityAuditEventItem[];
  message?: string;
}

interface AdminPanelViewProps {
  currentUser: AuthUser;
  students: StudentRecord[];
  classes: string[];
  users: AppUserRecord[];
  settings?: InfirmarySettings;
  onCreateStudent: (
    fullName: string,
    section: string,
    rollNumber: string,
    activeStatus?: 'Active' | 'Inactive',
    grNumber?: string
  ) => Promise<AdminActionResult>;
  onUpdateStudent: (student: StudentRecord) => Promise<AdminActionResult>;
  onCreateClass: (className: string) => Promise<AdminActionResult>;
  onRenameClass: (oldName: string, newName: string) => Promise<AdminActionResult>;
  onDeleteClass: (className: string) => Promise<AdminActionResult>;
  onUpsertUser: (user: AppUserRecord) => Promise<AdminActionResult>;
  onDeleteUser: (username: string) => Promise<AdminActionResult>;
  onUpdateSchoolHours?: (start: string, end: string) => Promise<AdminActionResult>;
  onFetchSecurityAudit?: () => Promise<SecurityAuditPayload>;
  initialTab?: AdminTab;
  initialTabNonce?: number;
  onOpenStudentProfile: (studentId: string) => void;
  onOpenSheetsSetup: () => void;
  onOpenSchoolStore?: () => void;
  onBackToHome: () => void;
}

export type AdminTab = 'users' | 'classes' | 'students' | 'hours' | 'audit';

const ROLE_META: Record<AuthRole, { label: string; defaultBadge: string; textClass: string }> = {
  admin: {
    label: 'Admin',
    defaultBadge: 'System Admin',
    textClass: 'text-zinc-900 font-medium',
  },
  nurse: {
    label: 'Nurse',
    defaultBadge: 'Infirmary Nurse',
    textClass: 'text-zinc-700 font-medium',
  },
  store: {
    label: 'Store',
    defaultBadge: 'School Store',
    textClass: 'text-zinc-900 font-medium',
  },
};

export const AdminPanelView: React.FC<AdminPanelViewProps> = ({
  currentUser,
  students,
  classes,
  users,
  settings = DEFAULT_INFIRMARY_SETTINGS,
  onCreateStudent,
  onUpdateStudent,
  onCreateClass,
  onRenameClass,
  onDeleteClass,
  onUpsertUser,
  onDeleteUser,
  onUpdateSchoolHours,
  onFetchSecurityAudit,
  initialTab,
  initialTabNonce,
  onOpenStudentProfile,
  onOpenSheetsSetup,
  onOpenSchoolStore,
  onBackToHome,
}) => {
  const [activeTab, setActiveTab] = useState<AdminTab>(initialTab || 'users');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );
  const [busy, setBusy] = useState(false);

  // Admin Activity & Security Audit Log state
  const [auditData, setAuditData] = useState<SecurityAuditPayload | null>(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditCategory, setAuditCategory] = useState<AuditEventCategory>('all');
  const [auditSearch, setAuditSearch] = useState('');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
      setFeedback(null);
    }
  }, [initialTab, initialTabNonce]);

  const loadSecurityAudit = async () => {
    if (!onFetchSecurityAudit) return;
    setAuditLoading(true);
    try {
      const res = await onFetchSecurityAudit();
      setAuditData(res);
    } finally {
      setAuditLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'audit' && onFetchSecurityAudit) {
      void loadSecurityAudit();
    }
  }, [activeTab]);

  const filteredAuditEvents = useMemo(
    () => filterAuditEvents(auditData?.recentEvents || [], auditCategory, auditSearch),
    [auditData?.recentEvents, auditCategory, auditSearch]
  );

  // School Hours / Shift Settings state
  const [hoursStart, setHoursStart] = useState(
    settings.school_hours_start || DEFAULT_INFIRMARY_SETTINGS.school_hours_start
  );
  const [hoursEnd, setHoursEnd] = useState(
    settings.school_hours_end || DEFAULT_INFIRMARY_SETTINGS.school_hours_end
  );

  useEffect(() => {
    setHoursStart(settings.school_hours_start || DEFAULT_INFIRMARY_SETTINGS.school_hours_start);
    setHoursEnd(settings.school_hours_end || DEFAULT_INFIRMARY_SETTINGS.school_hours_end);
  }, [settings.school_hours_start, settings.school_hours_end]);

  useEffect(() => {
    if (!feedback || feedback.type !== 'success') return;
    const timer = window.setTimeout(() => setFeedback(null), 3500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  // ============================================================================
  // USERS & ROLES STATE
  // ============================================================================
  const [editingUsername, setEditingUsername] = useState<string | null>(null);
  const [userIdInput, setUserIdInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [showFormPassword, setShowFormPassword] = useState(false);
  const [roleInput, setRoleInput] = useState<AuthRole>('nurse');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [badgeTitleInput, setBadgeTitleInput] = useState('');
  const [userStatusInput, setUserStatusInput] = useState<'Active' | 'Inactive'>('Active');
  const [confirmDeleteUser, setConfirmDeleteUser] = useState<string | null>(null);

  const effectiveUsers = useMemo(() => {
    const byKey = new Map<string, AppUserRecord>();
    for (const u of users) {
      const key = (u.username || '').trim().toLowerCase();
      if (!key) continue;
      if (u.role !== 'admin' && u.role !== 'nurse' && u.role !== 'store') continue;
      byKey.set(key, { ...u, username: key });
    }
    const roleOrder: Record<AuthRole, number> = { admin: 0, nurse: 1, store: 2 };
    return Array.from(byKey.values()).sort((a, b) => {
      const rDiff = roleOrder[a.role] - roleOrder[b.role];
      if (rDiff !== 0) return rDiff;
      return a.username.localeCompare(b.username);
    });
  }, [users]);

  // ============================================================================
  // CLASSES STATE
  // ============================================================================
  const [newClassInput, setNewClassInput] = useState('');
  const [renamingClass, setRenamingClass] = useState<string | null>(null);
  const [renameClassInput, setRenameClassInput] = useState('');
  const [confirmDeleteClass, setConfirmDeleteClass] = useState<string | null>(null);

  const sanitizedNewClassPreview = useMemo(
    () => sanitizeClassSectionName(newClassInput),
    [newClassInput]
  );

  const studentCountByClass = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of students) {
      const key = s.section.trim().toLowerCase();
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [students]);

  // ============================================================================
  // STUDENTS STATE
  // ============================================================================
  const [studentSearch, setStudentSearch] = useState('');
  const [studentClassFilter, setStudentClassFilter] = useState('ALL');
  const [studentStatusFilter, setStudentStatusFilter] = useState<'ALL' | 'Active' | 'Inactive'>(
    'ALL'
  );
  const [showCreateStudentCard, setShowCreateStudentCard] = useState(false);
  const [createStuName, setCreateStuName] = useState('');
  const [createStuClass, setCreateStuClass] = useState(classes[0] || 'Sparkle');
  const [createStuRoll, setCreateStuRoll] = useState('');
  const [createStuGrNumber, setCreateStuGrNumber] = useState('');
  const [createStuStatus, setCreateStuStatus] = useState<'Active' | 'Inactive'>('Active');

  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [editStuName, setEditStuName] = useState('');
  const [editStuClass, setEditStuClass] = useState('');
  const [editStuRoll, setEditStuRoll] = useState('');
  const [editStuGrNumber, setEditStuGrNumber] = useState('');
  const [editStuStatus, setEditStuStatus] = useState<'Active' | 'Inactive'>('Active');

  const deferredStudentSearch = useDeferredValue(studentSearch);
  const [adminVisibleStudents, setAdminVisibleStudents] = useState<number>(50);

  useEffect(() => {
    setAdminVisibleStudents(50);
  }, [deferredStudentSearch, studentClassFilter, studentStatusFilter]);

  useEffect(() => {
    if (classes.length > 0 && !classes.includes(createStuClass)) {
      setCreateStuClass(classes[0]);
    }
  }, [classes, createStuClass]);

  const filteredStudents = useMemo(() => {
    let list = searchStudents(students, deferredStudentSearch, studentClassFilter);
    if (studentStatusFilter !== 'ALL') {
      list = list.filter((s) => s.active_status === studentStatusFilter);
    }
    return list;
  }, [students, deferredStudentSearch, studentClassFilter, studentStatusFilter]);

  const showToast = (res: AdminActionResult) => {
    setFeedback({ type: res.ok ? 'success' : 'error', text: res.message });
  };

  // ============================================================================
  // USER HANDLERS
  // ============================================================================
  const resetUserForm = () => {
    setEditingUsername(null);
    setUserIdInput('');
    setPasswordInput('');
    setRoleInput('nurse');
    setDisplayNameInput('');
    setBadgeTitleInput('');
    setUserStatusInput('Active');
    setShowFormPassword(false);
  };

  const startEditUser = (u: AppUserRecord) => {
    setEditingUsername(u.username);
    setUserIdInput(u.username);
    setPasswordInput('');
    setRoleInput(u.role);
    setDisplayNameInput(u.display_name || '');
    setBadgeTitleInput(u.badge_title || '');
    setUserStatusInput(u.active_status === 'Inactive' ? 'Inactive' : 'Active');
    setShowFormPassword(false);
    setFeedback(null);
  };

  const handleSaveUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanUsername = userIdInput.trim().toLowerCase().replace(/\s+/g, '');
    const cleanPassword = passwordInput.trim();
    if (!cleanUsername) {
      showToast({ ok: false, message: 'Please enter a User ID (username).' });
      return;
    }
    if (!editingUsername && !cleanPassword) {
      showToast({ ok: false, message: 'Please enter a password (minimum 6 characters).' });
      return;
    }
    if (cleanPassword && cleanPassword.length < 6) {
      showToast({ ok: false, message: 'Password must be at least 6 characters long.' });
      return;
    }
    if (
      cleanUsername === currentUser.username.toLowerCase() &&
      (roleInput !== 'admin' || userStatusInput === 'Inactive')
    ) {
      showToast({
        ok: false,
        message: 'You cannot demote or deactivate the currently signed-in Admin account.',
      });
      return;
    }

    setBusy(true);
    try {
      const res = await onUpsertUser({
        username: cleanUsername,
        password: cleanPassword,
        role: roleInput,
        display_name:
          displayNameInput.trim() ||
          (roleInput === 'admin'
            ? 'Infirmary Administrator'
            : roleInput === 'nurse'
              ? 'School Nurse'
              : 'School Storekeeper'),
        badge_title: badgeTitleInput.trim() || ROLE_META[roleInput].defaultBadge,
        active_status: userStatusInput,
      });
      showToast(res);
      if (res.ok) {
        resetUserForm();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteUser = async (username: string) => {
    if (username.toLowerCase() === currentUser.username.toLowerCase()) {
      showToast({ ok: false, message: 'Cannot delete the currently logged-in Admin account.' });
      return;
    }
    setBusy(true);
    try {
      const res = await onDeleteUser(username);
      showToast(res);
      setConfirmDeleteUser(null);
      if (editingUsername === username) {
        resetUserForm();
      }
    } finally {
      setBusy(false);
    }
  };

  // ============================================================================
  // CLASS HANDLERS
  // ============================================================================
  const handleCreateClassSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = sanitizeClassSectionName(newClassInput);
    if (!clean) {
      showToast({
        ok: false,
        message: 'Enter a valid section name (letters only — do not use grade numbers).',
      });
      return;
    }
    if (classes.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      showToast({ ok: false, message: `Class "${clean}" already exists.` });
      return;
    }
    setBusy(true);
    try {
      const res = await onCreateClass(clean);
      showToast(res);
      if (res.ok) {
        setNewClassInput('');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleRenameClassSubmit = async (oldName: string) => {
    const clean = sanitizeClassSectionName(renameClassInput);
    if (!clean) {
      showToast({
        ok: false,
        message: 'Enter a valid section name (no grade numbers).',
      });
      return;
    }
    if (clean.toLowerCase() === oldName.toLowerCase()) {
      setRenamingClass(null);
      setRenameClassInput('');
      return;
    }
    setBusy(true);
    try {
      const res = await onRenameClass(oldName, clean);
      showToast(res);
      if (res.ok) {
        setRenamingClass(null);
        setRenameClassInput('');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDeleteClass = async (className: string) => {
    setBusy(true);
    try {
      const res = await onDeleteClass(className);
      showToast(res);
      setConfirmDeleteClass(null);
    } finally {
      setBusy(false);
    }
  };

  // ============================================================================
  // STUDENT HANDLERS
  // ============================================================================
  const handleCreateStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = createStuName.trim();
    const sec = sanitizeClassSectionName(createStuClass) || createStuClass.trim();
    const roll = createStuRoll.trim();
    if (!name || !sec || !roll) {
      showToast({ ok: false, message: 'Full name, class section, and roll number are required.' });
      return;
    }
    setBusy(true);
    try {
      const res = await onCreateStudent(name, sec, roll, createStuStatus, createStuGrNumber.trim());
      showToast(res);
      if (res.ok) {
        setCreateStuName('');
        setCreateStuRoll('');
        setCreateStuGrNumber('');
        setCreateStuStatus('Active');
        setShowCreateStudentCard(false);
      }
    } finally {
      setBusy(false);
    }
  };

  const openEditStudentModal = (student: StudentRecord) => {
    setEditingStudent(student);
    setEditStuName(student.full_name);
    setEditStuClass(student.section);
    setEditStuRoll(student.roll_number);
    setEditStuGrNumber(student.gr_number || '');
    setEditStuStatus(student.active_status === 'Inactive' ? 'Inactive' : 'Active');
    setFeedback(null);
  };

  const handleSaveEditStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;
    const name = editStuName.trim();
    const sec = sanitizeClassSectionName(editStuClass) || editStuClass.trim();
    const roll = editStuRoll.trim();
    if (!name || !sec || !roll) {
      showToast({ ok: false, message: 'Full name, class section, and roll number are required.' });
      return;
    }
    setBusy(true);
    try {
      const res = await onUpdateStudent({
        ...editingStudent,
        gr_number: editStuGrNumber.trim(),
        full_name: name,
        section: sec,
        roll_number: /^\d+$/.test(roll) ? roll.padStart(2, '0') : roll,
        active_status: editStuStatus,
      });
      showToast(res);
      if (res.ok) {
        setEditingStudent(null);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto space-y-5 sm:space-y-6">
      {/* Page Heading & Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold text-zinc-950 font-display tracking-tight leading-tight">
            Admin Settings
          </h1>
          <p className="text-xs text-zinc-500 mt-1 tabular-nums">
            {effectiveUsers.length} {effectiveUsers.length === 1 ? 'account' : 'accounts'} ·{' '}
            {classes.length} classes · {students.length} students
          </p>
        </div>

        <div className="hidden sm:flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onBackToHome}
            className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Back</span>
          </button>

          {onOpenSchoolStore && (
            <button
              type="button"
              onClick={onOpenSchoolStore}
              className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Store className="w-3.5 h-3.5 text-zinc-500" />
              <span>School Store</span>
            </button>
          )}

          <button
            type="button"
            onClick={onOpenSheetsSetup}
            className="h-9 px-3.5 text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 rounded-xl hover:bg-zinc-50 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-zinc-500" />
            <span>Sheets &amp; Exports</span>
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`banner-enter px-4 py-3 rounded-xl border flex items-center justify-between gap-3 text-xs font-medium ${
            feedback.type === 'success'
              ? 'bg-emerald-50/80 border-emerald-200/80 text-emerald-900'
              : 'bg-rose-50/80 border-rose-200/80 text-rose-900'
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
            className="w-8 h-8 sm:w-7 sm:h-7 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-black/5 shrink-0 cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Segmented Navigation Tabs */}
      <div
        role="tablist"
        aria-label="Admin management sections"
        className="flex overflow-x-auto no-scrollbar sm:inline-flex items-center gap-1 p-1 bg-zinc-200/60 rounded-xl w-full sm:w-auto"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'users'}
          onClick={() => {
            setActiveTab('users');
            setFeedback(null);
          }}
          className={`shrink-0 h-9 sm:h-auto px-3 py-1.5 text-xs font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer ${
            activeTab === 'users'
              ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
              : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          Staff
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'classes'}
          onClick={() => {
            setActiveTab('classes');
            setFeedback(null);
          }}
          className={`shrink-0 h-9 sm:h-auto px-3 py-1.5 text-xs font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer ${
            activeTab === 'classes'
              ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
              : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          Classes
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'students'}
          onClick={() => {
            setActiveTab('students');
            setFeedback(null);
          }}
          className={`shrink-0 h-9 sm:h-auto px-3 py-1.5 text-xs font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer ${
            activeTab === 'students'
              ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
              : 'text-zinc-600 hover:text-zinc-900'
          }`}
        >
          Students
        </button>

        {onUpdateSchoolHours && (
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'hours'}
            onClick={() => {
              setHoursStart(
                settings.school_hours_start || DEFAULT_INFIRMARY_SETTINGS.school_hours_start
              );
              setHoursEnd(
                settings.school_hours_end || DEFAULT_INFIRMARY_SETTINGS.school_hours_end
              );
              setActiveTab('hours');
              setFeedback(null);
            }}
            className={`shrink-0 h-9 sm:h-auto px-3 py-1.5 text-xs font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer ${
              activeTab === 'hours'
                ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            Hours
          </button>
        )}

        {onFetchSecurityAudit && (
          <button
            type="button"
            role="tab"
            data-testid="admin-tab-audit"
            aria-selected={activeTab === 'audit'}
            onClick={() => {
              setActiveTab('audit');
              setFeedback(null);
            }}
            className={`shrink-0 h-9 sm:h-auto px-3 py-1.5 text-xs font-medium rounded-lg transition-all duration-150 whitespace-nowrap cursor-pointer ${
              activeTab === 'audit'
                ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                : 'text-zinc-600 hover:text-zinc-900'
            }`}
          >
            Activity &amp; Security
          </button>
        )}
      </div>

      <div key={activeTab} className="panel-enter">
      {/* ========================================================================
          TAB 1: STAFF ACCOUNTS
      ======================================================================== */}
      {activeTab === 'users' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Create / Edit Staff Form */}
          <form
            onSubmit={handleSaveUserSubmit}
            className="lg:col-span-5 bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-zinc-100">
              <h2 className="text-sm font-semibold text-zinc-950 font-display">
                {editingUsername ? `Edit ${editingUsername}` : 'Add Staff Account'}
              </h2>
              {editingUsername && (
                <button
                  type="button"
                  onClick={resetUserForm}
                  className="text-xs font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
                >
                  Cancel
                </button>
              )}
            </div>

            <div className="space-y-3.5">
              <div>
                <label htmlFor="admin-user-id" className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Username *
                </label>
                <input
                  id="admin-user-id"
                  type="text"
                  value={userIdInput}
                  disabled={Boolean(editingUsername)}
                  onChange={(e) => setUserIdInput(e.target.value)}
                  placeholder="e.g. nurse2, store_rahul"
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 disabled:opacity-60 disabled:bg-zinc-100 transition-colors"
                />
              </div>

              <div>
                <label htmlFor="admin-user-password" className="block text-xs font-medium text-zinc-700 mb-1.5">
                  {editingUsername ? 'New Password (Optional)' : 'Password *'}
                </label>
                <div className="relative">
                  <input
                    id="admin-user-password"
                    type={showFormPassword ? 'text' : 'password'}
                    value={passwordInput}
                    onChange={(e) => setPasswordInput(e.target.value)}
                    placeholder={
                      editingUsername
                        ? 'Leave blank to keep current'
                        : 'Minimum 6 characters'
                    }
                    className="w-full h-10 pl-3 pr-10 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
                  />
                  <button
                    type="button"
                    onClick={() => setShowFormPassword((v) => !v)}
                    aria-label={showFormPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 flex items-center justify-center rounded-lg text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
                  >
                    {showFormPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="admin-user-role" className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Role *
                  </label>
                  <CustomSelect
                    id="admin-user-role"
                    ariaLabel="Defined role"
                    value={roleInput}
                    onChange={(val) => setRoleInput(val as AuthRole)}
                    variant="subtle"
                    className="w-full"
                    options={[
                      { value: 'nurse', label: 'Nurse', sublabel: 'Infirmary Portal' },
                      { value: 'store', label: 'Store', sublabel: 'School Store Portal' },
                      { value: 'admin', label: 'Admin', sublabel: 'Full Control' },
                    ]}
                  />
                </div>

                <div>
                  <label htmlFor="admin-user-status" className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Status
                  </label>
                  <CustomSelect
                    id="admin-user-status"
                    ariaLabel="Account status"
                    value={userStatusInput}
                    onChange={(val) => setUserStatusInput(val as 'Active' | 'Inactive')}
                    variant="subtle"
                    className="w-full"
                    options={[
                      { value: 'Active', label: 'Active' },
                      { value: 'Inactive', label: 'Inactive' },
                    ]}
                  />
                </div>
              </div>

              <div>
                <label htmlFor="admin-user-display" className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Full Name
                </label>
                <input
                  id="admin-user-display"
                  type="text"
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                  placeholder="e.g. Sister Meera"
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
                />
              </div>

              <div>
                <label htmlFor="admin-user-badge" className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Title (Optional)
                </label>
                <input
                  id="admin-user-badge"
                  type="text"
                  value={badgeTitleInput}
                  onChange={(e) => setBadgeTitleInput(e.target.value)}
                  placeholder={ROLE_META[roleInput].defaultBadge}
                  className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-10 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:scale-[0.99] rounded-xl transition-all inline-flex items-center justify-center gap-1.5 disabled:opacity-60 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{editingUsername ? 'Save Changes' : 'Create Account'}</span>
            </button>
          </form>

          {/* Right: Clean Minimalist Staff Accounts List */}
          <div className="lg:col-span-7 bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-950 font-display">
                Staff Accounts
              </h2>
              <span className="text-xs text-zinc-500 tabular-nums">
                {effectiveUsers.length} total
              </span>
            </div>

            <div className="divide-y divide-zinc-100">
              {effectiveUsers.map((u) => {
                const isSelf = u.username.toLowerCase() === currentUser.username.toLowerCase();
                const roleMeta = ROLE_META[u.role];
                const isEditingThis = editingUsername === u.username;
                return (
                  <div
                    key={u.username}
                    className={`px-5 py-4 flex items-center justify-between gap-4 transition-colors ${
                      isEditingThis ? 'bg-zinc-50/90' : 'hover:bg-zinc-50/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-zinc-950 truncate">
                        {u.display_name || u.username}
                      </p>
                      <div className="flex items-center gap-1.5 flex-wrap text-xs text-zinc-500 mt-0.5">
                        <span className="text-zinc-500">@{u.username}</span>
                        <span className="text-zinc-300" aria-hidden="true">·</span>
                        <span className={roleMeta.textClass}>{roleMeta.label}</span>
                        {isSelf && (
                          <>
                            <span className="text-zinc-300" aria-hidden="true">·</span>
                            <span className="text-zinc-500">You</span>
                          </>
                        )}
                        {u.active_status === 'Inactive' && (
                          <>
                            <span className="text-zinc-300" aria-hidden="true">·</span>
                            <span className="text-rose-600 font-medium">Inactive</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => startEditUser(u)}
                        className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>

                      {!isSelf &&
                        (confirmDeleteUser === u.username ? (
                          <div className="flex items-center gap-1 pl-1">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => handleConfirmDeleteUser(u.username)}
                              className="h-8 px-2.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                            >
                              Delete
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteUser(null)}
                              className="h-8 px-2 text-xs text-zinc-500 hover:text-zinc-900 cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUser(u.username)}
                            aria-label={`Delete user ${u.username}`}
                            className="h-9 w-9 sm:h-8 sm:w-8 text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================
          TAB 2: CLASSES
      ======================================================================== */}
      {activeTab === 'classes' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Create Class Card */}
          <form
            onSubmit={handleCreateClassSubmit}
            className="lg:col-span-5 bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="pb-3 border-b border-zinc-100">
              <h2 className="text-sm font-semibold text-zinc-950 font-display">
                Add Class Section
              </h2>
              <p className="text-xs text-zinc-500 mt-1">
                Use section names only (e.g. Sapphire, Pearl, Coral).
              </p>
            </div>

            <div>
              <label htmlFor="admin-new-class" className="block text-xs font-medium text-zinc-700 mb-1.5">
                Section Name *
              </label>
              <input
                id="admin-new-class"
                type="text"
                value={newClassInput}
                onChange={(e) => setNewClassInput(e.target.value)}
                placeholder="e.g. Sapphire"
                className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
              />
              {newClassInput.trim() && (
                <p className="text-xs mt-1.5 text-zinc-500">
                  {sanitizedNewClassPreview ? (
                    <>
                      Will be saved as{' '}
                      <strong className="text-zinc-900">{sanitizedNewClassPreview}</strong>
                    </>
                  ) : (
                    <span className="text-rose-600">
                      Enter letters only (grade numbers are not used).
                    </span>
                  )}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={busy || !sanitizedNewClassPreview}
              className="w-full h-10 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 active:scale-[0.99] rounded-xl transition-all inline-flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Class</span>
            </button>
          </form>

          {/* Existing Classes List */}
          <div className="lg:col-span-7 bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-100 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-zinc-950 font-display">
                Active Classes
              </h2>
              <span className="text-xs text-zinc-500 tabular-nums">
                {classes.length} sections
              </span>
            </div>

            <div className="divide-y divide-zinc-100">
              {classes.map((cls) => {
                const count = studentCountByClass.get(cls.toLowerCase()) || 0;
                const isRenaming = renamingClass === cls;
                return (
                  <div
                    key={cls}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-zinc-50/60 transition-colors"
                  >
                    {isRenaming ? (
                      <div className="flex-1 flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          aria-label={`New section name for ${cls}`}
                          value={renameClassInput}
                          onChange={(e) => setRenameClassInput(e.target.value)}
                          placeholder="New section name"
                          className="h-9 px-3 text-sm bg-white border border-zinc-300 rounded-xl focus:outline-none focus:border-zinc-900 flex-1 min-w-[140px]"
                        />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => handleRenameClassSubmit(cls)}
                          className="h-9 px-3 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Check className="w-3.5 h-3.5" />
                          Update
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setRenamingClass(null);
                            setRenameClassInput('');
                          }}
                          className="h-9 px-2.5 text-xs text-zinc-500 hover:text-zinc-900 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <>
                        <div className="min-w-0">
                          <h3 className="text-sm font-medium text-zinc-950">{cls}</h3>
                          <p className="text-xs tabular-nums text-zinc-500 mt-0.5">
                            {count} {count === 1 ? 'student' : 'students'}
                          </p>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setStudentClassFilter(cls);
                              setActiveTab('students');
                            }}
                            className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg transition-colors cursor-pointer"
                          >
                            Students
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setRenamingClass(cls);
                              setRenameClassInput(cls);
                              setConfirmDeleteClass(null);
                            }}
                            className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1 transition-colors cursor-pointer"
                          >
                            <Pencil className="w-3 h-3" />
                            <span>Rename</span>
                          </button>

                          {count === 0 &&
                            (confirmDeleteClass === cls ? (
                              <div className="flex items-center gap-1 pl-1">
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => handleConfirmDeleteClass(cls)}
                                  className="h-8 px-2.5 text-xs font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                                >
                                  Delete
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteClass(null)}
                                  className="h-8 px-2 text-xs text-zinc-500 hover:text-zinc-900 cursor-pointer"
                                >
                                  Cancel
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteClass(cls)}
                                aria-label={`Delete empty class ${cls}`}
                                className="h-9 w-9 sm:h-8 sm:w-8 text-zinc-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg inline-flex items-center justify-center transition-colors cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            ))}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================
          TAB 3: STUDENTS
      ======================================================================== */}
      {activeTab === 'students' && (
        <div className="space-y-4">
          {/* Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={studentSearch}
                  onChange={(e) => setStudentSearch(e.target.value)}
                  placeholder="Search student name, roll #, or section..."
                  className="w-full h-10 sm:h-9 pl-9 pr-9 text-xs bg-white border border-zinc-200/90 rounded-xl placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900"
                />
                {studentSearch && (
                  <button
                    type="button"
                    aria-label="Clear student search"
                    onClick={() => setStudentSearch('')}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <CustomSelect
                ariaLabel="Filter students by class section"
                size="sm"
                value={studentClassFilter}
                onChange={setStudentClassFilter}
                menuMinWidth={190}
                className="min-w-[155px]"
                options={[
                  { value: 'ALL', label: `All Classes (${students.length})` },
                  ...classes.map((cls) => ({
                    value: cls,
                    label: `${cls} (${studentCountByClass.get(cls.toLowerCase()) || 0})`,
                  })),
                ]}
              />

              <CustomSelect
                ariaLabel="Filter students by active status"
                size="sm"
                value={studentStatusFilter}
                onChange={(val) =>
                  setStudentStatusFilter(val as 'ALL' | 'Active' | 'Inactive')
                }
                menuMinWidth={140}
                className="min-w-[115px]"
                options={[
                  { value: 'ALL', label: 'All Status' },
                  { value: 'Active', label: 'Active' },
                  { value: 'Inactive', label: 'Inactive' },
                ]}
              />
            </div>

            <button
              type="button"
              onClick={() => {
                if (studentClassFilter !== 'ALL') {
                  setCreateStuClass(studentClassFilter);
                } else if (classes.length > 0 && !classes.includes(createStuClass)) {
                  setCreateStuClass(classes[0]);
                }
                setShowCreateStudentCard((v) => !v);
              }}
              className="h-9 px-3.5 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{showCreateStudentCard ? 'Close Form' : 'New Student'}</span>
            </button>
          </div>

          {/* Create New Student Card */}
          {showCreateStudentCard && (
            <form
              onSubmit={handleCreateStudentSubmit}
              className="bg-white border border-zinc-200/80 rounded-2xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between pb-3 border-b border-zinc-100">
                <h2 className="text-sm font-semibold text-zinc-950 font-display">
                  Add New Student
                </h2>
                <button
                  type="button"
                  onClick={() => setShowCreateStudentCard(false)}
                  className="text-xs text-zinc-500 hover:text-zinc-900 cursor-pointer"
                >
                  Cancel
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                <div className="sm:col-span-4">
                  <label htmlFor="admin-create-stu-name" className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Full Name *
                  </label>
                  <input
                    id="admin-create-stu-name"
                    type="text"
                    value={createStuName}
                    onChange={(e) => setCreateStuName(e.target.value)}
                    placeholder="Student full name"
                    className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="admin-create-stu-gr" className="block text-xs font-medium text-zinc-700 mb-1.5">
                    GR Number
                  </label>
                  <input
                    id="admin-create-stu-gr"
                    type="text"
                    value={createStuGrNumber}
                    onChange={(e) => setCreateStuGrNumber(e.target.value)}
                    placeholder="Optional"
                    className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="admin-create-stu-class" className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Class *
                  </label>
                  <CustomSelect
                    id="admin-create-stu-class"
                    ariaLabel="Class section name"
                    value={createStuClass}
                    onChange={setCreateStuClass}
                    variant="subtle"
                    className="w-full"
                    options={classes.map((cls) => ({ value: cls, label: cls }))}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="admin-create-stu-roll" className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Roll Number *
                  </label>
                  <input
                    id="admin-create-stu-roll"
                    type="text"
                    value={createStuRoll}
                    onChange={(e) => setCreateStuRoll(e.target.value)}
                    placeholder="e.g. 31"
                    className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label htmlFor="admin-create-stu-status" className="block text-xs font-medium text-zinc-700 mb-1.5">
                    Status
                  </label>
                  <CustomSelect
                    id="admin-create-stu-status"
                    ariaLabel="Student status"
                    value={createStuStatus}
                    onChange={(val) => setCreateStuStatus(val as 'Active' | 'Inactive')}
                    variant="subtle"
                    className="w-full"
                    options={[
                      { value: 'Active', label: 'Active' },
                      { value: 'Inactive', label: 'Inactive' },
                    ]}
                  />
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={busy}
                  className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>Save Student</span>
                </button>
              </div>
            </form>
          )}

          {/* Student List */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
            <div className="px-5 py-3 border-b border-zinc-100 flex items-center justify-between text-xs text-zinc-500">
              <span className="tabular-nums">
                Showing <strong className="text-zinc-900 font-medium">{filteredStudents.length}</strong>{' '}
                of {students.length} students
              </span>
            </div>

            <div className="divide-y divide-zinc-100 max-h-[560px] overflow-y-auto overscroll-contain">
              {filteredStudents.length === 0 ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  No students match your current search or filter.
                </div>
              ) : (
                filteredStudents.slice(0, adminVisibleStudents).map((stu) => (
                  <div
                    key={stu.student_id}
                    className="list-row-opt px-4 sm:px-5 py-3.5 flex items-center justify-between gap-3 hover:bg-zinc-50 transition-colors duration-75"
                  >
                    <div className="flex items-center gap-3.5 min-w-0 flex-1">
                      <span className="w-8 h-8 rounded-lg bg-zinc-100 text-zinc-600 tabular-nums text-xs font-medium flex items-center justify-center shrink-0">
                        {stu.roll_number}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-zinc-950 truncate">
                          {formatStudentName(stu.full_name) || stu.full_name}
                        </p>
                        <div className="flex items-center gap-1.5 text-xs text-zinc-500 mt-0.5">
                          <span>{stu.section}</span>
                          {stu.gr_number && (
                            <>
                              <span className="text-zinc-300" aria-hidden="true">·</span>
                              <span className="tabular-nums text-xs text-zinc-500">
                                GR {stu.gr_number}
                              </span>
                            </>
                          )}
                          {stu.active_status === 'Inactive' && (
                            <>
                              <span className="text-zinc-300" aria-hidden="true">·</span>
                              <span className="text-rose-600 font-medium">Inactive</span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditStudentModal(stu)}
                        className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg inline-flex items-center gap-1.5 transition-colors duration-75 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenStudentProfile(stu.student_id)}
                        className="h-8 px-2.5 text-xs font-medium text-zinc-600 hover:text-zinc-950 hover:bg-zinc-100 rounded-lg transition-colors duration-75 cursor-pointer hidden sm:inline-flex items-center"
                      >
                        Profile
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>

            {filteredStudents.length > adminVisibleStudents && (
              <div className="px-5 py-2.5 border-t border-zinc-100 bg-zinc-50/70 flex items-center justify-between gap-3 text-xs">
                <span className="text-zinc-500 tabular-nums">
                  Showing {adminVisibleStudents} of {filteredStudents.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAdminVisibleStudents((c) => c + 60)}
                    className="px-2.5 py-1 text-xs font-medium text-zinc-800 bg-white border border-zinc-200 hover:bg-zinc-100 rounded-lg transition-colors duration-75 cursor-pointer"
                  >
                    Load more
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminVisibleStudents(filteredStudents.length)}
                    className="text-xs font-medium text-zinc-500 hover:text-zinc-900 transition-colors duration-75 cursor-pointer"
                  >
                    Show all
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================
          TAB 4: INFIRMARY HOURS
      ======================================================================== */}
      {activeTab === 'hours' && onUpdateSchoolHours && (
        <div className="max-w-xl bg-white border border-zinc-200/80 rounded-2xl p-5 sm:p-6 space-y-5">
          <div className="pb-3 border-b border-zinc-100">
            <h2 className="text-sm font-semibold text-zinc-950 font-display">
              School Hours Window
            </h2>
            <p className="text-xs text-zinc-500 mt-1 leading-relaxed">
              Visits within this window are tagged as School Hours; visits outside it are tagged as Night.
            </p>
          </div>

          <div className="space-y-1.5">
            <span className="block text-xs font-medium text-zinc-500">Quick Presets</span>
            <div className="grid grid-cols-3 sm:flex sm:flex-wrap gap-1.5">
              {[
                { short: '7:30 – 3:30', label: '7:30 AM – 3:30 PM', start: '07:30', end: '15:30' },
                { short: '8:00 – 2:30', label: '8:00 AM – 2:30 PM', start: '08:00', end: '14:30' },
                { short: '8:00 – 4:00', label: '8:00 AM – 4:00 PM', start: '08:00', end: '16:00' },
              ].map((preset) => {
                const isSelected = hoursStart === preset.start && hoursEnd === preset.end;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setHoursStart(preset.start);
                      setHoursEnd(preset.end);
                    }}
                    className={`h-8 px-3 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap text-center cursor-pointer ${
                      isSelected
                        ? 'bg-zinc-900 text-white border-zinc-900 font-semibold'
                        : 'bg-white text-zinc-700 border-zinc-200/90 hover:bg-zinc-50'
                    }`}
                  >
                    <span className="sm:hidden">{preset.short}</span>
                    <span className="hidden sm:inline">{preset.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!hoursStart || !hoursEnd || hoursEnd <= hoursStart) {
                showToast({ ok: false, message: 'School Hours End must be later than Start.' });
                return;
              }
              setBusy(true);
              try {
                const res = await onUpdateSchoolHours(hoursStart, hoursEnd);
                showToast(res);
              } finally {
                setBusy(false);
              }
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              <div>
                <label htmlFor="school-hours-start" className="block text-xs font-medium text-zinc-700 mb-1.5">
                  Start Time
                </label>
                <DateTimePicker
                  id="school-hours-start"
                  mode="time"
                  ariaLabel="Start Time"
                  value={hoursStart}
                  onChange={setHoursStart}
                  required
                />
              </div>
              <div>
                <label htmlFor="school-hours-end" className="block text-xs font-medium text-zinc-700 mb-1.5">
                  End Time
                </label>
                <DateTimePicker
                  id="school-hours-end"
                  mode="time"
                  ariaLabel="End Time"
                  value={hoursEnd}
                  onChange={setHoursEnd}
                  required
                />
              </div>
            </div>

            {hoursStart && hoursEnd && hoursEnd <= hoursStart ? (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs font-medium text-rose-700">
                End time must be later than start time.
              </div>
            ) : (
              <div className="rounded-xl bg-zinc-50/80 border border-zinc-200/70 grid grid-cols-2 divide-x divide-zinc-200/80">
                <div className="p-3.5 min-w-0">
                  <span className="block text-xs font-medium text-zinc-500">School Hours</span>
                  <span className="block text-xs tabular-nums font-semibold text-zinc-900 mt-0.5">
                    {formatHHMMTo12h(hoursStart)} – {formatHHMMTo12h(hoursEnd)}
                  </span>
                </div>
                <div className="p-3.5 min-w-0">
                  <span className="block text-xs font-medium text-zinc-500">Night / After-Hours</span>
                  <span className="block text-xs text-zinc-600 mt-0.5">
                    Outside school window
                  </span>
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={() => {
                  setHoursStart(DEFAULT_INFIRMARY_SETTINGS.school_hours_start);
                  setHoursEnd(DEFAULT_INFIRMARY_SETTINGS.school_hours_end);
                }}
                className="h-9 px-2 text-xs font-medium text-zinc-500 hover:text-zinc-900 cursor-pointer"
              >
                Reset default
              </button>
              <button
                type="submit"
                disabled={busy || !hoursStart || !hoursEnd || hoursEnd <= hoursStart}
                className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0"
              >
                <Check className="w-3.5 h-3.5" />
                <span>{busy ? 'Saving...' : 'Save Hours'}</span>
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ========================================================================
          TAB 5: ACTIVITY & SECURITY AUDIT LOG (ADMIN ONLY)
      ======================================================================== */}
      {activeTab === 'audit' && onFetchSecurityAudit && (
        <div data-testid="admin-audit-panel" className="space-y-5">
          {/* Posture Strip */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x divide-zinc-100 overflow-hidden">
            <div className="px-5 py-4">
              <div className="text-xs font-medium text-zinc-500">Active Sessions</div>
              <div className="text-2xl font-semibold text-zinc-950 font-display tabular-nums mt-1">
                {auditData && auditData.ok ? auditData.activeSessions ?? 0 : '—'}
              </div>
              <div className="text-xs text-zinc-500 mt-0.5">
                Signed-in devices right now
              </div>
            </div>
            <div className="px-5 py-4">
              <div className="text-xs font-medium text-zinc-500">Protected Staff Accounts</div>
              <div className="text-2xl font-semibold text-zinc-950 font-display tabular-nums mt-1">
                {auditData && auditData.ok
                  ? `${auditData.hashedUsersCount ?? 0} / ${auditData.totalUsersCount ?? users.length}`
                  : '—'}
              </div>
              <div className="text-xs text-zinc-500 mt-0.5">
                Salted password hashes verified
              </div>
            </div>
            <div className="px-5 py-4">
              <div className="text-xs font-medium text-zinc-500">Recorded Events</div>
              <div className="text-2xl font-semibold text-zinc-950 font-display tabular-nums mt-1">
                {auditData && auditData.ok ? (auditData.recentEvents || []).length : '—'}
              </div>
              <div className="text-xs text-zinc-500 mt-0.5">
                Latest server security trail (up to 50)
              </div>
            </div>
          </div>

          {/* Audit Event Ledger */}
          <div className="bg-white border border-zinc-200/80 rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-zinc-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-zinc-100 text-zinc-700 flex items-center justify-center shrink-0 mt-0.5">
                  <ShieldCheck className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-semibold text-zinc-950 font-display">
                    Security &amp; Activity Audit Trail
                  </h2>
                  <p className="text-xs text-zinc-500 mt-0.5">
                    Sign-ins, protected exports, staff changes, and blocked access attempts.
                  </p>
                </div>
              </div>

              <button
                type="button"
                data-testid="admin-audit-refresh-btn"
                disabled={auditLoading}
                onClick={() => void loadSecurityAudit()}
                className="h-8 px-3 rounded-xl text-xs font-medium text-zinc-700 bg-white border border-zinc-200/90 hover:bg-zinc-50 inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer whitespace-nowrap self-start sm:self-center"
              >
                <RefreshCw className={`w-3.5 h-3.5 text-zinc-500 ${auditLoading ? 'animate-spin' : ''}`} />
                <span>{auditLoading ? 'Refreshing...' : 'Refresh'}</span>
              </button>
            </div>

            {/* Category Filters + Search */}
            <div className="px-5 py-3 border-b border-zinc-100 bg-zinc-50/50 flex flex-col md:flex-row md:items-center justify-between gap-2.5">
              <div
                role="group"
                aria-label="Filter security events by category"
                className="inline-flex flex-wrap items-center gap-1 p-1 bg-zinc-200/60 rounded-xl w-fit"
              >
                {(
                  [
                    { key: 'all', label: 'All' },
                    { key: 'access', label: 'Access' },
                    { key: 'exports', label: 'Exports' },
                    { key: 'admin', label: 'Admin' },
                    { key: 'alerts', label: 'Alerts' },
                  ] as Array<{ key: AuditEventCategory; label: string }>
                ).map((cat) => (
                  <button
                    key={cat.key}
                    type="button"
                    data-testid={`admin-audit-filter-${cat.key}`}
                    onClick={() => setAuditCategory(cat.key)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                      auditCategory === cat.key
                        ? 'bg-white text-zinc-950 font-semibold shadow-2xs'
                        : 'text-zinc-600 hover:text-zinc-900'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>

              <div className="relative w-full md:w-64">
                <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Search security audit events"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder="Filter by staff, event, or detail..."
                  className="w-full h-9 sm:h-8 pl-8 pr-8 text-xs bg-white border border-zinc-200/90 rounded-lg text-zinc-900 placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900"
                />
                {auditSearch && (
                  <button
                    type="button"
                    onClick={() => setAuditSearch('')}
                    aria-label="Clear audit search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 w-7 h-7 sm:w-6 sm:h-6 flex items-center justify-center rounded-md text-zinc-500 hover:text-zinc-900 hover:bg-zinc-200/60 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {auditLoading && !auditData ? (
              <div className="divide-y divide-zinc-100 p-5 space-y-3">
                {[0, 1, 2, 3].map((idx) => (
                  <div key={idx} className="h-9 rounded-lg bg-zinc-100/80 animate-pulse" />
                ))}
              </div>
            ) : auditData && !auditData.ok ? (
              <div className="p-6 text-center text-xs text-rose-700 flex flex-col items-center gap-2">
                <AlertCircle className="w-5 h-5 text-rose-600" />
                <p className="font-medium">{auditData.message || 'Unable to load security activity log.'}</p>
              </div>
            ) : filteredAuditEvents.length === 0 ? (
              <div className="py-12 px-6 text-center text-xs text-zinc-500">
                No security events match this filter.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-zinc-100 text-xs font-semibold uppercase tracking-wider text-zinc-500 bg-zinc-50/40">
                      <th className="py-2.5 px-5 whitespace-nowrap">Time</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Event</th>
                      <th className="py-2.5 px-4 whitespace-nowrap">Staff</th>
                      <th className="py-2.5 px-4">Details</th>
                      <th className="py-2.5 px-5 text-right whitespace-nowrap">Source</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {filteredAuditEvents.map((ev) => {
                      const meta = formatAuditEventMeta(ev.type);
                      const toneClass =
                        meta.tone === 'teal'
                          ? 'text-zinc-950 font-semibold'
                          : meta.tone === 'amber'
                            ? 'text-amber-700 font-semibold'
                            : meta.tone === 'rose'
                              ? 'text-rose-700 font-semibold'
                              : 'text-zinc-800 font-semibold';
                      const parsed = new Date(ev.timestamp);
                      const timeLabel = Number.isNaN(parsed.getTime())
                        ? ev.timestamp
                        : parsed.toLocaleString([], {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          });
                      return (
                        <tr key={ev.id} className="hover:bg-zinc-50/70 transition-colors">
                          <td className="py-3 px-5 text-zinc-500 tabular-nums whitespace-nowrap">
                            {timeLabel}
                          </td>
                          <td className={`py-3 px-4 whitespace-nowrap ${toneClass}`}>
                            {meta.label}
                          </td>
                          <td className="py-3 px-4 font-medium text-zinc-900 whitespace-nowrap">
                            {ev.actor || 'system'}
                          </td>
                          <td className="py-3 px-4 text-zinc-600 max-w-md">
                            {ev.detail}
                          </td>
                          <td className="py-3 px-5 text-right text-zinc-500 tabular-nums whitespace-nowrap">
                            {ev.ipMasked || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}
      </div>

      {/* ========================================================================
          EDIT STUDENT MODAL
      ======================================================================== */}
      <ModalDialog
        open={Boolean(editingStudent)}
        onClose={() => setEditingStudent(null)}
        title="Edit Student"
        subtitle={
          editingStudent
            ? editingStudent.gr_number
              ? `GR Number · ${editingStudent.gr_number}`
              : 'GR Number not set'
            : undefined
        }
        titleId="edit-student-modal-title"
        footer={
          <>
            <button
              type="button"
              onClick={() => setEditingStudent(null)}
              className="h-9 px-3.5 text-xs font-medium text-zinc-600 hover:text-zinc-900 bg-white border border-zinc-200/90 hover:bg-zinc-50 rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              form="admin-edit-student-form"
              disabled={busy}
              className="h-9 px-4 text-xs font-semibold text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl inline-flex items-center gap-1.5 transition-colors cursor-pointer disabled:opacity-60"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Save Changes</span>
            </button>
          </>
        }
      >
        <form
          id="admin-edit-student-form"
          onSubmit={handleSaveEditStudent}
          className="space-y-4"
        >
          <div>
            <label htmlFor="edit-stu-name" className="block text-xs font-medium text-zinc-700 mb-1.5">
              Full Name *
            </label>
            <input
              id="edit-stu-name"
              type="text"
              value={editStuName}
              onChange={(e) => setEditStuName(e.target.value)}
              className="w-full h-10 px-3 text-sm bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor="edit-stu-class" className="block text-xs font-medium text-zinc-700 mb-1.5">
                Class *
              </label>
              <CustomSelect
                id="edit-stu-class"
                ariaLabel="Class section name"
                value={editStuClass}
                onChange={setEditStuClass}
                variant="subtle"
                className="w-full"
                options={[
                  ...(!classes.includes(editStuClass) && editStuClass
                    ? [{ value: editStuClass, label: editStuClass }]
                    : []),
                  ...classes.map((cls) => ({ value: cls, label: cls })),
                ]}
              />
            </div>

            <div>
              <label htmlFor="edit-stu-roll" className="block text-xs font-medium text-zinc-700 mb-1.5">
                Roll Number *
              </label>
              <input
                id="edit-stu-roll"
                type="text"
                value={editStuRoll}
                onChange={(e) => setEditStuRoll(e.target.value)}
                className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
              />
            </div>
          </div>

          <div>
            <label htmlFor="edit-stu-gr" className="block text-xs font-medium text-zinc-700 mb-1.5">
              GR Number
            </label>
            <input
              id="edit-stu-gr"
              type="text"
              value={editStuGrNumber}
              onChange={(e) => setEditStuGrNumber(e.target.value)}
              placeholder="Optional"
              className="w-full h-10 px-3 text-sm tabular-nums bg-zinc-50/70 border border-zinc-200/90 rounded-xl focus:bg-white focus:outline-none focus:border-zinc-900 transition-colors"
            />
          </div>

          <div>
            <label htmlFor="edit-stu-status" className="block text-xs font-medium text-zinc-700 mb-1.5">
              Enrollment Status
            </label>
            <CustomSelect
              id="edit-stu-status"
              ariaLabel="Enrollment status"
              value={editStuStatus}
              onChange={(val) => setEditStuStatus(val as 'Active' | 'Inactive')}
              variant="subtle"
              className="w-full"
              options={[
                { value: 'Active', label: 'Active' },
                { value: 'Inactive', label: 'Inactive' },
              ]}
            />
          </div>
        </form>
      </ModalDialog>
    </div>
  );
};
