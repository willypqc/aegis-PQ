# Aegis PQ

**A Falcon-512 post-quantum self-custody wallet for Solana Devnet.**

Aegis PQ keeps Devnet SOL in a program-derived vault. The vault releases funds only when it receives a valid **Falcon-512** (NIST FN-DSA) signature. The [Falcon Gate](https://explorer.solana.com/address/EuWkFQMKpEEnsKJsDVbK2TCkWPD8i8TX3YvNr9Nt1suH?cluster=devnet) program verifies that signature on-chain and enforces an anti-replay nonce.

This repository is a modular TypeScript + Vite web app and installable PWA. It is a public, non-custodial Devnet demo with no login gate.

> Devnet only. Experimental. Aegis PQ has not had a third-party security review. Do not use it with real funds.

## Why

Solana accounts are authorized by Ed25519 signatures, and a future quantum computer could break those. On December 9, 2026, the Solana Foundation announced its [Post-Quantum Working Group](https://solana.com/news/announcing-solanas-post-quantum-working-group), which targets post-quantum asset security on mainnet by March 31, 2027. Aegis PQ is a small, readable example of what post-quantum self-custody can look like in a wallet today.

## Features

- **Falcon-512 keys:** create a wallet, or import a Falcon-512 JSON backup. Export a backup at any time. The app checks key lengths (897 B public, 1,281 B secret). If someone pastes an Ed25519 Base58 key, the importer explains that Aegis PQ uses Falcon-512 JSON keys.
- **PQ vault:** the vault is a PDA derived from the hash of your Falcon-512 public key. Registering it stores that key on-chain.
- **Falcon-signed sends:** every transfer needs a fresh signature over
  `sha256("quantum-ready:gate:" ‖ vault ‖ to ‖ amount ‖ nonce)`. The on-chain nonce stops replayed signatures.
- **Clear role separation:** the **Vault Address (PDA)** is where you receive and store SOL. The **Devnet Fee Payer** only pays tiny network gas and rent (about 0.003–0.01 SOL) and can never move vault funds.
- **Register preflight:** if the fee payer has less than 0.01 SOL, the app asks you to copy that address and fund it from the Devnet faucet. If the unregistered vault PDA already holds SOL, the app explains that Falcon Gate needs a 0 SOL balance and can generate a fresh Falcon-512 vault while keeping the Local Gas Key.
- **Receive:** shows a QR code for the vault PDA, plus a copy button.
- **Send:** pre-sign security preview with recipient, amount and USD, Falcon-512 666-byte signature, nonce increment, and fee payer, then an Explorer confirmation link.
- **Activity and Security:** confirmed Devnet transactions, lattice public-key waveform, fingerprint, Falcon Gate program link, vault PDA link, and a fee-payer switcher between the Local Gas Key and Phantom/Solflare.
- **Live SOL/USD pricing:** from Coinbase, with CoinGecko and Binance as fallbacks.
- **PWA:** installable on Android and iOS home screens. The service worker caches static assets only and never caches Solana RPC or price fetches.

## How it works

```
┌──────────────┐  Falcon-512 signature over intent   ┌─────────────────────┐
│  Aegis PQ    │ ─────────────────────────────────▶ │  Falcon Gate        │
│  (browser)   │   tx paid by separate fee payer     │  program (Devnet)   │
└──────────────┘                                     │  • verify Falcon sig│
       │                                             │  • check nonce      │
       │ holds Falcon secret key locally             │  • move lamports    │
       ▼                                             └─────────────────────┘
 Falcon-512 keypair ──▶ vault PDA = ["gate", sha256(falcon_pubkey)]
```

1. **Create or import** a Falcon-512 keypair in the browser.
2. **Fund the fee payer** with about 0.01 Devnet SOL. This key pays rent and gas only.
3. **Register** the vault while the vault PDA still has 0 SOL. The fee payer creates the vault PDA and stores the Falcon public key.
4. **Fund** the vault PDA with Devnet SOL. Those funds are locked behind the Falcon key.
5. **Send.** The wallet reads the current nonce, signs the intent with Falcon-512, and submits the transfer. Falcon Gate verifies the signature and increments the nonce.

| Item | Value |
|---|---|
| Network | Solana Devnet (`https://api.devnet.solana.com`) |
| Falcon Gate program | `EuWkFQMKpEEnsKJsDVbK2TCkWPD8i8TX3YvNr9Nt1suH` |
| Signature scheme | Falcon-512 padded (`@noble/post-quantum`) |
| Signature size | 666 bytes (padded) |
| Register discriminator | `d37c430fd3c2b2f0` |
| Transfer discriminator | `a334c8e78c0345ba` |
| Client libraries | `@solana/kit`, `@noble/post-quantum`, `@noble/hashes`, `@noble/curves` |

## Getting started

### Use the wallet

```bash
npm install
npm run dev
```

Then open the local Vite URL:

1. Click **Create Falcon-512 Wallet**, or import a JSON backup.
2. Copy the **Devnet Fee Payer** address and fund it with at least 0.01 Devnet SOL.
3. Click **Register Vault on Devnet**. The vault PDA must still have 0 SOL.
4. Open **Receive** and send Devnet SOL to the vault PDA.
5. Use **Send SOL**. Each send is authorized by a Falcon-512 signature.

On a phone, open the hosted demo and use **Add to Home Screen** to install Aegis PQ as a standalone wallet.

### Build from source

Requires Node.js 20+.

```bash
npm install
npm run build      # typechecks, then writes dist/
npm run preview    # serves the production build
```

Project layout:

```
index.html                 Vite HTML shell, PWA meta, mobile-safe viewport
public/manifest.webmanifest
public/sw.js               static-asset service worker
public/icons/              192, 512, maskable, Apple touch, favicon, logo mark
src/crypto/                Falcon-512 keys, encoding, local Ed25519 gas key
src/solana/                PDA, instructions, legacy tx, Devnet RPC, pricing
src/state/                 localStorage persistence (Falcon key and gas key stay separate)
src/ui/                    wallet screens, sheets, styles
src/main.ts                app bootstrap
```

## Security notes and current limitations

- **Optional passphrase lock:** in **Security → Storage & Network**, you can encrypt all Falcon-512 secret keys and Local Gas Keys at rest in `localStorage` with **PBKDF2-SHA256 (600,000 iterations) + AES-256-GCM**. Plaintext keys are wiped once enabled, and the unlocked session holds only a non-extractable `CryptoKey` in RAM.
- **Encrypted backups:** backups can be exported encrypted with a passphrase and optionally include the Local Gas Key seed. Imported keypairs undergo a Falcon-512 sign+verify consistency check.
- **Pre-send safety:** every transfer fails closed if the pre-sign Devnet nonce refresh fails, and runs `simulateTransaction` before broadcasting.
- **HTTP security headers:** `vercel.json` sets a strict Content Security Policy, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Permissions-Policy`.
- **Default demo mode:** encryption is opt-in so new visitors can try the Devnet wallet immediately; if you don't enable a passphrase lock, keys remain plaintext in `localStorage`.
- The app handles Devnet SOL only. SPL tokens are not supported yet.
- The Falcon Gate on-chain program source code is external to this repository, and no independent third-party audit has been completed. See [THREAT_MODEL.md](THREAT_MODEL.md).

## Roadmap

- [x] Public hosted demo as a modular Vite PWA
- [x] Passphrase-encrypted key storage and backup (PBKDF2-SHA256 + AES-256-GCM)
- [x] Pre-send transaction simulation and fail-closed nonce refresh
- [x] Automated unit tests (Vitest), ESLint (`no-alert`), and GitHub Actions CI
- [x] Threat model and security review checklist ([THREAT_MODEL.md](THREAT_MODEL.md))
- [x] Custom HTTPS Devnet RPC configuration with fallback
- [x] Wallet Standard signing support alongside legacy injected fallback
- [ ] TypeScript SDK (`@aegis-pq/sdk`) and CLI
- [ ] Hybrid Ed25519 + Falcon-512 vault mode
- [ ] SPL token vault transfers
- [ ] Publish & independently audit the Falcon Gate on-chain program

## Background: Solana Quantum Readiness Challenges

Aegis PQ builds on work from the Solana Quantum Readiness Challenges. Builder `willypqc` completed 10/10 on Devnet on December 23–24, 2026, using builder account [`52jE8q9kNxaksWiqQPx7CCj7sxTD7FRjJg8SuEYktQqA`](https://explorer.solana.com/address/52jE8q9kNxaksWiqQPx7CCj7sxTD7FRjJg8SuEYktQqA?cluster=devnet).

| # | Challenge | Devnet reference |
|---|---|---|
| 01 | Harvest Now, Decrypt Later | [join tx](https://explorer.solana.com/tx/4F4nuZYSpXLq6DMLc6zxnBpfb7e41s7sXqYGttiZ8PwNYhLKuXLXfU1sSLgxJvYjpSJu9CZh4ZBVNXX6Kd97wC3r?cluster=devnet) |
| 03 | One-Time Vault | program [`F8ZzhJjTN8AJ7cJMpDpGVFWjZfnXuPf6UtTZ3GryPg84`](https://explorer.solana.com/address/F8ZzhJjTN8AJ7cJMpDpGVFWjZfnXuPf6UtTZ3GryPg84?cluster=devnet) |
| 04 | Falcon Gate | program [`EuWkFQMKpEEnsKJsDVbK2TCkWPD8i8TX3YvNr9Nt1suH`](https://explorer.solana.com/address/EuWkFQMKpEEnsKJsDVbK2TCkWPD8i8TX3YvNr9Nt1suH?cluster=devnet) |
| 05 | The Heavy Key (ML-DSA) | program [`C2j1zHZL4ejJm7mhEDqQav64wnVQWAW4pq2c6CeBckMj`](https://explorer.solana.com/address/C2j1zHZL4ejJm7mhEDqQav64wnVQWAW4pq2c6CeBckMj?cluster=devnet) |
| 06 | Quantum Swap | [swap tx](https://explorer.solana.com/tx/3X85PeyDuE8tV3wEPEyKav5sRfoztJaMpDH5eVzLK4AEJoW3peeEhmMAUgRcHgrFor4RFkTain3B9FU7rDY5uHCE?cluster=devnet) |
| 09 | SPHINCS+ the Hard Way | program [`9zpJkUdxZVQM9CuT415BpaqHBrF4rgzj4NMapsUR54ag`](https://explorer.solana.com/address/9zpJkUdxZVQM9CuT415BpaqHBrF4rgzj4NMapsUR54ag?cluster=devnet) |

## Author

Built by **Willy**: [X @willypqc1](https://x.com/willypqc1) · [YouTube](https://youtube.com/@willypqc) · [Portfolio](https://willypqc.netlify.app/) · willypqc1@gmail.com

## License

MIT. See [LICENSE](LICENSE).
