import React, { useEffect, useState } from 'react';
import { Pencil, RotateCcw, Trash2 } from 'lucide-react';
import { apiFetch, ApiError } from '../lib/api';
import type { AcademicYear, Campus, Major, SchoolClass, SchoolProfile, Student } from '../types';

export const MasterDataView: React.FC = () => {
  const [subTab, setSubTab] = useState<'students' | 'academic' | 'profile'>('students');
  const [students, setStudents] = useState<Student[]>([]);
  const [campuses, setCampuses] = useState<Campus[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [majors, setMajors] = useState<Major[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [profile, setProfile] = useState<SchoolProfile | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Student Filters
  const [stuSearch, setStuSearch] = useState('');
  const [stuCampusFilter, setStuCampusFilter] = useState('ALL');

  // Add Student Modal
  const [showAddStu, setShowAddStu] = useState(false);
  const [stuForm, setStuForm] = useState({
    nisn: '',
    full_name: '',
    gender: 'L' as 'L' | 'P',
    campus_id: 1,
    major_id: 1,
    class_id: 1,
    academic_year_id: 2,
    enrollment_status: 'AKTIF' as 'PPDB' | 'AKTIF' | 'LULUS',
    parent_name: '',
    parent_phone: '',
  });

  // Edit / Reset Student Modal
  const [editStudent, setEditStudent] = useState<Student | null>(null);
  const [editStuForm, setEditStuForm] = useState({
    nisn: '',
    full_name: '',
    gender: 'L' as 'L' | 'P',
    campus_id: 1,
    major_id: 1,
    class_id: 1,
    academic_year_id: 2,
    enrollment_status: 'AKTIF' as 'PPDB' | 'AKTIF' | 'LULUS',
    parent_name: '',
    parent_phone: '',
  });
  const [confirmResetBills, setConfirmResetBills] = useState(false);

  // Academic Forms & Inline Edit
  const [newMajorCode, setNewMajorCode] = useState('');
  const [newMajorName, setNewMajorName] = useState('');
  const [editingMajor, setEditingMajor] = useState<Major | null>(null);

  const [newClassName, setNewClassName] = useState('');
  const [newClassGrade, setNewClassGrade] = useState('X');
  const [newClassCampus, setNewClassCampus] = useState(1);
  const [newClassMajor, setNewClassMajor] = useState(1);
  const [newClassAy, setNewClassAy] = useState(2);
  const [editingClass, setEditingClass] = useState<SchoolClass | null>(null);

  const [newAyName, setNewAyName] = useState('');

  const loadAll = async () => {
    const [stuRes, metaRes, profRes] = await Promise.all([
      apiFetch<{ students: Student[] }>('/api/students'),
      apiFetch<{
        campuses: Campus[];
        academicYears: AcademicYear[];
        majors: Major[];
        classes: SchoolClass[];
      }>('/api/master/metadata'),
      apiFetch<{ profile: SchoolProfile }>('/api/school-profile'),
    ]);
    setStudents(stuRes.students);
    setCampuses(metaRes.campuses);
    setAcademicYears(metaRes.academicYears);
    setMajors(metaRes.majors);
    setClasses(metaRes.classes);
    setProfile(profRes.profile);

    const activeAy = metaRes.academicYears.find((a) => a.is_active === 1) || metaRes.academicYears[0];
    if (activeAy) {
      setNewClassAy(activeAy.id);
      setNewClassMajor(metaRes.majors[0]?.id || 1);
      setStuForm((prev) => ({
        ...prev,
        academic_year_id: activeAy.id,
        major_id: metaRes.majors[0]?.id || 1,
        class_id: metaRes.classes[0]?.id || 1,
      }));
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleImageUpload = (
    field: 'logo_data_url' | 'principal_signature_url' | 'treasurer_signature_url' | 'stamp_url',
    file?: File
  ) => {
    if (!file || !profile) return;
    if (file.size > 1_500_000) {
      setFeedback({ type: 'err', text: 'Ukuran gambar maksimal 1.5 MB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setProfile({ ...profile, [field]: reader.result });
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;
    setFeedback(null);
    try {
      const res = await apiFetch<{ profile: SchoolProfile }>('/api/school-profile', {
        method: 'PUT',
        body: JSON.stringify(profile),
      });
      setProfile(res.profile);
      setFeedback({ type: 'ok', text: 'Profil sekolah, kop surat, dan tanda tangan resmi disimpan.' });
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menyimpan profil.' });
    }
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/students', {
        method: 'POST',
        body: JSON.stringify(stuForm),
      });
      setShowAddStu(false);
      setStuForm((prev) => ({ ...prev, nisn: '', full_name: '', parent_name: '', parent_phone: '' }));
      setFeedback({ type: 'ok', text: 'Data siswa baru ditambahkan.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menambah siswa.' });
    }
  };

  const openEditStudent = (s: Student) => {
    setEditStudent(s);
    setConfirmResetBills(false);
    setEditStuForm({
      nisn: s.nisn,
      full_name: s.full_name,
      gender: s.gender,
      campus_id: s.campus_id,
      major_id: s.major_id,
      class_id: s.class_id,
      academic_year_id: s.academic_year_id,
      enrollment_status: s.enrollment_status,
      parent_name: s.parent_name || '',
      parent_phone: s.parent_phone || '',
    });
  };

  const handleUpdateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editStudent) return;
    setFeedback(null);
    try {
      await apiFetch(`/api/students/${editStudent.id}`, {
        method: 'PUT',
        body: JSON.stringify(editStuForm),
      });
      setEditStudent(null);
      setFeedback({ type: 'ok', text: `Data siswa ${editStuForm.full_name} berhasil diperbarui.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal memperbarui siswa.' });
    }
  };

  const handleResetStudentBills = async () => {
    if (!editStudent) return;
    setFeedback(null);
    try {
      const res = await apiFetch<{ deletedCount: number }>(`/api/students/${editStudent.id}/reset-unpaid`, {
        method: 'POST',
      });
      setConfirmResetBills(false);
      setEditStudent(null);
      setFeedback({
        type: 'ok',
        text: `Reset selesai: ${res.deletedCount} tagihan belum dibayar milik ${editStudent.full_name} telah dihapus.`,
      });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal mereset tagihan siswa.' });
    }
  };

  const handleDeleteStudent = async (s: Student) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/students/${s.id}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: `Siswa ${s.full_name} dihapus.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menghapus siswa.' });
    }
  };

  const handleAddMajor = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/master/majors', {
        method: 'POST',
        body: JSON.stringify({ code: newMajorCode, name: newMajorName }),
      });
      setNewMajorCode('');
      setNewMajorName('');
      setFeedback({ type: 'ok', text: 'Jurusan baru berhasil ditambahkan.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menambah jurusan.' });
    }
  };

  const handleSaveEditMajor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMajor) return;
    setFeedback(null);
    try {
      await apiFetch(`/api/master/majors/${editingMajor.id}`, {
        method: 'PUT',
        body: JSON.stringify({ code: editingMajor.code, name: editingMajor.name }),
      });
      setEditingMajor(null);
      setFeedback({ type: 'ok', text: 'Data jurusan diperbarui.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal mengubah jurusan.' });
    }
  };

  const handleDeleteMajor = async (m: Major) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/master/majors/${m.id}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: `Jurusan ${m.code} dihapus.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menghapus jurusan.' });
    }
  };

  const handleAddClass = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/master/classes', {
        method: 'POST',
        body: JSON.stringify({
          name: newClassName,
          grade_level: newClassGrade,
          campus_id: newClassCampus,
          major_id: newClassMajor,
          academic_year_id: newClassAy,
        }),
      });
      setNewClassName('');
      setFeedback({ type: 'ok', text: 'Kelas baru ditambahkan.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menambah kelas.' });
    }
  };

  const handleSaveEditClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingClass) return;
    setFeedback(null);
    try {
      await apiFetch(`/api/master/classes/${editingClass.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editingClass.name,
          grade_level: editingClass.grade_level,
          campus_id: editingClass.campus_id,
          major_id: editingClass.major_id,
          academic_year_id: editingClass.academic_year_id,
        }),
      });
      setEditingClass(null);
      setFeedback({ type: 'ok', text: 'Data kelas diperbarui.' });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal mengubah kelas.' });
    }
  };

  const handleDeleteClass = async (c: SchoolClass) => {
    setFeedback(null);
    try {
      await apiFetch(`/api/master/classes/${c.id}`, { method: 'DELETE' });
      setFeedback({ type: 'ok', text: `Kelas ${c.name} dihapus.` });
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menghapus kelas.' });
    }
  };

  const handleAddAy = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      await apiFetch('/api/master/academic-years', {
        method: 'POST',
        body: JSON.stringify({ name: newAyName, is_active: true }),
      });
      setNewAyName('');
      await loadAll();
    } catch (err) {
      setFeedback({ type: 'err', text: err instanceof ApiError ? err.message : 'Gagal menambah tahun ajaran.' });
    }
  };

  const filteredStudents = students.filter((s) => {
    if (stuCampusFilter !== 'ALL' && String(s.campus_id) !== stuCampusFilter) return false;
    if (stuSearch.trim()) {
      const q = stuSearch.trim().toLowerCase();
      return s.full_name.toLowerCase().includes(q) || s.nisn.toLowerCase().includes(q);
    }
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">Master Data & Kop Surat Sekolah</h2>
          <p className="text-sm text-slate-600 mt-1">
            Kelola data induk siswa lintas kampus, jurusan (TSM, TKR, TKJ & lainnya), kelas, tahun ajaran, dan kop surat.
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start">
          <button
            onClick={() => setSubTab('students')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              subTab === 'students' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Data Siswa ({students.length})
          </button>
          <button
            onClick={() => setSubTab('academic')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              subTab === 'academic' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Jurusan, Kelas & TA
          </button>
          <button
            onClick={() => setSubTab('profile')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
              subTab === 'profile' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
            }`}
          >
            Profil Sekolah & TTD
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

      {subTab === 'students' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-base font-bold text-slate-900">Direktori Induk Siswa</h3>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={stuCampusFilter}
                onChange={(e) => setStuCampusFilter(e.target.value)}
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
              >
                <option value="ALL">Semua Kampus</option>
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={stuSearch}
                onChange={(e) => setStuSearch(e.target.value)}
                placeholder="Cari NISN / Nama..."
                className="px-3 py-1.5 text-xs rounded-lg border border-slate-300 w-44"
              />
              <button
                onClick={() => setShowAddStu(true)}
                className="px-3.5 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap cursor-pointer"
              >
                + Tambah Siswa
              </button>
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-semibold text-slate-600">
                  <th className="py-2.5 px-4">NISN</th>
                  <th className="py-2.5 px-4">Nama Lengkap</th>
                  <th className="py-2.5 px-4">Kampus</th>
                  <th className="py-2.5 px-4">Kelas / Jurusan</th>
                  <th className="py-2.5 px-4">Tahun Ajaran</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredStudents.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-500">
                      Tidak ada siswa yang sesuai filter.
                    </td>
                  </tr>
                ) : (
                  filteredStudents.map((s) => (
                    <tr key={s.id} className="hover:bg-slate-50">
                      <td className="py-2.5 px-4 font-mono text-slate-700">{s.nisn}</td>
                      <td className="py-2.5 px-4">
                        <div className="font-semibold text-slate-900">{s.full_name}</div>
                        {s.parent_name && <div className="text-slate-400">Wali: {s.parent_name}</div>}
                      </td>
                      <td className="py-2.5 px-4 text-slate-700">{s.campus_name}</td>
                      <td className="py-2.5 px-4 text-slate-700">
                        {s.class_name} · {s.major_code}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-slate-600">{s.academic_year_name}</td>
                      <td className="py-2.5 px-4 font-semibold text-slate-700">{s.enrollment_status}</td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditStudent(s)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-300 bg-white hover:bg-slate-100 text-slate-700 text-[11px] font-semibold cursor-pointer"
                            title="Edit atau reset data siswa"
                          >
                            <Pencil className="w-3 h-3" /> Edit / Reset
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteStudent(s)}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                            title="Hapus siswa"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : subTab === 'academic' ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Academic Years */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Tahun Ajaran</h3>
            <form onSubmit={handleAddAy} className="flex gap-2">
              <input
                type="text"
                required
                value={newAyName}
                onChange={(e) => setNewAyName(e.target.value)}
                placeholder="2027/2028"
                className="flex-1 px-3 py-1.5 text-xs rounded-lg border border-slate-300"
              />
              <button
                type="submit"
                className="px-3 py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg cursor-pointer"
              >
                Tambah
              </button>
            </form>
            <div className="divide-y divide-slate-100 text-xs">
              {academicYears.map((ay) => (
                <div key={ay.id} className="py-2.5 flex items-center justify-between">
                  <span className="font-mono font-semibold text-slate-900">{ay.name}</span>
                  {ay.is_active === 1 ? (
                    <span className="text-emerald-700 font-semibold">Aktif</span>
                  ) : (
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/master/academic-years/${ay.id}/activate`, { method: 'PUT' });
                        loadAll();
                      }}
                      className="text-teal-700 hover:underline cursor-pointer"
                    >
                      Aktifkan
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Majors (TSM, TKR, TKJ & Tambahan) */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">Jurusan / Kompetensi</h3>
              <span className="text-xs text-slate-500">{majors.length} jurusan</span>
            </div>
            <form onSubmit={handleAddMajor} className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <input
                  type="text"
                  required
                  value={newMajorCode}
                  onChange={(e) => setNewMajorCode(e.target.value)}
                  placeholder="Kode (TSM)"
                  className="sm:col-span-1 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 uppercase"
                />
                <input
                  type="text"
                  required
                  value={newMajorName}
                  onChange={(e) => setNewMajorName(e.target.value)}
                  placeholder="Nama Jurusan"
                  className="sm:col-span-2 px-2.5 py-1.5 text-xs rounded-lg border border-slate-300"
                />
              </div>
              <button
                type="submit"
                className="w-full py-1.5 text-xs font-semibold bg-slate-900 text-white rounded-lg cursor-pointer"
              >
                + Tambah Jurusan
              </button>
            </form>
            <div className="divide-y divide-slate-100 text-xs">
              {majors.map((m) => (
                <div key={m.id} className="py-2.5 flex items-center justify-between gap-2">
                  {editingMajor?.id === m.id ? (
                    <form onSubmit={handleSaveEditMajor} className="flex-1 flex items-center gap-1.5">
                      <input
                        type="text"
                        required
                        value={editingMajor.code}
                        onChange={(e) => setEditingMajor({ ...editingMajor, code: e.target.value })}
                        className="w-16 px-2 py-1 text-xs rounded border border-slate-300 font-mono uppercase"
                      />
                      <input
                        type="text"
                        required
                        value={editingMajor.name}
                        onChange={(e) => setEditingMajor({ ...editingMajor, name: e.target.value })}
                        className="flex-1 px-2 py-1 text-xs rounded border border-slate-300"
                      />
                      <button
                        type="submit"
                        className="px-2 py-1 text-[11px] font-semibold bg-teal-700 text-white rounded cursor-pointer"
                      >
                        Simpan
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingMajor(null)}
                        className="px-2 py-1 text-[11px] text-slate-600 bg-slate-100 rounded cursor-pointer"
                      >
                        Batal
                      </button>
                    </form>
                  ) : (
                    <>
                      <div className="min-w-0">
                        <span className="font-mono font-semibold text-slate-900">{m.code}</span> ·{' '}
                        <span className="text-slate-700">{m.name}</span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingMajor({ ...m })}
                          className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer"
                          title="Edit jurusan"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteMajor(m)}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          title="Hapus jurusan"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Classes */}
          <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
            <h3 className="text-base font-bold text-slate-900">Daftar Kelas</h3>
            <form onSubmit={handleAddClass} className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={newClassName}
                  onChange={(e) => setNewClassName(e.target.value)}
                  placeholder="Nama Kelas (X TSM 1)"
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300"
                />
                <select
                  value={newClassGrade}
                  onChange={(e) => setNewClassGrade(e.target.value)}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                >
                  <option value="X">Tingkat X</option>
                  <option value="XI">Tingkat XI</option>
                  <option value="XII">Tingkat XII</option>
                </select>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <select
                  value={newClassCampus}
                  onChange={(e) => setNewClassCampus(Number(e.target.value))}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                >
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
                <select
                  value={newClassMajor}
                  onChange={(e) => setNewClassMajor(Number(e.target.value))}
                  className="px-2.5 py-1.5 text-xs rounded-lg border border-slate-300 bg-white"
                >
                  {majors.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                className="w-full py-1.5 text-xs font-semibold bg-teal-700 text-white rounded-lg cursor-pointer"
              >
                + Tambah Kelas
              </button>
            </form>
            <div className="divide-y divide-slate-100 text-xs max-h-64 overflow-y-auto">
              {classes.map((c) => (
                <div key={c.id} className="py-2 flex items-center justify-between gap-2">
                  {editingClass?.id === c.id ? (
                    <form onSubmit={handleSaveEditClass} className="flex-1 space-y-1.5 py-1">
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          required
                          value={editingClass.name}
                          onChange={(e) => setEditingClass({ ...editingClass, name: e.target.value })}
                          className="flex-1 px-2 py-1 text-xs rounded border border-slate-300"
                        />
                        <select
                          value={editingClass.major_id}
                          onChange={(e) =>
                            setEditingClass({ ...editingClass, major_id: Number(e.target.value) })
                          }
                          className="px-2 py-1 text-xs rounded border border-slate-300 bg-white"
                        >
                          {majors.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.code}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="flex gap-1.5">
                        <select
                          value={editingClass.campus_id}
                          onChange={(e) =>
                            setEditingClass({ ...editingClass, campus_id: Number(e.target.value) })
                          }
                          className="flex-1 px-2 py-1 text-xs rounded border border-slate-300 bg-white"
                        >
                          {campuses.map((cam) => (
                            <option key={cam.id} value={cam.id}>
                              {cam.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="submit"
                          className="px-2 py-1 text-[11px] font-semibold bg-teal-700 text-white rounded cursor-pointer"
                        >
                          Simpan
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingClass(null)}
                          className="px-2 py-1 text-[11px] text-slate-600 bg-slate-100 rounded cursor-pointer"
                        >
                          Batal
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <div>
                        <span className="font-semibold text-slate-900">{c.name}</span>
                        <div className="text-slate-500">
                          {c.campus_name} · {c.major_code}
                        </div>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => setEditingClass({ ...c })}
                          className="p-1 text-slate-400 hover:text-slate-900 cursor-pointer"
                          title="Edit kelas"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteClass(c)}
                          className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          title="Hapus kelas"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : (
        profile && (
          <form onSubmit={handleSaveProfile} className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Resmi Sekolah</label>
                <input
                  type="text"
                  placeholder="Isi nama sekolah (contoh: SMK ...)"
                  value={profile.name}
                  onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NPSN</label>
                <input
                  type="text"
                  placeholder="Nomor Pokok Sekolah Nasional"
                  value={profile.npsn}
                  onChange={(e) => setProfile({ ...profile, npsn: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat Lengkap (Kop Surat)</label>
                <input
                  type="text"
                  placeholder="Alamat lengkap sekolah"
                  value={profile.address}
                  onChange={(e) => setProfile({ ...profile, address: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Telepon</label>
                <input
                  type="text"
                  placeholder="Nomor telepon sekolah"
                  value={profile.phone}
                  onChange={(e) => setProfile({ ...profile, phone: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Email Resmi</label>
                <input
                  type="email"
                  placeholder="email@sekolah.sch.id"
                  value={profile.email}
                  onChange={(e) => setProfile({ ...profile, email: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Website</label>
                <input
                  type="text"
                  placeholder="https://..."
                  value={profile.website}
                  onChange={(e) => setProfile({ ...profile, website: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kota (Tempat TTD Surat)</label>
                <input
                  type="text"
                  placeholder="Nama kota / kabupaten"
                  value={profile.city}
                  onChange={(e) => setProfile({ ...profile, city: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
            </div>

            <div className="border-t border-slate-200 pt-5 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-3">
                <h4 className="text-sm font-bold text-slate-900">Data Kepala Sekolah (TTD Kiri)</h4>
                <input
                  type="text"
                  placeholder="Nama Lengkap & Gelar Kepala Sekolah"
                  value={profile.principal_name}
                  onChange={(e) => setProfile({ ...profile, principal_name: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
                <input
                  type="text"
                  placeholder="NIP / NIY Kepala Sekolah"
                  value={profile.principal_nip}
                  onChange={(e) => setProfile({ ...profile, principal_nip: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                />
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unggah TTD Digital Kepala Sekolah (PNG/JPG)
                  </label>
                  <input
                    type="file"
                    accept="image/png,image/jpeg"
                    onChange={(e) => handleImageUpload('principal_signature_url', e.target.files?.[0])}
                    className="text-xs text-slate-600"
                  />
                  {profile.principal_signature_url && (
                    <img
                      src={profile.principal_signature_url}
                      alt="TTD Kepala Sekolah"
                      className="h-12 mt-2 border border-slate-200 rounded p-1"
                    />
                  )}
                </div>
              </div>

              <div className="space-y-3">
                <h4 className="text-sm font-bold text-slate-900">Data Bendahara Utama (TTD Kanan)</h4>
                <input
                  type="text"
                  placeholder="Nama Lengkap & Gelar Bendahara Utama"
                  value={profile.treasurer_name}
                  onChange={(e) => setProfile({ ...profile, treasurer_name: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
                <input
                  type="text"
                  placeholder="NIP / NIY Bendahara Utama"
                  value={profile.treasurer_nip}
                  onChange={(e) => setProfile({ ...profile, treasurer_nip: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                />
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Unggah TTD Digital Bendahara (PNG/JPG)
                  </label>
                  <input
                    type="file"
                    accept="image/png,image/jpeg"
                    onChange={(e) => handleImageUpload('treasurer_signature_url', e.target.files?.[0])}
                    className="text-xs text-slate-600"
                  />
                  {profile.treasurer_signature_url && (
                    <img
                      src={profile.treasurer_signature_url}
                      alt="TTD Bendahara"
                      className="h-12 mt-2 border border-slate-200 rounded p-1"
                    />
                  )}
                </div>
              </div>
            </div>

            <div className="border-t border-slate-200 pt-5 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Unggah Logo Sekolah untuk Kop Surat (PNG/JPG)
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => handleImageUpload('logo_data_url', e.target.files?.[0])}
                  className="text-xs text-slate-600"
                />
                {profile.logo_data_url && (
                  <img
                    src={profile.logo_data_url}
                    alt="Logo Sekolah"
                    className="h-14 mt-2 border border-slate-200 rounded p-1"
                  />
                )}
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Unggah Stempel Resmi Sekolah (PNG transparan disarankan)
                </label>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => handleImageUpload('stamp_url', e.target.files?.[0])}
                  className="text-xs text-slate-600"
                />
                {profile.stamp_url && (
                  <img
                    src={profile.stamp_url}
                    alt="Stempel Sekolah"
                    className="h-14 mt-2 border border-slate-200 rounded p-1"
                  />
                )}
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                className="px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-semibold rounded-lg cursor-pointer"
              >
                Simpan Profil Sekolah & Kop Surat
              </button>
            </div>
          </form>
        )
      )}

      {/* Add Student Modal */}
      {showAddStu && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleCreateStudent}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4"
          >
            <h3 className="text-lg font-bold text-slate-900">Tambah Data Siswa Baru</h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NISN</label>
                <input
                  type="text"
                  required
                  value={stuForm.nisn}
                  onChange={(e) => setStuForm({ ...stuForm, nisn: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
                <select
                  value={stuForm.gender}
                  onChange={(e) => setStuForm({ ...stuForm, gender: e.target.value as 'L' | 'P' })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="L">Laki-laki</option>
                  <option value="P">Perempuan</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                <select
                  value={stuForm.enrollment_status}
                  onChange={(e) =>
                    setStuForm({ ...stuForm, enrollment_status: e.target.value as 'PPDB' | 'AKTIF' | 'LULUS' })
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="PPDB">PPDB (Baru)</option>
                  <option value="AKTIF">AKTIF</option>
                  <option value="LULUS">LULUS</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
              <input
                type="text"
                required
                value={stuForm.full_name}
                onChange={(e) => setStuForm({ ...stuForm, full_name: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kampus</label>
                <select
                  value={stuForm.campus_id}
                  onChange={(e) => {
                    const cid = Number(e.target.value);
                    const firstCls = classes.find((c) => c.campus_id === cid);
                    setStuForm({
                      ...stuForm,
                      campus_id: cid,
                      class_id: firstCls ? firstCls.id : stuForm.class_id,
                    });
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas</label>
                <select
                  value={stuForm.class_id}
                  onChange={(e) => {
                    const clsid = Number(e.target.value);
                    const cls = classes.find((c) => c.id === clsid);
                    setStuForm({
                      ...stuForm,
                      class_id: clsid,
                      major_id: cls ? cls.major_id : stuForm.major_id,
                    });
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  {classes
                    .filter((c) => c.campus_id === stuForm.campus_id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.major_code})
                      </option>
                    ))}
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Wali</label>
                <input
                  type="text"
                  value={stuForm.parent_name}
                  onChange={(e) => setStuForm({ ...stuForm, parent_name: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">No. HP Wali</label>
                <input
                  type="text"
                  value={stuForm.parent_phone}
                  onChange={(e) => setStuForm({ ...stuForm, parent_phone: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowAddStu(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                Simpan Siswa
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Edit & Reset Student Modal */}
      {editStudent && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleUpdateStudent}
            className="bg-white border border-slate-200 rounded-xl max-w-lg w-full max-h-[92vh] overflow-y-auto p-5 sm:p-6 space-y-4"
          >
            <div>
              <h3 className="text-lg font-bold text-slate-900">Edit & Reset Data Siswa</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Ubah data identitas, pindah kampus/kelas/jurusan, atau reset tagihan yang belum dibayar.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">NISN</label>
                <input
                  type="text"
                  required
                  value={editStuForm.nisn}
                  onChange={(e) => setEditStuForm({ ...editStuForm, nisn: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Gender</label>
                <select
                  value={editStuForm.gender}
                  onChange={(e) => setEditStuForm({ ...editStuForm, gender: e.target.value as 'L' | 'P' })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="L">Laki-laki</option>
                  <option value="P">Perempuan</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Status Siswa</label>
                <select
                  value={editStuForm.enrollment_status}
                  onChange={(e) =>
                    setEditStuForm({
                      ...editStuForm,
                      enrollment_status: e.target.value as 'PPDB' | 'AKTIF' | 'LULUS',
                    })
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  <option value="PPDB">PPDB</option>
                  <option value="AKTIF">AKTIF</option>
                  <option value="LULUS">LULUS</option>
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap</label>
              <input
                type="text"
                required
                value={editStuForm.full_name}
                onChange={(e) => setEditStuForm({ ...editStuForm, full_name: e.target.value })}
                className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Lokasi Kampus</label>
                <select
                  value={editStuForm.campus_id}
                  onChange={(e) => {
                    const cid = Number(e.target.value);
                    const firstCls = classes.find((c) => c.campus_id === cid);
                    setEditStuForm({
                      ...editStuForm,
                      campus_id: cid,
                      class_id: firstCls ? firstCls.id : editStuForm.class_id,
                      major_id: firstCls ? firstCls.major_id : editStuForm.major_id,
                    });
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Jurusan</label>
                <select
                  value={editStuForm.major_id}
                  onChange={(e) => setEditStuForm({ ...editStuForm, major_id: Number(e.target.value) })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  {majors.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.code} — {m.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kelas</label>
                <select
                  value={editStuForm.class_id}
                  onChange={(e) => {
                    const clsid = Number(e.target.value);
                    const cls = classes.find((c) => c.id === clsid);
                    setEditStuForm({
                      ...editStuForm,
                      class_id: clsid,
                      major_id: cls ? cls.major_id : editStuForm.major_id,
                    });
                  }}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  {classes
                    .filter((c) => c.campus_id === editStuForm.campus_id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.major_code})
                      </option>
                    ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tahun Ajaran</label>
                <select
                  value={editStuForm.academic_year_id}
                  onChange={(e) =>
                    setEditStuForm({ ...editStuForm, academic_year_id: Number(e.target.value) })
                  }
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 bg-white"
                >
                  {academicYears.map((ay) => (
                    <option key={ay.id} value={ay.id}>
                      {ay.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Wali</label>
                <input
                  type="text"
                  value={editStuForm.parent_name}
                  onChange={(e) => setEditStuForm({ ...editStuForm, parent_name: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">No. HP Wali</label>
                <input
                  type="text"
                  value={editStuForm.parent_phone}
                  onChange={(e) => setEditStuForm({ ...editStuForm, parent_phone: e.target.value })}
                  className="w-full px-3 py-2 text-sm rounded-lg border border-slate-300 font-mono"
                />
              </div>
            </div>

            <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-lg space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs text-amber-900">
                  <div className="font-semibold">Reset Tagihan Belum Dibayar</div>
                  <div className="text-amber-800">
                    Menghapus tagihan yang masih Rp 0 terbayar (kwitansi yang sudah dibayar tetap aman).
                  </div>
                </div>
                {!confirmResetBills ? (
                  <button
                    type="button"
                    onClick={() => setConfirmResetBills(true)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-amber-900 bg-white border border-amber-300 hover:bg-amber-100 rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" /> Reset Tagihan
                  </button>
                ) : (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={handleResetStudentBills}
                      className="px-2.5 py-1.5 text-[11px] font-semibold text-white bg-red-700 hover:bg-red-800 rounded-md cursor-pointer"
                    >
                      Ya, Reset
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmResetBills(false)}
                      className="px-2 py-1.5 text-[11px] text-slate-700 bg-white border border-slate-300 rounded-md cursor-pointer"
                    >
                      Batal
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditStudent(null)}
                className="px-4 py-2 text-xs font-semibold text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                className="px-4 py-2 text-xs font-semibold text-white bg-teal-700 hover:bg-teal-800 rounded-lg cursor-pointer"
              >
                Simpan Perubahan Siswa
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
