import React, { useEffect, useState } from 'react';
import { FileDown, FileSpreadsheet, FileText, Printer, Users, X } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import {
  exportClassStudentCardsToDocx,
  exportClassStudentCardsToExcel,
  exportClassStudentCardsToPdf,
  exportReportToDocx,
  exportReportToExcel,
  exportReportToPdf,
  exportStudentCardToDocx,
  exportStudentCardToExcel,
  exportStudentCardToPdf,
} from '../lib/exporters';
import {
  categoryLabel,
  deriveReportScope,
  formatIndonesianDate,
  formatRupiah,
  getReportMeta,
  MONTHS_ID,
  statusLabel,
} from '../lib/formatters';
import type {
  AuthUser,
  Campus,
  ClassStudentCardsResponse,
  Major,
  ReportScope,
  ReportSummaryRow,
  SchoolClass,
  SchoolProfile,
  StudentCardData,
} from '../types';

export const ReportsView: React.FC<{ user: AuthUser }> = ({ user }) => {
  const initialScope = deriveReportScope(user);
  const [scope, setScope] = useState<ReportScope>(initialScope);
  const [rows, setRows] = useState<ReportSummaryRow[]>([]);
  const [grandTotals, setGrandTotals] = useState<Record<string, number>>({});
  const [profile, setProfile] = useState<SchoolProfile | null>(null);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [majors, setMajors] = useState<Major[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [monthFilter, setMonthFilter] = useState('ALL');
  const [yearFilter, setYearFilter] = useState('2026');
  const [campusFilter, setCampusFilter] = useState(
    initialScope.forcedCampusId !== null ? String(initialScope.forcedCampusId) : 'ALL'
  );
  const [majorFilter, setMajorFilter] = useState('ALL');
  const [classFilter, setClassFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');

  // Preview, Mode & Student Card State
  const [reportMode, setReportMode] = useState<'rekap' | 'per_siswa'>('rekap');
  const [bulkClassId, setBulkClassId] = useState<string>('');
  const [bulkExporting, setBulkExporting] = useState(false);
  const [bulkFeedback, setBulkFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showPrintPreview, setShowPrintPreview] = useState(false);
  const [studentCard, setStudentCard] = useState<StudentCardData | null>(null);
  const [loadingCard, setLoadingCard] = useState(false);

  const loadMetadata = async () => {
    const [profRes, metaRes] = await Promise.all([
      apiFetch<{ profile: SchoolProfile }>('/api/school-profile'),
      apiFetch<{ campuses: Campus[]; majors: Major[]; classes: SchoolClass[] }>('/api/master/metadata'),
    ]);
    setProfile(profRes.profile);
    setCampuses(metaRes.campuses);
    setMajors(metaRes.majors);
    setClasses(metaRes.classes);
  };

  const loadReport = async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        billing_month: monthFilter,
        billing_year: yearFilter,
        campus_id: campusFilter,
        major_id: majorFilter,
        class_id: classFilter,
        payment_status: statusFilter,
        search: search.trim(),
      });
      const res = await apiFetch<{
        rows: ReportSummaryRow[];
        grandTotals: Record<string, number>;
        reportScope?: ReportScope;
      }>(`/api/reports/summary?${qs.toString()}`);
      setRows(res.rows);
      setGrandTotals(res.grandTotals);
      if (res.reportScope) {
        setScope(res.reportScope);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const nextScope = deriveReportScope(user);
    setScope(nextScope);
    if (nextScope.forcedCampusId !== null) {
      setCampusFilter(String(nextScope.forcedCampusId));
    }
  }, [user]);

  useEffect(() => {
    loadMetadata().then(loadReport);
  }, []);

  useEffect(() => {
    loadReport();
  }, [monthFilter, yearFilter, campusFilter, majorFilter, classFilter, statusFilter]);

  const availableClasses = classes.filter(
    (c) => campusFilter === 'ALL' || String(c.campus_id) === campusFilter
  );

  useEffect(() => {
    if (classFilter !== 'ALL') {
      setBulkClassId(classFilter);
    } else if (
      availableClasses.length > 0 &&
      !availableClasses.some((c) => String(c.id) === bulkClassId)
    ) {
      setBulkClassId(String(availableClasses[0].id));
    }
  }, [classFilter, campusFilter, classes]);

  const openStudentCard = async (studentId: number) => {
    setLoadingCard(true);
    try {
      const data = await apiFetch<StudentCardData>(`/api/reports/student-card/${studentId}`);
      setStudentCard(data);
    } finally {
      setLoadingCard(false);
    }
  };

  const reportMeta = getReportMeta(scope);
  const emptyColSpan =
    7 + (scope.canPpdb ? 2 : 0) + (scope.canSpp ? 1 : 0) + (scope.canPengembangan ? 1 : 0);

  const filterSubtitle = [
    monthFilter === 'ALL'
      ? 'Semua Bulan'
      : MONTHS_ID.find((m) => String(m.value) === monthFilter)?.label || monthFilter,
    yearFilter === 'ALL' ? 'Semua Tahun' : `Tahun ${yearFilter}`,
    campusFilter === 'ALL'
      ? 'Semua Kampus'
      : campuses.find((c) => String(c.id) === campusFilter)?.name || `Kampus ${campusFilter}`,
    statusFilter === 'ALL' ? 'Semua Status' : statusLabel(statusFilter),
  ].join(' · ');

  const handleBulkClassExport = async (format: 'pdf' | 'xlsx' | 'docx', overrideClassId?: number) => {
    if (!profile) return;
    const targetClassId = overrideClassId ? String(overrideClassId) : bulkClassId;
    if (!targetClassId) {
      setBulkFeedback({ type: 'err', text: 'Pilih kelas terlebih dahulu.' });
      return;
    }

    setBulkExporting(true);
    setBulkFeedback(null);
    try {
      const qs = new URLSearchParams({
        class_id: targetClassId,
        billing_month: monthFilter,
        billing_year: yearFilter,
        payment_status: statusFilter,
      });
      const data = await apiFetch<ClassStudentCardsResponse>(`/api/reports/class-student-cards?${qs.toString()}`);
      if (data.students.length === 0) {
        setBulkFeedback({
          type: 'err',
          text: `Tidak ada siswa di kelas ${data.schoolClass.name} yang cocok dengan filter status pembayaran saat ini.`,
        });
        return;
      }

      if (format === 'pdf') {
        exportClassStudentCardsToPdf(data, profile, filterSubtitle, user);
      } else if (format === 'xlsx') {
        exportClassStudentCardsToExcel(data, profile, filterSubtitle, user);
      } else {
        await exportClassStudentCardsToDocx(data, profile, filterSubtitle, user);
      }

      setBulkFeedback({
        type: 'ok',
        text: `Berhasil mengunduh 1 file (${format.toUpperCase()}) berisi rincian tagihan ${data.students.length} siswa kelas ${data.schoolClass.name}.`,
      });
    } catch (err) {
      setBulkFeedback({
        type: 'err',
        text: err instanceof ApiError ? err.message : 'Gagal membuat file laporan massal per kelas.',
      });
    } finally {
      setBulkExporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">{reportMeta.pageTitle}</h2>
          <p className="text-sm text-slate-600 mt-1">{reportMeta.pageSubtitle}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setReportMode('rekap')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                reportMode === 'rekap' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Rekap Per Kelas
            </button>
            <button
              type="button"
              onClick={() => setReportMode('per_siswa')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                reportMode === 'per_siswa' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Laporan Per Siswa (Massal Kelas)
            </button>
          </div>
        </div>
      </div>

      {reportMode === 'rekap' && profile && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            onClick={() => setShowPrintPreview(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" /> Preview Kop & TTD
          </button>
          <button
            onClick={() => exportReportToPdf(rows, grandTotals, profile, filterSubtitle, user, scope)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" /> PDF (.pdf)
          </button>
          <button
            onClick={() => exportReportToExcel(rows, grandTotals, profile, filterSubtitle, scope)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" /> Excel (.xlsx)
          </button>
          <button
            onClick={() => exportReportToDocx(rows, grandTotals, profile, filterSubtitle, user, scope)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <FileText className="w-3.5 h-3.5" /> Word (.docx)
          </button>
        </div>
      )}

      {reportMode === 'per_siswa' && profile && (
        <div className="bg-white border border-teal-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-lg bg-teal-50 border border-teal-200 flex items-center justify-center shrink-0">
                <Users className="w-4 h-4 text-teal-700" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Download Massal Laporan Per Siswa (1 Siswa 1 Halaman Lengkap)
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Pilih kelas untuk mengunduh 1 file yang memuat seluruh siswa dalam kelas tersebut. Setiap siswa dibuat pada 1 halaman/sheet terpisah lengkap dengan Kop Sekolah, rincian tagihan, riwayat bayar, dan TTD Kepala Sekolah & Bendahara.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={bulkClassId}
                onChange={(e) => {
                  setBulkClassId(e.target.value);
                  setClassFilter(e.target.value);
                }}
                className="w-full sm:w-auto sm:min-w-44 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white"
              >
                {availableClasses.length === 0 ? (
                  <option value="">Tidak ada kelas tersedia</option>
                ) : (
                  availableClasses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} — {c.campus_name} ({c.major_code})
                    </option>
                  ))
                )}
              </select>

              <button
                type="button"
                disabled={bulkExporting || !bulkClassId}
                onClick={() => handleBulkClassExport('pdf')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileDown className="w-3.5 h-3.5" /> Massal PDF (.pdf)
              </button>
              <button
                type="button"
                disabled={bulkExporting || !bulkClassId}
                onClick={() => handleBulkClassExport('xlsx')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" /> Massal Excel (.xlsx)
              </button>
              <button
                type="button"
                disabled={bulkExporting || !bulkClassId}
                onClick={() => handleBulkClassExport('docx')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> Massal Word (.docx)
              </button>
            </div>
          </div>

          {bulkFeedback && (
            <div
              className={`p-3 rounded-lg border text-xs ${
                bulkFeedback.type === 'ok'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : 'bg-red-50 border-red-200 text-red-700'
              }`}
            >
              {bulkFeedback.text}
            </div>
          )}
        </div>
      )}

      {/* Filter Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3">
        <select
          value={monthFilter}
          onChange={(e) => setMonthFilter(e.target.value)}
          className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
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
          className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
        >
          <option value="ALL">Semua Tahun</option>
          <option value="2025">2025</option>
          <option value="2026">2026</option>
          <option value="2027">2027</option>
        </select>

        <select
          value={campusFilter}
          disabled={scope.forcedCampusId !== null}
          onChange={(e) => {
            setCampusFilter(e.target.value);
            setClassFilter('ALL');
          }}
          className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white disabled:bg-slate-100"
        >
          <option value="ALL">Semua Kampus</option>
          {campuses.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>

        <select
          value={majorFilter}
          onChange={(e) => setMajorFilter(e.target.value)}
          className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
        >
          <option value="ALL">Semua Jurusan</option>
          {majors.map((m) => (
            <option key={m.id} value={m.id}>
              {m.code} — {m.name}
            </option>
          ))}
        </select>

        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
        >
          <option value="ALL">Semua Kelas</option>
          {classes
            .filter((c) => campusFilter === 'ALL' || String(c.campus_id) === campusFilter)
            .map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
        </select>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-2.5 py-2 text-xs rounded-lg border border-slate-300 bg-white"
        >
          <option value="ALL">Semua Status</option>
          <option value="PAID">Lunas</option>
          <option value="UNPAID">Belum Lunas</option>
        </select>

        <div className="flex gap-1.5">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && loadReport()}
            placeholder="NISN / Nama..."
            className="w-full px-2.5 py-2 text-xs rounded-lg border border-slate-300"
          />
          <button
            onClick={loadReport}
            className="px-2.5 py-2 text-xs font-semibold bg-slate-900 text-white rounded-lg cursor-pointer"
          >
            Cari
          </button>
        </div>
      </div>

      {/* Summary Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-3">Siswa</th>
                <th className="py-2.5 px-3">Kampus / Kelas</th>
                {scope.canPpdb && (
                  <>
                    <th className="py-2.5 px-3 text-right">PPDB Seragam</th>
                    <th className="py-2.5 px-3 text-right">Beasiswa</th>
                  </>
                )}
                {scope.canSpp && <th className="py-2.5 px-3 text-right">SPP</th>}
                {scope.canPengembangan && <th className="py-2.5 px-3 text-right">Pengembangan</th>}
                <th className="py-2.5 px-3 text-right">Total Bersih</th>
                <th className="py-2.5 px-3 text-right">Terbayar</th>
                <th className="py-2.5 px-3 text-right">Tunggakan</th>
                <th className="py-2.5 px-3">Status</th>
                <th className="py-2.5 px-3 text-right">Kartu</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-xs">
              {loading ? (
                <tr>
                  <td colSpan={emptyColSpan} className="py-10 text-center text-slate-500">
                    Menghitung rekapitulasi laporan...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={emptyColSpan} className="py-10 text-center text-slate-500">
                    Tidak ada data yang sesuai dengan filter.
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.student_id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-3">
                      <div className="font-semibold text-slate-900">{r.full_name}</div>
                      <div className="font-mono text-[11px] text-slate-500">{r.nisn}</div>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">
                      <div>{r.class_name}</div>
                      <div className="text-[11px] text-slate-400">{r.campus_name}</div>
                    </td>
                    {scope.canPpdb && (
                      <>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                          {formatRupiah(r.ppdb_gross)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                          {r.scholarship_discount > 0 ? `-${formatRupiah(r.scholarship_discount)}` : 'Rp 0'}
                        </td>
                      </>
                    )}
                    {scope.canSpp && (
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatRupiah(r.spp_total)}
                      </td>
                    )}
                    {scope.canPengembangan && (
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                        {formatRupiah(r.pengembangan_total)}
                      </td>
                    )}
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                      {formatRupiah(r.total_net)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-emerald-700">
                      {formatRupiah(r.total_paid)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-amber-700">
                      {formatRupiah(r.total_remaining)}
                    </td>
                    <td className="py-2.5 px-3 font-semibold">
                      <span
                        className={
                          r.payment_status === 'PAID'
                            ? 'text-emerald-700'
                            : r.payment_status === 'PARTIAL'
                              ? 'text-amber-700'
                              : 'text-red-700'
                        }
                      >
                        {statusLabel(r.payment_status)}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        onClick={() => openStudentCard(r.student_id)}
                        className="px-2.5 py-1 text-[11px] font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-md whitespace-nowrap cursor-pointer"
                      >
                        Kartu Tagihan
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
            {rows.length > 0 && (
              <tfoot>
                <tr className="bg-slate-100 border-t-2 border-slate-300 text-xs font-bold text-slate-900">
                  <td colSpan={2} className="py-3 px-3">
                    TOTAL KESELURUHAN ({rows.length} Siswa)
                  </td>
                  {scope.canPpdb && (
                    <>
                      <td className="py-3 px-3 text-right font-mono tabular-nums">
                        {formatRupiah(grandTotals.ppdb_gross || 0)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700">
                        -{formatRupiah(grandTotals.scholarship_discount || 0)}
                      </td>
                    </>
                  )}
                  {scope.canSpp && (
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(grandTotals.spp_total || 0)}
                    </td>
                  )}
                  {scope.canPengembangan && (
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      {formatRupiah(grandTotals.pengembangan_total || 0)}
                    </td>
                  )}
                  <td className="py-3 px-3 text-right font-mono tabular-nums">
                    {formatRupiah(grandTotals.total_net || 0)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-emerald-700">
                    {formatRupiah(grandTotals.total_paid || 0)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-amber-700">
                    {formatRupiah(grandTotals.total_remaining || 0)}
                  </td>
                  <td colSpan={2} />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Official Print Preview Modal (Rekap Kelas) */}
      {showPrintPreview && profile && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-5xl w-full max-h-[90vh] overflow-y-auto p-8 space-y-6">
            <div className="flex items-center justify-between border-b border-slate-200 pb-4 no-print">
              <h3 className="text-base font-bold text-slate-900">
                Preview Dokumen Resmi (Kop Surat & Tanda Tangan)
              </h3>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => window.print()}
                  className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg cursor-pointer"
                >
                  Cetak Browser
                </button>
                <button
                  onClick={() => setShowPrintPreview(false)}
                  className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* Kop Surat */}
            <div className="flex flex-col sm:flex-row items-center gap-4 sm:gap-5 border-b-4 border-double border-slate-900 pb-4 text-center">
              {profile.logo_data_url && (
                <img
                  src={profile.logo_data_url}
                  alt="Logo Sekolah"
                  className="w-20 h-20 object-contain shrink-0"
                />
              )}
              <div className="flex-1 text-center">
                <div className="text-xl font-extrabold text-slate-900 uppercase tracking-tight">
                  {profile.name}
                </div>
                <div className="text-xs text-slate-700 mt-1">
                  {profile.npsn ? `NPSN: ${profile.npsn} · ` : ''}
                  {profile.address}
                </div>
                <div className="text-xs text-slate-600 mt-0.5">
                  Telp: {profile.phone || '-'} · Email: {profile.email || '-'} · {profile.website || ''}
                </div>
              </div>
            </div>

            <div className="text-center">
              <div className="text-sm font-bold text-slate-900 uppercase">{reportMeta.docTitle}</div>
              <div className="text-xs text-slate-600 mt-0.5">{filterSubtitle}</div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse border border-slate-400 text-[11px]">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-400">
                  <th className="p-1.5 border border-slate-300">No</th>
                  <th className="p-1.5 border border-slate-300">NISN / Nama</th>
                  <th className="p-1.5 border border-slate-300">Kelas</th>
                  {scope.canPpdb && (
                    <>
                      <th className="p-1.5 border border-slate-300 text-right">PPDB</th>
                      <th className="p-1.5 border border-slate-300 text-right">Beasiswa</th>
                    </>
                  )}
                  {scope.canSpp && <th className="p-1.5 border border-slate-300 text-right">SPP</th>}
                  {scope.canPengembangan && <th className="p-1.5 border border-slate-300 text-right">Pengembangan</th>}
                  <th className="p-1.5 border border-slate-300 text-right">Total Bersih</th>
                  <th className="p-1.5 border border-slate-300 text-right">Terbayar</th>
                  <th className="p-1.5 border border-slate-300 text-right">Sisa</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.student_id}>
                    <td className="p-1.5 border border-slate-300 text-center">{i + 1}</td>
                    <td className="p-1.5 border border-slate-300">
                      {r.nisn} - {r.full_name}
                    </td>
                    <td className="p-1.5 border border-slate-300">{r.class_name}</td>
                    {scope.canPpdb && (
                      <>
                        <td className="p-1.5 border border-slate-300 text-right font-mono">{formatRupiah(r.ppdb_gross)}</td>
                        <td className="p-1.5 border border-slate-300 text-right font-mono">
                          -{formatRupiah(r.scholarship_discount)}
                        </td>
                      </>
                    )}
                    {scope.canSpp && (
                      <td className="p-1.5 border border-slate-300 text-right font-mono">{formatRupiah(r.spp_total)}</td>
                    )}
                    {scope.canPengembangan && (
                      <td className="p-1.5 border border-slate-300 text-right font-mono">
                        {formatRupiah(r.pengembangan_total)}
                      </td>
                    )}
                    <td className="p-1.5 border border-slate-300 text-right font-mono font-bold">
                      {formatRupiah(r.total_net)}
                    </td>
                    <td className="p-1.5 border border-slate-300 text-right font-mono">{formatRupiah(r.total_paid)}</td>
                    <td className="p-1.5 border border-slate-300 text-right font-mono font-bold">
                      {formatRupiah(r.total_remaining)}
                    </td>
                  </tr>
                ))}
              </tbody>
              </table>
            </div>

            {/* Signature Footer */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-6 sm:gap-12 pt-6 text-xs text-slate-900">
              <div>
                <div>Mengetahui,</div>
                <div>Kepala Sekolah</div>
                <div className="h-20 relative flex items-center mt-1">
                  {profile.stamp_url && (
                    <img src={profile.stamp_url} alt="Stempel" className="h-16 w-16 object-contain opacity-80" />
                  )}
                  {profile.principal_signature_url && (
                    <img
                      src={profile.principal_signature_url}
                      alt="TTD Kepsek"
                      className="h-14 object-contain -ml-6"
                    />
                  )}
                </div>
                <div className="font-bold underline">{profile.principal_name}</div>
                <div className="text-slate-600">NIP/NIY. {profile.principal_nip || '-'}</div>
              </div>

              <div className="sm:pl-12">
                <div>
                  {profile.city ? `${profile.city}, ` : ''}
                  {formatIndonesianDate()}
                </div>
                <div>{user.role === 'super_admin' ? 'Bendahara Utama' : 'Bendahara Terkait'}</div>
                <div className="h-20 flex items-center mt-1">
                  {profile.treasurer_signature_url && (
                    <img src={profile.treasurer_signature_url} alt="TTD Bendahara" className="h-14 object-contain" />
                  )}
                </div>
                <div className="font-bold underline">
                  {user.role === 'super_admin' ? profile.treasurer_name : user.name}
                </div>
                <div className="text-slate-600">
                  NIP/NIY. {(user.role === 'super_admin' ? profile.treasurer_nip : user.nip_niy) || '-'}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Student Card Modal */}
      {(studentCard || loadingCard) && profile && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-4xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            {loadingCard || !studentCard ? (
              <div className="py-16 text-center text-sm text-slate-500">Memuat kartu tagihan siswa...</div>
            ) : (
              <>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 pb-4">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900">
                      Kartu Tagihan Siswa · {studentCard.student.full_name}
                    </h3>
                    <div className="text-xs text-slate-600 mt-0.5">
                      NISN: <span className="font-mono">{studentCard.student.nisn}</span> ·{' '}
                      {studentCard.student.campus_name} · {studentCard.student.class_name} (
                      {studentCard.student.major_code})
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      onClick={() => exportStudentCardToPdf(studentCard, profile, user)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-red-700 hover:bg-red-800 rounded-lg cursor-pointer"
                    >
                      Unduh Kartu PDF
                    </button>
                    <button
                      onClick={() => exportStudentCardToExcel(studentCard, profile, user)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg cursor-pointer"
                    >
                      Unduh Excel
                    </button>
                    <button
                      onClick={() => exportStudentCardToDocx(studentCard, profile, user)}
                      className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg cursor-pointer"
                    >
                      Unduh Word
                    </button>
                    <button
                      onClick={() => setStudentCard(null)}
                      className="p-1.5 text-slate-500 hover:text-slate-900 cursor-pointer"
                    >
                      <X className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3.5 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-800">
                        Download Massal Kelas {studentCard.student.class_name}
                      </div>
                      <div className="text-[11px] text-slate-600">
                        Unduh 1 file berisi seluruh siswa kelas {studentCard.student.class_name} (1 siswa 1 halaman lengkap dengan Kop Sekolah & TTD Kepsek/Bendahara).
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={bulkExporting}
                        onClick={() => handleBulkClassExport('pdf', studentCard.student.class_id)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        1 Kelas PDF
                      </button>
                      <button
                        type="button"
                        disabled={bulkExporting}
                        onClick={() => handleBulkClassExport('xlsx', studentCard.student.class_id)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-emerald-700 bg-white border border-emerald-200 hover:bg-emerald-50 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        1 Kelas Excel
                      </button>
                      <button
                        type="button"
                        disabled={bulkExporting}
                        onClick={() => handleBulkClassExport('docx', studentCard.student.class_id)}
                        className="px-2.5 py-1.5 text-xs font-semibold text-blue-700 bg-white border border-blue-200 hover:bg-blue-50 disabled:opacity-50 rounded-lg whitespace-nowrap cursor-pointer"
                      >
                        1 Kelas Word
                      </button>
                    </div>
                  </div>

                  {bulkFeedback && (
                    <div
                      className={`p-2.5 rounded-lg border text-xs ${
                        bulkFeedback.type === 'ok'
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-red-50 border-red-200 text-red-700'
                      }`}
                    >
                      {bulkFeedback.text}
                    </div>
                  )}
                </div>

                <div>
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                    Rincian Seluruh Tagihan
                  </h4>
                  <div className="border border-slate-200 rounded-lg overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-2 px-3">No Tagihan</th>
                          <th className="py-2 px-3">Pos</th>
                          <th className="py-2 px-3">Uraian</th>
                          <th className="py-2 px-3 text-right">Tagihan</th>
                          <th className="py-2 px-3 text-right">Beasiswa</th>
                          <th className="py-2 px-3 text-right">Bersih</th>
                          <th className="py-2 px-3 text-right">Terbayar</th>
                          <th className="py-2 px-3 text-right">Sisa</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {studentCard.invoices.map((inv) => (
                          <tr key={inv.id}>
                            <td className="py-2 px-3 font-mono">{inv.invoice_number}</td>
                            <td className="py-2 px-3">{categoryLabel(inv.category)}</td>
                            <td className="py-2 px-3">{inv.title}</td>
                            <td className="py-2 px-3 text-right font-mono">{formatRupiah(inv.gross_amount)}</td>
                            <td className="py-2 px-3 text-right font-mono text-emerald-700">
                              -{formatRupiah(inv.discount_amount)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-semibold">
                              {formatRupiah(inv.net_amount)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-emerald-700">
                              {formatRupiah(inv.paid_amount)}
                            </td>
                            <td className="py-2 px-3 text-right font-mono font-semibold text-amber-700">
                              {formatRupiah(Math.max(0, inv.net_amount - inv.paid_amount))}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div>
                  <h4 className="text-xs font-bold text-slate-700 uppercase tracking-wider mb-2">
                    Riwayat Kwitansi Pembayaran
                  </h4>
                  <div className="border border-slate-200 rounded-lg overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="py-2 px-3">No Kwitansi</th>
                          <th className="py-2 px-3">Tanggal</th>
                          <th className="py-2 px-3">Tagihan</th>
                          <th className="py-2 px-3">Metode</th>
                          <th className="py-2 px-3 text-right">Nominal</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {studentCard.payments.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-4 text-center text-slate-500">
                              Belum ada pembayaran tercatat.
                            </td>
                          </tr>
                        ) : (
                          studentCard.payments.map((p) => (
                            <tr key={p.id}>
                              <td className="py-2 px-3 font-mono">{p.receipt_number}</td>
                              <td className="py-2 px-3">{formatIndonesianDate(p.payment_date)}</td>
                              <td className="py-2 px-3">{p.invoice_title}</td>
                              <td className="py-2 px-3">{p.payment_method}</td>
                              <td className="py-2 px-3 text-right font-mono font-semibold text-emerald-700">
                                {formatRupiah(p.amount)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
