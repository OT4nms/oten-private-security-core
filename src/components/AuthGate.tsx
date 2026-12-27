/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../firebase';

interface AuthGateProps {
  onAuthenticated: () => void;
  onBackToLauncher: () => void;
}

export function AuthGate({ onAuthenticated, onBackToLauncher }: AuthGateProps) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleGoogleSignIn = async () => {
    if (busy) return;
    setError('');
    setBusy(true);
    try {
      await signInWithPopup(auth, googleProvider);
      onAuthenticated();
    } catch (err) {
      const code = (err as { code?: string })?.code ?? '';
      if (code === 'auth/popup-closed-by-user') {
        setError('Sign-in popup was closed.');
      } else if (code === 'auth/network-request-failed') {
        setError('Network error. Check your internet connection and retry.');
      } else {
        setError(err instanceof Error ? err.message : String(err));
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="noir-backdrop h-screen w-screen flex flex-col items-center justify-center px-6">
      <div className="w-full max-w-[400px] animate-oten-enter">
        <button
          type="button"
          onClick={onBackToLauncher}
          className="mb-6 inline-flex items-center gap-1.5 text-xs text-[#A1A1AA] hover:text-[#FAFAFA] transition-colors"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to launcher
        </button>

        <div className="noir-surface rounded-2xl p-8 space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-semibold tracking-tight text-[#FAFAFA]">OTen</h1>
              <p className="mt-1 text-xs text-[#A1A1AA]">
                Private Security Core
              </p>
            </div>
            <div className="h-10 w-10 rounded-xl border border-white/12 bg-white/[0.03] flex items-center justify-center">
              <ShieldCheck className="h-4 w-4 text-[#FAFAFA]" />
            </div>
          </div>

          {error && (
            <div className="rounded-lg border border-white/20 bg-white/[0.04] px-3.5 py-2.5 text-xs text-[#FAFAFA] leading-relaxed">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleGoogleSignIn()}
            className="w-full inline-flex items-center justify-center gap-2.5 rounded-lg bg-[#FAFAFA] text-[#09090B] py-3 text-sm font-semibold hover:bg-[#E4E4E7] disabled:opacity-45 transition-colors"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4 shrink-0" aria-hidden="true">
              <path
                fill="currentColor"
                d="M21.35 11.1h-9.18v2.92h5.27c-.23 1.24-.93 2.29-1.98 3v2.49h3.2c1.87-1.72 2.95-4.26 2.95-7.28 0-.4-.04-.79-.1-1.13z"
              />
              <path
                fill="currentColor"
                d="M12.17 21c2.67 0 4.91-.88 6.55-2.39l-3.2-2.49c-.89.6-2.02.95-3.35.95-2.58 0-4.76-1.74-5.54-4.08H3.33v2.57C4.96 18.8 8.31 21 12.17 21z"
              />
              <path
                fill="currentColor"
                d="M6.63 12.99c-.2-.6-.31-1.24-.31-1.9s.11-1.3.31-1.9V6.62H3.33A9.01 9.01 0 0 0 2.17 11.09c0 1.45.35 2.83 1.16 4.47l3.3-2.57z"
              />
              <path
                fill="currentColor"
                d="M12.17 5.1c1.45 0 2.75.5 3.78 1.48l2.83-2.83C17.07 2.15 14.84 1.18 12.17 1.18 8.31 1.18 4.96 3.38 3.33 6.62l3.3 2.57c.78-2.34 2.96-4.09 5.54-4.09z"
              />
            </svg>
            {busy ? 'Opening sign-in...' : 'Continue with Google'}
          </button>

          <p className="text-[11px] text-[#71717A] text-center">
            Mandatory 2FA verification is required after sign-in.
          </p>
        </div>
      </div>
    </div>
  );
}
