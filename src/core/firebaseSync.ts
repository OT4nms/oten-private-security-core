/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';

const MAX_USERNAME_LEN = 64;
const MAX_EMAIL_LEN = 254;
const MAX_PROJECT_NAME_LEN = 64;
const MAX_PROJECT_DESC_LEN = 140;
const ID_REGEX = /^[a-zA-Z0-9_-]{1,128}$/;

function cleanId(raw: string): string {
  const safe = raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 128);
  return ID_REGEX.test(safe) ? safe : 'proj-item';
}

function clampString(raw: string, max: number): string {
  return raw.trim().slice(0, max);
}

export interface SyncedProjectMeta {
  id: string;
  ownerId: string;
  name: string;
  description: string;
  fileCount: number;
  totalPlainBytes: number;
}

export async function syncPrivateProfile(user: User, preferredUsername?: string): Promise<void> {
  if (!user.emailVerified || !user.email) return;
  const uid = user.uid;
  const path = `users/${uid}/private/profile`;
  const ref = doc(db, 'users', uid, 'private', 'profile');
  const username = clampString(preferredUsername || user.displayName || user.email.split('@')[0] || 'Owner', MAX_USERNAME_LEN);
  const email = clampString(user.email, MAX_EMAIL_LEN);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        uid,
        email,
        username,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const existing = snap.data();
      if (existing.username !== username || existing.email !== email) {
        await updateDoc(ref, {
          email,
          username,
          updatedAt: serverTimestamp(),
        });
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function syncProjectMetadata(
  project: { id: string; name: string; description: string; fileCount: number; totalPlainBytes: number }
): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;

  const projectId = cleanId(project.id);
  const path = `users/${user.uid}/projects/${projectId}`;
  const ref = doc(db, 'users', user.uid, 'projects', projectId);

  const safeName = clampString(project.name, MAX_PROJECT_NAME_LEN) || 'Project';
  const safeDesc = clampString(project.description || 'Encrypted project workspace', MAX_PROJECT_DESC_LEN);
  const safeCount = Math.max(0, Math.min(100000, Math.floor(project.fileCount)));
  const safeBytes = Math.max(0, Math.min(100000000000, Math.floor(project.totalPlainBytes)));

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        id: projectId,
        ownerId: user.uid,
        name: safeName,
        description: safeDesc,
        fileCount: safeCount,
        totalPlainBytes: safeBytes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        name: safeName,
        description: safeDesc,
        fileCount: safeCount,
        totalPlainBytes: safeBytes,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteSyncedProjectMetadata(projectIdRaw: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return;
  const projectId = cleanId(projectIdRaw);
  const path = `users/${user.uid}/projects/${projectId}`;
  try {
    await deleteDoc(doc(db, 'users', user.uid, 'projects', projectId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function listSyncedProjects(): Promise<SyncedProjectMeta[]> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified) return [];
  const path = `users/${user.uid}/projects`;
  try {
    const q = query(
      collection(db, 'users', user.uid, 'projects'),
      where('ownerId', '==', user.uid),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => d.data() as SyncedProjectMeta);
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export interface TwoFactorLockState {
  uid: string;
  twoFactorEnabled: boolean;
  totpKeyHash: string;
}

export async function getTwoFactorLock(uid: string): Promise<TwoFactorLockState | null> {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) return null;
  const path = `users/${uid}/private/security`;
  try {
    const snap = await getDoc(doc(db, 'users', uid, 'private', 'security'));
    if (!snap.exists()) return null;
    return snap.data() as TwoFactorLockState;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function lockTwoFactorInCloud(uid: string, totpKeyHash: string): Promise<void> {
  const user = auth.currentUser;
  if (!user || !user.emailVerified || user.uid !== uid) return;
  if (!/^[a-f0-9]{64}$/.test(totpKeyHash)) {
    throw new Error('Invalid 2FA key fingerprint.');
  }
  const path = `users/${uid}/private/security`;
  const ref = doc(db, 'users', uid, 'private', 'security');
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) return; // Immutable once locked.
    await setDoc(ref, {
      uid,
      twoFactorEnabled: true,
      totpKeyHash,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
