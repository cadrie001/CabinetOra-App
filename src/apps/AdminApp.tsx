import React, { useEffect, useState } from 'react';
import { ShieldAlert } from 'lucide-react';
import { AdminDashboard } from '../components/AdminDashboard';
import { AuthScreen } from '../components/AuthScreen';
import { BrandLogo } from '../components/BrandLogo';
import { apiLogout, setAdminMfaToken, setAuthToken } from '../services/api';
import { loadThemePreference, saveThemePreference } from '../storage/db';
import { AuthUser } from '../types';

export default function AdminApp() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [theme] = useState<'light' | 'dark'>(() => loadThemePreference());

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    saveThemePreference(theme);
  }, [theme]);

  const handleLogout = () => {
    void apiLogout();
    setAdminMfaToken(null);
    setAuthToken(null);
    setAuthUser(null);
  };

  if (!authUser) {
    return (
      <AuthScreen
        lockedPortal="admin"
        onAuthenticated={(user) => setAuthUser(user)}
      />
    );
  }

  if (authUser.role !== 'admin') {
    return (
      <div className="min-h-screen bg-[#F5F7FA] dark:bg-[#0B1320] text-[#172B45] dark:text-slate-100 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] p-6 text-center space-y-4">
          <div className="flex justify-center">
            <BrandLogo variant="compact" />
          </div>
          <div className="flex items-center justify-center gap-2 text-red-600 dark:text-red-400 text-sm font-bold">
            <ShieldAlert className="w-4 h-4" />
            <span>Administrator Privileges Required</span>
          </div>
          <p className="text-xs text-[#64748B] dark:text-slate-400 leading-relaxed">
            This application is restricted to CABINETORA platform administrators. Sign out to switch accounts or open the Client Designer app.
          </p>
          <div className="flex items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={handleLogout}
              className="px-4 py-2 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold cursor-pointer"
            >
              Sign Out
            </button>
            <a
              href="/"
              className="px-4 py-2 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800"
            >
              Open Client App
            </a>
          </div>
        </div>
      </div>
    );
  }

  return <AdminDashboard user={authUser} onLogout={handleLogout} />;
}
