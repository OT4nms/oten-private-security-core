/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import { sendEmailVerification, User } from 'firebase/auth';
import QRCode from 'qrcode';
import { Lock, LogOut, Mail, RefreshCw, ShieldCheck } from 'lucide-react';
import { SUPPORT_EMAIL } from '../core/config';
import { sha256Hex } from '../core/crypto';
import { loadTotpSecret, saveTotpSecret } from '../core/deviceKey';
import { getTwoFactorLock, lockTwoFactorInCloud } from '../core/firebaseSync';
import { buildOtpAuthUri, generateTotpSecret, verifyTotpCode } from '../core/totp';

interface TwoFactorGateProps {
  user: User;
  onVerified: () => void;
  onSignOut: () => Promise<void>;
  onUserReloaded: () => Promise<void>;
}

export function TwoFactorGate({
  user,
  onVerified,
  onSignOut,
  onUserReloaded,
}: TwoFactorGateProps) {
  const [loading, setLoading] = useState(true);
  const [enrolledSecret, setEnrolledSecret] = useState<string | null>(null);
  const [cloudLocked, setCloudLocked] = useState(false);
  const [pendingSecret, setPendingSecret] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [failedCount, setFailedCount] = useState(0);
  const [lockUntilMs, setLockUntilMs] = useState(0);

  useEffect(() => {
    let active = true;
    const init = async () => {
      setLoading(true);
      setError('');
      try {
        const [storedLocal, cloudLock] = await Promise.all([
          loadTotpSecret(user.uid),
          user.emailVerified ? getTwoFactorLock(user.uid).catch(() => null) : Promise.resolve(null),
        ]);
        if (!active) return;

        if (storedLocal) {
          setEnrolledSecret(storedLocal);
          if (cloudLock?.twoFactorEnabled) {
            setCloudLocked(true);
          } else if (user.emailVerified) {
            const hash = await sha256Hex(storedLocal.toUpperCase().replace(/[^A-Z2-7]/g, ''));
            void lockTwoFactorInCloud(user.uid, hash).catch(() => {});
            setCloudLocked(true);
          }
        } else if (cloudLock?.twoFactorEnabled) {
          setCloudLocked(true);
        } else {
          const fresh = generateTotpSecret();
          setPendingSecret(fresh);
          const uri = buildOtpAuthUri(user.email || user.uid, fresh);
          const url = await QRCode.toDataURL(uri, {
            width: 220,
            margin: 2,
            color: { dark: '#09090B', light: '#FAFAFA' },
          });
          if (active) setQrDataUrl(url);
        }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) setLoading(false);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [user.uid, user.email, user.emailVerified]);

  const handleResendVerification = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await sendEmailVerification(user);
      setNotice(`Verification link sent to ${user.email}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please wait a moment before resending.');
    } finally {
      setBusy(false);
    }
  };

  const handleCheckVerified = async () => {
    setError('');
    setNotice('');
    setBusy(true);
    try {
      await onUserReloaded();
      if (!user.emailVerified) {
        setNotice('Email is not verified yet. Click the link in your inbox first.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (Date.now() < lockUntilMs) {
      const wait = Math.ceil((lockUntilMs - Date.now()) / 1000);
      setError(`Too many wrong codes. Wait ${wait}s before trying again.`);
      return;
    }

    const secretToCheck = enrolledSecret || pendingSecret;
    if (!secretToCheck) return;

    setError('');
    setNotice('');
    setBusy(true);
    try {
      const ok = await verifyTotpCode(secretToCheck, code);
      if (!ok) {
        const nextFail = failedCount + 1;
        setFailedCount(nextFail);
        if (nextFail >= 5) {
          setLockUntilMs(Date.now() + 30_000);
          setError('Too many wrong codes. Locked for 30s.');
        } else {
          setError(`Invalid 6-digit code (${nextFail}/5).`);
        }
        return;
      }

      if (!enrolledSecret) {
        await saveTotpSecret(user.uid, pendingSecret);
        const keyHash = await sha256Hex(pendingSecret.toUpperCase().replace(/[^A-Z2-7]/g, ''));
        await lockTwoFactorInCloud(user.uid, keyHash);
        setEnrolledSecret(pendingSecret);
        setCloudLocked(true);
      }
      setCode('');
      setFailedCount(0);
      onVerified();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  if (!user.emailVerified) {
    return (
      <div className="noir-backdrop h-screen w-screen flex flex-col items-center justify-center px-6">
        <div className="w-full max-w-[420px] animate-oten-enter noir-surface rounded-2xl p-8 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-[#FAFAFA]">
                Verify Your Email
              </h1>
              <p className="mt-1 text-xs text-[#A1A1AA]">{user.email}</p>
            </div>
            <div className="h-10 w-10 rounded-xl border border-white/12 bg-white/[0.03] flex items-center justify-center shrink-0">
              <Mail className="h-4 w-4 text-[#FAFAFA]" />
            </div>
          </div>

          {notice && (
            <div className="rounded-lg border border-white/20 bg-white/[0.05] px-3.5 py-2.5 text-xs text-[#FAFAFA]">
              {notice}
            </div>
          )}
          {error && (
            <div className="rounded-lg border border-white/20 bg-white/[0.04] px-3.5 py-2.5 text-xs text-[#FAFAFA]">
              {error}
            </div>
          )}

          <div className="space-y-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleCheckVerified()}
              className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#FAFAFA] text-[#09090B] py-2.5 text-sm font-semibold hover:bg-[#E4E4E7] disabled:opacity-45 transition-colors"
            >
              <RefreshCw className="h-4 w-4" />
              I Verified My Email
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleResendVerification()}
              className="w-full rounded-lg border border-white/15 py-2.5 text-xs font-medium text-[#FAFAFA] hover:border-white/35 disabled:opacity-45 transition-colors"
            >
              Resend Verification Email
            </button>
          </div>

          <div className="pt-4 border-t border-white/8 flex justify-end">
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!loading && !enrolledSecret && cloudLocked) {
    return (
      <div className="noir-backdrop h-screen w-screen flex flex-col items-center justify-center px-6">
        <div className="w-full max-w-[420px] animate-oten-enter noir-surface rounded-2xl p-8 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h1 className="text-xl font-semibold tracking-tight text-[#FAFAFA]">
                2FA Locked on Another Device
              </h1>
              <p className="mt-1 text-xs text-[#A1A1AA]">{user.email}</p>
            </div>
            <div className="h-10 w-10 rounded-xl border border-white/12 bg-white/[0.03] flex items-center justify-center shrink-0">
              <Lock className="h-4 w-4 text-[#FAFAFA]" />
            </div>
          </div>

          <p className="text-xs text-[#D4D4D8] leading-relaxed">
            This account already has 2FA active on your primary device. Sign in from that device, or contact <span className="font-mono text-[#FAFAFA]">{SUPPORT_EMAIL}</span>.
          </p>

          <div className="pt-4 border-t border-white/8 flex justify-end">
            <button
              type="button"
              onClick={() => void onSignOut()}
              className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign out
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="noir-backdrop h-screen w-screen flex flex-col items-center justify-center px-6">
      <div className="w-full max-w-[400px] animate-oten-enter noir-surface rounded-2xl p-8 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#FAFAFA]">
              Authenticator Code
            </h1>
            <p className="mt-1 text-xs text-[#A1A1AA]">
              {enrolledSecret
                ? 'Enter the 6-digit code to unlock OTen.'
                : 'Scan the QR code, then enter the 6-digit code.'}
            </p>
          </div>
          <div className="h-10 w-10 rounded-xl border border-white/12 bg-white/[0.03] flex items-center justify-center shrink-0">
            <ShieldCheck className="h-4 w-4 text-[#FAFAFA]" />
          </div>
        </div>

        {loading ? (
          <div className="py-10 text-center text-xs text-[#A1A1AA]">Checking 2FA...</div>
        ) : (
          <>
            {!enrolledSecret && qrDataUrl && (
              <div className="flex justify-center">
                <div className="rounded-xl bg-[#FAFAFA] p-2.5 inline-block">
                  <img
                    src={qrDataUrl}
                    alt="OTen 2FA QR Code"
                    className="h-[184px] w-[184px] block"
                  />
                </div>
              </div>
            )}

            <form onSubmit={(e) => void handleVerifyCode(e)} className="space-y-4">
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                autoFocus
                aria-label="6-digit Authenticator code"
                className="noir-input w-full rounded-lg px-4 py-3 text-center text-xl font-mono tracking-[0.45em] tabular-nums"
                required
              />

              {error && (
                <div className="rounded-lg border border-white/20 bg-white/[0.04] px-3.5 py-2.5 text-xs text-[#FAFAFA]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={busy || code.length !== 6}
                className="w-full rounded-lg bg-[#FAFAFA] text-[#09090B] py-2.5 text-sm font-semibold hover:bg-[#E4E4E7] disabled:opacity-40 transition-colors"
              >
                {busy ? 'Verifying...' : 'Verify & Enter OTen'}
              </button>
            </form>
          </>
        )}

        <div className="pt-4 border-t border-white/8 flex items-center justify-end">
          <button
            type="button"
            onClick={() => void onSignOut()}
            className="inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
