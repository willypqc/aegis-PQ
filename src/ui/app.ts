import { mountLattice } from './lattice';
import type { Address } from '@solana/kit';
import { generateFalconKeypair, publicKeyFingerprint, signFalconIntent, type FalconKeypair } from '../crypto/falcon';
import { isValidSolanaAddress } from '../solana/address';
import { MIN_FEE_PAYER_LAMPORTS } from '../solana/constants';
import { detectBrowserWallet } from '../solana/extension';
import { buildRegisterInstruction, buildSetComputeUnitLimitInstruction, buildTransferInstruction } from '../solana/instructions';
import { computeGateMessage, deriveGatePda } from '../solana/pda';
import { refreshPrice, setPriceListener, usdShort } from '../solana/price';
import {
  fetchBalance,
  fetchGateState,
  friendlyChainError,
  getLatestBlockhash,
  isUnregisteredFundedVault,
  sendAndConfirmWire,
} from '../solana/rpc';
import { buildProviderTxShim, compileLegacyMessage, signLegacyTransaction } from '../solana/transaction';
import {
  exportFalconBackup,
  falconJson,
  loadChainSnapshot,
  loadFalcon,
  loadHistory,
  loadOrCreateGasKey,
  parseFalconBackup,
  saveChainSnapshot,
  saveFalcon,
  saveHistory,
} from '../state/storage';
import { EMPTY_GATE_STATE, type AppState, type Sheet, type Tab } from '../state/types';
import { activeWallet, addWallet, listWallets, removeActiveWallet, selectWallet, updateActive } from '../state/wallets';
import { generateLocalGasKey, localGasKeyFromSeed } from '../crypto/gas-key';
import { fromBase64, toBase64 } from '../crypto/encoding';
import { fmtSol, parseSol, solInputStr } from './format';
import {
  activeFeePayerAddress,
  heroRateText,
  heroUsdText,
  renderActivity,
  renderHome,
  renderNav,
  renderOnboarding,
  renderOverlaysHtml,
  renderSecurity,
  renderTopbar,
  headerUsdText,
  sendPreview,
  sendUsdText,
} from './views';

const state: AppState = {
  falcon: null,
  gate: null,
  fingerprint: '',
  gasKey: loadOrCreateGasKey(),
  feePayerMode: 'local',
  extProvider: detectBrowserWallet(),
  extAddress: null,
  gateState: { ...EMPTY_GATE_STATE },
  gasBalance: 0n,
  tab: 'wallet',
  sheet: 'none',
  sendStage: 'form',
  sendResult: null,
  sendError: null,
  recipient: '',
  amount: '',
  pct: null,
  busy: null,
  homeMsg: null,
  importOpen: false,
  importErr: '',
  history: loadHistory(),
  synced: false,
};

const root = document.getElementById('app')!;
const overlays = document.getElementById('overlays')!;

let toastTimer: number | undefined;
function toast(text: string): void {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => t.classList.remove('show'), 1600);
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/*
 * Inline button feedback for actions the OS already announces (Android Chrome shows
 * its own clipboard popup and download banner), so no app toast is stacked on top.
 */
interface FeedbackState {
  html: string;
  width: string;
  minWidth: string;
  timer: number;
}
const feedbackStates = new WeakMap<HTMLElement, FeedbackState>();

function flashButtonFeedback(el: HTMLElement | null, label: string, kind: 'ok' | 'fail' = 'ok'): void {
  if (!el) return;
  // The brand button keeps its logo; only its address line swaps to the feedback.
  const host = el.id === 'ident-btn' ? (el.querySelector<HTMLElement>('.ident-addr') ?? el) : el;
  let st = feedbackStates.get(host);
  if (st) {
    // Rapid re-tap: keep the saved original markup, just restart the timer.
    window.clearTimeout(st.timer);
  } else {
    st = { html: host.innerHTML, width: host.style.width, minWidth: host.style.minWidth, timer: 0 };
    feedbackStates.set(host, st);
    const w = host.getBoundingClientRect().width;
    if (w > 0) {
      host.style.width = Math.ceil(w) + 'px';
      host.style.minWidth = Math.ceil(w) + 'px';
    }
  }
  const saved = st;
  el.classList.add('copied');
  el.classList.toggle('copy-failed', kind === 'fail');
  host.classList.add('copied-host');
  host.innerHTML = '<span class="copied-label">' + label + '</span>';
  saved.timer = window.setTimeout(() => {
    host.innerHTML = saved.html;
    host.style.width = saved.width;
    host.style.minWidth = saved.minWidth;
    host.classList.remove('copied-host');
    el.classList.remove('copied', 'copy-failed');
    feedbackStates.delete(host);
  }, 1300);
}

async function copyWithFeedback(el: HTMLElement, text: string): Promise<void> {
  const ok = await copyText(text);
  // The DOM may have re-rendered while awaiting the clipboard; re-resolve by id when possible.
  const target = el.isConnected ? el : el.id ? document.getElementById(el.id) : null;
  if (!target) return;
  if (ok) flashButtonFeedback(target, 'Copied');
  else flashButtonFeedback(target, 'Failed', 'fail');
}

function setText(id: string, text: string): void {
  const el = document.getElementById(id);
  if (el) el.textContent = text;
}

function updatePriceNodes(): void {
  setText('hero-usd', heroUsdText(state));
  setText('hero-rate', heroRateText());
  setText('send-usd', sendUsdText(state));
  const headerUsd = headerUsdText();
  setText('header-usd', headerUsd);
  const headerUsdEl = document.getElementById('header-usd');
  if (headerUsdEl) headerUsdEl.hidden = !headerUsd;
  document.querySelectorAll<HTMLElement>('[data-usd-lamports]').forEach((el) => {
    const lamports = BigInt(el.dataset.usdLamports || '0');
    const t = usdShort(lamports);
    el.textContent = t;
    el.style.display = t ? '' : 'none';
  });
  const preview = document.getElementById('send-preview');
  if (preview && state.sheet === 'send' && state.sendStage === 'form') {
    preview.innerHTML = sendPreview(state, validateSend);
  }
}

function structureKey(): string {
  const g = state.gateState;
  return [
    state.tab,
    g.registered ? 'registered' : 'unregistered',
    !g.registered && state.gasBalance < MIN_FEE_PAYER_LAMPORTS ? 'low-gas' : 'gas-ok',
    isUnregisteredFundedVault(g) ? 'funded-pda' : 'empty-pda',
    state.feePayerMode,
    state.busy ?? '',
  ].join('|');
}

function patchLiveState(): void {
  const g = state.gateState;
  setText('balance-num', fmtSol(g.balanceLamports, 2, 4));
  setText('hero-spendable', fmtSol(g.spendableLamports, 2, 4));
  setText('vault-role-bal', `${fmtSol(g.balanceLamports, 2, 4)} SOL`);
  setText('gas-role-bal', `${fmtSol(state.gasBalance, 2, 4)} SOL`);
  setText('banner-gas-bal', fmtSol(state.gasBalance, 2, 4));
  const gasPill = document.getElementById('gas-pill');
  if (gasPill) {
    const amt = fmtSol(state.gasBalance, 2, 3);
    gasPill.innerHTML = `Gas <span class="gas-amt">${amt}</span><span class="hide-compact"> SOL</span>`;
  }
  setText('sec-gas-bal', `${fmtSol(state.gasBalance, 2, 4)} SOL`);
  setText('pq-nonce', g.nonce.toString());
  setText('sec-nonce', `#${g.nonce}${g.registered ? '' : ' · unregistered'}`);
  setText('send-avail', `Available ${fmtSol(g.spendableLamports, 2, 6)} SOL from the vault`);
  const rent = document.getElementById('rent-note');
  if (rent) {
    rent.textContent = `Writes your 897-byte Falcon-512 public key on-chain · ~${fmtSol(g.rentExemptMin, 4, 4)} SOL rent paid by the fee payer`;
  }
  const activate = document.getElementById('btn-activate') as HTMLButtonElement | null;
  if (activate) {
    const canRegister = !g.registered && state.gasBalance >= MIN_FEE_PAYER_LAMPORTS && !isUnregisteredFundedVault(g);
    activate.disabled = Boolean(state.busy) || !canRegister;
  }
  updatePriceNodes();
}

let chainInflight: Promise<void> | null = null;
let lastChainSyncAt = 0;

async function refreshChain(manual = false): Promise<void> {
  if (chainInflight) return chainInflight;
  const pill = document.getElementById('status-pill');
  const before = structureKey();
  const started = Date.now();
  pill?.classList.add('syncing');
  chainInflight = (async () => {
    try {
      const jobs: Promise<void>[] = [];
      if (state.gate) {
        jobs.push(
          fetchGateState(state.gate).then((s) => {
            state.gateState = s;
          }),
        );
      }
      jobs.push(
        fetchBalance(activeFeePayerAddress(state)).then((b) => {
          state.gasBalance = b;
        }),
      );
      await Promise.all(jobs);
      state.synced = true;
      lastChainSyncAt = Date.now();
      if (state.gate) {
        saveChainSnapshot(state.gate, activeFeePayerAddress(state), state.gateState, state.gasBalance);
      }
    } catch (e) {
      console.warn('Devnet refresh warning:', e);
    } finally {
      if (manual) {
        const remain = Math.max(0, 320 - (Date.now() - started));
        if (remain) await new Promise((r) => setTimeout(r, remain));
      }
      const screenReady = Boolean(document.getElementById('screen'));
      if (screenReady && structureKey() === before) {
        patchLiveState();
      } else {
        render();
      }
      document.getElementById('status-pill')?.classList.remove('syncing');
      if (manual) toast('Synced with Devnet');
    }
  })().finally(() => {
    chainInflight = null;
  });
  return chainInflight;
}

async function broadcastInstructions(
  instructions: ReturnType<typeof buildRegisterInstruction>[],
): Promise<{ signature: string; computeUnits: number | null }> {
  const payer = activeFeePayerAddress(state);
  const blockhash = await getLatestBlockhash();
  const msg = compileLegacyMessage(payer, blockhash, instructions);

  if (state.feePayerMode === 'extension') {
    const provider = state.extProvider;
    if (!provider || !state.extAddress) throw new Error('Connect Phantom or Solflare first.');
    const shim = buildProviderTxShim(msg);
    if (provider.signAndSendTransaction) {
      const { signature } = await provider.signAndSendTransaction(shim);
      return { signature, computeUnits: null };
    }
    if (provider.signTransaction) {
      const signed = await provider.signTransaction(shim);
      const res = await sendAndConfirmWire(signed.serialize());
      return { signature: res.signature, computeUnits: res.computeUnits };
    }
    throw new Error('Wallet extension does not support signing transactions.');
  }

  const { wire } = signLegacyTransaction(msg, state.gasKey);
  const res = await sendAndConfirmWire(wire);
  return { signature: res.signature, computeUnits: res.computeUnits };
}

async function handleActivate(): Promise<void> {
  if (!state.falcon || !state.gate || state.busy) return;
  state.homeMsg = null;
  state.busy = 'Checking on-chain state…';
  render();
  try {
    await refreshChain();
    if (state.gasBalance < MIN_FEE_PAYER_LAMPORTS) {
      state.homeMsg = {
        kind: 'warn',
        text: 'The fee payer needs at least 0.01 Devnet SOL before registration. Copy the fee payer address and fund it from the faucet.',
      };
      return;
    }
    if (isUnregisteredFundedVault(state.gateState)) {
      state.homeMsg = {
        kind: 'warn',
        text: 'Falcon Gate requires a 0 SOL vault balance before initial registration. Generate a fresh Falcon-512 vault keypair; your Local Gas Key stays funded.',
      };
      return;
    }
    if (state.gateState.registered) {
      state.homeMsg = { kind: 'ok', text: 'Vault is already registered on Devnet.' };
      return;
    }

    state.busy = 'Registering vault on Devnet…';
    render();
    const ix = buildRegisterInstruction(activeFeePayerAddress(state), state.gate, state.falcon.publicKey);
    const res = await broadcastInstructions([ix]);
    state.history.unshift({ kind: 'register', signature: res.signature, cu: res.computeUnits, ts: Date.now() });
    saveHistory(state.history);
    state.homeMsg = {
      kind: 'ok',
      text: `Vault registered on Devnet${res.computeUnits ? ` · ${res.computeUnits.toLocaleString()} CU` : ''}`,
    };
    await refreshChain();
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    state.homeMsg = { kind: 'err', text: `Registration failed: ${friendlyChainError(message)}` };
  } finally {
    state.busy = null;
    render();
  }
}

function validateSend(): { recipient: string; lamports: bigint } | string {
  const recipient = state.recipient.trim();
  if (!state.gateState.registered) return 'Register your vault on Devnet before sending.';
  if (!isValidSolanaAddress(recipient)) return 'Enter a valid Solana recipient address.';
  if (recipient === state.gate) return 'Recipient cannot be the vault itself.';
  const lamports = parseSol(state.amount);
  if (lamports === null || lamports <= 0n) return 'Enter an amount greater than 0.';
  if (lamports > state.gateState.spendableLamports) {
    return `Insufficient spendable balance (max ${fmtSol(state.gateState.spendableLamports, 2, 6)} SOL after the rent-exempt reserve).`;
  }
  if (state.feePayerMode === 'local' && state.gasBalance < 10_000n) {
    return 'Your local Devnet gas key has no SOL for fees. Use Fund to top it up.';
  }
  return { recipient, lamports };
}

async function handleSend(): Promise<void> {
  if (!state.falcon || !state.gate || state.busy) return;
  const v = validateSend();
  if (typeof v === 'string') {
    state.sendStage = 'form';
    state.sendError = v;
    renderOverlays();
    return;
  }
  state.sendError = null;
  state.busy = 'send';
  state.sendStage = 'signing';
  renderOverlays();
  await new Promise((r) => setTimeout(r, 60));
  try {
    await refreshChain();
    const nonce = state.gateState.nonce;
    const msgHash = computeGateMessage(state.gate, v.recipient as Address, v.lamports, nonce);
    const sig666 = signFalconIntent(state.falcon.secretKey, msgHash);

    state.sendStage = 'sending';
    renderOverlays();

    const res = await broadcastInstructions([
      buildSetComputeUnitLimitInstruction(300_000),
      buildTransferInstruction(state.gate, v.recipient as Address, v.lamports, sig666),
    ]);

    const amountStr = fmtSol(v.lamports, 2, 6);
    state.history.unshift({
      kind: 'transfer',
      signature: res.signature,
      amountSol: amountStr,
      recipient: v.recipient,
      nonce: nonce.toString(),
      cu: res.computeUnits,
      ts: Date.now(),
    });
    saveHistory(state.history);
    state.sendResult = {
      signature: res.signature,
      amount: amountStr,
      recipient: v.recipient,
      nonceFrom: nonce.toString(),
      nonceTo: (nonce + 1n).toString(),
      cu: res.computeUnits,
    };
    state.sendStage = 'confirmed';
    state.recipient = '';
    state.amount = '';
    state.pct = null;
    await refreshChain();
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    state.sendStage = 'form';
    state.sendError = `Transfer failed: ${friendlyChainError(message)}`;
  } finally {
    state.busy = null;
    renderOverlays();
  }
}

async function initFalconSession(kp: FalconKeypair): Promise<void> {
  state.falcon = kp;
  const derived = await deriveGatePda(kp.publicKey);
  state.gate = derived.gate;
  state.fingerprint = publicKeyFingerprint(kp.publicKey);
  saveFalcon(kp);
  const snap = loadChainSnapshot(derived.gate, activeFeePayerAddress(state));
  if (snap) {
    state.gateState = snap.gateState;
    state.gasBalance = snap.gasBalance;
    state.synced = true;
  }
  state.tab = 'wallet';
  state.homeMsg = null;
  render();
  await refreshChain();
}

async function generateFreshVaultKeepingGas(): Promise<void> {
  if (state.busy) return;
  state.busy = 'Generating Falcon-512 key…';
  render();
  try {
    const kp = generateFalconKeypair();
    state.history = [];
    saveHistory(state.history);
    await initFalconSession(kp);
    state.homeMsg = {
      kind: 'ok',
      text: 'Fresh Falcon-512 vault created. Your Local Gas Key was kept, including any Devnet SOL already on it.',
    };
  } finally {
    state.busy = null;
    render();
  }
}

let shownSheet: Sheet = 'none';

function renderOverlays(): void {
  overlays.innerHTML = renderOverlaysHtml(state, validateSend);
  // Animate only when a sheet first opens, not on every re-render.
  if (state.sheet !== shownSheet && state.sheet !== 'none') {
    document.getElementById(`sheet-${state.sheet}`)?.classList.add('enter');
  }
  shownSheet = state.sheet;
  wireOverlayEvents();
}

const TAB_ORDER: Record<Tab, number> = { wallet: 0, activity: 1, security: 2 };
let shellGate: Address | null = null;

function activeTabBody(): string {
  return state.tab === 'wallet'
    ? renderHome(state)
    : state.tab === 'activity'
      ? renderActivity(state)
      : renderSecurity(state);
}

function positionNavIndicator(animate: boolean): void {
  const nav = document.getElementById('nav');
  const ind = document.getElementById('nav-indicator');
  if (!nav || !ind) return;
  const active = nav.querySelector<HTMLElement>(`button[data-tab="${state.tab}"]`);
  if (!active) return;
  const x = active.offsetLeft;
  const w = active.offsetWidth;
  if (!animate) {
    ind.classList.add('no-anim');
    ind.style.width = `${w}px`;
    ind.style.transform = `translate3d(${x}px, 0, 0)`;
    ind.style.opacity = '1';
    void ind.offsetWidth;
    ind.classList.remove('no-anim');
  } else {
    ind.style.width = `${w}px`;
    ind.style.transform = `translate3d(${x}px, 0, 0)`;
    ind.style.opacity = '1';
  }
}

function syncNavState(animate: boolean): void {
  const nav = document.getElementById('nav');
  if (!nav) return;
  nav.querySelectorAll<HTMLElement>('button[data-tab]').forEach((btn) => {
    const on = btn.dataset.tab === state.tab;
    btn.classList.toggle('on', on);
    btn.setAttribute('aria-current', on ? 'true' : 'false');
  });
  positionNavIndicator(animate);
}

function renderScreen(animateDir = 0): void {
  const screen = document.getElementById('screen');
  if (!screen) {
    render();
    return;
  }
  screen.innerHTML = activeTabBody();
  wireScreenEvents(screen);
  syncNavState(animateDir !== 0);
  if (animateDir !== 0) {
    screen.classList.remove('tab-enter');
    screen.style.setProperty('--dir', String(animateDir));
    void screen.offsetWidth;
    screen.classList.add('tab-enter');
    screen.addEventListener(
      'animationend',
      () => screen.classList.remove('tab-enter'),
      { once: true },
    );
  } else {
    screen.classList.remove('tab-enter');
  }
}

function render(): void {
  if (!state.falcon || !state.gate) {
    shellGate = null;
    root.innerHTML =
      renderTopbar(state) +
      renderOnboarding(state) +
      `<div class="footer">Powered by Falcon Gate · @willypqc1 · Solana Devnet Only</div>`;
    overlays.innerHTML = '<div class="toast" id="toast"></div>';
    wireOnboarding();
    return;
  }

  // Keep topbar and bottom nav mounted once a vault session is active.
  if (
    shellGate === state.gate &&
    document.getElementById('topbar') &&
    document.getElementById('screen') &&
    document.getElementById('nav')
  ) {
    renderScreen(0);
    patchLiveState();
    if (state.sheet !== 'none' || !document.getElementById('backdrop')) {
      renderOverlays();
    }
    return;
  }

  shellGate = state.gate;
  root.innerHTML = `${renderTopbar(state)}
    <main class="screen active" id="screen">${activeTabBody()}</main>
    <div class="footer">Powered by Falcon Gate · @willypqc1 · Solana Devnet Only</div>
    ${renderNav(state)}`;
  wireShellEvents();
  const screen = document.getElementById('screen');
  if (screen) wireScreenEvents(screen);
  positionNavIndicator(false);
  renderOverlays();
}

function wireOnboarding(): void {
  const lattice = root.querySelector<HTMLCanvasElement>('canvas.lattice');
  if (lattice) mountLattice(lattice);
  document.getElementById('btn-create')?.addEventListener('click', async (ev) => {
    const b = ev.currentTarget as HTMLButtonElement;
    b.disabled = true;
    b.textContent = 'Generating Falcon-512 key…';
    await new Promise((r) => setTimeout(r, 30));
    await initFalconSession(generateFalconKeypair());
  });
  document.getElementById('btn-toggle-import')?.addEventListener('click', () => {
    state.importOpen = !state.importOpen;
    const box = document.getElementById('import-box');
    if (box) box.style.display = state.importOpen ? 'block' : 'none';
  });
  document.getElementById('btn-do-import')?.addEventListener('click', async () => {
    const raw = (document.getElementById('import-json') as HTMLTextAreaElement).value.trim();
    try {
      const kp = parseFalconBackup(raw);
      state.importErr = '';
      await initFalconSession(kp);
    } catch (e: unknown) {
      state.importErr = e instanceof Error ? e.message : 'Invalid backup JSON.';
      state.importOpen = true;
      render();
    }
  });
}

function openSheet(s: Sheet): void {
  state.sheet = s;
  if (s === 'send' && (state.sendStage === 'confirmed' || state.sendStage === 'review')) {
    state.sendStage = 'form';
    state.sendResult = null;
  }
  state.sendError = null;
  renderOverlays();
}

function closeSheet(): void {
  if (state.busy === 'send') return;
  state.sheet = 'none';
  renderOverlays();
}

function switchTab(t: Tab): void {
  if (t === state.tab) return;
  const dir = TAB_ORDER[t] > TAB_ORDER[state.tab] ? 1 : -1;
  state.tab = t;
  state.homeMsg = null;
  if (window.scrollY > 0) window.scrollTo({ top: 0 });
  renderScreen(dir);
}

function wireShellEvents(): void {
  document.getElementById('status-pill')?.addEventListener('click', () => {
    void refreshPrice();
    void refreshChain(true);
  });
  document.getElementById('ident-btn')?.addEventListener('click', () => {
    const el = document.getElementById('ident-btn');
    if (state.gate && el && !state.busy) {
      openSheet('wallets');
      void loadWalletBalances();
    }
  });
  document.getElementById('gas-pill')?.addEventListener('click', () => switchTab('security'));
  document.getElementById('nav')?.querySelectorAll<HTMLElement>('[data-tab]').forEach((el) =>
    el.addEventListener('click', () => switchTab(el.dataset.tab as Tab)),
  );
}

function wireScreenEvents(screen: HTMLElement): void {
  screen.querySelectorAll<HTMLElement>('[data-tab]').forEach((el) =>
    el.addEventListener('click', () => switchTab(el.dataset.tab as Tab)),
  );
  screen.querySelectorAll<HTMLElement>('[data-open]').forEach((el) =>
    el.addEventListener('click', () => openSheet(el.dataset.open as Sheet)),
  );
  screen.querySelector<HTMLElement>('#vault-badge')?.addEventListener('click', (ev) => {
    if (state.gate) void copyWithFeedback(ev.currentTarget as HTMLElement, state.gate);
  });
  screen.querySelector('#btn-activate')?.addEventListener('click', () => {
    void handleActivate();
  });
  screen.querySelector('#btn-fresh-vault')?.addEventListener('click', () => {
    void generateFreshVaultKeepingGas();
  });
  screen.querySelector('#seg-local')?.addEventListener('click', () => {
    state.feePayerMode = 'local';
    void refreshChain();
  });
  screen.querySelector('#seg-ext')?.addEventListener('click', async () => {
    state.extProvider = detectBrowserWallet();
    if (!state.extProvider) {
      toast('No browser wallet found');
      return;
    }
    try {
      const res = await state.extProvider.connect();
      state.extAddress = res.publicKey.toBase58() as Address;
      state.feePayerMode = 'extension';
      await refreshChain();
    } catch (e: unknown) {
      console.warn(e);
      toast('Connection failed');
    }
  });
  screen.querySelectorAll<HTMLElement>('[data-copy]').forEach((el) =>
    el.addEventListener('click', () => {
      void copyWithFeedback(el, el.dataset.copy!);
    }),
  );
  screen.querySelector('#btn-export')?.addEventListener('click', (ev) => {
    const data = exportFalconBackup();
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `aegis-pq-falcon-${state.gate!.slice(0, 6)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    updateActive({ backedUp: true });
    flashButtonFeedback(ev.currentTarget as HTMLElement, 'Exported');
    setTimeout(() => renderScreen(0), 1400);
  });
  screen.querySelector('#btn-rename')?.addEventListener('click', () => {
    const name = prompt('Wallet name', activeWallet()?.name)?.trim().slice(0, 24);
    if (!name) return;
    updateActive({ name });
    location.reload();
  });
  screen.querySelector('#btn-remove')?.addEventListener('click', () => {
    if (state.busy || !activeWallet()?.backedUp) return;
    const gas = state.synced ? `${fmtSol(state.gasBalance, 2, 4)} SOL` : 'an unknown amount of SOL';
    const current = activeWallet();
    const shared = listWallets().some((w) => w.id !== current?.id && w.gas === current?.gas);
    const gasNote = shared
      ? `Its fee payer (${gas}) is also used by another wallet, so that SOL stays available.`
      : `Its gas key holds ${gas} and is not in the backup, so that SOL will be lost.`;
    if (!confirm(`Remove "${current?.name}"? ${gasNote} Check that your backup file is saved.`)) return;
    removeActiveWallet();
    location.reload();
  });
}

function updateSendPreview(): void {
  const p = document.getElementById('send-preview');
  if (p) p.innerHTML = sendPreview(state, validateSend);
}

/** `sharedGas` reuses an existing fee payer; without it the wallet gets its own. */
function createOrImport(kp: FalconKeypair, imported: boolean, sharedGas?: string): void {
  const falcon = falconJson(kp);
  const existing = listWallets().find((w) => JSON.parse(w.falcon).publicKey === JSON.parse(falcon).publicKey);
  if (existing) selectWallet(existing.id);
  else {
    const n = listWallets().length + 1;
    const name = prompt('Wallet name', `Vault ${n}`)?.trim().slice(0, 24);
    if (!name) return;
    addWallet({ name, falcon, gas: sharedGas ?? toBase64(generateLocalGasKey().seed), backedUp: imported });
  }
  location.reload(); // a clean start, so no data from the previous wallet lingers
}

async function loadWalletBalances(): Promise<void> {
  for (const w of listWallets()) {
    try {
      const kp = parseFalconBackup(w.falcon);
      const { gate } = await deriveGatePda(kp.publicKey);
      const gasKey = localGasKeyFromSeed(fromBase64(w.gas));
      const [g, gas] = await Promise.all([fetchGateState(gate), fetchBalance(gasKey.address)]);
      setText(`bal-${w.id}`, `${fmtSol(g.balanceLamports, 2, 4)} SOL`);
      setText(`gas-${w.id}`, `Gas ${fmtSol(gas, 2, 4)} SOL${g.registered ? '' : ' · Not registered'}`);
    } catch {
      setText(`bal-${w.id}`, 'Balance unavailable');
    }
  }
}

function wireOverlayEvents(): void {
  overlays.querySelectorAll<HTMLElement>('[data-wallet]').forEach((el) =>
    el.addEventListener('click', () => {
      if (state.busy) return;
      selectWallet(el.dataset.wallet!);
      location.reload();
    }),
  );
  document.getElementById('btn-new-wallet')?.addEventListener('click', (ev) => {
    const box = document.getElementById('new-wallet')!;
    box.hidden = !box.hidden;
    (ev.currentTarget as HTMLElement).setAttribute('aria-expanded', String(!box.hidden));
    document.getElementById('wallet-import')!.hidden = true;
  });
  document.getElementById('btn-new-shared')?.addEventListener('click', () => {
    const main = listWallets()[0];
    if (!state.busy && main) createOrImport(generateFalconKeypair(), false, main.gas);
  });
  document.getElementById('btn-new-separate')?.addEventListener('click', () => {
    if (!state.busy) createOrImport(generateFalconKeypair(), false);
  });
  document.getElementById('btn-show-import')?.addEventListener('click', () => {
    const box = document.getElementById('wallet-import')!;
    box.hidden = !box.hidden;
    document.getElementById('new-wallet')!.hidden = true;
    document.getElementById('btn-new-wallet')?.setAttribute('aria-expanded', 'false');
  });
  document.getElementById('btn-wallet-import')?.addEventListener('click', () => {
    if (state.busy) return;
    try {
      createOrImport(parseFalconBackup((document.getElementById('wallet-json') as HTMLTextAreaElement).value), true);
    } catch (e: unknown) {
      const err = document.getElementById('wallet-err')!;
      err.hidden = false;
      err.textContent = e instanceof Error ? e.message : 'Invalid backup JSON.';
    }
  });
  document.getElementById('backdrop')?.addEventListener('click', closeSheet);
  overlays.querySelectorAll<HTMLElement>('[data-close]').forEach((el) => el.addEventListener('click', closeSheet));
  overlays.querySelectorAll<HTMLElement>('[data-copy]').forEach((el) =>
    el.addEventListener('click', () => {
      void copyWithFeedback(el, el.dataset.copy!);
    }),
  );

  const amt = document.getElementById('send-amount') as HTMLInputElement | null;
  const rec = document.getElementById('send-recipient') as HTMLInputElement | null;
  amt?.addEventListener('input', () => {
    state.amount = amt.value.replace(',', '.');
    state.pct = null;
    state.sendError = null;
    overlays.querySelectorAll('.pct').forEach((b) => b.classList.remove('on'));
    updateSendPreview();
    updatePriceNodes();
  });
  rec?.addEventListener('input', () => {
    state.recipient = rec.value;
    state.sendError = null;
    updateSendPreview();
  });
  overlays.querySelectorAll<HTMLElement>('[data-pct]').forEach((el) =>
    el.addEventListener('click', () => {
      const p = el.dataset.pct!;
      const sp = state.gateState.spendableLamports;
      const lamports = p === 'MAX' ? sp : (sp * BigInt(p)) / 100n;
      state.amount = solInputStr(lamports);
      state.pct = p;
      state.sendError = null;
      if (amt) amt.value = state.amount;
      overlays.querySelectorAll('.pct').forEach((b) => b.classList.toggle('on', b === el));
      updateSendPreview();
      updatePriceNodes();
    }),
  );
  document.getElementById('btn-review')?.addEventListener('click', () => {
    const v = validateSend();
    if (typeof v === 'string') state.sendError = v;
    else {
      state.sendError = null;
      state.sendStage = 'review';
    }
    renderOverlays();
  });
  document.getElementById('btn-back')?.addEventListener('click', () => {
    state.sendStage = 'form';
    renderOverlays();
  });
  document.getElementById('btn-sign-send')?.addEventListener('click', () => {
    void handleSend();
  });
}

export async function startApp(): Promise<void> {
  setPriceListener(updatePriceNodes);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSheet();
  });
  void refreshPrice();
  setInterval(() => {
    if (!document.hidden) void refreshPrice();
  }, 60_000);
  setInterval(() => {
    if (!document.hidden && state.gate && !state.busy) void refreshChain();
  }, 15_000);
  const syncOnReturn = () => {
    if (document.hidden || !state.gate || state.busy) return;
    if (Date.now() - lastChainSyncAt < 3_000) return;
    void refreshPrice();
    void refreshChain();
  };
  document.addEventListener('visibilitychange', syncOnReturn);
  window.addEventListener('focus', syncOnReturn);
  window.addEventListener('resize', () => positionNavIndicator(false));
  void document.fonts?.ready.then(() => positionNavIndicator(false));
  const existing = loadFalcon();
  if (existing) await initFalconSession(existing);
  else render();
}
