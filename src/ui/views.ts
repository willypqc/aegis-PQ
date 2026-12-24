import type { Address } from '@solana/kit';
import { FAUCET_URL, FALCON_GATE_PROGRAM, MIN_FEE_PAYER_LAMPORTS } from '../solana/constants';
import { explorerAddr, explorerTx, isValidSolanaAddress, shortAddr } from '../solana/address';
import { price, usdOfLamports, usdShort } from '../solana/price';
import { isUnregisteredFundedVault } from '../solana/rpc';
import type { AppState, HistoryEntry, Sheet, Tab } from '../state/types';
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

function roleCards(state: AppState): string {
  const vault = state.gate ?? '';
  const payer = activeFeePayerAddress(state);
  const payerName = state.feePayerMode === 'extension' ? state.extProvider?.name || 'Extension wallet' : 'Local Gas Key';
  return `<section class="card">
    <div class="card-head"><span class="card-title">Two addresses, two jobs</span></div>
    <div class="role-grid">
      <div class="role-card vault">
        <div class="role-kicker">Vault Address · PDA</div>
        <div class="role-title">Receive and store SOL here</div>
        <p class="role-copy">This is the Falcon-512 protected vault. Send Devnet SOL to this address. Only a fresh Falcon-512 signature can move those funds.</p>
        <div class="role-meta"><span>${shortAddr(vault, 6, 6)}</span><span id="vault-role-bal">${fmtSol(state.gateState.balanceLamports, 2, 4)} SOL</span></div>
        <div class="addr-box"><span class="a" title="${esc(vault)}">${esc(vault)}</span><button class="copy-mini" data-copy="${esc(vault)}" data-copy-label="Vault address copied">Copy</button></div>
      </div>
      <div class="role-card gas">
        <div class="role-kicker">Devnet Fee Payer · ${esc(payerName)}</div>
        <div class="role-title">Pays tiny network gas and rent</div>
        <p class="role-copy">This key only pays Solana fees and vault rent, about 0.003–0.01 SOL. It can never move vault funds.</p>
        <div class="role-meta"><span>${shortAddr(payer, 6, 6)}</span><span id="gas-role-bal">${fmtSol(state.gasBalance, 2, 4)} SOL</span></div>
        <div class="addr-box"><span class="a" title="${esc(payer)}">${esc(payer)}</span><button class="copy-mini" data-copy="${esc(payer)}" data-copy-label="Fee payer copied">Copy</button></div>
      </div>
    </div>
  </section>`;
}

function registerBanners(state: AppState): string {
  if (state.gateState.registered) return '';
  const payer = activeFeePayerAddress(state);
  const banners: string[] = [];
  if (state.gasBalance < MIN_FEE_PAYER_LAMPORTS) {
    banners.push(`<div class="banner" id="banner-gas">
      <h3>Fee payer needs Devnet SOL</h3>
      <p>The active fee payer has <span id="banner-gas-bal">${fmtSol(state.gasBalance, 2, 4)}</span> SOL. Registration needs at least 0.01 SOL for rent and network fees. Copy the fee payer address, fund it from the faucet, then register.</p>
      <div class="btn-row">
        <button class="btn-soft" data-copy="${esc(payer)}" data-copy-label="Fee payer copied">Copy Fee Payer address</button>
        <a class="btn-soft" href="${FAUCET_URL}" target="_blank" rel="noopener" style="display:flex;align-items:center;justify-content:center;text-decoration:none">Open Devnet faucet</a>
      </div>
    </div>`);
  }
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
  const right = state.gate
    ? `${status}
       <button class="pill" id="gas-pill" type="button" title="Devnet fee payer — gas only">Gas <span class="gas-amt">${fmtSol(state.gasBalance, 2, 3)}</span><span class="hide-compact"> SOL</span></button>`
    : status;
  return `<header class="topbar" id="topbar">
    <button class="ident" id="ident-btn" ${state.gate ? '' : 'disabled'} aria-label="Copy vault address">
      <span class="ident-mark" aria-hidden="true">${I.logo}</span>
      <span class="ident-text">
        <span class="ident-name"><span class="brand-word">AEGIS</span><span class="brand-pq">PQ</span></span>
        <span class="ident-addr">${state.gate ? `Vault ${shortAddr(state.gate, 4, 4)} ${I.copy}` : 'Falcon-512 · Solana'}</span>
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
    : `To ${shortAddr(h.recipient || '', 4, 4)} · Nonce #${h.nonce ?? '?'} · ${relTime(h.ts)}`;
  const lam = isReg ? null : parseSolAmountStr(h.amountSol || '');
  const usdT = lam !== null ? usdShort(lam) : '';
  const amt = isReg
    ? '<span class="tag mint">Shield on</span>'
    : `<span class="tx-amt">−${esc(h.amountSol || '')} SOL</span>${lam !== null ? `<span class="tx-usd" data-usd-lamports="${lam.toString()}"${usdT ? '' : ' style="display:none"'}>${usdT}</span>` : ''}`;
  const cu = h.cu
    ? `<span class="tag">${h.cu.toLocaleString()} CU</span>`
    : `<span class="tag">${shortAddr(h.signature, 4, 4)} ${I.ext}</span>`;
  return `<a class="tx" href="${explorerTx(h.signature)}" target="_blank" rel="noopener">
    <span class="tx-ico ${isReg ? 'shield' : 'out'}">${isReg ? I.shield : I.send}</span>
    <span class="tx-main"><span class="tx-title" style="display:block">${title}</span><span class="tx-sub" style="display:block">${sub}</span></span>
    <span class="tx-right">${amt}${isReg ? cu : `<span class="tx-sub">${h.cu ? `${h.cu.toLocaleString()} CU ↗` : 'Explorer ↗'}</span>`}</span>
  </a>`;
}

export function renderHome(state: AppState): string {
  const g = state.gateState;
  const status = g.registered
    ? `<span class="pq-pill on" id="pq-status"><span class="pq-facet" aria-hidden="true"></span>Falcon-512 · Nonce #<span id="pq-nonce">${g.nonce}</span></span>`
    : `<span class="pq-pill off" id="pq-status">Not registered</span>`;
  const canRegister = !g.registered && state.gasBalance >= MIN_FEE_PAYER_LAMPORTS && !isUnregisteredFundedVault(g);
  const cta = !g.registered
    ? `<button class="hero-cta" id="btn-activate" ${state.busy || !canRegister ? 'disabled' : ''}>${state.busy && state.busy !== 'send' ? esc(state.busy) : 'Register Vault on Devnet'}</button>
       <div class="hero-cta-note" id="rent-note">Writes your 897-byte Falcon-512 public key on-chain · ~${fmtSol(g.rentExemptMin, 4, 4)} SOL rent paid by the fee payer</div>`
    : '';
  const msgClass = state.homeMsg?.kind === 'ok' ? 'info' : state.homeMsg?.kind === 'warn' ? 'warn' : 'err';
  const msg = state.homeMsg ? `<div class="msg ${msgClass}">${esc(state.homeMsg.text)}</div>` : '';
  const recent = state.history.slice(0, 3);
  return `
  <section class="hero">
    
    
    <div class="hero-top">
      <span class="hero-brand"><span class="hero-facet" aria-hidden="true"></span>Falcon-512 vault</span>
      ${status}
    </div>
    <div class="hero-label">Vault balance · receive SOL here</div>
    <div class="hero-balance"><span class="num" id="balance-num">${fmtSol(g.balanceLamports, 2, 4)}</span><span class="unit">SOL</span></div>
    <div class="hero-usd" id="hero-usd">${heroUsdText(state)}</div>
    <div class="hero-sub">Devnet · <span id="hero-spendable">${fmtSol(g.spendableLamports, 2, 4)}</span> SOL available · <span id="hero-rate" class="hero-rate">${heroRateText()}</span></div>
    <figure class="hero-key">${keyMapSvg(state.falcon!.publicKey)}<figcaption>Your public key, 512 lattice coefficients mod 12289</figcaption></figure>
    <div class="hero-bottom">
      <button class="vault-badge" id="vault-badge" title="Copy vault PDA address">${I.copy}${shortAddr(state.gate!, 6, 6)}</button>
      <span class="chip-mini">FN-DSA-512</span>
    </div>
    ${cta}
  </section>
  <div class="actions">
    <button class="action primary" data-open="send"><span class="tile">${I.send}</span><span class="lbl">Send</span></button>
    <button class="action" data-open="receive"><span class="tile">${I.receive}</span><span class="lbl">Receive</span></button>
    <button class="action" data-open="fund"><span class="tile">${I.fund}</span><span class="lbl">Fund</span></button>
    <button class="action" data-tab="security"><span class="tile">${I.shield}</span><span class="lbl">Shield</span></button>
  </div>
  <div id="register-banners">${registerBanners(state)}</div>
  ${msg}
  ${roleCards(state)}
  <section class="card">
    <div class="protect">
      <div class="shield-ring"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3 4.5 6v5.5c0 4.7 3.1 8.4 7.5 9.5 4.4-1.1 7.5-4.8 7.5-9.5V6L12 3Z"/><path d="m9 12 2 2 4-4"/></svg></div>
      <div class="protect-main">
        <div class="protect-title">Quantum Protection</div>
        <div class="protect-sub" id="protect-sub">${g.registered ? 'Every spend needs a fresh Falcon-512 signature, verified on-chain.' : 'Register the vault to lock its funds behind your Falcon-512 key.'}</div>
        <div class="protect-stats">
          <span class="tag mint">Falcon-512 · 666 B sigs</span>
          <span class="tag">Fee payer still uses Ed25519</span>
        </div>
      </div>
    </div>
  </section>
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
    <div class="card-head"><span class="card-title">Key Backup</span></div>
    <p class="hint" style="margin-top:0">Your Falcon-512 secret key (1,281 B) is stored only in this browser. Export a backup and keep it offline. Creating a new vault never wipes the Local Gas Key.</p>
    <div class="btn-row">
      <button class="btn-soft" id="btn-export">Export Backup</button>
      <button class="btn-soft danger" id="btn-reset">Reset Wallet</button>
    </div>
  </section>`;
}

export function renderOnboarding(state: AppState): string {
  return `<div class="onb">
    <div class="onb-art"><svg class="cvp" viewBox="0 0 320 200" aria-hidden="true"><path class="cvp-dots" d="M12 184h0M18 130h0M32 160h0M46 190h0M10 46h0M24 76h0M38 106h0M52 136h0M66 166h0M30 22h0M44 52h0M58 82h0M72 112h0M86 142h0M100 172h0M64 28h0M78 58h0M92 88h0M106 118h0M120 148h0M134 178h0M98 34h0M112 64h0M126 94h0M140 124h0M154 154h0M168 184h0M118 10h0M132 40h0M146 70h0M160 100h0M174 130h0M188 160h0M202 190h0M152 16h0M166 46h0M180 76h0M194 106h0M208 136h0M222 166h0M186 22h0M200 52h0M214 82h0M228 112h0M242 142h0M256 172h0M220 28h0M234 58h0M248 88h0M262 118h0M276 148h0M290 178h0M254 34h0M268 64h0M282 94h0M296 124h0M310 154h0M274 10h0M288 40h0M302 70h0M308 16h0"/><path class="cvp-basis" d="M160 100l34 6M160 100l14 30"/><circle class="cvp-near" r="9"/><circle class="cvp-target" r="3.5"/></svg></div>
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
      <div class="field"><label for="import-json">Falcon-512 backup JSON</label><textarea id="import-json" class="textarea" placeholder='{"scheme":"falcon-512-padded","publicKey":"…","secretKey":"…"}'></textarea></div>
      <p class="hint" style="margin:0 0 10px">Aegis PQ uses Falcon-512 JSON keys. An Ed25519 Base58 Phantom key will not work here.</p>
      ${state.importErr ? `<div class="msg err" style="margin:0 0 10px">${esc(state.importErr)}</div>` : ''}
      <button class="btn-soft" id="btn-do-import" style="width:100%">Import Falcon-512 Key</button>
    </div>
  </div>`;
}

export function renderNav(state: AppState): string {
  if (!state.gate) return '';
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
      <div class="success-ring">${I.check}</div>
      <h3>Confirmed on Devnet</h3>
      <div class="amt">${esc(r.amount)} SOL</div>
      <div class="sub">to <span class="mono">${shortAddr(r.recipient, 6, 6)}</span> · Falcon-512 verified</div>
      <div class="preview">
        <div class="kv"><span class="k">Nonce</span><span class="v">#${r.nonceFrom} → #${r.nonceTo}</span></div>
        <div class="kv"><span class="k">Compute units</span><span class="v">${r.cu ? r.cu.toLocaleString() + ' CU' : '—'}</span></div>
        <div class="kv"><span class="k">Transaction</span><span class="v"><a href="${explorerTx(r.signature)}" target="_blank" rel="noopener">${shortAddr(r.signature, 8, 6)} ↗</a></span></div>
      </div>
      <button class="btn-light" data-close style="margin-top:16px">Done</button>
    </div>`);
  }
  const busy = state.sendStage === 'signing' || state.sendStage === 'sending';
  const label = state.sendStage === 'signing' ? 'Signing Falcon-512…' : state.sendStage === 'sending' ? 'Sending to Devnet…' : 'Sign &amp; Send';
  const pcts = ['10', '25', '50', 'MAX'];
  return sheetShell(state, 'send', 'Send SOL', `
    <div class="amount-box">
      <input id="send-amount" class="amount-input" type="text" inputmode="decimal" placeholder="0.00" autocomplete="off" value="${esc(state.amount)}" ${busy ? 'disabled' : ''}/>
      <div class="amount-unit">SOL · DEVNET</div>
      <div class="amount-usd" id="send-usd">${sendUsdText(state)}</div>
      <div class="amount-avail" id="send-avail">Available ${fmtSol(state.gateState.spendableLamports, 2, 6)} SOL from the vault</div>
      <div class="pct-row">${pcts.map((p) => `<button class="pct ${state.pct === p ? 'on' : ''}" data-pct="${p}" ${busy ? 'disabled' : ''}>${p === 'MAX' ? 'MAX' : p + '%'}</button>`).join('')}</div>
    </div>
    <div class="field">
      <div class="field-head"><label for="send-recipient">Recipient address</label></div>
      <input id="send-recipient" class="input" type="text" placeholder="Solana address" autocomplete="off" spellcheck="false" value="${esc(state.recipient)}" ${busy ? 'disabled' : ''}/>
    </div>
    <div class="preview" id="send-preview">${sendPreview(state, validateSend)}</div>
    ${state.sendError ? `<div class="msg err" style="margin:0 0 12px">${esc(state.sendError)}</div>` : ''}
    <button class="btn-primary" id="btn-sign-send" ${busy || !state.gateState.registered ? 'disabled' : ''}>${state.gateState.registered ? label : 'Register vault first'}</button>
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

export function renderOverlaysHtml(
  state: AppState,
  validateSend: () => { recipient: string; lamports: bigint } | string,
): string {
  if (!state.gate) return '<div class="toast" id="toast"></div>';
  return `
    <div class="backdrop ${state.sheet !== 'none' ? 'open' : ''}" id="backdrop"></div>
    ${renderSendSheet(state, validateSend)}
    ${renderReceiveSheet(state)}
    ${renderFundSheet(state)}
    <div class="toast" id="toast"></div>`;
}
