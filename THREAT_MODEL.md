# Aegis PQ — Threat Model & Security Checklist

> Status: Experimental Solana **Devnet** demo. Do **not** use with real funds until an independent third-party audit is completed covering both this client and the deployed Falcon Gate on-chain program.

## Assets

1. **Falcon-512 secret key (1,281 B)** — authorizes transfers out of the vault PDA.
2. **Local Ed25519 gas key seed (32 B)** — pays rent and network fees only; cannot authorize vault transfers.
3. **Transaction intent integrity** — recipient address, lamport amount, and anti-replay nonce.
4. **Backup files** — exported JSON containing the Falcon-512 keypair (and optionally the Local Gas Key seed).

## Trust Boundaries & Threat Actors

| Threat | Mitigation in Aegis PQ | Residual Risk |
|---|---|---|
| **Offline `localStorage` inspection / device access** | Optional passphrase lock encrypts the entire wallet store with PBKDF2-SHA256 (600,000 iterations) + AES-256-GCM; deletes plaintext keys and keeps only a non-extractable `CryptoKey` in RAM while unlocked. | If lock is disabled (default demo mode), keys are plaintext in `localStorage`. |
| **Leaked backup file** | Encrypted backup export uses PBKDF2-SHA256 (600,000 iterations) + AES-256-GCM with random salt & IV. Import rejects downgraded KDF parameters (`< 100,000` or `> 2,000,000` iterations). | Users can still choose plaintext export if they leave the passphrase blank. |
| **Cross-site scripting (XSS)** | Strict HTML escaping (`esc()`), validated Explorer URLs (`isValidTxSignature` + `encodeURIComponent`), strict CSP & security headers in `vercel.json`, `no-referrer` meta tag. | Any compromised third-party font/CDN or browser extension could still affect the page. |
| **Replay / wrong-vault signing** | Intent binds `sha256("quantum-ready:gate:" ‖ vault ‖ to ‖ amount ‖ nonce)`. Pre-sign `refreshChain()` is mandatory before signing (fails closed on RPC error). | Cross-cluster replay protection depends on the deployed Falcon Gate program verifying cluster/PDA context. |
| **Corrupted / mismatched key import** | `parseFalconBackup` verifies both exact byte lengths (897 B / 1,281 B) and a live Falcon-512 sign+verify self-check before accepting an imported keypair. | None for mismatched keys. |
| **Malicious / downgraded RPC** | Custom RPC URLs must use `https://` (or loopback `http://`). Pre-send transaction simulation runs before broadcasting. | A malicious RPC can still lie about balances or censor transactions. |
| **Browser/OS compromise or keylogger** | Out of scope for web wallets; keep significant funds in hardware-isolated signers once available. | Full compromise exposes keys while unlocked. |
| **On-chain program bugs** | Not verifiable from this repo — the Falcon Gate program source is external to this client repo. | **High** until program source is published and audited. |

## Pre-Mainnet Checklist

- [x] PBKDF2-SHA256 + AES-256-GCM encrypted storage & backups
- [x] Keypair consistency self-check on backup import
- [x] Fail-closed nonce refresh before signing
- [x] Pre-send `simulateTransaction` check
- [x] Strict CSP and security headers in `vercel.json`
- [x] Automated unit tests, ESLint (`no-alert`), and GitHub Actions CI
- [ ] Publish and independently audit the Falcon Gate on-chain verifier program
- [ ] Third-party security audit of client cryptography, Wallet Standard flow, and UI
- [ ] Auto-lock inactivity timer (optional UX enhancement)
- [ ] Hardware signer / WebAuthn-wrapped key support
