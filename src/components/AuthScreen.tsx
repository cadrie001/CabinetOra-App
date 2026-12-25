import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Eye,
  EyeOff,
  FileText,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  User,
  X,
} from 'lucide-react';
import {
  ApiError,
  apiAcceptCompanyInvite,
  apiClaimAdminBootstrap,
  apiCompletePaidDeviceChange,
  apiConfirmPasswordReset,
  apiCreatePaymentCheckout,
  apiGetAdminBootstrapStatus,
  apiLogin,
  apiRegister,
  apiRegisterDevice,
  apiRequestAdminLoginEmailFallback,
  apiRequestDeviceChange,
  apiRequestPasswordReset,
  apiResendVerification,
  apiSandboxSettlePayment,
  apiVerifyEmail,
} from '../services/api';
import { Capacitor } from '@capacitor/core';
import { getDeviceIdentityPayload } from '../services/deviceIdentity';
import { firebaseGoogleLogin } from '../services/firebaseBackend';
import { AuthUser } from '../types';
import { BrandLogo } from './BrandLogo';

export type PortalAppMode = 'client' | 'admin' | 'support_staff';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser) => void;
  lockedPortal?: PortalAppMode;
}

type LoginRoleToggle = PortalAppMode;
type AuthStep =
  | 'auth'
  | 'verify_email'
  | 'register_device'
  | 'mfa_login'
  | 'device_transfer'
  | 'forgot_password'
  | 'accept_invite'
  | 'reset_password_token';

const REMEMBER_EMAIL_KEY = 'cabinetora_remember_email';

export const AuthScreen: React.FC<AuthScreenProps> = ({ onAuthenticated, lockedPortal }) => {
  const [loginRole, setLoginRole] = useState<LoginRoleToggle>(lockedPortal ?? 'client');
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [step, setStep] = useState<AuthStep>('auth');

  // Shared credentials
  const [email, setEmail] = useState<string>(() => {
    try {
      return localStorage.getItem(REMEMBER_EMAIL_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [rememberMe, setRememberMe] = useState<boolean>(() => {
    try {
      return Boolean(localStorage.getItem(REMEMBER_EMAIL_KEY));
    } catch {
      return true;
    }
  });
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [accountType, setAccountType] = useState<'individual' | 'company'>('individual');
  const [companyName, setCompanyName] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [legalDocModal, setLegalDocModal] = useState<'terms' | 'privacy' | null>(null);

  // Verification / MFA / Device transfer / Reset / Invite state
  const [verificationCode, setVerificationCode] = useState('');
  const [sandboxCodeHint, setSandboxCodeHint] = useState<string | null>(null);
  const [mfaCode, setMfaCode] = useState('');
  const [mfaIsTotp, setMfaIsTotp] = useState(false);
  const [sandboxMfaHint, setSandboxMfaHint] = useState<string | null>(null);

  const [deviceInfo, setDeviceInfo] = useState<{
    installationId: string;
    deviceName: string;
    platform: string;
  } | null>(null);

  // Blocked device transfer state
  const [currentDeviceName, setCurrentDeviceName] = useState<string | null>(null);
  const [freeRemaining, setFreeRemaining] = useState<number>(1);
  const [transferFeeInfo, setTransferFeeInfo] = useState<{
    feeAmount: number;
    totalAmount: number;
    currency: string;
  } | null>(null);
  const [pendingDevicePaymentId, setPendingDevicePaymentId] = useState<string | null>(null);

  // Invite & password reset token state
  const [inviteToken, setInviteToken] = useState('');
  const [resetToken, setResetToken] = useState('');

  // First-run admin bootstrap
  const [needsAdminBootstrap, setNeedsAdminBootstrap] = useState(false);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  useEffect(() => {
    void getDeviceIdentityPayload().then((d) =>
      setDeviceInfo({
        installationId: d.installationId,
        deviceName: d.deviceName,
        platform: d.platform,
      }),
    ).catch((err: unknown) => {
      setError(err instanceof Error ? err.message : 'Could not access device storage. Reopen the app.');
    });

    const params = new URLSearchParams(window.location.search);
    const inv = params.get('inviteToken');
    const rst = params.get('resetToken');
    if (inv) {
      setInviteToken(inv);
      setStep('accept_invite');
    } else if (rst) {
      setResetToken(rst);
      setStep('reset_password_token');
    }

    if (!lockedPortal || lockedPortal === 'admin') {
      void apiGetAdminBootstrapStatus()
        .then((res) => setNeedsAdminBootstrap(res.needsBootstrap))
        .catch(() => {});
    }
  }, [lockedPortal]);

  const persistRememberPreference = (addr: string) => {
    try {
      if (rememberMe && addr.trim()) {
        localStorage.setItem(REMEMBER_EMAIL_KEY, addr.trim());
      } else {
        localStorage.removeItem(REMEMBER_EMAIL_KEY);
      }
    } catch {
      // Ignore storage access failures
    }
  };

  const resetMessages = () => {
    setError(null);
    setInfoMsg(null);
  };

  const handleGoogleSignIn = async () => {
    resetMessages();
    setLoading(true);
    try {
      if (loginRole === 'admin') throw new Error('Administrator sign-in requires a password and Authenticator code.');
      const user = await firebaseGoogleLogin({loginRole,existingPassword:password,acceptedTerms});
      persistRememberPreference(user.email);
      setPassword('');
      onAuthenticated(user);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Google Sign-In failed. Please try again.',
      );
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      persistRememberPreference(email);
      const res = await apiLogin({
        email: email.trim(),
        password,
        loginRole,
        mfaCode: step === 'mfa_login' ? mfaCode.trim() : undefined,
        registerDeviceIfNone: loginRole === 'admin',
      });
      if (res.requiresMfa) {
        setStep('mfa_login');
        setMfaIsTotp(Boolean(res.totpEnabled));
        setSandboxMfaHint(res.sandboxMfaCode ?? null);
        setInfoMsg(res.message || 'Enter your 6-digit administrator MFA verification code.');
        return;
      }
      if (res.user) {
        onAuthenticated(res.user);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'EMAIL_VERIFICATION_REQUIRED') {
          setStep('verify_email');
          try {
            const resend = await apiResendVerification(email.trim());
            setSandboxCodeHint(resend.sandboxVerificationCode ?? null);
            setInfoMsg(
              resend.emailSent
                ? `Your email is not verified yet. A fresh 6-digit verification code has been sent to ${email.trim()}.`
                : 'Your email is not verified yet. Enter your 6-digit verification code or click Resend.',
            );
          } catch {
            setInfoMsg('Your email is not verified yet. Enter your verification code or request a new one.');
          }
        } else if (err.code === 'DEVICE_REGISTRATION_REQUIRED') {
          setStep('register_device');
          setInfoMsg('Please register this device to complete account setup.');
        } else if (err.code === 'DEVICE_MISMATCH') {
          setCurrentDeviceName(
            typeof err.data?.currentDeviceName === 'string'
              ? err.data.currentDeviceName
              : 'Another Registered Device',
          );
          setFreeRemaining(
            typeof err.data?.freeDeviceChangesRemaining === 'number'
              ? err.data.freeDeviceChangesRemaining
              : 1,
          );
          setStep('device_transfer');
          setError(err.message);
        } else if (err.code === 'ROLE_ACCESS_DENIED') {
          setError(
            lockedPortal
              ? `${err.message} Please sign in with an account belonging to this portal or switch to the corresponding CABINETORA app.`
              : `${err.message} If you registered as a standard user or company, switch Portal Access to "Client".`,
          );
        } else {
          setError(err.message);
        }
      } else {
        setError('Unable to reach server. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      persistRememberPreference(email);
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
      const res = await apiRegister({
        email: email.trim(),
        password,
        fullName: fullName.trim(),
        phone: phone.trim(),
        accountType,
        companyName: accountType === 'company' ? companyName.trim() : undefined,
        organisationName: accountType === 'company' ? companyName.trim() : 'Studio Joinery & Cabinets',
        acceptedTerms,
        billingTimezone: tz,
      });
      if (res.requiresVerification) {
        setSandboxCodeHint(res.sandboxVerificationCode ?? null);
        setStep('verify_email');
        if (res.emailSent) {
          setInfoMsg(`A 6-digit verification code has been emailed to ${res.email}.`);
        } else if (!res.sandboxVerificationCode) {
          setError(
            'Account created, but the verification email could not be delivered. Do not create another account. Tap Resend after email delivery is restored.',
          );
        } else {
          setInfoMsg(`A verification code has been issued for ${res.email}.`);
        }
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Registration failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      const res = await apiVerifyEmail({
        email: email.trim(),
        code: verificationCode.trim(),
      });
      if (res.verified) {
        setStep('register_device');
        setInfoMsg(res.message || 'Email verified. Register this device to continue.');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendVerification = async () => {
    resetMessages();
    setLoading(true);
    try {
      const res = await apiResendVerification(email.trim());
      setSandboxCodeHint(res.sandboxVerificationCode ?? null);
      if (res.alreadyVerified) {
        setStep('register_device');
        setInfoMsg('Your email is already verified. Register this device to continue.');
      } else if (res.emailSent) {
        setInfoMsg(`A fresh 6-digit verification code was sent to ${email.trim()}.`);
      } else if (!res.sandboxVerificationCode) {
        setError('The verification email could not be delivered. Please try again later or contact support.');
      } else {
        setInfoMsg('A fresh 6-digit verification code was issued.');
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not resend code.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterCurrentDevice = async () => {
    resetMessages();
    setLoading(true);
    try {
      const res = await apiRegisterDevice({ email: email.trim(), password });
      onAuthenticated(res.user);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_VERIFICATION_REQUIRED') {
        setStep('verify_email');
        setInfoMsg('Please verify your email before registering this device.');
      } else if (err instanceof ApiError && err.code === 'DEVICE_MISMATCH') {
        setStep('device_transfer');
        setError(err.message);
      } else {
        setError(err instanceof ApiError ? err.message : 'Device registration failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRequestDeviceTransfer = async () => {
    resetMessages();
    setLoading(true);
    try {
      const res = await apiRequestDeviceChange({
        email: email.trim(),
        password,
      });
      if (res.transferred && res.user) {
        onAuthenticated(res.user);
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 402 && err.code === 'DEVICE_CHANGE_PAYMENT_REQUIRED') {
        setError(err.message);
        setFreeRemaining(0);
        setTransferFeeInfo({
          feeAmount: Number(err.data?.feeAmount ?? 149),
          totalAmount: Number(err.data?.totalAmount ?? 171.35),
          currency: String(err.data?.currency ?? 'ZAR'),
        });
      } else {
        setError(err instanceof ApiError ? err.message : 'Device transfer failed.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleInitiatePaidDeviceChange = async () => {
    resetMessages();
    setLoading(true);
    try {
      const checkout = await apiCreatePaymentCheckout({
        purpose: 'device_change',
        email: email.trim(),
        password,
        provider: 'card_gateway',
      });
      setPendingDevicePaymentId(checkout.payment.id);
      setInfoMsg(
        `Checkout created (${checkout.payment.currency} ${checkout.payment.totalAmount.toFixed(2)}). Complete gateway verification below.`,
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to start payment checkout.');
    } finally {
      setLoading(false);
    }
  };

  const handleSettleDevicePayment = async (outcome: 'confirmed' | 'failed') => {
    if (!pendingDevicePaymentId) return;
    resetMessages();
    setLoading(true);
    try {
      const settle = await apiSandboxSettlePayment(pendingDevicePaymentId, outcome);
      if (settle.paymentStatus === 'failed') {
        setError(
          'Payment failed. Your previous registered device remains active and unchanged.',
        );
        setPendingDevicePaymentId(null);
        return;
      }
      const completed = await apiCompletePaidDeviceChange({
        email: email.trim(),
        password,
        paymentId: pendingDevicePaymentId,
      });
      onAuthenticated(completed.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAdminBootstrapClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      const res = await apiClaimAdminBootstrap({
        fullName: fullName.trim() || 'Platform Administrator',
        email: email.trim(),
        password,
        phone: phone.trim(),
      });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Admin setup failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleAcceptInviteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      const res = await apiAcceptCompanyInvite({
        inviteToken: inviteToken.trim(),
        password,
        fullName: fullName.trim() || undefined,
        phone: phone.trim() || undefined,
      });
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not accept employee invitation.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      const res = await apiRequestPasswordReset(email.trim());
      if (res.emailConfigured === false) {
        setError(res.message);
      } else {
        setInfoMsg(res.message);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not send reset link.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetConfirmSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    resetMessages();
    setLoading(true);
    try {
      await apiConfirmPasswordReset({ resetToken: resetToken.trim(), newPassword: password });
      setInfoMsg('Password updated cleanly. You can now sign in.');
      setStep('auth');
      setPassword('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  const inputBaseClass =
    'w-full h-11 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0B1320] text-sm text-[#172B45] dark:text-slate-100 placeholder:text-[#64748B]/70 focus:outline-none focus:border-[#0756A5] focus:ring-2 focus:ring-[#0756A5]/20 transition-colors';

  return (
    <div className="min-h-screen w-full bg-[#F5F7FA] dark:bg-[#0B1320] text-[#172B45] dark:text-slate-100 flex flex-col justify-center items-center px-4 py-6 sm:px-6 lg:px-8">
      <div className="w-full max-w-[460px] rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] shadow-xl overflow-hidden">
        {/* Brand Identity Header — Strictly CABINETORA Logo, Motto & Exact Statement */}
        <div className="relative bg-white dark:bg-[#111C2E] px-6 pt-7 pb-5 border-b border-[#E2E8F0] dark:border-[#1E2E47] text-center">
          <div className="absolute inset-x-0 top-0 h-1.5 bg-gradient-to-r from-[#082D5B] via-[#0756A5] to-[#F36C0B]" />
          <div className="flex flex-col items-center">
            <BrandLogo variant="full" showTagline={false} />
            <div className="mt-3 text-[11px] sm:text-xs font-bold tracking-[0.18em] uppercase text-[#082D5B] dark:text-slate-200">
              DESIGN <span className="text-[#F36C0B] mx-1">•</span> CALCULATE{' '}
              <span className="text-[#F36C0B] mx-1">•</span> MANUFACTURE
            </div>
            <p className="mt-1.5 text-xs sm:text-sm font-medium text-[#64748B] dark:text-slate-400">
              {loginRole === 'admin'
                ? 'Administrator Console & Licensing Portal'
                : loginRole === 'support_staff'
                  ? 'Support Agent Workspace & Escalation Desk'
                  : 'Cabinet Design & Manufacturing Software'}
            </p>
          </div>
        </div>

        <div className="p-5 sm:p-7 space-y-4">
          {/* Role Toggle shown only when not locked to a dedicated portal app */}
          {step === 'auth' && !lockedPortal && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                Portal Access
              </div>
              <div className="grid grid-cols-3 p-1 rounded-xl bg-[#F5F7FA] dark:bg-[#0B1320] border border-[#E2E8F0] dark:border-[#1E2E47] gap-1">
                {(
                  [
                    ['client', 'Client'],
                    ['admin', 'Admin'],
                    ['support_staff', 'Support'],
                  ] as [LoginRoleToggle, string][]
                ).map(([roleKey, label]) => (
                  <button
                    key={roleKey}
                    type="button"
                    onClick={() => {
                      setLoginRole(roleKey);
                      if (roleKey !== 'client') setMode('login');
                      resetMessages();
                    }}
                    className={`py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                      loginRole === roleKey
                        ? 'bg-[#082D5B] text-white shadow-xs'
                        : 'text-[#64748B] dark:text-slate-400 hover:text-[#172B45] dark:hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {error && (
            <div className="px-3.5 py-2.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {infoMsg && (
            <div className="px-3.5 py-2.5 rounded-xl border border-[#0756A5]/30 dark:border-[#0756A5]/50 bg-[#0756A5]/5 dark:bg-[#0756A5]/15 text-xs text-[#082D5B] dark:text-sky-200 flex items-start gap-2">
              <ShieldCheck className="w-4 h-4 text-[#0756A5] dark:text-sky-300 shrink-0 mt-0.5" />
              <span>{infoMsg}</span>
            </div>
          )}

          {/* First-Run Admin Setup when Admin role selected & no admin seeded */}
          {step === 'auth' && loginRole === 'admin' && needsAdminBootstrap && (
            <form
              onSubmit={handleAdminBootstrapClaim}
              className="space-y-3 border border-[#E2E8F0] dark:border-[#1E2E47] rounded-2xl p-4 bg-[#F5F7FA] dark:bg-[#0B1320]"
            >
              <div className="text-xs font-bold text-[#082D5B] dark:text-white">
                First-Run Administrator Setup
              </div>
              <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                No administrator exists yet. Claim the primary platform Administrator account (MFA automatically enabled).
              </p>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Administrator Full Name"
                className={`${inputBaseClass} px-3.5`}
              />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@company.com"
                className={`${inputBaseClass} px-3.5`}
              />
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Strong password (8+ chars, letters & numbers)"
                  className={`${inputBaseClass} pl-3.5 pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#172B45] dark:hover:text-white cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold cursor-pointer transition-colors"
              >
                {loading ? 'Creating Administrator...' : 'Claim Administrator Account'}
              </button>
            </form>
          )}

          {/* Standard Sign-In / Registration View */}
          {step === 'auth' && !(loginRole === 'admin' && needsAdminBootstrap) && (
            <>
              {loginRole !== 'admin' && !Capacitor.isNativePlatform() && (
                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleGoogleSignIn}
                    className="w-full h-11 rounded-xl border border-[#E2E8F0] dark:border-[#2A3F63] bg-white dark:bg-[#17253B] hover:bg-[#F8FAFC] dark:hover:bg-[#1E304C] text-xs font-semibold text-[#172B45] dark:text-white flex items-center justify-center gap-2.5 shadow-xs transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                      />
                    </svg>
                    <span>Continue with Google</span>
                  </button>

                  <div className="relative flex items-center py-0.5">
                    <div className="flex-grow border-t border-[#E2E8F0] dark:border-[#1E2E47]" />
                    <span className="mx-3 text-[10px] font-semibold uppercase tracking-wider text-[#64748B] dark:text-slate-400">
                      or email account
                    </span>
                    <div className="flex-grow border-t border-[#E2E8F0] dark:border-[#1E2E47]" />
                  </div>

                </div>
              )}
              {loginRole === 'client' && (
                  <div className="grid grid-cols-2 p-1 rounded-xl bg-[#F5F7FA] dark:bg-[#0B1320] border border-[#E2E8F0] dark:border-[#1E2E47]">
                    <button
                      type="button"
                      onClick={() => {
                        setMode('login');
                        resetMessages();
                      }}
                      className={`py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        mode === 'login'
                          ? 'bg-white dark:bg-[#1A2942] text-[#082D5B] dark:text-white border border-[#E2E8F0] dark:border-[#2A3F63] shadow-xs'
                          : 'text-[#64748B] dark:text-slate-400 hover:text-[#172B45] dark:hover:text-white'
                      }`}
                    >
                      Sign In
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMode('register');
                        resetMessages();
                      }}
                      className={`py-2 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                        mode === 'register'
                          ? 'bg-white dark:bg-[#1A2942] text-[#082D5B] dark:text-white border border-[#E2E8F0] dark:border-[#2A3F63] shadow-xs'
                          : 'text-[#64748B] dark:text-slate-400 hover:text-[#172B45] dark:hover:text-white'
                      }`}
                    >
                      Create Account
                    </button>
                  </div>
              )}

              <form
                onSubmit={mode === 'login' || loginRole !== 'client' ? handleLoginSubmit : handleRegisterSubmit}
                className="space-y-3.5"
              >
                {mode === 'register' && loginRole === 'client' && (
                  <>
                    <div className="space-y-1.5">
                      <span className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400">
                        Account Type
                      </span>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => setAccountType('individual')}
                          className={`h-10 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                            accountType === 'individual'
                              ? 'border-[#F36C0B] bg-[#F36C0B]/10 text-[#082D5B] dark:text-white'
                              : 'border-[#E2E8F0] dark:border-[#1E2E47] text-[#64748B] dark:text-slate-400 hover:border-[#0756A5]'
                          }`}
                        >
                          Individual (1 Device)
                        </button>
                        <button
                          type="button"
                          onClick={() => setAccountType('company')}
                          className={`h-10 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                            accountType === 'company'
                              ? 'border-[#F36C0B] bg-[#F36C0B]/10 text-[#082D5B] dark:text-white'
                              : 'border-[#E2E8F0] dark:border-[#1E2E47] text-[#64748B] dark:text-slate-400 hover:border-[#0756A5]'
                          }`}
                        >
                          Company (5 / 10 / 10+ Seats)
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                          Full Name
                        </label>
                        <div className="relative">
                          <User className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            required
                            autoComplete="name"
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            placeholder="Sipho Ndlovu"
                            className={`${inputBaseClass} pl-9 pr-3`}
                          />
                        </div>
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                          Phone Number
                        </label>
                        <div className="relative">
                          <Phone className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="tel"
                            required
                            autoComplete="tel"
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            placeholder="+27 82 000 0000"
                            className={`${inputBaseClass} pl-9 pr-3`}
                          />
                        </div>
                      </div>
                    </div>

                    {accountType === 'company' && (
                      <div>
                        <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                          Company / Workshop Name
                        </label>
                        <div className="relative">
                          <Building2 className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                          <input
                            type="text"
                            required
                            autoComplete="organization"
                            value={companyName}
                            onChange={(e) => setCompanyName(e.target.value)}
                            placeholder="Precision Kitchens (Pty) Ltd"
                            className={`${inputBaseClass} pl-9 pr-3`}
                          />
                        </div>
                      </div>
                    )}
                  </>
                )}

                <div>
                  <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                    Email Address
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="email"
                      required
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@workshop.com"
                      className={`${inputBaseClass} pl-9 pr-3`}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#64748B] dark:text-slate-400 mb-1">
                    Password {mode === 'register' ? '(8+ chars, letters & numbers)' : ''}
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                      minLength={mode === 'register' ? 8 : 1}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className={`${inputBaseClass} pl-9 pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((s) => !s)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      title={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] hover:text-[#082D5B] dark:hover:text-white cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {/* Remember Me & Forgot Password Row */}
                <div className="flex items-center justify-between gap-2 text-xs">
                  <label className="inline-flex items-center gap-2 text-[#64748B] dark:text-slate-400 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded border-[#E2E8F0] dark:border-[#1E2E47] accent-[#082D5B] cursor-pointer"
                    />
                    <span>Remember me</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      resetMessages();
                      setStep('forgot_password');
                    }}
                    className="font-semibold text-[#0756A5] dark:text-sky-400 hover:text-[#F36C0B] transition-colors cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>

                {mode === 'register' && loginRole === 'client' && (
                  <label className="flex items-start gap-2.5 text-[11px] text-[#64748B] dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      required
                      checked={acceptedTerms}
                      onChange={(e) => setAcceptedTerms(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-[#E2E8F0] accent-[#F36C0B] cursor-pointer"
                    />
                    <span>
                      I accept the CABINETORA{' '}
                      <button
                        type="button"
                        onClick={() => setLegalDocModal('terms')}
                        className="font-semibold text-[#0756A5] dark:text-sky-400 underline hover:text-[#F36C0B] cursor-pointer"
                      >
                        Terms of Service
                      </button>{' '}
                      &amp;{' '}
                      <button
                        type="button"
                        onClick={() => setLegalDocModal('privacy')}
                        className="font-semibold text-[#0756A5] dark:text-sky-400 underline hover:text-[#F36C0B] cursor-pointer"
                      >
                        Privacy Policy
                      </button>
                      .
                    </span>
                  </label>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 rounded-xl bg-gradient-to-r from-[#082D5B] to-[#0756A5] hover:from-[#0756A5] hover:to-[#082D5B] disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 border-b-2 border-[#F36C0B] shadow-sm cursor-pointer transition-all"
                >
                  <span>
                    {loading
                      ? (mode === 'register' && loginRole === 'client' ? 'Creating account…' : 'Authenticating…')
                      : mode === 'register' && loginRole === 'client'
                        ? 'Create Account & Verify Email'
                        : `Sign In${
                            loginRole === 'admin'
                              ? ' as Administrator'
                              : loginRole === 'support_staff'
                                ? ' as Support Agent'
                                : ''
                          }`}
                  </span>
                  <ArrowRight className="w-4 h-4 text-[#F36C0B]" />
                </button>
              </form>

              <div className="pt-2 border-t border-[#E2E8F0] dark:border-[#1E2E47] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B] dark:text-slate-400">
                <button
                  type="button"
                  onClick={() => {
                    resetMessages();
                    setStep('accept_invite');
                  }}
                  className="font-medium hover:text-[#082D5B] dark:hover:text-white cursor-pointer"
                >
                  Have a company invite token?
                </button>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setLegalDocModal('terms')}
                    className="hover:text-[#082D5B] dark:hover:text-white underline cursor-pointer"
                  >
                    Terms
                  </button>
                  <button
                    type="button"
                    onClick={() => setLegalDocModal('privacy')}
                    className="hover:text-[#082D5B] dark:hover:text-white underline cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                </div>
              </div>
            </>
          )}

          {/* Step: Email Verification */}
          {step === 'verify_email' && (
            <form onSubmit={handleVerifyEmailSubmit} className="space-y-3.5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#082D5B] dark:text-white">
                <Mail className="w-4 h-4 text-[#F36C0B]" />
                <span>Verify Your Email Address</span>
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                Enter the 6-digit verification code sent to{' '}
                <strong className="text-[#172B45] dark:text-white">{email}</strong>.
              </p>
              {sandboxCodeHint && (
                <div className="p-2.5 rounded-xl bg-[#F5F7FA] dark:bg-[#0B1320] border border-[#E2E8F0] dark:border-[#1E2E47] text-[11px] font-mono flex items-center justify-between">
                  <span>
                    Verification Code: <strong>{sandboxCodeHint}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setVerificationCode(sandboxCodeHint)}
                    className="text-[#F36C0B] font-semibold hover:underline cursor-pointer"
                  >
                    Fill
                  </button>
                </div>
              )}
              <input
                type="text"
                required
                value={verificationCode}
                onChange={(e) => setVerificationCode(e.target.value)}
                placeholder="6-digit code"
                className={`${inputBaseClass} px-3.5 font-mono tracking-widest`}
              />
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 h-10 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold border-b-2 border-[#F36C0B] cursor-pointer"
                >
                  {loading ? 'Verifying...' : 'Verify Email'}
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleResendVerification}
                  className="h-10 px-3.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] text-xs font-semibold text-[#172B45] dark:text-slate-200 cursor-pointer"
                >
                  Resend
                </button>
              </div>
              <button
                type="button"
                onClick={() => setStep('auth')}
                className="text-xs text-[#64748B] hover:text-[#082D5B] dark:hover:text-white hover:underline cursor-pointer"
              >
                ← Back to Sign In
              </button>
            </form>
          )}

          {/* Step: Initial Device Registration */}
          {step === 'register_device' && (
            <div className="space-y-3.5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#082D5B] dark:text-white">
                <Smartphone className="w-4 h-4 text-[#F36C0B]" />
                <span>Register Authorised Device</span>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0B1320] p-3 text-xs space-y-1">
                <div className="font-semibold text-[#172B45] dark:text-white">
                  {deviceInfo?.deviceName ?? 'Browser Installation'}
                </div>
                <div className="font-mono text-[11px] text-[#64748B]">
                  Installation ID: {deviceInfo?.installationId ?? '...'}
                </div>
              </div>
              <p className="text-[11px] text-[#64748B] dark:text-slate-400 leading-relaxed">
                This account permits strictly 1 active device and 1 active session at a time. Device registration combines unique installation tokens with signed server-side session verification.
              </p>
              <button
                type="button"
                disabled={loading}
                onClick={handleRegisterCurrentDevice}
                className="w-full h-11 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold border-b-2 border-[#F36C0B] inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <CheckCircle2 className="w-4 h-4 text-[#F36C0B]" />
                <span>{loading ? 'Registering...' : 'Register This Device & Enter Workspace'}</span>
              </button>
            </div>
          )}

          {/* Step: Admin MFA Login */}
          {step === 'mfa_login' && (
            <form onSubmit={handleLoginSubmit} className="space-y-3.5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#082D5B] dark:text-white">
                <KeyRound className="w-4 h-4 text-[#F36C0B]" />
                <span>Administrator Multi-Factor Authentication</span>
              </div>
              <p className="text-xs text-[#64748B] dark:text-slate-400">
                {mfaIsTotp
                  ? 'Open your authenticator app (Google Authenticator, Authy, 1Password, or Apple Passwords) and enter the current 6-digit code.'
                  : 'Enter the 6-digit verification code sent to your administrator email address.'}
              </p>
              {sandboxMfaHint && (
                <div className="p-2.5 rounded-xl bg-[#F5F7FA] dark:bg-[#0B1320] border border-[#E2E8F0] dark:border-[#1E2E47] text-[11px] font-mono flex items-center justify-between">
                  <span>
                    MFA Code: <strong>{sandboxMfaHint}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => setMfaCode(sandboxMfaHint)}
                    className="text-[#F36C0B] font-semibold hover:underline cursor-pointer"
                  >
                    Fill
                  </button>
                </div>
              )}
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                placeholder={mfaIsTotp ? '6-digit authenticator code' : '6-digit MFA code'}
                className={`${inputBaseClass} px-3.5 font-mono tracking-widest`}
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold border-b-2 border-[#F36C0B] cursor-pointer"
              >
                {loading ? 'Verifying MFA...' : 'Complete Administrator Sign In'}
              </button>
              <div className="flex items-center justify-between gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setStep('auth');
                    setMfaCode('');
                    setMfaIsTotp(false);
                    setSandboxMfaHint(null);
                  }}
                  className="text-[#64748B] hover:underline cursor-pointer"
                >
                  ← Back
                </button>
                <button
                  type="button"
                  disabled={loading}
                  onClick={async () => {
                    resetMessages();
                    setLoading(true);
                    try {
                      const fb = await apiRequestAdminLoginEmailFallback(email.trim(), password);
                      setSandboxMfaHint(fb.sandboxMfaCode ?? null);
                      setInfoMsg(fb.message);
                    } catch (err) {
                      setError(
                        err instanceof ApiError ? err.message : 'Unable to send backup email code.',
                      );
                    } finally {
                      setLoading(false);
                    }
                  }}
                  className="font-semibold text-[#0756A5] dark:text-sky-400 hover:underline cursor-pointer disabled:opacity-50"
                >
                  {mfaIsTotp ? 'Send Email Backup Code instead' : 'Resend Email MFA Code'}
                </button>
              </div>
            </form>
          )}

          {/* Step: 1-Account = 1-Device Transfer / Paid Change Wizard */}
          {step === 'device_transfer' && (
            <div className="space-y-3.5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#082D5B] dark:text-white">
                <Smartphone className="w-4 h-4 text-[#F36C0B]" />
                <span>Device Transfer Verification</span>
              </div>
              <div className="rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0B1320] p-3 text-xs space-y-1">
                <div>
                  Currently Registered: <strong>{currentDeviceName}</strong>
                </div>
                <div>
                  This Device: <strong>{deviceInfo?.deviceName}</strong>
                </div>
                <div className="text-[11px] text-[#64748B]">
                  Free monthly device transfers remaining: <strong>{freeRemaining}</strong> / 1
                </div>
              </div>

              {!transferFeeInfo ? (
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleRequestDeviceTransfer}
                  className="w-full h-11 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold border-b-2 border-[#F36C0B] cursor-pointer"
                >
                  {loading
                    ? 'Processing Transfer...'
                    : freeRemaining > 0
                      ? 'Verify & Transfer Account to This Device (1 Free / Month)'
                      : 'Request Device Change'}
                </button>
              ) : !pendingDevicePaymentId ? (
                <div className="space-y-2.5">
                  <div className="p-3 rounded-xl border border-[#F36C0B]/40 bg-[#F36C0B]/10 text-xs space-y-1">
                    <div className="font-semibold text-[#082D5B] dark:text-white">
                      Additional Device Change Fee Required
                    </div>
                    <div className="font-mono">
                      Fee: {transferFeeInfo.currency} {transferFeeInfo.feeAmount.toFixed(2)} (Total incl. tax:{' '}
                      {transferFeeInfo.currency} {transferFeeInfo.totalAmount.toFixed(2)})
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={handleInitiatePaidDeviceChange}
                    className="w-full h-11 rounded-xl bg-[#F36C0B] hover:bg-[#D95D04] text-white text-xs font-semibold cursor-pointer"
                  >
                    {loading ? 'Creating Checkout...' : 'Proceed to Verified Payment Checkout'}
                  </button>
                </div>
              ) : (
                <div className="space-y-2">
                  <div className="p-2.5 rounded-xl border border-[#E2E8F0] dark:border-[#1E2E47] text-[11px] font-mono">
                    Payment Intent: {pendingDevicePaymentId} (Awaiting Confirmation)
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleSettleDevicePayment('confirmed')}
                      className="h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold cursor-pointer"
                    >
                      Confirm Paid Transfer
                    </button>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleSettleDevicePayment('failed')}
                      className="h-10 rounded-xl border border-red-300 text-red-600 text-xs font-semibold cursor-pointer"
                    >
                      Cancel / Fail Payment
                    </button>
                  </div>
                </div>
              )}

              <button
                type="button"
                onClick={() => {
                  setStep('auth');
                  setTransferFeeInfo(null);
                  setPendingDevicePaymentId(null);
                  resetMessages();
                }}
                className="text-xs text-[#64748B] hover:underline cursor-pointer"
              >
                ← Back to Sign In
              </button>
            </div>
          )}

          {/* Step: Accept Company Employee Invitation */}
          {step === 'accept_invite' && (
            <form onSubmit={handleAcceptInviteSubmit} className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-[#082D5B] dark:text-white">
                <Building2 className="w-4 h-4 text-[#F36C0B]" />
                <span>Accept Company Seat Invitation</span>
              </div>
              <p className="text-[11px] text-[#64748B] dark:text-slate-400">
                Set your private password and register this device as your single authorised seat device.
              </p>
              <input
                type="text"
                required
                value={inviteToken}
                onChange={(e) => setInviteToken(e.target.value)}
                placeholder="Paste Invitation Token"
                className={`${inputBaseClass} px-3.5 font-mono text-xs`}
              />
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Confirm Full Name (optional)"
                className={`${inputBaseClass} px-3.5`}
              />
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Create Your Password (8+ chars, letters & numbers)"
                  className={`${inputBaseClass} pl-3.5 pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold border-b-2 border-[#F36C0B] cursor-pointer"
              >
                {loading ? 'Activating Employee Seat...' : 'Activate Account & Register This Device'}
              </button>
              <button
                type="button"
                onClick={() => setStep('auth')}
                className="text-xs text-[#64748B] hover:underline cursor-pointer"
              >
                ← Back to Sign In
              </button>
            </form>
          )}

          {/* Step: Forgot Password & Token Reset */}
          {step === 'forgot_password' && (
            <form onSubmit={handleForgotSubmit} className="space-y-3">
              <div className="text-sm font-bold text-[#082D5B] dark:text-white">
                Request One-Time Password Reset Link
              </div>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="Registered email address"
                className={`${inputBaseClass} px-3.5`}
              />
              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold border-b-2 border-[#F36C0B] cursor-pointer"
              >
                Send Reset Link
              </button>
              <button
                type="button"
                onClick={() => setStep('auth')}
                className="text-xs text-[#64748B] hover:underline cursor-pointer"
              >
                ← Back to Sign In
              </button>
            </form>
          )}

          {step === 'reset_password_token' && (
            <form onSubmit={handleResetConfirmSubmit} className="space-y-3">
              <div className="text-sm font-bold text-[#082D5B] dark:text-white">
                Set New Account Password
              </div>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="New password (8+ chars, letters & numbers)"
                  className={`${inputBaseClass} pl-3.5 pr-10`}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((s) => !s)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#64748B] cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full h-11 rounded-xl bg-[#082D5B] hover:bg-[#0756A5] text-white text-xs font-semibold border-b-2 border-[#F36C0B] cursor-pointer"
              >
                Save New Password
              </button>
            </form>
          )}
        </div>
      </div>

      {!Capacitor.isNativePlatform() && step === 'auth' && loginRole !== 'client' && (
        <nav
          aria-label="CABINETORA Web Portals"
          className="mt-5 flex items-center justify-center gap-3 text-xs text-[#64748B] dark:text-slate-400"
        >
          {(
            [
              { role: 'client', href: '/', label: 'Client Designer' },
              { role: 'admin', href: '/admin', label: 'Admin Web Console' },
              { role: 'support_staff', href: '/support', label: 'Support Web Desk' },
            ] as const
          )
            .filter((item) => item.role !== loginRole)
            .map((item, idx) => (
              <React.Fragment key={item.role}>
                {idx > 0 && <span aria-hidden="true">·</span>}
                <a
                  href={item.href}
                  className="hover:text-[#082D5B] dark:hover:text-white hover:underline underline-offset-4 transition-colors whitespace-nowrap"
                >
                  {item.label}
                </a>
              </React.Fragment>
            ))}
        </nav>
      )}

      {/* Responsive Legal Policy Modal (Terms of Service / Privacy Policy) */}
      {legalDocModal && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-lg rounded-2xl border border-[#E2E8F0] dark:border-[#1E2E47] bg-white dark:bg-[#111C2E] shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E2E8F0] dark:border-[#1E2E47] flex items-center justify-between bg-[#082D5B] text-white">
              <div className="flex items-center gap-2 text-sm font-bold">
                <FileText className="w-4 h-4 text-[#F36C0B]" />
                <span>
                  {legalDocModal === 'terms'
                    ? 'CABINETORA Terms of Service & Licensing'
                    : 'CABINETORA Privacy Policy'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setLegalDocModal(null)}
                className="p-1 rounded-lg hover:bg-white/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 text-xs text-[#172B45] dark:text-slate-300 space-y-3 max-h-[60vh] overflow-y-auto leading-relaxed">
              {legalDocModal === 'terms' ? (
                <>
                  <p>
                    <strong>1. Single-Device &amp; Seat Licensing:</strong> Each CABINETORA Individual license permits one registered device and one active authenticated session at a time. Company seats follow the active organisation seat allocation.
                  </p>
                  <p>
                    <strong>2. Monthly Device Transfers:</strong> Individual accounts include one free device change per calendar month. Additional transfers within the same month require an authorised device-change transaction.
                  </p>
                  <p>
                    <strong>3. Manufacturing Verification:</strong> All cutting lists, edge-banding allowances, board nesting yields, hardware quantities, and workshop quotations generated by CABINETORA should be verified by the fabricator before CNC or beam-saw execution.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    <strong>1. Data Collection:</strong> CABINETORA stores account credentials, organisation branding, cabinet design specifications, device installation identifiers, and session audit logs solely to deliver licensed software services.
                  </p>
                  <p>
                    <strong>2. Security &amp; Access Controls:</strong> Passwords are cryptographically hashed, sessions are verified server-side, and security alerts notify account owners of device changes or suspicious authentication attempts without exposing tokens.
                  </p>
                  <p>
                    <strong>3. Data Ownership:</strong> Your cabinet projects, custom melamine colour libraries, and manufacturing exports belong exclusively to your account or organisation.
                  </p>
                </>
              )}
            </div>
            <div className="px-5 py-3 border-t border-[#E2E8F0] dark:border-[#1E2E47] bg-[#F5F7FA] dark:bg-[#0B1320] flex justify-end">
              <button
                type="button"
                onClick={() => setLegalDocModal(null)}
                className="px-4 h-9 rounded-xl bg-[#082D5B] text-white text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
