// The plain-language "what to do next" list, built from what the scan found.
// Every statement here was checked against Solana and CoinGecko documentation (see docs/checklist-facts.md).

import { longDate } from "./dates";
import { usd } from "./format";
import { formatHours } from "./solana/stake";
import type { ScanResult } from "./types";

export interface ChecklistItem {
  id: string;
  title: string;
  body: string;
  urgency: "first" | "soon" | "anytime";
}

export function buildChecklist(r: ScanResult): ChecklistItem[] {
  const items: ChecklistItem[] = [];
  const dod = longDate(r.dateOfDeath);
  // Stake accounts that still exist (an account closed after the date holds nothing today).
  const stakes = r.holdings.filter((h) => h.kind === "stake" && h.quantity > 0);
  const lsts = r.holdings.filter((h) => h.kind === "lst" && h.group !== "spam");
  const spam = r.holdings.filter((h) => h.group === "spam");
  const hard = r.holdings.filter((h) => h.group === "hard");
  const nfts = r.holdings.filter((h) => h.kind === "nft" && h.group !== "spam");
  const closable = r.emptyAccounts.filter((e) => e.closable);
  const signed = r.ownerActivityAfterDate?.signedByOwner ?? 0;

  items.push({
    id: "phrase",
    title: "Keep the recovery phrase private",
    body: "Whoever has the wallet's recovery phrase (usually 12 or 24 words) or private key controls everything in it. Store it somewhere safe, never type it into a website, and never share it, even with someone offering to help. Heirloom never asks for it.",
    urgency: "first",
  });

  if (signed > 0) {
    items.push({
      id: "signed-after",
      title: "Someone has used this wallet since " + dod,
      body: `${signed} transaction${signed === 1 ? " was" : "s were"} signed with this wallet's key after the date of death. If the family or executor did not do this, someone else may have the recovery phrase. Tell the estate's lawyer straight away; moving the assets to a new wallet that only the executor controls may be needed.`,
      urgency: "first",
    });
  }

  items.push({
    id: "access",
    title: "Find out who can access the wallet",
    body: "Heirloom can show what the wallet holds, but it cannot open it or recover access. Moving anything needs the recovery phrase, the private key or the hardware wallet it was set up on. Check the person's papers, password manager and devices, and ask the estate's lawyer who is allowed to use them.",
    urgency: "first",
  });

  if (stakes.length > 0) {
    const total = stakes.reduce((s, h) => s + h.quantity, 0);
    // Each account is described once: by the authority first (another address withdraws), then the lockup, then the state.
    const notWithdrawer = stakes.filter((h) => h.stake && !h.stake.walletCanWithdraw);
    const own = stakes.filter((h) => !h.stake || h.stake.walletCanWithdraw);
    const locked = own.filter((h) => h.stake?.lockedUntil);
    const open = own.filter((h) => !h.stake?.lockedUntil);
    const staked = open.filter((h) => h.stake && (h.stake.state === "active" || h.stake.state === "activating"));
    const leaving = open.filter((h) => h.stake?.state === "deactivating");
    const free = open.filter((h) => h.stake && (h.stake.state === "inactive" || h.stake.state === "not-delegated"));
    const when = r.epoch?.endsInHours != null ? `when the current epoch ends (in about ${formatHours(r.epoch.endsInHours)})` : "at the end of the current epoch (epochs last about two days)";
    const parts: string[] = [`${stakes.length} stake account${stakes.length === 1 ? " holds" : "s hold"} ${total.toFixed(4)} SOL.`];
    if (staked.length > 0)
      parts.push(
        `${staked.length === stakes.length ? "It is" : `${staked.length} of them ${staked.length === 1 ? "is" : "are"}`} still staked: someone with the wallet's key has to start the unstaking ("deactivate"). The SOL usually becomes free ${when}, though it can take a few more epochs when a lot of SOL is being unstaked across the network; then it can be withdrawn to the wallet. Staking rewards stop once it is unstaked.`,
      );
    if (leaving.length > 0) parts.push(`${leaving.length} ${leaving.length === 1 ? "is" : "are"} already being unstaked and can usually be withdrawn ${when}.`);
    if (free.length > 0) parts.push(`${free.length} ${free.length === 1 ? "is" : "are"} no longer staked and can be withdrawn now by whoever controls the wallet.`);
    if (locked.length > 0) parts.push(`${locked.length} ${locked.length === 1 ? "has" : "have"} a lockup and cannot be withdrawn before ${locked[0].stake!.lockedUntil}.`);
    if (notWithdrawer.length > 0)
      parts.push(
        `For ${notWithdrawer.length} ${notWithdrawer.length === 1 ? "account" : "accounts"}, a different address is the "withdraw authority", so this wallet alone cannot take the SOL out, and Heirloom leaves ${notWithdrawer.length === 1 ? "it" : "them"} out of the totals.`,
      );
    items.push({ id: "stake", title: staked.length > 0 ? "Unstake the staked SOL before moving it" : "Withdraw the SOL in stake accounts", body: parts.join(" "), urgency: "soon" });
  }

  if (lsts.length > 0) {
    items.push({
      id: "lst",
      title: "Liquid staking tokens can be sold or swapped",
      body: `${lsts.map((h) => h.symbol).join(", ")} ${lsts.length === 1 ? "is" : "are"} staked SOL in token form. Unlike a stake account, ${lsts.length === 1 ? "it" : "they"} can be swapped back to SOL or sold right away on a Solana exchange, or redeemed through the issuer.`,
      urgency: "anytime",
    });
  }

  if (spam.length > 0) {
    items.push({
      id: "spam",
      title: `Leave the ${spam.length} spam item${spam.length === 1 ? "" : "s"} alone`,
      body: "Do not visit websites named in these tokens or collectibles, do not \"claim\" anything, and do not approve any transaction they lead to: that is how wallets get emptied. Holding them is harmless. If you want them gone, whoever controls the wallet can burn spam tokens from their own wallet app (Heirloom's clean-up page previews those transactions); most wallet apps can simply hide spam collectibles.",
      urgency: "soon",
    });
  }

  if (closable.length > 0) {
    items.push({
      id: "rent",
      title: `Get back ${r.totals.reclaimableRentSol.toFixed(4)} SOL from ${closable.length} empty account${closable.length === 1 ? "" : "s"}`,
      body: "Every token account on Solana holds a small SOL deposit (called rent). These accounts are empty, so closing them returns that SOL to the wallet. It is optional; whoever controls the wallet can do it from their own wallet app, and Heirloom's clean-up page previews the transactions.",
      urgency: "anytime",
    });
  }

  if (hard.length > 0) {
    const thin = hard.filter((h) => h.sale?.usd != null && h.valueNow != null && h.sale.usd < h.valueNow * 0.9);
    items.push({
      id: "hard",
      title: "Be careful with hard-to-sell items",
      body:
        (thin.length > 0
          ? `For ${thin.map((h) => h.symbol).slice(0, 5).join(", ")}, the realistic sale value is lower than the listed value. `
          : "") +
        `${hard.length} item${hard.length === 1 ? " has" : "s have"} few buyers, no market price, or another restriction. Ask your adviser how to report them; Heirloom shows a realistic sale value where it can estimate one.` +
        (nfts.some((h) => h.priceNow.usd !== null)
          ? " Collectibles (NFTs) with a market are sold one at a time on NFT marketplaces."
          : nfts.length > 0
            ? " Collectibles with no market at all were most likely sent unasked; there is usually nothing to sell."
            : ""),
      urgency: "anytime",
    });
  }

  items.push({
    id: "records",
    title: "Keep the report with the estate records",
    body: `Print or save the Heirloom report. It lists every holding with its value on ${dod} and today, and where each price came from. Everything on the blockchain is public, so anyone can check it later from the wallet address.`,
    urgency: "anytime",
  });

  items.push({
    id: "other-wallets",
    title: "Look for other wallets and exchange accounts",
    body: "This report covers one Solana wallet. People often have several wallets, and coins held on an exchange (such as Coinbase or Kraken) do not appear here at all. Look for exchange emails, apps on their phone, hardware wallets and written notes.",
    urgency: "anytime",
  });

  items.push({
    id: "advice",
    title: "Ask a professional about tax and the estate",
    body: `How crypto is valued and taxed in an estate depends on the country. Share the report with the estate's lawyer or accountant. Heirloom's figures${r.rebuild.complete && r.totals.valueAtDate > 0 ? ` (about ${usd(r.totals.valueAtDate, { cents: false })} on ${dod})` : ""} are estimates, not legal, tax or financial advice.`,
    urgency: "anytime",
  });

  return items;
}
