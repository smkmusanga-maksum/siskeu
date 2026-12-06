import React, { useEffect, useState } from 'react';
import { Download, FileText, Printer, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  exportExpenseReceiptToDocx,
  exportExpenseReceiptToPdf,
  exportPaymentReceiptToDocx,
  exportPaymentReceiptToPdf,
} from '../lib/exporters';
import {
  categoryLabel,
  expenseModuleLabel,
  formatIndonesianDate,
  formatRupiah,
  paymentMethodLabel,
  statusLabel,
  terbilangRupiah,
} from '../lib/formatters';
import type { AuthUser, ExpenseRecord, PaymentRecord, SchoolProfile } from '../types';

type ReceiptPreviewModalProps = (
  | { mode: 'payment'; payment: PaymentRecord; expense?: never }
  | { mode: 'expense'; expense: ExpenseRecord; payment?: never }
) & {
  activeUser: AuthUser | null;
  profile?: SchoolProfile | null;
  onClose: () => void;
};

export const ReceiptPreviewModal: React.FC<ReceiptPreviewModalProps> = (props) => {
  const { activeUser, onClose } = props;
  const [profile, setProfile] = useState<SchoolProfile | null>(props.profile ?? null);
  const [loadingProfile, setLoadingProfile] = useState(!props.profile);
  const [exportingDocx, setExportingDocx] = useState(false);

  useEffect(() => {
    if (props.profile) {
      setProfile(props.profile);
      setLoadingProfile(false);
      return;
    }
    let mounted = true;
    setLoadingProfile(true);
    apiFetch<{ profile: SchoolProfile }>('/api/school-profile')
      .then((res) => {
        if (mounted) setProfile(res.profile);
      })
      .catch(() => {
        // Fallback rendered gracefully if profile fails
      })
      .finally(() => {
        if (mounted) setLoadingProfile(false);
      });
    return () => {
      mounted = false;
    };
  }, [props.profile]);

  const txDateStr = props.mode === 'payment' ? props.payment.payment_date : props.expense.expense_date;
  const formattedTxDate = formatIndonesianDate(txDateStr);
  const amount = props.mode === 'payment' ? props.payment.amount : props.expense.amount;

  const officerName =
    props.mode === 'payment' ? props.payment.receiver_name : props.expense.created_by_name;
  const officerNip =
    props.mode === 'payment' ? props.payment.receiver_nip : props.expense.created_by_nip;
  const officerRole =
    props.mode === 'payment' ? props.payment.receiver_role : props.expense.created_by_role;

  const hasNonAdminOfficer = Boolean(officerName && officerRole && officerRole !== 'super_admin');
  const useActiveAsTreasurer = !hasNonAdminOfficer && activeUser && activeUser.role !== 'super_admin';
  const treasurerTitle = hasNonAdminOfficer || useActiveAsTreasurer ? 'Bendahara Terkait' : 'Bendahara Utama';
  const treasurerName = hasNonAdminOfficer
    ? String(officerName)
    : useActiveAsTreasurer
      ? activeUser!.name
      : profile?.treasurer_name || activeUser?.name || 'Bendahara Sekolah';
  const treasurerNipRaw = hasNonAdminOfficer
    ? officerNip || profile?.treasurer_nip
    : useActiveAsTreasurer
      ? activeUser!.nip_niy || profile?.treasurer_nip
      : profile?.treasurer_nip;

  const handleBrowserPrint = () => {
    document.body.classList.add('printing-receipt');
    const cleanup = () => {
      document.body.classList.remove('printing-receipt');
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(() => {
      window.print();
      setTimeout(cleanup, 1200);
    }, 60);
  };

  const handleDownloadPdf = () => {
    if (!profile) return;
    if (props.mode === 'payment') {
      exportPaymentReceiptToPdf(props.payment, profile, activeUser);
    } else {
      exportExpenseReceiptToPdf(props.expense, profile, activeUser);
    }
  };

  const handleDownloadDocx = async () => {
    if (!profile) return;
    setExportingDocx(true);
    try {
      if (props.mode === 'payment') {
        await exportPaymentReceiptToDocx(props.payment, profile, activeUser);
      } else {
        await exportExpenseReceiptToDocx(props.expense, profile, activeUser);
      }
    } finally {
      setExportingDocx(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-[1px] flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl border border-slate-200 max-w-3xl w-full shadow-xl overflow-hidden my-4">
        {/* Top Action Bar */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 no-print">
          <div className="min-w-0">
            <div className="text-xs text-slate-300 font-medium">
              {props.mode === 'payment' ? 'Pratinjau Kwitansi Pembayaran Siswa' : 'Pratinjau Bukti Pengeluaran Kas'}
            </div>
            <div className="text-sm font-bold font-mono truncate">
              {props.mode === 'payment' ? props.payment.receipt_number : props.expense.voucher_number} · {formattedTxDate}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleBrowserPrint}
              disabled={loadingProfile}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white text-slate-900 hover:bg-slate-100 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" /> Cetak
            </button>
            <button
              type="button"
              onClick={handleDownloadPdf}
              disabled={!profile}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-teal-600 text-white hover:bg-teal-500 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" /> Download PDF
            </button>
            <button
              type="button"
              onClick={handleDownloadDocx}
              disabled={!profile || exportingDocx}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 text-white hover:bg-blue-500 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer disabled:opacity-50"
            >
              <FileText className="w-3.5 h-3.5" /> {exportingDocx ? 'Memproses...' : 'Download Word'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-300 hover:text-white rounded-lg cursor-pointer"
              aria-label="Tutup pratinjau"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Receipt Body */}
        <div className="p-5 sm:p-8 bg-slate-100 max-h-[82vh] overflow-y-auto">
          {loadingProfile ? (
            <div className="bg-white rounded-xl p-10 text-center text-sm text-slate-500 border border-slate-200">
              Menyiapkan kop surat dan tanda tangan resmi...
            </div>
          ) : (
            <div
              id="receipt-print-sheet"
              className="bg-white border border-slate-300 rounded-xl p-6 sm:p-8 shadow-sm text-slate-900 space-y-6"
            >
              {/* Kop Surat Sekolah */}
              <div className="flex flex-col sm:flex-row items-center gap-4 pb-4 border-b-2 border-slate-900 text-center sm:text-left">
                {profile?.logo_data_url ? (
                  <img
                    src={profile.logo_data_url}
                    alt="Logo Sekolah"
                    className="w-16 h-16 object-contain shrink-0"
                  />
                ) : (
                  <div className="w-14 h-14 rounded-lg border border-slate-300 flex items-center justify-center text-[10px] font-bold text-slate-400 shrink-0">
                    LOGO
                  </div>
                )}
                <div className="flex-1 text-center">
                  <h2 className="font-display font-bold text-base sm:text-lg tracking-wide uppercase text-slate-900">
                    {profile?.name || ''}
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5">
                    {profile?.npsn ? `NPSN: ${profile.npsn} · ` : ''}
                    {profile?.address || '-'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    Telp: {profile?.phone || '-'} · Email: {profile?.email || '-'} · Web: {profile?.website || '-'}
                  </p>
                </div>
              </div>

              {/* Document Title */}
              <div className="text-center space-y-1">
                <h3 className="font-display font-bold text-base tracking-wide uppercase text-slate-900">
                  {props.mode === 'payment'
                    ? 'BUKTI PEMBAYARAN / KWITANSI RESMI'
                    : 'BUKTI PENGELUARAN KAS / KWITANSI KELUAR'}
                </h3>
                <p className="text-xs text-slate-600">
                  Nomor:{' '}
                  <span className="font-mono font-semibold text-slate-900">
                    {props.mode === 'payment' ? props.payment.receipt_number : props.expense.voucher_number}
                  </span>{' '}
                  · Tanggal Transaksi:{' '}
                  <span className="font-semibold text-slate-900">{formattedTxDate}</span>
                </p>
              </div>

              {/* Transaction Details Table */}
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-xs sm:text-sm border-collapse">
                  <tbody className="divide-y divide-slate-200">
                    {props.mode === 'payment' ? (
                      <>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600 w-44 sm:w-52">
                            Telah Diterima Dari
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-slate-900">
                            {props.payment.student_name}{' '}
                            <span className="font-mono text-xs text-slate-500">
                              (NISN: {props.payment.nisn})
                            </span>
                          </td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Unit Kampus / Kelas
                          </td>
                          <td className="px-4 py-2.5 text-slate-800">
                            {props.payment.campus_name} · {props.payment.class_name}
                            {props.payment.major_code ? ` (${props.payment.major_code})` : ''}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Pos & Nomor Tagihan
                          </td>
                          <td className="px-4 py-2.5 text-slate-800">
                            {categoryLabel(props.payment.category)} ·{' '}
                            <span className="font-mono">{props.payment.invoice_number}</span>
                          </td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Untuk Pembayaran
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-900">
                            {props.payment.invoice_title}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Tanggal / Bulan / Tahun
                          </td>
                          <td className="px-4 py-2.5 text-slate-900 font-medium">{formattedTxDate}</td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Metode Pembayaran
                          </td>
                          <td className="px-4 py-2.5 text-slate-800">
                            {paymentMethodLabel(props.payment.payment_method)}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Keterangan
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">{props.payment.notes || '-'}</td>
                        </tr>
                      </>
                    ) : (
                      <>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600 w-44 sm:w-52">
                            Pos / Modul Keuangan
                          </td>
                          <td className="px-4 py-2.5 font-semibold text-slate-900">
                            {expenseModuleLabel(props.expense.module_key)}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Unit Kampus
                          </td>
                          <td className="px-4 py-2.5 text-slate-800">
                            {props.expense.campus_name || 'Semua / Lintas Kampus'}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Kategori Pengeluaran
                          </td>
                          <td className="px-4 py-2.5 text-slate-800">{props.expense.category_label}</td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Uraian Pengeluaran
                          </td>
                          <td className="px-4 py-2.5 font-medium text-slate-900">{props.expense.title}</td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Dibayarkan Kepada
                          </td>
                          <td className="px-4 py-2.5 text-slate-900">
                            {props.expense.recipient_name || '-'}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Tanggal / Bulan / Tahun
                          </td>
                          <td className="px-4 py-2.5 text-slate-900 font-medium">{formattedTxDate}</td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Metode Pembayaran
                          </td>
                          <td className="px-4 py-2.5 text-slate-800">
                            {paymentMethodLabel(props.expense.payment_method)}
                          </td>
                        </tr>
                        <tr>
                          <td className="px-4 py-2.5 bg-slate-50 font-semibold text-slate-600">
                            Catatan
                          </td>
                          <td className="px-4 py-2.5 text-slate-700">{props.expense.notes || '-'}</td>
                        </tr>
                      </>
                    )}
                  </tbody>
                </table>
              </div>

              {/* Nominal & Terbilang */}
              <div
                className={`rounded-xl border px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                  props.mode === 'payment'
                    ? 'bg-teal-50/70 border-teal-200'
                    : 'bg-amber-50/70 border-amber-200'
                }`}
              >
                <div>
                  <div
                    className={`text-[11px] font-bold uppercase tracking-wider ${
                      props.mode === 'payment' ? 'text-teal-700' : 'text-amber-700'
                    }`}
                  >
                    {props.mode === 'payment' ? 'Jumlah Uang Diterima' : 'Total Pengeluaran Kas'}
                  </div>
                  <div className="text-xs italic text-slate-600 mt-1">
                    Terbilang: <span className="font-medium text-slate-800">{terbilangRupiah(amount)}</span>
                  </div>
                </div>
                <div className="text-xl sm:text-2xl font-display font-bold font-mono tabular-nums text-slate-900">
                  {formatRupiah(amount)}
                </div>
              </div>

              {props.mode === 'payment' &&
                typeof props.payment.net_amount === 'number' &&
                typeof props.payment.invoice_paid_amount === 'number' && (
                  <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg px-4 py-2.5 flex flex-wrap gap-x-4 gap-y-1">
                    <span>
                      Tagihan Bersih:{' '}
                      <strong className="font-mono tabular-nums text-slate-900">
                        {formatRupiah(props.payment.net_amount)}
                      </strong>
                    </span>
                    <span>
                      Total Terbayar:{' '}
                      <strong className="font-mono tabular-nums text-teal-700">
                        {formatRupiah(props.payment.invoice_paid_amount)}
                      </strong>
                    </span>
                    <span>
                      Sisa Tunggakan:{' '}
                      <strong className="font-mono tabular-nums text-slate-900">
                        {formatRupiah(Math.max(0, props.payment.net_amount - props.payment.invoice_paid_amount))}
                      </strong>
                    </span>
                    <span>
                      Status:{' '}
                      <strong className="text-slate-900">
                        {statusLabel(
                          props.payment.invoice_status ||
                            (props.payment.net_amount - props.payment.invoice_paid_amount <= 0 ? 'PAID' : 'PARTIAL')
                        )}
                      </strong>
                    </span>
                  </div>
                )}

              {/* Official Signature Footer (Kepala Sekolah & Bendahara) */}
              <div className="pt-4 grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-8 text-xs text-slate-800">
                <div>
                  <div>Mengetahui,</div>
                  <div className="font-medium">Kepala Sekolah</div>
                  <div className="h-20 relative flex items-center mt-1">
                    {profile?.stamp_url && (
                      <img
                        src={profile.stamp_url}
                        alt="Stempel Sekolah"
                        className="h-16 w-16 object-contain opacity-80 -mr-4"
                      />
                    )}
                    {profile?.principal_signature_url && (
                      <img
                        src={profile.principal_signature_url}
                        alt="TTD Kepala Sekolah"
                        className="h-14 object-contain"
                      />
                    )}
                  </div>
                  <div className="font-bold text-slate-900 min-h-[18px]">
                    {profile?.principal_name || ''}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {profile?.principal_nip ? `NIP/NIY. ${profile.principal_nip}` : 'NIP/NIY. -'}
                  </div>
                </div>

                <div className="sm:pl-12">
                  <div>
                    {profile?.city ? `${profile.city}, ` : ''}
                    {formattedTxDate}
                  </div>
                  <div className="font-medium">{treasurerTitle}</div>
                  <div className="h-20 flex items-center mt-1">
                    {profile?.treasurer_signature_url && (
                      <img
                        src={profile.treasurer_signature_url}
                        alt="TTD Bendahara"
                        className="h-14 object-contain"
                      />
                    )}
                  </div>
                  <div className="font-bold text-slate-900">{treasurerName}</div>
                  <div className="text-[11px] text-slate-500">
                    {treasurerNipRaw ? `NIP/NIY. ${treasurerNipRaw}` : 'NIP/NIY. -'}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
