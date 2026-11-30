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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          password,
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
    <div className="min-h-screen bg-white flex flex-col justify-center items-center px-5 py-12">
      <div className="w-full max-w-[340px]">
        <div className="text-center mb-8">
          <img
            src={SCHOOL_LOGO_URL}
            alt={`${SCHOOL_NAME} Crest`}
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = SCHOOL_LOGO_FALLBACK_URL;
            }}
            className="h-24 w-auto object-contain mx-auto mb-4 sva-logo-crisp"
          />
          <h1 className="text-xl font-semibold text-zinc-950 font-display tracking-tight">
            {SCHOOL_NAME}
          </h1>
          <p className="text-xs text-zinc-500 mt-1">
            School Infirmary Portal
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage && (
            <div
              role="alert"
              data-testid="login-error-banner"
              className="p-3 bg-rose-50/80 border border-rose-200/80 rounded-xl flex items-start gap-2 text-xs text-rose-800"
            >
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
              <span>{errorMessage}</span>
            </div>
          )}

          <div>
            <label
              htmlFor="login-username"
              className="block text-xs font-medium text-zinc-700 mb-1.5"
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
              placeholder="Enter username"
              className="w-full h-11 px-3.5 text-sm text-zinc-950 bg-white border border-zinc-200 rounded-xl placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/5 transition-colors duration-100"
            />
          </div>

          <div>
            <label
              htmlFor="login-password"
              className="block text-xs font-medium text-zinc-700 mb-1.5"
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
                placeholder="Enter password"
                className="w-full h-11 pl-3.5 pr-10 text-sm text-zinc-950 bg-white border border-zinc-200 rounded-xl placeholder:text-zinc-400 focus:outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/5 transition-colors duration-100"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-3 top-3 p-0.5 text-zinc-400 hover:text-zinc-700 transition-colors duration-100 cursor-pointer"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <div className="pt-2">
            <button
              type="submit"
              data-testid="login-submit-button"
              disabled={isSubmitting}
              className="w-full h-11 px-4 text-sm font-medium text-white bg-zinc-900 hover:bg-zinc-800 rounded-xl transition-colors duration-100 disabled:opacity-60 cursor-pointer"
            >
              {isSubmitting ? 'Signing in...' : 'Sign in'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
