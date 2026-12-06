import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const dataDir = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'siskeu.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initSchema(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS school_profile (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      name TEXT NOT NULL,
      npsn TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL DEFAULT '',
      email TEXT NOT NULL DEFAULT '',
      website TEXT NOT NULL DEFAULT '',
      city TEXT NOT NULL DEFAULT '',
      logo_data_url TEXT DEFAULT '',
      principal_name TEXT NOT NULL DEFAULT '',
      principal_nip TEXT NOT NULL DEFAULT '',
      principal_signature_url TEXT DEFAULT '',
      treasurer_name TEXT NOT NULL DEFAULT '',
      treasurer_nip TEXT NOT NULL DEFAULT '',
      treasurer_signature_url TEXT DEFAULT '',
      stamp_url TEXT DEFAULT '',
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS campuses (
      id INTEGER PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      address TEXT NOT NULL DEFAULT ''
    );

    CREATE TABLE IF NOT EXISTS academic_years (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      is_active INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS majors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS classes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      grade_level TEXT NOT NULL,
      campus_id INTEGER NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
      major_id INTEGER NOT NULL REFERENCES majors(id) ON DELETE RESTRICT,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
      UNIQUE(name, campus_id, academic_year_id)
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      password_salt TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('super_admin', 'bendahara_ppdb', 'bendahara_spp_1', 'bendahara_spp_2', 'bendahara_pengembangan')),
      campus_scope INTEGER REFERENCES campuses(id),
      nip_niy TEXT DEFAULT '',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS user_permissions (
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      permission_key TEXT NOT NULL,
      PRIMARY KEY (user_id, permission_key)
    );

    CREATE TABLE IF NOT EXISTS students (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      nisn TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      gender TEXT NOT NULL CHECK (gender IN ('L', 'P')) DEFAULT 'L',
      campus_id INTEGER NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
      major_id INTEGER NOT NULL REFERENCES majors(id) ON DELETE RESTRICT,
      class_id INTEGER NOT NULL REFERENCES classes(id) ON DELETE RESTRICT,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
      enrollment_status TEXT NOT NULL CHECK (enrollment_status IN ('PPDB', 'AKTIF', 'LULUS')) DEFAULT 'AKTIF',
      parent_name TEXT DEFAULT '',
      parent_phone TEXT DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS uniform_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
      is_active INTEGER NOT NULL DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS ppdb_uniform_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
      total_amount INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS ppdb_uniform_order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_id INTEGER NOT NULL REFERENCES ppdb_uniform_orders(id) ON DELETE CASCADE,
      uniform_item_id INTEGER NOT NULL REFERENCES uniform_items(id) ON DELETE RESTRICT,
      size TEXT NOT NULL,
      qty INTEGER NOT NULL CHECK (qty > 0),
      unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
      subtotal INTEGER NOT NULL CHECK (subtotal >= 0)
    );

    CREATE TABLE IF NOT EXISTS ppdb_scholarships (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
      title TEXT NOT NULL,
      discount_type TEXT NOT NULL CHECK (discount_type IN ('FIXED', 'PERCENT')),
      discount_value INTEGER NOT NULL CHECK (discount_value >= 0),
      computed_amount INTEGER NOT NULL DEFAULT 0,
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS invoices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_number TEXT NOT NULL UNIQUE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      campus_id INTEGER NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
      academic_year_id INTEGER NOT NULL REFERENCES academic_years(id) ON DELETE RESTRICT,
      category TEXT NOT NULL CHECK (category IN ('PPDB_SERAGAM', 'SPP', 'PENGEMBANGAN')),
      title TEXT NOT NULL,
      billing_month INTEGER,
      billing_year INTEGER NOT NULL,
      gross_amount INTEGER NOT NULL CHECK (gross_amount >= 0),
      discount_amount INTEGER NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
      net_amount INTEGER NOT NULL CHECK (net_amount >= 0),
      paid_amount INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
      status TEXT NOT NULL CHECK (status IN ('UNPAID', 'PARTIAL', 'PAID')) DEFAULT 'UNPAID',
      due_date TEXT NOT NULL,
      reference_order_id INTEGER REFERENCES ppdb_uniform_orders(id) ON DELETE SET NULL,
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      receipt_number TEXT NOT NULL UNIQUE,
      invoice_id INTEGER NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
      student_id INTEGER NOT NULL REFERENCES students(id) ON DELETE CASCADE,
      campus_id INTEGER NOT NULL REFERENCES campuses(id) ON DELETE RESTRICT,
      amount INTEGER NOT NULL CHECK (amount > 0),
      payment_method TEXT NOT NULL CHECK (payment_method IN ('TUNAI', 'TRANSFER_BANK', 'QRIS', 'VA')),
      payment_date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      received_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      voucher_number TEXT NOT NULL UNIQUE,
      module_key TEXT NOT NULL CHECK (module_key IN ('PPDB', 'SPP_KAMPUS_1', 'SPP_KAMPUS_2', 'PENGEMBANGAN', 'UMUM')),
      campus_id INTEGER REFERENCES campuses(id) ON DELETE RESTRICT,
      category_label TEXT NOT NULL,
      title TEXT NOT NULL,
      recipient_name TEXT NOT NULL DEFAULT '',
      amount INTEGER NOT NULL CHECK (amount > 0),
      payment_method TEXT NOT NULL CHECK (payment_method IN ('TUNAI', 'TRANSFER_BANK', 'QRIS', 'VA')) DEFAULT 'TUNAI',
      expense_date TEXT NOT NULL,
      notes TEXT DEFAULT '',
      created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      action TEXT NOT NULL,
      module TEXT NOT NULL,
      target_summary TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_migrations (
      key TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_students_campus ON students(campus_id);
    CREATE INDEX IF NOT EXISTS idx_students_class ON students(class_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_student ON invoices(student_id);
    CREATE INDEX IF NOT EXISTS idx_invoices_campus_cat ON invoices(campus_id, category);
    CREATE INDEX IF NOT EXISTS idx_invoices_period ON invoices(billing_year, billing_month);
    CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
    CREATE INDEX IF NOT EXISTS idx_expenses_module ON expenses(module_key, campus_id);
  `);

  const appliedLaporanMigration = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'restrict_default_laporan_v1'")
    .get();
  if (!appliedLaporanMigration) {
    db.transaction(() => {
      db.prepare(
        "DELETE FROM user_permissions WHERE permission_key = 'laporan' AND user_id IN (SELECT id FROM users WHERE role != 'super_admin')"
      ).run();
      db.prepare("INSERT INTO app_migrations (key) VALUES ('restrict_default_laporan_v1')").run();
    })();
  }

  seedBaseReferenceData();
  seedSampleExpensesIfNeeded();

  const clearedProfileMigration = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'clear_school_profile_v1'")
    .get();
  if (!clearedProfileMigration) {
    db.transaction(() => {
      db.prepare(`
        UPDATE school_profile SET
          name = '',
          npsn = '',
          address = '',
          phone = '',
          email = '',
          website = '',
          city = '',
          logo_data_url = '',
          principal_name = '',
          principal_nip = '',
          principal_signature_url = '',
          treasurer_name = '',
          treasurer_nip = '',
          treasurer_signature_url = '',
          stamp_url = '',
          updated_at = datetime('now')
        WHERE id = 1
      `).run();
      db.prepare("UPDATE campuses SET address = ''").run();
      db.prepare("INSERT INTO app_migrations (key) VALUES ('clear_school_profile_v1')").run();
    })();
  }
}

function seedSampleExpensesIfNeeded(): void {
  const appliedExpenseSeed = db
    .prepare("SELECT key FROM app_migrations WHERE key = 'seed_sample_expenses_v1'")
    .get();
  if (appliedExpenseSeed) return;

  const expCount = (db.prepare('SELECT COUNT(*) as c FROM expenses').get() as { c: number }).c;
  const anyUser = db.prepare('SELECT id FROM users ORDER BY id ASC LIMIT 1').get() as { id: number } | undefined;
  if (expCount === 0 && anyUser) {
    const findByRole = (role: string) =>
      (db.prepare('SELECT id FROM users WHERE role = ? ORDER BY id ASC LIMIT 1').get(role) as { id: number } | undefined)
        ?.id ?? anyUser.id;
    db.transaction(() => {
      const ins = db.prepare(`
        INSERT INTO expenses (
          voucher_number, module_key, campus_id, category_label, title, recipient_name,
          amount, payment_method, expense_date, notes, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      ins.run(
        'BKK-2026-0001',
        'PPDB',
        1,
        'Pengadaan Seragam & Atribut',
        'Pembayaran Vendor Konveksi Seragam Gelombang 1',
        'CV Karya Busana Mandiri',
        1850000,
        'TRANSFER_BANK',
        '2026-11-18',
        'Pelunasan tahap 1 seragam olahraga & batik PPDB',
        findByRole('bendahara_ppdb')
      );
      ins.run(
        'BKK-2026-0002',
        'SPP_KAMPUS_1',
        1,
        'Utilitas (Listrik, Air, Internet)',
        'Tagihan Listrik, Internet & Kebersihan Kampus 1',
        'PLN & Telkom Indihome',
        920000,
        'TRANSFER_BANK',
        '2026-11-22',
        'Operasional rutin gedung Kampus 1',
        findByRole('bendahara_spp_1')
      );
      ins.run(
        'BKK-2026-0003',
        'SPP_KAMPUS_2',
        2,
        'Operasional & ATK',
        'Pembelian Kertas, Tinta Printer & ATK Kampus 2',
        'Toko Sumber Makmur',
        485000,
        'TUNAI',
        '2026-11-25',
        'Kebutuhan administrasi loket Kampus 2',
        findByRole('bendahara_spp_2')
      );
      ins.run(
        'BKK-2026-0004',
        'PENGEMBANGAN',
        1,
        'Sarana Prasarana & Gedung',
        'Perawatan & Pengadaan Peralatan Bengkel Praktikum TSM/TKR',
        'PT Teknik Jaya Abadi',
        2400000,
        'TRANSFER_BANK',
        '2026-12-03',
        'Dana pengembangan bengkel praktik siswa',
        findByRole('bendahara_pengembangan')
      );
      db.prepare("INSERT INTO app_migrations (key) VALUES ('seed_sample_expenses_v1')").run();
    })();
  }
}

function seedBaseReferenceData(): void {
  const existingProfile = db.prepare('SELECT id FROM school_profile WHERE id = 1').get();
  if (!existingProfile) {
    db.prepare(`
      INSERT INTO school_profile (
        id, name, npsn, address, phone, email, website, city,
        logo_data_url, principal_name, principal_nip, principal_signature_url,
        treasurer_name, treasurer_nip, treasurer_signature_url, stamp_url
      ) VALUES (1, '', '', '', '', '', '', '', '', '', '', '', '', '', '', '')
    `).run();
  }

  const campusCount = (db.prepare('SELECT COUNT(*) as c FROM campuses').get() as { c: number }).c;
  if (campusCount === 0) {
    db.prepare('INSERT INTO campuses (id, code, name, address) VALUES (?, ?, ?, ?)').run(
      1,
      'K1',
      'Kampus 1 (Pusat)',
      ''
    );
    db.prepare('INSERT INTO campuses (id, code, name, address) VALUES (?, ?, ?, ?)').run(
      2,
      'K2',
      'Kampus 2 (Terpadu)',
      ''
    );
  }

  const ayCount = (db.prepare('SELECT COUNT(*) as c FROM academic_years').get() as { c: number }).c;
  if (ayCount === 0) {
    db.prepare('INSERT INTO academic_years (name, is_active) VALUES (?, ?)').run('2025/2026', 0);
    db.prepare('INSERT INTO academic_years (name, is_active) VALUES (?, ?)').run('2026/2027', 1);
  }

  const majorCount = (db.prepare('SELECT COUNT(*) as c FROM majors').get() as { c: number }).c;
  if (majorCount === 0) {
    const majors = [
      ['TSM', 'Teknik Sepeda Motor'],
      ['TKR', 'Teknik Kendaraan Ringan'],
      ['TKJ', 'Teknik Komputer & Jaringan'],
    ];
    const insertMajor = db.prepare('INSERT INTO majors (code, name) VALUES (?, ?)');
    for (const [code, name] of majors) {
      insertMajor.run(code, name);
    }
  } else {
    // Safe one-time alignment if existing DB still holds the initial 4-major sample (RPL, AKL, DKV, TKJ)
    const hasTsm = db.prepare("SELECT id FROM majors WHERE code = 'TSM'").get();
    const hasTkr = db.prepare("SELECT id FROM majors WHERE code = 'TKR'").get();
    const rplRow = db.prepare("SELECT id FROM majors WHERE code = 'RPL'").get() as { id: number } | undefined;
    const aklRow = db.prepare("SELECT id FROM majors WHERE code = 'AKL'").get() as { id: number } | undefined;
    const dkvRow = db.prepare("SELECT id FROM majors WHERE code = 'DKV'").get() as { id: number } | undefined;
    const tkjRow = db.prepare("SELECT id FROM majors WHERE code = 'TKJ'").get() as { id: number } | undefined;

    if (!hasTsm && !hasTkr && rplRow && aklRow && dkvRow && tkjRow) {
      db.transaction(() => {
        db.prepare("UPDATE majors SET code = 'TSM', name = 'Teknik Sepeda Motor' WHERE id = ?").run(rplRow.id);
        db.prepare("UPDATE classes SET name = 'XI TSM 1' WHERE name = 'XI RPL 1'").run();

        db.prepare("UPDATE majors SET code = 'TKR', name = 'Teknik Kendaraan Ringan' WHERE id = ?").run(aklRow.id);
        db.prepare("UPDATE classes SET name = 'X TKR 1' WHERE name = 'X AKL 1'").run();

        db.prepare('UPDATE students SET major_id = ? WHERE major_id = ?').run(tkjRow.id, dkvRow.id);
        db.prepare("UPDATE classes SET major_id = ?, name = 'XI TKJ 2' WHERE major_id = ?").run(tkjRow.id, dkvRow.id);
        db.prepare('DELETE FROM majors WHERE id = ?').run(dkvRow.id);
      })();
    }
  }

  const uniformCount = (db.prepare('SELECT COUNT(*) as c FROM uniform_items').get() as { c: number }).c;
  if (uniformCount === 0) {
    const uniforms = [
      ['Seragam Olahraga (Kaos + Training)', 185000],
      ['Seragam Batik Khas Sekolah', 165000],
      ['Jas Almamater Resmi', 240000],
      ['Seragam Pramuka Lengkap', 175000],
      ['Paket Atribut (Topi, Dasi, Sabuk, Bed)', 85000],
    ];
    const insertUniform = db.prepare('INSERT INTO uniform_items (name, unit_price, is_active) VALUES (?, ?, 1)');
    for (const [name, price] of uniforms) {
      insertUniform.run(name, price);
    }
  }
}

export function seedSampleAcademicAndFinanceData(adminUserId: number): void {
  const existingStudents = (db.prepare('SELECT COUNT(*) as c FROM students').get() as { c: number }).c;
  if (existingStudents > 0) return;

  const activeAy = db.prepare('SELECT id FROM academic_years WHERE is_active = 1').get() as { id: number } | undefined;
  const ayId = activeAy?.id ?? 1;

  const tkj = (db.prepare("SELECT id FROM majors WHERE code = 'TKJ'").get() as { id: number }).id;
  const tsm = (db.prepare("SELECT id FROM majors WHERE code = 'TSM'").get() as { id: number }).id;
  const tkr = (db.prepare("SELECT id FROM majors WHERE code = 'TKR'").get() as { id: number }).id;

  const insertClass = db.prepare(
    'INSERT OR IGNORE INTO classes (name, grade_level, campus_id, major_id, academic_year_id) VALUES (?, ?, ?, ?, ?)'
  );
  insertClass.run('X TKJ 1', 'X', 1, tkj, ayId);
  insertClass.run('XI TSM 1', 'XI', 1, tsm, ayId);
  insertClass.run('X TKR 1', 'X', 2, tkr, ayId);
  insertClass.run('XI TKJ 2', 'XI', 2, tkj, ayId);

  const getClassId = (name: string, campusId: number) =>
    (db.prepare('SELECT id FROM classes WHERE name = ? AND campus_id = ?').get(name, campusId) as { id: number }).id;

  const cK1Tkj = getClassId('X TKJ 1', 1);
  const cK1Tsm = getClassId('XI TSM 1', 1);
  const cK2Tkr = getClassId('X TKR 1', 2);
  const cK2Tkj = getClassId('XI TKJ 2', 2);

  const insertStudent = db.prepare(`
    INSERT INTO students (nisn, full_name, gender, campus_id, major_id, class_id, academic_year_id, enrollment_status, parent_name, parent_phone)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const sampleStudents = [
    ['0098123401', 'Rizky Pratama Putra', 'L', 1, tkj, cK1Tkj, ayId, 'PPDB', 'Budi Santoso', '081234560101'],
    ['0098123402', 'Aulia Zahra Ramadhani', 'P', 1, tkj, cK1Tkj, ayId, 'PPDB', 'Hendra Wijaya', '081234560102'],
    ['0098123403', 'Dimas Aditya Saputra', 'L', 1, tsm, cK1Tsm, ayId, 'AKTIF', 'Slamet Riyadi', '081234560103'],
    ['0098123404', 'Nadia Putri Maharani', 'P', 1, tsm, cK1Tsm, ayId, 'AKTIF', 'Ratna Dewi', '081234560104'],
    ['0098123405', 'Fajar Nugroho', 'L', 2, tkr, cK2Tkr, ayId, 'PPDB', 'Suryo Pranoto', '081234560201'],
    ['0098123406', 'Siti Nurhaliza', 'P', 2, tkr, cK2Tkr, ayId, 'PPDB', 'Abdullah Hasan', '081234560202'],
    ['0098123407', 'Bagas Dwi Kurniawan', 'L', 2, tkj, cK2Tkj, ayId, 'AKTIF', 'Eko Prasetyo', '081234560203'],
    ['0098123408', 'Citra Kirana Lestari', 'P', 2, tkj, cK2Tkj, ayId, 'AKTIF', 'Wahyu Hidayat', '081234560204'],
  ] as const;

  for (const s of sampleStudents) {
    insertStudent.run(...s);
  }

  const allStudents = db.prepare('SELECT id, nisn, full_name, campus_id, enrollment_status FROM students').all() as Array<{
    id: number;
    nisn: string;
    full_name: string;
    campus_id: number;
    enrollment_status: string;
  }>;

  const uniformCatalog = db.prepare('SELECT id, name, unit_price FROM uniform_items').all() as Array<{
    id: number;
    name: string;
    unit_price: number;
  }>;

  const insertOrder = db.prepare(
    'INSERT INTO ppdb_uniform_orders (student_id, academic_year_id, total_amount, notes, created_by) VALUES (?, ?, ?, ?, ?)'
  );
  const insertOrderItem = db.prepare(
    'INSERT INTO ppdb_uniform_order_items (order_id, uniform_item_id, size, qty, unit_price, subtotal) VALUES (?, ?, ?, ?, ?, ?)'
  );
  const insertScholarship = db.prepare(
    'INSERT INTO ppdb_scholarships (student_id, academic_year_id, title, discount_type, discount_value, computed_amount, notes, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
  );
  const insertInvoice = db.prepare(`
    INSERT INTO invoices (
      invoice_number, student_id, campus_id, academic_year_id, category, title,
      billing_month, billing_year, gross_amount, discount_amount, net_amount, paid_amount,
      status, due_date, reference_order_id, created_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const insertPayment = db.prepare(`
    INSERT INTO payments (
      receipt_number, invoice_id, student_id, campus_id, amount, payment_method, payment_date, notes, received_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  let invSeq = 1;
  let paySeq = 1;

  for (const stu of allStudents) {
    // 1. PPDB Uniform + Scholarship for PPDB students
    if (stu.enrollment_status === 'PPDB') {
      const selectedItems = uniformCatalog.slice(0, 4);
      const totalUniform = selectedItems.reduce((acc, item) => acc + item.unit_price, 0);
      const orderRes = insertOrder.run(stu.id, ayId, totalUniform, 'Paket Seragam Siswa Baru', adminUserId);
      const orderId = Number(orderRes.lastInsertRowid);
      for (const item of selectedItems) {
        insertOrderItem.run(orderId, item.id, 'L', 1, item.unit_price, item.unit_price);
      }

      let discount = 0;
      if (stu.nisn.endsWith('02') || stu.nisn.endsWith('06')) {
        discount = 250000;
        insertScholarship.run(
          stu.id,
          ayId,
          'Beasiswa Prestasi Akademik PPDB',
          'FIXED',
          250000,
          250000,
          'Peringkat 3 besar nilai masuk',
          adminUserId
        );
      }

      const netPpdb = Math.max(0, totalUniform - discount);
      const paidPpdb = stu.nisn.endsWith('01') ? netPpdb : stu.nisn.endsWith('02') ? 250000 : 0;
      const statusPpdb = paidPpdb >= netPpdb ? 'PAID' : paidPpdb > 0 ? 'PARTIAL' : 'UNPAID';
      const invRes = insertInvoice.run(
        `INV-PPDB-2026-${String(invSeq++).padStart(4, '0')}`,
        stu.id,
        stu.campus_id,
        ayId,
        'PPDB_SERAGAM',
        'Tagihan Seragam & Perlengkapan PPDB',
        11,
        2026,
        totalUniform,
        discount,
        netPpdb,
        paidPpdb,
        statusPpdb,
        '2026-12-10',
        orderId,
        adminUserId
      );
      if (paidPpdb > 0) {
        insertPayment.run(
          `KW-2026-${String(paySeq++).padStart(5, '0')}`,
          Number(invRes.lastInsertRowid),
          stu.id,
          stu.campus_id,
          paidPpdb,
          'TRANSFER_BANK',
          '2026-11-15',
          'Pembayaran PPDB Seragam',
          adminUserId
        );
      }
    }

    // 2. SPP November 2026
    const sppNominal = stu.campus_id === 1 ? 450000 : 400000;
    const sppPaid = stu.nisn.endsWith('01') || stu.nisn.endsWith('03') || stu.nisn.endsWith('07') ? sppNominal : 0;
    const sppStatus = sppPaid >= sppNominal ? 'PAID' : 'UNPAID';
    const sppInv = insertInvoice.run(
      `INV-SPP-2026-${String(invSeq++).padStart(4, '0')}`,
      stu.id,
      stu.campus_id,
      ayId,
      'SPP',
      'SPP Bulan November 2026',
      11,
      2026,
      sppNominal,
      0,
      sppNominal,
      sppPaid,
      sppStatus,
      '2026-11-20',
      null,
      adminUserId
    );
    if (sppPaid > 0) {
      insertPayment.run(
        `KW-2026-${String(paySeq++).padStart(5, '0')}`,
        Number(sppInv.lastInsertRowid),
        stu.id,
        stu.campus_id,
        sppPaid,
        'QRIS',
        '2026-11-12',
        'Pelunasan SPP November 2026',
        adminUserId
      );
    }

    // 3. Dana Pengembangan
    const devNominal = 1500000;
    const devPaid = stu.nisn.endsWith('03') ? 1500000 : stu.nisn.endsWith('04') || stu.nisn.endsWith('05') ? 750000 : 0;
    const devStatus = devPaid >= devNominal ? 'PAID' : devPaid > 0 ? 'PARTIAL' : 'UNPAID';
    const devInv = insertInvoice.run(
      `INV-DEV-2026-${String(invSeq++).padStart(4, '0')}`,
      stu.id,
      stu.campus_id,
      ayId,
      'PENGEMBANGAN',
      'Dana Pengembangan Sarana & Praktikum TA 2026/2027',
      11,
      2026,
      devNominal,
      0,
      devNominal,
      devPaid,
      devStatus,
      '2026-12-20',
      null,
      adminUserId
    );
    if (devPaid > 0) {
      insertPayment.run(
        `KW-2026-${String(paySeq++).padStart(5, '0')}`,
        Number(devInv.lastInsertRowid),
        stu.id,
        stu.campus_id,
        devPaid,
        'VA',
        '2026-11-18',
        'Angsuran Dana Pengembangan',
        adminUserId
      );
    }
  }

  seedSampleExpensesIfNeeded();
}
