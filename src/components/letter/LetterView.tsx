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

// "A letter for your family": a living owner prints a one-page map of their own Solana wallet.
// Only the public address is typed in; the private parts (where the recovery phrase is kept,
// who to call) are written by hand on the printout and never touch a computer.

const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const NAME_RE = /^[a-z0-9-_]{1,63}\.sol$/i;

function yesterdayIso(): string {
  return new Date(Date.now() - 86400_000).toISOString().slice(0, 10);
}

export function LetterView({ initialAddress }: { initialAddress: string }) {
  const [address, setAddress] = useState(initialAddress);
  const [submitted, setSubmitted] = useState(initialAddress && (ADDRESS_RE.test(initialAddress) || NAME_RE.test(initialAddress)) ? initialAddress : "");
  const [warning, setWarning] = useState(false);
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
        Most families find out about a crypto wallet only after a death, with no idea what is in it or what to do. Print a one-page letter that lists what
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
  const main = kept.filter((h) => (h.valueNow ?? 0) >= 1 || h.kind === "stake" || h.kind === "sol" || h.kind === "nft").slice(0, 14);
  const stakes = kept.filter((h) => h.kind === "stake");
  const lsts = kept.filter((h) => h.kind === "lst");
  const spam = r.holdings.filter((h) => h.group === "spam");
  const closable = r.emptyAccounts.filter((e) => e.closable);
  const today = longDate(new Date().toISOString().slice(0, 10));
  const site = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <div className="mx-auto max-w-[900px] bg-white px-8 py-8 text-[14px] leading-relaxed text-black print:max-w-none print:px-0 print:py-0">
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

      <header className="border-b-2 border-black pb-3">
        <div className="text-xs tracking-wider uppercase">For my family</div>
        <h1 className="mt-1 font-serif text-3xl font-semibold">If something happens to me: my Solana wallet</h1>
        <p className="mt-2">
          Prepared on {today} with Heirloom. This letter is a map, not a key: it cannot be used to move anything. It is not a will either: it does not decide who
          inherits. The wallet&apos;s public address is:
        </p>
        <p className="mt-1 font-mono text-[13px] break-all">{r.address}</p>
      </header>

      <section className="mt-5">
        <h2 className="font-serif text-xl font-semibold">What it holds today</h2>
        <p className="mt-1">
          About <strong>{usd(r.totals.valueNow, { cents: false })}</strong> in total at today&apos;s prices (not counting junk tokens). Prices change, so use
          Heirloom again when the time comes.
        </p>
        <table className="mt-2 w-full border-collapse text-[13px]">
          <thead>
            <tr className="border-b border-black text-left">
              <th className="py-1">What</th>
              <th className="py-1 text-right">Amount</th>
              <th className="py-1 text-right">About, today</th>
            </tr>
          </thead>
          <tbody className="num">
            {main.map((h: Holding) => (
              <tr key={h.key} className="border-b border-[#ddd]">
                <td className="py-1">
                  {h.kind === "nft"
                    ? h.symbol.trim().toLowerCase() === ".sns"
                      ? `Solana name: ${displayName(h)}`
                      : `Collectible: ${displayName(h)}`
                    : h.kind === "stake" || h.kind === "sol"
                      ? displayName(h)
                      : `${h.name} (${h.symbol})`}
                </td>
                <td className="py-1 text-right">{qty(h.quantity)}</td>
                <td className="py-1 text-right">{h.group === "hard" && h.sale?.usd != null ? usd(h.sale.usd) : usd(h.valueNow)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="mt-5">
        <h2 className="font-serif text-xl font-semibold">Easy to miss</h2>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          {stakes.length > 0 && (
            <li>
              {qtyShort(stakes.reduce((s, h) => s + h.quantity, 0))} SOL is <strong>staked</strong> in {stakes.length} stake account
              {stakes.length === 1 ? "" : "s"}. Some wallet apps show it separately. It has to be unstaked, which takes about two days, before it can be moved.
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
              {spam.length} junk token{spam.length === 1 ? "" : "s"} arrived uninvited. Ignore {spam.length === 1 ? "it" : "them"}: never visit websites they mention or
              &quot;claim&quot; anything.
            </li>
          )}
          <li>Coins on exchanges (Coinbase, Kraken and others) are not in this wallet. List them below.</li>
        </ul>
      </section>

      <section className="mt-5">
        <h2 className="font-serif text-xl font-semibold">When the time comes</h2>
        <ol className="mt-1 list-decimal space-y-1 pl-5">
          <li>Find the recovery phrase (12 or 24 words) at the place written below. Whoever has it controls everything in the wallet.</li>
          <li>Never type it into a website or share it with anyone who contacts you, even if they offer help. No genuine service asks for it.</li>
          <li>
            Go to {site ? <span className="font-mono">{site.replace(/^https?:\/\//, "")}</span> : "Heirloom"}, enter the address above and the date of death: it lists
            and values everything on that date and prints a report for the estate&apos;s lawyer or accountant.
          </li>
          <li>Talk to the estate&apos;s lawyer or accountant before moving anything.</li>
        </ol>
      </section>

      <section className="avoid-break mt-6 space-y-5">
        <h2 className="font-serif text-xl font-semibold">Fill in by hand (not on a computer)</h2>
        {["Where my recovery phrase is kept:", "Who to contact for help:", "Other wallets, hardware wallets and exchange accounts:", "Signed and dated:"].map((l) => (
          <div key={l}>
            <div className="text-[13px] font-medium">{l}</div>
            <div className="mt-6 border-b border-black" />
            <div className="mt-6 border-b border-black" />
          </div>
        ))}
      </section>

      <footer className="mt-6 border-t border-black pt-3 text-[11px]">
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
