import { Router } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { db } from '../db.ts';
import { checkInvoiceAccess, logActivity, requireAnyPermission, requireAuth, type AuthedRequest } from '../auth.ts';
import type { InvoiceCategory } from '../types.ts';

export const excelRouter = Router();
excelRouter.use(requireAuth);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

type ImportMode = 'insert' | 'update' | 'replace';

interface BackupFilePayload {
  filename: string;
  mimeType: string;
  base64: string;
}

function parseImportMode(raw: unknown): ImportMode | null {
  const value = String(raw || 'update').trim().toLowerCase();
  if (value === 'insert' || value === 'update' || value === 'replace') return value;
  return null;
}

function formatBackupTimestamp(): string {
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(
    now.getMinutes()
  )}${pad(now.getSeconds())}`;
}

function buildBackupFilePayload(
  filenamePrefix: string,
  sheets: Array<{ name: string; rows: Array<Record<string, unknown>> }>
): BackupFilePayload | null {
  const nonEmptySheets = sheets.filter((s) => s.rows.length > 0);
  if (nonEmptySheets.length === 0) return null;

  const wb = XLSX.utils.book_new();
  for (const sheet of nonEmptySheets) {
    const ws = XLSX.utils.json_to_sheet(sheet.rows);
    const headers = Object.keys(sheet.rows[0] || {});
    ws['!cols'] = headers.map((h) => {
      const maxLen = sheet.rows.reduce((max, row) => {
        const len = String(row[h] ?? '').length;
        return len > max ? len : max;
      }, h.length);
      return { wch: Math.min(Math.max(maxLen + 3, 12), 45) };
    });
    XLSX.utils.book_append_sheet(wb, ws, sheet.name.slice(0, 31));
  }

  const base64 = XLSX.write(wb, { type: 'base64', bookType: 'xlsx' }) as string;
  return {
    filename: `${filenamePrefix}_${formatBackupTimestamp()}.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    base64,
  };
}

function parseCampusNumber(raw: unknown): number | null {
  const s = String(raw || '').trim().toUpperCase();
  if (s === '1' || s === 'K1' || s.includes('KAMPUS 1')) return 1;
  if (s === '2' || s === 'K2' || s.includes('KAMPUS 2')) return 2;
  return null;
}

// --- 1. Template Master Data Siswa ---
excelRouter.get('/template/students', requireAnyPermission('import_excel', 'master_data'), (_req, res) => {
  const sampleRows = [
    {
      NISN: '0099112201',
      Nama_Lengkap: 'Ahmad Rizki Fauzi',
      Jenis_Kelamin: 'L',
      Kampus: 'Kampus 1',
      Kode_Jurusan: 'TKJ',
      Nama_Jurusan: 'Teknik Komputer & Jaringan',
      Tingkat: 'X',
      Nama_Kelas: 'X TKJ 1',
      Tahun_Ajaran: '2026/2027',
      Status_Siswa: 'AKTIF',
      Nama_Wali: 'Bapak Fauzi',
      No_HP_Wali: '081234567890',
    },
    {
      NISN: '0099112202',
      Nama_Lengkap: 'Siti Aisyah Putri',
      Jenis_Kelamin: 'P',
      Kampus: 'Kampus 2',
      Kode_Jurusan: 'TKR',
      Nama_Jurusan: 'Teknik Kendaraan Ringan',
      Tingkat: 'X',
      Nama_Kelas: 'X TKR 1',
      Tahun_Ajaran: '2026/2027',
      Status_Siswa: 'PPDB',
      Nama_Wali: 'Ibu Aminah',
      No_HP_Wali: '081298765432',
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 15 },
    { wch: 26 },
    { wch: 14 },
    { wch: 12 },
    { wch: 14 },
    { wch: 30 },
    { wch: 10 },
    { wch: 14 },
    { wch: 14 },
    { wch: 14 },
    { wch: 20 },
    { wch: 16 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Siswa');

  const panduan = [
    { Kolom: 'NISN', Aturan: 'Wajib diisi, unik (10 digit/kode siswa)' },
    { Kolom: 'Nama_Lengkap', Aturan: 'Wajib diisi' },
    { Kolom: 'Jenis_Kelamin', Aturan: 'Isi L atau P' },
    { Kolom: 'Kampus', Aturan: 'Isi Kampus 1 / 1 / K1 atau Kampus 2 / 2 / K2' },
    { Kolom: 'Kode_Jurusan', Aturan: 'Contoh: TSM, TKR, TKJ (otomatis dibuat jika belum ada)' },
    { Kolom: 'Nama_Jurusan', Aturan: 'Nama lengkap jurusan' },
    { Kolom: 'Tingkat', Aturan: 'X, XI, atau XII' },
    { Kolom: 'Nama_Kelas', Aturan: 'Contoh: X TKJ 1 (otomatis dibuat jika belum ada)' },
    { Kolom: 'Tahun_Ajaran', Aturan: 'Contoh: 2026/2027' },
    { Kolom: 'Status_Siswa', Aturan: 'PPDB, AKTIF, atau LULUS' },
  ];
  const wsInfo = XLSX.utils.json_to_sheet(panduan);
  wsInfo['!cols'] = [{ wch: 18 }, { wch: 55 }];
  XLSX.utils.book_append_sheet(wb, wsInfo, 'Panduan_Pengisian');

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', 'attachment; filename="Template_Master_Data_Siswa.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

// --- 2. Import Master Data Siswa ---
excelRouter.post(
  '/import/students',
  requireAnyPermission('import_excel', 'master_data'),
  upload.single('file'),
  (req: AuthedRequest, res) => {
    const mode = parseImportMode(req.body?.mode);
    if (!mode) {
      res.status(400).json({ error: 'Mode impor tidak valid (pilih insert, update, atau replace).' });
      return;
    }

    if (mode === 'replace' && String(req.body?.confirm_replace || '') !== 'true') {
      res.status(400).json({
        error: 'Konfirmasi penimpaan data wajib disetujui sebelum menghapus data siswa lama.',
      });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'File Excel (.xlsx) wajib diunggah.' });
      return;
    }

    let rows: Array<Record<string, unknown>> = [];
    try {
      const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        res.status(400).json({ error: 'Workbook Excel kosong.' });
        return;
      }
      rows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' });
    } catch {
      res.status(400).json({ error: 'File tidak dapat dibaca sebagai format Excel (.xlsx / .xls) yang valid.' });
      return;
    }

    if (rows.length === 0) {
      res.status(400).json({ error: 'Sheet Excel tidak memiliki baris data siswa.' });
      return;
    }

    const requiredHeaders = ['NISN', 'Nama_Lengkap', 'Kampus', 'Kode_Jurusan', 'Nama_Kelas'];
    const actualHeaders = Object.keys(rows[0] || {});
    const missingHeaders = requiredHeaders.filter((h) => !actualHeaders.includes(h));
    if (missingHeaders.length > 0) {
      res.status(400).json({
        error: `Format template tidak sesuai. Kolom wajib tidak ditemukan: ${missingHeaders.join(', ')}`,
      });
      return;
    }

    const errors: Array<{ row: number; nisn: string; message: string }> = [];
    const preparedRows: Array<{
      nisn: string;
      full_name: string;
      gender: 'L' | 'P';
      campus_id: number;
      major_code: string;
      major_name: string;
      grade_level: string;
      class_name: string;
      academic_year: string;
      enrollment_status: 'PPDB' | 'AKTIF' | 'LULUS';
      parent_name: string;
      parent_phone: string;
    }> = [];

    const seenNisn = new Set<string>();
    const user = req.user!;

    rows.forEach((raw, idx) => {
      const rowNum = idx + 2;
      const nisn = String(raw.NISN ?? '').trim();
      const fullName = String(raw.Nama_Lengkap ?? '').trim();
      const campusId = parseCampusNumber(raw.Kampus);
      const majorCode = String(raw.Kode_Jurusan ?? '').trim().toUpperCase();
      const majorName = String(raw.Nama_Jurusan ?? majorCode).trim() || majorCode;
      const gradeLevel = String(raw.Tingkat ?? 'X').trim().toUpperCase() || 'X';
      const className = String(raw.Nama_Kelas ?? '').trim();
      const academicYear = String(raw.Tahun_Ajaran ?? '2026/2027').trim() || '2026/2027';
      const genderRaw = String(raw.Jenis_Kelamin ?? 'L').trim().toUpperCase();
      const gender: 'L' | 'P' = genderRaw === 'P' ? 'P' : 'L';
      const statusRaw = String(raw.Status_Siswa ?? 'AKTIF').trim().toUpperCase();
      const enrollmentStatus: 'PPDB' | 'AKTIF' | 'LULUS' =
        statusRaw === 'PPDB' ? 'PPDB' : statusRaw === 'LULUS' ? 'LULUS' : 'AKTIF';

      if (!nisn) {
        errors.push({ row: rowNum, nisn: '-', message: 'NISN wajib diisi.' });
        return;
      }
      if (seenNisn.has(nisn)) {
        errors.push({ row: rowNum, nisn, message: 'Duplikasi NISN di dalam file Excel.' });
        return;
      }
      seenNisn.add(nisn);

      if (!fullName) {
        errors.push({ row: rowNum, nisn, message: 'Nama_Lengkap wajib diisi.' });
        return;
      }
      if (!campusId) {
        errors.push({
          row: rowNum,
          nisn,
          message: `Nilai Kampus "${raw.Kampus}" tidak valid (harus Kampus 1 atau Kampus 2).`,
        });
        return;
      }
      if (user.role !== 'super_admin' && user.campus_scope !== null && user.campus_scope !== campusId) {
        errors.push({
          row: rowNum,
          nisn,
          message: `Akses ditolak: Anda hanya diperbolehkan mengimpor siswa Kampus ${user.campus_scope}.`,
        });
        return;
      }
      if (!majorCode || !className) {
        errors.push({ row: rowNum, nisn, message: 'Kode_Jurusan dan Nama_Kelas wajib diisi.' });
        return;
      }

      preparedRows.push({
        nisn,
        full_name: fullName,
        gender,
        campus_id: campusId,
        major_code: majorCode,
        major_name: majorName,
        grade_level: gradeLevel,
        class_name: className,
        academic_year: academicYear,
        enrollment_status: enrollmentStatus,
        parent_name: String(raw.Nama_Wali ?? '').trim(),
        parent_phone: String(raw.No_HP_Wali ?? '').trim(),
      });
    });

    if (errors.length > 0) {
      res.status(422).json({
        error: `Ditemukan ${errors.length} baris tidak valid. Perbaiki file Excel lalu unggah ulang.`,
        validationErrors: errors,
      });
      return;
    }

    const result = db.transaction(() => {
      let inserted = 0;
      let updated = 0;
      let skipped = 0;
      let deletedCount = 0;
      let backupFile: BackupFilePayload | null = null;

      if (mode === 'replace') {
        const scopedCampusId = user.role !== 'super_admin' && user.campus_scope !== null ? user.campus_scope : null;

        const studentBackupQuery = `
          SELECT
            s.id,
            s.nisn AS NISN,
            s.full_name AS Nama_Lengkap,
            s.gender AS Jenis_Kelamin,
            c.name AS Kampus,
            m.code AS Kode_Jurusan,
            m.name AS Nama_Jurusan,
            cl.grade_level AS Tingkat,
            cl.name AS Nama_Kelas,
            ay.name AS Tahun_Ajaran,
            s.enrollment_status AS Status_Siswa,
            s.parent_name AS Nama_Wali,
            s.parent_phone AS No_HP_Wali,
            s.created_at AS Tanggal_Dibuat
          FROM students s
          JOIN campuses c ON c.id = s.campus_id
          JOIN majors m ON m.id = s.major_id
          JOIN classes cl ON cl.id = s.class_id
          JOIN academic_years ay ON ay.id = s.academic_year_id
          ${scopedCampusId !== null ? 'WHERE s.campus_id = ?' : ''}
          ORDER BY s.campus_id ASC, cl.name ASC, s.full_name ASC
        `;

        const oldStudents = (
          scopedCampusId !== null
            ? db.prepare(studentBackupQuery).all(scopedCampusId)
            : db.prepare(studentBackupQuery).all()
        ) as Array<Record<string, unknown> & { id: number }>;

        deletedCount = oldStudents.length;

        if (oldStudents.length > 0) {
          const cleanStudentRows = oldStudents.map(({ id: _id, ...rest }) => rest);
          const studentScopeSql = scopedCampusId !== null ? 'WHERE s.campus_id = ?' : '';
          const runScoped = <T>(sql: string): T[] =>
            (scopedCampusId !== null ? db.prepare(sql).all(scopedCampusId) : db.prepare(sql).all()) as T[];

          const oldInvoices = runScoped<Record<string, unknown>>(
            `SELECT
              i.invoice_number AS No_Tagihan,
              s.nisn AS NISN,
              s.full_name AS Nama_Siswa,
              i.category AS Kategori,
              i.title AS Judul_Tagihan,
              i.billing_month AS Bulan,
              i.billing_year AS Tahun,
              i.gross_amount AS Nominal,
              i.discount_amount AS Potongan,
              i.net_amount AS Netto,
              i.paid_amount AS Terbayar,
              i.status AS Status,
              i.due_date AS Jatuh_Tempo
            FROM invoices i
            JOIN students s ON s.id = i.student_id
            ${studentScopeSql}
            ORDER BY i.id ASC`
          );

          const oldPayments = runScoped<Record<string, unknown>>(
            `SELECT
              p.receipt_number AS No_Kwitansi,
              i.invoice_number AS No_Tagihan,
              s.nisn AS NISN,
              s.full_name AS Nama_Siswa,
              p.amount AS Nominal_Bayar,
              p.payment_method AS Metode,
              p.payment_date AS Tanggal_Bayar,
              p.notes AS Keterangan
            FROM payments p
            JOIN invoices i ON i.id = p.invoice_id
            JOIN students s ON s.id = p.student_id
            ${studentScopeSql}
            ORDER BY p.id ASC`
          );

          const oldUniforms = runScoped<Record<string, unknown>>(
            `SELECT
              s.nisn AS NISN,
              s.full_name AS Nama_Siswa,
              ui.name AS Item_Seragam,
              oi.size AS Ukuran,
              oi.qty AS Jumlah,
              oi.unit_price AS Harga_Satuan,
              oi.subtotal AS Subtotal,
              o.notes AS Catatan,
              o.created_at AS Tanggal_Order
            FROM ppdb_uniform_orders o
            JOIN students s ON s.id = o.student_id
            LEFT JOIN ppdb_uniform_order_items oi ON oi.order_id = o.id
            LEFT JOIN uniform_items ui ON ui.id = oi.uniform_item_id
            ${studentScopeSql}
            ORDER BY o.id ASC`
          );

          const oldScholarships = runScoped<Record<string, unknown>>(
            `SELECT
              s.nisn AS NISN,
              s.full_name AS Nama_Siswa,
              ps.title AS Nama_Beasiswa,
              ps.discount_type AS Tipe_Potongan,
              ps.discount_value AS Nilai_Potongan,
              ps.computed_amount AS Nominal_Potongan,
              ps.notes AS Catatan,
              ps.created_at AS Tanggal_Dibuat
            FROM ppdb_scholarships ps
            JOIN students s ON s.id = ps.student_id
            ${studentScopeSql}
            ORDER BY ps.id ASC`
          );

          const prefix = scopedCampusId !== null ? `Backup_Siswa_Kampus_${scopedCampusId}` : 'Backup_Master_Siswa';
          backupFile = buildBackupFilePayload(prefix, [
            { name: 'Backup_Data_Siswa', rows: cleanStudentRows },
            { name: 'Backup_Tagihan_Terkait', rows: oldInvoices },
            { name: 'Backup_Pembayaran_Terkait', rows: oldPayments },
            { name: 'Backup_Seragam_PPDB', rows: oldUniforms },
            { name: 'Backup_Beasiswa_PPDB', rows: oldScholarships },
          ]);

          if (scopedCampusId !== null) {
            db.prepare('DELETE FROM students WHERE campus_id = ?').run(scopedCampusId);
          } else {
            db.prepare('DELETE FROM students').run();
          }
        }
      }

      const findAy = db.prepare('SELECT id FROM academic_years WHERE name = ?');
      const insAy = db.prepare('INSERT INTO academic_years (name, is_active) VALUES (?, 0)');
      const findMajor = db.prepare('SELECT id FROM majors WHERE code = ?');
      const insMajor = db.prepare('INSERT INTO majors (code, name) VALUES (?, ?)');
      const findClass = db.prepare(
        'SELECT id FROM classes WHERE name = ? AND campus_id = ? AND academic_year_id = ?'
      );
      const insClass = db.prepare(
        'INSERT INTO classes (name, grade_level, campus_id, major_id, academic_year_id) VALUES (?, ?, ?, ?, ?)'
      );
      const findStudent = db.prepare('SELECT id FROM students WHERE nisn = ?');
      const insStudent = db.prepare(
        `INSERT INTO students (nisn, full_name, gender, campus_id, major_id, class_id, academic_year_id, enrollment_status, parent_name, parent_phone)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      );
      const updStudent = db.prepare(
        `UPDATE students SET full_name = ?, gender = ?, campus_id = ?, major_id = ?, class_id = ?, academic_year_id = ?, enrollment_status = ?, parent_name = ?, parent_phone = ?
         WHERE id = ?`
      );

      for (const r of preparedRows) {
        if (mode === 'insert') {
          const existsOnly = findStudent.get(r.nisn) as { id: number } | undefined;
          if (existsOnly) {
            skipped++;
            continue;
          }
        }

        let ay = findAy.get(r.academic_year) as { id: number } | undefined;
        if (!ay) {
          const ayRes = insAy.run(r.academic_year);
          ay = { id: Number(ayRes.lastInsertRowid) };
        }

        let major = findMajor.get(r.major_code) as { id: number } | undefined;
        if (!major) {
          const mRes = insMajor.run(r.major_code, r.major_name);
          major = { id: Number(mRes.lastInsertRowid) };
        }

        let cls = findClass.get(r.class_name, r.campus_id, ay.id) as { id: number } | undefined;
        if (!cls) {
          const cRes = insClass.run(r.class_name, r.grade_level, r.campus_id, major.id, ay.id);
          cls = { id: Number(cRes.lastInsertRowid) };
        }

        const existingStu = mode === 'replace' ? undefined : (findStudent.get(r.nisn) as { id: number } | undefined);
        if (existingStu && mode === 'update') {
          updStudent.run(
            r.full_name,
            r.gender,
            r.campus_id,
            major.id,
            cls.id,
            ay.id,
            r.enrollment_status,
            r.parent_name,
            r.parent_phone,
            existingStu.id
          );
          updated++;
        } else {
          insStudent.run(
            r.nisn,
            r.full_name,
            r.gender,
            r.campus_id,
            major.id,
            cls.id,
            ay.id,
            r.enrollment_status,
            r.parent_name,
            r.parent_phone
          );
          inserted++;
        }
      }

      return { inserted, updated, skipped, deletedCount, backupFile };
    })();

    logActivity(
      req.user!,
      'IMPORT_EXCEL',
      'IMPORT_STUDENTS',
      `Import master siswa (mode=${mode}): ${result.inserted} baru, ${result.updated} diperbarui, ${result.skipped} dilewati, ${result.deletedCount} ditimpa`
    );
    res.json({ ok: true, mode, ...result, total: preparedRows.length });
  }
);

// --- 3. Template Tagihan Massal ---
excelRouter.get('/template/invoices', requireAnyPermission('import_excel'), (req: AuthedRequest, res) => {
  const user = req.user!;
  const defaultCat =
    user.role === 'bendahara_ppdb'
      ? 'PPDB_SERAGAM'
      : user.role === 'bendahara_pengembangan'
        ? 'PENGEMBANGAN'
        : 'SPP';
  const defaultNisn = user.campus_scope === 2 ? '0098123405' : '0098123401';

  const sampleRows = [
    {
      NISN: defaultNisn,
      Kategori: defaultCat,
      Judul_Tagihan: defaultCat === 'SPP' ? 'SPP Bulan Desember 2026' : 'Tagihan Pengembangan Lab',
      Bulan: 12,
      Tahun: 2026,
      Nominal: defaultCat === 'SPP' ? 450000 : 1200000,
      Potongan: 0,
      Jatuh_Tempo: '2026-12-20',
    },
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(sampleRows);
  ws['!cols'] = [
    { wch: 15 },
    { wch: 18 },
    { wch: 32 },
    { wch: 10 },
    { wch: 10 },
    { wch: 15 },
    { wch: 12 },
    { wch: 15 },
  ];
  XLSX.utils.book_append_sheet(wb, ws, 'Template_Tagihan');

  const panduan = [
    { Kolom: 'NISN', Aturan: 'NISN siswa yang sudah terdaftar di sistem' },
    { Kolom: 'Kategori', Aturan: 'Isi salah satu: SPP, PENGEMBANGAN, atau PPDB_SERAGAM' },
    { Kolom: 'Judul_Tagihan', Aturan: 'Contoh: SPP Bulan Desember 2026' },
    { Kolom: 'Bulan', Aturan: 'Angka bulan 1 sampai 12' },
    { Kolom: 'Tahun', Aturan: 'Angka tahun 4 digit (contoh: 2026)' },
    { Kolom: 'Nominal', Aturan: 'Angka nominal tagihan tanpa titik/Rp (contoh: 450000)' },
    { Kolom: 'Potongan', Aturan: 'Opsional, angka potongan (default 0)' },
    { Kolom: 'Jatuh_Tempo', Aturan: 'Format YYYY-MM-DD (contoh: 2026-12-20)' },
    {
      Kolom: 'No_Tagihan',
      Aturan: 'Opsional (khusus mode Update Data): isi nomor tagihan jika ingin memperbarui tagihan spesifik.',
    },
  ];
  const wsInfo = XLSX.utils.json_to_sheet(panduan);
  wsInfo['!cols'] = [{ wch: 18 }, { wch: 62 }];
  XLSX.utils.book_append_sheet(wb, wsInfo, 'Panduan_Tagihan');

  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', 'attachment; filename="Template_Tagihan_Massal.xlsx"');
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

interface PreparedInvoiceRow {
  student_id: number;
  campus_id: number;
  academic_year_id: number;
  category: InvoiceCategory;
  title: string;
  billing_month: number;
  billing_year: number;
  gross_amount: number;
  discount_amount: number;
  due_date: string;
  invoice_number_ref: string;
  matched_invoice_id: number | null;
  matched_paid_amount: number;
}

// --- 4. Import Tagihan Massal ---
excelRouter.post(
  '/import/invoices',
  requireAnyPermission('import_excel'),
  upload.single('file'),
  (req: AuthedRequest, res) => {
    const mode = parseImportMode(req.body?.mode);
    if (!mode) {
      res.status(400).json({ error: 'Mode impor tidak valid (pilih insert, update, atau replace).' });
      return;
    }

    if (mode === 'replace' && String(req.body?.confirm_replace || '') !== 'true') {
      res.status(400).json({
        error: 'Konfirmasi penimpaan data wajib disetujui sebelum menghapus tagihan lama.',
      });
      return;
    }

    if (!req.file) {
      res.status(400).json({ error: 'File Excel (.xlsx) wajib diunggah.' });
      return;
    }

    let rows: Array<Record<string, unknown>> = [];
    try {
      const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
      const firstSheet = wb.SheetNames[0];
      if (!firstSheet) {
        res.status(400).json({ error: 'Workbook Excel kosong.' });
        return;
      }
      rows = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { defval: '' });
    } catch {
      res.status(400).json({ error: 'File tidak dapat dibaca sebagai format Excel (.xlsx) yang valid.' });
      return;
    }

    if (rows.length === 0) {
      res.status(400).json({ error: 'Sheet Excel tidak memiliki baris tagihan.' });
      return;
    }

    const requiredHeaders = ['NISN', 'Kategori', 'Judul_Tagihan', 'Bulan', 'Tahun', 'Nominal'];
    const actualHeaders = Object.keys(rows[0] || {});
    const missingHeaders = requiredHeaders.filter((h) => !actualHeaders.includes(h));
    if (missingHeaders.length > 0) {
      res.status(400).json({
        error: `Format template tidak sesuai. Kolom wajib tidak ditemukan: ${missingHeaders.join(', ')}`,
      });
      return;
    }

    const errors: Array<{ row: number; nisn: string; message: string }> = [];
    const prepared: PreparedInvoiceRow[] = [];

    const findStudent = db.prepare('SELECT id, campus_id, academic_year_id FROM students WHERE nisn = ?');
    const findInvByNo = db.prepare(
      'SELECT id, category, campus_id, paid_amount FROM invoices WHERE invoice_number = ? AND student_id = ?'
    );
    const findSppInv = db.prepare(
      `SELECT id, paid_amount FROM invoices
       WHERE student_id = ? AND category = 'SPP' AND billing_month = ? AND billing_year = ?
       ORDER BY id DESC LIMIT 1`
    );
    const findOtherInv = db.prepare(
      `SELECT id, paid_amount FROM invoices
       WHERE student_id = ? AND category = ? AND billing_month = ? AND billing_year = ?
         AND LOWER(TRIM(title)) = LOWER(TRIM(?))
       ORDER BY id DESC LIMIT 1`
    );

    rows.forEach((raw, idx) => {
      const rowNum = idx + 2;
      const nisn = String(raw.NISN ?? '').trim();
      const cat = String(raw.Kategori ?? '').trim().toUpperCase() as InvoiceCategory;
      const title = String(raw.Judul_Tagihan ?? '').trim();
      const month = Number(raw.Bulan);
      const year = Number(raw.Tahun);
      const gross = Number(raw.Nominal);
      const discount = Number(raw.Potongan || 0);
      const dueDate =
        String(raw.Jatuh_Tempo ?? '').trim() || new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
      const invoiceNumberRef = String(raw.No_Tagihan ?? '').trim();

      if (!nisn) {
        errors.push({ row: rowNum, nisn: '-', message: 'NISN wajib diisi.' });
        return;
      }
      const student = findStudent.get(nisn) as
        | { id: number; campus_id: number; academic_year_id: number }
        | undefined;
      if (!student) {
        errors.push({ row: rowNum, nisn, message: `Siswa dengan NISN "${nisn}" tidak ditemukan di database.` });
        return;
      }
      if (!['SPP', 'PENGEMBANGAN', 'PPDB_SERAGAM'].includes(cat)) {
        errors.push({ row: rowNum, nisn, message: `Kategori "${raw.Kategori}" tidak valid.` });
        return;
      }

      const access = checkInvoiceAccess(req.user!, cat, student.campus_id);
      if (!access.allowed) {
        errors.push({
          row: rowNum,
          nisn,
          message: `Pelanggaran RBAC/Kampus (Kampus ${student.campus_id}): ${access.reason}`,
        });
        return;
      }

      if (!title) {
        errors.push({ row: rowNum, nisn, message: 'Judul_Tagihan wajib diisi.' });
        return;
      }
      if (!Number.isInteger(month) || month < 1 || month > 12) {
        errors.push({ row: rowNum, nisn, message: `Bulan "${raw.Bulan}" harus angka 1–12.` });
        return;
      }
      if (!Number.isInteger(year) || year < 2020 || year > 2099) {
        errors.push({ row: rowNum, nisn, message: `Tahun "${raw.Tahun}" tidak valid.` });
        return;
      }
      if (!Number.isFinite(gross) || gross <= 0) {
        errors.push({ row: rowNum, nisn, message: `Nominal "${raw.Nominal}" harus angka lebih dari 0.` });
        return;
      }
      if (!Number.isFinite(discount) || discount < 0 || discount > gross) {
        errors.push({ row: rowNum, nisn, message: 'Potongan tidak valid atau melebihi nominal.' });
        return;
      }

      let matchedInvoiceId: number | null = null;
      let matchedPaidAmount = 0;

      if (mode !== 'replace') {
        if (invoiceNumberRef) {
          const byNo = findInvByNo.get(invoiceNumberRef, student.id) as
            | { id: number; category: string; campus_id: number; paid_amount: number }
            | undefined;
          if (byNo) {
            const targetAccess = checkInvoiceAccess(req.user!, byNo.category, byNo.campus_id);
            if (!targetAccess.allowed) {
              errors.push({
                row: rowNum,
                nisn,
                message: `Tidak memiliki akses untuk mengubah No_Tagihan "${invoiceNumberRef}".`,
              });
              return;
            }
            matchedInvoiceId = byNo.id;
            matchedPaidAmount = byNo.paid_amount;
          }
        } else if (cat === 'SPP') {
          const bySpp = findSppInv.get(student.id, month, year) as { id: number; paid_amount: number } | undefined;
          if (bySpp) {
            matchedInvoiceId = bySpp.id;
            matchedPaidAmount = bySpp.paid_amount;
          }
        } else {
          const byOther = findOtherInv.get(student.id, cat, month, year, title) as
            | { id: number; paid_amount: number }
            | undefined;
          if (byOther) {
            matchedInvoiceId = byOther.id;
            matchedPaidAmount = byOther.paid_amount;
          }
        }

        const net = Math.max(0, Math.round(gross) - Math.round(discount));
        if (mode === 'update' && matchedInvoiceId !== null && net < matchedPaidAmount) {
          errors.push({
            row: rowNum,
            nisn,
            message: `Nominal netto baru (${net}) lebih kecil dari jumlah yang sudah dibayar (${matchedPaidAmount}).`,
          });
          return;
        }
      }

      prepared.push({
        student_id: student.id,
        campus_id: student.campus_id,
        academic_year_id: student.academic_year_id,
        category: cat,
        title,
        billing_month: month,
        billing_year: year,
        gross_amount: Math.round(gross),
        discount_amount: Math.round(discount),
        due_date: dueDate,
        invoice_number_ref: invoiceNumberRef,
        matched_invoice_id: matchedInvoiceId,
        matched_paid_amount: matchedPaidAmount,
      });
    });

    if (errors.length > 0) {
      res.status(422).json({
        error: `Ditemukan ${errors.length} baris bermasalah. Import dibatalkan untuk menjaga konsistensi data.`,
        validationErrors: errors,
      });
      return;
    }

    const result = db.transaction(() => {
      let insertedCount = 0;
      let updatedCount = 0;
      let skippedCount = 0;
      let deletedCount = 0;
      let backupFile: BackupFilePayload | null = null;

      if (mode === 'replace') {
        const scopeMap = new Map<string, { category: InvoiceCategory; campus_id: number }>();
        for (const item of prepared) {
          const key = `${item.category}::${item.campus_id}`;
          if (!scopeMap.has(key)) {
            scopeMap.set(key, { category: item.category, campus_id: item.campus_id });
          }
        }
        const scopes = Array.from(scopeMap.values());
        if (scopes.length > 0) {
          const whereClause = scopes.map(() => '(i.category = ? AND i.campus_id = ?)').join(' OR ');
          const whereParams = scopes.flatMap((s) => [s.category, s.campus_id]);

          const oldInvoices = db
            .prepare(
              `SELECT
                i.id,
                s.nisn AS NISN,
                i.category AS Kategori,
                i.title AS Judul_Tagihan,
                i.billing_month AS Bulan,
                i.billing_year AS Tahun,
                i.gross_amount AS Nominal,
                i.discount_amount AS Potongan,
                i.due_date AS Jatuh_Tempo,
                i.invoice_number AS No_Tagihan,
                s.full_name AS Nama_Siswa,
                c.name AS Kampus,
                cl.name AS Kelas,
                i.net_amount AS Netto,
                i.paid_amount AS Terbayar,
                i.status AS Status
              FROM invoices i
              JOIN students s ON s.id = i.student_id
              JOIN campuses c ON c.id = i.campus_id
              JOIN classes cl ON cl.id = s.class_id
              WHERE ${whereClause}
              ORDER BY i.campus_id ASC, i.category ASC, i.billing_year ASC, i.billing_month ASC, s.full_name ASC`
            )
            .all(...whereParams) as Array<Record<string, unknown> & { id: number }>;

          deletedCount = oldInvoices.length;

          if (oldInvoices.length > 0) {
            const cleanInvoiceRows = oldInvoices.map(({ id: _id, ...rest }) => rest);

            const oldPayments = db
              .prepare(
                `SELECT
                  p.receipt_number AS No_Kwitansi,
                  i.invoice_number AS No_Tagihan,
                  s.nisn AS NISN,
                  s.full_name AS Nama_Siswa,
                  c.name AS Kampus,
                  i.category AS Kategori,
                  i.title AS Judul_Tagihan,
                  p.amount AS Nominal_Bayar,
                  p.payment_method AS Metode,
                  p.payment_date AS Tanggal_Bayar,
                  p.notes AS Keterangan
                FROM payments p
                JOIN invoices i ON i.id = p.invoice_id
                JOIN students s ON s.id = p.student_id
                JOIN campuses c ON c.id = p.campus_id
                WHERE ${whereClause}
                ORDER BY p.id ASC`
              )
              .all(...whereParams) as Array<Record<string, unknown>>;

            backupFile = buildBackupFilePayload('Backup_Tagihan_Massal', [
              { name: 'Backup_Tagihan', rows: cleanInvoiceRows },
              { name: 'Backup_Pembayaran_Terkait', rows: oldPayments },
            ]);

            const deleteWhere = scopes.map(() => '(category = ? AND campus_id = ?)').join(' OR ');
            db.prepare(`DELETE FROM invoices WHERE ${deleteWhere}`).run(...whereParams);
          }
        }
      }

      const ins = db.prepare(
        `INSERT INTO invoices (
          invoice_number, student_id, campus_id, academic_year_id, category, title,
          billing_month, billing_year, gross_amount, discount_amount, net_amount, paid_amount,
          status, due_date, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)`
      );
      const upd = db.prepare(
        `UPDATE invoices
         SET category = ?, title = ?, billing_month = ?, billing_year = ?,
             gross_amount = ?, discount_amount = ?, net_amount = ?, status = ?,
             due_date = ?, academic_year_id = ?
         WHERE id = ?`
      );

      let seq = 0;
      for (const item of prepared) {
        if (mode === 'insert' && item.matched_invoice_id !== null) {
          skippedCount++;
          continue;
        }

        const net = Math.max(0, item.gross_amount - item.discount_amount);

        if (mode === 'update' && item.matched_invoice_id !== null) {
          const nextStatus =
            item.matched_paid_amount >= net ? 'PAID' : item.matched_paid_amount > 0 ? 'PARTIAL' : 'UNPAID';
          upd.run(
            item.category,
            item.title,
            item.billing_month,
            item.billing_year,
            item.gross_amount,
            item.discount_amount,
            net,
            nextStatus,
            item.due_date,
            item.academic_year_id,
            item.matched_invoice_id
          );
          updatedCount++;
          continue;
        }

        const status = net === 0 ? 'PAID' : 'UNPAID';
        const prefix = item.category === 'SPP' ? 'SPP' : item.category === 'PENGEMBANGAN' ? 'DEV' : 'PPDB';
        const invNo = `INV-${prefix}-${item.billing_year}-${Date.now().toString().slice(-5)}${Math.floor(
          1000 + Math.random() * 9000
        )}-${seq++}`;
        ins.run(
          invNo,
          item.student_id,
          item.campus_id,
          item.academic_year_id,
          item.category,
          item.title,
          item.billing_month,
          item.billing_year,
          item.gross_amount,
          item.discount_amount,
          net,
          status,
          item.due_date,
          req.user!.id
        );
        insertedCount++;
      }

      return { insertedCount, updatedCount, skippedCount, deletedCount, backupFile };
    })();

    logActivity(
      req.user!,
      'IMPORT_EXCEL',
      'IMPORT_INVOICES',
      `Import tagihan massal (mode=${mode}): ${result.insertedCount} baru, ${result.updatedCount} diperbarui, ${result.skippedCount} dilewati, ${result.deletedCount} ditimpa`
    );
    res.json({ ok: true, mode, ...result });
  }
);
