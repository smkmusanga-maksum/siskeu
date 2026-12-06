import type { AuthUser, PermissionKey, ReportScope, UserRole } from '../types';

export function formatRupiah(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(safe);
}

export const MONTHS_ID = [
  { value: 1, label: 'Januari' },
  { value: 2, label: 'Februari' },
  { value: 3, label: 'Maret' },
  { value: 4, label: 'April' },
  { value: 5, label: 'Mei' },
  { value: 6, label: 'Juni' },
  { value: 7, label: 'Juli' },
  { value: 8, label: 'Agustus' },
  { value: 9, label: 'September' },
  { value: 10, label: 'Oktober' },
  { value: 11, label: 'November' },
  { value: 12, label: 'Desember' },
];

export function formatIndonesianDate(dateStr?: string): string {
  if (!dateStr) {
    return new Date().toLocaleDateString('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }
  const isoDateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const d = isoDateMatch
    ? new Date(Number(isoDateMatch[1]), Number(isoDateMatch[2]) - 1, Number(isoDateMatch[3]))
    : new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr || '-';
  return d.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

export const ROLE_DISPLAY: Record<UserRole, string> = {
  super_admin: 'Super Admin',
  bendahara_ppdb: 'Bendahara 1 · PPDB',
  bendahara_spp_1: 'Bendahara 2 · SPP Kampus 1',
  bendahara_spp_2: 'Bendahara 3 · SPP Kampus 2',
  bendahara_pengembangan: 'Bendahara 4 · Pengembangan',
};

export const PERMISSION_DISPLAY: Record<PermissionKey, { label: string; description: string }> = {
  ppdb: {
    label: 'Modul PPDB & Seragam',
    description: 'Pesanan seragam, beasiswa PPDB, dan tagihan PPDB',
  },
  spp_kampus_1: {
    label: 'SPP Kampus 1',
    description: 'Tagihan & pembayaran SPP khusus siswa Kampus 1',
  },
  spp_kampus_2: {
    label: 'SPP Kampus 2',
    description: 'Tagihan & pembayaran SPP khusus siswa Kampus 2',
  },
  pengembangan: {
    label: 'Dana Pengembangan (Fleksibel)',
    description: 'Dapat didelegasikan ke bendahara manapun oleh Admin',
  },
  laporan: {
    label: 'Laporan Terpadu (Semua Pos)',
    description: 'Khusus Admin & bendahara yang diberi izin untuk melihat gabungan seluruh modul keuangan',
  },
  import_excel: {
    label: 'Import Excel Massal',
    description: 'Unggah data master siswa & tagihan massal',
  },
  master_data: {
    label: 'Master Data & Profil Sekolah',
    description: 'CRUD siswa, kelas, jurusan, tahun ajaran, kop surat',
  },
  user_management: {
    label: 'Manajemen User & RBAC',
    description: 'Kelola akun pengguna, hak akses dinamis, log aktivitas',
  },
};

export function statusLabel(status: string): string {
  switch (status) {
    case 'PAID':
      return 'Lunas';
    case 'PARTIAL':
      return 'Sebagian';
    case 'UNPAID':
      return 'Belum Lunas';
    case 'NO_BILL':
      return 'Belum Ada Tagihan';
    default:
      return status;
  }
}

export function categoryLabel(category: string): string {
  switch (category) {
    case 'PPDB_SERAGAM':
      return 'PPDB & Seragam';
    case 'SPP':
      return 'SPP Bulanan';
    case 'PENGEMBANGAN':
      return 'Dana Pengembangan';
    default:
      return category;
  }
}

export function deriveReportScope(user: AuthUser): ReportScope {
  const isIntegrated = user.role === 'super_admin' || user.permissions.includes('laporan');
  const canPpdb = isIntegrated || user.permissions.includes('ppdb');
  const canPengembangan = isIntegrated || user.permissions.includes('pengembangan');
  const canSpp1 =
    isIntegrated ||
    (user.permissions.includes('spp_kampus_1') && (user.campus_scope === null || user.campus_scope === 1));
  const canSpp2 =
    isIntegrated ||
    (user.permissions.includes('spp_kampus_2') && (user.campus_scope === null || user.campus_scope === 2));

  const hasCampusGlobal = isIntegrated || canPpdb || canPengembangan || (canSpp1 && canSpp2);
  let forcedCampusId: number | null = null;
  if (!hasCampusGlobal) {
    if (canSpp1 && !canSpp2) forcedCampusId = 1;
    else if (canSpp2 && !canSpp1) forcedCampusId = 2;
    else if (user.campus_scope !== null) forcedCampusId = user.campus_scope;
  }

  return {
    isIntegrated,
    canPpdb,
    canSpp: canSpp1 || canSpp2,
    canSpp1,
    canSpp2,
    canPengembangan,
    forcedCampusId,
  };
}

export function getReportMeta(scope: ReportScope): {
  pageTitle: string;
  pageSubtitle: string;
  docTitle: string;
} {
  if (scope.isIntegrated) {
    return {
      pageTitle: 'Laporan Bulanan & Rekapitulasi Terpadu',
      pageSubtitle: 'Integrasi real-time PPDB/Seragam, Beasiswa, SPP Kampus 1 & 2, serta Pengembangan per NISN siswa.',
      docTitle: 'LAPORAN REKAPITULASI TAGIHAN & KEUANGAN SISWA TERPADU',
    };
  }

  const parts: string[] = [];
  if (scope.canPpdb) parts.push('PPDB & Seragam');
  if (scope.canSpp1 && scope.canSpp2) parts.push('SPP Kampus 1 & 2');
  else if (scope.canSpp1) parts.push('SPP Kampus 1');
  else if (scope.canSpp2) parts.push('SPP Kampus 2');
  if (scope.canPengembangan) parts.push('Dana Pengembangan');

  const label = parts.length > 0 ? parts.join(' + ') : 'Modul Tugas';
  return {
    pageTitle: `Laporan Tugas · ${label}`,
    pageSubtitle: 'Menampilkan dan mengekspor laporan keuangan khusus sesuai hak akses modul tugas Anda.',
    docTitle: `LAPORAN KEUANGAN ${label.toUpperCase()}`,
  };
}

export const EXPENSE_CATEGORIES = [
  'Pengadaan Seragam & Atribut',
  'Operasional & ATK',
  'Sarana Prasarana & Gedung',
  'Kegiatan Siswa & Ekstrakurikuler',
  'Beasiswa & Bantuan Siswa',
  'Utilitas (Listrik, Air, Internet)',
  'Honor & Konsumsi Rapat',
  'Lain-lain',
];

export function expenseModuleLabel(moduleKey: string): string {
  switch (moduleKey) {
    case 'PPDB':
      return 'Pos PPDB & Seragam';
    case 'SPP_KAMPUS_1':
      return 'Pos SPP Kampus 1';
    case 'SPP_KAMPUS_2':
      return 'Pos SPP Kampus 2';
    case 'PENGEMBANGAN':
      return 'Pos Dana Pengembangan';
    case 'UMUM':
      return 'Pos Umum / Lainnya';
    default:
      return moduleKey;
  }
}

export function paymentMethodLabel(method: string): string {
  switch (method) {
    case 'TUNAI':
      return 'Tunai';
    case 'TRANSFER_BANK':
      return 'Transfer Bank';
    case 'QRIS':
      return 'QRIS';
    case 'VA':
      return 'Virtual Account';
    default:
      return method;
  }
}

const TERBILANG_WORDS = [
  '',
  'Satu',
  'Dua',
  'Tiga',
  'Empat',
  'Lima',
  'Enam',
  'Tujuh',
  'Delapan',
  'Sembilan',
  'Sepuluh',
  'Sebelas',
];

function terbilangNumber(n: number): string {
  const val = Math.floor(Math.abs(n));
  if (val < 12) return TERBILANG_WORDS[val];
  if (val < 20) return `${terbilangNumber(val - 10)} Belas`;
  if (val < 100) return `${terbilangNumber(Math.floor(val / 10))} Puluh ${terbilangNumber(val % 10)}`.trim();
  if (val < 200) return `Seratus ${terbilangNumber(val - 100)}`.trim();
  if (val < 1000) return `${terbilangNumber(Math.floor(val / 100))} Ratus ${terbilangNumber(val % 100)}`.trim();
  if (val < 2000) return `Seribu ${terbilangNumber(val - 1000)}`.trim();
  if (val < 1_000_000) return `${terbilangNumber(Math.floor(val / 1000))} Ribu ${terbilangNumber(val % 1000)}`.trim();
  if (val < 1_000_000_000) {
    return `${terbilangNumber(Math.floor(val / 1_000_000))} Juta ${terbilangNumber(val % 1_000_000)}`.trim();
  }
  if (val < 1_000_000_000_000) {
    return `${terbilangNumber(Math.floor(val / 1_000_000_000))} Miliar ${terbilangNumber(val % 1_000_000_000)}`.trim();
  }
  return `${terbilangNumber(Math.floor(val / 1_000_000_000_000))} Triliun ${terbilangNumber(val % 1_000_000_000_000)}`.trim();
}

export function terbilangRupiah(amount: number): string {
  const safe = Math.round(Math.abs(Number(amount) || 0));
  if (safe === 0) return 'Nol Rupiah';
  return `${terbilangNumber(safe).replace(/\s+/g, ' ').trim()} Rupiah`;
}

