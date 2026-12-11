"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Attribution, Disclaimer } from "@/components/Attribution";
import { runScan } from "@/lib/client/scanClient";
import { longDate } from "@/lib/dates";
import { qty, qtyShort, shortAddr, usd } from "@/lib/format";
import { looksSecret } from "@/lib/secrets";
import type { Holding, ScanResult } from "@/lib/types";
import { displayName } from "@/components/results/HoldingRow";
import { SAMPLES } from "@/lib/samples";

// "A letter for your family": a living owner prints a short map of their own Solana wallet.
// Only the public address is typed in; the private parts (where the recovery phrase is kept,
// who to call) are written by hand on the printout and never touch a computer.

const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const NAME_RE = /^[a-z0-9-_]{1,63}\.sol$/i;

function yesterdayIso(): string {
  return new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
}

export function LetterView({ initialAddress }: { initialAddress: string }) {
  // A link could carry a pasted phrase: never put it on screen.
  const initial = initialAddress && !looksSecret(initialAddress) ? initialAddress : "";
  const [address, setAddress] = useState(initial);
  const [submitted, setSubmitted] = useState(initial && (ADDRESS_RE.test(initial) || NAME_RE.test(initial)) ? initial : "");
  const [warning, setWarning] = useState(Boolean(initialAddress) && !initial);
  const [error, setError] = useState<string | null>(null);

  function onChange(v: string) {
    if (looksSecret(v)) {
      setAddress("");
      setWarning(true);
      return;
    }
    setWarning(false);
    setAddress(v);
  }

  if (submitted) return <Letter address={submitted} onReset={() => setSubmitted("")} />;

  return (
    <div className="mx-auto max-w-3xl px-5 py-12">
      <p className="text-sm font-medium tracking-wider text-accent uppercase">For you, while you are here</p>
      <h1 className="mt-2 font-serif text-4xl font-semibold tracking-tight">Leave your family a map</h1>
      <p className="mt-4 text-lg leading-relaxed text-muted">
        Most families find out about a crypto wallet only after a death, with no idea what is in it or what to do. Print a short letter that lists what
        your Solana wallet holds, what is easy to miss, and what your family should do. No vault to set up, nothing locked away, and no keys involved.
      </p>
      <p className="mt-3 text-sm leading-relaxed text-muted">
        It is not a will: it does not decide who inherits anything, it helps whoever does. Keep it with your will or your other important papers, and tell
        the person who will handle your affairs where it is.
      </p>
      <form
        className="mt-8 space-y-4 rounded-xl border border-line bg-card p-6 shadow-sm"
        onSubmit={(e) => {
          e.preventDefault();
          const a = address.trim();
          if (!ADDRESS_RE.test(a) && !NAME_RE.test(a)) {
            setError("Please enter your public wallet address (32 to 44 letters and numbers) or your .sol name.");
            return;
          }
          setError(null);
          setSubmitted(a);
        }}
      >
        <label htmlFor="own-address" className="block text-sm font-medium">
          Your Solana wallet address
        </label>
        <input
          id="own-address"
          autoComplete="off"
          spellCheck={false}
          value={address}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Paste your public address or .sol name"
          className="w-full rounded-lg border border-line bg-card px-4 py-3 font-mono text-[15px] focus:border-accent focus:outline-none"
        />
        {warning && (
          <p role="alert" className="rounded-lg border border-spam/40 bg-spam-soft px-4 py-3 text-sm text-spam">
            <strong>That looks like a recovery phrase or a private key, so we cleared it.</strong> Never type these into any website. The letter only needs your
            public address; you write where the phrase is kept by hand, on paper.
          </p>
        )}
        {error && (
          <p role="alert" className="text-sm text-spam">
            {error}
          </p>
        )}
        <button type="submit" className="rounded-lg bg-accent px-6 py-3 text-white shadow-sm hover:bg-accent/90">
          Make my family letter
        </button>
      </form>
    </div>
  );
}

function Letter({ address, onReset }: { address: string; onReset: () => void }) {
  const [r, setR] = useState<ScanResult | null>(null);
  const [status, setStatus] = useState("Reading your wallet…");
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    // The scan needs a past date; the letter uses today's values and today's inventory.
    runScan(address, yesterdayIso(), (ev) => {
      if (ev.type === "progress") setStatus(ev.step + "…");
      if (ev.type === "error") setStatus(ev.message);
      if (ev.type === "result") setR(ev.result);
    }).catch(() => setStatus("Could not reach Heirloom's server."));
  }, [address]);

  if (!r) return <div className="mx-auto max-w-3xl px-5 py-16 text-lg text-muted">{status}</div>;

  const kept = r.holdings.filter((h) => h.group !== "spam" && h.quantity > 0);
  const isSolName = (h: Holding) => h.kind === "nft" && h.symbol.trim().toLowerCase() === ".sns";
  // Worth listing: anything with a value, SOL and stake accounts, collectibles with a market, and tokens whose
  // value is unknown (often deposit receipts from apps). Collectibles with no market are counted, not listed.
  // Stake accounts share one row (below); everything else worth listing gets its own.
  const listed = kept.filter(
    (h) =>
      h.kind !== "stake" &&
      (h.kind === "sol" ||
      (h.valueNow ?? 0) >= 1 ||
      (h.kind === "nft" && (h.priceNow.usd !== null || isSolName(h))) ||
      ((h.kind === "token" || h.kind === "lst") && h.valueNow === null)),
  );
  const MAX_ROWS = 10;
  const main = listed.slice(0, MAX_ROWS);
  const more = listed.length - main.length;
  const junkCollectibles = kept.filter((h) => h.kind === "nft" && h.priceNow.usd === null && !isSolName(h)).length;
  const smallTokens = kept.filter((h) => !listed.includes(h) && h.kind !== "nft" && h.kind !== "stake").length;
  const unknownValue = listed.filter((h) => h.valueNow === null && !isSolName(h)).length;
  const stakes = kept.filter((h) => h.kind === "stake");
  const stakeValue = stakes.reduce((s, h) => s + (h.valueNow ?? 0), 0);
  const lsts = kept.filter((h) => h.kind === "lst");
  const spam = r.holdings.filter((h) => h.group === "spam");
  const spamCollectibles = spam.filter((h) => h.kind === "nft").length;
  const closable = r.emptyAccounts.filter((e) => e.closable);
  const today = longDate(new Date().toISOString().slice(0, 10));
  const site = typeof window !== "undefined" ? window.location.origin : "";
  const sample = SAMPLES.find((x) => x.address === r.address);

  // Stake accounts, described by what can actually be done with them.
  const staked = stakes.filter((h) => h.stake?.state === "active" || h.stake?.state === "activating");
  const unstaking = stakes.filter((h) => h.stake?.state === "deactivating");
  const notStaked = stakes.filter((h) => h.stake?.state === "inactive" || h.stake?.state === "not-delegated");
  const restricted = stakes.filter((h) => h.stake && (h.stake.lockedUntil || !h.stake.walletCanWithdraw));
  const sol = (list: Holding[]) => qtyShort(list.reduce((s, h) => s + h.quantity, 0));

  return (
    <div className="mx-auto max-w-[900px] bg-white px-8 py-8 text-[14px] leading-relaxed text-black print:max-w-none print:px-0 print:py-0 print:text-[12px] print:leading-snug">
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-paper px-4 py-3 text-sm">
        <span>Print this page, fill in the blanks by hand, and keep it with your important papers.</span>
        <span className="flex gap-3">
          <button onClick={onReset} className="underline">
            Another address
          </button>
          <button onClick={() => window.print()} className="rounded-md bg-accent px-4 py-1.5 text-white">
            Print / Save as PDF
          </button>
        </span>
      </div>

      {(sample || r.programControlled) && (
        <p className="mb-4 rounded-md border border-black px-3 py-2 text-[13px] print:mb-2 print:py-1 print:text-[11px]">
          {sample ? (
            <>
              <strong>Example only.</strong> {sample.note}{" "}
            </>
          ) : null}
          {r.programControlled
            ? "This address is controlled by a program (for example a DAO's governance), not by a personal key, so there is no recovery phrase for it. A family letter is meant for a personal wallet."
            : ""}
        </p>
      )}

      <header className="border-b-2 border-black pb-3">
        <div className="text-xs tracking-wider uppercase">For my family</div>
        <h1 className="mt-1 font-serif text-3xl font-semibold print:text-2xl">If something happens to me: my Solana wallet</h1>
        <p className="mt-2">
          Prepared on {today} with Heirloom. This letter is a map, not a key: it cannot be used to move anything. It is not a will either: it does not decide who
          inherits. The wallet&apos;s public address is:
        </p>
        <p className="mt-1 font-mono text-[13px] break-all">{r.address}</p>
      </header>

      <section className="mt-5 print:mt-2">
        <h2 className="font-serif text-xl font-semibold print:text-lg">What it holds today</h2>
        <p className="mt-1">
          About <strong>{usd(r.totals.valueNow, { cents: false })}</strong> in total at today&apos;s prices (not counting junk).
          {r.pricesIncomplete ? " Some prices could not be loaded when this was printed, so the real total is higher." : ""}
          {unknownValue > 0 ? ` ${unknownValue} item${unknownValue === 1 ? " has" : "s have"} no known value and ${unknownValue === 1 ? "is" : "are"} not in that total.` : ""}{" "}
          Prices change, so use Heirloom again when the time comes.
        </p>
        <table className="mt-2 w-full border-collapse text-[13px] print:text-[12px]">
          <thead>
            <tr className="border-b border-black text-left">
              <th className="py-1">What</th>
              <th className="py-1 text-right">Amount</th>
              <th className="py-1 text-right">About, today</th>
            </tr>
          </thead>
          <tbody className="num">
            {stakes.length > 0 && (
              <tr className="border-b border-[#ddd]">
                <td className="py-1 print:py-0.5">Staked SOL ({stakes.length === 1 ? "1 stake account" : `${stakes.length} stake accounts`})</td>
                <td className="py-1 text-right print:py-0.5">{qty(stakes.reduce((s, h) => s + h.quantity, 0))}</td>
                <td className="py-1 text-right print:py-0.5">{usd(stakeValue)}</td>
              </tr>
            )}
            {main.map((h: Holding) => (
              <tr key={h.key} className="border-b border-[#ddd]">
                <td className="py-1 print:py-0.5">
                  {h.kind === "nft"
                    ? h.symbol.trim().toLowerCase() === ".sns"
                      ? `Solana name: ${displayName(h)}`
                      : `Collectible: ${displayName(h)}`
                    : h.kind === "stake" || h.kind === "sol"
                      ? displayName(h)
                      : `${h.name} (${h.symbol})`}
                </td>
                <td className="py-1 text-right print:py-0.5">{qty(h.quantity)}</td>
                <td className="py-1 text-right print:py-0.5">
                  {h.valueNow === null ? (isSolName(h) ? "—" : "value unknown") : h.group === "hard" && h.sale?.usd != null ? usd(h.sale.usd) : usd(h.valueNow)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {(more > 0 || junkCollectibles > 0 || smallTokens > 0) && (
          <p className="mt-1 text-[12.5px]">
            {[
              more > 0 ? `${more} more item${more === 1 ? "" : "s"} with a value` : "",
              smallTokens > 0 ? `${smallTokens} token${smallTokens === 1 ? "" : "s"} worth under $1` : "",
              junkCollectibles > 0 ? `${junkCollectibles} collectible${junkCollectibles === 1 ? "" : "s"} with no market (most likely sent unasked)` : "",
            ]
              .filter(Boolean)
              .join(", ")}{" "}
            {more + junkCollectibles + smallTokens === 1 ? "is" : "are"} not listed here; Heirloom shows everything.
          </p>
        )}
      </section>

      <section className="mt-5 print:mt-3">
        <h2 className="font-serif text-xl font-semibold print:text-lg">Easy to miss</h2>
        <ul className="mt-1 list-disc space-y-1 pl-5 print:space-y-0.5">
          {stakes.length > 0 && (
            <li>
              {sol(stakes)} SOL is in {stakes.length} stake account{stakes.length === 1 ? "" : "s"}, which some wallet apps show separately.
              {staked.length > 0 ? ` ${sol(staked)} SOL is staked: it has to be unstaked (usually two to three days) before it can be moved.` : ""}
              {unstaking.length > 0 ? ` ${sol(unstaking)} SOL is being unstaked and can be withdrawn when that finishes.` : ""}
              {notStaked.length > 0 ? ` ${sol(notStaked)} SOL is no longer staked and can be withdrawn to the wallet.` : ""}
              {restricted.length > 0 ? ` For ${restricted.length} account${restricted.length === 1 ? "" : "s"} a lockup or a different withdraw authority applies: see Heirloom for details.` : ""}
            </li>
          )}
          {lsts.length > 0 && <li>{lsts.map((h) => h.symbol).join(", ")}: staked SOL in token form. It can be swapped back to SOL directly.</li>}
          {closable.length > 0 && (
            <li>
              {closable.length} empty token account{closable.length === 1 ? " holds" : "s hold"} small refundable deposits ({qtyShort(r.totals.reclaimableRentSol)} SOL)
              that can be reclaimed.
            </li>
          )}
          {spam.length > 0 && (
            <li>
              {spam.length} item{spam.length === 1 ? " looks" : "s look"} like junk or scams
              {spamCollectibles > 0 && spamCollectibles < spam.length
                ? ` (${spam.length - spamCollectibles} token${spam.length - spamCollectibles === 1 ? "" : "s"}, ${spamCollectibles} collectible${spamCollectibles === 1 ? "" : "s"})`
                : spamCollectibles === spam.length
                  ? ` (all collectibles)`
                  : ""}
              . Ignore {spam.length === 1 ? "it" : "them"}: never visit websites they mention or &quot;claim&quot; anything.
            </li>
          )}
          <li>Coins on exchanges (Coinbase, Kraken and others) are not in this wallet. List them below.</li>
        </ul>
      </section>

      <section className="mt-5 print:mt-3">
        <h2 className="font-serif text-xl font-semibold print:text-lg">When the time comes</h2>
        <ol className="mt-1 list-decimal space-y-1 pl-5 print:space-y-0.5">
          <li>Find the recovery phrase (12 or 24 words) at the place written below. Whoever has it controls everything in the wallet.</li>
          <li>Never type it into a website or share it with anyone who contacts you, even if they offer help. No genuine service asks for it.</li>
          <li>
            Go to {site ? <span className="font-mono">{site.replace(/^https?:\/\//, "")}</span> : "Heirloom"}, enter the address above and the date of death: it lists
            and values everything on that date and prints a report for the estate&apos;s lawyer or accountant.
          </li>
          <li>Talk to the estate&apos;s lawyer or accountant before moving anything.</li>
        </ol>
      </section>

      <section className="avoid-break mt-6 space-y-4 print:mt-3 print:space-y-2">
        <h2 className="font-serif text-xl font-semibold print:text-lg">Fill in by hand (not on a computer)</h2>
        {(
          [
            ["Where my recovery phrase is kept:", 2],
            ["Who to contact for help:", 1],
            ["Other wallets, hardware wallets and exchange accounts:", 2],
            ["Signed and dated:", 1],
          ] as const
        ).map(([l, lines]) => (
          <div key={l}>
            <div className="text-[13px] font-medium print:text-[12px]">{l}</div>
            {Array.from({ length: lines }, (_, i) => (
              <div key={i} className="mt-6 border-b border-black print:mt-4" />
            ))}
          </div>
        ))}
      </section>

      <footer className="mt-6 border-t border-black pt-3 text-[11px] print:mt-4 print:pt-2">
        <Attribution compact />
        <div className="mt-1">
          <Disclaimer />
        </div>
        <p className="no-print mt-3 text-sm">
          <Link href={`/wallet?address=${encodeURIComponent(r.address)}&date=${yesterdayIso()}`} className="underline">
            See the full inventory for this wallet
          </Link>
          {r.address && ` (${shortAddr(r.address, 5)})`}
        </p>
      </footer>
    </div>
  );
}
