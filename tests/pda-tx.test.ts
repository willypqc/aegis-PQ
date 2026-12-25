import { ed25519 } from '@noble/curves/ed25519.js';
import { describe, expect, it } from 'vitest';
import { decodeBase58, encodeBase58, sha256, u64le } from '../src/crypto/encoding';
import { generateFalconKeypair } from '../src/crypto/falcon';
import { generateLocalGasKey } from '../src/crypto/gas-key';
import { isValidSolanaAddress, isValidTxSignature, shortAddr } from '../src/solana/address';
import { FALCON_GATE_PROGRAM, GATE_MESSAGE_DOMAIN, SYSTEM_PROGRAM } from '../src/solana/constants';
import {
  buildRegisterInstruction,
  buildSetComputeUnitLimitInstruction,
  buildTransferInstruction,
} from '../src/solana/instructions';
import { computeGateMessage, deriveGatePda } from '../src/solana/pda';
import {
  compileLegacyMessage,
  encodeShortVec,
  serializeUnsignedLegacyTransaction,
  signLegacyTransaction,
} from '../src/solana/transaction';

describe('pda, instructions, and legacy transaction', () => {
  it('derives deterministic gate PDA and domain-separated intent hash', async () => {
    const kp = generateFalconKeypair();
    const d1 = await deriveGatePda(kp.publicKey);
    const d2 = await deriveGatePda(kp.publicKey);
    expect(d1.gate).toBe(d2.gate);
    expect(d1.bump).toBe(d2.bump);
    expect(isValidSolanaAddress(d1.gate)).toBe(true);

    const recipient = generateLocalGasKey().address;
    const h0 = computeGateMessage(d1.gate, recipient, 1_000n, 0n);
    const h1 = computeGateMessage(d1.gate, recipient, 1_000n, 1n);
    expect(h0.length).toBe(32);
    expect(h0).not.toEqual(h1);

    // Ensure domain matches expected byte layout
    expect(h0).toEqual(
      sha256(
        new TextEncoder().encode(GATE_MESSAGE_DOMAIN),
        decodeBase58(d1.gate),
        decodeBase58(recipient),
        u64le(1_000n),
        u64le(0n),
      ),
    );
  });

  it('encodes shortvec, compiles legacy message, and signs validly with Ed25519', () => {
    expect(Array.from(encodeShortVec(0))).toEqual([0]);
    expect(Array.from(encodeShortVec(127))).toEqual([127]);
    expect(Array.from(encodeShortVec(128))).toEqual([0x80, 0x01]);
    expect(Array.from(encodeShortVec(16384))).toEqual([0x80, 0x80, 0x01]);

    const payer = generateLocalGasKey();
    const recipient = generateLocalGasKey().address;
    const blockhash = encodeBase58(new Uint8Array(32).fill(9));

    const reg = buildRegisterInstruction(payer.address, recipient, new Uint8Array(897).fill(1));
    expect(reg.programId).toBe(FALCON_GATE_PROGRAM);
    expect(reg.data.length).toBe(8 + 897);

    const cu = buildSetComputeUnitLimitInstruction(300_000);
    expect(cu.data.length).toBe(5);

    const txIx = buildTransferInstruction(recipient, SYSTEM_PROGRAM, 5000n, new Uint8Array(666).fill(2));
    expect(txIx.data.length).toBe(8 + 8 + 666);

    const msg = compileLegacyMessage(payer.address, blockhash, [cu, txIx]);
    // Header: 1 required signature, 0 readonly signed, 2 readonly unsigned (ComputeBudget + FalconGate)
    expect(msg[0]).toBe(1);
    expect(msg[1]).toBe(0);
    expect(msg[2]).toBe(2);

    const unsigned = serializeUnsignedLegacyTransaction(msg);
    expect(unsigned.length).toBe(1 + 64 + msg.length);

    const { wire, signature } = signLegacyTransaction(msg, payer);
    expect(wire.length).toBe(1 + 64 + msg.length);
    expect(isValidTxSignature(signature)).toBe(true);
    expect(ed25519.verify(wire.slice(1, 65), msg, payer.publicKey)).toBe(true);
    expect(shortAddr(payer.address, 4, 4)).toContain('…');
  });
});
