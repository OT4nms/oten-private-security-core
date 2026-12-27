/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, sendEmailVerification, signOut, User } from 'firebase/auth';
import {
  Archive,
  Code2,
  FileLock2,
  FolderKanban,
  KeyRound,
  LayoutDashboard,
  Lock,
  Menu,
  Search,
  Settings,
  StickyNote,
  Terminal,
  X,
} from 'lucide-react';
import { AuthGate } from './components/AuthGate';
import { ConfirmModal } from './components/ConfirmModal';
import {
  DashboardView,
  IntegrityView,
  ProjectsView,
  simulateTamper,
  VaultView,
} from './components/CoreViews';
import { GlobalSearchModal, SearchJumpTarget } from './components/GlobalSearchModal';
import { LauncherStage } from './components/LauncherStage';
import { NotesView, PasswordsView } from './components/PasswordsNotesViews';
import { TwoFactorGate } from './components/TwoFactorGate';
import {
  AuditView,
  BackupsView,
  generateRecoveryCodes,
  MonitorView,
  NativeView,
  SettingsView,
} from './components/SecurityViews';
import { loadConfig } from './core/config';
import {
  checkAutoLockExpired,
  createBackup,
  createVault,
  deleteBackup,
  deleteVault,
  getAuthStatus,
  listBackups,
  listVaults,
  lockAccount,
  removeVaultItem,
  restoreBackup,
  runSecurityPostureCheck,
  unlockWithFirebaseAccount,
  verifyIntegrity,
} from './core/securityCore';
import { clearAllEncryptedBlobs } from './core/blobStore';
import { clearAllDeviceKeys, clearTotpSecret } from './core/deviceKey';
import {
  deleteSyncedProjectMetadata,
  syncPrivateProfile,
  syncProjectMetadata,
} from './core/firebaseSync';
import { deleteNoteEntry, deletePasswordEntry } from './core/personalVault';
import { readJson, resetAllOtenStorage, STORAGE_KEYS, writeJson } from './core/storage';
import { AppView, MonitorCheckItem } from './core/types';
import { auth } from './firebase';

type Stage = 'launcher' | 'auth' | '2fa' | 'app';

interface ConfirmState {
  title: string;
  description: string;
  confirmLabel: string;
  action: () => Promise<void>;
}

const NAV_ITEMS: Array<{ id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: AppView.Dashboard, label: 'Dashboard', icon: LayoutDashboard },
  { id: AppView.Projects, label: 'Projects', icon: FolderKanban },
  { id: AppView.Vault, label: 'Encrypted Vault', icon: FileLock2 },
  { id: AppView.Passwords, label: 'Passwords', icon: KeyRound },
  { id: AppView.Notes, label: 'Notes', icon: StickyNote },
  { id: AppView.Backups, label: 'Backup & Recovery', icon: Archive },
  { id: AppView.Settings, label: 'Settings', icon: Settings },
  { id: AppView.Native, label: 'Windows Build', icon: Code2 },
];

interface PersistedUiState {
  view?: AppView;
  selectedVault?: string;
}

interface TwoFactorSession {
  uid: string;
  verifiedAtMs: number;
  lastActivityMs: number;
}

function getTwoFactorTtlMs(): number {
  const mins = Math.max(1, loadConfig().autolock_minutes || 10);
  return mins * 60_000;
}

function readTwoFactorSession(): TwoFactorSession | null {
  const raw = readJson<TwoFactorSession | null>(STORAGE_KEYS.SESSION_2FA, null);
  if (!raw || typeof raw.uid !== 'string' || typeof raw.lastActivityMs !== 'number') {
    return null;
  }
  if (Date.now() - raw.lastActivityMs >= getTwoFactorTtlMs()) {
    window.localStorage.removeItem(STORAGE_KEYS.SESSION_2FA);
    return null;
  }
  return raw;
}

function saveTwoFactorSession(uid: string): void {
  const now = Date.now();
  writeJson<TwoFactorSession>(STORAGE_KEYS.SESSION_2FA, {
    uid,
    verifiedAtMs: now,
    lastActivityMs: now,
  });
}

function touchTwoFactorSession(uid: string): void {
  const cur = readJson<TwoFactorSession | null>(STORAGE_KEYS.SESSION_2FA, null);
  if (!cur || cur.uid !== uid) return;
  const now = Date.now();
  if (now - cur.lastActivityMs < 15_000) return;
  writeJson<TwoFactorSession>(STORAGE_KEYS.SESSION_2FA, {
    ...cur,
    lastActivityMs: now,
  });
}

function clearTwoFactorSession(): void {
  window.localStorage.removeItem(STORAGE_KEYS.SESSION_2FA);
}

export default function App() {
  const savedUi = readJson<PersistedUiState>(STORAGE_KEYS.UI_STATE, {});
  const [stage, setStage] = useState<Stage>('launcher');
  const [view, setView] = useState<AppView>(
    savedUi.view && NAV_ITEMS.some((item) => item.id === savedUi.view)
      ? savedUi.view
      : AppView.Dashboard
  );
  const [selectedVault, setSelectedVault] = useState(savedUi.selectedVault ?? '');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [posture, setPosture] = useState<MonitorCheckItem[]>([]);
  const [tick, setTick] = useState(0);
  const [toast, setToast] = useState('');
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [revealedCodes, setRevealedCodes] = useState<string[] | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [twoFactorVerifiedUid, setTwoFactorVerifiedUid] = useState<string | null>(null);
  const [restoringSession, setRestoringSession] = useState<boolean>(() => readTwoFactorSession() !== null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [focusPasswordId, setFocusPasswordId] = useState<string | null>(null);
  const [focusNoteId, setFocusNoteId] = useState<string | null>(null);
  const [focusFile, setFocusFile] = useState<string | null>(null);
  const [vaultRev, setVaultRev] = useState(0);

  // Global Search shortcut (Ctrl+K / Cmd+K) when inside the unlocked workspace.
  useEffect(() => {
    if (stage !== 'app') return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [stage]);

  // Keep the 2FA session alive only on real user interaction (idle auto-lock still applies).
  useEffect(() => {
    if (stage !== 'app' || !firebaseUser) return;
    const uid = firebaseUser.uid;
    const onActivity = () => touchTwoFactorSession(uid);
    window.addEventListener('pointerdown', onActivity, { passive: true });
    window.addEventListener('keydown', onActivity, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', onActivity);
      window.removeEventListener('keydown', onActivity);
    };
  }, [stage, firebaseUser]);

  // Subscribe to Firebase Auth state & auto-restore active 2FA session within idle timeout.
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (!user) {
        clearTwoFactorSession();
        setTwoFactorVerifiedUid(null);
        setRestoringSession(false);
        setAuthReady(true);
        return;
      }

      const activeSession = readTwoFactorSession();
      if (user.emailVerified && activeSession && activeSession.uid === user.uid) {
        const displayName =
          user.displayName || user.email?.split('@')[0] || 'Owner';
        setTwoFactorVerifiedUid(user.uid);
        void unlockWithFirebaseAccount(user.uid, displayName)
          .then(() => {
            setStage('app');
          })
          .catch(() => {
            clearTwoFactorSession();
            setTwoFactorVerifiedUid(null);
          })
          .finally(() => {
            setRestoringSession(false);
            setAuthReady(true);
          });
        return;
      }

      setRestoringSession(false);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Auto-save navigation state whenever view or selected project changes.
  useEffect(() => {
    const prev = readJson<Record<string, unknown>>(STORAGE_KEYS.UI_STATE, {});
    writeJson(STORAGE_KEYS.UI_STATE, { ...prev, view, selectedVault });
  }, [view, selectedVault]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(''), 3400);
    return () => window.clearTimeout(t);
  }, [toast]);

  const refreshPosture = useCallback(async () => {
    setPosture(await runSecurityPostureCheck());
    setTick((n) => n + 1);
  }, []);

  useEffect(() => {
    if (stage !== 'app') return;
    void refreshPosture();
  }, [stage, view, refreshPosture]);

  // Live auto-lock timer watcher (1s countdown + automatic key wipe).
  useEffect(() => {
    if (stage !== 'app') return;
    const id = window.setInterval(() => {
      if (checkAutoLockExpired()) {
        clearTwoFactorSession();
        setTwoFactorVerifiedUid(null);
        setStage(firebaseUser ? '2fa' : 'auth');
        showToast('Session auto-locked. Re-verify 2FA to continue.');
      } else {
        setTick((n) => n + 1);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [stage, showToast, firebaseUser]);

  const handleLock = useCallback(async () => {
    clearTwoFactorSession();
    await lockAccount();
    await signOut(auth).catch(() => {});
    setTwoFactorVerifiedUid(null);
    setRevealedCodes(null);
    setStage('auth');
    showToast('Signed out and session locked.');
  }, [showToast]);

  const syncAllLocalProjectsToCloud = useCallback(async () => {
    if (!auth.currentUser?.emailVerified) return;
    for (const v of listVaults()) {
      await syncProjectMetadata(v).catch(() => {});
    }
  }, []);

  const handleMutated = useCallback(
    async (message: string) => {
      await refreshPosture();
      void syncAllLocalProjectsToCloud();
      showToast(message);
    },
    [refreshPosture, showToast, syncAllLocalProjectsToCloud]
  );

  const openConfirm = (state: ConfirmState) => {
    setConfirmState(state);
  };

  const handleSearchJump = useCallback((target: SearchJumpTarget) => {
    setSearchOpen(false);
    if (target.view === AppView.Vault && target.vaultName) {
      setSelectedVault(target.vaultName);
      setFocusFile(target.itemId ?? null);
    } else if (target.view === AppView.Passwords) {
      setFocusPasswordId(target.itemId ?? null);
    } else if (target.view === AppView.Notes) {
      setFocusNoteId(target.itemId ?? null);
    }
    setView(target.view);
    setMobileMenuOpen(false);
  }, []);

  if (restoringSession && !authReady) {
    return (
      <div className="h-screen w-screen bg-[#08080A] flex items-center justify-center">
        <span className="text-lg font-semibold tracking-tight text-[#FAFAFA]">OTen</span>
      </div>
    );
  }

  if (stage === 'launcher') {
    return (
      <LauncherStage
        onLaunch={() => {
          if (authReady && firebaseUser) {
            if (firebaseUser.emailVerified && twoFactorVerifiedUid === firebaseUser.uid) {
              const displayName =
                firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Owner';
              void unlockWithFirebaseAccount(firebaseUser.uid, displayName).then(() => {
                setStage('app');
                void refreshPosture();
              });
            } else {
              setStage('2fa');
            }
          } else {
            setStage('auth');
          }
        }}
      />
    );
  }

  if (stage === 'auth') {
    return (
      <AuthGate
        onAuthenticated={() => {
          const user = auth.currentUser;
          if (user) {
            setFirebaseUser(user);
            setStage('2fa');
          }
        }}
        onBackToLauncher={() => setStage('launcher')}
      />
    );
  }

  if (stage === '2fa' || !firebaseUser || !firebaseUser.emailVerified || twoFactorVerifiedUid !== firebaseUser.uid) {
    if (!firebaseUser) {
      return (
        <AuthGate
          onAuthenticated={() => {
            const user = auth.currentUser;
            if (user) {
              setFirebaseUser(user);
              setStage('2fa');
            }
          }}
          onBackToLauncher={() => setStage('launcher')}
        />
      );
    }
    return (
      <TwoFactorGate
        user={firebaseUser}
        onVerified={() => {
          const displayName =
            firebaseUser.displayName || firebaseUser.email?.split('@')[0] || 'Owner';
          saveTwoFactorSession(firebaseUser.uid);
          setTwoFactorVerifiedUid(firebaseUser.uid);
          void unlockWithFirebaseAccount(firebaseUser.uid, displayName).then(() => {
            setStage('app');
            void refreshPosture();
            if (firebaseUser.emailVerified) {
              void syncPrivateProfile(firebaseUser, displayName).catch(() => {});
              void syncAllLocalProjectsToCloud();
            }
          });
        }}
        onSignOut={handleLock}
        onUserReloaded={async () => {
          await firebaseUser.reload();
          if (auth.currentUser) {
            setFirebaseUser(auth.currentUser);
            setTick((n) => n + 1);
          }
        }}
      />
    );
  }

  const authStatus = getAuthStatus();
  const activeDisplayName =
    firebaseUser?.displayName || firebaseUser?.email?.split('@')[0] || authStatus.accountName;
  const vaults = listVaults();
  const backups = listBackups();
  const totalFiles = vaults.reduce((s, v) => s + v.fileCount, 0);
  const requireTypedConfirm = loadConfig().require_confirm_destructive;

  const sidebarContent = (
    <div className="flex flex-col h-full">
      <div className="px-5 pt-6 pb-5 flex items-center justify-between border-b border-white/[0.06]">
        <div className="min-w-0">
          <span className="text-lg font-semibold tracking-tight text-[#FAFAFA]">OTen</span>
          <p className="text-[11px] text-[#71717A] mt-0.5 truncate max-w-[170px]">
            {firebaseUser?.email || activeDisplayName}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden text-[#A1A1AA] hover:text-white p-1"
          aria-label="Close navigation"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto noir-scroll" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setView(item.id);
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#FAFAFA] text-[#09090B]'
                  : 'text-[#A1A1AA] hover:text-[#FAFAFA] hover:bg-white/[0.05]'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-white/[0.06] space-y-1.5">
        <button
          type="button"
          onClick={() => void handleLock()}
          className="w-full flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg border border-white/12 text-xs font-medium text-[#FAFAFA] hover:border-white/30 transition-colors whitespace-nowrap"
        >
          <Lock className="h-3.5 w-3.5" />
          Sign Out &amp; Lock
        </button>
        <button
          type="button"
          onClick={() => {
            clearTwoFactorSession();
            setTwoFactorVerifiedUid(null);
            void lockAccount().then(() => setStage('launcher'));
          }}
          className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg text-xs text-[#71717A] hover:text-[#D4D4D8] transition-colors whitespace-nowrap"
        >
          <Terminal className="h-3.5 w-3.5" />
          Return to Launcher
        </button>
      </div>
    </div>
  );

  return (
    <div className="h-screen w-screen bg-[#08080A] text-[#F4F4F5] flex overflow-hidden">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 bg-[#0C0C0F] border-r border-white/[0.07]">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-64 max-w-[82vw] bg-[#0C0C0F] border-r border-white/10 h-full">
            {sidebarContent}
          </div>
          <div
            className="flex-1 bg-black/70"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 h-full">
        {/* Clean Minimal Top Bar (mobile menu + context only) */}
        <header className="h-14 shrink-0 px-5 lg:px-8 border-b border-white/[0.06] flex items-center justify-between gap-4 bg-[#08080A]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden text-[#A1A1AA] hover:text-[#FAFAFA] p-1"
              aria-label="Open navigation"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="text-xs text-[#71717A] truncate">
              OTen / {NAV_ITEMS.find((n) => n.id === view)?.label}
            </span>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-white/12 bg-[#101013] px-3 py-1.5 text-xs text-[#A1A1AA] hover:text-[#FAFAFA] hover:border-white/25 transition-colors whitespace-nowrap"
              aria-label="Open global search"
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Search</span>
              <span className="hidden sm:inline font-mono text-[10px] text-[#71717A] ml-1">Ctrl+K</span>
            </button>
            <span className="hidden md:inline text-xs font-mono text-[#71717A] tabular-nums whitespace-nowrap">
              Local Vault · 2FA Active
            </span>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto noir-scroll px-5 py-6 lg:px-9 lg:py-8">
          <div className="max-w-6xl mx-auto pb-12 space-y-6" data-tick={tick}>
            {firebaseUser && !firebaseUser.emailVerified && (
              <div className="noir-panel rounded-xl px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-[#D4D4D8]">
                  Verify <span className="font-mono text-[#FAFAFA]">{firebaseUser.email}</span> to enable encrypted cloud project sync.
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      void sendEmailVerification(firebaseUser)
                        .then(() => showToast('Verification email sent. Check your inbox.'))
                        .catch(() => showToast('Please wait a moment before resending.'));
                    }}
                    className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#FAFAFA] text-[#09090B] hover:bg-[#E4E4E7] transition-colors"
                  >
                    Resend Email
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void firebaseUser.reload().then(() => {
                        setFirebaseUser(auth.currentUser);
                        if (auth.currentUser?.emailVerified) {
                          showToast('Email verified! Cloud sync enabled.');
                          void syncPrivateProfile(auth.currentUser, activeDisplayName).catch(() => {});
                          void syncAllLocalProjectsToCloud();
                        } else {
                          showToast('Not verified yet. Click the link in your email first.');
                        }
                      });
                    }}
                    className="px-3 py-1.5 text-xs rounded-md border border-white/15 text-[#E4E4E7] hover:border-white/35 transition-colors"
                  >
                    I Verified
                  </button>
                </div>
              </div>
            )}

            {view === AppView.Dashboard && (
              <DashboardView
                accountName={activeDisplayName}
                autolockSec={authStatus.autolockRemainingSec}
                posture={posture}
                vaultCount={vaults.length}
                totalFiles={totalFiles}
                backupCount={backups.length}
                onNavigate={setView}
                onOpenVault={(name) => {
                  setSelectedVault(name);
                  setView(AppView.Vault);
                }}
                onQuickBackup={async () => {
                  const bak = await createBackup('quick-backup');
                  await handleMutated(`Snapshot ${bak.id} saved.`);
                }}
                onQuickScan={async () => {
                  const res = await verifyIntegrity();
                  if (res.corruptedLive.length > 0 || res.modified.length > 0) {
                    showToast(`Attention: ${res.corruptedLive.length + res.modified.length} integrity issue(s) found.`);
                  } else if (res.baselineFound) {
                    showToast(`Integrity verified: ${res.verified.length} file(s) intact.`);
                  } else {
                    showToast('No baseline recorded yet. Open Integrity to create one.');
                  }
                  await refreshPosture();
                }}
              />
            )}

            {view === AppView.Projects && (
              <ProjectsView
                onMutated={handleMutated}
                onCreateProject={async (name, desc) => {
                  await createVault(name, desc);
                  setSelectedVault(name);
                  await handleMutated(`Created project '${name}'.`);
                }}
                onOpenVault={(name) => {
                  setSelectedVault(name);
                  setView(AppView.Vault);
                }}
                onRequestDeleteProject={(name) =>
                  openConfirm({
                    title: `Delete project "${name}"?`,
                    description:
                      'This permanently removes the encrypted project and every sealed file inside it. Create a backup first if you may need to restore later.',
                    confirmLabel: 'Delete Project',
                    action: async () => {
                      const target = listVaults().find((v) => v.name === name);
                      await deleteVault(name);
                      if (target) {
                        void deleteSyncedProjectMetadata(target.id).catch(() => {});
                      }
                      setConfirmState(null);
                      await handleMutated(`Deleted project '${name}'.`);
                    },
                  })
                }
              />
            )}

            {view === AppView.Vault && (
              <VaultView
                selectedVault={selectedVault}
                onSelectVault={setSelectedVault}
                onMutated={handleMutated}
                onNavigateProjects={() => setView(AppView.Projects)}
                focusFile={focusFile}
                onFocusFileHandled={() => setFocusFile(null)}
                onRequestDeleteItem={(vaultName, itemName) =>
                  openConfirm({
                    title: `Delete "${itemName}"?`,
                    description: `This permanently deletes '${vaultName}/${itemName}' from your encrypted vault.`,
                    confirmLabel: 'Delete File',
                    action: async () => {
                      await removeVaultItem(vaultName, itemName);
                      setConfirmState(null);
                      await handleMutated(`Deleted '${itemName}'.`);
                    },
                  })
                }
              />
            )}

            {view === AppView.Passwords && (
              <PasswordsView
                key={`pw-${vaultRev}`}
                onMutated={handleMutated}
                focusId={focusPasswordId}
                onFocusHandled={() => setFocusPasswordId(null)}
                onRequestDeletePassword={(id, title) =>
                  openConfirm({
                    title: `Delete password "${title}"?`,
                    description: 'This permanently deletes the encrypted credential from this device.',
                    confirmLabel: 'Delete Password',
                    action: async () => {
                      deletePasswordEntry(id);
                      setVaultRev((r) => r + 1);
                      setConfirmState(null);
                      await handleMutated(`Deleted password '${title}'.`);
                    },
                  })
                }
              />
            )}

            {view === AppView.Notes && (
              <NotesView
                key={`note-${vaultRev}`}
                onMutated={handleMutated}
                focusId={focusNoteId}
                onFocusHandled={() => setFocusNoteId(null)}
                onRequestDeleteNote={(id, title) =>
                  openConfirm({
                    title: `Delete note "${title}"?`,
                    description: 'This permanently deletes the encrypted note from this device.',
                    confirmLabel: 'Delete Note',
                    action: async () => {
                      deleteNoteEntry(id);
                      setVaultRev((r) => r + 1);
                      setConfirmState(null);
                      await handleMutated(`Deleted note '${title}'.`);
                    },
                  })
                }
              />
            )}

            {view === AppView.Integrity && (
              <IntegrityView
                onMutated={handleMutated}
                onRequestTamperTest={(vaultName, fileName) =>
                  openConfirm({
                    title: 'Run tamper detection drill?',
                    description: `This flips 1 bit inside '${vaultName}/${fileName}' ciphertext so you can verify OTen detects corruption and refuses decryption.`,
                    confirmLabel: 'Flip 1 Bit',
                    action: async () => {
                      await simulateTamper(vaultName, fileName);
                      setConfirmState(null);
                      await handleMutated(`Simulated corruption on '${fileName}'. Click Verify Now.`);
                    },
                  })
                }
              />
            )}

            {view === AppView.Monitor && (
              <MonitorView posture={posture} onRefresh={refreshPosture} />
            )}

            {view === AppView.Backups && (
              <BackupsView
                onMutated={handleMutated}
                revealedCodes={revealedCodes}
                onClearRevealedCodes={() => setRevealedCodes(null)}
                onRequestRestore={(id) =>
                  openConfirm({
                    title: `Restore snapshot ${id}?`,
                    description:
                      'OTen will automatically save a pre-restore safety backup of your current projects before restoring this snapshot.',
                    confirmLabel: 'Restore Snapshot',
                    action: async () => {
                      const res = await restoreBackup(id);
                      setConfirmState(null);
                      await handleMutated(`Restored ${id} (safety copy: ${res.safetyId}).`);
                    },
                  })
                }
                onRequestDeleteBackup={(id) =>
                  openConfirm({
                    title: `Delete snapshot ${id}?`,
                    description: 'This permanently deletes the saved backup archive.',
                    confirmLabel: 'Delete Backup',
                    action: async () => {
                      await deleteBackup(id);
                      setConfirmState(null);
                      await handleMutated(`Deleted snapshot ${id}.`);
                    },
                  })
                }
                onRequestRegenRecovery={() =>
                  openConfirm({
                    title: 'Generate new recovery codes?',
                    description:
                      '8 single-use recovery codes will be created and shown ONCE. Any previous recovery codes will stop working.',
                    confirmLabel: 'Generate Codes',
                    action: async () => {
                      const codes = await generateRecoveryCodes();
                      setRevealedCodes(codes);
                      setConfirmState(null);
                      await handleMutated('Generated 8 recovery codes. Save them offline.');
                    },
                  })
                }
              />
            )}

            {view === AppView.Audit && <AuditView />}

            {view === AppView.Settings && (
              <SettingsView
                onMutated={handleMutated}
                onRequestReset2FA={() =>
                  openConfirm({
                    title: 'Reset Authenticator 2FA?',
                    description:
                      'Your current 2FA key will be cleared and you will be required to scan a new QR code with Google or Microsoft Authenticator on your next sign-in.',
                    confirmLabel: 'Reset 2FA',
                    action: async () => {
                      if (firebaseUser) {
                        await clearTotpSecret(firebaseUser.uid).catch(() => {});
                      }
                      clearTwoFactorSession();
                      setTwoFactorVerifiedUid(null);
                      setConfirmState(null);
                      setStage('2fa');
                      showToast('Scan the new QR code to re-enable 2FA.');
                    },
                  })
                }
                onRequestFactoryReset={() =>
                  openConfirm({
                    title: 'Factory reset local profile?',
                    description:
                      'This permanently erases your local account, all encrypted projects, backups, baselines, recovery codes, and audit logs from this browser.',
                    confirmLabel: 'Wipe Everything',
                    action: async () => {
                      clearTwoFactorSession();
                      await lockAccount();
                      await signOut(auth).catch(() => {});
                      resetAllOtenStorage();
                      await clearAllEncryptedBlobs().catch(() => {});
                      await clearAllDeviceKeys().catch(() => {});
                      setTwoFactorVerifiedUid(null);
                      setRevealedCodes(null);
                      setConfirmState(null);
                      setStage('launcher');
                      showToast('Workspace reset to clean state.');
                    },
                  })
                }
              />
            )}

            {view === AppView.Native && <NativeView />}
          </div>
        </main>
      </div>

      {/* Subtle Noir Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-40 rounded-lg bg-[#FAFAFA] text-[#09090B] px-4 py-2.5 text-xs font-medium shadow-lg animate-oten-fade"
        >
          {toast}
        </div>
      )}

      {/* Global Search Modal (Ctrl+K / Cmd+K) */}
      <GlobalSearchModal
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onJump={handleSearchJump}
      />

      {/* Typed CONFIRM Modal */}
      <ConfirmModal
        open={confirmState !== null}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel}
        requireTypedConfirm={requireTypedConfirm}
        onCancel={() => setConfirmState(null)}
        onConfirm={async () => {
          if (confirmState) await confirmState.action();
        }}
      />
    </div>
  );
}
