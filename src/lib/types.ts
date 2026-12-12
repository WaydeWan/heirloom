// Shared types for the scan pipeline (server) and the UI (client).
// Keep this file free of runtime imports so both sides can use it.

export type Group = "value" | "hard" | "spam";

export type HoldingKind =
  | "sol" // native SOL in the wallet itself
  | "stake" // a native stake account
  | "lst" // a liquid staking token (jitoSOL, mSOL, ...)
  | "token" // any other fungible SPL / Token-2022 token
  | "nft"; // a non-fungible token (incl. compressed, when DAS is available)

/** Where a price came from. Shown in the report next to every value. */
export type PriceSource =
  | "coingecko-coin-chart" // /coins/{id}/market_chart/range
  | "coingecko-simple-price" // /simple/price
  | "coingecko-onchain-token" // /onchain/networks/solana/tokens/multi (price_usd)
  | "coingecko-wallet-balances" // /onchain/wallets/{address}/balances
  | "coingecko-onchain-ohlcv" // /onchain/networks/solana/tokens/{mint}/ohlcv/day
  | "coingecko-onchain-ohlcv-hour" // /onchain/networks/solana/tokens/{mint}/ohlcv/hour
  | "coingecko-pool-ohlcv" // /onchain/networks/solana/pools/{pool}/ohlcv/day
  | "coingecko-pool-ohlcv-hour" // /onchain/networks/solana/pools/{pool}/ohlcv/hour
  | "coingecko-nft-floor" // /nfts/{id}
  | "coingecko-nft-chart" // /nfts/{id}/market_chart
  | "none";

export interface PricePoint {
  /** USD per unit (per token, per SOL, or NFT floor per item). Null when no price was found. */
  usd: number | null;
  source: PriceSource;
  /** ISO timestamp of the observation the price refers to. */
  at: string | null;
  /** Plain-language note, e.g. "no trading on that date". */
  note?: string;
}

export interface SaleEstimate {
  /** Rough USD a seller would receive for the whole holding, or null when it cannot be estimated. */
  usd: number | null;
  /** How the estimate was made, in plain language. */
  method: string;
  /** USD liquidity of the token across all its pools (CoinGecko on-chain). */
  reserveUsd: number | null;
  poolAddress?: string;
  poolName?: string;
}

export interface StakeInfo {
  voteAccount: string | null;
  state: "activating" | "active" | "deactivating" | "inactive" | "not-delegated";
  activationEpoch: number | null;
  deactivationEpoch: number | null;
  staker: string;
  withdrawer: string;
  /** True when the scanned wallet is the withdraw authority (can take the SOL out). */
  walletCanWithdraw: boolean;
  /** Lockup still in force, if any. */
  lockedUntil: string | null;
  rentExemptLamports: number;
}

export interface Change {
  /** ISO time of the transaction. */
  at: string;
  signature: string;
  /** Signed change in UI units (positive = received). */
  delta: number;
}

export interface RiskFlag {
  /** Stable machine code, used by tests and the measured number. */
  code:
    | "name-has-link"
    | "name-has-bait-words"
    | "impersonates-known-token"
    | "invisible-characters"
    | "lookalike-letters"
    | "copies-listed-name"
    | "shares-listed-symbol"
    | "duplicate-names"
    | "no-market"
    | "arrived-after-date"
    | "honeypot"
    | "low-gt-score"
    | "nsfw"
    | "frozen-account"
    | "has-delegate"
    | "mint-authority-active"
    | "freeze-authority-active"
    | "permanent-delegate"
    | "transfer-hook"
    | "unverified-nft-collection"
    | "description-has-bait"
    | "description-disguised"
    | "same-batch-as-bait"
    | "thin-liquidity"
    | "no-recent-trades";
  /** Plain-language reason shown to the heir. */
  text: string;
  /** Strong flags alone put a holding in the "spam" group. */
  strength: "strong" | "weak";
}

export interface Holding {
  key: string;
  kind: HoldingKind;
  name: string;
  symbol: string;
  mint: string | null;
  program: "spl-token" | "token-2022" | "native" | "stake" | "compressed" | null;
  /** Token accounts or stake accounts that hold this asset. */
  accounts: string[];
  decimals: number;
  /** Quantity today, in UI units. */
  quantity: number;
  /** Quantity at the end of the date of death, rebuilt from history. Null when it could not be rebuilt. */
  quantityAtDate: number | null;
  /** How quantityAtDate was obtained. */
  quantityAtDateMethod: string;
  priceNow: PricePoint;
  priceAtDate: PricePoint;
  valueNow: number | null;
  valueAtDate: number | null;
  sale: SaleEstimate | null;
  group: Group;
  /** Plain-language reasons for the group. First one is the headline. */
  reasons: string[];
  flags: RiskFlag[];
  changes: Change[];
  /** True when the change list may be incomplete (too much activity). */
  changesIncomplete: boolean;
  stake?: StakeInfo;
  image?: string | null;
  coingeckoId?: string | null;
  /** GeckoTerminal / CoinGecko metadata used for the decision, kept for the report. */
  market?: {
    gtScore?: number | null;
    gtVerified?: boolean | null;
    holders?: number | null;
    lastTradeAt?: string | null;
    mintAuthority?: string | null;
    freezeAuthority?: string | null;
    isHoneypot?: string | null;
  };
  nft?: {
    collectionName?: string | null;
    collectionAddress?: string | null;
    collectionVerified?: boolean;
    compressed?: boolean;
    coingeckoNftId?: string | null;
  };
  /** True when the token account is frozen by the issuer. */
  frozen?: boolean;
}

export interface EmptyAccount {
  address: string;
  mint: string;
  program: "spl-token" | "token-2022";
  lamports: number;
  /** Whether the wallet itself can close it (it is the owner / close authority and the account is not frozen). */
  closable: boolean;
  why?: string;
}

export interface ScanSource {
  name: string;
  url: string;
  used: boolean;
  note?: string;
}

export interface ScanResult {
  address: string;
  /** The `.sol` name the user typed, when they typed one. */
  inputName?: string | null;
  dateOfDeath: string; // YYYY-MM-DD
  /** Where the person died (IANA time zone name): the date is valued at the end of that day there. */
  timeZone: string;
  /** End of the date of death in that time zone (an ISO instant), used for the price lookups and the rebuild. */
  dateCutoff: string;
  generatedAt: string;
  holdings: Holding[];
  emptyAccounts: EmptyAccount[];
  totals: {
    valueNow: number;
    valueAtDate: number;
    byGroup: Record<Group, { now: number; atDate: number; count: number }>;
    reclaimableRentSol: number;
    unpricedCount: number;
    /** Items held on the date (or of unknown quantity then) with no price for that day: left out of valueAtDate. */
    unpricedAtDateCount: number;
  };
  epoch: { current: number; endsInHours: number | null } | null;
  /** Steps that ran with reduced data (e.g. an endpoint refused), stated plainly in the report. */
  caveats: string[];
  sources: ScanSource[];
  /** Was the wallet active (signed anything itself) after the date of death? */
  ownerActivityAfterDate: { signedByOwner: number; total: number; incomplete: boolean } | null;
  /** The address is a program-derived address (a DAO treasury, a vault): no personal key can sign for it. */
  programControlled: boolean;
  /** Some price lookups failed (not "no market"): the result should not be cached and a retry is suggested. */
  pricesIncomplete: boolean;
  /** How the holdings on the date were obtained, and whether that worked fully. */
  rebuild: { complete: boolean; method: "rpc+coingecko-transfers" | "rpc"; reason: "too-much-activity" | "time-limit" | "lookup-failed" | null };
}

export type ScanEvent =
  | { type: "progress"; step: string; detail?: string }
  | { type: "result"; result: ScanResult }
  | { type: "error"; message: string; /** What the visitor should correct; absent when the lookup itself failed. */ check?: "address" | "date" };
