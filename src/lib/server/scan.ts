import "server-only";
import { PublicKey } from "@solana/web3.js";
import { classify, collectibleTextFlags, poolImpactSaleUsd, reserveSaleUsd, nameFlags } from "../classify";
import { checkDateOfDeath, endsAtMidnightUtc, isoDay, longDate } from "../dates";
import { lastClosedCandleStart, pickAtOrBefore, reconcileDatePrice } from "../pricing";
import { price as fmtPrice } from "../format";
import { LAMPORTS_PER_SOL, LST_MINTS, METADATA_PROGRAM, SOL_COINGECKO_ID, TOKEN_2022_PROGRAM, TOKEN_PROGRAM, WSOL_MINT } from "../solana/constants";
import { base64ToBytes, parseMetadata, type ParsedMetadata } from "../solana/metaplex";
import { lockedUntil, stakeState, type RawStake } from "../solana/stake";
import type { Change, EmptyAccount, Group, Holding, PricePoint, ScanEvent, ScanResult, ScanSource } from "../types";
import { buildIndex, checkLookalike, foldName, type LookalikeIndex } from "../lookalike";
import {
  cgMode,
  CgError,
  coinChartRange,
  coinsListSolana,
  nftCollection,
  nftFloorHistory,
  nftListSolana,
  onchainTokens,
  poolOhlcvDay,
  poolOhlcvHour,
  refusedFamilies,
  simplePrice,
  tokenInfo,
  tokenOhlcvDay,
  tokenOhlcvHour,
  walletBalances,
  walletTransfers,
  type OnchainToken,
  type TokenInfo,
  type WalletBalance,
} from "./coingecko";
import { dasAvailable, getAssetsByOwner, type DasAsset } from "./das";
import { effectiveRpc, serverConfig } from "./env";
import { MAX_STAKE_ACCOUNTS, rebuildSince, rebuildStakeAccounts } from "./history";
import { DeadlineError, limiter } from "./http";
import {
  getAccountKind,
  getAverageSlotSeconds,
  getBalanceAt,
  getEpochInfo,
  getMints,
  getMultipleAccountsBase64,
  getStakeAccounts,
  getTokenAccountsAt,
  hasAnyTransaction,
  type ParsedMintInfo,
  type ParsedTokenAccount,
} from "./rpc";

export interface ScanInput {
  address: string;
  inputName?: string | null;
  dateOfDeath: string;
  /** Where the person died (IANA name); the date is valued at the end of that day there. Default UTC. */
  timeZone?: string;
}

const MAX_TOKEN_MINTS = 250;

interface FungibleAgg {
  mint: string;
  program: "spl-token" | "token-2022";
  accounts: string[];
  raw: bigint;
  decimals: number;
  frozen: boolean;
  /** Some, but not all, of the accounts holding it are frozen. */
  partlyFrozen?: boolean;
  frozenAccounts?: number;
  hasDelegate: boolean;
  isNft: boolean;
}

function toUi(raw: bigint, decimals: number): number {
  if (decimals === 0) return Number(raw);
  const s = raw.toString().padStart(decimals + 1, "0");
  return Number(`${s.slice(0, -decimals)}.${s.slice(-decimals)}`);
}

function metadataPda(mint: string): string {
  const [pda] = PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), new PublicKey(METADATA_PROGRAM).toBuffer(), new PublicKey(mint).toBuffer()],
    new PublicKey(METADATA_PROGRAM),
  );
  return pda.toBase58();
}

function short(a: string): string {
  return `${a.slice(0, 4)}…${a.slice(-4)}`;
}

/** Runs the whole scan, yielding progress events and finally the result. */
export async function* scanWallet(input: ScanInput): AsyncGenerator<ScanEvent> {
  const owner = input.address;
  const timeZone = input.timeZone || "UTC";
  const dc = checkDateOfDeath(input.dateOfDeath, new Date(), timeZone);
  if (!dc.ok || !dc.cutoffUnix) {
    yield { type: "error", check: "date", message: dc.error ?? "Invalid date." };
    return;
  }
  // People paste all sorts of addresses from explorers: say plainly when it is not a wallet.
  const accountKind = await getAccountKind(owner).catch(() => null);
  if (accountKind?.kind === "mint") {
    yield {
      type: "error",
      check: "address",
      message: "That is the address of a token (its mint), not of a wallet. Paste the wallet's own address: in a wallet app it is shown under \"Receive\".",
    };
    return;
  }
  if (accountKind?.kind === "token-account") {
    yield {
      type: "error",
      check: "address",
      message: `That is a token account, which belongs to the wallet ${accountKind.owner ?? "that owns it"}. Look up that wallet's address instead.`,
    };
    return;
  }
  if (accountKind?.kind === "program") {
    yield { type: "error", check: "address", message: "That is the address of a program (an app on Solana), not of a wallet." };
    return;
  }
  const cutoffUnix = dc.cutoffUnix;
  const startedAt = Date.now();
  const nowUnix = Math.floor(startedAt / 1000);
  const caveats: string[] = [];
  const dodLabel = longDate(input.dateOfDeath);

  // ---------------------------------------------------------------- 1. On-chain inventory
  yield { type: "progress", step: "Reading the wallet on the Solana blockchain", detail: "SOL balance, tokens, staked SOL" };
  const [balanceRead, splRead, t22Read, stakeRes, epochInfo, slotSecs] = await Promise.all([
    getBalanceAt(owner),
    getTokenAccountsAt(owner, TOKEN_PROGRAM),
    getTokenAccountsAt(owner, TOKEN_2022_PROGRAM).catch(() => {
      caveats.push("Token-2022 accounts could not be read, so some newer tokens may be missing.");
      return { value: [] as ParsedTokenAccount[], slot: Number.MAX_SAFE_INTEGER };
    }),
    getStakeAccounts(owner).then(
      (v) => ({ ok: true as const, v }),
      () => ({ ok: false as const, v: [] }),
    ),
    getEpochInfo().catch(() => null),
    getAverageSlotSeconds(),
  ]);
  if (!stakeRes.ok) caveats.push("Staked SOL could not be checked because the Solana data provider refused the request. Try again later.");
  const lamports = balanceRead.value;
  const splAccounts = splRead.value;
  const t22Accounts = t22Read.value;
  // History stops at the earliest of these reads, so a transfer that lands in between is not
  // subtracted from balances that do not include it yet.
  const snapshotSlot = Math.min(balanceRead.slot, splRead.slot, t22Read.slot);

  const epoch = epochInfo
    ? {
        current: epochInfo.epoch,
        endsInHours: slotSecs ? ((epochInfo.slotsInEpoch - epochInfo.slotIndex) * slotSecs) / 3600 : null,
      }
    : null;

  // Group token accounts by mint; separate empty accounts (rent can be reclaimed).
  const emptyAccounts: EmptyAccount[] = [];
  const byMint = new Map<string, FungibleAgg>();
  const allTokenAccounts: string[] = [];
  for (const [list, program] of [
    [splAccounts, "spl-token"],
    [t22Accounts, "token-2022"],
  ] as const) {
    for (const acc of list) {
      const info = acc.account.data.parsed.info;
      allTokenAccounts.push(acc.pubkey);
      const raw = BigInt(info.tokenAmount.amount);
      const frozen = info.state === "frozen";
      if (raw === BigInt(0)) {
        const closeAuth = info.closeAuthority ?? owner;
        const withheld = (info.extensions ?? []).find((e) => e.extension === "transferFeeAmount");
        const withheldAmount = withheld?.state && Number((withheld.state as { withheldAmount?: number }).withheldAmount ?? 0);
        let why: string | undefined;
        if (frozen) why = "The token's issuer froze this account, so it cannot be closed.";
        else if (closeAuth !== owner) why = "Another address controls closing this account.";
        else if (withheldAmount) why = "This token keeps fees inside the account; they must be collected before it can be closed.";
        emptyAccounts.push({ address: acc.pubkey, mint: info.mint, program, lamports: acc.account.lamports, closable: !why, why });
        continue;
      }
      const agg = byMint.get(info.mint) ?? {
        mint: info.mint,
        program,
        accounts: [],
        raw: BigInt(0),
        decimals: info.tokenAmount.decimals,
        frozen: false,
        hasDelegate: false,
        isNft: false,
      };
      agg.accounts.push(acc.pubkey);
      agg.raw += raw;
      agg.frozenAccounts = (agg.frozenAccounts ?? 0) + (frozen ? 1 : 0);
      agg.hasDelegate ||= Boolean(info.delegate);
      byMint.set(info.mint, agg);
    }
  }
  for (const agg of byMint.values()) {
    agg.frozen = (agg.frozenAccounts ?? 0) === agg.accounts.length;
    agg.partlyFrozen = (agg.frozenAccounts ?? 0) > 0 && !agg.frozen;
  }
  let fungibles = [...byMint.values()];
  if (fungibles.length > MAX_TOKEN_MINTS) {
    caveats.push(`This wallet holds ${fungibles.length} different tokens. Heirloom checked the first ${MAX_TOKEN_MINTS}; the rest are not in this report.`);
    fungibles = fungibles.slice(0, MAX_TOKEN_MINTS);
  }

  // Mint accounts (supply, authorities, Token-2022 extensions) and Metaplex metadata (names).
  yield { type: "progress", step: "Reading token names and collectibles", detail: `${fungibles.length} tokens` };
  const mintList = fungibles.map((f) => f.mint);
  const [mintInfo, metaAccounts] = await Promise.all([
    getMints(mintList).catch(() => new Map<string, { program: string; info: ParsedMintInfo }>()),
    getMultipleAccountsBase64(mintList.map(metadataPda)).catch(() => mintList.map(() => null)),
  ]);
  const metadata = new Map<string, ParsedMetadata>();
  metaAccounts.forEach((a, i) => {
    if (!a) return;
    const m = parseMetadata(base64ToBytes(a.data[0]));
    if (m) metadata.set(mintList[i], m);
  });
  const t22Meta = new Map<string, { name: string; symbol: string }>();
  for (const f of fungibles) {
    const mi = mintInfo.get(f.mint)?.info;
    const ext = mi?.extensions?.find((e) => e.extension === "tokenMetadata");
    if (ext?.state) t22Meta.set(f.mint, { name: String(ext.state.name ?? ""), symbol: String(ext.state.symbol ?? "") });
    const supply = mi ? BigInt(mi.supply) : null;
    const md = metadata.get(f.mint);
    const nftStandard = md?.tokenStandard === 0 || md?.tokenStandard === 3 || md?.tokenStandard === 4;
    f.isNft = f.decimals === 0 && f.raw === BigInt(1) && (supply === BigInt(1) || nftStandard);
  }

  // Compressed NFTs and Core assets via DAS, when a provider is configured.
  let dasAssets: DasAsset[] = [];
  if (dasAvailable()) {
    try {
      const r = await getAssetsByOwner(owner);
      dasAssets = r.items.filter((a) => !a.burnt && (a.compression?.compressed || a.interface === "MplCoreAsset"));
      if (!r.complete) caveats.push("This wallet holds a very large number of collectibles; only the first 5,000 were checked.");
    } catch {
      caveats.push("Compressed collectibles could not be checked this time.");
    }
  } else {
    caveats.push(
      serverConfig().heliusKey
        ? "Compressed collectibles (a cheap kind of NFT, often used for spam) were not checked: the configured data provider rejected its key."
        : "Compressed collectibles (a cheap kind of NFT, often used for spam) were not checked, because no DAS data provider is configured.",
    );
  }

  // An address that holds nothing and never took part in a transaction was most likely mistyped.
  if (lamports === 0 && splAccounts.length === 0 && t22Accounts.length === 0 && stakeRes.v.length === 0 && dasAssets.length === 0) {
    const used = await hasAnyTransaction(owner).catch(() => true);
    if (!used) {
      yield {
        type: "error",
        check: "address",
        message:
          "Nothing has ever happened at this address on Solana: it holds nothing and has never been part of a transaction. Check that the whole address was copied correctly.",
      };
      return;
    }
  }

  // ---------------------------------------------------------------- 2. History after the date
  yield { type: "progress", step: `Checking what changed after ${dodLabel}`, detail: "Rebuilding balances from the transaction history" };
  const paid = effectiveRpc().label !== "public";
  // The rebuild runs on the Solana RPC while the CoinGecko steps below run; it is awaited before
  // the holdings are assembled.
  const accountCap = paid ? 300 : 60;
  // Without CoinGecko's transfers, each token account's own history is read: empty accounts too, since
  // tokens can arrive in one after the date and leave again.
  const allFungibleAccounts = [...fungibles.flatMap((f) => f.accounts), ...emptyAccounts.map((e) => e.address)];
  const historyDeadline = startedAt + (paid ? 35_000 : 30_000); // keep the lookup inside a serverless time limit
  const historyPromise = rebuildSince({
    owner,
    tokenAccounts: allFungibleAccounts.slice(0, accountCap),
    accountsTruncated: allFungibleAccounts.length > accountCap,
    cutoffUnix,
    snapshotSlot,
    maxSnapshotSlot: Math.max(balanceRead.slot, splRead.slot, t22Read.slot === Number.MAX_SAFE_INTEGER ? splRead.slot : t22Read.slot),
    txBudget: paid ? 400 : 60,
    deadline: historyDeadline,
    transfers: cgMode() === "pro" ? (from, to) => walletTransfers(owner, from, to, 5) : undefined,
  });
  const stakeHistoryPromise = rebuildStakeAccounts(
    stakeRes.v.map((s) => s.pubkey),
    cutoffUnix,
    snapshotSlot,
    historyDeadline,
  );
  stakeHistoryPromise.catch(() => {});
  historyPromise.catch(() => {}); // awaited later; avoid an unhandled-rejection warning meanwhile

  // ---------------------------------------------------------------- 3. Prices today (CoinGecko)
  yield { type: "progress", step: "Getting today's prices from CoinGecko", detail: "Prices and how easy each token is to sell" };
  const fungibleMints = fungibles.filter((f) => !f.isNft).map((f) => f.mint);
  let onchain = new Map<string, OnchainToken>();
  const priceLookupFailed = new Set<string>();
  const listedPromise = getLookalikeIndex();
  const fetchOnchain = async (mints: string[]) => {
    if (mints.length === 0) return;
    try {
      const r = await onchainTokens(mints);
      for (const [k, v] of r.tokens) onchain.set(k, v);
      for (const m of r.failed) priceLookupFailed.add(m);
    } catch (e) {
      mints.forEach((m) => priceLookupFailed.add(m));
      if (!(e instanceof CgError) && !(e instanceof DeadlineError)) throw e;
    }
  };
  await fetchOnchain(fungibleMints);
  if (priceLookupFailed.size > 0) {
    caveats.push(
      `CoinGecko prices for ${priceLookupFailed.size} token${priceLookupFailed.size === 1 ? "" : "s"} could not be loaded this time, so some values are missing. Please run the lookup again in a minute.`,
    );
  }
  const lookIndex = await listedPromise;
  if (!lookIndex) caveats.push("CoinGecko's list of known tokens was not available, so copies of well-known token names could not be checked.");
  let walletBal: WalletBalance[] | null = null;
  if (cgMode() === "pro") {
    try {
      walletBal = await walletBalances(owner);
    } catch {
      walletBal = null;
    }
  }
  const walletBalByMint = new Map((walletBal ?? []).map((b) => [b.address, b]));
  const coinIds = new Set<string>([SOL_COINGECKO_ID]);
  for (const t of onchain.values()) if (t.coingecko_coin_id) coinIds.add(t.coingecko_coin_id);
  for (const b of walletBal ?? []) if (b.coingecko_coin_id) coinIds.add(b.coingecko_coin_id);
  // Coins known only from CoinGecko's full list (not in the on-chain response) need a quote too.
  for (const m of fungibleMints) {
    const id = lookIndex?.byMint.get(m)?.id;
    if (id) coinIds.add(id);
  }
  let simple: Awaited<ReturnType<typeof simplePrice>> = {};
  let simpleFailed = false;
  try {
    simple = await simplePrice([...coinIds]);
  } catch {
    simpleFailed = true;
    caveats.push("CoinGecko's main price feed did not answer; on-chain prices were used instead where possible.");
  }
  const solNow = simple[SOL_COINGECKO_ID]?.usd ?? Number(onchain.get(WSOL_MINT)?.price_usd ?? NaN);
  const solNowAt = simple[SOL_COINGECKO_ID]?.last_updated_at ? new Date(simple[SOL_COINGECKO_ID].last_updated_at! * 1000).toISOString() : new Date().toISOString();

  // ---------------------------------------------------------------- 4. Security checks for unknown tokens
  yield { type: "progress", step: "Checking for spam and scam tokens", detail: "CoinGecko token security data" };
  const infoTargets = fungibleMints
    .filter((m) => !LST_MINTS[m] && m !== WSOL_MINT)
    .filter((m) => {
      const t = onchain.get(m);
      return !t?.coingecko_coin_id; // listed coins are reviewed by CoinGecko already
    })
    .slice(0, cgMode() === "pro" ? 80 : 10);
  const infos = new Map<string, TokenInfo | null>();
  const infoLimit = limiter(cgMode() === "pro" ? 6 : 1);
  await Promise.all(
    infoTargets.map((m) =>
      infoLimit(async () => {
        try {
          infos.set(m, await tokenInfo(m));
        } catch {
          infos.set(m, null);
        }
      }),
    ),
  );
  if (fungibleMints.length - infoTargets.length > 0 && infoTargets.length < fungibleMints.filter((m) => !onchain.get(m)?.coingecko_coin_id).length) {
    caveats.push("Some unknown tokens were not security-checked because of the per-scan limit; they are judged on name and market data only.");
  }

  // NFT collections tracked by CoinGecko. CoinGecko's Solana NFT list has no collection addresses,
  // so verified collections are matched by the on-chain collection name.
  const nftCandidates = fungibles.filter((f) => f.isNft);
  const nftIdByName = new Map<string, { id: string; symbol: string } | null>(); // null = ambiguous name
  const collectionNames = new Map<string, string>(); // collection key -> on-chain name
  if (nftCandidates.length > 0 || dasAssets.length > 0) {
    try {
      for (const n of await nftListSolana()) {
        const k = foldName(n.name);
        if (k.length < 3) continue;
        nftIdByName.set(k, nftIdByName.has(k) ? null : { id: n.id, symbol: n.symbol ?? "" });
      }
    } catch {
      caveats.push("CoinGecko's NFT list was not available, so collectible prices are missing.");
    }
    const verifiedKeys = [...new Set(nftCandidates.map((f) => metadata.get(f.mint)?.collection).filter((c) => c?.verified).map((c) => c!.key))].slice(0, 100);
    if (verifiedKeys.length > 0) {
      try {
        const accts = await getMultipleAccountsBase64(verifiedKeys.map(metadataPda));
        accts.forEach((a, i) => {
          const m = a ? parseMetadata(base64ToBytes(a.data[0])) : null;
          if (m?.name) collectionNames.set(verifiedKeys[i], m.name);
        });
      } catch {
        /* names are optional */
      }
    }
    for (const a of dasAssets) {
      const g = a.grouping?.find((x) => x.group_key === "collection");
      if (g?.collection_metadata?.name) collectionNames.set(g.group_value, g.collection_metadata.name);
    }
  }
  // CoinGecko's Solana NFT list has no collection addresses, so a verified collection is matched by
  // its on-chain name; the match is used only when that name is unique in CoinGecko's list and the
  // symbols (when both exist) agree.
  const nftIdFor = (collectionKey: string | null, verified: boolean, itemSymbol = ""): string | null => {
    if (!collectionKey || !verified) return null;
    const name = collectionNames.get(collectionKey);
    const hit = name ? nftIdByName.get(foldName(name)) : null;
    if (!hit) return null;
    if (hit.symbol && itemSymbol && foldName(hit.symbol) !== foldName(itemSymbol)) return null;
    return hit.id;
  };

  // ---------------------------------------------------------------- 4b. History result
  const history = await historyPromise;
  const stakeHistory = await stakeHistoryPromise.catch(() => new Map<string, { createdAfter: boolean; deltaLamports: number; complete: boolean }>());
  // The stake accounts' own histories are part of the rebuild: a stake account funded after the date
  // must not be counted on the date (the SOL is already counted where it came from).
  const tooManyStake = stakeRes.v.length > MAX_STAKE_ACCOUNTS;
  const stakeIncomplete = tooManyStake || stakeRes.v.some((s) => !stakeHistory.get(s.pubkey)?.complete && !stakeHistory.get(s.pubkey)?.createdAfter);
  // Holdings on the date are known only when the whole history after it was rebuilt. Otherwise there is
  // no honest number for that date: Heirloom says so instead of applying old prices to today's quantities.
  const atDateKnown = history.complete && !stakeIncomplete;
  const rebuildReason = history.complete ? (stakeIncomplete ? (tooManyStake ? "too-much-activity" : "lookup-failed") : null) : history.incompleteReason;
  const unknownBecause =
    rebuildReason === "too-much-activity"
      ? "too much activity after the date to rebuild"
      : rebuildReason === "time-limit"
        ? "the history took too long to read"
        : "part of the history could not be read";
  if (!atDateKnown) {
    caveats.push(
      rebuildReason === "too-much-activity"
        ? `This wallet had a lot of activity after the date of death (${tooManyStake ? `${stakeRes.v.length} stake accounts` : `${history.totalTransactions}+ transactions`}), more than Heirloom rebuilds in one lookup, so what it held on that date is not known and no total is given for that date. Prices on that date are listed for each item.`
        : rebuildReason === "time-limit"
          ? "Reading this wallet's history took longer than one lookup allows, so what it held on the date of death is not known and no total is given for that date. Running the lookup again, or a faster Solana data provider, usually fixes this."
          : "Part of this wallet's history could not be read, so what it held on the date of death is not known and no total is given for that date. Try again in a minute.",
    );
  }
  // Mints that were held at the date of death but are gone now (sent out or account closed since).
  const goneMints: Array<{ mint: string; rawAtDate: bigint; decimals: number }> = [];
  for (const [mint, delta] of history.tokenDeltaRaw) {
    if (!byMint.has(mint) && delta < BigInt(0)) {
      goneMints.push({ mint, rawAtDate: -delta, decimals: history.decimalsByMint.get(mint) ?? 0 });
    }
  }
  await fetchOnchain(goneMints.map((g) => g.mint).filter((m) => !onchain.has(m)));
  for (const g of goneMints) {
    const id = onchain.get(g.mint)?.coingecko_coin_id;
    if (id && simple[id] === undefined && !simpleFailed) {
      try {
        Object.assign(simple, await simplePrice([id]));
      } catch {
        /* the on-chain price is used instead */
      }
    }
  }

  // ---------------------------------------------------------------- 5. Build holdings
  const holdings: Holding[] = [];
  const dayStartUnix = cutoffUnix + 1 - 86400;

  const solQtyNow = lamports / LAMPORTS_PER_SOL;
  const solAtDate = atDateKnown ? (lamports - history.solDeltaLamports) / LAMPORTS_PER_SOL : null;
  holdings.push(
    baseHolding({
      key: "sol",
      kind: "sol",
      name: "Solana",
      symbol: "SOL",
      mint: null,
      program: "native",
      accounts: [owner],
      decimals: 9,
      quantity: solQtyNow,
      quantityAtDate: solAtDate,
      quantityAtDateMethod: atDateKnown ? "Rebuilt from the wallet's transactions after the date" : `Unknown: ${unknownBecause}`,
      priceNow: { usd: Number.isFinite(solNow) ? solNow : null, source: "coingecko-simple-price", at: solNowAt },
      changes: history.solChanges,
      changesIncomplete: !atDateKnown,
      coingeckoId: SOL_COINGECKO_ID,
    }),
  );

  for (const s of stakeRes.v) {
    const p = s.account.data.parsed;
    const raw: RawStake = {
      type: p.type,
      staker: p.info.meta.authorized.staker,
      withdrawer: p.info.meta.authorized.withdrawer,
      voter: p.info.stake?.delegation.voter ?? null,
      activationEpoch: p.info.stake?.delegation.activationEpoch ?? null,
      deactivationEpoch: p.info.stake?.delegation.deactivationEpoch ?? null,
      lockupUnix: p.info.meta.lockup.unixTimestamp,
      lockupEpoch: p.info.meta.lockup.epoch,
      rentExemptReserve: p.info.meta.rentExemptReserve,
    };
    const qty = s.account.lamports / LAMPORTS_PER_SOL;
    // Stake accounts created after the date held nothing then (the SOL is counted where it came
    // from); otherwise reverse withdrawals, splits and merges after the date. Rewards are not
    // transactions, so they stay in.
    const sh = stakeHistory.get(s.pubkey);
    let qtyAtDate: number | null = qty;
    let qtyMethod = "Today's balance (includes staking rewards earned after the date)";
    if (!atDateKnown) {
      qtyAtDate = null;
      qtyMethod = `Unknown: ${unknownBecause}`;
    } else if (sh?.createdAfter) {
      qtyAtDate = 0;
      qtyMethod = "Created after the date";
    } else if (sh?.complete && sh.deltaLamports !== 0) {
      qtyAtDate = Math.max(0, (s.account.lamports - sh.deltaLamports) / LAMPORTS_PER_SOL);
      qtyMethod = "Today's balance with later withdrawals and transfers reversed (staking rewards since are included)";
    }
    holdings.push(
      baseHolding({
        key: `stake:${s.pubkey}`,
        kind: "stake",
        name: "Staked SOL",
        symbol: "SOL",
        mint: null,
        program: "stake",
        accounts: [s.pubkey],
        decimals: 9,
        quantity: qty,
        quantityAtDate: qtyAtDate,
        quantityAtDateMethod: qtyMethod,
        priceNow: { usd: Number.isFinite(solNow) ? solNow : null, source: "coingecko-simple-price", at: solNowAt },
        changes: [],
        changesIncomplete: false,
        coingeckoId: SOL_COINGECKO_ID,
        stake: {
          voteAccount: raw.voter,
          state: stakeState(raw, epoch?.current ?? 0),
          activationEpoch: raw.activationEpoch === null ? null : Number(raw.activationEpoch),
          deactivationEpoch: raw.deactivationEpoch === null || raw.deactivationEpoch === "18446744073709551615" ? null : Number(raw.deactivationEpoch),
          staker: raw.staker,
          withdrawer: raw.withdrawer,
          walletCanWithdraw: raw.withdrawer === owner,
          lockedUntil: lockedUntil(raw, epoch?.current ?? 0, nowUnix),
          rentExemptLamports: Number(raw.rentExemptReserve),
        },
      }),
    );
  }
  // Stake accounts the wallet closed (or merged away) after the date are not among today's accounts,
  // but held SOL on the date; the SOL they released is already reversed out of the wallet's balance.
  const closedStake = atDateKnown
    ? history.stakeTouched.filter((t) => !stakeRes.v.some((s) => s.pubkey === t.account) && !t.createdAfter && t.ownerAuthority && t.lamportsBefore > 0)
    : [];
  for (const t of closedStake) {
    holdings.push(
      baseHolding({
        key: `stake-closed:${t.account}`,
        kind: "stake",
        name: "Staked SOL (account closed since)",
        symbol: "SOL",
        mint: null,
        program: "stake",
        accounts: [t.account],
        decimals: 9,
        quantity: 0,
        quantityAtDate: t.lamportsBefore / LAMPORTS_PER_SOL,
        quantityAtDateMethod: "A stake account closed after the date: its balance just before the first transaction that changed it (staking rewards up to then included)",
        priceNow: { usd: Number.isFinite(solNow) ? solNow : null, source: "coingecko-simple-price", at: solNowAt },
        changes: [],
        changesIncomplete: false,
        coingeckoId: SOL_COINGECKO_ID,
      }),
    );
  }
  if (stakeRes.v.length > 0 || closedStake.length > 0) {
    caveats.push("Staked SOL on the date of death includes the staking rewards added since (rewards are not transactions, so they cannot be reversed); an adviser may treat those rewards separately.");
  }

  const fungibleHoldingFor = (mint: string, program: FungibleAgg["program"], accounts: string[], rawNow: bigint, decimals: number, extra: Partial<FungibleAgg>) => {
    const t = onchain.get(mint);
    const wb = walletBalByMint.get(mint);
    const md = metadata.get(mint);
    const t22 = t22Meta.get(mint);
    const name = (md?.name || t22?.name || t?.name || wb?.name || "").trim() || `Unknown token ${short(mint)}`;
    const symbol = (md?.symbol || t22?.symbol || t?.symbol || wb?.symbol || "").trim() || "?";
    const coinId = t?.coingecko_coin_id ?? wb?.coingecko_coin_id ?? lookIndex?.byMint.get(mint)?.id ?? null;
    const qtyNow = toUi(rawNow, decimals);
    const delta = history.tokenDeltaRaw.get(mint) ?? BigInt(0);
    const rawAtDate = rawNow - delta;
    const qtyAtDate = atDateKnown ? toUi(rawAtDate < BigInt(0) ? BigInt(0) : rawAtDate, decimals) : null;
    const changes: Change[] = (history.tokenChanges.get(mint) ?? [])
      .map((c) => ({ at: c.at, signature: c.signature, delta: toUi(c.deltaRaw < BigInt(0) ? -c.deltaRaw : c.deltaRaw, decimals) * (c.deltaRaw < BigInt(0) ? -1 : 1) }))
      .sort((a, b) => a.at.localeCompare(b.at));
    let priceNow: PricePoint = { usd: null, source: "none", at: null };
    if (mint === WSOL_MINT) priceNow = { usd: Number.isFinite(solNow) ? solNow : null, source: "coingecko-simple-price", at: solNowAt };
    else if (coinId && simple[coinId]?.usd !== undefined) {
      priceNow = {
        usd: simple[coinId].usd ?? null,
        source: "coingecko-simple-price",
        at: simple[coinId].last_updated_at ? new Date(simple[coinId].last_updated_at! * 1000).toISOString() : new Date().toISOString(),
      };
    } else if (t?.price_usd) priceNow = { usd: Number(t.price_usd), source: "coingecko-onchain-token", at: new Date().toISOString() };
    else if (wb?.price_usd) priceNow = { usd: Number(wb.price_usd), source: "coingecko-wallet-balances", at: new Date().toISOString() };
    const info = infos.get(mint) ?? null;
    const mi = mintInfo.get(mint)?.info;
    return baseHolding({
      key: `mint:${mint}`,
      kind: LST_MINTS[mint] ? "lst" : "token",
      name: mint === WSOL_MINT ? "Wrapped SOL" : name,
      symbol: mint === WSOL_MINT ? "wSOL" : symbol,
      mint,
      program,
      accounts,
      decimals,
      quantity: qtyNow,
      quantityAtDate: qtyAtDate,
      quantityAtDateMethod: atDateKnown
        ? delta === BigInt(0)
          ? "Unchanged since the date (no transfers found)"
          : "Rebuilt from the wallet's transactions after the date"
        : `Unknown: ${unknownBecause}`,
      priceNow,
      changes,
      changesIncomplete: !atDateKnown,
      coingeckoId: coinId,
      image: t?.image_url ?? info?.image_url ?? null,
      frozen: extra.frozen,
      _partlyFrozen: Boolean(extra.partlyFrozen),
      market: {
        gtScore: info?.gt_score ?? null,
        gtVerified: info?.gt_verified ?? null,
        holders: info?.holders?.count ?? null,
        lastTradeAt: t?.last_trade_timestamp ? new Date(Number(t.last_trade_timestamp) * 1000).toISOString() : null,
        mintAuthority: mi ? (mi.mintAuthority ? "yes" : "no") : (info?.mint_authority ?? null),
        freezeAuthority: mi ? (mi.freezeAuthority ? "yes" : "no") : (info?.freeze_authority ?? null),
        isHoneypot: info?.is_honeypot ?? null,
      },
      _hasDelegate: Boolean(extra.hasDelegate),
      _extensions: (mi?.extensions ?? []).map((e) => e.extension),
      _isNsfw: info?.is_nsfw ?? null,
      _onchain: t ?? null,
    });
  };

  for (const f of fungibles) {
    if (f.isNft) continue;
    holdings.push(fungibleHoldingFor(f.mint, f.program, f.accounts, f.raw, f.decimals, f));
  }
  const emptyMints = new Set(emptyAccounts.map((e) => e.mint));
  for (const g of goneMints) {
    const h = fungibleHoldingFor(g.mint, "spl-token", [], BigInt(0), g.decimals, {});
    h.quantityAtDate = atDateKnown ? toUi(g.rawAtDate, g.decimals) : null;
    h.quantityAtDateMethod = atDateKnown ? "No longer in the wallet: sent out or closed after the date" : `Unknown: ${unknownBecause}`;
    if (atDateKnown && history.method === "rpc" && !emptyMints.has(g.mint)) {
      // Its token account was closed, and without CoinGecko's wallet transfers the tokens that arrived
      // in it after the date are not known: only what left is.
      h.quantityAtDate = null;
      h.quantityAtDateMethod = "Unknown: its token account was closed after the date, and the tokens that arrived in it before that are not known";
    }
    if (g.decimals === 0 && g.rawAtDate === BigInt(1) && !h.coingeckoId) {
      // Most likely a collectible that left the wallet; its collection price is not looked up.
      h.kind = "nft";
      h.name = h.name.startsWith("Unknown token") ? `Collectible ${short(g.mint)}` : h.name;
      h.quantityAtDateMethod = "No longer in the wallet: this collectible was sent out after the date; its value on the date is not estimated";
    }
    holdings.push(h);
  }

  // NFTs held as SPL tokens.
  const nftCollectionIds = new Set<string>();
  for (const f of nftCandidates) {
    const md = metadata.get(f.mint);
    const collAddr = md?.collection?.key ?? null;
    const cgId = nftIdFor(collAddr, Boolean(md?.collection?.verified), md?.symbol ?? "");
    if (cgId) nftCollectionIds.add(cgId);
    const delta = history.tokenDeltaRaw.get(f.mint) ?? BigInt(0);
    holdings.push(
      baseHolding({
        key: `nft:${f.mint}`,
        kind: "nft",
        name: (md?.name || t22Meta.get(f.mint)?.name || "").trim() || `Collectible ${short(f.mint)}`,
        symbol: (md?.symbol || "").trim() || "NFT",
        mint: f.mint,
        program: f.program,
        accounts: f.accounts,
        decimals: 0,
        quantity: 1,
        quantityAtDate: atDateKnown ? (delta > BigInt(0) ? 0 : 1) : null,
        quantityAtDateMethod: atDateKnown ? (delta > BigInt(0) ? "Arrived after the date" : "Held on the date (no transfers found)") : `Unknown: ${unknownBecause}`,
        priceNow: { usd: null, source: "none", at: null },
        changes: (history.tokenChanges.get(f.mint) ?? []).map((c) => ({ at: c.at, signature: c.signature, delta: Number(c.deltaRaw) })),
        changesIncomplete: !atDateKnown,
        frozen: f.frozen,
        nft: {
          collectionName: collAddr ? (collectionNames.get(collAddr) ?? null) : null,
          collectionAddress: collAddr,
          collectionVerified: Boolean(md?.collection?.verified),
          compressed: false,
          coingeckoNftId: cgId,
        },
        _hasDelegate: f.hasDelegate,
        _description: null,
      }),
    );
  }
  // Compressed NFTs and Core assets (DAS). We cannot rebuild their history cheaply, so "arrived after"
  // is unknown for them; their names and collection status still drive the spam check.
  for (const a of dasAssets) {
    const coll = a.grouping?.find((g) => g.group_key === "collection");
    // CoinGecko lists no Solana collection addresses, so a match is by name; compressed copies named
    // after a real collection cost almost nothing, so they never get its floor price.
    const cgId = coll && !a.compression?.compressed ? nftIdFor(coll.group_value, coll.verified === true, a.content?.metadata?.symbol ?? "") : null;
    if (cgId) nftCollectionIds.add(cgId);
    holdings.push(
      baseHolding({
        key: `asset:${a.id}`,
        kind: "nft",
        name: (a.content?.metadata?.name ?? "").trim() || `Collectible ${short(a.id)}`,
        symbol: (a.content?.metadata?.symbol ?? "").trim() || "NFT",
        mint: a.id,
        program: "compressed",
        accounts: [],
        decimals: 0,
        quantity: 1,
        quantityAtDate: null,
        quantityAtDateMethod: "Unknown: the history of compressed collectibles is not rebuilt, so it is left out of the total for the date",
        priceNow: { usd: null, source: "none", at: null },
        changes: [],
        changesIncomplete: true,
        image: a.content?.links?.image ?? null,
        _description: a.content?.metadata?.description ?? null,
        nft: {
          collectionName: coll?.collection_metadata?.name ?? null,
          collectionAddress: coll?.group_value ?? null,
          collectionVerified: coll?.verified === true,
          compressed: Boolean(a.compression?.compressed),
          coingeckoNftId: cgId,
        },
      }),
    );
  }

  // NFT floor prices today.
  const floors = new Map<string, { usd: number | null; name: string }>();
  const nftLimit = limiter(cgMode() === "pro" ? 4 : 1);
  let floorFailures = 0;
  let floorsSkipped = false;
  const floorBudget = startedAt + 30_000;
  await Promise.all(
    [...nftCollectionIds].slice(0, 40).map((id) =>
      nftLimit(async () => {
        if (Date.now() > floorBudget) {
          floorsSkipped = true;
          return;
        }
        try {
          const c = await nftCollection(id);
          if (c) floors.set(id, { usd: c.floor_price?.usd ?? null, name: c.name });
        } catch (e) {
          if (!(e instanceof CgError) || ![401, 403].includes(e.status)) floorFailures++;
        }
      }),
    ),
  );
  if (floorFailures > 0 || floorsSkipped) caveats.push("Some collection floor prices could not be loaded this time. Run the lookup again in a minute to fill them in.");
  for (const h of holdings) {
    if (h.kind !== "nft" || !h.nft?.coingeckoNftId) continue;
    const f = floors.get(h.nft.coingeckoNftId);
    if (f) {
      h.nft.collectionName = f.name;
      h.priceNow = { usd: f.usd, source: "coingecko-nft-floor", at: new Date().toISOString() };
    }
  }

  // ---------------------------------------------------------------- 6. Prices on the date of death
  yield { type: "progress", step: `Looking up prices on ${dodLabel}`, detail: "CoinGecko price history" };
  const dateLimit = limiter(cgMode() === "pro" ? 6 : 1);
  const endMs = (cutoffUnix + 1) * 1000;
  // Leave room inside a 60-second serverless limit: later lookups are skipped and reported.
  const priceDeadline = startedAt + 50_000;
  let dateLookupTimedOut = false;
  let dateLookupErrors = 0;
  // A day that ends at midnight UTC lines up with the on-chain daily candles (the measured method);
  // a day that ends at another hour (another time zone) uses the last hourly candle closed by then.
  const utcAligned = endsAtMidnightUtc(cutoffUnix);
  const candleStep = utcAligned ? 86400 : 3600;
  const lastCandleStart = lastClosedCandleStart(cutoffUnix + 1, candleStep);
  const tokenCloseSource = utcAligned ? "coingecko-onchain-ohlcv" : "coingecko-onchain-ohlcv-hour";
  const solChart = await coinChartRange(SOL_COINGECKO_ID, dayStartUnix, cutoffUnix + 3600).catch(() => [] as Array<[number, number]>);
  const solPoint = pickAtOrBefore(solChart, endMs);
  const solAtDatePrice: PricePoint = solPoint
    ? { usd: solPoint[1], source: "coingecko-coin-chart", at: new Date(solPoint[0]).toISOString() }
    : { usd: null, source: "none", at: null, note: "CoinGecko had no SOL price for that day." };

  // Skip date lookups for holdings that are obviously spam by name alone (saves calls, no value anyway).
  const obviousSpam = (h: Holding) => {
    if (h.kind === "nft") {
      // The same checks as the classifier: name and symbol, plus the description unless CoinGecko tracks the collection.
      const tracked = Boolean(h.nft?.coingeckoNftId);
      return collectibleTextFlags(h.name, tracked ? null : ((h as HoldingInternal)._description ?? null), [], h.symbol).some((f) => f.strength === "strong");
    }
    const t = (h as HoldingInternal)._onchain;
    const traded = Boolean(t?.total_reserve_in_usd && Number(t.total_reserve_in_usd) >= 1000);
    return nameFlags(h.name, h.symbol, h.mint, Boolean(h.coingeckoId), traded).some((f) => f.strength === "strong");
  };

  await Promise.all(
    holdings.map((h) =>
      dateLimit(async () => {
        // A lookup that errored (not "no data", not "not in this plan") makes the result incomplete.
        let failed = false;
        const noteErr = (e: unknown) => {
          if (!(e instanceof CgError) || ![401, 403, 404].includes(e.status)) failed = true;
        };
        if (Date.now() > priceDeadline && h.kind !== "sol" && h.kind !== "stake" && h.mint !== WSOL_MINT) {
          dateLookupTimedOut = true;
          h.priceAtDate = { usd: null, source: "none", at: null, note: "Not looked up: the lookup ran out of time. Run it again to fill this in." };
          return;
        }
        if (h.kind === "sol" || h.kind === "stake" || h.mint === WSOL_MINT) {
          h.priceAtDate = solAtDatePrice;
          return;
        }
        // Unknown whether it was held then (compressed collectibles, closed accounts): nothing to value. When the
        // whole rebuild is unknown, prices are still listed so an adviser can apply them to known quantities.
        if (h.quantityAtDate === null && (atDateKnown || h.program === "compressed")) {
          h.priceAtDate = { usd: null, source: "none", at: null, note: "Not looked up: whether it was held on that date is not known." };
          return;
        }
        if (obviousSpam(h) || h.quantityAtDate === 0) {
          h.priceAtDate = { usd: null, source: "none", at: null, note: h.quantityAtDate === 0 ? "Not held on that date." : "Not looked up (likely spam)." };
          return;
        }
        if (h.kind === "nft") {
          const id = h.nft?.coingeckoNftId;
          if (!id) {
            h.priceAtDate = { usd: null, source: "none", at: null, note: "Collection not tracked by CoinGecko." };
            return;
          }
          try {
            const days = (nowUnix - dayStartUnix) / 86400 + 1;
            const pts = await nftFloorHistory(id, days);
            const p = pickAtOrBefore(pts, endMs);
            h.priceAtDate = p
              ? { usd: p[1], source: "coingecko-nft-chart", at: new Date(p[0]).toISOString() }
              : { usd: null, source: "none", at: null, note: "No floor price recorded for that date." };
          } catch (e) {
            if (e instanceof CgError && [401, 403].includes(e.status)) {
              h.priceAtDate = { usd: null, source: "none", at: null, note: "Floor price history not available with the current CoinGecko plan." };
            } else if (e instanceof CgError && e.status === 404) {
              h.priceAtDate = { usd: null, source: "none", at: null, note: "No floor price recorded for that date." };
            } else {
              dateLookupErrors++;
              h.priceAtDate = { usd: null, source: "none", at: null, note: "The price service did not answer for this date. Run the lookup again to fill it in." };
            }
          }
          return;
        }
        // Listed coins: CoinGecko aggregated price history, cross-checked against the on-chain
        // close at the end of the day (they occasionally disagree by 10-60% for some tokens and dates).
        if (h.coingeckoId) {
          let agg: [number, number] | null = null;
          let onchainClose: [number, number] | null = null;
          await Promise.all([
            coinChartRange(h.coingeckoId, dayStartUnix, cutoffUnix + 3600)
              .then((pts) => {
                agg = pickAtOrBefore(pts, endMs);
              })
              .catch(noteErr),
            (utcAligned ? tokenOhlcvDay(h.mint!, cutoffUnix + 1, 3) : tokenOhlcvHour(h.mint!, cutoffUnix + 1, 3))
              .then((candles) => {
                const c = candles.find((k) => k[0] === lastCandleStart);
                if (c && c[4] > 0) onchainClose = [(c[0] + candleStep) * 1000, c[4]];
              })
              .catch(noteErr),
          ]);
          const a = agg as [number, number] | null;
          const o = onchainClose as [number, number] | null;
          const choice = reconcileDatePrice(a ? a[1] : null, o ? o[1] : null);
          if (choice && a) {
            h.priceAtDate =
              choice.from === "aggregated"
                ? { usd: choice.usd, source: "coingecko-coin-chart", at: new Date(a[0]).toISOString() }
                : {
                    usd: choice.usd,
                    source: tokenCloseSource,
                    at: new Date(o![0]).toISOString(),
                    note: `CoinGecko's aggregated price for that day (${fmtPrice(a[1])}) differs by ${Math.round(choice.diffPct ?? 0)}% from the on-chain closing price, so the on-chain close is used. An adviser may want to check it.`,
                  };
            return;
          }
          if (choice && o) {
            h.priceAtDate = { usd: choice.usd, source: tokenCloseSource, at: new Date(o[0]).toISOString() };
            return;
          }
        }
        // Long-tail tokens: on-chain daily candle from the most liquid pool (hourly when the day does not end at midnight UTC).
        const mint = h.mint!;
        if (!utcAligned) {
          try {
            const candles = await tokenOhlcvHour(mint, cutoffUnix + 1, 24);
            const c = candles.filter((k) => k[0] <= lastCandleStart).sort((a, b) => b[0] - a[0])[0];
            if (c) {
              h.priceAtDate = {
                usd: c[4],
                source: tokenCloseSource,
                at: new Date((c[0] + 3600) * 1000).toISOString(),
                note: c[0] < lastCandleStart ? "No trades in the last hour of that day; the last hourly close before it is used." : undefined,
              };
              return;
            }
          } catch (e) {
            noteErr(e); // then fall back to daily candles
          }
        }
        try {
          const candles = await tokenOhlcvDay(mint, cutoffUnix + 1, 3);
          // The last daily candle that had closed by the end of that day.
          const c = candles.filter((k) => k[0] + 86400 <= cutoffUnix + 1).sort((a, b) => b[0] - a[0])[0];
          if (c) {
            h.priceAtDate = {
              usd: c[4],
              source: "coingecko-onchain-ohlcv",
              at: new Date((c[0] + 86400) * 1000).toISOString(),
              note:
                c[0] + 86400 < cutoffUnix + 1 - 3600
                  ? utcAligned
                    ? `No trades that day; last close from ${isoDay(c[0])}.`
                    : `Last daily close before the end of that day (${isoDay(c[0])}, UTC day).`
                  : undefined,
            };
            return;
          }
        } catch (e) {
          noteErr(e); // then fall back to the pool endpoint
        }
        const pool = (h as HoldingInternal)._onchain?.topPool?.address;
        if (pool) {
          try {
            const candles = utcAligned ? await poolOhlcvDay(pool, mint, cutoffUnix + 1, 3) : await poolOhlcvHour(pool, mint, cutoffUnix + 1, 24);
            const c = candles.filter((k) => k[0] <= lastCandleStart).sort((a, b) => b[0] - a[0])[0];
            if (c) {
              const gap = utcAligned ? ` No trades that day; last close from ${isoDay(c[0])}.` : " No trades in the last hour of that day; the last close before it is used.";
              h.priceAtDate = {
                usd: c[4],
                source: utcAligned ? "coingecko-pool-ohlcv" : "coingecko-pool-ohlcv-hour",
                at: new Date((c[0] + candleStep) * 1000).toISOString(),
                note: `${utcAligned ? "Daily" : "Hourly"} close in its main pool today (${short(pool)}).${c[0] < lastCandleStart ? gap : ""}`,
              };
              return;
            }
          } catch (e) {
            noteErr(e);
          }
        }
        if (failed) {
          dateLookupErrors++;
          h.priceAtDate = { usd: null, source: "none", at: null, note: "The price service did not answer for this date. Run the lookup again to fill it in." };
          return;
        }
        h.priceAtDate = { usd: null, source: "none", at: null, note: "No market price found for that date." };
      }),
    ),
  );

  // ---------------------------------------------------------------- 7. Sale estimates, groups, totals
  // Several different unlisted tokens with the same name in one wallet are a sign of a copy-cat batch.
  const dupCount = new Map<string, number>();
  for (const h of holdings) {
    if (h.kind !== "token" || h.coingeckoId) continue;
    const k = foldName(h.name);
    if (k.length >= 2) dupCount.set(k, (dupCount.get(k) ?? 0) + 1);
  }
  for (const h of holdings) {
    h.valueNow = h.priceNow.usd !== null ? h.quantity * h.priceNow.usd : null;
    h.valueAtDate = h.priceAtDate.usd !== null && h.quantityAtDate !== null ? h.quantityAtDate * h.priceAtDate.usd : null;
    const internal = h as HoldingInternal;
    const t = internal._onchain;
    const face = h.valueNow;
    let sale: Holding["sale"] = null;
    if ((h.kind === "token" || h.kind === "lst") && face !== null && face > 0 && !h.frozen) {
      const reserve = t?.total_reserve_in_usd ? Number(t.total_reserve_in_usd) : null;
      const pool = t?.topPool;
      let usdEst: number | null = null;
      let method = "";
      // Primary: the token's total liquidity across all its pools (what a swap router can reach).
      // Fallback: the price impact of selling into its main pool, scaled to the market price.
      const poolSide = pool ? (pool.baseTokenAddress === h.mint ? pool.baseBalance : pool.quoteTokenAddress === h.mint ? pool.quoteBalance : null) : null;
      if (reserve !== null && reserve > 0) {
        usdEst = reserveSaleUsd(face, reserve);
        method = `Estimated from the token's total trading liquidity across its pools (about ${Math.round(reserve).toLocaleString("en-US")} USD, CoinGecko on-chain data), as if the whole amount were sold at once, before fees.`;
      } else if (pool && poolSide !== null && poolSide > 0) {
        usdEst = poolImpactSaleUsd(face, h.quantity, poolSide);
        method = `Estimated from the price impact of selling the whole amount into its main trading pool (${pool.name}), before fees.`;
      }
      if (usdEst !== null) {
        sale = { usd: Math.min(usdEst, face), method, reserveUsd: reserve, poolAddress: pool?.address, poolName: pool?.name };
      } else if (reserve !== null) {
        sale = { usd: null, method: "Not enough pool data to estimate.", reserveUsd: reserve };
      }
    }
    h.sale = sale;
    const out = classify({
      kind: h.kind,
      stakeState: h.stake?.state,
      stakeLockedUntil: h.stake?.lockedUntil ?? null,
      stakeWalletCanWithdraw: h.stake?.walletCanWithdraw ?? true,
      name: h.name,
      symbol: h.symbol,
      mint: h.mint,
      faceValueUsd: face,
      saleUsd: sale?.usd ?? null,
      listedOnCoinGecko: Boolean(h.coingeckoId),
      hasMarket: h.priceNow.usd !== null || Boolean(t?.topPool),
      marketUnknown:
        h.priceNow.usd === null && ((h.mint !== null && priceLookupFailed.has(h.mint)) || (simpleFailed && Boolean(h.coingeckoId))),
      reserveUsd: t?.total_reserve_in_usd ? Number(t.total_reserve_in_usd) : null,
      lastTradeUnix: t?.last_trade_timestamp ? Number(t.last_trade_timestamp) : null,
      // Only when the quantity on the date is known to be zero: an unknown quantity (compressed collectibles) says nothing.
      arrivedAfterDate: atDateKnown && h.quantity > 0 && h.quantityAtDate === 0 && h.kind !== "sol",
      frozen: Boolean(h.frozen),
      hasDelegate: Boolean(internal._hasDelegate),
      security: {
        isHoneypot: h.market?.isHoneypot ?? null,
        gtScore: h.market?.gtScore ?? null,
        gtVerified: h.market?.gtVerified ?? null,
        isNsfw: internal._isNsfw ?? null,
      },
      token2022Extensions: internal._extensions ?? [],
      lookalike:
        h.kind === "sol" || h.kind === "stake"
          ? undefined
          : { ...checkLookalike(h.name, h.symbol, h.mint, lookIndex), duplicates: h.kind === "token" ? (dupCount.get(foldName(h.name)) ?? 0) : 0 },
      nft:
        h.kind === "nft"
          ? {
              collectionVerified: Boolean(h.nft?.collectionVerified),
              trackedByCoinGecko: Boolean(h.nft?.coingeckoNftId),
              compressed: Boolean(h.nft?.compressed),
              floorUsd: h.priceNow.usd,
            }
          : undefined,
      description: internal._description ?? null,
      nowUnix,
    });
    h.group = out.group;
    h.reasons = out.reasons;
    h.flags = out.flags;
    if (h.key.startsWith("stake-closed:")) {
      h.reasons = [
        "A stake account that held this SOL on the date and was closed afterwards (its SOL was withdrawn or merged into another account). It counts on the date only; today that SOL is wherever it was moved to.",
      ];
    }
    if (internal._partlyFrozen) {
      h.reasons.push("Part of this balance sits in a token account that the token's issuer froze; that part cannot be moved or sold until they unfreeze it.");
    }
    // A stake account this wallet can manage but not withdraw from: the SOL may belong to whoever
    // holds the withdraw authority, so it is listed but not counted in the estate's totals.
    if (h.kind === "stake" && h.stake && !h.stake.walletCanWithdraw) {
      h.group = "hard";
      h.reasons = [
        "This wallet can manage the staking of this SOL, but a different address controls withdrawals, so the SOL may not belong to the estate. It is listed but not counted in the totals.",
      ];
      h.valueNow = null;
      h.valueAtDate = null;
      (h as Holding & { _excluded?: boolean })._excluded = true;
    }
    delete internal._onchain;
    delete internal._hasDelegate;
    delete internal._extensions;
    delete internal._isNsfw;
    delete internal._description;
    delete internal._partlyFrozen;
  }

  // Bait arrives in batches: collectibles from the same collection (or with the same symbol) as items
  // that are bait come from the same sender. Only items without a market are moved.
  const batchKeys = (h: Holding): string[] => {
    if (h.kind !== "nft" || h.nft?.coingeckoNftId || h.priceNow.usd !== null) return [];
    const keys: string[] = [];
    if (h.nft?.collectionAddress) keys.push(`c:${h.nft.collectionAddress}`);
    const sym = foldName(h.symbol);
    if (sym.length >= 2 && !["nft", "cnft", "sft"].includes(sym)) keys.push(`s:${sym}`);
    return keys;
  };
  const baitBatches = new Set<string>();
  for (const h of holdings) if (h.group === "spam") for (const k of batchKeys(h)) baitBatches.add(k);
  for (const h of holdings) {
    if (h.group === "spam" || !batchKeys(h).some((k) => baitBatches.has(k))) continue;
    h.group = "spam";
    h.flags.push({
      code: "same-batch-as-bait",
      text: "It comes from the same collection (or uses the same symbol) as other items in this wallet that are bait, so it was sent by the same people.",
      strength: "strong",
    });
    h.reasons = [h.flags[h.flags.length - 1].text, ...h.reasons.filter((r) => !/^A compressed collectible/.test(r))];
  }

  // Sort: value, hard, spam; inside each, by value today.
  const order: Record<Group, number> = { value: 0, hard: 1, spam: 2 };
  holdings.sort((a, b) => order[a.group] - order[b.group] || (b.valueNow ?? -1) - (a.valueNow ?? -1));

  const byGroup: ScanResult["totals"]["byGroup"] = {
    value: { now: 0, atDate: 0, count: 0 },
    hard: { now: 0, atDate: 0, count: 0 },
    spam: { now: 0, atDate: 0, count: 0 },
  };
  let unpriced = 0;
  let unpricedAtDate = 0; // held on the date, no price for that day
  let unknownHeldAtDate = 0; // not known whether held on the date (compressed collectibles, closed accounts)
  for (const h of holdings) {
    const g = byGroup[h.group];
    g.count++;
    // Spam is counted but never valued: its "price" is usually a manipulated pool.
    if (h.group === "spam") continue;
    const excluded = Boolean((h as Holding & { _excluded?: boolean })._excluded);
    delete (h as Holding & { _excluded?: boolean })._excluded;
    if (excluded) continue;
    if (h.group === "hard" && h.sale?.usd !== null && h.sale?.usd !== undefined) g.now += h.sale.usd;
    else g.now += h.valueNow ?? 0;
    g.atDate += h.valueAtDate ?? 0;
    if (h.valueNow === null && h.quantity > 0) unpriced++;
    // Left out of the total for the date: held then but no price for that day, or not known to be held then.
    if (atDateKnown && h.valueAtDate === null) {
      if (h.quantityAtDate === null) unknownHeldAtDate++;
      else if (h.quantityAtDate > 0) unpricedAtDate++;
    }
  }
  // SOL in any form (the wallet, stake accounts, wrapped SOL) that has no SOL price for the date: a retry helps.
  const solUnpricedOnDate = holdings.some(
    (h) => (h.kind === "sol" || h.kind === "stake" || h.mint === WSOL_MINT) && (h.quantityAtDate ?? h.quantity) > 0 && h.priceAtDate.usd === null,
  );
  const reclaimableRentSol = emptyAccounts.filter((e) => e.closable).reduce((s, e) => s + e.lamports, 0) / LAMPORTS_PER_SOL;

  const refusals = refusedFamilies();
  if (refusals.includes("token-ohlcv")) caveats.push("CoinGecko's token price-history endpoint is not available with the current key; date-of-death prices for unlisted tokens came from each token's main pool instead.");
  if (cgMode() === "keyless") caveats.push("Running without a CoinGecko API key (development mode): some CoinGecko data was not available.");
  if (dateLookupErrors > 0)
    caveats.push(`The price service did not answer for ${dateLookupErrors} price${dateLookupErrors === 1 ? "" : "s"} on the date of death; those items are left out of the total for that date. Run the lookup again to fill them in.`);
  if (dateLookupTimedOut) caveats.push("Some prices for the date of death were not looked up because the lookup ran out of time; those items are left out of the total for that date. Running the lookup again usually fills them in.");
  if (unpricedAtDate > 0) {
    caveats.push(
      `${unpricedAtDate} item${unpricedAtDate === 1 ? " that was" : "s that were"} held on the date of death ${unpricedAtDate === 1 ? "has" : "have"} no price for that day and ${unpricedAtDate === 1 ? "is" : "are"} left out of the total for that date.`,
    );
  }
  if (unknownHeldAtDate > 0) {
    caveats.push(
      `For ${unknownHeldAtDate} item${unknownHeldAtDate === 1 ? "" : "s"} (mostly compressed collectibles, whose history Heirloom does not rebuild) it is not known whether ${unknownHeldAtDate === 1 ? "it was" : "they were"} held on the date of death, so ${unknownHeldAtDate === 1 ? "it is" : "they are"} left out of the total for that date.`,
    );
  }

  const sources: ScanSource[] = [
    { name: "CoinGecko API: prices, price history, token security and liquidity", url: "https://www.coingecko.com/en/api", used: true },
    { name: "GeckoTerminal: on-chain prices and pools", url: "https://www.geckoterminal.com", used: true },
    {
      name: `Solana RPC (${effectiveRpc().label === "helius" ? "Helius" : effectiveRpc().label === "custom" ? "custom provider" : "public endpoint"}): balances, tokens, stake accounts, transaction history`,
      url: "https://solana.com/docs/rpc",
      used: true,
    },
    { name: "Metaplex Token Metadata: token and collectible names", url: "https://developers.metaplex.com/token-metadata", used: true },
  ];
  if (dasAvailable()) sources.push({ name: "Helius DAS API: compressed collectibles", url: "https://www.helius.dev/docs/das-api", used: true });

  const result: ScanResult = {
    address: owner,
    inputName: input.inputName ?? null,
    dateOfDeath: input.dateOfDeath,
    timeZone,
    dateCutoff: new Date(cutoffUnix * 1000).toISOString(),
    generatedAt: new Date().toISOString(),
    holdings,
    emptyAccounts,
    totals: {
      valueNow: byGroup.value.now + byGroup.hard.now,
      valueAtDate: byGroup.value.atDate + byGroup.hard.atDate,
      byGroup,
      reclaimableRentSol,
      unpricedCount: unpriced,
      unpricedAtDateCount: unpricedAtDate + unknownHeldAtDate,
    },
    epoch,
    caveats: [...new Set(caveats)],
    sources,
    programControlled: !PublicKey.isOnCurve(new PublicKey(owner).toBytes()),
    pricesIncomplete:
      priceLookupFailed.size > 0 || simpleFailed || solUnpricedOnDate || dateLookupTimedOut || dateLookupErrors > 0 || floorFailures > 0 || floorsSkipped,
    rebuild: { complete: atDateKnown, method: history.method, reason: rebuildReason },
    ownerActivityAfterDate: {
      signedByOwner: history.signedByOwner.length,
      total: history.totalTransactions,
      // Only the most recent transactions were checked for use of the wallet's key.
      incomplete: !history.complete || history.signedCheckPartial,
    },
  };
  yield { type: "result", result };
}

// ------------------------------------------------------------------ helpers

let lookCache: { at: number; index: LookalikeIndex } | null = null;

/** Index of CoinGecko-listed Solana coins by folded name and symbol, rebuilt once a day. */
async function getLookalikeIndex(): Promise<LookalikeIndex | null> {
  if (lookCache && Date.now() - lookCache.at < 24 * 3600_000) return lookCache.index;
  try {
    const index = buildIndex(await coinsListSolana());
    lookCache = { at: Date.now(), index };
    return index;
  } catch {
    return null;
  }
}

type HoldingInternal = Holding & {
  _onchain?: OnchainToken | null;
  _hasDelegate?: boolean;
  _extensions?: string[];
  _isNsfw?: boolean | null;
  _description?: string | null;
  _partlyFrozen?: boolean;
};

function baseHolding(
  h: Omit<Holding, "priceAtDate" | "valueNow" | "valueAtDate" | "sale" | "group" | "reasons" | "flags"> & {
    _onchain?: OnchainToken | null;
    _hasDelegate?: boolean;
    _extensions?: string[];
    _isNsfw?: boolean | null;
    _description?: string | null;
    _partlyFrozen?: boolean;
  },
): HoldingInternal {
  return {
    ...h,
    priceAtDate: { usd: null, source: "none", at: null },
    valueNow: null,
    valueAtDate: null,
    sale: null,
    group: "hard",
    reasons: [],
    flags: [],
  };
}
