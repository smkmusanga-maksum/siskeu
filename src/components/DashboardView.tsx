import React, { useEffect, useState } from 'react';
import { Printer } from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  categoryLabel,
  formatIndonesianDate,
  formatRupiah,
  MONTHS_ID,
  ROLE_DISPLAY,
} from '../lib/formatters';
import type { AuthUser, PaymentRecord, SchoolProfile, UserRole } from '../types';
import { ReceiptPreviewModal } from './ReceiptPreviewModal';

interface DashboardData {
  isAdmin: boolean;
  totals: {
    total_students: number;
    billed_students: number;
    total_gross: number;
    total_discount: number;
    total_net: number;
    total_paid: number;
    total_outstanding: number;
    total_revenue: number;
    transaction_count: number;
  };
  personalStats: {
    receipt_count: number;
    total_collected: number;
    today_collected: number;
    month_collected: number;
  };
  expenseSummary?: {
    total_expenses: number;
    expense_count: number;
    month_expenses: number;
    net_cash_flow: number;
  };
  byCategory: Array<{
    bucket_key: string;
    category: string;
    invoice_count: number;
    total_net: number;
    total_paid: number;
    total_outstanding: number;
  }>;
  byCampus: Array<{
    campus_id: number;
    campus_name: string;
    student_count: number;
    total_net: number;
    total_paid: number;
  }>;
  byMethod: Array<{
    payment_method: string;
    tx_count: number;
    total_amount: number;
  }>;
  monthlyRevenue: Array<{
    period_ym: string;
    tx_count: number;
    total_amount: number;
  }>;
  revenueByUser: Array<{
    user_id: number;
    name: string;
    email: string;
    role: UserRole;
    campus_scope: number | null;
    tx_count: number;
    total_collected: number;
    ppdb_collected: number;
    spp_collected: number;
    pengembangan_collected: number;
  }>;
  recentPayments: Array<PaymentRecord & { received_by: number | null }>;
}

function bucketLabel(bucketKey: string, category: string): string {
  if (bucketKey === 'SPP_KAMPUS_1') return 'SPP Bulanan · Kampus 1';
  if (bucketKey === 'SPP_KAMPUS_2') return 'SPP Bulanan · Kampus 2';
  return categoryLabel(category);
}

function formatYearMonth(ym: string): string {
  const [y, m] = ym.split('-');
  const mObj = MONTHS_ID.find((x) => x.value === Number(m));
  return mObj ? `${mObj.label} ${y}` : ym;
}

export const DashboardView: React.FC<{ user: AuthUser; onNavigate: (tab: string) => void }> = ({
  user,
  onNavigate,
}) => {
  const [data, setData] = useState<DashboardData | null>(null);
  const [profile, setProfile] = useState<SchoolProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [monthFilter, setMonthFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('ALL');
  const [previewPayment, setPreviewPayment] = useState<PaymentRecord | null>(null);

  const loadDashboard = async () => {
    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams({ month: monthFilter, year: yearFilter });
      const [res, profRes] = await Promise.all([
        apiFetch<DashboardData>(`/api/dashboard/overview?${qs.toString()}`),
        apiFetch<{ profile: SchoolProfile }>('/api/school-profile'),
      ]);
      setData(res);
      setProfile(profRes.profile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat dashboard pendapatan.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadDashboard();
  }, [user.id, monthFilter, yearFilter]);

  if (loading && !data) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="p-6 bg-red-50 border border-red-200 rounded-xl text-sm text-red-700">
        {error || 'Data dashboard tidak tersedia.'}
      </div>
    );
  }

  const {
    isAdmin,
    totals,
    personalStats,
    byCategory,
    byCampus,
    byMethod,
    monthlyRevenue,
    revenueByUser,
    recentPayments,
  } = data;

  const collectionRate =
    totals.total_net > 0 ? Math.round((totals.total_paid / totals.total_net) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Header & Period Filter */}
      <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            {isAdmin
              ? 'Dashboard Total Pendapatan Keseluruhan'
              : `Dashboard Pendapatan · ${user.name}`}
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            {isAdmin
              ? `Konsolidasi seluruh penerimaan kas sekolah dari semua bendahara & kampus · ${totals.total_students} siswa terdaftar`
              : `${ROLE_DISPLAY[user.role]} · ${
                  user.campus_scope ? `Isolasi Kampus ${user.campus_scope}` : 'Lintas Kampus'
                } · ${totals.total_students} siswa dalam cakupan`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white"
            aria-label="Filter Bulan"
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
            className="px-3 py-2 text-xs rounded-lg border border-slate-300 bg-white"
            aria-label="Filter Tahun"
          >
            <option value="ALL">Semua Tahun</option>
            <option value="2025">2025</option>
            <option value="2026">2026</option>
            <option value="2027">2027</option>
          </select>

          {(user.role === 'super_admin' ||
            user.permissions.includes('laporan') ||
            user.permissions.includes('ppdb') ||
            user.permissions.includes('spp_kampus_1') ||
            user.permissions.includes('spp_kampus_2') ||
            user.permissions.includes('pengembangan')) && (
            <button
              onClick={() => onNavigate('laporan')}
              className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {user.role === 'super_admin' || user.permissions.includes('laporan')
                ? 'Buka Laporan Terpadu'
                : 'Buat Laporan Tugas'}
            </button>
          )}
        </div>
      </div>

      {/* 4-column KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            {isAdmin ? 'Total Pendapatan Keseluruhan' : 'Total Pendapatan Cakupan Modul'}
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-2 font-mono tabular-nums">
            {formatRupiah(totals.total_revenue)}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            Dari {totals.transaction_count} transaksi pembayaran masuk
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            Kas Diterima oleh Akun Anda
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 font-mono tabular-nums">
            {formatRupiah(personalStats.total_collected)}
          </div>
          <div className="text-xs text-slate-500 mt-2 font-mono tabular-nums">
            {personalStats.receipt_count} kwitansi · Bulan ini {formatRupiah(personalStats.month_collected)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            {isAdmin ? 'Total Tagihan Bersih Sekolah' : 'Target Tagihan Modul Anda'}
          </div>
          <div className="text-2xl font-bold text-slate-900 mt-2 font-mono tabular-nums">
            {formatRupiah(totals.total_net)}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            Rasio penerimaan: {collectionRate}% · Beasiswa {formatRupiah(totals.total_discount)}
          </div>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">
            {isAdmin ? 'Sisa Tunggakan Keseluruhan' : 'Sisa Tunggakan Cakupan'}
          </div>
          <div className="text-2xl font-bold text-amber-700 mt-2 font-mono tabular-nums">
            {formatRupiah(totals.total_outstanding)}
          </div>
          <div className="text-xs text-slate-500 mt-2">
            Mencakup {totals.billed_students} siswa tertagih
          </div>
        </div>
      </div>

      {/* Expense & Net Cash Flow Summary */}
      {data.expenseSummary && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-slate-500">
                {isAdmin ? 'Total Pengeluaran Kas Sekolah' : 'Total Pengeluaran Modul Anda'}
              </div>
              <div className="text-xl font-bold text-rose-700 mt-1 font-mono tabular-nums">
                {formatRupiah(data.expenseSummary.total_expenses)}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                {data.expenseSummary.expense_count} bukti keluar · Bulan ini {formatRupiah(data.expenseSummary.month_expenses)}
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('expenses')}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              Kelola Pengeluaran
            </button>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5">
            <div className="text-xs font-medium text-slate-500">Saldo Kas Bersih (Masuk − Keluar)</div>
            <div
              className={`text-xl font-bold mt-1 font-mono tabular-nums ${
                data.expenseSummary.net_cash_flow >= 0 ? 'text-teal-700' : 'text-red-700'
              }`}
            >
              {formatRupiah(data.expenseSummary.net_cash_flow)}
            </div>
            <div className="text-xs text-slate-500 mt-1">
              Realisasi kas bersih sesuai filter & cakupan Anda
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl p-5 flex items-center justify-between gap-4">
            <div>
              <div className="text-xs font-medium text-slate-500">Kwitansi & Riwayat Pembayaran</div>
              <div className="text-sm font-bold text-slate-900 mt-1">
                {totals.transaction_count} Pembayaran Tercatat
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Cetak kwitansi resmi bertanda tangan Kepsek & Bendahara
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('payments_history')}
              className="px-3 py-1.5 text-xs font-semibold text-teal-800 bg-teal-50 border border-teal-200 hover:bg-teal-100 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              Buka Riwayat
            </button>
          </div>
        </div>
      )}

      {/* Super Admin Exclusive: Overall Revenue Breakdown Per User / Bendahara */}
      {isAdmin && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Rekapitulasi Pendapatan per User & Bendahara
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Kontribusi penerimaan kas yang dicatat oleh masing-masing akun bendahara dan admin.
              </p>
            </div>
            <div className="text-xs font-mono tabular-nums font-semibold text-emerald-700">
              Total Gabungan: {formatRupiah(totals.total_revenue)}
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Nama User / Bendahara</th>
                  <th className="py-2.5 px-4">Peran & Cakupan</th>
                  <th className="py-2.5 px-4 text-right">PPDB / Seragam</th>
                  <th className="py-2.5 px-4 text-right">SPP</th>
                  <th className="py-2.5 px-4 text-right">Pengembangan</th>
                  <th className="py-2.5 px-4 text-right">Kwitansi</th>
                  <th className="py-2.5 px-4 text-right">Total Pendapatan</th>
                  <th className="py-2.5 px-4 text-right">Porsi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {revenueByUser.map((u) => {
                  const sharePct =
                    totals.total_revenue > 0
                      ? Math.round((u.total_collected / totals.total_revenue) * 100)
                      : 0;
                  return (
                    <tr key={u.user_id} className="hover:bg-slate-50">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900 text-sm">{u.name}</div>
                        <div className="font-mono text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-3 px-4 text-slate-700">
                        <div>{ROLE_DISPLAY[u.role]}</div>
                        <div className="text-slate-400">
                          {u.campus_scope ? `Kampus ${u.campus_scope}` : 'Lintas Kampus'}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatRupiah(u.ppdb_collected)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatRupiah(u.spp_collected)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums">
                        {formatRupiah(u.pengembangan_collected)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {u.tx_count}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums font-bold text-emerald-700">
                        {formatRupiah(u.total_collected)}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-600">
                        {sharePct}%
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Category & Campus Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white border border-slate-200 rounded-xl p-6">
          <h3 className="text-base font-bold text-slate-900 mb-4">
            {isAdmin ? 'Pendapatan per Pos Keuangan Sekolah' : 'Realisasi Pendapatan Modul Anda'}
          </h3>
          {byCategory.length === 0 ? (
            <p className="text-sm text-slate-500">Belum ada tagihan pada cakupan akun Anda.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {byCategory.map((cat) => {
                const pct = cat.total_net > 0 ? Math.round((cat.total_paid / cat.total_net) * 100) : 0;
                return (
                  <div key={cat.bucket_key} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between text-sm mb-1.5">
                      <span className="font-semibold text-slate-900">
                        {bucketLabel(cat.bucket_key, cat.category)} · {cat.invoice_count} tagihan
                      </span>
                      <span className="font-mono tabular-nums text-xs font-semibold text-slate-700">
                        {pct}% lunas
                      </span>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden mb-2">
                      <div
                        className="h-full bg-teal-600 transition-all"
                        style={{ width: `${Math.min(100, pct)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-500 font-mono tabular-nums">
                      <span>Masuk: {formatRupiah(cat.total_paid)}</span>
                      <span>Tunggakan: {formatRupiah(cat.total_outstanding)}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div>
            <h3 className="text-base font-bold text-slate-900 mb-4">
              {byCampus.length > 1 ? 'Pendapatan per Lokasi Kampus' : 'Ringkasan Kampus Cakupan'}
            </h3>
            <div className="divide-y divide-slate-100">
              {byCampus.map((cam) => {
                const pct = cam.total_net > 0 ? Math.round((cam.total_paid / cam.total_net) * 100) : 0;
                return (
                  <div key={cam.campus_id} className="py-3.5 first:pt-0 last:pb-0">
                    <div className="flex items-center justify-between mb-1">
                      <div>
                        <div className="text-sm font-semibold text-slate-900">{cam.campus_name}</div>
                        <div className="text-xs text-slate-500">{cam.student_count} siswa terdaftar</div>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <div className="text-sm font-bold text-emerald-700">{formatRupiah(cam.total_paid)}</div>
                        <div className="text-xs text-slate-500">dari {formatRupiah(cam.total_net)}</div>
                      </div>
                    </div>
                    <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden mt-2">
                      <div className="h-full bg-slate-800" style={{ width: `${Math.min(100, pct)}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="border-t border-slate-200 pt-5 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <h4 className="text-xs font-bold text-slate-700 mb-2">Per Metode Pembayaran</h4>
              {byMethod.length === 0 ? (
                <p className="text-xs text-slate-400">Belum ada transaksi.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {byMethod.map((m) => (
                    <div key={m.payment_method} className="flex items-center justify-between">
                      <span className="text-slate-600">
                        {m.payment_method} ({m.tx_count})
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900">
                        {formatRupiah(m.total_amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div>
              <h4 className="text-xs font-bold text-slate-700 mb-2">Pendapatan per Bulan</h4>
              {monthlyRevenue.length === 0 ? (
                <p className="text-xs text-slate-400">Belum ada transaksi.</p>
              ) : (
                <div className="space-y-1.5 text-xs">
                  {monthlyRevenue.map((mr) => (
                    <div key={mr.period_ym} className="flex items-center justify-between">
                      <span className="text-slate-600">{formatYearMonth(mr.period_ym)}</span>
                      <span className="font-mono tabular-nums font-semibold text-emerald-700">
                        {formatRupiah(mr.total_amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Recent Payments Ledger */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">
            {isAdmin ? 'Riwayat Penerimaan Kas Terbaru (Semua Bendahara)' : 'Riwayat Pembayaran Terbaru di Cakupan Anda'}
          </h3>
          <span className="text-xs text-slate-500">Data real-time</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-4">No Kwitansi</th>
                <th className="py-2.5 px-4">Tanggal</th>
                <th className="py-2.5 px-4">Siswa</th>
                <th className="py-2.5 px-4">Kampus</th>
                <th className="py-2.5 px-4">Pos Tagihan</th>
                <th className="py-2.5 px-4">Penerima Kas</th>
                <th className="py-2.5 px-4">Metode</th>
                <th className="py-2.5 px-4 text-right">Nominal</th>
                <th className="py-2.5 px-4 text-right">Kwitansi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {recentPayments.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-8 text-center text-slate-500">
                    Belum ada transaksi pembayaran tercatat pada periode ini.
                  </td>
                </tr>
              ) : (
                recentPayments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-xs text-slate-700">{p.receipt_number}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-600 whitespace-nowrap">
                      {formatIndonesianDate(p.payment_date)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900">{p.student_name}</div>
                      <div className="text-xs text-slate-500 font-mono">{p.nisn}</div>
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{p.campus_name}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-700">{categoryLabel(p.category)}</td>
                    <td className="py-2.5 px-4 text-xs text-slate-700">
                      {p.receiver_name || '-'}
                      {p.received_by === user.id ? ' (Anda)' : ''}
                    </td>
                    <td className="py-2.5 px-4 text-xs text-slate-600">{p.payment_method}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-emerald-700">
                      {formatRupiah(p.amount)}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => setPreviewPayment(p)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-50 hover:bg-teal-100 text-teal-800 border border-teal-200 rounded-md text-xs font-semibold whitespace-nowrap cursor-pointer"
                      >
                        <Printer className="w-3.5 h-3.5" /> Kwitansi
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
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
