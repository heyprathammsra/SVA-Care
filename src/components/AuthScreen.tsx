import React, { useState } from 'react';
import { Eye, EyeOff, AlertCircle } from 'lucide-react';
import { SCHOOL_NAME, SCHOOL_LOGO_URL, SCHOOL_LOGO_FALLBACK_URL } from '../utils/seedData';
import type { AuthUser } from '../utils/auth';
import type { NurseDatabase, SheetsSyncHealth } from '../utils/nurseLogic';

export interface LoginSuccessPayload {
  token: string;
  expiresAt?: string;
  user: AuthUser;
  db?: NurseDatabase;
  updatedAt?: string;
  appsScriptUrl?: string;
  isCustomAppsScriptUrl?: boolean;
  autoSyncEnabled?: boolean;
  autoLoginEnabled?: boolean;
  lastSheetsSyncAt?: string;
  lastSheetsSyncMessage?: string;
  sheetsSyncHealth?: SheetsSyncHealth;
}

interface AuthScreenProps {
  onLoginSuccess: (payload: LoginSuccessPayload) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({ onLoginSuccess }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [autoLogin, setAutoLogin] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!username.trim() || !password) {
      setErrorMessage('Please enter both your username and password.');
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'fetch',
        },
        body: JSON.stringify({
          username: username.trim(),
          password,
          autoLogin,
        }),
      });
      const contentType = res.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? ((await res.json()) as Record<string, unknown>)
        : null;

      if (!res.ok || !data || data.status !== 'ok' || !data.token || !data.user) {
        const msg =
          (data && typeof data.message === 'string' && data.message) ||
          'Incorrect username or password. Please try again.';
        setErrorMessage(msg);
        return;
      }

      onLoginSuccess({
        token: String(data.token),
        expiresAt: typeof data.expiresAt === 'string' ? data.expiresAt : undefined,
        user: data.user as AuthUser,
        db: data.db as NurseDatabase | undefined,
        updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
        appsScriptUrl: typeof data.appsScriptUrl === 'string' ? data.appsScriptUrl : undefined,
        isCustomAppsScriptUrl:
          typeof data.isCustomAppsScriptUrl === 'boolean' ? data.isCustomAppsScriptUrl : undefined,
        autoSyncEnabled:
          typeof data.autoSyncEnabled === 'boolean' ? data.autoSyncEnabled : undefined,
        autoLoginEnabled:
          typeof data.autoLoginEnabled === 'boolean' ? data.autoLoginEnabled : autoLogin,
        lastSheetsSyncAt:
          typeof data.lastSheetsSyncAt === 'string' ? data.lastSheetsSyncAt : undefined,
        lastSheetsSyncMessage:
          typeof data.lastSheetsSyncMessage === 'string' ? data.lastSheetsSyncMessage : undefined,
        sheetsSyncHealth:
          data.sheetsSyncHealth && typeof data.sheetsSyncHealth === 'object'
            ? (data.sheetsSyncHealth as SheetsSyncHealth)
            : undefined,
      });
    } catch {
      setErrorMessage('Unable to reach authentication server. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6F7] flex flex-col justify-center items-center px-5 py-12 selection:bg-[#D4F0E1] selection:text-[#14593C]">
      <div className="w-full max-w-[388px] bg-white border border-slate-200/75 rounded-[24px] px-7 py-7 sm:px-9 sm:py-8 shadow-[0_2px_6px_rgba(15,23,42,0.03),0_22px_50px_-24px_rgba(15,23,42,0.14)] page-enter">
        <div className="text-center mb-6">
          <div className="inline-flex items-center justify-center mb-3">
            <img
              src={SCHOOL_LOGO_URL}
              alt={`${SCHOOL_NAME} Crest`}
              onError={(e) => {
                e.currentTarget.onerror = null;
                e.currentTarget.src = SCHOOL_LOGO_FALLBACK_URL;
              }}
              className="h-16 w-auto object-contain sva-logo-crisp"
            />
          </div>
          <h1 className="text-xl font-semibold text-slate-900 font-display tracking-tight">
            {SCHOOL_NAME}
          </h1>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && (
            <div
              role="alert"
              data-testid="login-error-banner"
              className="banner-enter p-3 bg-rose-50/90 border border-rose-200/80 rounded-xl flex items-start gap-2.5 text-xs text-rose-900"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span className="leading-relaxed">{errorMessage}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="login-username"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Username
            </label>
            <input
              id="login-username"
              data-testid="login-username-input"
              type="text"
              autoComplete="username"
              autoFocus
              value={username}
              onChange={(e) => {
                setUsername(e.target.value);
                if (errorMessage) setErrorMessage(null);
              }}
              placeholder="Enter your username"
              className="w-full h-11 px-3.5 text-sm text-slate-900 bg-slate-50/60 border border-slate-200/90 rounded-xl placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:outline-none focus:border-[#2E8B63] transition-colors duration-150"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-slate-700 mb-1.5"
            >
              Password
            </label>
            <div className="relative">
              <input
                id="login-password"
                data-testid="login-password-input"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => {
                  setPassword(e.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="Enter your password"
                className="w-full h-11 pl-3.5 pr-11 text-sm text-slate-900 bg-slate-50/60 border border-slate-200/90 rounded-xl placeholder:text-slate-400 hover:border-slate-300 focus:bg-white focus:outline-none focus:border-[#2E8B63] transition-colors duration-150"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 sm:w-8 sm:h-8 sm:right-2 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors duration-150 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <label
            htmlFor="login-autologin"
            className="flex items-center gap-2.5 text-xs font-medium text-slate-700 cursor-pointer select-none py-0.5"
          >
            <input
              id="login-autologin"
              data-testid="login-autologin-toggle"
              type="checkbox"
              checked={autoLogin}
              onChange={(e) => setAutoLogin(e.target.checked)}
              className="w-4 h-4 rounded border-slate-300 text-[#2E8B63] accent-[#2E8B63] cursor-pointer shrink-0"
            />
            <span>Keep me signed in on this computer</span>
          </label>

          <div className="pt-1">
            <button
              type="submit"
              data-testid="login-submit-button"
              disabled={isSubmitting}
              className="w-full h-11 px-4 text-sm font-semibold text-[#14593C] bg-[#E4F5EC] border border-[#B0DEC5] hover:bg-[#D2EEDF] hover:text-[#0F462F] active:scale-[0.99] rounded-xl transition-all duration-150 disabled:opacity-60 cursor-pointer shadow-[0_1px_2px_rgba(46,139,99,0.08)]"
            >
              {isSubmitting ? 'Signing in...' : 'Sign in'}
            </button>
          </div>
        </form>
      </div>
      <p className="mt-5 text-xs text-slate-500">
        Authorized staff access only
      </p>
    </div>
  );
};
