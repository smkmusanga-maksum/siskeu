import React, { useRef, useState } from 'react';
import { AlertTriangle, Download, FileSpreadsheet, PlusCircle, RefreshCw, ShieldAlert, Trash2, Upload, X } from 'lucide-react';
import { ApiError, downloadAuthenticatedFile, getAuthToken } from '../lib/api';
import type { AuthUser } from '../types';

type ImportMode = 'insert' | 'update' | 'replace';

interface BackupFilePayload {
  filename: string;
  mimeType: string;
  base64: string;
}

interface ImportResponsePayload {
  error?: string;
  validationErrors?: Array<{ row: number; nisn: string; message: string }>;
  mode?: ImportMode;
  inserted?: number;
  updated?: number;
  skipped?: number;
  insertedCount?: number;
  updatedCount?: number;
  skippedCount?: number;
  deletedCount?: number;
  backupFile?: BackupFilePayload | null;
}

const IMPORT_MODE_OPTIONS: Array<{
  value: ImportMode;
  title: string;
  description: string;
}> = [
  {
    value: 'insert',
    title: 'Tambah Data Baru',
    description: 'Hanya menambahkan baris data yang belum ada. Data lama tetap utuh (baris ganda dilewati).',
  },
  {
    value: 'update',
    title: 'Update Data',
    description: 'Memperbarui data yang sudah ada berdasarkan kunci (NISN / Tagihan) dan menambahkan data baru.',
  },
  {
    value: 'replace',
    title: 'Timpa Data (Hapus Lama & Backup Otomatis)',
    description:
      'Menghapus data lama sesuai cakupan, otomatis mengunduh file Excel backup data lama, lalu menggantinya dengan data baru.',
  },
];

function triggerBackupDownload(backup: BackupFilePayload): void {
  const binary = atob(backup.base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const blob = new Blob([bytes], { type: backup.mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = backup.filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

const ModeIcon: React.FC<{ mode: ImportMode; active: boolean }> = ({ mode, active }) => {
  if (mode === 'insert') {
    return <PlusCircle className={`w-4 h-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`} />;
  }
  if (mode === 'update') {
    return <RefreshCw className={`w-4 h-4 shrink-0 ${active ? 'text-teal-700' : 'text-slate-400'}`} />;
  }
  return <Trash2 className={`w-4 h-4 shrink-0 ${active ? 'text-rose-700' : 'text-slate-400'}`} />;
};

export const ExcelImportView: React.FC<{ user: AuthUser }> = ({ user }) => {
  const canImportMaster =
    user.role === 'super_admin' || user.permissions.includes('master_data') || user.permissions.includes('import_excel');

  const [studentFile, setStudentFile] = useState<File | null>(null);
  const [invoiceFile, setInvoiceFile] = useState<File | null>(null);
  const [studentMode, setStudentMode] = useState<ImportMode>('insert');
  const [invoiceMode, setInvoiceMode] = useState<ImportMode>('insert');
  const [confirmReplaceKind, setConfirmReplaceKind] = useState<'students' | 'invoices' | null>(null);
  const [busy, setBusy] = useState<'students' | 'invoices' | null>(null);

  const studentInputRef = useRef<HTMLInputElement | null>(null);
  const invoiceInputRef = useRef<HTMLInputElement | null>(null);

  const [result, setResult] = useState<{
    type: 'ok' | 'err';
    message: string;
    backupFile?: BackupFilePayload | null;
    validationErrors?: Array<{ row: number; nisn: string; message: string }>;
  } | null>(null);

  const executeUpload = async (kind: 'students' | 'invoices', mode: ImportMode, confirmReplace = false) => {
    const file = kind === 'students' ? studentFile : invoiceFile;
    if (!file) return;

    setBusy(kind);
    setResult(null);

    try {
      const formData = new FormData();
      formData.append('mode', mode);
      if (mode === 'replace' && confirmReplace) {
        formData.append('confirm_replace', 'true');
      }
      formData.append('file', file);

      const token = getAuthToken();
      const res = await fetch(`/api/excel/import/${kind}`, {
        method: 'POST',
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        body: formData,
      });

      const data = (await res.json()) as ImportResponsePayload;

      if (!res.ok) {
        throw new ApiError(data.error || 'Import gagal.', res.status, data.validationErrors);
      }

      if (data.backupFile) {
        triggerBackupDownload(data.backupFile);
      }

      if (kind === 'students') {
        const ins = data.inserted ?? 0;
        const upd = data.updated ?? 0;
        const skip = data.skipped ?? 0;
        const del = data.deletedCount ?? 0;

        let msg = `Import Master Siswa berhasil: ${ins} siswa baru ditambahkan, ${upd} diperbarui.`;
        if (mode === 'insert') {
          msg = `Import Master Siswa (Tambah Data) berhasil: ${ins} siswa baru ditambahkan, ${skip} NISN sudah ada dilewati.`;
        } else if (mode === 'replace') {
          msg =
            del > 0
              ? `Timpa Data Siswa berhasil: ${del} data siswa lama dibackup (.xlsx) & dihapus, diganti ${ins} siswa baru.`
              : `Timpa Data Siswa berhasil: tidak ada data lama terhapus, ${ins} siswa baru ditambahkan.`;
        }

        setResult({ type: 'ok', message: msg, backupFile: data.backupFile || null });
        setStudentFile(null);
        if (studentInputRef.current) studentInputRef.current.value = '';
      } else {
        const ins = data.insertedCount ?? 0;
        const upd = data.updatedCount ?? 0;
        const skip = data.skippedCount ?? 0;
        const del = data.deletedCount ?? 0;

        let msg = `Import Tagihan Massal berhasil: ${ins} tagihan baru diterbitkan.`;
        if (mode === 'insert') {
          msg = `Import Tagihan (Tambah Data) berhasil: ${ins} tagihan baru diterbitkan, ${skip} duplikat dilewati.`;
        } else if (mode === 'update') {
          msg = `Import Tagihan (Update Data) berhasil: ${upd} tagihan diperbarui, ${ins} tagihan baru diterbitkan.`;
        } else if (mode === 'replace') {
          msg =
            del > 0
              ? `Timpa Data Tagihan berhasil: ${del} tagihan lama dibackup (.xlsx) & dihapus, diganti ${ins} tagihan baru.`
              : `Timpa Data Tagihan berhasil: tidak ada tagihan lama di cakupan tersebut, ${ins} tagihan baru diterbitkan.`;
        }

        setResult({ type: 'ok', message: msg, backupFile: data.backupFile || null });
        setInvoiceFile(null);
        if (invoiceInputRef.current) invoiceInputRef.current.value = '';
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setResult({
          type: 'err',
          message: err.message,
          validationErrors: err.validationErrors,
        });
      } else {
        setResult({ type: 'err', message: 'Terjadi kesalahan saat mengunggah file Excel.' });
      }
    } finally {
      setBusy(null);
      setConfirmReplaceKind(null);
    }
  };

  const handleUploadClick = (kind: 'students' | 'invoices') => {
    const mode = kind === 'students' ? studentMode : invoiceMode;
    if (mode === 'replace') {
      setConfirmReplaceKind(kind);
      return;
    }
    void executeUpload(kind, mode, false);
  };

  const renderModeSelector = (
    name: string,
    selectedMode: ImportMode,
    onChange: (mode: ImportMode) => void,
    disabled?: boolean
  ) => (
    <div className="space-y-2">
      <div className="text-xs font-semibold text-slate-700">Pilih Mode Upload Data</div>
      <div className="space-y-2">
        {IMPORT_MODE_OPTIONS.map((opt) => {
          const active = selectedMode === opt.value;
          const isReplace = opt.value === 'replace';
          const borderClass = active
            ? isReplace
              ? 'border-rose-300 bg-rose-50/70'
              : 'border-teal-600 bg-teal-50/60'
            : 'border-slate-200 bg-slate-50/40 hover:border-slate-300';

          return (
            <label
              key={opt.value}
              className={`flex items-start gap-2.5 p-2.5 rounded-lg border transition-colors ${borderClass} ${
                disabled ? 'opacity-60 cursor-not-allowed' : 'cursor-pointer'
              }`}
            >
              <input
                type="radio"
                name={name}
                value={opt.value}
                checked={active}
                disabled={disabled}
                onChange={() => onChange(opt.value)}
                className="mt-0.5 accent-teal-700"
              />
              <ModeIcon mode={opt.value} active={active} />
              <div className="min-w-0">
                <div className={`text-xs font-semibold ${active && isReplace ? 'text-rose-900' : 'text-slate-900'}`}>
                  {opt.title}
                </div>
                <div className="text-[11px] text-slate-600 leading-relaxed mt-0.5">{opt.description}</div>
              </div>
            </label>
          );
        })}
      </div>

      {selectedMode === 'replace' && (
        <div className="flex items-start gap-2 p-2.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-[11px] leading-relaxed">
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <span>
            Mode <strong>Timpa Data</strong> akan menghapus data lama (termasuk tagihan/pembayaran terkait dalam cakupan
            yang ditimpa) setelah file backup <code className="font-mono">.xlsx</code> otomatis terunduh.
          </span>
        </div>
      )}
    </div>
  );

  const pendingFileName =
    confirmReplaceKind === 'students' ? studentFile?.name : confirmReplaceKind === 'invoices' ? invoiceFile?.name : '';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-2xl font-bold text-slate-900">Import Data Massal (Excel Template)</h2>
        <p className="text-sm text-slate-600 mt-1">
          Unduh template Excel resmi, pilih mode impor (Tambah, Update, atau Timpa dengan Backup Otomatis), lalu unggah file.
        </p>
      </div>

      {result && (
        <div
          className={`p-4 rounded-xl border ${
            result.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-red-50 border-red-200 text-red-900'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-semibold">{result.message}</div>
            {result.type === 'ok' && result.backupFile && (
              <button
                type="button"
                onClick={() => triggerBackupDownload(result.backupFile!)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-white hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Unduh Ulang Backup ({result.backupFile.filename})
              </button>
            )}
          </div>
          {result.validationErrors && result.validationErrors.length > 0 && (
            <div className="mt-3 bg-white border border-red-200 rounded-lg overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-red-50 text-red-800 border-b border-red-200">
                  <tr>
                    <th className="py-2 px-3">Baris Excel</th>
                    <th className="py-2 px-3">NISN</th>
                    <th className="py-2 px-3">Detail Kesalahan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-red-100 text-slate-800">
                  {result.validationErrors.map((e, i) => (
                    <tr key={i}>
                      <td className="py-2 px-3 font-mono font-semibold">Baris {e.row}</td>
                      <td className="py-2 px-3 font-mono">{e.nisn}</td>
                      <td className="py-2 px-3">{e.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Card 1: Master Siswa, Kelas, Jurusan, Kampus */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className="w-5 h-5 text-teal-700" />
              <h3 className="text-base font-bold text-slate-900">
                1. Master Data Siswa, Kelas, Jurusan & Kampus
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Mengimpor data siswa beserta pemetaan lokasi kampus (<code className="font-mono">Kampus 1</code> /{' '}
              <code className="font-mono">Kampus 2</code>), jurusan, kelas, dan tahun ajaran. Jurusan atau kelas yang
              belum ada otomatis dibuatkan.
            </p>
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedFile('/api/excel/template/students', 'Template_Master_Data_Siswa.xlsx')
              }
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Download Template Excel Siswa
            </button>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-4">
            {renderModeSelector('student_import_mode', studentMode, setStudentMode, !canImportMaster)}

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Upload File Excel Master Siswa (.xlsx)
              </label>
              <input
                ref={studentInputRef}
                type="file"
                accept=".xlsx,.xls"
                disabled={!canImportMaster}
                onChange={(e) => setStudentFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200"
              />
            </div>

            <button
              type="button"
              disabled={!studentFile || busy === 'students' || !canImportMaster}
              onClick={() => handleUploadClick('students')}
              className={`w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-white text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap ${
                studentMode === 'replace' ? 'bg-rose-700 hover:bg-rose-800' : 'bg-slate-900 hover:bg-slate-800'
              }`}
            >
              <Upload className="w-4 h-4" />
              {busy === 'students'
                ? 'Memvalidasi & Memproses...'
                : studentMode === 'replace'
                  ? 'Backup Otomatis & Timpa Data Siswa'
                  : studentMode === 'update'
                    ? 'Upload & Update Data Siswa'
                    : 'Upload & Tambah Data Siswa Baru'}
            </button>
          </div>
        </div>

        {/* Card 2: Generate Tagihan Massal */}
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between space-y-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2.5">
              <FileSpreadsheet className="w-5 h-5 text-teal-700" />
              <h3 className="text-base font-bold text-slate-900">
                2. Generate Tagihan Massal per Angkatan / Kelas
              </h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Unggah daftar tagihan (<code className="font-mono">SPP</code>,{' '}
              <code className="font-mono">PENGEMBANGAN</code>, atau <code className="font-mono">PPDB_SERAGAM</code>)
              berdasarkan NISN. Sistem memblokir impor jika terdapat siswa di luar hak akses kampus/modul Anda.
            </p>
            <button
              type="button"
              onClick={() =>
                downloadAuthenticatedFile('/api/excel/template/invoices', 'Template_Tagihan_Massal.xlsx')
              }
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Download className="w-4 h-4" />
              Download Template Excel Tagihan
            </button>
          </div>

          <div className="pt-4 border-t border-slate-100 space-y-4">
            {renderModeSelector('invoice_import_mode', invoiceMode, setInvoiceMode)}

            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700">
                Upload File Excel Tagihan Massal (.xlsx)
              </label>
              <input
                ref={invoiceInputRef}
                type="file"
                accept=".xlsx,.xls"
                onChange={(e) => setInvoiceFile(e.target.files?.[0] || null)}
                className="block w-full text-xs text-slate-600 file:mr-3 file:py-2 file:px-3.5 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-slate-100 file:text-slate-700 hover:file:bg-slate-200"
              />
            </div>

            <button
              type="button"
              disabled={!invoiceFile || busy === 'invoices'}
              onClick={() => handleUploadClick('invoices')}
              className={`w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 text-white text-xs font-semibold rounded-lg disabled:opacity-50 cursor-pointer whitespace-nowrap ${
                invoiceMode === 'replace' ? 'bg-rose-700 hover:bg-rose-800' : 'bg-teal-700 hover:bg-teal-800'
              }`}
            >
              <Upload className="w-4 h-4" />
              {busy === 'invoices'
                ? 'Memvalidasi & Memproses...'
                : invoiceMode === 'replace'
                  ? 'Backup Otomatis & Timpa Tagihan'
                  : invoiceMode === 'update'
                    ? 'Upload & Update Tagihan Massal'
                    : 'Upload & Tambah Tagihan Baru'}
            </button>
          </div>
        </div>
      </div>

      {/* Modal Konfirmasi Timpa Data */}
      {confirmReplaceKind && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-[1px] flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 shadow-xl space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-rose-700">
                <ShieldAlert className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-bold text-slate-900">Konfirmasi Timpa Data & Backup Otomatis</h3>
              </div>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setConfirmReplaceKind(null)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
                aria-label="Tutup"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-xs text-slate-700 leading-relaxed space-y-2">
              <p>
                Anda memilih mode <strong>Timpa Data</strong> menggunakan file{' '}
                <span className="font-mono font-semibold text-slate-900">{pendingFileName}</span>.
              </p>
              <p className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-900">
                {confirmReplaceKind === 'students'
                  ? user.role !== 'super_admin' && user.campus_scope !== null
                    ? `Seluruh data siswa Kampus ${user.campus_scope} (beserta tagihan, riwayat pembayaran, dan data PPDB terkait) akan dibackup ke file Excel (.xlsx) dan otomatis terunduh, lalu dihapus dan diganti dengan isi file baru.`
                    : 'Seluruh data siswa lama (beserta tagihan, riwayat pembayaran, dan data PPDB terkait) akan dibackup ke file Excel (.xlsx) dan otomatis terunduh, lalu dihapus dan diganti dengan isi file baru.'
                  : 'Seluruh tagihan lama (beserta riwayat pembayaran terkait) pada kategori dan lokasi kampus yang terdapat di dalam file baru akan dibackup ke file Excel (.xlsx) dan otomatis terunduh, lalu dihapus dan diganti dengan data baru.'}
              </p>
              <p className="text-slate-500">
                Jika file baru memiliki kesalahan validasi, data lama tidak akan disentuh sama sekali.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => setConfirmReplaceKind(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busy !== null}
                onClick={() => void executeUpload(confirmReplaceKind, 'replace', true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg disabled:opacity-60 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                {busy !== null ? 'Memproses Backup & Timpa...' : 'Ya, Backup & Timpa Data'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
