import React, { useEffect, useMemo, useState } from 'react';
import { Download, Printer, Search, Trash2 } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { exportPaymentReceiptToPdf } from '../lib/exporters';
import { formatIndonesianDate, formatRupiah, MONTHS_ID, paymentMethodLabel, statusLabel } from '../lib/formatters';
import type { AuthUser, Campus, Invoice, PaymentRecord, SchoolClass, SchoolProfile, Student } from '../types';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';

interface BillingViewProps {
  user?: AuthUser | null;
  mode: 'SPP_1' | 'SPP_2' | 'PENGEMBANGAN';
  onOpenReport?: () => void;
  reportLabel?: string;
}

type SppPeriodMode = 'count' | 'range';

const QUICK_MONTH_OPTIONS = [1, 2, 3, 4, 5, 6, 12];

function computePeriodsPreview(params: {
  periodMode: SppPeriodMode;
  startMonth: number;
  startYear: number;
  monthCount: number;
  endMonth: number;
  endYear: number;
}): { periods: Array<{ month: number; year: number }>; error: string | null } {
  const { periodMode, startMonth, startYear, monthCount, endMonth, endYear } = params;
  if (!Number.isInteger(startYear) || startYear < 2000 || startYear > 2100) {
    return { periods: [], error: 'Tahun awal tidak valid.' };
  }

  let total = 1;
  if (periodMode === 'range') {
    if (!Number.isInteger(endYear) || endYear < 2000 || endYear > 2100) {
      return { periods: [], error: 'Tahun akhir tidak valid.' };
    }
    total = (endYear - startYear) * 12 + (endMonth - startMonth) + 1;
    if (total < 1) {
      return { periods: [], error: 'Bulan/Tahun akhir tidak boleh lebih awal dari Bulan/Tahun awal.' };
    }
    if (total > 36) {
      return { periods: [], error: 'Maksimal 36 bulan dalam satu kali pembuatan.' };
    }
  } else {
    if (!Number.isInteger(monthCount) || monthCount < 1 || monthCount > 36) {
      return { periods: [], error: 'Jumlah bulan harus antara 1 sampai 36 bulan.' };
    }
    total = monthCount;
  }

  const periods: Array<{ month: number; year: number }> = [];
  for (let i = 0; i < total; i++) {
    const zeroBased = startMonth - 1 + i;
    periods.push({
      month: (zeroBased % 12) + 1,
      year: startYear + Math.floor(zeroBased / 12),
    });
  }
  return { periods, error: null };
}

function getMonthName(month: number): string {
  return MONTHS_ID.find((m) => m.value === month)?.label || String(month);
}

export const BillingView: React.FC<BillingViewProps> = ({
  user = null,
  mode,
  onOpenReport,
  reportLabel = 'Laporan Tugas',
}) => {
  const category = mode === 'PENGEMBANGAN' ? 'PENGEMBANGAN' : 'SPP';
  const lockedCampusId = mode === 'SPP_1' ? 1 : mode === 'SPP_2' ? 2 : null;
  const isSppMode = category === 'SPP';

  const [subTab, setSubTab] = useState<'invoices' | 'payments'>('invoices');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [profile, setProfile] = useState<SchoolProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [paySearch, setPaySearch] = useState('');
  const [previewPayment, setPreviewPayment] = useState<PaymentRecord | null>(null);
  const [lastCreatedPayment, setLastCreatedPayment] = useState<PaymentRecord | null>(null);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [campusFilter, setCampusFilter] = useState<string>(lockedCampusId ? String(lockedCampusId) : 'ALL');

  // Batch Generate Modal
  const [showBatchModal, setShowBatchModal] = useState(false);
  const [batchCampusId, setBatchCampusId] = useState<number>(lockedCampusId ?? 1);
  const [batchClassId, setBatchClassId] = useState<string>('ALL');
  const [batchTitle, setBatchTitle] = useState(
    mode === 'PENGEMBANGAN' ? 'Dana Pengembangan Semester Genap 2026/2027' : 'SPP Bulanan'
  );
  const [batchPeriodMode, setBatchPeriodMode] = useState<SppPeriodMode>('count');
  const [batchMonth, setBatchMonth] = useState<number>(7);
  const [batchYear, setBatchYear] = useState<number>(2026);
  const [batchMonthCount, setBatchMonthCount] = useState<number>(1);
  const [batchEndMonth, setBatchEndMonth] = useState<number>(12);
  const [batchEndYear, setBatchEndYear] = useState<number>(2026);
  const [batchAmount, setBatchAmount] = useState<string>(
    mode === 'SPP_1' ? '450000' : mode === 'SPP_2' ? '400000' : '1500000'
  );
  const [batchDue, setBatchDue] = useState<string>('2026-07-20');

  // Single Invoice Modal
  const [showSingleModal, setShowSingleModal] = useState(false);
  const [singleStudentId, setSingleStudentId] = useState<number>(0);
  const [singleTitle, setSingleTitle] = useState(
    mode === 'PENGEMBANGAN' ? 'Dana Pengembangan Praktikum' : 'SPP Bulanan'
  );
  const [singlePeriodMode, setSinglePeriodMode] = useState<SppPeriodMode>('count');
  const [singleMonth, setSingleMonth] = useState<number>(7);
  const [singleYear, setSingleYear] = useState<number>(2026);
  const [singleMonthCount, setSingleMonthCount] = useState<number>(1);
  const [singleEndMonth, setSingleEndMonth] = useState<number>(12);
  const [singleEndYear, setSingleEndYear] = useState<number>(2026);
  const [singleAmount, setSingleAmount] = useState<string>(
    mode === 'SPP_1' ? '450000' : mode === 'SPP_2' ? '400000' : '1000000'
  );
  const [singleDue, setSingleDue] = useState<string>('2026-07-20');

  // Payment Modal
  const [payTarget, setPayTarget] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'TUNAI' | 'TRANSFER_BANK' | 'QRIS' | 'VA'>('TUNAI');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payNotes, setPayNotes] = useState('');

  const loadData = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ category });
      if (lockedCampusId) {
        qs.set('campus_id', String(lockedCampusId));
      } else if (campusFilter !== 'ALL') {
        qs.set('campus_id', campusFilter);
      }
      if (statusFilter !== 'ALL') qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());

      const stuQs = lockedCampusId ? `?campus_id=${lockedCampusId}` : '';

      const [invRes, payRes, stuRes, metaRes, profRes] = await Promise.all([
        apiFetch<{ invoices: Invoice[] }>(`/api/invoices?${qs.toString()}`),
        apiFetch<{ payments: PaymentRecord[] }>(
          `/api/payments?category=${category}${lockedCampusId ? `&campus_id=${lockedCampusId}` : ''}`
        ),
        apiFetch<{ students: Student[] }>(`/api/students${stuQs}`),
        apiFetch<{ campuses: Campus[]; classes: SchoolClass[] }>('/api/master/metadata'),
        apiFetch<{ profile: SchoolProfile }>('/api/school-profile'),
      ]);

      setInvoices(invRes.invoices);
      setPayments(payRes.payments);
      setStudents(stuRes.students);
      setCampuses(metaRes.campuses);
      setClasses(metaRes.classes);
      setProfile(profRes.profile);
      if (stuRes.students.length > 0 && singleStudentId === 0) {
        setSingleStudentId(stuRes.students[0].id);
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat data tagihan.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [mode, statusFilter, campusFilter]);

  const batchPreview = isSppMode
    ? computePeriodsPreview({
        periodMode: batchPeriodMode,
        startMonth: batchMonth,
        startYear: batchYear,
        monthCount: batchMonthCount,
        endMonth: batchEndMonth,
        endYear: batchEndYear,
      })
    : { periods: [{ month: batchMonth, year: batchYear }], error: null };

  const singlePreview = isSppMode
    ? computePeriodsPreview({
        periodMode: singlePeriodMode,
        startMonth: singleMonth,
        startYear: singleYear,
        monthCount: singleMonthCount,
        endMonth: singleEndMonth,
        endYear: singleEndYear,
      })
    : { periods: [{ month: singleMonth, year: singleYear }], error: null };

  const handleBatchSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (batchPreview.error) {
      setFeedback({ type: 'err', text: batchPreview.error });
      return;
    }
    setFeedback(null);
    try {
      const effectiveTitle =
        isSppMode && batchPreview.periods.length === 1 && batchTitle.trim() === 'SPP Bulanan'
          ? `SPP Bulanan — ${getMonthName(batchMonth)} ${batchYear}`
          : batchTitle.trim();

      const payload: Record<string, unknown> = {
        category,
        campus_id: lockedCampusId ?? batchCampusId,
        class_id: batchClassId === 'ALL' ? 'ALL' : Number(batchClassId),
        title: effectiveTitle,
        billing_month: batchMonth,
        billing_year: batchYear,
        gross_amount: Number(batchAmount),
        due_date: batchDue,
      };
      if (isSppMode) {
        if (batchPeriodMode === 'range') {
          payload.end_month = batchEndMonth;
          payload.end_year = batchEndYear;
        } else {
          payload.month_count = batchMonthCount;
        }
      }

      const res = await apiFetch<{ createdCount: number; skippedCount: number; periodsCount?: number }>(
        '/api/invoices/batch-generate',
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      );
      setShowBatchModal(false);
      setFeedback({
        type: 'ok',
        text: `Generate massal selesai (${res.periodsCount || 1} bulan): ${res.createdCount} tagihan dibuat, ${res.skippedCount} dilewati (sudah ada).`,
      });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal membuat tagihan massal.' });
    }
  };

  const handleSingleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (singlePreview.error) {
      setFeedback({ type: 'err', text: singlePreview.error });
      return;
    }
    setFeedback(null);
    try {
      const effectiveTitle =
        isSppMode && singlePreview.periods.length === 1 && singleTitle.trim() === 'SPP Bulanan'
          ? `SPP Bulanan — ${getMonthName(singleMonth)} ${singleYear}`
          : singleTitle.trim();

      const payload: Record<string, unknown> = {
        student_id: singleStudentId,
        category,
        title: effectiveTitle,
        billing_month: singleMonth,
        billing_year: singleYear,
        gross_amount: Number(singleAmount),
        due_date: singleDue,
      };
      if (isSppMode) {
        if (singlePeriodMode === 'range') {
          payload.end_month = singleEndMonth;
          payload.end_year = singleEndYear;
        } else {
          payload.month_count = singleMonthCount;
        }
      }

      const res = await apiFetch<{ createdCount?: number; skippedCount?: number }>('/api/invoices', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setShowSingleModal(false);
      const created = res.createdCount ?? 1;
      const skipped = res.skippedCount ?? 0;
      setFeedback({
        type: 'ok',
        text:
          created > 1 || skipped > 0
            ? `${created} tagihan SPP siswa berhasil diterbitkan${skipped > 0 ? ` (${skipped} bulan dilewati karena sudah ada)` : ''}.`
            : 'Tagihan siswa berhasil diterbitkan.',
      });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menerbitkan tagihan.' });
    }
  };

  const filteredPayments = useMemo(() => {
    const q = paySearch.trim().toLowerCase();
    if (!q) return payments;
    return payments.filter(
      (p) =>
        p.receipt_number.toLowerCase().includes(q) ||
        p.student_name.toLowerCase().includes(q) ||
        p.nisn.toLowerCase().includes(q) ||
        p.invoice_title.toLowerCase().includes(q)
    );
  }, [payments, paySearch]);

  const handlePaySubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    setFeedback(null);
    try {
      const res = await apiFetch<{ receipt_number: string; payment?: PaymentRecord }>('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          invoice_id: payTarget.id,
          amount: Number(payAmount),
          payment_method: payMethod,
          payment_date: payDate,
          notes: payNotes,
        }),
      });
      setPayTarget(null);
      setPayAmount('');
      setPayNotes('');
      if (res.payment) setLastCreatedPayment(res.payment);
      setFeedback({ type: 'ok', text: `Pembayaran berhasil dicatat · Kwitansi ${res.receipt_number}.` });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menyimpan pembayaran.' });
    }
  };

  const handleDeleteInvoice = async (inv: Invoice) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/invoices/${inv.id}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: `Tagihan ${inv.invoice_number} berhasil dihapus.` });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menghapus tagihan.' });
    }
  };

  const heading =
    mode === 'SPP_1'
      ? 'SPP Bulanan · Khusus Kampus 1'
      : mode === 'SPP_2'
        ? 'SPP Bulanan · Khusus Kampus 2'
        : 'Dana Pengembangan & Gedung';

  const subtitle =
    mode === 'SPP_1'
      ? 'Isolasi data aktif: hanya menampilkan dan mengelola siswa terdaftar di Kampus 1.'
      : mode === 'SPP_2'
        ? 'Isolasi data aktif: hanya menampilkan dan mengelola siswa terdaftar di Kampus 2.'
        : 'Pengelolaan tagihan dana pengembangan/kegiatan. Hak akses modul dapat didelegasikan oleh Admin.';

  const filteredClassesForBatch = classes.filter(
    (c) => c.campus_id === (lockedCampusId ?? batchCampusId)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{heading}</h2>
          <p className="text-sm text-slate-600 mt-1">{subtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onOpenReport && (
            <button
              type="button"
              onClick={onOpenReport}
              className="px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              {reportLabel}
            </button>
          )}
          <button
            onClick={() => setShowSingleModal(true)}
            className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            + Tagihan Satuan
          </button>
          <button
            onClick={() => setShowBatchModal(true)}
            className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            Generate Tagihan Massal
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-sm flex flex-wrap items-center justify-between gap-2 ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          <span>{feedback.text}</span>
          {feedback.type === 'ok' && lastCreatedPayment && (
            <button
              type="button"
              onClick={() => setPreviewPayment(lastCreatedPayment)}
              className="inline-flex items-center gap-1.5 px-3 py-1 bg-white border border-emerald-300 text-emerald-800 hover:bg-emerald-100 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" /> Cetak / Download Kwitansi
            </button>
          )}
        </div>
      )}

      {/* Sub-navigation & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            onClick={() => setSubTab('invoices')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'invoices' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Daftar Tagihan ({invoices.length})
          </button>
          <button
            onClick={() => setSubTab('payments')}
            className={`px-3.5 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
              subTab === 'payments' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Riwayat Pembayaran ({payments.length})
          </button>
        </div>

        {subTab === 'invoices' ? (
          <div className="flex flex-wrap items-center gap-2 w-full md:w-auto">
            {!lockedCampusId && (
              <select
                value={campusFilter}
                onChange={(e) => setCampusFilter(e.target.value)}
                className="w-full sm:w-auto px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="ALL">Semua Kampus</option>
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            )}
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full sm:w-auto px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
            >
              <option value="ALL">Semua Status</option>
              <option value="UNPAID">Belum Lunas</option>
              <option value="PARTIAL">Sebagian</option>
              <option value="PAID">Lunas</option>
            </select>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && loadData()}
              placeholder="Cari NISN / Nama siswa..."
              className="w-full sm:w-48 px-3 py-1.5 text-xs rounded-lg border border-slate-300"
            />
            <button
              onClick={loadData}
              className="w-full sm:w-auto px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
            >
              Terapkan
            </button>
          </div>
        ) : (
          <div className="relative w-full md:w-72">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={paySearch}
              onChange={(e) => setPaySearch(e.target.value)}
              placeholder="Cari No Kwitansi, NISN, atau Nama..."
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300"
            />
          </div>
        )}
      </div>

      {/* Table Content */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="h-56 animate-pulse bg-slate-50" />
        ) : subTab === 'invoices' ? (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">No Tagihan</th>
                  <th className="py-2.5 px-4">Siswa</th>
                  <th className="py-2.5 px-4">Kelas / Kampus</th>
                  <th className="py-2.5 px-4">Uraian Tagihan</th>
                  <th className="py-2.5 px-4 text-right">Nominal</th>
                  <th className="py-2.5 px-4 text-right">Terbayar</th>
                  <th className="py-2.5 px-4 text-right">Sisa</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {invoices.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-10 text-center text-slate-500">
                      Belum ada tagihan pada filter ini. Gunakan tombol &quot;Generate Tagihan Massal&quot; untuk membuat tagihan baru.
                    </td>
                  </tr>
                ) : (
                  invoices.map((inv) => {
                    const remaining = Math.max(0, inv.net_amount - inv.paid_amount);
                    return (
                      <tr key={inv.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono text-xs text-slate-700">{inv.invoice_number}</td>
                        <td className="py-2.5 px-4">
                          <div className="font-medium text-slate-900">{inv.student_name}</div>
                          <div className="text-xs text-slate-500 font-mono">{inv.nisn}</div>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-600">
                          {inv.class_name} · {inv.campus_name}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-800">
                          <div>{inv.title}</div>
                          <div className="text-slate-500">Jatuh tempo: {formatIndonesianDate(inv.due_date)}</div>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                          {formatRupiah(inv.net_amount)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-emerald-700">
                          {formatRupiah(inv.paid_amount)}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-amber-700">
                          {formatRupiah(remaining)}
                        </td>
                        <td className="py-2.5 px-4 text-xs font-semibold">
                          <span
                            className={
                              inv.status === 'PAID'
                                ? 'text-emerald-700'
                                : inv.status === 'PARTIAL'
                                  ? 'text-amber-700'
                                  : 'text-red-700'
                            }
                          >
                            {statusLabel(inv.status)}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right">
                          <div className="inline-flex items-center gap-2">
                            {remaining > 0 && (
                              <button
                                onClick={() => {
                                  setPayTarget(inv);
                                  setPayAmount(String(remaining));
                                }}
                                className="px-2.5 py-1 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer"
                              >
                                Bayar
                              </button>
                            )}
                            {inv.paid_amount === 0 && (
                              <button
                                onClick={() => handleDeleteInvoice(inv)}
                                className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                                title="Hapus tagihan"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">No Kwitansi</th>
                  <th className="py-2.5 px-4">Tanggal / Bulan / Tahun</th>
                  <th className="py-2.5 px-4">Siswa</th>
                  <th className="py-2.5 px-4">Uraian Tagihan</th>
                  <th className="py-2.5 px-4">Metode</th>
                  <th className="py-2.5 px-4">Petugas</th>
                  <th className="py-2.5 px-4 text-right">Nominal</th>
                  <th className="py-2.5 px-4 text-right">Bukti Kwitansi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredPayments.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      Belum ada riwayat pembayaran tercatat.
                    </td>
                  </tr>
                ) : (
                  filteredPayments.map((p) => (
                    <tr key={p.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-xs font-semibold text-slate-800 whitespace-nowrap">
                        {p.receipt_number}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700 whitespace-nowrap">
                        {formatIndonesianDate(p.payment_date)}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{p.student_name}</div>
                        <div className="text-xs text-slate-500">
                          <span className="font-mono">{p.nisn}</span> · {p.campus_name}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700">{p.invoice_title}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        {paymentMethodLabel(p.payment_method)}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">{p.receiver_name || '-'}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700 whitespace-nowrap">
                        {formatRupiah(p.amount)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            onClick={() => setPreviewPayment(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer"
                          >
                            <Printer className="w-3.5 h-3.5" /> Kwitansi
                          </button>
                          {profile && (
                            <button
                              type="button"
                              onClick={() => exportPaymentReceiptToPdf(p, profile, user)}
                              className="inline-flex items-center gap-1 px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" /> PDF
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Batch Generate Modal */}
      {showBatchModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleBatchSubmit}
            className="bg-white border border-slate-200 rounded-xl max-w-xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-slate-900">Generate Tagihan Massal per Kelas/Kampus</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lokasi Kampus</label>
                <select
                  disabled={lockedCampusId !== null}
                  value={lockedCampusId ?? batchCampusId}
                  onChange={(e) => {
                    setBatchCampusId(Number(e.target.value));
                    setBatchClassId('ALL');
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white disabled:bg-slate-100"
                >
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Target Kelas</label>
                <select
                  value={batchClassId}
                  onChange={(e) => setBatchClassId(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="ALL">Semua Kelas di Kampus Ini</option>
                  {filteredClassesForBatch.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.major_code})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {isSppMode ? 'Judul Dasar Tagihan (otomatis ditambah Bulan & Tahun jika > 1 bulan)' : 'Judul Tagihan'}
              </label>
              <input
                type="text"
                required
                value={batchTitle}
                onChange={(e) => setBatchTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>

            {isSppMode ? (
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">Pengaturan Periode SPP</span>
                  <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setBatchPeriodMode('count')}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                        batchPeriodMode === 'count' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Jumlah Bulan (1, 2, 3...)
                    </button>
                    <button
                      type="button"
                      onClick={() => setBatchPeriodMode('range')}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                        batchPeriodMode === 'range' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Rentang Bulan (Dari – Sampai)
                    </button>
                  </div>
                </div>

                {batchPeriodMode === 'count' ? (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Durasi Tagihan (Pilih Cepat atau Isi Manual)
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {QUICK_MONTH_OPTIONS.map((num) => (
                          <button
                            key={num}
                            type="button"
                            onClick={() => setBatchMonthCount(num)}
                            className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                              batchMonthCount === num
                                ? 'bg-teal-700 text-white border-teal-700'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {num} Bln
                          </button>
                        ))}
                        <div className="flex items-center gap-1.5 ml-auto">
                          <span className="text-xs text-slate-600">Lainnya:</span>
                          <input
                            type="number"
                            min={1}
                            max={36}
                            value={batchMonthCount}
                            onChange={(e) => setBatchMonthCount(Math.max(1, Math.min(36, Number(e.target.value) || 1)))}
                            className="w-16 px-2 py-1 text-xs rounded-lg border border-slate-300 bg-white font-mono text-center"
                          />
                          <span className="text-xs text-slate-600">bln</span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Mulai Bulan</label>
                        <select
                          value={batchMonth}
                          onChange={(e) => setBatchMonth(Number(e.target.value))}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                        >
                          {MONTHS_ID.map((m) => (
                            <option key={m.value} value={m.value}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Tahun Awal</label>
                        <input
                          type="number"
                          required
                          value={batchYear}
                          onChange={(e) => setBatchYear(Number(e.target.value))}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-mono"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Dari Bulan</label>
                      <select
                        value={batchMonth}
                        onChange={(e) => setBatchMonth(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                      >
                        {MONTHS_ID.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Dari Tahun</label>
                      <input
                        type="number"
                        required
                        value={batchYear}
                        onChange={(e) => setBatchYear(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Sampai Bulan</label>
                      <select
                        value={batchEndMonth}
                        onChange={(e) => setBatchEndMonth(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                      >
                        {MONTHS_ID.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Sampai Tahun</label>
                      <input
                        type="number"
                        required
                        value={batchEndYear}
                        onChange={(e) => setBatchEndYear(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-mono"
                      />
                    </div>
                  </div>
                )}

                {batchPreview.error ? (
                  <div className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                    {batchPreview.error}
                  </div>
                ) : (
                  <div className="text-xs text-slate-700 bg-white border border-slate-200 rounded-md px-3 py-2 space-y-0.5">
                    <div className="font-semibold text-teal-800">
                      {batchPreview.periods.length} Bulan Terjadwal:{' '}
                      {getMonthName(batchPreview.periods[0].month)} {batchPreview.periods[0].year}
                      {batchPreview.periods.length > 1
                        ? ` – ${getMonthName(batchPreview.periods[batchPreview.periods.length - 1].month)} ${
                            batchPreview.periods[batchPreview.periods.length - 1].year
                          }`
                        : ''}
                    </div>
                    <div className="text-slate-600 font-mono tabular-nums">
                      {formatRupiah(Number(batchAmount) || 0)}/bulan · Total per siswa:{' '}
                      <span className="font-semibold text-slate-900">
                        {formatRupiah((Number(batchAmount) || 0) * batchPreview.periods.length)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bulan</label>
                  <select
                    value={batchMonth}
                    onChange={(e) => setBatchMonth(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    {MONTHS_ID.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tahun</label>
                  <input
                    type="number"
                    required
                    value={batchYear}
                    onChange={(e) => setBatchYear(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isSppMode ? 'Nominal per Bulan (Rp)' : 'Nominal (Rp)'}
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={batchAmount}
                  onChange={(e) => setBatchAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isSppMode && batchPreview.periods.length > 1
                    ? 'Patokan Tgl Jatuh Tempo Tiap Bulan'
                    : 'Tanggal Jatuh Tempo'}
                </label>
                <input
                  type="date"
                  required
                  value={batchDue}
                  onChange={(e) => setBatchDue(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowBatchModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={Boolean(batchPreview.error)}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                Terbitkan Tagihan Massal
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Single Invoice Modal */}
      {showSingleModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSingleSubmit}
            className="bg-white border border-slate-200 rounded-xl max-w-xl w-full max-h-[92vh] overflow-y-auto p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-slate-900">Buat Tagihan Satuan</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Pilih Siswa</label>
              <select
                value={singleStudentId}
                onChange={(e) => setSingleStudentId(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
              >
                {students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.nisn} — {s.full_name} ({s.campus_name})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                {isSppMode ? 'Uraian Dasar Tagihan (otomatis ditambah Bulan & Tahun jika > 1 bulan)' : 'Uraian Tagihan'}
              </label>
              <input
                type="text"
                required
                value={singleTitle}
                onChange={(e) => setSingleTitle(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>

            {isSppMode ? (
              <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50/70 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-800">Pengaturan Periode SPP</span>
                  <div className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setSinglePeriodMode('count')}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                        singlePeriodMode === 'count' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Jumlah Bulan (1, 2, 3...)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSinglePeriodMode('range')}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md cursor-pointer ${
                        singlePeriodMode === 'range' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                      }`}
                    >
                      Rentang Bulan (Dari – Sampai)
                    </button>
                  </div>
                </div>

                {singlePeriodMode === 'count' ? (
                  <div className="space-y-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                        Durasi Tagihan (Pilih Cepat atau Isi Manual)
                      </label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {QUICK_MONTH_OPTIONS.map((num) => (
                          <button
                            key={num}
                            type="button"
                            onClick={() => setSingleMonthCount(num)}
                            className={`px-2.5 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                              singleMonthCount === num
                                ? 'bg-teal-700 text-white border-teal-700'
                                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-100'
                            }`}
                          >
                            {num} Bln
                          </button>
                        ))}
                        <div className="flex items-center gap-1.5 ml-auto">
                          <span className="text-xs text-slate-600">Lainnya:</span>
                          <input
                            type="number"
                            min={1}
                            max={36}
                            value={singleMonthCount}
                            onChange={(e) => setSingleMonthCount(Math.max(1, Math.min(36, Number(e.target.value) || 1)))}
                            className="w-16 px-2 py-1 text-xs rounded-lg border border-slate-300 bg-white font-mono text-center"
                          />
                          <span className="text-xs text-slate-600">bln</span>
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Mulai Bulan</label>
                        <select
                          value={singleMonth}
                          onChange={(e) => setSingleMonth(Number(e.target.value))}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                        >
                          {MONTHS_ID.map((m) => (
                            <option key={m.value} value={m.value}>
                              {m.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">Tahun Awal</label>
                        <input
                          type="number"
                          required
                          value={singleYear}
                          onChange={(e) => setSingleYear(Number(e.target.value))}
                          className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-mono"
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Dari Bulan</label>
                      <select
                        value={singleMonth}
                        onChange={(e) => setSingleMonth(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                      >
                        {MONTHS_ID.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Dari Tahun</label>
                      <input
                        type="number"
                        required
                        value={singleYear}
                        onChange={(e) => setSingleYear(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-mono"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Sampai Bulan</label>
                      <select
                        value={singleEndMonth}
                        onChange={(e) => setSingleEndMonth(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                      >
                        {MONTHS_ID.map((m) => (
                          <option key={m.value} value={m.value}>
                            {m.label}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Sampai Tahun</label>
                      <input
                        type="number"
                        required
                        value={singleEndYear}
                        onChange={(e) => setSingleEndYear(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white font-mono"
                      />
                    </div>
                  </div>
                )}

                {singlePreview.error ? (
                  <div className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md px-3 py-2">
                    {singlePreview.error}
                  </div>
                ) : (
                  <div className="text-xs text-slate-700 bg-white border border-slate-200 rounded-md px-3 py-2 space-y-0.5">
                    <div className="font-semibold text-teal-800">
                      {singlePreview.periods.length} Bulan Terjadwal:{' '}
                      {getMonthName(singlePreview.periods[0].month)} {singlePreview.periods[0].year}
                      {singlePreview.periods.length > 1
                        ? ` – ${getMonthName(singlePreview.periods[singlePreview.periods.length - 1].month)} ${
                            singlePreview.periods[singlePreview.periods.length - 1].year
                          }`
                        : ''}
                    </div>
                    <div className="text-slate-600 font-mono tabular-nums">
                      {formatRupiah(Number(singleAmount) || 0)}/bulan · Total:{' '}
                      <span className="font-semibold text-slate-900">
                        {formatRupiah((Number(singleAmount) || 0) * singlePreview.periods.length)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Bulan</label>
                  <select
                    value={singleMonth}
                    onChange={(e) => setSingleMonth(Number(e.target.value))}
                    className="w-full px-2 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                  >
                    {MONTHS_ID.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Tahun</label>
                  <input
                    type="number"
                    required
                    value={singleYear}
                    onChange={(e) => setSingleYear(Number(e.target.value))}
                    className="w-full px-2 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                  />
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isSppMode ? 'Nominal per Bulan (Rp)' : 'Nominal (Rp)'}
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  value={singleAmount}
                  onChange={(e) => setSingleAmount(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  {isSppMode && singlePreview.periods.length > 1
                    ? 'Patokan Tgl Jatuh Tempo Tiap Bulan'
                    : 'Jatuh Tempo'}
                </label>
                <input
                  type="date"
                  required
                  value={singleDue}
                  onChange={(e) => setSingleDue(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowSingleModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={Boolean(singlePreview.error)}
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 disabled:opacity-50 rounded-lg cursor-pointer"
              >
                Terbitkan
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Payment Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handlePaySubmit}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-slate-900">Catat Pembayaran Siswa</h3>
            <div className="text-xs text-slate-600 bg-slate-50 p-3 rounded-lg border border-slate-200 space-y-1">
              <div className="font-semibold text-slate-900">
                {payTarget.student_name} ({payTarget.nisn})
              </div>
              <div>
                {payTarget.invoice_number} · {payTarget.title}
              </div>
              <div className="font-semibold text-amber-700">
                Sisa Tunggakan: {formatRupiah(Math.max(0, payTarget.net_amount - payTarget.paid_amount))}
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal Bayar (Rp)</label>
              <input
                type="number"
                required
                min={1}
                max={Math.max(0, payTarget.net_amount - payTarget.paid_amount)}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal Pembayaran</label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Metode Pembayaran</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="TUNAI">Tunai</option>
                  <option value="TRANSFER_BANK">Transfer Bank</option>
                  <option value="QRIS">QRIS</option>
                  <option value="VA">Virtual Account</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan</label>
              <input
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="Opsional"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                Simpan Kwitansi
              </button>
            </div>
          </form>
        </div>
      )}

      {previewPayment && (
        <ReceiptPreviewModal
          mode="payment"
          payment={previewPayment}
          activeUser={user}
          profile={profile}
          onClose={() => setPreviewPayment(null)}
        />
      )}
    </div>
  );
};
