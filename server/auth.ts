import 'dotenv/config';
import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';
import type { AuthUser, PermissionKey, UserRole } from './types.ts';

const TOKEN_SECRET = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, storedHash: string, salt: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(storedHash, 'hex');
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

interface TokenPayload {
  uid: number;
  exp: number;
}

export function signAuthToken(userId: number): string {
  const payload: TokenPayload = {
    uid: userId,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyAuthToken(token: string): TokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, providedSig] = parts;
  const expectedSig = crypto.createHmac('sha256', TOKEN_SECRET).update(encoded).digest('base64url');

  const sigBuf = Buffer.from(providedSig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!parsed.uid || !parsed.exp || Date.now() > parsed.exp) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function loadUserWithPermissions(userId: number): AuthUser | null {
  const row = db
    .prepare(
      'SELECT id, name, email, role, campus_scope, nip_niy, is_active FROM users WHERE id = ?'
    )
    .get(userId) as
    | {
        id: number;
        name: string;
        email: string;
        role: UserRole;
        campus_scope: number | null;
        nip_niy: string | null;
        is_active: number;
      }
    | undefined;

  if (!row || row.is_active !== 1) return null;

  const permRows = db
    .prepare('SELECT permission_key FROM user_permissions WHERE user_id = ?')
    .all(row.id) as Array<{ permission_key: PermissionKey }>;

  return {
    ...row,
    permissions: permRows.map((p) => p.permission_key),
  };
}

export interface AuthedRequest extends Request {
  user?: AuthUser;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Autentikasi diperlukan. Silakan login terlebih dahulu.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const payload = verifyAuthToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Sesi login tidak valid atau telah kedaluwarsa.' });
    return;
  }
  const user = loadUserWithPermissions(payload.uid);
  if (!user) {
    res.status(401).json({ error: 'Akun pengguna tidak ditemukan atau dinonaktifkan.' });
    return;
  }
  req.user = user;
  next();
}

export function hasPermission(user: AuthUser, perm: PermissionKey): boolean {
  if (user.role === 'super_admin') return true;
  return user.permissions.includes(perm);
}

export function requireAnyPermission(...perms: PermissionKey[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const user = req.user;
    if (!user) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (user.role === 'super_admin' || perms.some((p) => user.permissions.includes(p))) {
      next();
      return;
    }
    res.status(403).json({
      error: `Akses ditolak. Akun Anda tidak memiliki hak akses modul (${perms.join(' / ')}).`,
    });
  };
}

export function checkInvoiceAccess(
  user: AuthUser,
  category: string,
  campusId: number
): { allowed: boolean; reason?: string } {
  if (user.role === 'super_admin') return { allowed: true };

  if (category === 'PPDB_SERAGAM') {
    if (!hasPermission(user, 'ppdb')) {
      return { allowed: false, reason: 'Akses modul PPDB tidak dimiliki akun ini.' };
    }
    return { allowed: true };
  }

  if (category === 'PENGEMBANGAN') {
    if (!hasPermission(user, 'pengembangan')) {
      return { allowed: false, reason: 'Akses modul Pengembangan tidak dimiliki akun ini.' };
    }
    return { allowed: true };
  }

  if (category === 'SPP') {
    if (campusId === 1) {
      if (hasPermission(user, 'spp_kampus_1') && (user.campus_scope === null || user.campus_scope === 1)) {
        return { allowed: true };
      }
      return { allowed: false, reason: 'Akses SPP Kampus 1 dibatasi hanya untuk Bendahara SPP Kampus 1.' };
    }
    if (campusId === 2) {
      if (hasPermission(user, 'spp_kampus_2') && (user.campus_scope === null || user.campus_scope === 2)) {
        return { allowed: true };
      }
      return { allowed: false, reason: 'Akses SPP Kampus 2 dibatasi hanya untuk Bendahara SPP Kampus 2.' };
    }
  }

  return { allowed: false, reason: 'Kategori tagihan atau lokasi kampus tidak valid.' };
}

export function logActivity(
  user: AuthUser,
  moduleName: string,
  action: string,
  targetSummary: string
): void {
  db.prepare(
    'INSERT INTO activity_logs (user_id, user_name, user_role, action, module, target_summary) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(user.id, user.name, user.role, action, moduleName, targetSummary);
}
