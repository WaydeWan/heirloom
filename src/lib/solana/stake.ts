import { U64_MAX } from "./constants";
import type { StakeInfo } from "../types";

export interface RawStake {
  type: string;
  staker: string;
  withdrawer: string;
  voter: string | null;
  activationEpoch: string | null;
  deactivationEpoch: string | null;
  lockupUnix: number;
  lockupEpoch: number;
  rentExemptReserve: string;
}

/**
 * Activation state of a stake account, from its delegation epochs and the current epoch.
 * This follows the usual rules but ignores the network-wide warm-up/cool-down rate limit,
 * which only matters when a very large share of all stake changes at once.
 */
export function stakeState(raw: RawStake, currentEpoch: number): StakeInfo["state"] {
  if (raw.type !== "delegated" || raw.activationEpoch === null) return "not-delegated";
  const act = BigInt(raw.activationEpoch);
  const deact = raw.deactivationEpoch === null ? BigInt(U64_MAX) : BigInt(raw.deactivationEpoch);
  const cur = BigInt(currentEpoch);
  if (deact === BigInt(U64_MAX)) {
    return act >= cur ? "activating" : "active";
  }
  if (act === deact) return "inactive"; // deactivated in the epoch it was activated
  return deact >= cur ? "deactivating" : "inactive";
}

export function lockedUntil(raw: RawStake, currentEpoch: number, nowUnix: number): string | null {
  const byTime = raw.lockupUnix > nowUnix ? new Date(raw.lockupUnix * 1000).toISOString() : null;
  const byEpoch = raw.lockupEpoch > currentEpoch ? `epoch ${raw.lockupEpoch}` : null;
  if (byTime && byEpoch) return `${byTime.slice(0, 10)} and ${byEpoch}`;
  return byTime ? byTime.slice(0, 10) : byEpoch;
}

/** Plain-language status line for a stake account. */
export function stakeStatusText(info: StakeInfo, epochEndsInHours: number | null): string {
  const when =
    epochEndsInHours === null ? "at the end of the current epoch (epochs last about 2 days)" : `when the current epoch ends, in about ${formatHours(epochEndsInHours)}`;
  switch (info.state) {
    case "active":
      return "Staked and earning rewards. To use this SOL, it must first be unstaked; it usually becomes available " + when + ".";
    case "activating":
      return "Being staked now; it usually starts earning rewards " + when + ".";
    case "deactivating":
      return "Unstaking is already under way. The SOL can usually be withdrawn " + when + ".";
    case "inactive":
      return info.lockedUntil
        ? `Not staked any more, but locked until ${info.lockedUntil}; it can be withdrawn after that.`
        : "Not staked any more. The SOL can be withdrawn now by whoever controls the withdraw key.";
    case "not-delegated":
      return info.lockedUntil
        ? `Never delegated to a validator, but locked until ${info.lockedUntil}; it can be withdrawn after that.`
        : "Set up for staking but never delegated to a validator. The SOL can be withdrawn now.";
  }
}

export function formatHours(h: number): string {
  if (h < 1) return "less than an hour";
  if (h < 36) return `${Math.round(h)} hours`;
  return `${(h / 24).toFixed(1)} days`;
}
