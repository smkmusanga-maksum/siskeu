import React, { useEffect, useState } from 'react';
import {
  ArrowDownCircle,
  Building2,
  ClipboardList,
  Database,
  FileSpreadsheet,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Menu,
  Receipt,
  RefreshCw,
  ShieldCheck,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { AdminUsersView } from './components/AdminUsersView';
import { AuthScreen } from './components/AuthScreen';
import { BillingView } from './components/BillingView';
import { DashboardView } from './components/DashboardView';
import { ExcelImportView } from './components/ExcelImportView';
import { ExpensesView } from './components/ExpensesView';
import { MasterDataView } from './components/MasterDataView';
import { PaymentHistoryView } from './components/PaymentHistoryView';
import { PpdbView } from './components/PpdbView';
import { ReportsView } from './components/ReportsView';
import { apiFetch, setAuthToken } from './lib/api';
import { ROLE_DISPLAY } from './lib/formatters';
import type { AuthUser } from './types';

interface NavItem {
  id: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  visible: boolean;
}

export default function App() {
  const [authStatusLoading, setAuthStatusLoading] = useState(true);
  const [initialized, setInitialized] = useState(false);
  const [schoolBrand, setSchoolBrand] = useState<{ schoolName: string; schoolLogoUrl: string }>({
    schoolName: '',
    schoolLogoUrl: '',
  });
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activeTab, setActiveTab] = useState('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const fetchAuthStatus = async () => {
    setAuthStatusLoading(true);
    try {
      const res = await apiFetch<{
        initialized: boolean;
        schoolName?: string;
        schoolLogoUrl?: string;
      }>('/api/auth/status');
      setInitialized(res.initialized);
      setSchoolBrand({
        schoolName: res.schoolName || '',
        schoolLogoUrl: res.schoolLogoUrl || '',
      });
    } finally {
      setAuthStatusLoading(false);
    }
  };

  useEffect(() => {
    fetchAuthStatus();
  }, []);

  const handleRefreshUser = async () => {
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/auth/me');
      setUser(res.user);
    } catch {
      handleLogout();
    }
  };

  const handleLogout = () => {
    setAuthToken(null);
    setUser(null);
    setActiveTab('dashboard');
    fetchAuthStatus();
  };

  if (authStatusLoading) {
    return (
      <div className="min-h-screen bg-[#050a0e] flex items-center justify-center text-sm text-slate-400">
        Memuat sistem keuangan sekolah...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        initialized={initialized}
        schoolName={schoolBrand.schoolName}
        schoolLogoUrl={schoolBrand.schoolLogoUrl}
        onAuthenticated={(u) => {
          setUser(u);
          setActiveTab('dashboard');
        }}
      />
    );
  }

  const hasPerm = (p: AuthUser['permissions'][number]) =>
    user.role === 'super_admin' || user.permissions.includes(p);

  const hasIntegratedReport = hasPerm('laporan');
  const hasAnyTaskReport =
    hasPerm('ppdb') || hasPerm('spp_kampus_1') || hasPerm('spp_kampus_2') || hasPerm('pengembangan');

  const navItems: NavItem[] = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, visible: true },
    { id: 'ppdb', label: 'PPDB & Seragam', icon: GraduationCap, visible: hasPerm('ppdb') },
    { id: 'spp_1', label: 'SPP Kampus 1', icon: Wallet, visible: hasPerm('spp_kampus_1') },
    { id: 'spp_2', label: 'SPP Kampus 2', icon: Wallet, visible: hasPerm('spp_kampus_2') },
    {
      id: 'pengembangan',
      label: 'Dana Pengembangan',
      icon: Building2,
      visible: hasPerm('pengembangan'),
    },
    {
      id: 'payments_history',
      label: 'Riwayat Pembayaran',
      icon: Receipt,
      visible: true,
    },
    {
      id: 'expenses',
      label: 'Catatan Pengeluaran',
      icon: ArrowDownCircle,
      visible: true,
    },
    {
      id: 'laporan',
      label: hasIntegratedReport ? 'Laporan Terpadu' : 'Laporan Tugas',
      icon: ClipboardList,
      visible: hasIntegratedReport || hasAnyTaskReport,
    },
    { id: 'import_excel', label: 'Import Excel', icon: FileSpreadsheet, visible: hasPerm('import_excel') },
    { id: 'master_data', label: 'Master & Kop Surat', icon: Database, visible: hasPerm('master_data') },
    { id: 'admin_users', label: 'User & RBAC', icon: Users, visible: hasPerm('user_management') },
  ].filter((item) => item.visible);

  const activeNav = navItems.find((i) => i.id === activeTab) || navItems[0];

  const renderMainContent = () => {
    const reportBtnLabel = hasIntegratedReport ? 'Laporan Terpadu' : 'Buat Laporan Tugas';
    switch (activeNav.id) {
      case 'dashboard':
        return <DashboardView user={user} onNavigate={setActiveTab} />;
      case 'ppdb':
        return <PpdbView user={user} onOpenReport={() => setActiveTab('laporan')} reportLabel={reportBtnLabel} />;
      case 'spp_1':
        return (
          <BillingView
            key="SPP_1"
            user={user}
            mode="SPP_1"
            onOpenReport={() => setActiveTab('laporan')}
            reportLabel={reportBtnLabel}
          />
        );
      case 'spp_2':
        return (
          <BillingView
            key="SPP_2"
            user={user}
            mode="SPP_2"
            onOpenReport={() => setActiveTab('laporan')}
            reportLabel={reportBtnLabel}
          />
        );
      case 'pengembangan':
        return (
          <BillingView
            key="PENGEMBANGAN"
            user={user}
            mode="PENGEMBANGAN"
            onOpenReport={() => setActiveTab('laporan')}
            reportLabel={reportBtnLabel}
          />
        );
      case 'payments_history':
        return <PaymentHistoryView user={user} />;
      case 'expenses':
        return <ExpensesView user={user} />;
      case 'laporan':
        return <ReportsView user={user} />;
      case 'import_excel':
        return <ExcelImportView user={user} />;
      case 'master_data':
        return <MasterDataView />;
      case 'admin_users':
        return <AdminUsersView currentUser={user} />;
      default:
        return <DashboardView user={user} onNavigate={setActiveTab} />;
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex overflow-x-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col bg-white border-r border-slate-200 shrink-0 no-print">
        <div className="h-16 px-5 border-b border-slate-200 flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-teal-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4 text-white" />
          </div>
          <span className="font-display font-bold text-base text-slate-900 whitespace-nowrap">
            Siskeu Sekolah
          </span>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeNav.id === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  isActive
                    ? 'bg-teal-50 text-teal-800 border border-teal-200'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 border border-transparent'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-teal-700' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-3">
          <div>
            <div className="text-xs font-bold text-slate-900 truncate">{user.name}</div>
            <div className="text-[11px] text-slate-500 truncate">{ROLE_DISPLAY[user.role]}</div>
          </div>
          <div className="flex items-center gap-2">
            <button
              onClick={handleRefreshUser}
              title="Sinkronkan ulang hak akses terbaru dari server"
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 bg-white border border-slate-200 hover:bg-slate-100 rounded-md cursor-pointer"
            >
              <RefreshCw className="w-3 h-3" /> Sinkron
            </button>
            <button
              onClick={handleLogout}
              className="flex-1 inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-red-700 bg-white border border-red-200 hover:bg-red-50 rounded-md whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3 h-3" /> Logout / Keluar
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-slate-900/50 flex"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-72 max-w-[85vw] bg-white h-full flex flex-col border-r border-slate-200 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="h-14 px-4 border-b border-slate-200 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-7 h-7 rounded-lg bg-teal-700 flex items-center justify-center shrink-0">
                  <ShieldCheck className="w-3.5 h-3.5 text-white" />
                </div>
                <span className="font-display font-bold text-base text-slate-900">Siskeu Sekolah</span>
              </div>
              <button
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 rounded-lg"
                aria-label="Tutup menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {navItems.map((item) => {
                const Icon = item.icon;
                const isActive = activeNav.id === item.id;
                return (
                  <button
                    key={item.id}
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold ${
                      isActive ? 'bg-teal-50 text-teal-800 border border-teal-200' : 'text-slate-600'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 bg-slate-50/70 space-y-2.5">
              <div>
                <div className="text-xs font-bold text-slate-900 truncate">{user.name}</div>
                <div className="text-[11px] text-slate-500 truncate">{ROLE_DISPLAY[user.role]}</div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    handleRefreshUser();
                    setMobileMenuOpen(false);
                  }}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-lg"
                >
                  <RefreshCw className="w-3.5 h-3.5" /> Sinkron
                </button>
                <button
                  onClick={handleLogout}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg"
                >
                  <LogOut className="w-3.5 h-3.5" /> Logout / Keluar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-14 sm:h-16 bg-white border-b border-slate-200 px-3 sm:px-6 lg:px-8 flex items-center justify-between gap-2 sm:gap-4 no-print">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-1 text-slate-600 hover:text-slate-900 rounded-lg"
              aria-label="Buka menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="text-xs text-slate-500 truncate">
              <span className="hidden sm:inline">Siskeu Sekolah</span>
              <span className="hidden sm:inline mx-2" aria-hidden="true">
                /
              </span>
              <span className="font-semibold text-slate-900">{activeNav.label}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-4 text-xs text-slate-600 shrink-0">
            <span className="hidden md:inline truncate max-w-xs">
              {ROLE_DISPLAY[user.role]}
              {user.campus_scope ? ` · Kampus ${user.campus_scope}` : ''}
            </span>
            <button
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-red-700 bg-red-50 border border-red-200 hover:bg-red-100 rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Logout / Keluar</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-3 sm:p-6 lg:p-8 max-w-7xl w-full mx-auto min-w-0">
          {renderMainContent()}
        </main>
      </div>
    </div>
  );
}
