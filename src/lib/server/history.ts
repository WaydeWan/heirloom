import "server-only";
import { getParsedTransaction, getSignaturesSince, type ParsedTransaction, type SignatureInfo } from "./rpc";
import { limiter } from "./http";
import type { Change } from "../types";
import type { WalletTransfer } from "./coingecko";
import { noteStakeAccounts } from "./stakeOps";

// Rebuild what changed in a wallet after the date of death.
// A wallet whose owner has died is normally dormant, so this is usually a handful of transactions:
// spam airdrops, payments received, or (worryingly) transactions someone signed with the owner's key.
//
// Which transactions are needed:
// - Anything that moves tokens or SOL *out* of the wallet is signed by the wallet, and creating a new
//   token account for it names the wallet too, so both appear in the wallet address's own signature
//   list, as do incoming SOL transfers. These come from the Solana RPC.
// - Tokens sent *into an already existing* token account only name that token account. With the
//   CoinGecko Analyst plan they come from CoinGecko's wallet transfers endpoint; otherwise each
//   non-empty token account's own signature list is read from the RPC (slower).

const SYSTEM_PROGRAM = "11111111111111111111111111111111";

export interface HistoryInput {
  owner: string;
  /** Non-empty token accounts currently owned by the wallet (used only without CoinGecko transfers). */
  tokenAccounts: string[];
  cutoffUnix: number;
  /** Most transactions to download. Above this the rebuild is reported as incomplete. */
  txBudget: number;
  /** Stop starting new requests after this time (ms since epoch). */
  deadline: number;
  /** The slot the current balances were read at (the earliest of the reads): later transactions are not part of them. */
  snapshotSlot: number;
  /** The latest of the balance reads. A transaction between the two may be in some balances and not others. */
  maxSnapshotSlot?: number;
  /** True when some token accounts were left out of `tokenAccounts` (too many to read). */
  accountsTruncated?: boolean;
  /** CoinGecko wallet transfers for a time window, when the plan allows it. */
  transfers?: (fromIso: string, toIso: string) => Promise<{ items: WalletTransfer[]; complete: boolean }>;
}

export interface HistoryResult {
  solDeltaLamports: number;
  solChanges: Change[];
  tokenDeltaRaw: Map<string, bigint>;
  tokenChanges: Map<string, Array<{ at: string; signature: string; deltaRaw: bigint }>>;
  decimalsByMint: Map<string, number>;
  /** Transactions after the cutoff that the wallet's key signed (a lower bound when incomplete). */
  signedByOwner: Array<{ at: string; signature: string }>;
  /** True when only the most recent transactions were checked for use of the wallet's key. */
  signedCheckPartial: boolean;
  /**
   * Stake accounts that the wallet's transactions after the date touched (withdraw, split, merge, ...),
   * with their balance just before the first of those transactions. Used to value stake accounts that
   * were closed after the date (they no longer show up among today's stake accounts).
   */
  stakeTouched: Array<{ account: string; lamportsBefore: number; createdAfter: boolean; ownerAuthority: boolean }>;
  /** Number of transactions after the cutoff that were found. */
  totalTransactions: number;
  complete: boolean;
  /** Why it is incomplete, in plain words. */
  incompleteReason: "too-much-activity" | "time-limit" | "lookup-failed" | null;
  method: "rpc+coingecko-transfers" | "rpc";
}

export interface StakeHistory {
  /** The stake account did not exist yet at the end of the date (its first transaction came later). */
  createdAfter: boolean;
  /** Net lamport change from transactions after the date (withdrawals, splits, merges). Rewards are not transactions. */
  deltaLamports: number;
  complete: boolean;
}

/** Most stake accounts whose history is read; above this the stake rebuild is incomplete. */
export const MAX_STAKE_ACCOUNTS = 20;

/** What happened to each stake account after the date: was it created later, and what moved in or out. */
export async function rebuildStakeAccounts(accounts: string[], cutoffUnix: number, snapshotSlot: number, deadline: number): Promise<Map<string, StakeHistory>> {
  const out = new Map<string, StakeHistory>();
  const lim = limiter(3);
  await Promise.all(
    accounts.slice(0, MAX_STAKE_ACCOUNTS).map((acct) =>
      lim(async () => {
        if (Date.now() > deadline) return out.set(acct, { createdAfter: false, deltaLamports: 0, complete: false });
        try {
          const list = await getSignaturesSince(acct, cutoffUnix, 30);
          const sigs = list.items.filter((s) => s.slot <= snapshotSlot);
          let delta = 0;
          let complete = list.complete;
          for (const s of sigs) {
            if (Date.now() > deadline) {
              complete = false;
              break;
            }
            const tx = await getParsedTransaction(s.signature);
            if (!tx?.meta) {
              complete = false;
              continue;
            }
            const i = tx.transaction.message.accountKeys.findIndex((k) => k.pubkey === acct);
            if (i >= 0) delta += (tx.meta.postBalances[i] ?? 0) - (tx.meta.preBalances[i] ?? 0);
          }
          // "Created after the date" needs evidence: transactions after the date and none before. An account
          // with no transactions at all means the provider's history is missing, not that it is new.
          const noHistory = list.complete && !list.reachedOlder && list.items.length === 0;
          out.set(acct, {
            createdAfter: list.complete && !list.reachedOlder && list.items.length > 0,
            deltaLamports: delta,
            complete: complete && !noHistory,
          });
        } catch {
          out.set(acct, { createdAfter: false, deltaLamports: 0, complete: false });
        }
      }),
    ),
  );
  return out;
}

export async function rebuildSince(input: HistoryInput): Promise<HistoryResult> {
  const { owner, cutoffUnix, deadline, snapshotSlot } = input;
  const maxSlot = Math.max(snapshotSlot, input.maxSnapshotSlot ?? snapshotSlot);
  let complete = true;
  let incompleteReason: HistoryResult["incompleteReason"] = null;
  const fail = (why: NonNullable<HistoryResult["incompleteReason"]>) => {
    complete = false;
    if (!incompleteReason) incompleteReason = why;
  };
  if (input.accountsTruncated && !input.transfers) fail("too-much-activity");
  const timeLeft = () => Date.now() < deadline;

  // 1. Signature lists after the cutoff.
  const sigLimit = limiter(4);
  const listFor = (a: string) =>
    sigLimit(async (): Promise<{ items: SignatureInfo[]; complete: boolean }> => {
      if (!timeLeft()) {
        fail("time-limit");
        return { items: [], complete: false };
      }
      try {
        return await getSignaturesSince(a, cutoffUnix, input.txBudget + 1);
      } catch {
        fail("lookup-failed");
        return { items: [], complete: false };
      }
    });

  // CoinGecko transfers, in windows of at most 30 days, fetched alongside the wallet's own list.
  const transfersTask = (async (): Promise<WalletTransfer[] | null> => {
    if (!input.transfers) return null;
    const out: WalletTransfer[] = [];
    const windows: Array<[string, string]> = [];
    const endMs = Date.now();
    // Consecutive windows share their boundary minute; duplicates are removed below.
    for (let t = (cutoffUnix + 1) * 1000; t < endMs; t += 30 * 86400_000) {
      const to = Math.min(endMs, t + 30 * 86400_000);
      windows.push([new Date(t).toISOString().slice(0, 16), new Date(to).toISOString().slice(0, 16)]);
    }
    const wl = limiter(6);
    const results = await Promise.all(
      windows.map(([from, to]) =>
        wl(async () => {
          if (!timeLeft()) return { items: [], complete: false };
          try {
            return await input.transfers!(from, to);
          } catch {
            return null; // the endpoint refused or failed: fall back to the RPC lists
          }
        }),
      ),
    );
    if (results.some((r) => r === null)) return null;
    const keys = new Set<string>();
    for (const r of results) {
      if (!r!.complete) fail(timeLeft() ? "too-much-activity" : "time-limit");
      for (const t of r!.items) {
        // Windows share a boundary minute, so the same transfer can come back twice.
        const k = t.id ?? `${t.tx_hash}|${t.token_address}|${t.direction}|${t.amount_raw}|${t.from_address}|${t.to_address}`;
        if (keys.has(k)) continue;
        keys.add(k);
        // Only transfers after the end of the date of death, and not newer than the balances, count.
        if (Date.parse(t.block_timestamp) / 1000 <= cutoffUnix) continue;
        if (t.block_number !== undefined && t.block_number > snapshotSlot) {
          // Between the balance reads: some balances may include it and others not.
          if (t.block_number <= maxSlot) fail("lookup-failed");
          continue;
        }
        out.push(t);
      }
    }
    return out;
  })();

  const ownerList = await listFor(owner);
  let transfers = await transfersTask;
  const method: HistoryResult["method"] = transfers ? "rpc+coingecko-transfers" : "rpc";
  // CoinGecko's transfers failed, so the token accounts' own lists are needed, and not all were passed in.
  if (!transfers && input.accountsTruncated) fail("too-much-activity");
  const accountLists = transfers ? [] : await Promise.all(input.tokenAccounts.map(listFor));

  const sigs = new Map<string, number | null>();
  for (const l of [ownerList, ...accountLists]) {
    if (!l.complete) fail(timeLeft() ? "too-much-activity" : "time-limit");
    // Failed transactions are kept: they can still charge the wallet a fee. Transactions newer
    // than the balance snapshot are skipped: the balances read do not include them yet.
    for (const s of l.items) {
      if (s.slot <= snapshotSlot) sigs.set(s.signature, s.blockTime);
      else if (s.slot <= maxSlot) fail("lookup-failed"); // between the balance reads
    }
  }
  const transferTxs = new Set((transfers ?? []).filter((t) => t.token_address !== SYSTEM_PROGRAM).map((t) => t.tx_hash));
  const totalTransactions = new Set([...sigs.keys(), ...transferTxs]).size;

  // 2. Too much activity to rebuild exactly: download only the wallet's own recent transactions,
  //    to check whether its key signed anything, and report the rebuild as incomplete.
  let chosen: string[];
  let signedCheckPartial = false;
  if (sigs.size > input.txBudget || !complete) {
    if (sigs.size > input.txBudget) fail("too-much-activity");
    const recent = ownerList.items.filter((s) => s.slot <= snapshotSlot);
    chosen = recent.slice(0, Math.min(40, input.txBudget)).map((s) => s.signature);
    signedCheckPartial = recent.length > chosen.length || !ownerList.complete;
  } else {
    chosen = [...sigs.keys()];
  }

  const txLimit = limiter(4);
  const txs = await Promise.all(
    chosen.map((sig) =>
      txLimit(async () => {
        if (!timeLeft()) {
          fail("time-limit");
          return { sig, tx: null as ParsedTransaction | null };
        }
        try {
          return { sig, tx: await getParsedTransaction(sig) };
        } catch {
          fail("lookup-failed");
          return { sig, tx: null as ParsedTransaction | null };
        }
      }),
    ),
  );

  // 3. Sum the changes found in the downloaded transactions.
  let solDeltaLamports = 0;
  const solChanges: Change[] = [];
  const tokenDeltaRaw = new Map<string, bigint>();
  const tokenChanges = new Map<string, Array<{ at: string; signature: string; deltaRaw: bigint }>>();
  const decimalsByMint = new Map<string, number>();
  const signedByOwner: Array<{ at: string; signature: string }> = [];
  const stakeTouched = new Map<string, { order: number; lamportsBefore: number; createdAfter: boolean; ownerAuthority: boolean }>();
  const zero = BigInt(0);
  const addToken = (mint: string, at: string, signature: string, d: bigint) => {
    if (d === zero) return;
    tokenDeltaRaw.set(mint, (tokenDeltaRaw.get(mint) ?? zero) + d);
    const list = tokenChanges.get(mint) ?? [];
    list.push({ at, signature, deltaRaw: d });
    tokenChanges.set(mint, list);
  };
  const seen = new Set<string>();

  for (const { sig, tx } of txs) {
    if (!tx || !tx.meta) {
      // A listed transaction the RPC could not return: its changes are unknown.
      fail("lookup-failed");
      continue;
    }
    seen.add(sig);
    const at = tx.blockTime ? new Date(tx.blockTime * 1000).toISOString() : "";
    const keys = tx.transaction.message.accountKeys;
    noteStakeAccounts(tx, owner, stakeTouched);
    const ownerIdx = keys.findIndex((k) => k.pubkey === owner);
    if (ownerIdx >= 0) {
      const d = (tx.meta.postBalances[ownerIdx] ?? 0) - (tx.meta.preBalances[ownerIdx] ?? 0);
      if (d !== 0) {
        solDeltaLamports += d;
        solChanges.push({ at, signature: sig, delta: d / 1e9 });
      }
      if (keys[ownerIdx].signer) signedByOwner.push({ at, signature: sig });
    }
    const pre = new Map<number, { mint: string; raw: bigint; decimals: number }>();
    const post = new Map<number, { mint: string; raw: bigint; decimals: number }>();
    for (const b of tx.meta.preTokenBalances ?? []) {
      if (b.owner === owner) pre.set(b.accountIndex, { mint: b.mint, raw: BigInt(b.uiTokenAmount.amount), decimals: b.uiTokenAmount.decimals });
    }
    for (const b of tx.meta.postTokenBalances ?? []) {
      if (b.owner === owner) post.set(b.accountIndex, { mint: b.mint, raw: BigInt(b.uiTokenAmount.amount), decimals: b.uiTokenAmount.decimals });
    }
    const perMint = new Map<string, bigint>();
    for (const idx of new Set([...pre.keys(), ...post.keys()])) {
      const p = pre.get(idx);
      const q = post.get(idx);
      const ref = (q ?? p)!;
      decimalsByMint.set(ref.mint, ref.decimals);
      perMint.set(ref.mint, (perMint.get(ref.mint) ?? zero) + ((q?.raw ?? zero) - (p?.raw ?? zero)));
    }
    for (const [mint, d] of perMint) addToken(mint, at, sig, d);
  }

  // 4. Token transfers CoinGecko saw in transactions the wallet's own list did not include
  //    (tokens sent into token accounts that already existed).
  if (transfers && complete) {
    for (const t of transfers) {
      if (t.token_address === SYSTEM_PROGRAM || seen.has(t.tx_hash)) continue;
      const raw = BigInt(t.amount_raw);
      decimalsByMint.set(t.token_address, t.decimals);
      addToken(t.token_address, t.block_timestamp, t.tx_hash, t.direction === "in" ? raw : -raw);
    }
  }
  transfers = null;

  if (!complete) {
    // Partial sums would be misleading: callers fall back to today's quantities.
    solDeltaLamports = 0;
    tokenDeltaRaw.clear();
  }

  return {
    solDeltaLamports,
    solChanges: solChanges.sort((a, b) => a.at.localeCompare(b.at)),
    tokenDeltaRaw,
    tokenChanges,
    decimalsByMint,
    signedByOwner: signedByOwner.sort((a, b) => a.at.localeCompare(b.at)),
    signedCheckPartial,
    stakeTouched: [...stakeTouched].map(([account, v]) => ({ account, lamportsBefore: v.lamportsBefore, createdAfter: v.createdAfter, ownerAuthority: v.ownerAuthority })),
    totalTransactions,
    complete,
    incompleteReason,
    method,
  };
}
