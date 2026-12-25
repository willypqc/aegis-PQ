import type { Address } from '@solana/kit';
import { DEFAULT_RPC_URLS, FAUCET_URL, FALCON_GATE_PROGRAM, MIN_FEE_PAYER_LAMPORTS } from '../solana/constants';
import { explorerAddr, explorerTx, isValidSolanaAddress, isValidTxSignature, shortAddr } from '../solana/address';
import { price, usdOfLamports, usdShort } from '../solana/price';
import { getCustomRpcUrl, getRpcEndpoints, isUnregisteredFundedVault } from '../solana/rpc';
import type { AppState, HistoryEntry, Sheet, Tab } from '../state/types';
import { activeWallet, isStoreEncrypted, listWallets } from '../state/wallets';
import { esc, fmtSol, parseSol, parseSolAmountStr, relTime } from './format';
import { keyMapSvg, renderQrSvg } from './graphics';
import { I } from './icons';

export function activeFeePayerAddress(state: AppState): Address {
  return state.feePayerMode === 'extension' && state.extAddress ? state.extAddress : state.gasKey.address;
}

export function heroUsdText(state: AppState): string {
  return price.usd === null ? '-- USD' : usdOfLamports(state.gateState.balanceLamports);
}

export function heroRateText(): string {
  if (price.usd === null) return 'SOL --';
  return `SOL ${price.usd.toLocaleString('en-US', { style: 'currency', currency: 'USD' })}`;
}

export function headerUsdText(): string {
  if (price.usd === null) return '';
  return price.usd.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

export function sendUsdText(state: AppState): string {
  const lamports = parseSol(state.amount);
  if (price.usd === null) return '-- USD';
  return usdOfLamports(lamports ?? 0n);
}

function registerBanners(state: AppState): string {
  if (state.gateState.registered) return '';
  const banners: string[] = [];
  if (isUnregisteredFundedVault(state.gateState)) {
    banners.push(`<div class="banner" id="banner-funded">
      <h3>This vault address already holds SOL</h3>
      <p>Falcon Gate requires a 0 SOL vault balance before initial registration. Funds sent to an unregistered PDA cannot be locked in place. Generate a fresh Falcon-512 vault keypair. Your funded Local Gas Key stays intact.</p>
      <div class="btn-row">
        <button class="btn-primary" id="btn-fresh-vault">Generate fresh Falcon-512 vault</button>
      </div>
    </div>`);
  }
  return banners.join('');
}

export function renderTopbar(state: AppState): string {
  const usd = headerUsdText();
  const status = `<button class="pill status-pill" id="status-pill" type="button" title="Auto-syncing Devnet · Tap to sync now" aria-label="Solana Devnet — tap to sync now"><span class="dot"></span><span class="hide-xs">Devnet</span><span class="pill-usd" id="header-usd"${usd ? '' : ' hidden'}>${usd}</span></button>`;
  const right = state.gate && !state.locked
    ? `${status}
       <button class="pill" id="gas-pill" type="button" title="Devnet fee payer — gas only">Gas <span class="gas-amt">${fmtSol(state.gasBalance, 2, 3)}</span><span class="hide-compact"> SOL</span></button>`
    : status;
  return `<header class="topbar" id="topbar">
    <button class="ident" id="ident-btn" ${state.gate && !state.locked ? '' : 'disabled'} aria-label="Switch wallet">
      <span class="ident-mark" aria-hidden="true">${I.logo}</span>
      <span class="ident-text">
        <span class="ident-name"><span class="brand-word">AEGIS</span><span class="brand-pq">PQ</span></span>
        <span class="ident-addr">${state.gate && !state.locked ? `${esc(activeWallet()?.name ?? 'Vault')} · ${shortAddr(state.gate, 4, 4)} <span class="chev"></span>` : 'Falcon-512 · Solana'}</span>
      </span>
    </button>
    <div class="top-right">${right}</div>
  </header>`;
}

function txRow(h: HistoryEntry): string {
  const isReg = h.kind === 'register';
  const title = isReg ? 'Vault registered' : 'Sent SOL';
  const sub = isReg
    ? `Falcon-512 key · ${relTime(h.ts)}`
    : `To ${shortAddr(h.recipient || '', 4, 4)} · Nonce #${esc(h.nonce ?? '?')} · ${relTime(h.ts)}`;
  const lam = isReg ? null : parseSolAmountStr(h.amountSol || '');
  const usdT = lam !== null ? usdShort(lam) : '';
  const amt = isReg
    ? '<span class="tag mint">Shield on</span>'
    : `<span class="tx-amt">−${esc(h.amountSol || '')} SOL</span>${lam !== null ? `<span class="tx-usd" data-usd-lamports="${lam.toString()}"${usdT ? '' : ' style="display:none"'}>${usdT}</span>` : ''}`;
  const cu = h.cu
    ? `<span class="tag">${h.cu.toLocaleString()} CU</span>`
    : `<span class="tag">${esc(shortAddr(h.signature, 4, 4))} ${I.ext}</span>`;
  const href = isValidTxSignature(h.signature) ? explorerTx(h.signature) : '#';
  const linkAttrs = isValidTxSignature(h.signature) ? `href="${href}" target="_blank" rel="noopener"` : '';
  return `<a class="tx" ${linkAttrs}>
    <span class="tx-ico ${isReg ? 'shield' : 'out'}">${isReg ? I.shield : I.send}</span>
    <span class="tx-main"><span class="tx-title" style="display:block">${title}</span><span class="tx-sub" style="display:block">${esc(sub)}</span></span>
    <span class="tx-right">${amt}${isReg ? cu : `<span class="tx-sub">${h.cu ? `${h.cu.toLocaleString()} CU ↗` : 'Explorer ↗'}</span>`}</span>
  </a>`;
}

function renderSetup(state: AppState, msg: string): string {
  const g = state.gateState;
  const payer = activeFeePayerAddress(state);
  const hasGas = state.gasBalance >= MIN_FEE_PAYER_LAMPORTS;
  const blocked = isUnregisteredFundedVault(g);
  const canRegister = hasGas && !blocked;
  const step = (n: number, cls: string, title: string, text: string, body = '') =>
    `<li class="step ${cls}"><span class="step-n">${n}</span><div class="step-main"><h3>${title}</h3><p>${text}</p>${body}</div></li>`;
  const gasBody = `<div class="addr-box"><span class="a" title="${esc(payer)}">${esc(payer)}</span></div>
    <div class="btn-row">
      <button class="btn-primary" data-copy="${esc(payer)}" data-copy-label="Fee payer copied">Copy address</button>
      <a class="btn-soft step-link" href="${FAUCET_URL}" target="_blank" rel="noopener">Open faucet</a>
    </div>`;
  const regBody = `<button class="hero-cta" id="btn-activate" ${state.busy || !canRegister ? 'disabled' : ''}>${state.busy && state.busy !== 'send' ? esc(state.busy) : 'Register Vault on Devnet'}</button>
    <div class="hero-cta-note" id="rent-note">Writes your 897-byte Falcon-512 public key on-chain · ~${fmtSol(g.rentExemptMin, 4, 4)} SOL rent paid by the fee payer</div>`;
  return `
  <h2 class="screen-title">Set up your vault</h2>
  <div id="register-banners">${registerBanners(state)}</div>
  ${msg}
  <ol class="stepper">
    ${step(1, hasGas ? 'done' : 'now', 'Add gas money', `Your fee payer holds <span id="banner-gas-bal">${fmtSol(state.gasBalance, 2, 4)}</span> SOL and needs at least 0.01 SOL. It only pays network costs.`, hasGas ? '' : gasBody)}
    ${step(2, canRegister ? 'now' : 'next', 'Register vault', 'Saves your public key on-chain.', canRegister ? regBody : '')}
    ${step(3, 'next', 'Receive SOL', 'Send SOL to the vault only after it is registered.')}
  </ol>`;
}

export function renderHome(state: AppState): string {
  const g = state.gateState;
  const status = `<span class="pq-pill on" id="pq-status"><span class="pq-facet" aria-hidden="true"></span>Falcon-512 · Nonce #<span id="pq-nonce">${g.nonce}</span></span>`;
  const msgClass = state.homeMsg?.kind === 'ok' ? 'info' : state.homeMsg?.kind === 'warn' ? 'warn' : 'err';
  const msg = state.homeMsg ? `<div class="msg ${msgClass}">${esc(state.homeMsg.text)}</div>` : '';
  if (!g.registered) return renderSetup(state, msg);
  const recent = state.history.slice(0, 3);
  return `
  <section class="hero">
    <div class="hero-top">
      <span class="hero-brand"><span class="hero-facet" aria-hidden="true"></span>Falcon-512 vault</span>
      ${status}
    </div>
    <div class="hero-label">Vault balance · receive SOL here</div>
    <div class="hero-balance"><span class="num" id="balance-num">${state.synced ? fmtSol(g.balanceLamports, 2, 4) : '—'}</span><span class="unit">SOL</span></div>
    <div class="hero-usd" id="hero-usd">${heroUsdText(state)}</div>
    <div class="hero-sub">Devnet · <span id="hero-spendable">${fmtSol(g.spendableLamports, 2, 4)}</span> SOL available · <span id="hero-rate" class="hero-rate">${heroRateText()}</span></div>
    <figure class="hero-key">${keyMapSvg(state.falcon!.publicKey)}<figcaption>Your public key, 512 lattice coefficients mod 12289</figcaption></figure>
    <div class="hero-bottom">
      <button class="vault-badge" id="vault-badge" title="Copy vault PDA address">${I.copy}${shortAddr(state.gate!, 6, 6)}</button>
      <span class="chip-mini">FN-DSA-512</span>
    </div>
  </section>
  <div class="actions">
    <button class="action primary" data-open="send"><span class="tile">${I.send}</span><span class="lbl">Send</span></button>
    <button class="action" data-open="receive"><span class="tile">${I.receive}</span><span class="lbl">Receive</span></button>
    <button class="action" data-open="fund"><span class="tile">${I.fund}</span><span class="lbl">Fund</span></button>
    <button class="action" data-tab="security"><span class="tile">${I.shield}</span><span class="lbl">Shield</span></button>
  </div>
  ${msg}
  <section class="card">
    <div class="card-head">
      <span class="card-title">Recent Activity</span>
      <button class="link-btn" data-tab="activity">See all ›</button>
    </div>
    <div class="tx-list">${recent.length ? recent.map(txRow).join('') : '<div class="empty">No transactions yet. Receive Devnet SOL at the vault address to get started.</div>'}</div>
  </section>`;
}

export function renderActivity(state: AppState): string {
  return `
  <h2 class="screen-title">Activity</h2>
  <p class="screen-sub">Confirmed Solana Devnet transactions from this vault</p>
  <section class="card">
    <div class="tx-list">${state.history.length ? state.history.map(txRow).join('') : '<div class="empty">No confirmed Devnet transactions yet.</div>'}</div>
  </section>`;
}

export function renderSecurity(state: AppState): string {
  const g = state.gateState;
  const payer = activeFeePayerAddress(state);
  const vault = state.gate ?? '';
  const extLabel = state.extProvider ? `${state.extProvider.name}` : 'Phantom / Solflare';
  const encrypted = isStoreEncrypted();
  const customRpc = getCustomRpcUrl();
  const activeRpc = getRpcEndpoints()[0] ?? DEFAULT_RPC_URLS[0]!;
  return `
  <h2 class="screen-title">Security</h2>
  <p class="screen-sub">Post-quantum vault console</p>
  <section class="card">
    <div class="card-head"><span class="card-title">${I.shieldSm} Lattice Public Key</span><span class="tag mint">897 B</span></div>
    <div class="wave-box">
      <div class="wave-head"><span>Public key waveform</span><span class="fp">${esc(state.fingerprint)}</span></div>
      ${keyMapSvg(state.falcon!.publicKey)}
    </div>
    <div class="kv"><span class="k">Algorithm</span><span class="v">Falcon-512 · NIST FN-DSA</span></div>
    <div class="kv"><span class="k">Signature size</span><span class="v">666 bytes (padded)</span></div>
    <div class="kv"><span class="k">Anti-replay nonce</span><span class="v" id="sec-nonce">#${g.nonce}${g.registered ? '' : ' · unregistered'}</span></div>
    <div class="kv"><span class="k">Public key fingerprint</span><span class="v fp">${esc(state.fingerprint)}</span></div>
    <div class="kv"><span class="k">Falcon Gate program</span><span class="v"><a href="${explorerAddr(FALCON_GATE_PROGRAM)}" target="_blank" rel="noopener">${shortAddr(FALCON_GATE_PROGRAM, 6, 6)} ↗</a></span></div>
    <div class="kv"><span class="k">Signed intent</span><span class="v" style="font-size:10.5px">sha256("quantum-ready:gate:" ‖ vault ‖ to ‖ amount ‖ nonce)</span></div>
  </section>
  <section class="card">
    <div class="card-head"><span class="card-title">Vault Address · PDA</span><span class="tag mint">Store SOL here</span></div>
    <p class="hint" style="margin-top:0">Receive and store Devnet SOL at this program-derived address. Funds here are protected by your Falcon-512 key.</p>
    <div class="addr-box"><span class="a" title="${esc(vault)}">${esc(vault)}</span><button class="copy-mini" data-copy="${esc(vault)}" data-copy-label="Vault address copied">Copy</button></div>
    <p class="hint"><a href="${explorerAddr(vault)}" target="_blank" rel="noopener">View vault on Explorer ↗</a></p>
  </section>
  <section class="card">
    <div class="card-head"><span class="card-title">Devnet Fee Payer</span><span class="tag" id="sec-gas-bal">${fmtSol(state.gasBalance, 2, 4)} SOL</span></div>
    <p class="hint" style="margin-top:0">Pays tiny Solana network gas and vault rent only, about 0.003–0.01 SOL. This key can never move vault funds.</p>
    <div class="seg">
      <button id="seg-local" class="${state.feePayerMode === 'local' ? 'on' : ''}">Local Gas Key</button>
      <button id="seg-ext" class="${state.feePayerMode === 'extension' ? 'on' : ''}">${esc(extLabel)}</button>
    </div>
    <div class="addr-box"><span class="a" title="${esc(payer)}">${esc(payer)}</span><button class="copy-mini" data-copy="${esc(payer)}" data-copy-label="Fee payer copied">Copy</button></div>
    <p class="hint"><a href="${FAUCET_URL}" target="_blank" rel="noopener">Devnet faucet ↗</a> · <a href="${explorerAddr(payer)}" target="_blank" rel="noopener">Fee payer on Explorer ↗</a></p>
  </section>
  <section class="card">
    <div class="card-head"><span class="card-title">Storage &amp; Network</span><span class="tag ${encrypted ? 'mint' : ''}">${encrypted ? 'Encrypted' : 'Unencrypted'}</span></div>
    <p class="hint" style="margin-top:0">${encrypted ? 'Keys in this browser are encrypted with PBKDF2-SHA256 (600k iterations) and AES-256-GCM.' : 'Keys are currently stored unencrypted in localStorage. Enable a passphrase lock to encrypt them at rest.'}</p>
    <div class="btn-row">
      ${encrypted ? '<button class="btn-soft" id="btn-lock-now">Lock now</button>' : ''}
      <button class="btn-soft" data-open="lock">${encrypted ? 'Manage lock' : 'Enable lock'}</button>
    </div>
    <div class="kv" style="margin-top:12px"><span class="k">Devnet RPC</span><span class="v">${esc(activeRpc)}${customRpc ? ' · custom' : ''}</span></div>
    <div class="btn-row">
      <button class="btn-soft" data-open="rpc">Configure RPC</button>
    </div>
  </section>
  <section class="card">
    <div class="card-head"><span class="card-title">Key Backup</span></div>
    <p class="hint" style="margin-top:0">Export your Falcon-512 secret key (1,281 B) — optionally encrypted with a passphrase and including the Local Gas Key — and keep it offline.</p>
    <div class="btn-row">
      <button class="btn-soft" data-open="export">Export Backup</button>
      <button class="btn-soft" data-open="rename">Rename</button>
    </div>
    <p class="hint">${activeWallet()?.backedUp ? 'Removing deletes this wallet and its gas key from this browser.' : 'Export a backup before you can remove this wallet.'}</p>
    <button class="btn-soft danger" data-open="remove" style="width:100%" ${activeWallet()?.backedUp ? '' : 'disabled'}>Remove wallet</button>
  </section>`;
}

export function renderUnlock(state: AppState): string {
  return `<div class="onb">
    <div class="onb-art"><canvas class="lattice" aria-hidden="true"></canvas></div>
    <h1>Vault is <em>locked</em></h1>
    <p>Your Falcon-512 keys and Local Gas Keys are encrypted with AES-256-GCM in this browser. Enter your passphrase to unlock.</p>
    <form id="unlock-form" style="width:100%;text-align:left;max-width:360px">
      <div class="field">
        <label for="unlock-pass">Passphrase</label>
        <input id="unlock-pass" class="input" type="password" autocomplete="current-password" placeholder="Enter vault passphrase" />
      </div>
      ${state.lockErr ? `<div class="msg err" style="margin:0 0 12px">${esc(state.lockErr)}</div>` : ''}
      <button class="btn-primary" type="submit" id="btn-unlock">Unlock Vault</button>
    </form>
  </div>`;
}

export function renderOnboarding(state: AppState): string {
  return `<div class="onb">
    <div class="onb-art"><canvas class="lattice" aria-hidden="true"></canvas></div>
    <h1>Your SOL, secured by<br/><em>post-quantum</em> signatures</h1>
    <p>A self-custody vault on Solana Devnet. Funds can only move with a Falcon-512 (NIST FN-DSA) signature verified on-chain by Falcon Gate.</p>
    <div class="feat">
      <div><div class="v">Falcon-512</div><div class="k">NIST FN-DSA</div></div>
      <div><div class="v">666 B</div><div class="k">Signature</div></div>
      <div><div class="v">Nonce</div><div class="k">Anti-replay</div></div>
    </div>
    <button class="btn-primary" id="btn-create">Create Falcon-512 Wallet</button>
    <button class="alt" id="btn-toggle-import">Import backup key</button>
    <div id="import-box" style="width:100%;display:${state.importOpen ? 'block' : 'none'};text-align:left">
      <div class="field"><label for="import-json">Falcon-512 backup JSON (plain or encrypted)</label><textarea id="import-json" class="textarea" placeholder='{"scheme":"falcon-512-padded","publicKey":"…","secretKey":"…"}'></textarea></div>
      <div class="field" id="import-pass-field" ${state.importNeedsPassphrase ? '' : 'hidden'}>
        <label for="import-pass">Backup passphrase</label>
        <input id="import-pass" class="input" type="password" autocomplete="off" placeholder="Passphrase for encrypted backup" />
      </div>
      <p class="hint" style="margin:0 0 10px">Aegis PQ uses Falcon-512 JSON keys (verified for keypair match on import). An Ed25519 Base58 Phantom key will not work here.</p>
      ${state.importErr ? `<div class="msg err" style="margin:0 0 10px">${esc(state.importErr)}</div>` : ''}
      <button class="btn-soft" id="btn-do-import" style="width:100%">Import Falcon-512 Key</button>
    </div>
  </div>`;
}

export function renderNav(state: AppState): string {
  if (!state.gate || state.locked) return '';
  const t = (id: Tab, icon: string, label: string) =>
    `<button data-tab="${id}" class="${state.tab === id ? 'on' : ''}" aria-current="${state.tab === id}">${icon}<span>${label}</span></button>`;
  return `<nav class="nav" id="nav" aria-label="Main"><span class="nav-indicator" id="nav-indicator" aria-hidden="true"></span>${t('wallet', I.wallet, 'Wallet')}${t('activity', I.activity, 'Activity')}${t('security', I.shield.replace('22" height="22', '18" height="18'), 'Security')}</nav>`;
}

function sheetShell(state: AppState, id: Sheet, title: string, body: string): string {
  const open = state.sheet === id;
  return `<div class="sheet ${open ? 'open' : ''}" id="sheet-${id}" role="dialog" aria-modal="true" aria-hidden="${!open}" aria-label="${title}">
    <div class="grab"></div>
    <div class="sheet-head"><span class="sheet-title">${title}</span><button class="sheet-close" data-close aria-label="Close">${I.close}</button></div>
    ${body}
  </div>`;
}

export function sendPreview(state: AppState, validateSend: () => { recipient: string; lamports: bigint } | string): string {
  const v = validateSend();
  const ok = typeof v !== 'string';
  const lamports = ok ? v.lamports : parseSol(state.amount);
  const nonce = state.gateState.nonce;
  const payer = activeFeePayerAddress(state);
  const payerName = state.feePayerMode === 'extension' ? state.extProvider?.name || 'Extension' : 'Local gas key';
  return `
    <div class="preview-head">${I.shieldSm} Pre-sign security preview</div>
    <div class="kv"><span class="k">You send</span><span class="v">${lamports !== null && lamports > 0n ? `${fmtSol(lamports, 2, 6)} SOL${price.usd !== null ? ` <span class="usd-inline">(${usdOfLamports(lamports).replace(' USD', '')})</span>` : ''}` : '— SOL'}</span></div>
    <div class="kv"><span class="k">Recipient</span><span class="v">${isValidSolanaAddress(state.recipient.trim()) ? shortAddr(state.recipient.trim(), 6, 6) : '—'}</span></div>
    <div class="kv"><span class="k">Fee payer</span><span class="v">${esc(payerName)} · ${shortAddr(payer, 4, 4)}</span></div>
    <div class="kv"><span class="k">Signature</span><span class="v"><span class="tag mint">Falcon-512 (666 B)</span></span></div>
    <div class="kv"><span class="k">Anti-replay nonce</span><span class="v">#${nonce} → #${nonce + 1n}</span></div>`;
}

export function renderSendSheet(
  state: AppState,
  validateSend: () => { recipient: string; lamports: bigint } | string,
): string {
  if (state.sendStage === 'confirmed' && state.sendResult) {
    const r = state.sendResult;
    return sheetShell(state, 'send', 'Sent', `<div class="success">
      <div class="success-ring">${I.shield}</div>
      <h3>Confirmed on Devnet</h3>
      <div class="amt">${esc(r.amount)} SOL</div>
      <div class="sub">to <span class="mono">${shortAddr(r.recipient, 6, 6)}</span> · Falcon-512 verified</div>
      <div class="preview">
        <div class="kv"><span class="k">Nonce</span><span class="v">#${esc(r.nonceFrom)} → #${esc(r.nonceTo)}</span></div>
        <div class="kv"><span class="k">Compute units</span><span class="v">${r.cu ? r.cu.toLocaleString() + ' CU' : '—'}</span></div>
        <div class="kv"><span class="k">Transaction</span><span class="v"><a href="${explorerTx(r.signature)}" target="_blank" rel="noopener">${esc(shortAddr(r.signature, 8, 6))} ↗</a></span></div>
      </div>
      <button class="btn-light" data-close style="margin-top:16px">Done</button>
    </div>`);
  }
  if (
    state.sendStage === 'review' ||
    state.sendStage === 'signing' ||
    state.sendStage === 'simulating' ||
    state.sendStage === 'sending'
  ) {
    const busy = state.sendStage !== 'review';
    const label =
      state.sendStage === 'signing'
        ? 'Signing Falcon-512…'
        : state.sendStage === 'simulating'
          ? 'Simulating transaction…'
          : state.sendStage === 'sending'
            ? 'Sending to Devnet…'
            : 'Sign &amp; Send';
    return sheetShell(state, 'send', 'Review before signing', `
      <div class="review-to"><span>Full recipient address</span><strong class="mono">${esc(state.recipient.trim())}</strong></div>
      <div class="preview">${sendPreview(state, validateSend)}</div>
      <p class="hint">We refresh the on-chain nonce and simulate the transaction before broadcasting. Check every character of the address.</p>
      <div class="sign-map ${busy ? 'signing' : ''}" aria-hidden="true">${keyMapSvg(state.falcon!.publicKey)}</div>
      <div class="btn-row">
        <button class="btn-soft" id="btn-back" ${busy ? 'disabled' : ''}>Back</button>
        <button class="btn-primary" id="btn-sign-send" ${busy ? 'disabled' : ''}>${label}</button>
      </div>`);
  }
  const pcts = ['10', '25', '50', 'MAX'];
  return sheetShell(state, 'send', 'Send SOL', `
    <div class="amount-box">
      <input id="send-amount" class="amount-input" type="text" inputmode="decimal" placeholder="0.00" autocomplete="off" value="${esc(state.amount)}"/>
      <div class="amount-unit">SOL · DEVNET</div>
      <div class="amount-usd" id="send-usd">${sendUsdText(state)}</div>
      <div class="amount-avail" id="send-avail">Available ${fmtSol(state.gateState.spendableLamports, 2, 6)} SOL from the vault</div>
      <div class="pct-row">${pcts.map((p) => `<button class="pct ${state.pct === p ? 'on' : ''}" data-pct="${p}">${p === 'MAX' ? 'MAX' : p + '%'}</button>`).join('')}</div>
    </div>
    <div class="field">
      <div class="field-head"><label for="send-recipient">Recipient address</label></div>
      <input id="send-recipient" class="input" type="text" placeholder="Solana address" autocomplete="off" spellcheck="false" value="${esc(state.recipient)}"/>
    </div>
    <div class="preview" id="send-preview">${sendPreview(state, validateSend)}</div>
    ${state.sendError ? `<div class="msg err" style="margin:0 0 12px">${esc(state.sendError)}</div>` : ''}
    <button class="btn-primary" id="btn-review" ${!state.gateState.registered ? 'disabled' : ''}>${state.gateState.registered ? 'Review' : 'Register vault first'}</button>
  `);
}

export function renderReceiveSheet(state: AppState): string {
  const gate = state.gate ?? '';
  return sheetShell(state, 'receive', 'Receive SOL', `
    <div style="text-align:center;font-size:12.5px;color:var(--tx2);margin-bottom:12px">Scan or share your <strong>vault PDA</strong> on Solana Devnet. This is where you receive and store SOL.</div>
    <div class="qr-card">${gate ? renderQrSvg(gate) : ''}</div>
    <div class="addr-box"><span class="a" style="white-space:normal;word-break:break-all;text-align:center;flex:1">${esc(gate)}</span></div>
    <button class="btn-primary" data-copy="${esc(gate)}" data-copy-label="Vault address copied" style="margin-top:12px">${I.copy} Copy Vault Address</button>
    <div class="recv-note">${I.shieldSm}<span>Any Devnet SOL sent to this vault PDA is locked behind your 897-byte Falcon-512 key. Do not send vault funds to the fee payer address.</span></div>
  `);
}

export function renderFundSheet(state: AppState): string {
  const gas = activeFeePayerAddress(state);
  return sheetShell(state, 'fund', 'Fund your vault', `
    <div class="fund-step"><span class="fund-n">1</span><div style="flex:1;min-width:0">
      <h4>Top up the fee payer</h4>
      <p>The fee payer only pays network gas and rent. It currently holds ${fmtSol(state.gasBalance, 2, 4)} SOL. Keep about 0.01 SOL here. Do not store vault funds on this address.</p>
      <div class="addr-box"><span class="a" title="${esc(gas)}">${esc(gas)}</span><button class="copy-mini" data-copy="${esc(gas)}" data-copy-label="Fee payer copied">Copy</button></div>
      <div style="margin-top:8px"><a class="explorer-link" href="${FAUCET_URL}" target="_blank" rel="noopener">Open Solana Devnet faucet ↗</a></div>
    </div></div>
    <div class="fund-step"><span class="fund-n">2</span><div style="flex:1;min-width:0">
      <h4>Register the vault</h4>
      <p>${state.gateState.registered ? 'Done — your vault is registered on-chain.' : 'The vault PDA must have 0 SOL before registration. Then tap “Register Vault on Devnet” on the home screen.'}</p>
    </div></div>
    <div class="fund-step"><span class="fund-n">3</span><div style="flex:1;min-width:0">
      <h4>Send Devnet SOL to your vault PDA</h4>
      <p>Funds sent to the vault address are locked behind your Falcon-512 key.</p>
      <div class="addr-box"><span class="a" title="${esc(state.gate ?? '')}">${esc(state.gate ?? '')}</span><button class="copy-mini" data-copy="${esc(state.gate ?? '')}" data-copy-label="Vault address copied">Copy</button></div>
    </div></div>
    <button class="btn-soft" data-close style="width:100%;margin-top:14px">Done</button>
  `);
}

function renderWalletSheet(state: AppState): string {
  const current = activeWallet()?.id;
  const wallets = listWallets();
  const main = wallets[0];
  const nextName = `Vault ${wallets.length + 1}`;
  const feeLabel = (w: (typeof wallets)[number]) => {
    if (w.id === main?.id) return 'Main wallet';
    if (w.gas === main?.gas) return `Fee paid by ${esc(main?.name ?? 'main wallet')}`;
    return wallets.some((x) => x.id !== w.id && x.gas === w.gas) ? 'Shared fee payer' : 'Own fee payer';
  };
  const rows = wallets
    .map((w) => `<button class="wallet-row ${w.id === current ? 'on' : ''}" data-wallet="${esc(w.id)}">
      <span class="wallet-head"><strong>${esc(w.name)}</strong>${w.id === current ? '<span class="wallet-active">Active</span>' : ''}</span>
      <span class="wallet-bal" id="bal-${esc(w.id)}">Loading…</span>
      <span class="wallet-fee">${feeLabel(w)}</span>
      <span class="hint" id="gas-${esc(w.id)}"></span>
    </button>`)
    .join('');
  return sheetShell(state, 'wallets', 'Your wallets', `
    <div class="wallet-list">${rows}</div>
    <div class="btn-row">
      <button class="btn-soft" id="btn-show-import">Import backup</button>
      <button class="btn-primary" id="btn-new-wallet" aria-expanded="false" aria-controls="new-wallet">New wallet</button>
    </div>
    <div id="new-wallet" hidden>
      <div class="field" style="margin-top:12px">
        <label for="new-wallet-name">Wallet name</label>
        <input id="new-wallet-name" class="input" type="text" maxlength="24" value="${esc(nextName)}" placeholder="${esc(nextName)}" />
      </div>
      <div class="choice-list">
        <button class="choice" id="btn-new-shared"><strong>Use main wallet fee</strong><span>New vault address. ${esc(main?.name ?? 'Your main wallet')} pays fees and rent, so there is nothing new to fund.</span></button>
        <button class="choice" id="btn-new-separate"><strong>Separate fee payer</strong><span>New vault address and new fee payer. Fund it before registering. Not linked to your other wallets by fee payer.</span></button>
      </div>
    </div>
    <div id="wallet-import" hidden>
      <div class="field" style="margin-top:12px">
        <label for="import-wallet-name">Wallet name</label>
        <input id="import-wallet-name" class="input" type="text" maxlength="24" value="${esc(nextName)}" placeholder="${esc(nextName)}" />
      </div>
      <div class="field"><label for="wallet-json">Falcon-512 backup JSON (plain or encrypted)</label><textarea id="wallet-json" class="textarea"></textarea></div>
      <div class="field" id="wallet-import-pass-field" hidden>
        <label for="wallet-import-pass">Backup passphrase</label>
        <input id="wallet-import-pass" class="input" type="password" autocomplete="off" placeholder="Passphrase for encrypted backup" />
      </div>
      <div class="msg err" id="wallet-err" hidden style="margin:0 0 10px"></div>
      <button class="btn-soft" id="btn-wallet-import" style="width:100%">Import</button>
    </div>`);
}

function renderExportSheet(state: AppState): string {
  return sheetShell(state, 'export', 'Export backup', `
    <p class="hint" style="margin-top:0">Encrypt your backup JSON with a passphrase (recommended) so it stays safe even if stored in cloud drives.</p>
    <div class="field">
      <label for="export-pass">Passphrase (optional, min 6 chars)</label>
      <input id="export-pass" class="input" type="password" autocomplete="new-password" placeholder="Leave empty for plaintext JSON" />
    </div>
    <label class="check-row">
      <input id="export-include-gas" type="checkbox" />
      <span>Include Local Gas Key seed in backup</span>
    </label>
    <div class="msg err" id="export-err" hidden style="margin:0 0 10px"></div>
    <button class="btn-primary" id="btn-do-export">Download Backup</button>
  `);
}

function renderRenameSheet(state: AppState): string {
  const current = activeWallet()?.name ?? 'Vault';
  return sheetShell(state, 'rename', 'Rename wallet', `
    <div class="field">
      <label for="rename-input">Wallet name</label>
      <input id="rename-input" class="input" type="text" maxlength="24" value="${esc(current)}" />
    </div>
    <div class="msg err" id="rename-err" hidden style="margin:0 0 10px"></div>
    <div class="btn-row">
      <button class="btn-soft" data-close>Cancel</button>
      <button class="btn-primary" id="btn-do-rename">Save</button>
    </div>
  `);
}

function renderRemoveSheet(state: AppState): string {
  const current = activeWallet();
  const gas = state.synced ? `${fmtSol(state.gasBalance, 2, 4)} SOL` : 'an unknown amount of SOL';
  const shared = listWallets().some((w) => w.id !== current?.id && w.gas === current?.gas);
  const gasNote = shared
    ? `Its fee payer (${gas}) is also used by another wallet, so that SOL stays available.`
    : `Its gas key holds ${gas} and is not in the default backup, so that SOL will be lost unless you backed up the gas key.`;
  return sheetShell(state, 'remove', 'Remove wallet', `
    <div class="msg warn" style="margin:0 0 12px">Remove <strong>${esc(current?.name ?? 'this wallet')}</strong>? ${esc(gasNote)}</div>
    <p class="hint" style="margin-top:0">Make sure your Falcon-512 backup file is saved offline before continuing.</p>
    <div class="btn-row">
      <button class="btn-soft" data-close>Cancel</button>
      <button class="btn-soft danger" id="btn-do-remove">Remove wallet</button>
    </div>
  `);
}

function renderLockSheet(state: AppState): string {
  const encrypted = isStoreEncrypted();
  if (encrypted) {
    return sheetShell(state, 'lock', 'Encryption lock', `
      <p class="hint" style="margin-top:0">Keys are encrypted at rest using PBKDF2-SHA256 (600,000 iterations) and AES-256-GCM. Enter your passphrase to disable encryption.</p>
      <div class="field">
        <label for="lock-disable-pass">Current passphrase</label>
        <input id="lock-disable-pass" class="input" type="password" autocomplete="current-password" placeholder="Enter passphrase" />
      </div>
      <div class="msg err" id="lock-err" hidden style="margin:0 0 10px"></div>
      <div class="btn-row">
        <button class="btn-soft" id="btn-sheet-lock-now">Lock now</button>
        <button class="btn-soft danger" id="btn-disable-lock">Disable lock</button>
      </div>
    `);
  }
  return sheetShell(state, 'lock', 'Enable passphrase lock', `
    <p class="hint" style="margin-top:0">Encrypts all Falcon-512 keys and Local Gas Keys in browser storage using PBKDF2-SHA256 + AES-256-GCM, and deletes plaintext copies.</p>
    <div class="field">
      <label for="lock-pass-1">New passphrase (min 6 chars)</label>
      <input id="lock-pass-1" class="input" type="password" autocomplete="new-password" placeholder="Create passphrase" />
    </div>
    <div class="field">
      <label for="lock-pass-2">Confirm passphrase</label>
      <input id="lock-pass-2" class="input" type="password" autocomplete="new-password" placeholder="Repeat passphrase" />
    </div>
    <div class="msg err" id="lock-err" hidden style="margin:0 0 10px"></div>
    <button class="btn-primary" id="btn-enable-lock">Encrypt &amp; Lock Storage</button>
  `);
}

function renderRpcSheet(state: AppState): string {
  const custom = getCustomRpcUrl() ?? '';
  return sheetShell(state, 'rpc', 'Devnet RPC endpoint', `
    <p class="hint" style="margin-top:0">Override the default public Solana Devnet RPC (${esc(DEFAULT_RPC_URLS[0]!)}) with your own HTTPS endpoint. Falls back to the default endpoint on transient failures.</p>
    <div class="field">
      <label for="rpc-input">Custom HTTPS RPC URL</label>
      <input id="rpc-input" class="input" type="url" placeholder="https://api.devnet.solana.com" value="${esc(custom)}" />
    </div>
    <div class="msg err" id="rpc-err" hidden style="margin:0 0 10px"></div>
    <div class="btn-row">
      <button class="btn-soft" id="btn-rpc-reset">Reset default</button>
      <button class="btn-primary" id="btn-rpc-save">Save RPC</button>
    </div>
  `);
}

export function renderOverlaysHtml(
  state: AppState,
  validateSend: () => { recipient: string; lamports: bigint } | string,
): string {
  if (!state.gate || state.locked) return '<div class="toast" id="toast"></div>';
  return `
    <div class="backdrop ${state.sheet !== 'none' ? 'open' : ''}" id="backdrop"></div>
    ${renderSendSheet(state, validateSend)}
    ${renderReceiveSheet(state)}
    ${renderFundSheet(state)}
    ${renderWalletSheet(state)}
    ${renderExportSheet(state)}
    ${renderRenameSheet(state)}
    ${renderRemoveSheet(state)}
    ${renderLockSheet(state)}
    ${renderRpcSheet(state)}
    <div class="toast" id="toast"></div>`;
}
