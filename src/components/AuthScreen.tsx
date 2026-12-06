import React, { useEffect, useRef, useState } from 'react';
import { Eye, EyeOff, GraduationCap, Lock, Mail, User } from 'lucide-react';
import { apiFetch, ApiError, setAuthToken } from '../lib/api';
import type { AuthUser } from '../types';

interface AuthScreenProps {
  initialized: boolean;
  schoolName?: string;
  schoolLogoUrl?: string;
  onAuthenticated: (user: AuthUser) => void;
}

const BASE_CORD_HEIGHT = 82;
const PULL_THRESHOLD = 38;
const MAX_PULL_DISTANCE = 85;

function playSwitchSound(turnOn: boolean): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'triangle';
    osc.frequency.setValueAtTime(turnOn ? 520 : 340, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(turnOn ? 880 : 180, ctx.currentTime + 0.045);

    gain.gain.setValueAtTime(0.14, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.05);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start();
    osc.stop(ctx.currentTime + 0.055);
  } catch {
    // Ignore if audio context is blocked before user gesture
  }
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  initialized,
  schoolName = '',
  schoolLogoUrl = '',
  onAuthenticated,
}) => {
  const [isLampOn, setIsLampOn] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [cordHeight, setCordHeight] = useState(BASE_CORD_HEIGHT);

  // First-run setup state
  const [setupName, setSetupName] = useState('');
  const [setupEmail, setSetupEmail] = useState('');
  const [setupPassword, setSetupPassword] = useState('');
  const [createDefaultTreasurers, setCreateDefaultTreasurers] = useState(false);
  const [includeSampleData, setIncludeSampleData] = useState(false);

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [toast, setToast] = useState<{ message: string; isError: boolean; visible: boolean }>({
    message: '',
    isError: false,
    visible: false,
  });

  const cordRef = useRef<HTMLDivElement | null>(null);
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const setupNameInputRef = useRef<HTMLInputElement | null>(null);
  const dragStateRef = useRef({
    pointerDown: false,
    startY: 0,
    currentPull: 0,
    triggered: false,
  });
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = (message: string, isError = false) => {
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ message, isError, visible: true });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => ({ ...prev, visible: false }));
    }, 3400);
  };

  const toggleLamp = () => {
    setIsLampOn((prev) => {
      const next = !prev;
      playSwitchSound(next);
      if (next) {
        window.setTimeout(() => {
          if (initialized) {
            emailInputRef.current?.focus();
          } else {
            setupNameInputRef.current?.focus();
          }
        }, 420);
      } else if (document.activeElement instanceof HTMLElement) {
        document.activeElement.blur();
      }
      return next;
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragStateRef.current = {
      pointerDown: true,
      startY: e.clientY,
      currentPull: 0,
      triggered: false,
    };
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.pointerDown) return;
    const deltaY = e.clientY - dragStateRef.current.startY;
    if (deltaY > 0) {
      const dampedPull = MAX_PULL_DISTANCE * (1 - Math.exp(-deltaY / 75));
      dragStateRef.current.currentPull = dampedPull;
      setCordHeight(BASE_CORD_HEIGHT + dampedPull);

      if (deltaY >= PULL_THRESHOLD && !dragStateRef.current.triggered) {
        dragStateRef.current.triggered = true;
        toggleLamp();
      }
    } else {
      dragStateRef.current.currentPull = 0;
      setCordHeight(BASE_CORD_HEIGHT);
    }
  };

  const handlePointerRelease = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.pointerDown) return;
    const { currentPull, triggered } = dragStateRef.current;
    dragStateRef.current.pointerDown = false;
    setIsDragging(false);

    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    if (currentPull < 8 && !triggered) {
      setCordHeight(BASE_CORD_HEIGHT + 28);
      toggleLamp();
      window.setTimeout(() => {
        setCordHeight(BASE_CORD_HEIGHT);
      }, 150);
    } else {
      setCordHeight(BASE_CORD_HEIGHT);
    }

    dragStateRef.current.currentPull = 0;
  };

  const handleCordKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setCordHeight(BASE_CORD_HEIGHT + 28);
      toggleLamp();
      window.setTimeout(() => {
        setCordHeight(BASE_CORD_HEIGHT);
      }, 150);
    }
  };

  const handleSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLampOn) return;
    setError('');

    if (!setupName.trim() || !setupEmail.trim() || setupPassword.length < 8) {
      const msg = 'Nama admin, email valid, dan kata sandi minimal 8 karakter wajib diisi.';
      setError(msg);
      showToast(msg, true);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify({
          name: setupName.trim(),
          email: setupEmail.trim(),
          password: setupPassword,
          createDefaultTreasurers,
          includeSampleData,
        }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal melakukan inisialisasi sistem.';
      setError(msg);
      showToast(msg, true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLampOn) return;
    setError('');

    if (!loginEmail.trim() || !loginPassword) {
      const msg = 'Harap isi Email dan Kata Sandi terlebih dahulu.';
      setError(msg);
      showToast(msg, true);
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail.trim(), password: loginPassword }),
      });
      setAuthToken(res.token);
      onAuthenticated(res.user);
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal masuk ke sistem.';
      setError(msg);
      showToast(msg, true);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className={`lamp-auth-screen min-h-screen flex justify-center items-center overflow-x-hidden relative ${
        isLampOn ? 'lamp-on' : ''
      }`}
    >
      <div className="lamp-ambient-glow" />

      <main className="w-full max-w-5xl px-6 py-8 flex flex-col md:flex-row items-center justify-center gap-8 md:gap-16 relative z-10">
        {/* Bagian Kiri: Lampu Interaktif + Logo Sekolah Jatuh dari Dalam Lampu */}
        <section className="lamp-container" aria-label="Lampu Interaktif">
          <div className="lamp-light-cone" />
          <div className="lamp-shade" />
          <div className="lamp-bulb" />

          <div
            ref={cordRef}
            role="button"
            tabIndex={0}
            aria-label="Tarik tali lampu ke bawah untuk menyalakan atau mematikan lampu"
            title="Tarik ke bawah atau ketuk tali lampu"
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerRelease}
            onPointerCancel={handlePointerRelease}
            onKeyDown={handleCordKeyDown}
            className={`lamp-cord-wrapper ${isDragging ? 'is-dragging' : ''}`}
          >
            <div className="lamp-cord-line" style={{ height: `${cordHeight}px` }} />
            <div className="lamp-cord-handle" />
          </div>

          <div className="lamp-pull-hint">Tarik tali ke bawah ↓</div>

          <div className="lamp-school-brand" aria-hidden={!isLampOn}>
            <div className="lamp-school-logo-frame">
              {schoolLogoUrl ? (
                <img
                  src={schoolLogoUrl}
                  alt={schoolName ? `Logo ${schoolName}` : 'Logo Sekolah'}
                  className="w-full h-full object-contain rounded-lg"
                />
              ) : (
                <GraduationCap className="w-8 h-8 text-cyan-300 drop-shadow-[0_0_8px_rgba(34,211,238,0.55)]" />
              )}
            </div>
            {schoolName ? (
              <p className="text-xs font-semibold tracking-wide text-cyan-100/95 text-center max-w-[230px] drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                {schoolName}
              </p>
            ) : !schoolLogoUrl ? (
              <p className="text-[11px] tracking-wide text-slate-300/90 text-center drop-shadow-[0_2px_8px_rgba(0,0,0,0.9)]">
                Logo sekolah tampil di sini setelah diunggah
              </p>
            ) : null}
          </div>

          <div className="lamp-stand" />
          <div className="lamp-base" />
        </section>

        {/* Bagian Kanan: Kartu Login / Setup Glassmorphism */}
        <section className="lamp-login-card" aria-hidden={!isLampOn}>
          {!initialized ? (
            <>
              <div className="text-center mb-6">
                <h1 className="text-2xl font-bold tracking-tight text-white mb-1.5">Aktivasi Sistem</h1>
                <p className="text-xs text-slate-400">
                  Buat akun Super Admin pertama untuk mengunci instalasi
                </p>
              </div>

              {error && (
                <div className="mb-4 p-3 rounded-lg bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200">
                  {error}
                </div>
              )}

              <form onSubmit={handleSetup} className="space-y-4" noValidate>
                <div className="relative">
                  <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={setupNameInputRef}
                    type="text"
                    required
                    value={setupName}
                    onChange={(e) => setSetupName(e.target.value)}
                    placeholder="Nama Lengkap Admin"
                    className="w-full bg-[#0a111a]/80 border border-slate-600/45 rounded-[10px] py-3 pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20"
                  />
                </div>

                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="email"
                    required
                    value={setupEmail}
                    onChange={(e) => setSetupEmail(e.target.value)}
                    placeholder="Email Admin (contoh: admin@sekolah.sch.id)"
                    autoComplete="username"
                    className="w-full bg-[#0a111a]/80 border border-slate-600/45 rounded-[10px] py-3 pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20"
                  />
                </div>

                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={8}
                    value={setupPassword}
                    onChange={(e) => setSetupPassword(e.target.value)}
                    placeholder="Kata Sandi (minimal 8 karakter)"
                    autoComplete="new-password"
                    className="w-full bg-[#0a111a]/80 border border-slate-600/45 rounded-[10px] py-3 pl-10 pr-10 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-sky-300 cursor-pointer"
                    aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <div className="space-y-2.5 pt-1 text-[11px] text-slate-300">
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createDefaultTreasurers}
                      onChange={(e) => setCreateDefaultTreasurers(e.target.checked)}
                      className="mt-0.5 accent-cyan-400"
                    />
                    <span>Buat 4 akun bendahara awal otomatis (PPDB, SPP 1, SPP 2, Pengembangan).</span>
                  </label>
                  <label className="flex items-start gap-2.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={includeSampleData}
                      onChange={(e) => setIncludeSampleData(e.target.checked)}
                      className="mt-0.5 accent-cyan-400"
                    />
                    <span>Sertakan data awal siswa, kelas, jurusan &amp; tagihan contoh.</span>
                  </label>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="lamp-btn-signin w-full py-3 rounded-[10px] text-sm font-semibold text-[#04121a] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Mengaktifkan Sistem...' : 'Aktifkan Sistem & Masuk'}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="text-center mb-7">
                <h1 className="text-2xl font-bold tracking-tight text-white mb-1.5">Welcome Back</h1>
                <p className="text-xs text-slate-400">Masuk ke Siskeu Sekolah untuk melanjutkan</p>
              </div>

              {error && (
                <div className="mb-4 p-3 rounded-lg bg-rose-950/70 border border-rose-500/40 text-xs text-rose-200">
                  {error}
                </div>
              )}

              <form onSubmit={handleLogin} noValidate>
                <div className="relative mb-4">
                  <User className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    ref={emailInputRef}
                    type="email"
                    value={loginEmail}
                    onChange={(e) => setLoginEmail(e.target.value)}
                    placeholder="Email Pengguna"
                    autoComplete="username"
                    required
                    className="w-full bg-[#0a111a]/80 border border-slate-600/45 rounded-[10px] py-3 pl-10 pr-3.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20"
                  />
                </div>

                <div className="relative mb-5">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Kata Sandi"
                    autoComplete="current-password"
                    required
                    className="w-full bg-[#0a111a]/80 border border-slate-600/45 rounded-[10px] py-3 pl-10 pr-10 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-400/20"
                  />
                  <button
                    type="button"
                    tabIndex={-1}
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-sky-300 cursor-pointer"
                    aria-label={showPassword ? 'Sembunyikan sandi' : 'Lihat sandi'}
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="lamp-btn-signin w-full py-3 rounded-[10px] text-sm font-semibold text-[#04121a] disabled:opacity-60 cursor-pointer"
                >
                  {submitting ? 'Memverifikasi...' : 'Sign In'}
                </button>
              </form>
            </>
          )}
        </section>
      </main>

      {/* Toast Notification */}
      <div
        role="status"
        aria-live="polite"
        className={`fixed bottom-6 left-1/2 -translate-x-1/2 bg-slate-900/95 border border-sky-400/40 text-slate-100 px-5 py-3 rounded-xl text-xs sm:text-sm flex items-center gap-2.5 shadow-2xl pointer-events-none transition-all duration-300 z-50 ${
          toast.visible ? 'translate-y-0 opacity-100' : 'translate-y-24 opacity-0'
        }`}
      >
        <span
          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
            toast.isError
              ? 'bg-rose-400 shadow-[0_0_8px_#fb7185]'
              : 'bg-cyan-400 shadow-[0_0_8px_#22d3ee]'
          }`}
        />
        <span>{toast.message}</span>
      </div>
    </div>
  );
};
