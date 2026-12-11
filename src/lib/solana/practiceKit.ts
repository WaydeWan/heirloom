// Devnet practice kit: creates a few junk tokens and empty token accounts in the connected
// devnet wallet so the clean-up can be tried safely. Every account is created from the wallet's
// own address with a seed (createAccountWithSeed), so no new keypair is ever generated, and the
// wallet is the only signer.

import {
  createAssociatedTokenAccountIdempotentInstruction,
  createInitializeMetadataPointerInstruction,
  createInitializeMint2Instruction,
  createMintToCheckedInstruction,
  ExtensionType,
  getAssociatedTokenAddressSync,
  getMintLen,
  LENGTH_SIZE,
  MINT_SIZE,
  TOKEN_2022_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  TYPE_SIZE,
} from "@solana/spl-token";
import { createInitializeInstruction, pack, type TokenMetadata } from "@solana/spl-token-metadata";
import { PublicKey, SystemProgram, TransactionMessage, VersionedTransaction, type Connection, type TransactionInstruction } from "@solana/web3.js";

interface JunkSpec {
  name: string;
  symbol: string;
  amount: bigint;
  decimals: number;
}

// Junk modelled on real spam: a "claim" link (on the reserved .example domain, so it can never be a
// real site) and a fake copy of USDC.
const JUNK: JunkSpec[] = [
  { name: "Claim 500 SOL at https://sol-gift.example", symbol: "CLAIM", amount: BigInt(5_000) * BigInt(1_000_000), decimals: 6 },
  { name: "USD Coin", symbol: "USDC", amount: BigInt(1_000) * BigInt(1_000_000), decimals: 6 },
];

async function junkInstructions(conn: Connection, owner: PublicKey, spec: JunkSpec, seed: string): Promise<TransactionInstruction[]> {
  const mint = await PublicKey.createWithSeed(owner, seed, TOKEN_2022_PROGRAM_ID);
  const metadata: TokenMetadata = { mint, name: spec.name, symbol: spec.symbol, uri: "", additionalMetadata: [], updateAuthority: owner };
  const mintLen = getMintLen([ExtensionType.MetadataPointer]);
  const metadataLen = TYPE_SIZE + LENGTH_SIZE + pack(metadata).length;
  const lamports = await conn.getMinimumBalanceForRentExemption(mintLen + metadataLen);
  const ata = getAssociatedTokenAddressSync(mint, owner, false, TOKEN_2022_PROGRAM_ID);
  return [
    SystemProgram.createAccountWithSeed({ fromPubkey: owner, newAccountPubkey: mint, basePubkey: owner, seed, lamports, space: mintLen, programId: TOKEN_2022_PROGRAM_ID }),
    createInitializeMetadataPointerInstruction(mint, owner, mint, TOKEN_2022_PROGRAM_ID),
    createInitializeMint2Instruction(mint, spec.decimals, owner, null, TOKEN_2022_PROGRAM_ID),
    createInitializeInstruction({
      programId: TOKEN_2022_PROGRAM_ID,
      metadata: mint,
      updateAuthority: owner,
      mint,
      mintAuthority: owner,
      name: spec.name,
      symbol: spec.symbol,
      uri: "",
    }),
    createAssociatedTokenAccountIdempotentInstruction(owner, ata, owner, mint, TOKEN_2022_PROGRAM_ID),
    createMintToCheckedInstruction(mint, ata, owner, spec.amount, spec.decimals, [], TOKEN_2022_PROGRAM_ID),
  ];
}

async function emptyAccountInstructions(conn: Connection, owner: PublicKey, seed: string): Promise<TransactionInstruction[]> {
  const mint = await PublicKey.createWithSeed(owner, seed, TOKEN_PROGRAM_ID);
  const lamports = await conn.getMinimumBalanceForRentExemption(MINT_SIZE);
  const ata = getAssociatedTokenAddressSync(mint, owner, false, TOKEN_PROGRAM_ID);
  return [
    SystemProgram.createAccountWithSeed({ fromPubkey: owner, newAccountPubkey: mint, basePubkey: owner, seed, lamports, space: MINT_SIZE, programId: TOKEN_PROGRAM_ID }),
    createInitializeMint2Instruction(mint, 0, owner, null, TOKEN_PROGRAM_ID),
    createAssociatedTokenAccountIdempotentInstruction(owner, ata, owner, mint, TOKEN_PROGRAM_ID),
  ];
}

/** Instructions for two transactions: two junk tokens, then three empty token accounts. */
export async function buildPracticeKit(conn: Connection, owner: PublicKey): Promise<TransactionInstruction[][]> {
  const tag = Date.now().toString(36); // keeps seeds unique per run (seeds are at most 32 characters)
  const junk1 = await junkInstructions(conn, owner, JUNK[0], `hl-j1-${tag}`);
  const junk2 = await junkInstructions(conn, owner, JUNK[1], `hl-j2-${tag}`);
  const empties = [
    ...(await emptyAccountInstructions(conn, owner, `hl-e1-${tag}`)),
    ...(await emptyAccountInstructions(conn, owner, `hl-e2-${tag}`)),
    ...(await emptyAccountInstructions(conn, owner, `hl-e3-${tag}`)),
  ];
  return [[...junk1, ...junk2], empties];
}

export function toTransaction(owner: PublicKey, instructions: TransactionInstruction[], recentBlockhash: string): VersionedTransaction {
  return new VersionedTransaction(new TransactionMessage({ payerKey: owner, recentBlockhash, instructions }).compileToV0Message());
}
