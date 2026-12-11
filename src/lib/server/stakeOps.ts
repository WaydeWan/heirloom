// Reading stake-account operations out of parsed transactions. Pure (no server-only import) so it can be tested.
import type { ParsedTransaction } from "./rpc";

const SYSTEM_PROGRAM = "11111111111111111111111111111111";
const STAKE_PROGRAM = "Stake11111111111111111111111111111111111111";

/**
 * Records the stake accounts a transaction works on (from its parsed stake and system instructions):
 * the balance before the earliest such transaction, whether it was created in one of them, and
 * whether the wallet was the authority. Exported for tests.
 */
export function noteStakeAccounts(
  tx: ParsedTransaction,
  owner: string,
  into: Map<string, { order: number; lamportsBefore: number; createdAfter: boolean; ownerAuthority: boolean }>,
) {
  if (!tx.meta) return;
  const keys = tx.transaction.message.accountKeys;
  const order = tx.slot ?? tx.blockTime ?? 0;
  const ixs = [...(tx.transaction.message.instructions ?? []), ...(tx.meta.innerInstructions ?? []).flatMap((g) => g.instructions)];
  const touch = (acct: unknown, authority: unknown, created = false) => {
    if (typeof acct !== "string") return;
    const i = keys.findIndex((k) => k.pubkey === acct);
    const before = i >= 0 ? (tx.meta!.preBalances[i] ?? 0) : 0;
    const cur = into.get(acct);
    const isOwner = authority === owner;
    if (!cur) into.set(acct, { order, lamportsBefore: before, createdAfter: created, ownerAuthority: isOwner });
    else {
      if (order < cur.order) {
        cur.order = order;
        cur.lamportsBefore = before;
      }
      cur.createdAfter ||= created;
      cur.ownerAuthority ||= isOwner;
    }
  };
  for (const ix of ixs) {
    if (!ix.parsed || typeof ix.parsed !== "object") continue;
    const { type, info } = ix.parsed;
    if (ix.programId === SYSTEM_PROGRAM && (type === "createAccount" || type === "createAccountWithSeed") && info.owner === STAKE_PROGRAM) {
      touch(info.newAccount, info.source, true);
    } else if (ix.programId === STAKE_PROGRAM) {
      if (type === "withdraw") touch(info.stakeAccount, info.withdrawAuthority);
      else if (type === "merge") {
        touch(info.source, info.stakeAuthority);
        touch(info.destination, info.stakeAuthority);
      } else if (type === "split") {
        touch(info.stakeAccount, info.stakeAuthority);
        touch(info.newSplitAccount, info.stakeAuthority);
      } else if (typeof info.stakeAccount === "string") touch(info.stakeAccount, info.stakeAuthority ?? info.withdrawAuthority ?? info.authority);
    }
  }
}
