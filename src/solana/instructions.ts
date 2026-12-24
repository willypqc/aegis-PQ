import type { Address } from '@solana/kit';
import { concatBytes, u32le, u64le } from '../crypto/encoding';
import {
  COMPUTE_BUDGET_PROGRAM,
  FALCON_GATE_PROGRAM,
  REGISTER_DISC,
  SYSTEM_PROGRAM,
  TRANSFER_DISC,
} from './constants';

export interface IxAccount {
  pubkey: Address;
  isSigner: boolean;
  isWritable: boolean;
}

export interface RawInstruction {
  programId: Address;
  keys: IxAccount[];
  data: Uint8Array;
}

export function buildRegisterInstruction(payer: Address, gate: Address, publicKey: Uint8Array): RawInstruction {
  return {
    programId: FALCON_GATE_PROGRAM,
    keys: [
      { pubkey: payer, isSigner: true, isWritable: true },
      { pubkey: gate, isSigner: false, isWritable: true },
      { pubkey: SYSTEM_PROGRAM, isSigner: false, isWritable: false },
    ],
    data: concatBytes(REGISTER_DISC, publicKey),
  };
}

export function buildSetComputeUnitLimitInstruction(units: number): RawInstruction {
  return {
    programId: COMPUTE_BUDGET_PROGRAM,
    keys: [],
    data: concatBytes(new Uint8Array([2]), u32le(units)),
  };
}

export function buildTransferInstruction(
  gate: Address,
  recipient: Address,
  amountLamports: bigint,
  signature666: Uint8Array,
): RawInstruction {
  return {
    programId: FALCON_GATE_PROGRAM,
    keys: [
      { pubkey: gate, isSigner: false, isWritable: true },
      { pubkey: recipient, isSigner: false, isWritable: true },
    ],
    data: concatBytes(TRANSFER_DISC, u64le(amountLamports), signature666),
  };
}
