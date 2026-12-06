import { Router, type Request } from 'express';
import { db, seedSampleAcademicAndFinanceData } from '../db.ts';
import {
  hashPassword,
  loadUserWithPermissions,
  logActivity,
  requireAuth,
  signAuthToken,
  verifyPassword,
  type AuthedRequest,
} from '../auth.ts';
import { DEFAULT_ROLE_PERMISSIONS, type UserRole } from '../types.ts';

export const authRouter = Router();

interface RateLimitEntry {
  count: number;
  resetAt: number;
}

const RATE_WINDOW_MS = 15 * 60 * 1000;
const MAX_LOGIN_FAILURES = 10;
const MAX_SETUP_ATTEMPTS = 5;
const authRateMap = new Map<string, RateLimitEntry>();

function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    return fwd.split(',')[0].trim();
  }
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function checkRateLimit(key: string, maxAttempts: number): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const entry = authRateMap.get(key);
  if (!entry || now > entry.resetAt) {
    return { allowed: true, retryAfterSec: 0 };
  }
  if (entry.count >= maxAttempts) {
    return { allowed: false, retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }
  return { allowed: true, retryAfterSec: 0 };
}

function recordFailure(key: string): void {
  const now = Date.now();
  const entry = authRateMap.get(key);
  if (!entry || now > entry.resetAt) {
    authRateMap.set(key, { count: 1, resetAt: now + RATE_WINDOW_MS });
  } else {
    entry.count += 1;
  }
  if (authRateMap.size > 5000) {
    for (const [k, v] of authRateMap.entries()) {
      if (now > v.resetAt) authRateMap.delete(k);
    }
  }
}

function clearRateLimit(key: string): void {
  authRateMap.delete(key);
}

authRouter.get('/status', (_req, res) => {
  const adminCount = (
    db.prepare("SELECT COUNT(*) as c FROM users WHERE role = 'super_admin'").get() as { c: number }
  ).c;

  const profile = db
    .prepare('SELECT name, logo_data_url FROM school_profile WHERE id = 1')
    .get() as { name: string; logo_data_url: string } | undefined;

  res.json({
    initialized: adminCount > 0,
    schoolName: profile?.name || '',
    schoolLogoUrl: profile?.logo_data_url || '',
  });
});

authRouter.post('/setup', (req, res) => {
  const setupKey = `setup:${getClientIp(req)}`;
  const rate = checkRateLimit(setupKey, MAX_SETUP_ATTEMPTS);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    res.status(429).json({
      error: `Terlalu banyak percobaan aktivasi. Silakan coba lagi dalam ${Math.ceil(rate.retryAfterSec / 60)} menit.`,
    });
    return;
  }

  const existingAdmin = db.prepare("SELECT id FROM users WHERE role = 'super_admin'").get();
  if (existingAdmin) {
    recordFailure(setupKey);
    res.status(409).json({
      error: 'Sistem sudah diinisialisasi. Silakan login menggunakan akun Super Admin yang telah dibuat.',
    });
    return;
  }

  const {
    name,
    email,
    password,
    createDefaultTreasurers = false,
    includeSampleData = false,
  } = req.body as {
    name?: string;
    email?: string;
    password?: string;
    createDefaultTreasurers?: boolean;
    includeSampleData?: boolean;
  };

  if (!name?.trim() || !email?.trim() || !password || password.length < 8) {
    recordFailure(setupKey);
    res.status(400).json({
      error: 'Nama lengkap, email valid, dan kata sandi minimal 8 karakter wajib diisi.',
    });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();

  const runSetup = db.transaction(() => {
    const { hash, salt } = hashPassword(password);
    const adminRes = db
      .prepare(
        `INSERT INTO users (name, email, password_hash, password_salt, role, campus_scope, nip_niy, is_active)
         VALUES (?, ?, ?, ?, 'super_admin', NULL, '', 1)`
      )
      .run(name.trim(), normalizedEmail, hash, salt);

    const adminId = Number(adminRes.lastInsertRowid);
    const insertPerm = db.prepare('INSERT INTO user_permissions (user_id, permission_key) VALUES (?, ?)');
    for (const perm of DEFAULT_ROLE_PERMISSIONS.super_admin) {
      insertPerm.run(adminId, perm);
    }

    if (createDefaultTreasurers) {
      const treasurers: Array<{
        name: string;
        email: string;
        role: UserRole;
        campusScope: number | null;
      }> = [
        {
          name: 'Bendahara PPDB',
          email: 'bendahara.ppdb@sekolah.sch.id',
          role: 'bendahara_ppdb',
          campusScope: null,
        },
        {
          name: 'Bendahara SPP Kampus 1',
          email: 'bendahara.spp1@sekolah.sch.id',
          role: 'bendahara_spp_1',
          campusScope: 1,
        },
        {
          name: 'Bendahara SPP Kampus 2',
          email: 'bendahara.spp2@sekolah.sch.id',
          role: 'bendahara_spp_2',
          campusScope: 2,
        },
        {
          name: 'Bendahara Pengembangan',
          email: 'bendahara.pengembangan@sekolah.sch.id',
          role: 'bendahara_pengembangan',
          campusScope: null,
        },
      ];

      const insertUser = db.prepare(
        `INSERT INTO users (name, email, password_hash, password_salt, role, campus_scope, nip_niy, is_active)
         VALUES (?, ?, ?, ?, ?, ?, '', 1)`
      );

      for (const tr of treasurers) {
        const creds = hashPassword(password);
        const uRes = insertUser.run(
          tr.name,
          tr.email,
          creds.hash,
          creds.salt,
          tr.role,
          tr.campusScope
        );
        const uid = Number(uRes.lastInsertRowid);
        for (const perm of DEFAULT_ROLE_PERMISSIONS[tr.role]) {
          insertPerm.run(uid, perm);
        }
      }
    }

    if (includeSampleData) {
      seedSampleAcademicAndFinanceData(adminId);
    }

    return adminId;
  });

  const adminId = runSetup();
  clearRateLimit(setupKey);
  const user = loadUserWithPermissions(adminId);
  if (user) {
    logActivity(user, 'AUTH', 'SETUP_SISTEM', `Inisialisasi Super Admin (${user.email})`);
  }
  const token = signAuthToken(adminId);

  res.status(201).json({ token, user });
});

authRouter.post('/login', (req, res) => {
  const { email, password } = req.body as { email?: string; password?: string };
  if (!email?.trim() || !password) {
    res.status(400).json({ error: 'Email dan kata sandi wajib diisi.' });
    return;
  }

  const normalizedEmail = email.trim().toLowerCase();
  const rateKey = `login:${getClientIp(req)}:${normalizedEmail}`;
  const rate = checkRateLimit(rateKey, MAX_LOGIN_FAILURES);
  if (!rate.allowed) {
    res.setHeader('Retry-After', String(rate.retryAfterSec));
    res.status(429).json({
      error: `Terlalu banyak percobaan login gagal. Coba lagi dalam ${Math.ceil(rate.retryAfterSec / 60)} menit.`,
    });
    return;
  }

  const row = db
    .prepare('SELECT id, password_hash, password_salt, is_active FROM users WHERE email = ?')
    .get(normalizedEmail) as
    | { id: number; password_hash: string; password_salt: string; is_active: number }
    | undefined;

  if (!row || !verifyPassword(password, row.password_hash, row.password_salt)) {
    recordFailure(rateKey);
    res.status(401).json({ error: 'Email atau kata sandi salah.' });
    return;
  }

  if (row.is_active !== 1) {
    recordFailure(rateKey);
    res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan oleh Super Admin.' });
    return;
  }

  const user = loadUserWithPermissions(row.id);
  if (!user) {
    res.status(401).json({ error: 'Gagal memuat data pengguna.' });
    return;
  }

  clearRateLimit(rateKey);
  logActivity(user, 'AUTH', 'LOGIN', `Login sebagai ${user.role}`);
  const token = signAuthToken(user.id);
  res.json({ token, user });
});

authRouter.get('/me', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});
