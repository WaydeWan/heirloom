// Building clean-up transactions: close empty token accounts (returning their rent deposit)
// and burn + close spam token accounts. Used by the mainnet simulation (server) and the
// devnet practice flow (browser). Every transaction is signed only by the wallet owner.

import { createBurnCheckedInstruction, createCloseAccountInstruction, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { PublicKey, TransactionMessage, VersionedTransaction, type TransactionInstruction } from "@solana/web3.js";

export interface CleanupItem {
  account: string;
  mint: string;
  program: "spl-token" | "token-2022";
  /** Raw token amount still in the account (0 for empty accounts). */
  amountRaw: string;
  decimals: number;
  lamports: number;
  action: "close" | "burn-and-close";
}

export function programIdOf(p: CleanupItem["program"]): PublicKey {
  return p === "token-2022" ? TOKEN_2022_PROGRAM_ID : TOKEN_PROGRAM_ID;
}

export function instructionsFor(owner: PublicKey, item: CleanupItem): TransactionInstruction[] {
  const programId = programIdOf(item.program);
  const account = new PublicKey(item.account);
  const out: TransactionInstruction[] = [];
  if (item.action === "burn-and-close" && BigInt(item.amountRaw) > BigInt(0)) {
    out.push(createBurnCheckedInstruction(account, new PublicKey(item.mint), owner, BigInt(item.amountRaw), item.decimals, [], programId));
  }
  // The rent deposit goes back to the owner's own wallet.
  out.push(createCloseAccountInstruction(account, owner, owner, [], programId));
  return out;
}

/** Items per transaction. Burn + close needs more room than a plain close. */
export function batchItems(items: CleanupItem[]): CleanupItem[][] {
  const batches: CleanupItem[][] = [];
  let cur: CleanupItem[] = [];
  let weight = 0;
  for (const it of items) {
    const w = it.action === "burn-and-close" ? 2 : 1;
    if (weight + w > 12) {
      batches.push(cur);
      cur = [];
      weight = 0;
    }
    cur.push(it);
    weight += w;
  }
  if (cur.length) batches.push(cur);
  return batches;
}

export function buildTransaction(owner: PublicKey, items: CleanupItem[], recentBlockhash: string): VersionedTransaction {
  const message = new TransactionMessage({
    payerKey: owner,
    recentBlockhash,
    instructions: items.flatMap((it) => instructionsFor(owner, it)),
  }).compileToV0Message();
  return new VersionedTransaction(message);
}

export function lamportsReturned(items: CleanupItem[]): number {
  return items.reduce((s, it) => s + it.lamports, 0);
}
