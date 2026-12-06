import { Router } from 'express';
import { db } from '../db.ts';
import {
  hashPassword,
  hasPermission,
  logActivity,
  requireAnyPermission,
  requireAuth,
  type AuthedRequest,
} from '../auth.ts';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  type PermissionKey,
  type UserRole,
} from '../types.ts';

export const adminRouter = Router();

adminRouter.use(requireAuth);

// --- School Profile (Kop Surat & Pejabat TTD) ---
adminRouter.get('/school-profile', (_req, res) => {
  const profile = db.prepare('SELECT * FROM school_profile WHERE id = 1').get();
  res.json({ profile });
});

adminRouter.put('/school-profile', requireAnyPermission('master_data'), (req: AuthedRequest, res) => {
  const {
    name,
    npsn,
    address,
    phone,
    email,
    website,
    city,
    logo_data_url,
    principal_name,
    principal_nip,
    principal_signature_url,
    treasurer_name,
    treasurer_nip,
    treasurer_signature_url,
    stamp_url,
  } = req.body as Record<string, string | undefined>;

  const validateImageDataUrl = (val?: string) => {
    if (!val) return '';
    if (val.startsWith('data:image/png;base64,') || val.startsWith('data:image/jpeg;base64,')) {
      if (val.length > 2_500_000) {
        throw new Error('Ukuran gambar terlalu besar (maksimal ~1.8 MB).');
      }
      return val;
    }
    return '';
  };

  try {
    const safeLogo = validateImageDataUrl(logo_data_url);
    const safePrincipalSig = validateImageDataUrl(principal_signature_url);
    const safeTreasurerSig = validateImageDataUrl(treasurer_signature_url);
    const safeStamp = validateImageDataUrl(stamp_url);

    db.prepare(`
      UPDATE school_profile SET
        name = ?, npsn = ?, address = ?, phone = ?, email = ?, website = ?, city = ?,
        logo_data_url = ?, principal_name = ?, principal_nip = ?, principal_signature_url = ?,
        treasurer_name = ?, treasurer_nip = ?, treasurer_signature_url = ?, stamp_url = ?,
        updated_at = datetime('now')
      WHERE id = 1
    `).run(
      (name || '').trim(),
      (npsn || '').trim(),
      (address || '').trim(),
      (phone || '').trim(),
      (email || '').trim(),
      (website || '').trim(),
      (city || '').trim(),
      safeLogo,
      (principal_name || '').trim(),
      (principal_nip || '').trim(),
      safePrincipalSig,
      (treasurer_name || '').trim(),
      (treasurer_nip || '').trim(),
      safeTreasurerSig,
      safeStamp
    );

    logActivity(
      req.user!,
      'PROFIL_SEKOLAH',
      'UPDATE',
      `Memperbarui profil & kop surat (${(name || '').trim() || 'kosong'})`
    );
    const updated = db.prepare('SELECT * FROM school_profile WHERE id = 1').get();
    res.json({ profile: updated });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : 'Format gambar tidak valid.' });
  }
});

// --- Users & Dynamic RBAC Permissions ---
adminRouter.get('/admin/users', requireAnyPermission('user_management'), (_req, res) => {
  const users = db
    .prepare(
      'SELECT id, name, email, role, campus_scope, nip_niy, is_active, created_at FROM users ORDER BY id ASC'
    )
    .all() as Array<{
    id: number;
    name: string;
    email: string;
    role: UserRole;
    campus_scope: number | null;
    nip_niy: string;
    is_active: number;
    created_at: string;
  }>;

  const permStmt = db.prepare('SELECT permission_key FROM user_permissions WHERE user_id = ?');
  const enriched = users.map((u) => ({
    ...u,
    permissions: (permStmt.all(u.id) as Array<{ permission_key: PermissionKey }>).map(
      (p) => p.permission_key
    ),
  }));

  res.json({ users: enriched });
});

adminRouter.post('/admin/users', requireAnyPermission('user_management'), (req: AuthedRequest, res) => {
  const { name, email, password, role, campus_scope, nip_niy, permissions } = req.body as {
    name?: string;
    email?: string;
    password?: string;
    role?: UserRole;
    campus_scope?: number | null;
    nip_niy?: string;
    permissions?: PermissionKey[];
  };

  if (!name?.trim() || !email?.trim() || !password || password.length < 8 || !role) {
    res.status(400).json({ error: 'Nama, email, peran, dan kata sandi (minimal 8 karakter) wajib diisi.' });
    return;
  }

  if (!Object.keys(DEFAULT_ROLE_PERMISSIONS).includes(role)) {
    res.status(400).json({ error: 'Peran pengguna tidak valid.' });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const exists = db.prepare('SELECT id FROM users WHERE email = ?').get(normalizedEmail);
  if (exists) {
    res.status(409).json({ error: 'Email sudah terdaftar pada akun lain.' });
    return;
  }

  const effectiveScope =
    role === 'bendahara_spp_1' ? 1 : role === 'bendahara_spp_2' ? 2 : campus_scope ?? null;

  const permsToSet = Array.isArray(permissions) && permissions.length > 0
    ? permissions.filter((p) => ALL_PERMISSIONS.includes(p))
    : DEFAULT_ROLE_PERMISSIONS[role];

  const { hash, salt } = hashPassword(password);

  const createdId = db.transaction(() => {
    const info = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, password_salt, role, campus_scope, nip_niy, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
      )
      .run(name.trim(), normalizedEmail, hash, salt, role, effectiveScope, (nip_niy || '').trim());

    const uid = Number(info.lastInsertRowid);
    const insPerm = db.prepare('INSERT INTO user_permissions (user_id, permission_key) VALUES (?, ?)');
    for (const p of permsToSet) {
      insPerm.run(uid, p);
    }
    return uid;
  })();

  logActivity(req.user!, 'USER_RBAC', 'CREATE_USER', `Menambah akun ${normalizedEmail} (${role})`);
  res.status(201).json({ id: createdId });
});

adminRouter.put('/admin/users/:id', requireAnyPermission('user_management'), (req: AuthedRequest, res) => {
  const userId = Number(req.params.id);
  const { name, email, role, campus_scope, nip_niy, is_active, password, reset_permissions_to_default } = req.body as {
    name?: string;
    email?: string;
    role?: UserRole;
    campus_scope?: number | null;
    nip_niy?: string;
    is_active?: number;
    password?: string;
    reset_permissions_to_default?: boolean;
  };

  const target = db.prepare('SELECT id, email, role FROM users WHERE id = ?').get(userId) as
    | { id: number; email: string; role: UserRole }
    | undefined;

  if (!target) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }

  if (target.id === req.user!.id && is_active === 0) {
    res.status(400).json({ error: 'Tidak dapat menonaktifkan akun Super Admin yang sedang aktif digunakan.' });
    return;
  }

  const normalizedEmail = email?.trim().toLowerCase();
  if (normalizedEmail && normalizedEmail !== target.email) {
    const dup = db.prepare('SELECT id FROM users WHERE email = ? AND id != ?').get(normalizedEmail, userId);
    if (dup) {
      res.status(409).json({ error: 'Email tersebut sudah digunakan oleh akun lain.' });
      return;
    }
  }

  if (password !== undefined && password !== '' && password.length < 8) {
    res.status(400).json({ error: 'Kata sandi baru minimal 8 karakter.' });
    return;
  }

  const nextRole =
    target.id === req.user!.id
      ? target.role
      : role && Object.keys(DEFAULT_ROLE_PERMISSIONS).includes(role)
        ? role
        : target.role;
  const effectiveScope =
    nextRole === 'bendahara_spp_1' ? 1 : nextRole === 'bendahara_spp_2' ? 2 : campus_scope ?? null;

  db.transaction(() => {
    db.prepare(
      'UPDATE users SET name = COALESCE(?, name), email = COALESCE(?, email), role = ?, campus_scope = ?, nip_niy = COALESCE(?, nip_niy), is_active = COALESCE(?, is_active) WHERE id = ?'
    ).run(
      name?.trim() || null,
      normalizedEmail || null,
      nextRole,
      effectiveScope,
      nip_niy !== undefined ? nip_niy.trim() : null,
      is_active ?? null,
      userId
    );

    if (password && password.length >= 8) {
      const { hash, salt } = hashPassword(password);
      db.prepare('UPDATE users SET password_hash = ?, password_salt = ? WHERE id = ?').run(hash, salt, userId);
    }

    if (reset_permissions_to_default) {
      db.prepare('DELETE FROM user_permissions WHERE user_id = ?').run(userId);
      const ins = db.prepare('INSERT INTO user_permissions (user_id, permission_key) VALUES (?, ?)');
      for (const perm of DEFAULT_ROLE_PERMISSIONS[nextRole]) {
        ins.run(userId, perm);
      }
    }
  })();

  logActivity(
    req.user!,
    'USER_RBAC',
    password ? 'EDIT_RESET_USER' : 'UPDATE_USER',
    `Memperbarui akun ${normalizedEmail || target.email}${password ? ' (termasuk reset sandi)' : ''}`
  );
  res.json({ ok: true });
});

adminRouter.put(
  '/admin/users/:id/permissions',
  requireAnyPermission('user_management'),
  (req: AuthedRequest, res) => {
    const userId = Number(req.params.id);
    const { permissions } = req.body as { permissions?: PermissionKey[] };

    const target = db.prepare('SELECT id, email, role FROM users WHERE id = ?').get(userId) as
      | { id: number; email: string; role: UserRole }
      | undefined;

    if (!target) {
      res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
      return;
    }

    if (target.role === 'super_admin') {
      res.status(400).json({ error: 'Super Admin selalu memiliki seluruh hak akses sistem.' });
      return;
    }

    const validPerms = Array.isArray(permissions)
      ? Array.from(new Set(permissions.filter((p) => ALL_PERMISSIONS.includes(p))))
      : [];

    db.transaction(() => {
      db.prepare('DELETE FROM user_permissions WHERE user_id = ?').run(userId);
      const ins = db.prepare('INSERT INTO user_permissions (user_id, permission_key) VALUES (?, ?)');
      for (const p of validPerms) {
        ins.run(userId, p);
      }
    })();

    logActivity(
      req.user!,
      'USER_RBAC',
      'UPDATE_PERMISSIONS',
      `Mengubah hak akses ${target.email} menjadi [${validPerms.join(', ')}]`
    );
    res.json({ permissions: validPerms });
  }
);

adminRouter.delete('/admin/users/:id', requireAnyPermission('user_management'), (req: AuthedRequest, res) => {
  const userId = Number(req.params.id);
  if (userId === req.user!.id) {
    res.status(400).json({ error: 'Tidak dapat menghapus akun sendiri.' });
    return;
  }
  const target = db.prepare('SELECT email FROM users WHERE id = ?').get(userId) as { email: string } | undefined;
  if (!target) {
    res.status(404).json({ error: 'Pengguna tidak ditemukan.' });
    return;
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  logActivity(req.user!, 'USER_RBAC', 'DELETE_USER', `Menghapus akun ${target.email}`);
  res.json({ ok: true });
});

// --- Activity Logs ---
adminRouter.get('/admin/logs', requireAnyPermission('user_management', 'master_data'), (_req, res) => {
  const logs = db.prepare('SELECT * FROM activity_logs ORDER BY id DESC LIMIT 120').all();
  res.json({ logs });
});

// --- Master Data: Campuses, Academic Years, Majors, Classes ---
adminRouter.get('/master/metadata', (req: AuthedRequest, res) => {
  const campuses = db.prepare('SELECT * FROM campuses ORDER BY id ASC').all();
  const academicYears = db.prepare('SELECT * FROM academic_years ORDER BY name DESC').all();
  const majors = db.prepare('SELECT * FROM majors ORDER BY code ASC').all();

  const user = req.user!;
  let classesQuery = `
    SELECT c.*, cam.name as campus_name, m.code as major_code, m.name as major_name, ay.name as academic_year_name
    FROM classes c
    JOIN campuses cam ON c.campus_id = cam.id
    JOIN majors m ON c.major_id = m.id
    JOIN academic_years ay ON c.academic_year_id = ay.id
  `;
  const params: unknown[] = [];

  if (
    user.role !== 'super_admin' &&
    user.campus_scope !== null &&
    !hasPermission(user, 'ppdb') &&
    !hasPermission(user, 'pengembangan') &&
    !hasPermission(user, 'laporan')
  ) {
    classesQuery += ' WHERE c.campus_id = ?';
    params.push(user.campus_scope);
  }
  classesQuery += ' ORDER BY c.campus_id ASC, c.grade_level ASC, c.name ASC';
  const classes = db.prepare(classesQuery).all(...params);

  res.json({ campuses, academicYears, majors, classes });
});

adminRouter.post('/master/academic-years', requireAnyPermission('master_data'), (req: AuthedRequest, res) => {
  const { name, is_active } = req.body as { name?: string; is_active?: boolean };
  if (!name?.trim()) {
    res.status(400).json({ error: 'Nama tahun ajaran wajib diisi (contoh: 2027/2028).' });
    return;
  }

  try {
    const id = db.transaction(() => {
      if (is_active) {
        db.prepare('UPDATE academic_years SET is_active = 0').run();
      }
      const info = db
        .prepare('INSERT INTO academic_years (name, is_active) VALUES (?, ?)')
        .run(name.trim(), is_active ? 1 : 0);
      return Number(info.lastInsertRowid);
    })();
    logActivity(req.user!, 'MASTER_DATA', 'CREATE_TA', `Menambah Tahun Ajaran ${name.trim()}`);
    res.status(201).json({ id });
  } catch {
    res.status(409).json({ error: 'Tahun ajaran tersebut sudah ada.' });
  }
});

adminRouter.put('/master/academic-years/:id/activate', requireAnyPermission('master_data'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  db.transaction(() => {
    db.prepare('UPDATE academic_years SET is_active = 0').run();
    db.prepare('UPDATE academic_years SET is_active = 1 WHERE id = ?').run(id);
  })();
  logActivity(req.user!, 'MASTER_DATA', 'ACTIVATE_TA', `Mengaktifkan Tahun Ajaran ID ${id}`);
  res.json({ ok: true });
});

adminRouter.post('/master/majors', requireAnyPermission('master_data'), (req: AuthedRequest, res) => {
  const { code, name } = req.body as { code?: string; name?: string };
  if (!code?.trim() || !name?.trim()) {
    res.status(400).json({ error: 'Kode dan nama jurusan wajib diisi.' });
    return;
  }
  try {
    const info = db
      .prepare('INSERT INTO majors (code, name) VALUES (?, ?)')
      .run(code.trim().toUpperCase(), name.trim());
    logActivity(req.user!, 'MASTER_DATA', 'CREATE_MAJOR', `Menambah jurusan ${code.trim().toUpperCase()}`);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch {
    res.status(409).json({ error: 'Kode jurusan sudah terdaftar.' });
  }
});

adminRouter.put('/master/majors/:id', requireAnyPermission('master_data'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { code, name } = req.body as { code?: string; name?: string };
  if (!code?.trim() || !name?.trim()) {
    res.status(400).json({ error: 'Kode dan nama jurusan wajib diisi.' });
    return;
  }
  try {
    db.prepare('UPDATE majors SET code = ?, name = ? WHERE id = ?').run(
      code.trim().toUpperCase(),
      name.trim(),
      id
    );
    logActivity(req.user!, 'MASTER_DATA', 'UPDATE_MAJOR', `Memperbarui jurusan ${code.trim().toUpperCase()}`);
    res.json({ ok: true });
  } catch {
    res.status(409).json({ error: 'Kode jurusan sudah digunakan.' });
  }
});

adminRouter.delete('/master/majors/:id', requireAnyPermission('master_data'), (req: AuthedRequest, res) => {
  try {
    db.prepare('DELETE FROM majors WHERE id = ?').run(Number(req.params.id));
    logActivity(req.user!, 'MASTER_DATA', 'DELETE_MAJOR', `Menghapus jurusan ID ${req.params.id}`);
    res.json({ ok: true });
  } catch {
    res.status(409).json({ error: 'Jurusan sedang dipakai oleh data kelas atau siswa.' });
  }
});

adminRouter.post('/master/classes', requireAnyPermission('master_data'), (req: AuthedRequest, res) => {
  const { name, grade_level, campus_id, major_id, academic_year_id } = req.body as {
    name?: string;
    grade_level?: string;
    campus_id?: number;
    major_id?: number;
    academic_year_id?: number;
  };
  if (!name?.trim() || !grade_level?.trim() || !campus_id || !major_id || !academic_year_id) {
    res.status(400).json({ error: 'Semua field data kelas wajib diisi.' });
    return;
  }
  try {
    const info = db
      .prepare(
        'INSERT INTO classes (name, grade_level, campus_id, major_id, academic_year_id) VALUES (?, ?, ?, ?, ?)'
      )
      .run(name.trim(), grade_level.trim(), campus_id, major_id, academic_year_id);
    logActivity(req.user!, 'MASTER_DATA', 'CREATE_CLASS', `Menambah kelas ${name.trim()}`);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch {
    res.status(409).json({ error: 'Nama kelas sudah ada di kampus & tahun ajaran tersebut.' });
  }
});

adminRouter.put('/master/classes/:id', requireAnyPermission('master_data'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const { name, grade_level, campus_id, major_id, academic_year_id } = req.body as {
    name?: string;
    grade_level?: string;
    campus_id?: number;
    major_id?: number;
    academic_year_id?: number;
  };
  if (!name?.trim() || !grade_level?.trim() || !campus_id || !major_id || !academic_year_id) {
    res.status(400).json({ error: 'Semua field data kelas wajib diisi.' });
    return;
  }
  try {
    db.prepare(
      'UPDATE classes SET name = ?, grade_level = ?, campus_id = ?, major_id = ?, academic_year_id = ? WHERE id = ?'
    ).run(name.trim(), grade_level.trim(), campus_id, major_id, academic_year_id, id);
    logActivity(req.user!, 'MASTER_DATA', 'UPDATE_CLASS', `Memperbarui kelas ${name.trim()}`);
    res.json({ ok: true });
  } catch {
    res.status(409).json({ error: 'Nama kelas sudah ada di kampus & tahun ajaran tersebut.' });
  }
});

adminRouter.delete('/master/classes/:id', requireAnyPermission('master_data'), (req: AuthedRequest, res) => {
  try {
    db.prepare('DELETE FROM classes WHERE id = ?').run(Number(req.params.id));
    logActivity(req.user!, 'MASTER_DATA', 'DELETE_CLASS', `Menghapus kelas ID ${req.params.id}`);
    res.json({ ok: true });
  } catch {
    res.status(409).json({ error: 'Kelas tidak dapat dihapus karena masih memiliki siswa terdaftar.' });
  }
});

// --- Students CRUD with Strict Campus Isolation ---
adminRouter.get('/students', (req: AuthedRequest, res) => {
  const user = req.user!;
  const { campus_id, major_id, class_id, enrollment_status, search } = req.query as Record<
    string,
    string | undefined
  >;

  const where: string[] = [];
  const params: unknown[] = [];

  // Enforce strict campus isolation if user only has single-campus SPP scope (and no global module)
  const hasGlobalScope =
    user.role === 'super_admin' ||
    hasPermission(user, 'master_data') ||
    hasPermission(user, 'ppdb') ||
    hasPermission(user, 'pengembangan');

  if (!hasGlobalScope && user.campus_scope !== null) {
    where.push('s.campus_id = ?');
    params.push(user.campus_scope);
  } else if (campus_id && campus_id !== 'ALL') {
    where.push('s.campus_id = ?');
    params.push(Number(campus_id));
  }

  if (major_id && major_id !== 'ALL') {
    where.push('s.major_id = ?');
    params.push(Number(major_id));
  }
  if (class_id && class_id !== 'ALL') {
    where.push('s.class_id = ?');
    params.push(Number(class_id));
  }
  if (enrollment_status && enrollment_status !== 'ALL') {
    where.push('s.enrollment_status = ?');
    params.push(enrollment_status);
  }
  if (search?.trim()) {
    where.push('(s.nisn LIKE ? OR s.full_name LIKE ?)');
    params.push(`%${search.trim()}%`, `%${search.trim()}%`);
  }

  const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
  const rows = db
    .prepare(
      `SELECT s.*, cam.name as campus_name, m.code as major_code, m.name as major_name,
              c.name as class_name, c.grade_level, ay.name as academic_year_name
       FROM students s
       JOIN campuses cam ON s.campus_id = cam.id
       JOIN majors m ON s.major_id = m.id
       JOIN classes c ON s.class_id = c.id
       JOIN academic_years ay ON s.academic_year_id = ay.id
       ${whereClause}
       ORDER BY s.campus_id ASC, c.name ASC, s.full_name ASC`
    )
    .all(...params);

  res.json({ students: rows });
});

adminRouter.post('/students', requireAnyPermission('master_data', 'ppdb'), (req: AuthedRequest, res) => {
  const {
    nisn,
    full_name,
    gender = 'L',
    campus_id,
    major_id,
    class_id,
    academic_year_id,
    enrollment_status = 'AKTIF',
    parent_name = '',
    parent_phone = '',
  } = req.body as Record<string, unknown>;

  if (!String(nisn || '').trim() || !String(full_name || '').trim() || !campus_id || !major_id || !class_id || !academic_year_id) {
    res.status(400).json({ error: 'NISN, nama lengkap, kampus, jurusan, kelas, dan tahun ajaran wajib diisi.' });
    return;
  }

  try {
    const info = db
      .prepare(
        `INSERT INTO students (
          nisn, full_name, gender, campus_id, major_id, class_id, academic_year_id,
          enrollment_status, parent_name, parent_phone
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        String(nisn).trim(),
        String(full_name).trim(),
        gender === 'P' ? 'P' : 'L',
        Number(campus_id),
        Number(major_id),
        Number(class_id),
        Number(academic_year_id),
        ['PPDB', 'AKTIF', 'LULUS'].includes(String(enrollment_status)) ? String(enrollment_status) : 'AKTIF',
        String(parent_name || '').trim(),
        String(parent_phone || '').trim()
      );
    logActivity(req.user!, 'MASTER_SISWA', 'CREATE_STUDENT', `Menambah siswa ${String(full_name).trim()} (${String(nisn).trim()})`);
    res.status(201).json({ id: Number(info.lastInsertRowid) });
  } catch {
    res.status(409).json({ error: 'NISN sudah terdaftar pada siswa lain.' });
  }
});

adminRouter.put('/students/:id', requireAnyPermission('master_data', 'ppdb'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const {
    nisn,
    full_name,
    gender,
    campus_id,
    major_id,
    class_id,
    academic_year_id,
    enrollment_status,
    parent_name,
    parent_phone,
  } = req.body as Record<string, unknown>;

  const existing = db.prepare('SELECT id FROM students WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Data siswa tidak ditemukan.' });
    return;
  }

  try {
    db.transaction(() => {
      db.prepare(
        `UPDATE students SET
          nisn = COALESCE(?, nisn),
          full_name = COALESCE(?, full_name),
          gender = COALESCE(?, gender),
          campus_id = COALESCE(?, campus_id),
          major_id = COALESCE(?, major_id),
          class_id = COALESCE(?, class_id),
          academic_year_id = COALESCE(?, academic_year_id),
          enrollment_status = COALESCE(?, enrollment_status),
          parent_name = COALESCE(?, parent_name),
          parent_phone = COALESCE(?, parent_phone)
         WHERE id = ?`
      ).run(
        nisn ? String(nisn).trim() : null,
        full_name ? String(full_name).trim() : null,
        gender ? (gender === 'P' ? 'P' : 'L') : null,
        campus_id ? Number(campus_id) : null,
        major_id ? Number(major_id) : null,
        class_id ? Number(class_id) : null,
        academic_year_id ? Number(academic_year_id) : null,
        enrollment_status ? String(enrollment_status) : null,
        parent_name !== undefined ? String(parent_name).trim() : null,
        parent_phone !== undefined ? String(parent_phone).trim() : null,
        id
      );

      if (campus_id) {
        const nextCampus = Number(campus_id);
        db.prepare('UPDATE invoices SET campus_id = ? WHERE student_id = ?').run(nextCampus, id);
        db.prepare('UPDATE payments SET campus_id = ? WHERE student_id = ?').run(nextCampus, id);
      }
    })();

    logActivity(req.user!, 'MASTER_SISWA', 'UPDATE_STUDENT', `Memperbarui siswa ID ${id}`);
    res.json({ ok: true });
  } catch {
    res.status(409).json({ error: 'NISN bentrok dengan data siswa lain.' });
  }
});

adminRouter.post('/students/:id/reset-unpaid', requireAnyPermission('master_data'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const student = db.prepare('SELECT id, full_name, nisn FROM students WHERE id = ?').get(id) as
    | { id: number; full_name: string; nisn: string }
    | undefined;
  if (!student) {
    res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    return;
  }

  const deletedCount = db.transaction(() => {
    const unpaidPpdb = db
      .prepare("SELECT COUNT(*) as c FROM invoices WHERE student_id = ? AND category = 'PPDB_SERAGAM' AND paid_amount = 0")
      .get(id) as { c: number };
    const paidPpdb = db
      .prepare("SELECT COUNT(*) as c FROM invoices WHERE student_id = ? AND category = 'PPDB_SERAGAM' AND paid_amount > 0")
      .get(id) as { c: number };

    if (unpaidPpdb.c > 0 && paidPpdb.c === 0) {
      db.prepare('DELETE FROM ppdb_uniform_orders WHERE student_id = ?').run(id);
      db.prepare('DELETE FROM ppdb_scholarships WHERE student_id = ?').run(id);
    }

    const delRes = db.prepare('DELETE FROM invoices WHERE student_id = ? AND paid_amount = 0').run(id);
    return delRes.changes;
  })();

  logActivity(
    req.user!,
    'MASTER_SISWA',
    'RESET_STUDENT_BILLS',
    `Mereset ${deletedCount} tagihan belum dibayar milik ${student.full_name} (${student.nisn})`
  );
  res.json({ ok: true, deletedCount });
});

adminRouter.delete('/students/:id', requireAnyPermission('master_data'), (req: AuthedRequest, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare('SELECT full_name, nisn FROM students WHERE id = ?').get(id) as
    | { full_name: string; nisn: string }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Siswa tidak ditemukan.' });
    return;
  }
  db.prepare('DELETE FROM students WHERE id = ?').run(id);
  logActivity(req.user!, 'MASTER_SISWA', 'DELETE_STUDENT', `Menghapus siswa ${existing.full_name} (${existing.nisn})`);
  res.json({ ok: true });
});
