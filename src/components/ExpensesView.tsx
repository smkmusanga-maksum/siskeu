import React, { useEffect, useMemo, useState } from 'react';
import {
  CalendarRange,
  Download,
  FileSpreadsheet,
  FileText,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  exportExpenseReceiptToPdf,
  exportExpensesRecapToDocx,
  exportExpensesRecapToExcel,
  exportExpensesRecapToPdf,
} from '../lib/exporters';
import {
  EXPENSE_CATEGORIES,
  expenseModuleLabel,
  formatIndonesianDate,
  formatRupiah,
  MONTHS_ID,
  paymentMethodLabel,
} from '../lib/formatters';
import type {
  AuthUser,
  Campus,
  ExpenseModuleKey,
  ExpenseRecord,
  ExpensesResponse,
  SchoolProfile,
} from '../types';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';

interface ExpensesViewProps {
  user: AuthUser;
}

export const ExpensesView: React.FC<ExpensesViewProps> = ({ user }) => {
  const [subTab, setSubTab] = useState<'catatan' | 'rekap'>('catatan');
  const [recapMode, setRecapMode] = useState<'monthly' | 'yearly'>('monthly');
  const [data, setData] = useState<ExpensesResponse | null>(null);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [profile, setProfile] = useState<SchoolProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [moduleFilter, setModuleFilter] = useState<string>('ALL');
  const [campusFilter, setCampusFilter] = useState<string>(
    user.campus_scope ? String(user.campus_scope) : 'ALL'
  );
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [monthFilter, setMonthFilter] = useState<string>('ALL');
  const [yearFilter, setYearFilter] = useState<string>('ALL');

  // Add / Edit Modal
  const [showFormModal, setShowFormModal] = useState(false);
  const [editingExpense, setEditingExpense] = useState<ExpenseRecord | null>(null);
  const [formModule, setFormModule] = useState<ExpenseModuleKey>('PPDB');
  const [formCampusId, setFormCampusId] = useState<string>(
    user.campus_scope ? String(user.campus_scope) : ''
  );
  const [formCategory, setFormCategory] = useState<string>(EXPENSE_CATEGORIES[0]);
  const [formTitle, setFormTitle] = useState('');
  const [formRecipient, setFormRecipient] = useState('');
  const [formAmount, setFormAmount] = useState('');
  const [formMethod, setFormMethod] = useState<'TUNAI' | 'TRANSFER_BANK' | 'QRIS' | 'VA'>('TUNAI');
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formNotes, setFormNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Receipt Preview & Delete Confirmation
  const [previewExpense, setPreviewExpense] = useState<ExpenseRecord | null>(null);
  const [lastCreatedExpense, setLastCreatedExpense] = useState<ExpenseRecord | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExpenseRecord | null>(null);
  const [exportingDocx, setExportingDocx] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (moduleFilter !== 'ALL') qs.set('module_key', moduleFilter);
      if (user.campus_scope) {
        qs.set('campus_id', String(user.campus_scope));
      } else if (campusFilter !== 'ALL') {
        qs.set('campus_id', campusFilter);
      }
      if (categoryFilter !== 'ALL') qs.set('category_label', categoryFilter);
      if (monthFilter !== 'ALL') qs.set('month', monthFilter);
      if (yearFilter !== 'ALL') qs.set('year', yearFilter);
      if (search.trim()) qs.set('search', search.trim());

      const [expRes, metaRes, profRes] = await Promise.all([
        apiFetch<ExpensesResponse>(`/api/expenses?${qs.toString()}`),
        apiFetch<{ campuses: Campus[] }>('/api/master/metadata'),
        apiFetch<{ profile: SchoolProfile }>('/api/school-profile'),
      ]);

      setData(expRes);
      setCampuses(metaRes.campuses);
      setProfile(profRes.profile);
      if (expRes.allowedWriteModules.length > 0 && !expRes.allowedWriteModules.includes(formModule)) {
        setFormModule(expRes.allowedWriteModules[0]);
      }
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat catatan pengeluaran.',
      });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [moduleFilter, campusFilter, categoryFilter, monthFilter, yearFilter]);

  const openCreateModal = () => {
    const defaultMod = data?.allowedWriteModules[0] || 'UMUM';
    setEditingExpense(null);
    setFormModule(defaultMod);
    if (defaultMod === 'SPP_KAMPUS_1') setFormCampusId('1');
    else if (defaultMod === 'SPP_KAMPUS_2') setFormCampusId('2');
    else setFormCampusId(user.campus_scope ? String(user.campus_scope) : '');
    setFormCategory(EXPENSE_CATEGORIES[0]);
    setFormTitle('');
    setFormRecipient('');
    setFormAmount('');
    setFormMethod('TUNAI');
    setFormDate(new Date().toISOString().slice(0, 10));
    setFormNotes('');
    setShowFormModal(true);
  };

  const openEditModal = (exp: ExpenseRecord) => {
    setEditingExpense(exp);
    setFormModule(exp.module_key);
    setFormCampusId(exp.campus_id ? String(exp.campus_id) : '');
    setFormCategory(exp.category_label);
    setFormTitle(exp.title);
    setFormRecipient(exp.recipient_name || '');
    setFormAmount(String(exp.amount));
    setFormMethod(exp.payment_method);
    setFormDate(exp.expense_date);
    setFormNotes(exp.notes || '');
    setShowFormModal(true);
  };

  const handleModuleChangeInForm = (mod: ExpenseModuleKey) => {
    setFormModule(mod);
    if (mod === 'SPP_KAMPUS_1') setFormCampusId('1');
    else if (mod === 'SPP_KAMPUS_2') setFormCampusId('2');
  };

  const handleSaveExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    const numericAmount = Number(formAmount);
    if (!formTitle.trim() || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      setFeedback({ type: 'err', text: 'Uraian pengeluaran dan nominal (> 0) wajib diisi.' });
      return;
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      const payload = {
        module_key: formModule,
        campus_id: formCampusId ? Number(formCampusId) : null,
        category_label: formCategory,
        title: formTitle.trim(),
        recipient_name: formRecipient.trim(),
        amount: Math.round(numericAmount),
        payment_method: formMethod,
        expense_date: formDate,
        notes: formNotes.trim(),
      };

      if (editingExpense) {
        const res = await apiFetch<{ expense: ExpenseRecord }>(`/api/expenses/${editingExpense.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        setFeedback({
          type: 'ok',
          text: `Catatan pengeluaran ${res.expense.voucher_number} berhasil diperbarui.`,
        });
        setLastCreatedExpense(res.expense);
      } else {
        const res = await apiFetch<{ expense: ExpenseRecord }>('/api/expenses', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        setFeedback({
          type: 'ok',
          text: `Pengeluaran ${res.expense.voucher_number} berhasil dicatat.`,
        });
        setLastCreatedExpense(res.expense);
      }

      setShowFormModal(false);
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan catatan pengeluaran.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const confirmDeleteExpense = async () => {
    if (!deleteTarget) return;
    try {
      await apiFetch(`/api/expenses/${deleteTarget.id}`, { method: 'DELETE' });
      setFeedback({
        type: 'ok',
        text: `Catatan pengeluaran ${deleteTarget.voucher_number} berhasil dihapus.`,
      });
      if (lastCreatedExpense?.id === deleteTarget.id) {
        setLastCreatedExpense(null);
      }
      setDeleteTarget(null);
      await loadData();
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menghapus catatan pengeluaran.',
      });
      setDeleteTarget(null);
    }
  };

  const filterSubtitle = useMemo(() => {
    const parts: string[] = [];
    parts.push(moduleFilter === 'ALL' ? 'Semua Pos Sesuai Akses' : expenseModuleLabel(moduleFilter));
    if (yearFilter !== 'ALL') parts.push(`Tahun ${yearFilter}`);
    if (monthFilter !== 'ALL') {
      const mLabel = MONTHS_ID.find((m) => String(m.value) === monthFilter)?.label || monthFilter;
      parts.push(`Bulan ${mLabel}`);
    }
    if (categoryFilter !== 'ALL') parts.push(`Kategori: ${categoryFilter}`);
    return parts.join(' · ');
  }, [moduleFilter, yearFilter, monthFilter, categoryFilter]);

  const handleExportRecapPdf = () => {
    if (!data || !profile) return;
    exportExpensesRecapToPdf({
      mode: recapMode,
      monthlySummary: data.monthlySummary,
      yearlySummary: data.yearlySummary,
      expenses: data.expenses,
      profile,
      filterSubtitle,
      activeUser: user,
    });
  };

  const handleExportRecapExcel = () => {
    if (!data || !profile) return;
    exportExpensesRecapToExcel({
      mode: recapMode,
      monthlySummary: data.monthlySummary,
      yearlySummary: data.yearlySummary,
      expenses: data.expenses,
      categorySummary: data.categorySummary,
      profile,
      filterSubtitle,
    });
  };

  const handleExportRecapDocx = async () => {
    if (!data || !profile) return;
    setExportingDocx(true);
    try {
      await exportExpensesRecapToDocx({
        mode: recapMode,
        monthlySummary: data.monthlySummary,
        yearlySummary: data.yearlySummary,
        expenses: data.expenses,
        profile,
        filterSubtitle,
        activeUser: user,
      });
    } finally {
      setExportingDocx(false);
    }
  };

  const allowedWriteModules = data?.allowedWriteModules || [];
  const canEditOrDelete = (exp: ExpenseRecord) =>
    user.role === 'super_admin' || allowedWriteModules.includes(exp.module_key);

  const monthName = (m: number) => MONTHS_ID.find((x) => x.value === m)?.label || String(m);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-slate-900">
            Catatan & Rekap Pengeluaran
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Pencatatan pengeluaran kas, rekapitulasi bulanan/tahunan, serta cetak bukti pengeluaran bertanda tangan Kepala Sekolah & Bendahara.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex flex-wrap rounded-lg border border-slate-200 bg-white p-1">
            <button
              type="button"
              onClick={() => setSubTab('catatan')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                subTab === 'catatan' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Catatan Transaksi
            </button>
            <button
              type="button"
              onClick={() => setSubTab('rekap')}
              className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                subTab === 'rekap' ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Rekap Bulanan / Tahunan
            </button>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" /> Catat Pengeluaran
          </button>
        </div>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-3 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.text}</span>
          <div className="flex items-center gap-2">
            {feedback.type === 'ok' && lastCreatedExpense && (
              <button
                type="button"
                onClick={() => setPreviewExpense(lastCreatedExpense)}
                className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100 rounded-md font-semibold whitespace-nowrap cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" /> Cetak / Download Bukti ({lastCreatedExpense.voucher_number})
              </button>
            )}
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-slate-500 hover:text-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Total Pengeluaran (Sesuai Filter)</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-amber-700 mt-1">
            {formatRupiah(data?.totals.total_amount || 0)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">{data?.totals.tx_count || 0} transaksi tercatat</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Pengeluaran Bulan Ini</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatRupiah(data?.totals.this_month_amount || 0)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Akumulasi bulan berjalan</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Pengeluaran Tahun Ini</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900 mt-1">
            {formatRupiah(data?.totals.this_year_amount || 0)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Akumulasi tahun kalender berjalan</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Kategori Pengeluaran Aktif</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-teal-700 mt-1">
            {data?.categorySummary.length || 0} Pos
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Terhubung dengan TTD Kepsek & Bendahara</div>
        </div>
      </div>

      {/* Filters */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          loadData();
        }}
        className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="sm:col-span-2 lg:col-span-5 relative min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari No Bukti, Uraian, atau Penerima..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div className="lg:col-span-3 min-w-0">
            <select
              value={moduleFilter}
              onChange={(e) => setModuleFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">Semua Pos Modul</option>
              {(data?.allowedModules || []).map((mod) => (
                <option key={mod} value={mod}>
                  {expenseModuleLabel(mod)}
                </option>
              ))}
            </select>
          </div>

          <div className="lg:col-span-4 min-w-0">
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">Semua Kategori Pengeluaran</option>
              {EXPENSE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 flex-1 min-w-0">
            {!user.campus_scope && (
              <select
                value={campusFilter}
                onChange={(e) => setCampusFilter(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">Semua Kampus</option>
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}

            {subTab === 'catatan' && (
              <select
                value={monthFilter}
                onChange={(e) => setMonthFilter(e.target.value)}
                className="w-full sm:w-auto px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">Semua Bulan</option>
                {MONTHS_ID.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            )}

            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="w-full sm:w-auto px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">Semua Tahun</option>
              {[2025, 2026, 2027, 2028].map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            {(search ||
              moduleFilter !== 'ALL' ||
              categoryFilter !== 'ALL' ||
              monthFilter !== 'ALL' ||
              yearFilter !== 'ALL' ||
              (!user.campus_scope && campusFilter !== 'ALL')) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setModuleFilter('ALL');
                  setCategoryFilter('ALL');
                  setMonthFilter('ALL');
                  setYearFilter('ALL');
                  if (!user.campus_scope) setCampusFilter('ALL');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
            )}
            <button
              type="submit"
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Terapkan Filter
            </button>
          </div>
        </div>
      </form>

      {/* TAB 1: CATATAN TRANSAKSI PENGELUARAN */}
      {subTab === 'catatan' && (
        <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">No. Bukti & Tanggal</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Pos & Kategori</th>
                  <th className="py-3 px-4 font-semibold">Uraian & Penerima</th>
                  <th className="py-3 px-4 font-semibold whitespace-nowrap">Metode & Petugas</th>
                  <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Nominal</th>
                  <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Aksi & Bukti</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      Memuat catatan pengeluaran...
                    </td>
                  </tr>
                ) : !data || data.expenses.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      Belum ada catatan pengeluaran sesuai filter. Klik &quot;Catat Pengeluaran&quot; untuk menambahkan.
                    </td>
                  </tr>
                ) : (
                  data.expenses.map((exp) => (
                    <tr key={exp.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-mono font-bold text-slate-900">{exp.voucher_number}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          {formatIndonesianDate(exp.expense_date)}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-semibold text-teal-700">{expenseModuleLabel(exp.module_key)}</div>
                        <div className="text-[11px] font-medium text-amber-700 mt-0.5">{exp.category_label}</div>
                      </td>
                      <td className="py-3.5 px-4 min-w-[220px]">
                        <div className="font-semibold text-slate-900 leading-snug">{exp.title}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">
                          Penerima: <span className="text-slate-700 font-medium">{exp.recipient_name || '-'}</span>
                          {' · '}
                          <span>{exp.campus_name || 'Lintas Kampus'}</span>
                        </div>
                        {exp.notes && <div className="text-[11px] text-slate-400 mt-0.5">{exp.notes}</div>}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-800">{paymentMethodLabel(exp.payment_method)}</div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{exp.created_by_name}</div>
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                        {formatRupiah(exp.amount)}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            onClick={() => setPreviewExpense(exp)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 rounded-md font-semibold whitespace-nowrap cursor-pointer"
                            title="Cetak atau Download Bukti Pengeluaran"
                          >
                            <Printer className="w-3.5 h-3.5" /> Bukti
                          </button>
                          {profile && (
                            <button
                              type="button"
                              onClick={() => exportExpenseReceiptToPdf(exp, profile, user)}
                              className="inline-flex items-center gap-1 px-2 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md font-semibold whitespace-nowrap cursor-pointer"
                              title="Unduh langsung PDF Bukti Kas Keluar"
                            >
                              <Download className="w-3.5 h-3.5" /> PDF
                            </button>
                          )}
                          {canEditOrDelete(exp) && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(exp)}
                                className="p-1.5 text-slate-500 hover:text-teal-700 hover:bg-teal-50 rounded-md cursor-pointer"
                                title="Edit pengeluaran"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setDeleteTarget(exp)}
                                className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                                title="Hapus pengeluaran"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: REKAP BULANAN & TAHUNAN */}
      {subTab === 'rekap' && (
        <div className="space-y-6">
          {/* Toolbar */}
          <div className="bg-white rounded-xl border border-slate-200 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <CalendarRange className="w-5 h-5 text-teal-700 shrink-0" />
              <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
                <button
                  type="button"
                  onClick={() => setRecapMode('monthly')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    recapMode === 'monthly'
                      ? 'bg-white text-teal-800 shadow-sm border border-slate-200'
                      : 'text-slate-600'
                  }`}
                >
                  Rekap Bulanan
                </button>
                <button
                  type="button"
                  onClick={() => setRecapMode('yearly')}
                  className={`px-3 py-1.5 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer ${
                    recapMode === 'yearly'
                      ? 'bg-white text-teal-800 shadow-sm border border-slate-200'
                      : 'text-slate-600'
                  }`}
                >
                  Rekap Tahunan
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleExportRecapPdf}
                disabled={!data || !profile}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <Download className="w-3.5 h-3.5" /> Export PDF (Kop & TTD)
              </button>
              <button
                type="button"
                onClick={handleExportRecapExcel}
                disabled={!data || !profile}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Export Excel (.xlsx)
              </button>
              <button
                type="button"
                onClick={handleExportRecapDocx}
                disabled={!data || !profile || exportingDocx}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-blue-700 hover:bg-blue-800 text-white rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
              >
                <FileText className="w-3.5 h-3.5" /> {exportingDocx ? 'Membuat Word...' : 'Export Word (.docx)'}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Period Table */}
            <div className="lg:col-span-2 bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="font-display font-bold text-sm text-slate-900">
                  {recapMode === 'monthly'
                    ? 'Rekapitulasi Pengeluaran Per Bulan'
                    : 'Rekapitulasi Pengeluaran Per Tahun'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">{filterSubtitle}</p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                      <th className="py-2.5 px-4 font-semibold">
                        {recapMode === 'monthly' ? 'Bulan / Tahun' : 'Tahun'}
                      </th>
                      <th className="py-2.5 px-3 font-semibold text-center">Tx</th>
                      <th className="py-2.5 px-3 font-semibold text-right">PPDB</th>
                      <th className="py-2.5 px-3 font-semibold text-right">SPP K1</th>
                      <th className="py-2.5 px-3 font-semibold text-right">SPP K2</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Pengembangan</th>
                      <th className="py-2.5 px-4 font-semibold text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {recapMode === 'monthly' ? (
                      !data || data.monthlySummary.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-8 text-center text-slate-400">
                            Belum ada data rekap bulanan.
                          </td>
                        </tr>
                      ) : (
                        data.monthlySummary.map((m) => (
                          <tr key={m.period_ym} className="hover:bg-slate-50/70">
                            <td className="py-2.5 px-4 font-semibold text-slate-900">
                              {monthName(m.month)} {m.year}
                            </td>
                            <td className="py-2.5 px-3 text-center font-mono">{m.tx_count}</td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                              {formatRupiah(m.ppdb_amount)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                              {formatRupiah(m.spp1_amount)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                              {formatRupiah(m.spp2_amount)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                              {formatRupiah(m.pengembangan_amount)}
                            </td>
                            <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums text-amber-700">
                              {formatRupiah(m.total_amount)}
                            </td>
                          </tr>
                        ))
                      )
                    ) : !data || data.yearlySummary.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-8 text-center text-slate-400">
                          Belum ada data rekap tahunan.
                        </td>
                      </tr>
                    ) : (
                      data.yearlySummary.map((y) => (
                        <tr key={y.year} className="hover:bg-slate-50/70">
                          <td className="py-2.5 px-4 font-semibold text-slate-900">Tahun {y.year}</td>
                          <td className="py-2.5 px-3 text-center font-mono">{y.tx_count}</td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {formatRupiah(y.ppdb_amount)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {formatRupiah(y.spp1_amount)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {formatRupiah(y.spp2_amount)}
                          </td>
                          <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-600">
                            {formatRupiah(y.pengembangan_amount)}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-bold tabular-nums text-amber-700">
                            {formatRupiah(y.total_amount)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Category Breakdown */}
            <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200">
                <h2 className="font-display font-bold text-sm text-slate-900">
                  Distribusi per Kategori
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">Akumulasi pos belanja</p>
              </div>
              <div className="p-4 space-y-3">
                {!data || data.categorySummary.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-6">Belum ada transaksi.</p>
                ) : (
                  data.categorySummary.map((cat) => {
                    const pct =
                      data.totals.total_amount > 0
                        ? Math.round((cat.total_amount / data.totals.total_amount) * 100)
                        : 0;
                    return (
                      <div key={cat.category_label} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-medium text-slate-800 truncate pr-2">
                            {cat.category_label}
                          </span>
                          <span className="font-mono font-bold text-slate-900 shrink-0">
                            {formatRupiah(cat.total_amount)}
                          </span>
                        </div>
                        <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-amber-600 rounded-full"
                            style={{ width: `${Math.min(100, Math.max(4, pct))}%` }}
                          />
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {cat.tx_count} transaksi · {pct}% dari total filter
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal Tambah / Edit Pengeluaran */}
      {showFormModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-lg w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display font-bold text-lg text-slate-900">
                {editingExpense ? `Edit Pengeluaran ${editingExpense.voucher_number}` : 'Catat Pengeluaran Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setShowFormModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveExpense} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Pos Keuangan</label>
                  <select
                    value={formModule}
                    onChange={(e) => handleModuleChangeInForm(e.target.value as ExpenseModuleKey)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {allowedWriteModules.map((mod) => (
                      <option key={mod} value={mod}>
                        {expenseModuleLabel(mod)}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tanggal Pengeluaran</label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Unit Kampus</label>
                  <select
                    value={formCampusId}
                    onChange={(e) => setFormCampusId(e.target.value)}
                    disabled={
                      Boolean(user.campus_scope) ||
                      formModule === 'SPP_KAMPUS_1' ||
                      formModule === 'SPP_KAMPUS_2'
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white disabled:bg-slate-100"
                  >
                    <option value="">Lintas Kampus / Umum</option>
                    {campuses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Kategori Belanja</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    {EXPENSE_CATEGORIES.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Uraian Pengeluaran</label>
                <input
                  type="text"
                  required
                  value={formTitle}
                  onChange={(e) => setFormTitle(e.target.value)}
                  placeholder="Misal: Pembelian Kertas HVS & Tinta Printer Administrasi"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Dibayarkan Kepada (Penerima)</label>
                  <input
                    type="text"
                    value={formRecipient}
                    onChange={(e) => setFormRecipient(e.target.value)}
                    placeholder="Nama Toko / Vendor / Panitia"
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Metode Pembayaran</label>
                  <select
                    value={formMethod}
                    onChange={(e) =>
                      setFormMethod(e.target.value as 'TUNAI' | 'TRANSFER_BANK' | 'QRIS' | 'VA')
                    }
                    className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="TUNAI">Tunai</option>
                    <option value="TRANSFER_BANK">Transfer Bank</option>
                    <option value="QRIS">QRIS</option>
                    <option value="VA">Virtual Account</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Nominal (Rp)</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={formAmount}
                  onChange={(e) => setFormAmount(e.target.value)}
                  placeholder="Contoh: 450000"
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg font-mono font-bold text-sm"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">Catatan Tambahan</label>
                <textarea
                  rows={2}
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  placeholder="Nomor nota vendor atau keterangan singkat..."
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowFormModal(false)}
                  className="px-4 py-2 border border-slate-200 text-slate-700 rounded-lg font-semibold cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-lg font-semibold cursor-pointer disabled:opacity-50"
                >
                  {submitting ? 'Menyimpan...' : editingExpense ? 'Simpan Perubahan' : 'Simpan Pengeluaran'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Konfirmasi Hapus */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 max-w-md w-full p-6 shadow-xl space-y-4">
            <h3 className="font-display font-bold text-base text-slate-900">
              Hapus Catatan Pengeluaran?
            </h3>
            <p className="text-xs text-slate-600">
              Bukti pengeluaran <strong className="font-mono">{deleteTarget.voucher_number}</strong> ({deleteTarget.title}) senilai{' '}
              <strong className="font-mono">{formatRupiah(deleteTarget.amount)}</strong> akan dihapus permanen.
            </p>
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 border border-slate-200 rounded-lg font-semibold text-slate-700 cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={confirmDeleteExpense}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 text-white rounded-lg font-semibold cursor-pointer"
              >
                Ya, Hapus
              </button>
            </div>
          </div>
        </div>
      )}

      {previewExpense && (
        <ReceiptPreviewModal
          mode="expense"
          expense={previewExpense}
          activeUser={user}
          profile={profile}
          onClose={() => setPreviewExpense(null)}
        />
      )}
    </div>
  );
};
