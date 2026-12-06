import React, { useEffect, useState } from 'react';
import { KeyRound, Pencil, RotateCcw, Shield, Trash2, UserPlus } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import { formatIndonesianDate, PERMISSION_DISPLAY, ROLE_DISPLAY } from '../lib/formatters';
import type { ActivityLog, AuthUser, PermissionKey, UserRole } from '../types';

const ALL_PERM_KEYS: PermissionKey[] = [
  'ppdb',
  'spp_kampus_1',
  'spp_kampus_2',
  'pengembangan',
  'laporan',
  'import_excel',
  'master_data',
  'user_management',
];

export const AdminUsersView: React.FC<{ currentUser: AuthUser }> = ({ currentUser }) => {
  const [subTab, setSubTab] = useState<'users' | 'logs'>('users');
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Create User Modal
  const [showAdd, setShowAdd] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<UserRole>('bendahara_pengembangan');
  const [newNip, setNewNip] = useState('');

  // Edit / Reset User Modal
  const [editTarget, setEditTarget] = useState<AuthUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRole, setEditRole] = useState<UserRole>('bendahara_ppdb');
  const [editNip, setEditNip] = useState('');
  const [editIsActive, setEditIsActive] = useState(1);
  const [editNewPassword, setEditNewPassword] = useState('');
  const [resetPermsDefault, setResetPermsDefault] = useState(false);

  const loadData = async () => {
    setLoading(true);
    try {
      const [uRes, lRes] = await Promise.all([
        apiFetch<{ users: AuthUser[] }>('/api/admin/users'),
        apiFetch<{ logs: ActivityLog[] }>('/api/admin/logs'),
      ]);
      setUsers(uRes.users);
      setLogs(lRes.logs);
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Gagal memuat data admin.' });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openEditModal = (u: AuthUser) => {
    setEditTarget(u);
    setEditName(u.name);
    setEditEmail(u.email);
    setEditRole(u.role);
    setEditNip(u.nip_niy || '');
    setEditIsActive(u.is_active);
    setEditNewPassword('');
    setResetPermsDefault(false);
  };

  const handleEditUserSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/users/${editTarget.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editName,
          email: editEmail,
          role: editRole,
          nip_niy: editNip,
          is_active: editTarget.id === currentUser.id ? 1 : editIsActive,
          password: editNewPassword.trim() ? editNewPassword.trim() : undefined,
          reset_permissions_to_default: editTarget.role !== 'super_admin' ? resetPermsDefault : false,
        }),
      });
      const updatedName = editName;
      const hadResetPwd = Boolean(editNewPassword.trim());
      setEditTarget(null);
      setFeedback({
        type: 'ok',
        text: `Data akun ${updatedName} berhasil diperbarui${hadResetPwd ? ' dan kata sandi telah direset' : ''}${
          resetPermsDefault ? ' (hak akses dikembalikan ke default)' : ''
        }.`,
      });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal memperbarui akun.' });
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          name: newName,
          email: newEmail,
          password: newPassword,
          role: newRole,
          nip_niy: newNip,
        }),
      });
      setShowAdd(false);
      setNewName('');
      setNewEmail('');
      setNewPassword('');
      setNewNip('');
      setFeedback({ type: 'ok', text: 'Akun pengguna baru berhasil dibuat.' });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal membuat akun.' });
    }
  };

  const handleTogglePermission = async (targetUser: AuthUser, perm: PermissionKey) => {
    if (targetUser.role === 'super_admin') return;
    setFeedback(null);
    const has = targetUser.permissions.includes(perm);
    const nextPerms = has
      ? targetUser.permissions.filter((p) => p !== perm)
      : [...targetUser.permissions, perm];

    try {
      await apiFetch(`/api/admin/users/${targetUser.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissions: nextPerms }),
      });
      setUsers((prev) =>
        prev.map((u) => (u.id === targetUser.id ? { ...u, permissions: nextPerms } : u))
      );
      setFeedback({
        type: 'ok',
        text: `Hak akses "${PERMISSION_DISPLAY[perm].label}" untuk ${targetUser.name} berhasil ${
          has ? 'dicabut' : 'didelegasikan'
        }.`,
      });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal mengubah permission.' });
    }
  };

  const handleToggleActive = async (targetUser: AuthUser) => {
    if (targetUser.id === currentUser.id) return;
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/users/${targetUser.id}`, {
        method: 'PUT',
        body: JSON.stringify({ is_active: targetUser.is_active === 1 ? 0 : 1 }),
      });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal mengubah status user.' });
    }
  };

  const handleDeleteUser = async (targetUser: AuthUser) => {
    if (targetUser.id === currentUser.id) return;
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/users/${targetUser.id}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: `Akun ${targetUser.email} dihapus.` });
      await loadData();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menghapus user.' });
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Manajemen User & Hak Akses Dinamis (RBAC)</h2>
          <p className="text-sm text-slate-600 mt-1">
            Kelola, edit, reset sandi akun bendahara, dan delegasikan modul fleksibel secara real-time.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              onClick={() => setSubTab('users')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                subTab === 'users' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Akun & Matriks RBAC
            </button>
            <button
              onClick={() => setSubTab('logs')}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                subTab === 'logs' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
              }`}
            >
              Log Aktivitas ({logs.length})
            </button>
          </div>
          <button
            onClick={() => setShowAdd(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" /> Tambah User
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-lg border text-sm ${
            feedback.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-red-50 border-red-200 text-red-700'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {loading ? (
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : subTab === 'users' ? (
        <div className="space-y-4">
          <div className="bg-slate-900 text-slate-100 rounded-xl p-4 flex items-start gap-3 text-xs">
            <Shield className="w-4 h-4 text-teal-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-white">Delegasi Hak Akses Fleksibel:</span> Klik tombol{' '}
              <code className="font-mono text-teal-300">pengembangan</code> untuk mendelegasikan modul Dana Pengembangan, atau klik{' '}
              <code className="font-mono text-teal-300">laporan</code> bila ingin memberi izin <strong className="text-white">Laporan Terpadu</strong> (gabungan semua pos) kepada bendahara terkait. Tanpa izin <code className="font-mono text-teal-300">laporan</code>, bendahara hanya dapat membuat laporan sesuai modul tugasnya masing-masing.
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Pengguna</th>
                    <th className="py-3 px-4">Peran & Cakupan</th>
                    <th className="py-3 px-4">Matriks Hak Akses Dinamis (Klik untuk Toggle)</th>
                    <th className="py-3 px-4 text-right">Status & Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-slate-50/70 align-top">
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900 text-sm">{u.name}</div>
                        <div className="font-mono text-slate-500">{u.email}</div>
                        {u.nip_niy && <div className="text-slate-400 mt-0.5">NIP/NIY: {u.nip_niy}</div>}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-800">{ROLE_DISPLAY[u.role]}</div>
                        <div className="text-slate-500 mt-0.5">
                          {u.campus_scope ? `Isolasi Kampus ${u.campus_scope}` : 'Lintas Kampus'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="flex flex-wrap gap-1.5 max-w-xl">
                          {ALL_PERM_KEYS.map((perm) => {
                            const active = u.role === 'super_admin' || u.permissions.includes(perm);
                            const isPengembangan = perm === 'pengembangan';
                            return (
                              <button
                                key={perm}
                                type="button"
                                disabled={u.role === 'super_admin'}
                                onClick={() => handleTogglePermission(u, perm)}
                                title={PERMISSION_DISPLAY[perm].description}
                                className={`px-2.5 py-1 rounded-md border text-[11px] font-medium transition-colors cursor-pointer disabled:cursor-default ${
                                  active
                                    ? isPengembangan
                                      ? 'bg-teal-700 border-teal-700 text-white'
                                      : 'bg-slate-800 border-slate-800 text-white'
                                    : 'bg-white border-slate-200 text-slate-500 hover:border-slate-400'
                                }`}
                              >
                                {perm}
                              </button>
                            );
                          })}
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer"
                            title="Edit data user atau reset kata sandi"
                          >
                            <Pencil className="w-3 h-3" /> Edit / Reset
                          </button>

                          {u.id !== currentUser.id ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleToggleActive(u)}
                                className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold cursor-pointer ${
                                  u.is_active === 1
                                    ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                                    : 'border-red-200 bg-red-50 text-red-700'
                                }`}
                              >
                                {u.is_active === 1 ? 'Aktif' : 'Nonaktif'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteUser(u)}
                                className="p-1.5 text-slate-400 hover:text-red-600 cursor-pointer"
                                title="Hapus akun"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </>
                          ) : (
                            <span className="text-[11px] text-slate-400 pl-1">Akun Anda</span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">Waktu</th>
                  <th className="py-2.5 px-4">Pengguna</th>
                  <th className="py-2.5 px-4">Modul</th>
                  <th className="py-2.5 px-4">Aksi</th>
                  <th className="py-2.5 px-4">Ringkasan Aktivitas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {logs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono text-slate-500 whitespace-nowrap">
                      {formatIndonesianDate(l.created_at)} · {l.created_at.slice(11, 19)}
                    </td>
                    <td className="py-2.5 px-4">
                      <div className="font-semibold text-slate-900">{l.user_name}</div>
                      <div className="text-slate-500">{l.user_role}</div>
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-700">{l.module}</td>
                    <td className="py-2.5 px-4 font-mono text-teal-700 font-semibold">{l.action}</td>
                    <td className="py-2.5 px-4 text-slate-700">{l.target_summary}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Add User Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleCreateUser}
            className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-slate-900">Tambah Akun Pengguna Baru</h3>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
              <input
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Email Login</label>
              <input
                type="email"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Peran Utama</label>
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
              >
                <option value="bendahara_ppdb">Bendahara 1 (PPDB)</option>
                <option value="bendahara_spp_1">Bendahara 2 (SPP Kampus 1)</option>
                <option value="bendahara_spp_2">Bendahara 3 (SPP Kampus 2)</option>
                <option value="bendahara_pengembangan">Bendahara 4 (Pengembangan)</option>
                <option value="super_admin">Super Admin</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">NIP / NIY (untuk TTD Laporan)</label>
              <input
                type="text"
                value={newNip}
                onChange={(e) => setNewNip(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kata Sandi (Min 8 karakter)</label>
              <input
                type="password"
                required
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                Simpan User
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit & Reset User Modal */}
      {editTarget && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleEditUserSubmit}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6 space-y-4"
          >
            <div>
              <h3 className="text-lg font-bold text-slate-900">Edit & Reset Akun Pengguna</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Perbarui identitas user, reset kata sandi login, atau kembalikan hak akses ke bawaan peran.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email Login</label>
                <input
                  type="email"
                  required
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono text-xs"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Peran Utama</label>
                <select
                  disabled={editTarget.id === currentUser.id}
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as UserRole)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white disabled:bg-slate-100"
                >
                  <option value="bendahara_ppdb">Bendahara 1 (PPDB)</option>
                  <option value="bendahara_spp_1">Bendahara 2 (SPP Kampus 1)</option>
                  <option value="bendahara_spp_2">Bendahara 3 (SPP Kampus 2)</option>
                  <option value="bendahara_pengembangan">Bendahara 4 (Pengembangan)</option>
                  <option value="super_admin">Super Admin</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NIP / NIY</label>
                <input
                  type="text"
                  value={editNip}
                  onChange={(e) => setEditNip(e.target.value)}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>

            <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-lg space-y-3">
              <div>
                <label className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 mb-1.5">
                  <KeyRound className="w-3.5 h-3.5 text-teal-700" />
                  Reset Kata Sandi Baru (Opsional)
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={editNewPassword}
                  onChange={(e) => setEditNewPassword(e.target.value)}
                  placeholder="Minimal 8 karakter (kosongkan jika tidak diganti)"
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                />
              </div>

              {editTarget.role !== 'super_admin' && (
                <label className="flex items-start gap-2.5 cursor-pointer pt-1">
                  <input
                    type="checkbox"
                    checked={resetPermsDefault}
                    onChange={(e) => setResetPermsDefault(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                  />
                  <span className="text-xs text-slate-700 flex items-center gap-1.5">
                    <RotateCcw className="w-3.5 h-3.5 text-slate-500 shrink-0" />
                    Reset hak akses modul akun ini kembali ke izin default peran
                  </span>
                </label>
              )}
            </div>

            {editTarget.id !== currentUser.id && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status Akun</label>
                <select
                  value={editIsActive}
                  onChange={(e) => setEditIsActive(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value={1}>Aktif</option>
                  <option value={0}>Nonaktif (Diblokir Login)</option>
                </select>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditTarget(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                Simpan Perubahan
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
