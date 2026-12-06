import React, { useEffect, useMemo, useState } from 'react';
import { Download, FileCheck2, Printer, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { exportPaymentReceiptToPdf } from '../lib/exporters';
import {
  categoryLabel,
  formatIndonesianDate,
  formatRupiah,
  MONTHS_ID,
  paymentMethodLabel,
} from '../lib/formatters';
import type { AuthUser, Campus, PaymentRecord, SchoolProfile } from '../types';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';

interface PaymentHistoryViewProps {
  user: AuthUser;
}

export const PaymentHistoryView: React.FC<PaymentHistoryViewProps> = ({ user }) => {
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [totalAmount, setTotalAmount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [profile, setProfile] = useState<SchoolProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [campusFilter, setCampusFilter] = useState<string>(
    user.campus_scope ? String(user.campus_scope) : 'ALL'
  );
  const [monthFilter, setMonthFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [methodFilter, setMethodFilter] = useState('ALL');

  const [previewPayment, setPreviewPayment] = useState<PaymentRecord | null>(null);

  const hasPerm = (p: AuthUser['permissions'][number]) =>
    user.role === 'super_admin' || user.permissions.includes(p);

  const allowedCategoryOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [];
    if (hasPerm('ppdb')) opts.push({ value: 'PPDB_SERAGAM', label: 'PPDB & Seragam' });
    if (hasPerm('spp_kampus_1') || hasPerm('spp_kampus_2')) {
      opts.push({ value: 'SPP', label: 'SPP Bulanan' });
    }
    if (hasPerm('pengembangan')) {
      opts.push({ value: 'PENGEMBANGAN', label: 'Dana Pengembangan' });
    }
    return opts;
  }, [user]);

  const loadData = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (categoryFilter !== 'ALL') qs.set('category', categoryFilter);
      if (user.campus_scope) {
        qs.set('campus_id', String(user.campus_scope));
      } else if (campusFilter !== 'ALL') {
        qs.set('campus_id', campusFilter);
      }
      if (monthFilter !== 'ALL') qs.set('month', monthFilter);
      if (yearFilter !== 'ALL') qs.set('year', yearFilter);
      if (methodFilter !== 'ALL') qs.set('payment_method', methodFilter);
      if (search.trim()) qs.set('search', search.trim());

      const [payRes, metaRes, profRes] = await Promise.all([
        apiFetch<{ payments: PaymentRecord[]; totalAmount: number; totalCount: number }>(
          `/api/payments?${qs.toString()}`
        ),
        apiFetch<{ campuses: Campus[] }>('/api/master/metadata'),
        apiFetch<{ profile: SchoolProfile }>('/api/school-profile'),
      ]);

      setPayments(payRes.payments);
      setTotalAmount(payRes.totalAmount);
      setTotalCount(payRes.totalCount);
      setCampuses(metaRes.campuses);
      setProfile(profRes.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat riwayat pembayaran.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [categoryFilter, campusFilter, monthFilter, yearFilter, methodFilter]);

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    loadData();
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display font-bold text-2xl text-slate-900">
            Riwayat Pembayaran & Cetak Kwitansi
          </h1>
          <p className="text-sm text-slate-500 mt-1">
            Daftar transaksi penerimaan pembayaran sesuai wewenang modul Anda, lengkap dengan kwitansi resmi bertanda tangan Kepala Sekolah & Bendahara.
          </p>
        </div>
        <button
          onClick={loadData}
          className="inline-flex items-center gap-2 px-3.5 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> Muat Ulang
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Total Pembayaran Tercatat</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-teal-700 mt-1">
            {formatRupiah(totalAmount)}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Sesuai filter periode & pos aktif</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Jumlah Kwitansi / Transaksi</div>
          <div className="text-2xl font-display font-bold font-mono tabular-nums text-slate-900 mt-1">
            {totalCount} Transaksi
          </div>
          <div className="text-[11px] text-slate-400 mt-1">Terintegrasi real-time berdasarkan NISN</div>
        </div>
        <div className="bg-white rounded-xl border border-slate-200 p-4">
          <div className="text-xs font-medium text-slate-500">Cakupan Akses</div>
          <div className="text-sm font-bold text-slate-900 mt-2">
            {user.role === 'super_admin'
              ? 'Seluruh Pos & Kampus'
              : allowedCategoryOptions.map((o) => o.label).join(', ') || 'Sesuai Hak Akses'}
          </div>
          <div className="text-[11px] text-slate-400 mt-1">
            {user.campus_scope ? `Terkunci di Kampus ${user.campus_scope}` : 'Semua unit kampus sesuai izin'}
          </div>
        </div>
      </div>

      {/* Filters */}
      <form
        onSubmit={handleSearchSubmit}
        className="bg-white rounded-xl border border-slate-200 p-4 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-3">
          <div className="sm:col-span-2 lg:col-span-5 relative min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari No Kwitansi, NISN, atau Nama Siswa..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-500"
            />
          </div>

          <div className={!user.campus_scope ? 'lg:col-span-4 min-w-0' : 'lg:col-span-7 min-w-0'}>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">Semua Pos Tagihan</option>
              {allowedCategoryOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          {!user.campus_scope && (
            <div className="lg:col-span-3 min-w-0">
              <select
                value={campusFilter}
                onChange={(e) => setCampusFilter(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
              >
                <option value="ALL">Semua Kampus</option>
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="grid grid-cols-1 sm:flex sm:flex-wrap items-center gap-2.5 flex-1 min-w-0">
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

            <select
              value={yearFilter}
              onChange={(e) => setYearFilter(e.target.value)}
              className="w-full sm:w-auto px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">Semua Tahun</option>
              {[2025, 2026, 2027, 2028].map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>

            <select
              value={methodFilter}
              onChange={(e) => setMethodFilter(e.target.value)}
              className="w-full sm:w-auto px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
            >
              <option value="ALL">Semua Metode</option>
              <option value="TUNAI">Tunai</option>
              <option value="TRANSFER_BANK">Transfer Bank</option>
              <option value="QRIS">QRIS</option>
              <option value="VA">Virtual Account</option>
            </select>
          </div>

          <div className="flex items-center justify-end gap-2 shrink-0">
            {(search ||
              categoryFilter !== 'ALL' ||
              monthFilter !== 'ALL' ||
              yearFilter !== 'ALL' ||
              methodFilter !== 'ALL' ||
              (!user.campus_scope && campusFilter !== 'ALL')) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setCategoryFilter('ALL');
                  setMonthFilter('ALL');
                  setYearFilter('ALL');
                  setMethodFilter('ALL');
                  if (!user.campus_scope) setCampusFilter('ALL');
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 bg-white border border-slate-200 hover:bg-slate-50 text-slate-600 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" /> Reset
              </button>
            )}
            <button
              type="submit"
              className="px-4 py-2 bg-teal-700 hover:bg-teal-800 text-white rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
            >
              Terapkan Filter
            </button>
          </div>
        </div>
      </form>

      {error && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs rounded-xl px-4 py-3">
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-3 px-4 font-semibold whitespace-nowrap">No. Kwitansi & Tanggal</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Siswa & Kelas</th>
                <th className="py-3 px-4 font-semibold">Pos & Uraian Tagihan</th>
                <th className="py-3 px-4 font-semibold whitespace-nowrap">Metode & Petugas</th>
                <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Nominal</th>
                <th className="py-3 px-4 font-semibold text-right whitespace-nowrap">Bukti Kwitansi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Memuat riwayat pembayaran...
                  </td>
                </tr>
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Belum ada transaksi pembayaran yang sesuai filter.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70 align-top">
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-mono font-bold text-slate-900">{p.receipt_number}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {formatIndonesianDate(p.payment_date)}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-semibold text-slate-900">{p.student_name}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        <span className="font-mono">NISN {p.nisn}</span> · {p.class_name} ({p.campus_name})
                      </div>
                    </td>
                    <td className="py-3.5 px-4 min-w-[200px]">
                      <div className="font-semibold text-teal-700">{categoryLabel(p.category)}</div>
                      <div className="text-slate-800 leading-snug">{p.invoice_title}</div>
                      <div className="text-[11px] font-mono text-slate-400 mt-0.5">{p.invoice_number}</div>
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <div className="font-medium text-slate-800">
                        {paymentMethodLabel(p.payment_method)}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">{p.receiver_name || '-'}</div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-slate-900 whitespace-nowrap">
                      {formatRupiah(p.amount)}
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5 justify-end">
                        <button
                          type="button"
                          onClick={() => setPreviewPayment(p)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-md font-semibold whitespace-nowrap cursor-pointer"
                          title="Pratinjau, Cetak, atau Download PDF/Word Kwitansi"
                        >
                          <Printer className="w-3.5 h-3.5" /> Kwitansi
                        </button>
                        {profile && (
                          <button
                            type="button"
                            onClick={() => exportPaymentReceiptToPdf(p, profile, user)}
                            className="inline-flex items-center gap-1 px-2 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-md font-semibold whitespace-nowrap cursor-pointer"
                            title="Langsung unduh PDF Kwitansi"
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
        {!loading && payments.length > 0 && (
          <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs text-slate-600">
            <span className="inline-flex items-center gap-1.5">
              <FileCheck2 className="w-4 h-4 text-teal-700" />
              Klik tombol <strong>Kwitansi</strong> untuk mencetak atau mengunduh PDF / Word (.docx) lengkap dengan Kop Surat & Tanda Tangan Kepsek/Bendahara.
            </span>
            <span className="font-mono font-bold text-slate-900">Total: {formatRupiah(totalAmount)}</span>
          </div>
        )}
      </div>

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
