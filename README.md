# OTen — Private Security Core & Vault

<p align="center">
  <strong>Offline-first, zero-knowledge, terminal-only security core &amp; encrypted project vault.</strong><br />
  Built in modern <strong>C++20 + Qt 6</strong> for Windows with mandatory <strong>2FA (TOTP)</strong>, authenticated encryption, encrypted password &amp; note storage, integrity checks, and tamper-evident audit logging.
</p>

<p align="center">
  <a href="https://github.com/OT4nms/oten-private-security-core">
    <img src="https://img.shields.io/badge/GitHub-OT4nms%2Foten--private--security--core-18181b?style=for-the-badge&logo=github" alt="GitHub Repository" />
  </a>
  <a href="https://discord.gg/NwC38kt4mu">
    <img src="https://img.shields.io/badge/Discord-Join%20Community-5865F2?style=for-the-badge&logo=discord&logoColor=white" alt="Discord Community" />
  </a>
  <img src="https://img.shields.io/badge/Built%20with-OTen%20Studio-0a0a0a?style=for-the-badge" alt="Built with OTen Studio" />
  <img src="https://img.shields.io/badge/Platform-Windows%2010%20%2F%2011-0078D6?style=for-the-badge&logo=windows" alt="Windows 10/11" />
  <img src="https://img.shields.io/badge/C%2B%2B-20-00599C?style=for-the-badge&logo=cplusplus" alt="C++20" />
  <img src="https://img.shields.io/badge/Qt-6.8.2-41CD52?style=for-the-badge&logo=qt&logoColor=white" alt="Qt 6.8.2" />
</p>

> **Standalone &amp; Terminal-Only:** OTen Private Security Core never runs on a public website or hosted backend. It launches directly from your local **Windows Terminal / CMD** via the `oten` command, keeping your keys and encrypted data strictly on your machine.

---

## Preview
---
<img width="1599" height="1027" alt="image" src="https://github.com/user-attachments/assets/1bccc287-3f87-4b6c-b1fc-8cb85dfc0866" />


## How It Works

An offline-first Windows desktop security vault built with C++20, Qt 6, libsodium (`Argon2id` + `XChaCha20-Poly1305`), and encrypted local SQLite storage.

## Quick Start (Recommended)
1. Download the latest `OTen-Windows-x64.zip` from **Releases**.
2. Extract the folder anywhere on your PC.
3. Run `OTen.exe` (or add the folder to your Windows `PATH` and type `oten` in Terminal).
4. On first launch, create your own **Master Passphrase** (10+ characters). Everything stays 100% offline on your device.

## Build from Source (Windows)
Requirements: Visual Studio 2022 Build Tools (C++ workload), CMake, Qt 6 (MSVC 2022 64-bit at `C:\Qt`), and `vcpkg` (`VCPKG_ROOT` set).

```powershell
git clone https://github.com/OT4nms/oten-private-security-core.git C:\oten-cpp
cd C:\oten-cpp
powershell -ExecutionPolicy Bypass -File .\scripts\setup_oten_windows.ps1
## Key Features

- **Native Windows Security Core (`oten-cpp/`)**
  - **`auth_manager`** — Master authentication and mandatory TOTP 2FA gate.
  - **`crypto_manager`** — Authenticated encryption, key derivation, and secure memory wiping.
  - **`vault_manager`** — Encrypted project vaults for sensitive source code, configs, and files.
  - **`backup_manager`** — Encrypted backup creation and safe restore workflows.
  - **`recovery_manager`** — Offline recovery codes and emergency access handling.
  - **`integrity_checker`** — SHA-256 baseline digests and tamper detection verification.
  - **`security_monitor` &amp; `event_logger`** — Tamper-evident security audit logging and runtime checks.
  - **`config_manager`** — Local security core configuration management.
  - **`tests/security_tests.cpp`** — Automated C++ security verification test suite.
- **Desktop Suite &amp; Companion Architecture (`src/`)**
  - **Password Manager &amp; Secure Notes** (`PasswordsNotesViews.tsx`) — Encrypted credentials and notes with fast search.
  - **Global Search** (`GlobalSearchModal.tsx`) — Instant client-side search across vault items.
  - **2FA &amp; Auth Gates** (`TwoFactorGate.tsx`, `AuthGate.tsx`, `totp.ts`) — RFC 6238 TOTP enrollment and verification.
  - **Web Crypto &amp; Device Key Layer** (`crypto.ts`, `deviceKey.ts`, `blobStore.ts`, `personalVault.ts`) — PBKDF2 (`210,000` iterations), 32-byte master key, 12-byte nonces, 16-byte salts, and encrypted local storage.
  - **Hardened Zero-Knowledge Rules** (`firestore.rules`, `security_spec.md`, `firebase-blueprint.json`) — Default-deny rules enforcing strict owner isolation, verified emails, timestamp integrity, and payload bounds (zero plaintext secrets stored in cloud).

---

## Security Architecture

### Native C++20 Core (`oten-cpp/`)
| Layer | Implementation |
| --- | --- |
| **AEAD Encryption** | `libsodium` `XChaCha20-Poly1305-IETF` with Associated Data (AAD) binding |
| **Key Derivation** | `Argon2id` + optional Windows DPAPI local user wrap |
| **Integrity Verification** | SHA-256 baseline hashing + read-time ciphertext authentication |
| **Local Database** | SQLite 3 (`WAL`, `foreign_keys = ON`, `secure_delete = ON`), prepared statements only |
| **Update Trust** | Detached `Ed25519` signatures verified via `libsodium` |
| **Memory Hygiene** | RAII `SecureBuffer` wiped with `sodium_memzero` on lock &amp; exit |

### Companion Crypto Defaults (`src/core/crypto.ts`)
| Parameter | Value |
| --- | --- |
| **KDF Iterations** | `210,000` |
| **Master Key Size** | `32` bytes (256-bit) |
| **Nonce Size** | `12` bytes (96-bit) |
| **Salt Size** | `16` bytes (128-bit) |
