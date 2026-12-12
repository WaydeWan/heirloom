import "server-only";
import { effectiveRpc, redact, rejectProviderKey } from "./env";
import { fetchJson, HttpError, limiter } from "./http";
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from "../solana/constants";

// Minimal JSON-RPC client for Solana. Runs on the server only, so an RPC key in the URL
// never reaches the browser.

interface RpcResponse<T> {
  jsonrpc: "2.0";
  id: number;
  result?: T;
  error?: { code: number; message: string };
}

let idCounter = 1;
const publicLimit = limiter(3);
const paidLimit = limiter(10);

/**
 * Spacing between request starts. The public mainnet RPC answers bursts with 429s (and the
 * retries then cost far more time than steady pacing), so requests to it are spaced out.
 */
function pacer(perSecond: number) {
  let next = 0;
  return async function wait() {
    const now = Date.now();
    const slot = Math.max(now, next);
    next = slot + 1000 / perSecond;
    if (slot > now) await new Promise((r) => setTimeout(r, slot - now));
  };
}
const publicPace = pacer(4);
const paidPace = pacer(9);

export class RpcError extends Error {
  constructor(
    public code: number,
    message: string,
  ) {
    super(message);
  }
}

const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";
let mainnetCheck: Promise<void> | null = null;

/**
 * Once per server instance, before the configured endpoint is used: check that it serves Solana
 * mainnet (a custom URL could point at another network), otherwise fall back to the public RPC.
 */
function checkMainnet(url: string): Promise<void> {
  mainnetCheck ??= (async () => {
    try {
      const res = await fetchJson<RpcResponse<string>>(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 0, method: "getGenesisHash", params: [] }),
        timeoutMs: 10000,
        retries: 1,
      });
      if (typeof res.result === "string" && res.result !== MAINNET_GENESIS) rejectProviderKey("not-mainnet");
    } catch (e) {
      if (e instanceof HttpError && (e.status === 401 || e.status === 403)) rejectProviderKey();
      // Otherwise it cannot be checked right now; the real calls report their own errors.
    }
  })();
  return mainnetCheck;
}

export async function rpc<T>(
  method: string,
  params: unknown[] | Record<string, unknown> = [],
  opts: { url?: string; timeoutMs?: number } = {},
): Promise<T> {
  if (!opts.url && effectiveRpc().label !== "public") await checkMainnet(effectiveRpc().url);
  const eff = effectiveRpc();
  const url = opts.url ?? eff.url;
  const paid = url === eff.url && eff.label !== "public";
  const limit = paid ? paidLimit : publicLimit;
  return limit(async () => {
    await (paid ? paidPace : publicPace)();
    const body = JSON.stringify({ jsonrpc: "2.0", id: idCounter++, method, params });
    const t0 = Date.now();
    let res: RpcResponse<T>;
    try {
      res = await fetchJson<RpcResponse<T>>(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
        timeoutMs: opts.timeoutMs ?? 30000,
        retries: 4,
      });
    } catch (e) {
      // A provider that rejects the key: switch this instance to the public RPC and retry once.
      if (paid && !opts.url && e instanceof HttpError && (e.status === 401 || e.status === 403)) {
        rejectProviderKey();
        return rpc<T>(method, params, opts);
      }
      throw e;
    }
    // Development aid: method name and timing only (never the URL, which can hold an API key).
    if (process.env.HEIRLOOM_DEBUG_RPC === "1") console.error(`[rpc] ${method} ${Date.now() - t0} ms`);
    if (res.error) throw new RpcError(res.error.code, redact(`${method}: ${res.error.message}`));
    return res.result as T;
  });
}

// ---------- typed wrappers ----------

export interface ParsedTokenAccount {
  pubkey: string;
  account: {
    lamports: number;
    owner: string; // token program
    data: {
      program: string;
      parsed: {
        type: string;
        info: {
          mint: string;
          owner: string;
          state: "initialized" | "frozen" | "uninitialized";
          isNative?: boolean;
          tokenAmount: { amount: string; decimals: number; uiAmount: number | null; uiAmountString: string };
          closeAuthority?: string;
          delegate?: string;
          extensions?: Array<{ extension: string; state?: Record<string, unknown> }>;
        };
      };
    };
  };
}

export async function getTokenAccounts(owner: string, programId: string): Promise<ParsedTokenAccount[]> {
  return (await getTokenAccountsAt(owner, programId)).value;
}

/** Token accounts plus the slot the RPC read them at. */
export async function getTokenAccountsAt(owner: string, programId: string): Promise<{ value: ParsedTokenAccount[]; slot: number }> {
  const res = await rpc<{ context: { slot: number }; value: ParsedTokenAccount[] }>("getTokenAccountsByOwner", [
    owner,
    { programId },
    { encoding: "jsonParsed", commitment: "confirmed" },
  ]);
  return { value: res.value, slot: res.context.slot };
}

export async function getBalanceLamports(address: string): Promise<number> {
  return (await getBalanceAt(address)).value;
}

/** SOL balance plus the slot the RPC read it at. */
export async function getBalanceAt(address: string): Promise<{ value: number; slot: number }> {
  const res = await rpc<{ context: { slot: number }; value: number }>("getBalance", [address, { commitment: "confirmed" }]);
  return { value: res.value, slot: res.context.slot };
}

export interface ParsedStakeAccount {
  pubkey: string;
  account: {
    lamports: number;
    data: {
      parsed: {
        type: "initialized" | "delegated" | "uninitialized" | "rewardsPool";
        info: {
          meta: {
            rentExemptReserve: string;
            authorized: { staker: string; withdrawer: string };
            lockup: { unixTimestamp: number; epoch: number; custodian: string };
          };
          stake?: {
            delegation: {
              voter: string;
              stake: string;
              activationEpoch: string;
              deactivationEpoch: string;
            };
            creditsObserved: number;
          };
        };
      };
    };
  };
}

/** Stake accounts where `authority` is the staker (offset 12) or the withdrawer (offset 44). */
export async function getStakeAccounts(authority: string): Promise<ParsedStakeAccount[]> {
  const query = (offset: number) =>
    rpc<ParsedStakeAccount[]>(
      "getProgramAccounts",
      [
        "Stake11111111111111111111111111111111111111",
        { encoding: "jsonParsed", commitment: "confirmed", filters: [{ memcmp: { offset, bytes: authority } }] },
      ],
      { timeoutMs: 45000 },
    );
  const [asStaker, asWithdrawer] = await Promise.all([query(12), query(44)]);
  const seen = new Map<string, ParsedStakeAccount>();
  for (const a of [...asStaker, ...asWithdrawer]) seen.set(a.pubkey, a);
  return [...seen.values()];
}

export interface EpochInfo {
  epoch: number;
  slotIndex: number;
  slotsInEpoch: number;
  absoluteSlot: number;
}

export async function getEpochInfo(): Promise<EpochInfo> {
  return rpc<EpochInfo>("getEpochInfo", [{ commitment: "confirmed" }]);
}

export async function getAverageSlotSeconds(): Promise<number | null> {
  try {
    const samples = await rpc<Array<{ numSlots: number; samplePeriodSecs: number }>>("getRecentPerformanceSamples", [20]);
    const slots = samples.reduce((s, x) => s + x.numSlots, 0);
    const secs = samples.reduce((s, x) => s + x.samplePeriodSecs, 0);
    return slots > 0 ? secs / slots : null;
  } catch {
    return null;
  }
}

export async function getMultipleAccountsBase64(addresses: string[]): Promise<Array<{ data: [string, string]; owner: string; lamports: number } | null>> {
  const out: Array<{ data: [string, string]; owner: string; lamports: number } | null> = [];
  for (let i = 0; i < addresses.length; i += 100) {
    const chunk = addresses.slice(i, i + 100);
    const res = await rpc<{ value: Array<{ data: [string, string]; owner: string; lamports: number } | null> }>("getMultipleAccounts", [
      chunk,
      { encoding: "base64", commitment: "confirmed" },
    ]);
    out.push(...res.value);
  }
  return out;
}

export interface ParsedMintInfo {
  decimals: number;
  supply: string;
  mintAuthority: string | null;
  freezeAuthority: string | null;
  extensions?: Array<{ extension: string; state?: Record<string, unknown> }>;
}

/** Mint accounts (jsonParsed). Returns null for accounts that are missing or not mints. */
export async function getMints(mints: string[]): Promise<Map<string, { program: string; info: ParsedMintInfo }>> {
  const out = new Map<string, { program: string; info: ParsedMintInfo }>();
  for (let i = 0; i < mints.length; i += 100) {
    const chunk = mints.slice(i, i + 100);
    const res = await rpc<{
      value: Array<{ owner: string; data: { program?: string; parsed?: { type: string; info: ParsedMintInfo } } } | null>;
    }>("getMultipleAccounts", [chunk, { encoding: "jsonParsed", commitment: "confirmed" }]);
    res.value.forEach((acct, j) => {
      const parsed = acct?.data?.parsed;
      if (parsed && parsed.type === "mint") out.set(chunk[j], { program: acct!.owner, info: parsed.info });
    });
  }
  return out;
}

export interface SignatureInfo {
  signature: string;
  slot: number;
  err: unknown;
  blockTime: number | null;
}

/**
 * Signatures for an address newer than `sinceUnix` (exclusive), newest first.
 * Stops paging once it reaches older transactions or `max` results.
 */
export async function getSignaturesSince(
  address: string,
  sinceUnix: number,
  max: number,
): Promise<{ items: SignatureInfo[]; complete: boolean; reachedOlder: boolean }> {
  const items: SignatureInfo[] = [];
  let before: string | undefined;
  const pageSize = Math.min(1000, Math.max(10, max));
  for (;;) {
    const page = await rpc<SignatureInfo[]>("getSignaturesForAddress", [
      address,
      { limit: pageSize, commitment: "confirmed", ...(before ? { before } : {}) },
    ]);
    for (const s of page) {
      if (s.blockTime !== null && s.blockTime <= sinceUnix) return { items, complete: true, reachedOlder: true };
      items.push(s);
      if (items.length >= max) return { items, complete: false, reachedOlder: false };
    }
    if (page.length < pageSize) return { items, complete: true, reachedOlder: false };
    before = page[page.length - 1].signature;
  }
}

export interface ParsedInstruction {
  program?: string;
  programId: string;
  parsed?: { type: string; info: Record<string, unknown> } | string;
}

export interface ParsedTransaction {
  slot?: number;
  blockTime: number | null;
  meta: {
    err: unknown;
    fee: number;
    preBalances: number[];
    postBalances: number[];
    preTokenBalances?: Array<{ accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string; decimals: number } }>;
    postTokenBalances?: Array<{ accountIndex: number; mint: string; owner?: string; uiTokenAmount: { amount: string; decimals: number } }>;
    innerInstructions?: Array<{ index: number; instructions: ParsedInstruction[] }>;
  } | null;
  transaction: {
    message: {
      accountKeys: Array<{ pubkey: string; signer: boolean; writable: boolean }>;
      instructions?: ParsedInstruction[];
    };
  };
}

/**
 * What kind of account an address is: a wallet (or an account the System program or another program
 * owns), a token's mint, a token account (with its owner wallet), a program, or nothing at all.
 */
export async function getAccountKind(
  address: string,
): Promise<{ kind: "none" | "wallet" | "mint" | "token-account" | "program"; owner?: string }> {
  const res = await rpc<{
    value: { owner: string; executable: boolean; data: { parsed?: { type?: string; info?: { owner?: string } } } | unknown } | null;
  }>("getAccountInfo", [address, { encoding: "jsonParsed" }]);
  const v = res.value;
  if (!v) return { kind: "none" };
  if (v.executable) return { kind: "program" };
  if (v.owner === TOKEN_PROGRAM || v.owner === TOKEN_2022_PROGRAM) {
    const parsed = (v.data as { parsed?: { type?: string; info?: { owner?: string } } })?.parsed;
    if (parsed?.type === "mint") return { kind: "mint" };
    if (parsed?.type === "account") return { kind: "token-account", owner: parsed.info?.owner };
  }
  return { kind: "wallet" };
}

/** Whether the address has ever appeared in a transaction. */
export async function hasAnyTransaction(address: string): Promise<boolean> {
  const res = await rpc<Array<{ signature: string }>>("getSignaturesForAddress", [address, { limit: 1 }]);
  return res.length > 0;
}

export async function getParsedTransaction(signature: string): Promise<ParsedTransaction | null> {
  return rpc<ParsedTransaction | null>("getTransaction", [
    signature,
    { encoding: "jsonParsed", commitment: "confirmed", maxSupportedTransactionVersion: 0 },
  ]);
}
