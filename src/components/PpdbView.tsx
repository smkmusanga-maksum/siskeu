import React, { useEffect, useMemo, useState } from 'react';
import { Download, Plus, Printer, Search, Trash2 } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { exportPaymentReceiptToPdf } from '../lib/exporters';
import { formatIndonesianDate, formatRupiah, paymentMethodLabel, statusLabel } from '../lib/formatters';
import type {
  AuthUser,
  Invoice,
  PaymentRecord,
  PpdbOrder,
  PpdbScholarship,
  SchoolProfile,
  Student,
  UniformItem,
} from '../types';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';

interface PpdbOverviewResponse {
  uniformItems: UniformItem[];
  orders: PpdbOrder[];
  scholarships: PpdbScholarship[];
}

interface OrderDraftLine {
  uniform_item_id: number;
  size: string;
  qty: number;
}

interface PpdbViewProps {
  user?: AuthUser | null;
  onOpenReport?: () => void;
  reportLabel?: string;
}

export const PpdbView: React.FC<PpdbViewProps> = ({
  user = null,
  onOpenReport,
  reportLabel = 'Laporan PPDB',
}) => {
  const [subTab, setSubTab] = useState<'seragam' | 'beasiswa' | 'tagihan' | 'riwayat'>('seragam');
  const [students, setStudents] = useState<Student[]>([]);
  const [overview, setOverview] = useState<PpdbOverviewResponse>({
    uniformItems: [],
    orders: [],
    scholarships: [],
  });
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [profile, setProfile] = useState<SchoolProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [paySearch, setPaySearch] = useState('');
  const [previewPayment, setPreviewPayment] = useState<PaymentRecord | null>(null);
  const [lastCreatedPayment, setLastCreatedPayment] = useState<PaymentRecord | null>(null);

  // Uniform Order Builder State
  const [orderStudentId, setOrderStudentId] = useState<number>(0);
  const [orderNotes, setOrderNotes] = useState('');
  const [draftLines, setDraftLines] = useState<OrderDraftLine[]>([]);

  // New Catalog Item State
  const [newUniformName, setNewUniformName] = useState('');
  const [newUniformPrice, setNewUniformPrice] = useState('');

  // Scholarship Form State
  const [schStudentId, setSchStudentId] = useState<number>(0);
  const [schTitle, setSchTitle] = useState('');
  const [schType, setSchType] = useState<'FIXED' | 'PERCENT'>('FIXED');
  const [schValue, setSchValue] = useState('');
  const [schNotes, setSchNotes] = useState('');

  // Quick Payment Modal State
  const [payInvoice, setPayInvoice] = useState<Invoice | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payMethod, setPayMethod] = useState<'TUNAI' | 'TRANSFER_BANK' | 'QRIS' | 'VA'>('TUNAI');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [payNotes, setPayNotes] = useState('');

  const loadAll = async () => {
    setLoading(true);
    try {
      const [stuRes, ppdbRes, invRes, payRes, profRes] = await Promise.all([
        apiFetch<{ students: Student[] }>('/api/students'),
        apiFetch<PpdbOverviewResponse>('/api/ppdb/overview'),
        apiFetch<{ invoices: Invoice[] }>('/api/invoices?category=PPDB_SERAGAM'),
        apiFetch<{ payments: PaymentRecord[] }>('/api/payments?category=PPDB_SERAGAM'),
        apiFetch<{ profile: SchoolProfile }>('/api/school-profile'),
      ]);
      setStudents(stuRes.students);
      setOverview(ppdbRes);
      setInvoices(invRes.invoices);
      setPayments(payRes.payments);
      setProfile(profRes.profile);

      const defaultStu = stuRes.students.find((s) => s.enrollment_status === 'PPDB') || stuRes.students[0];
      if (defaultStu && orderStudentId === 0) setOrderStudentId(defaultStu.id);
      if (defaultStu && schStudentId === 0) setSchStudentId(defaultStu.id);
      if (ppdbRes.uniformItems.length > 0 && draftLines.length === 0) {
        setDraftLines([{ uniform_item_id: ppdbRes.uniformItems[0].id, size: 'L', qty: 1 }]);
      }
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat data PPDB.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const draftTotal = useMemo(() => {
    return draftLines.reduce((sum, line) => {
      const item = overview.uniformItems.find((u) => u.id === line.uniform_item_id);
      return sum + (item ? item.unit_price * Math.max(1, line.qty) : 0);
    }, 0);
  }, [draftLines, overview.uniformItems]);

  const handleAddDraftLine = () => {
    const first = overview.uniformItems[0];
    if (!first) return;
    setDraftLines((prev) => [...prev, { uniform_item_id: first.id, size: 'L', qty: 1 }]);
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/ppdb/orders', {
        method: 'POST',
        body: JSON.stringify({
          student_id: orderStudentId,
          notes: orderNotes,
          items: draftLines,
        }),
      });
      setOrderNotes('');
      setFeedback({
        type: 'ok',
        text: 'Pesanan seragam tersimpan dan tagihan PPDB siswa otomatis diperbarui.',
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menyimpan pesanan.' });
    }
  };

  const handleDeleteOrder = async (id: number) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/ppdb/orders/${id}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: 'Pesanan seragam dihapus dan tagihan PPDB disesuaikan ulang.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menghapus pesanan.' });
    }
  };

  const handleAddUniformItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/ppdb/uniform-items', {
        method: 'POST',
        body: JSON.stringify({ name: newUniformName, unit_price: Number(newUniformPrice) }),
      });
      setNewUniformName('');
      setNewUniformPrice('');
      setFeedback({ type: 'ok', text: 'Item seragam baru ditambahkan ke katalog.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menambah item seragam.' });
    }
  };

  const handleSubmitScholarship = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/ppdb/scholarships', {
        method: 'POST',
        body: JSON.stringify({
          student_id: schStudentId,
          title: schTitle,
          discount_type: schType,
          discount_value: Number(schValue),
          notes: schNotes,
        }),
      });
      setSchTitle('');
      setSchValue('');
      setSchNotes('');
      setFeedback({
        type: 'ok',
        text: 'Beasiswa/potongan berhasil diterapkan dan otomatis memotong total tagihan PPDB siswa.',
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menyimpan beasiswa.' });
    }
  };

  const handleDeleteScholarship = async (id: number) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/ppdb/scholarships/${id}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: 'Potongan beasiswa dihapus dan tagihan PPDB dihitung ulang.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menghapus beasiswa.' });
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
    if (!payInvoice) return;
    setFeedback(null);
    try {
      const res = await apiFetch<{ receipt_number: string; payment?: PaymentRecord }>('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          invoice_id: payInvoice.id,
          amount: Number(payAmount),
          payment_method: payMethod,
          payment_date: payDate,
          notes: payNotes.trim() || 'Pembayaran Tagihan PPDB',
        }),
      });
      setPayInvoice(null);
      setPayAmount('');
      setPayNotes('');
      if (res.payment) setLastCreatedPayment(res.payment);
      setFeedback({ type: 'ok', text: `Pembayaran tercatat dengan nomor kwitansi ${res.receipt_number}.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal mencatat pembayaran.' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Modul Bendahara PPDB & Seragam</h2>
          <p className="text-sm text-slate-600 mt-1">
            Kelola pesanan seragam beserta ukuran, potongan beasiswa otomatis, dan pelunasan PPDB.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              onClick={() => setSubTab('seragam')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'seragam' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Pesanan Seragam
            </button>
            <button
              onClick={() => setSubTab('beasiswa')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'beasiswa' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Beasiswa & Potongan
            </button>
            <button
              onClick={() => setSubTab('tagihan')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'tagihan' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Tagihan PPDB ({invoices.length})
            </button>
            <button
              onClick={() => setSubTab('riwayat')}
              className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === 'riwayat' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Riwayat Pembayaran ({payments.length})
            </button>
          </div>
          {onOpenReport && (
            <button
              type="button"
              onClick={onOpenReport}
              className="px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              {reportLabel}
            </button>
          )}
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

      {loading ? (
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : subTab === 'seragam' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: Uniform Order Form */}
          <div className="lg:col-span-5 space-y-6">
            <form onSubmit={handleSubmitOrder} className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h3 className="text-base font-bold text-slate-900">Input Pesanan Seragam Siswa Baru</h3>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Pilih Siswa</label>
                <select
                  value={orderStudentId}
                  onChange={(e) => setOrderStudentId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.nisn} — {s.full_name} ({s.campus_name} · {s.class_name})
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-slate-700">Daftar Item Seragam & Ukuran</label>
                  <button
                    type="button"
                    onClick={handleAddDraftLine}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 hover:text-teal-800 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" /> Tambah Item
                  </button>
                </div>

                {draftLines.map((line, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                    <select
                      value={line.uniform_item_id}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setDraftLines((prev) =>
                          prev.map((l, i) => (i === idx ? { ...l, uniform_item_id: val } : l))
                        );
                      }}
                      className="col-span-12 sm:col-span-6 px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
                    >
                      {overview.uniformItems.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.name} ({formatRupiah(u.unit_price)})
                        </option>
                      ))}
                    </select>

                    <select
                      value={line.size}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDraftLines((prev) => prev.map((l, i) => (i === idx ? { ...l, size: val } : l)));
                      }}
                      className="col-span-6 sm:col-span-3 px-2 py-2 text-xs rounded-lg border border-slate-300 bg-white"
                    >
                      {['S', 'M', 'L', 'XL', 'XXL', 'Custom'].map((sz) => (
                        <option key={sz} value={sz}>
                          Uk. {sz}
                        </option>
                      ))}
                    </select>

                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={line.qty}
                      onChange={(e) => {
                        const val = Math.max(1, Number(e.target.value));
                        setDraftLines((prev) => prev.map((l, i) => (i === idx ? { ...l, qty: val } : l)));
                      }}
                      className="col-span-4 sm:col-span-2 px-2 py-2 text-xs rounded-lg border border-slate-300 text-center font-mono"
                    />

                    <button
                      type="button"
                      disabled={draftLines.length <= 1}
                      onClick={() => setDraftLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="col-span-2 sm:col-span-1 p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 flex justify-center cursor-pointer"
                      aria-label="Hapus baris"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Catatan Pesanan</label>
                <input
                  type="text"
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder="Misal: Ukuran celana custom lingkar 82cm"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-between">
                <span className="text-xs font-medium text-slate-600">Estimasi Total Seragam</span>
                <span className="text-lg font-bold text-slate-900 font-mono tabular-nums">
                  {formatRupiah(draftTotal)}
                </span>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 px-4 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
              >
                Simpan Pesanan & Hitung Tagihan
              </button>
            </form>

            {/* Quick Add Uniform Catalog */}
            <form onSubmit={handleAddUniformItem} className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
              <h4 className="text-sm font-bold text-slate-900">Tambah Item Katalog Seragam</h4>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  required
                  value={newUniformName}
                  onChange={(e) => setNewUniformName(e.target.value)}
                  placeholder="Nama seragam (misal: Wearpack)"
                  className="sm:col-span-6 px-3 py-2 text-xs rounded-lg border border-slate-300"
                />
                <input
                  type="number"
                  required
                  min={0}
                  value={newUniformPrice}
                  onChange={(e) => setNewUniformPrice(e.target.value)}
                  placeholder="Harga (Rp)"
                  className="sm:col-span-4 px-3 py-2 text-xs rounded-lg border border-slate-300 font-mono"
                />
                <button
                  type="submit"
                  className="sm:col-span-2 py-2 px-3 bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold rounded-lg cursor-pointer"
                >
                  Tambah
                </button>
              </div>
            </form>
          </div>

          {/* Right: Uniform Orders Table */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Daftar Pesanan Seragam Tercatat</h3>
              <span className="text-xs text-slate-500">{overview.orders.length} pesanan</span>
            </div>
            <div className="divide-y divide-slate-100">
              {overview.orders.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  Belum ada pesanan seragam PPDB.
                </div>
              ) : (
                overview.orders.map((ord) => (
                  <div key={ord.id} className="p-5 hover:bg-slate-50/70">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <div className="font-semibold text-slate-900 text-sm">{ord.student_name}</div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          <span className="font-mono">{ord.nisn}</span> · {ord.campus_name} · {ord.class_name}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        <span className="font-mono tabular-nums font-bold text-sm text-slate-900">
                          {formatRupiah(ord.total_amount)}
                        </span>
                        <button
                          onClick={() => handleDeleteOrder(ord.id)}
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-md cursor-pointer"
                          title="Hapus pesanan"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs text-slate-600">
                      {ord.items.map((it) => (
                        <div key={it.id} className="flex items-center justify-between bg-slate-50 px-2.5 py-1.5 rounded border border-slate-200/70">
                          <span className="truncate pr-2">
                            {it.item_name} (Uk. {it.size} × {it.qty})
                          </span>
                          <span className="font-mono tabular-nums shrink-0">{formatRupiah(it.subtotal)}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : subTab === 'beasiswa' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <form onSubmit={handleSubmitScholarship} className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Terapkan Potongan / Beasiswa PPDB</h3>
            <p className="text-xs text-slate-600">
              Potongan akan otomatis mengurangi total tagihan PPDB & Seragam siswa terkait secara real-time.
            </p>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Pilih Siswa</label>
              <select
                value={schStudentId}
                onChange={(e) => setSchStudentId(Number(e.target.value))}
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
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nama Beasiswa / Potongan</label>
              <input
                type="text"
                required
                value={schTitle}
                onChange={(e) => setSchTitle(e.target.value)}
                placeholder="Contoh: Beasiswa Tahfidz / Prestasi Akademik"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Jenis Potongan</label>
                <select
                  value={schType}
                  onChange={(e) => setSchType(e.target.value as 'FIXED' | 'PERCENT')}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="FIXED">Nominal Tetap (Rp)</option>
                  <option value="PERCENT">Persentase (%)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  {schType === 'FIXED' ? 'Nominal (Rp)' : 'Persentase (%)'}
                </label>
                <input
                  type="number"
                  required
                  min={1}
                  max={schType === 'PERCENT' ? 100 : undefined}
                  value={schValue}
                  onChange={(e) => setSchValue(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Keterangan / Dasar SK</label>
              <input
                type="text"
                value={schNotes}
                onChange={(e) => setSchNotes(e.target.value)}
                placeholder="Nomor SK atau keterangan pendukung"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>

            <button
              type="submit"
              className="w-full py-2.5 px-4 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-lg transition-colors cursor-pointer"
            >
              Terapkan Beasiswa ke Tagihan PPDB
            </button>
          </form>

          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Daftar Penerima Beasiswa & Potongan PPDB</h3>
              <span className="text-xs text-slate-500">{overview.scholarships.length} data</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-2.5 px-4">Siswa</th>
                    <th className="py-2.5 px-4">Program Beasiswa</th>
                    <th className="py-2.5 px-4">Skema</th>
                    <th className="py-2.5 px-4 text-right">Nilai Potongan</th>
                    <th className="py-2.5 px-4 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {overview.scholarships.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500">
                        Belum ada data beasiswa PPDB.
                      </td>
                    </tr>
                  ) : (
                    overview.scholarships.map((sc) => (
                      <tr key={sc.id} className="hover:bg-slate-50">
                        <td className="py-3 px-4">
                          <div className="font-medium text-slate-900">{sc.student_name}</div>
                          <div className="text-xs text-slate-500">
                            <span className="font-mono">{sc.nisn}</span> · {sc.campus_name}
                          </div>
                        </td>
                        <td className="py-3 px-4">
                          <div className="text-slate-900 font-medium">{sc.title}</div>
                          {sc.notes && <div className="text-xs text-slate-500">{sc.notes}</div>}
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-600 font-mono">
                          {sc.discount_type === 'PERCENT' ? `${sc.discount_value}%` : 'Nominal Tetap'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                          -{formatRupiah(sc.computed_amount)}
                        </td>
                        <td className="py-3 px-4 text-right">
                          <button
                            onClick={() => handleDeleteScholarship(sc.id)}
                            className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                            title="Hapus potongan"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : subTab === 'tagihan' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-900">Tagihan PPDB & Seragam Terintegrasi</h3>
            <span className="text-xs text-slate-500">Otomatis sinkron dengan pesanan & beasiswa</span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">No Tagihan</th>
                  <th className="py-2.5 px-4">Siswa</th>
                  <th className="py-2.5 px-4 text-right">Total Seragam</th>
                  <th className="py-2.5 px-4 text-right">Beasiswa</th>
                  <th className="py-2.5 px-4 text-right">Tagihan Bersih</th>
                  <th className="py-2.5 px-4 text-right">Terbayar</th>
                  <th className="py-2.5 px-4 text-right">Sisa</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {invoices.map((inv) => {
                  const remaining = Math.max(0, inv.net_amount - inv.paid_amount);
                  return (
                    <tr key={inv.id} className="hover:bg-slate-50">
                      <td className="py-3 px-4 font-mono text-xs text-slate-700">{inv.invoice_number}</td>
                      <td className="py-3 px-4">
                        <div className="font-medium text-slate-900">{inv.student_name}</div>
                        <div className="text-xs text-slate-500">
                          <span className="font-mono">{inv.nisn}</span> · {inv.campus_name}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRupiah(inv.gross_amount)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-emerald-700">
                        -{formatRupiah(inv.discount_amount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold">
                        {formatRupiah(inv.net_amount)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">{formatRupiah(inv.paid_amount)}</td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-amber-700">
                        {formatRupiah(remaining)}
                      </td>
                      <td className="py-3 px-4 text-xs font-semibold">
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
                      <td className="py-3 px-4 text-right">
                        {remaining > 0 ? (
                          <button
                            onClick={() => {
                              setPayInvoice(inv);
                              setPayAmount(String(remaining));
                            }}
                            className="px-3 py-1.5 bg-teal-700 hover:bg-teal-800 text-white text-xs font-semibold rounded-md whitespace-nowrap cursor-pointer"
                          >
                            Catat Bayar
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Selesai</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">Riwayat Pembayaran PPDB & Seragam</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Cetak atau unduh bukti kwitansi resmi bertanda tangan Kepala Sekolah & Bendahara PPDB.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={paySearch}
                onChange={(e) => setPaySearch(e.target.value)}
                placeholder="Cari kwitansi, NISN, atau nama..."
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">No Kwitansi</th>
                  <th className="py-2.5 px-4">Tanggal / Bulan / Tahun</th>
                  <th className="py-2.5 px-4">Siswa</th>
                  <th className="py-2.5 px-4">Tagihan</th>
                  <th className="py-2.5 px-4">Metode</th>
                  <th className="py-2.5 px-4 text-right">Nominal</th>
                  <th className="py-2.5 px-4 text-right">Bukti Kwitansi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredPayments.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500 text-xs">
                      Belum ada riwayat pembayaran PPDB tercatat.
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
                        <div className="text-xs text-slate-500 font-mono">
                          {p.nisn} · {p.campus_name}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-700">{p.invoice_title}</td>
                      <td className="py-2.5 px-4 text-xs text-slate-600">
                        {paymentMethodLabel(p.payment_method)}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-emerald-700 whitespace-nowrap">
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
        </div>
      )}

      {/* Payment Modal */}
      {payInvoice && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handlePaySubmit}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-slate-900">Catat Pembayaran PPDB</h3>
            <div className="text-xs text-slate-600 space-y-1 bg-slate-50 p-3 rounded-lg border border-slate-200">
              <div className="font-semibold text-slate-900">{payInvoice.student_name}</div>
              <div>No Tagihan: {payInvoice.invoice_number}</div>
              <div>
                Sisa Tagihan: {formatRupiah(Math.max(0, payInvoice.net_amount - payInvoice.paid_amount))}
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nominal Bayar (Rp)</label>
              <input
                type="number"
                required
                min={1}
                max={Math.max(0, payInvoice.net_amount - payInvoice.paid_amount)}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Tanggal Pembayaran</label>
                <input
                  type="date"
                  required
                  value={payDate}
                  onChange={(e) => setPayDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Metode Pembayaran</label>
                <select
                  value={payMethod}
                  onChange={(e) => setPayMethod(e.target.value as typeof payMethod)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="TUNAI">Tunai (Loket)</option>
                  <option value="TRANSFER_BANK">Transfer Bank</option>
                  <option value="QRIS">QRIS Sekolah</option>
                  <option value="VA">Virtual Account</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Keterangan</label>
              <input
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="Opsional (misal: Cicilan 1 / Pelunasan PPDB)"
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayInvoice(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                Simpan Pembayaran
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
