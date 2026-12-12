"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Attribution, Disclaimer } from "@/components/Attribution";
import { buildChecklist } from "@/lib/checklist";
import { loadCached, runScan, saveCached } from "@/lib/client/scanClient";
import { endsAtMidnightUtc, localTime, longDate, timeZoneLabel } from "@/lib/dates";
import { dateTime, price, qty, shortAddr, SOURCE_LABEL, usd } from "@/lib/format";
import { SAMPLES } from "@/lib/samples";
import type { Holding, ScanResult } from "@/lib/types";

export function ReportView({ address, date, tz = "UTC" }: { address: string; date: string; tz?: string }) {
  const [r, setR] = useState<ScanResult | null>(null);
  const [status, setStatus] = useState("Preparing the report…");
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const cached = loadCached(address, date, tz);
    if (cached) {
      setR(cached);
      return;
    }
    runScan(
      address,
      date,
      (ev) => {
        if (ev.type === "progress") setStatus(ev.step + "…");
        if (ev.type === "error") setStatus(ev.message);
        if (ev.type === "result") {
          saveCached(address, date, ev.result, tz);
          setR(ev.result);
        }
      },
      undefined,
      tz,
    ).catch(() => setStatus("Could not reach the server."));
  }, [address, date, tz]);

  if (!r) return <div className="mx-auto max-w-3xl px-5 py-16 text-lg text-muted">{status}</div>;

  const dod = longDate(r.dateOfDeath);
  const cutoffUnix = Math.floor(Date.parse(r.dateCutoff) / 1000);
  const zone = timeZoneLabel(r.timeZone);
  // Which on-chain candles the date prices come from (see scan.ts): daily ones fit only a day that ends at midnight UTC.
  const utcDay = endsAtMidnightUtc(cutoffUnix);
  const sample = SAMPLES.find((s) => s.address === r.address);
  const kept = r.holdings.filter((h) => h.group !== "spam");
  const spam = r.holdings.filter((h) => h.group === "spam");
  const changed = r.holdings.filter((h) => h.changes.length > 0);
  const checklist = buildChecklist(r);

  return (
    <div className="mx-auto max-w-[1000px] bg-white px-8 py-8 text-[13.5px] leading-snug text-black print:max-w-none print:px-0 print:py-0">
      <div className="no-print mb-6 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-paper px-4 py-3 text-sm">
        <span>This page is laid out for printing. Use “Print” and choose “Save as PDF” to keep a copy.</span>
        <span className="flex gap-3">
          <Link href={`/wallet?address=${encodeURIComponent(r.inputName ?? r.address)}&date=${r.dateOfDeath}&tz=${encodeURIComponent(r.timeZone ?? "UTC")}`} className="underline">
            Back
          </Link>
          <button onClick={() => window.print()} className="rounded-md bg-accent px-4 py-1.5 text-white">
            Print / Save as PDF
          </button>
        </span>
      </div>

      <header className="border-b-2 border-black pb-3">
        <div className="text-xs tracking-wider uppercase">Estate inventory · Solana wallet</div>
        <h1 className="mt-1 font-serif text-3xl font-semibold">Digital asset inventory and valuation</h1>
        <table className="mt-3 w-full text-[12.5px]">
          <tbody>
            {sample && <Row k="Sample" v={`${sample.note} The date below is an example, not a real date of death.`} />}
            <Row k="Wallet address" v={<span className="font-mono break-all">{r.address}</span>} />
            {r.inputName && (
              <Row
                k="Name"
                v={`${r.inputName}. The wallet was found from this name: it is the wallet that owns the name today. If the name changed hands after the date of death, this may not be the person's wallet.`}
              />
            )}
            <Row
              k="Date of death"
              v={`${dod}. Values are as of the end of that day where the person died: ${localTime(cutoffUnix, r.timeZone ?? "UTC")} ${zone}${zone === "UTC" ? "" : ` (${localTime(cutoffUnix, "UTC")} UTC)`}.`}
            />
            <Row k="Report generated" v={`${dateTime(r.generatedAt)} with Heirloom`} />
            <Row k="Blockchain" v="Solana mainnet. All figures in US dollars." />
            <Row k="Price data" v="Data provided by CoinGecko (coingecko.com/en/api). On-chain data provided by GeckoTerminal (geckoterminal.com)." />
          </tbody>
        </table>
      </header>

      <section className="avoid-break mt-5">
        <h2 className="font-serif text-xl font-semibold">1. Summary</h2>
        <table className="mt-2 w-full border-collapse text-[12.5px]">
          <thead>
            <tr className="border-b border-black text-left">
              <th className="py-1">Group</th>
              <th className="py-1 text-right">Items</th>
              <th className="py-1 text-right">Value on {dod}</th>
              <th className="py-1 text-right">Value today</th>
            </tr>
          </thead>
          <tbody className="num">
            {!r.rebuild.complete && (
              <tr>
                <td colSpan={4} className="py-1 text-[11.5px] font-semibold">
                  What the wallet held on {dod} could not be rebuilt
                  {r.rebuild.reason === "too-much-activity" ? " (too much activity after that date)" : " (part of its history could not be read)"}, so no values are given
                  for that date. Each holding&apos;s price on that date is listed in section 2.
                </td>
              </tr>
            )}
            {r.rebuild.complete && r.totals.unpricedAtDateCount > 0 && (
              <tr>
                <td colSpan={4} className="py-1 text-[11.5px] text-[#555]">
                  {r.totals.unpricedAtDateCount} item{r.totals.unpricedAtDateCount === 1 ? " is" : "s are"} not included in the values on that date: no price for
                  that day, or not known to be held then.
                </td>
              </tr>
            )}
            <SumRow label="Has real value" t={r.totals.byGroup.value} atDateKnown={r.rebuild.complete} />
            <SumRow label="Hard to sell (today: realistic sale value)" t={r.totals.byGroup.hard} atDateKnown={r.rebuild.complete} />
            <tr className="border-t border-black font-semibold">
              <td className="py-1">Total (excluding spam)</td>
              <td className="py-1 text-right">{r.totals.byGroup.value.count + r.totals.byGroup.hard.count}</td>
              <td className="py-1 text-right">{r.rebuild.complete ? usd(r.totals.valueAtDate) : "not known"}</td>
              <td className="py-1 text-right">{usd(r.totals.valueNow)}</td>
            </tr>
            <tr className="text-[#555]">
              <td className="py-1">Spam or scam items (not counted)</td>
              <td className="py-1 text-right">{r.totals.byGroup.spam.count}</td>
              <td className="py-1 text-right">—</td>
              <td className="py-1 text-right">—</td>
            </tr>
          </tbody>
        </table>
        {r.totals.reclaimableRentSol > 0 && (
          <p className="mt-2">
            In addition, {r.emptyAccounts.filter((e) => e.closable).length} empty token accounts hold {r.totals.reclaimableRentSol.toFixed(6)} SOL of
            refundable deposits (rent), which can be reclaimed by closing them.
          </p>
        )}
        {(r.ownerActivityAfterDate?.signedByOwner ?? 0) > 0 && (
          <p className="mt-2 font-semibold">
            Warning: {r.ownerActivityAfterDate!.incomplete ? "at least " : ""}
            {r.ownerActivityAfterDate!.signedByOwner} transaction{r.ownerActivityAfterDate!.signedByOwner === 1 ? " was" : "s were"} signed with this
            wallet&apos;s key after the date of death.
          </p>
        )}
        {(r.ownerActivityAfterDate?.signedByOwner ?? 0) === 0 && r.ownerActivityAfterDate?.incomplete && !r.programControlled && (
          <p className="mt-2">
            Use of the wallet&apos;s key after the date of death could only be partly checked: none of the most recent transactions were signed with it, but
            there were too many to check them all.
          </p>
        )}
      </section>

      <section className="mt-6">
        <h2 className="font-serif text-xl font-semibold">2. Holdings</h2>
        <table className="mt-2 w-full border-collapse text-[11.5px]">
          <thead>
            <tr className="border-b border-black text-left align-bottom">
              <th className="py-1 pr-2">#</th>
              <th className="py-1 pr-2">Asset</th>
              <th className="py-1 pr-2 text-right">Qty on date</th>
              <th className="py-1 pr-2 text-right">Price on date</th>
              <th className="py-1 pr-2 text-right">Value on date</th>
              <th className="py-1 pr-2 text-right">Qty today</th>
              <th className="py-1 pr-2 text-right">Price today</th>
              <th className="py-1 text-right">Value today</th>
            </tr>
          </thead>
          <tbody className="num">
            {kept.map((h, i) => (
              <HoldingRows key={h.key} h={h} i={i + 1} />
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-[#444]">
          Price sources are given under each asset. For hard-to-sell items, the realistic sale value is an estimate of what selling the whole holding at once
          would bring; the listed value is quantity × price.
        </p>
      </section>

      {spam.length > 0 && (
        <section className="mt-6">
          <h2 className="font-serif text-xl font-semibold">3. Spam or scam items (no value, not counted)</h2>
          <table className="mt-2 w-full border-collapse text-[11.5px]">
            <thead>
              <tr className="border-b border-black text-left">
                <th className="py-1 pr-2">Item</th>
                <th className="py-1 pr-2">Address</th>
                <th className="py-1">Why it is flagged</th>
              </tr>
            </thead>
            <tbody>
              {spam.map((h) => (
                <tr key={h.key} className="avoid-break border-b border-[#ddd] align-top">
                  <td className="py-1 pr-2">{h.name}</td>
                  <td className="py-1 pr-2 font-mono">{shortAddr(h.mint ?? h.accounts[0] ?? "", 5)}</td>
                  <td className="py-1">{h.reasons.slice(1, 3).join(" ")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {changed.length > 0 && (
        <section className="avoid-break mt-6">
          <h2 className="font-serif text-xl font-semibold">4. Changes after the date of death</h2>
          <ul className="mt-2 space-y-0.5 text-[12px]">
            {changed.flatMap((h) =>
              h.changes.slice(0, 20).map((c) => (
                <li key={h.key + c.signature} className="num">
                  {dateTime(c.at)} · {h.name}: {c.delta > 0 ? "+" : ""}
                  {qty(c.delta)} · tx {shortAddr(c.signature, 6)}
                </li>
              )),
            )}
          </ul>
        </section>
      )}

      <section className="avoid-break mt-6">
        <h2 className="font-serif text-xl font-semibold">5. Method and limitations</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-[12px]">
          <li>
            Holdings were read directly from the Solana blockchain: SOL balance, SPL and Token-2022 token accounts, native stake accounts where this wallet is
            the staker or withdrawer, and collectibles.
          </li>
          <li>
            {r.rebuild.complete
              ? `Quantities on ${dod} were rebuilt by reversing every balance change in the wallet's transactions after the end of that day.`
              : `Quantities on ${dod} could not be rebuilt (too much activity or missing history), so no values are given for that date; prices on that date are listed.`}{" "}
            Staked SOL includes staking rewards earned after the date.
          </li>
          <li>
            Prices on the date: for coins listed on CoinGecko, the last CoinGecko hourly price at or before the end of that day ({zone}), checked against the
            token&apos;s on-chain {utcDay ? "daily" : "hourly"} close then (when they differ by more than 5%, the on-chain close is used and both are noted); for
            other tokens, the token&apos;s last GeckoTerminal {utcDay ? "daily" : "hourly"} close before the end of that day; for collectibles, the CoinGecko
            collection floor price. Values on the date use market prices; values today for hard-to-sell items use the realistic sale value.
          </li>
          <li>
            Groups: &quot;spam&quot; uses the token&apos;s name, market data, CoinGecko security data and when it arrived; &quot;hard to sell&quot; uses pool
            liquidity to estimate a realistic sale value. Reasons are given per item in Heirloom.
          </li>
          {r.caveats.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
      </section>

      <section className="avoid-break mt-6">
        <h2 className="font-serif text-xl font-semibold">6. Next steps (summary)</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-[12px]">
          {checklist.map((c) => (
            <li key={c.id}>
              <strong>{c.title}.</strong> {c.body}
            </li>
          ))}
        </ol>
      </section>

      <footer className="avoid-break mt-6 border-t border-black pt-3 text-[11px]">
        <p className="font-medium">Sources</p>
        <ul className="mt-1">
          {r.sources.map((s) => (
            <li key={s.name}>
              {s.name}: {s.url}
            </li>
          ))}
        </ul>
        <div className="mt-2">
          <Attribution compact />
        </div>
        <div className="mt-2">
          <Disclaimer />
        </div>
      </footer>
    </div>
  );
}

function Row({ k, v }: { k: string; v: React.ReactNode }) {
  return (
    <tr>
      <td className="w-40 py-0.5 pr-3 align-top text-[#444]">{k}</td>
      <td className="py-0.5">{v}</td>
    </tr>
  );
}

function SumRow({ label, t, atDateKnown }: { label: string; t: { now: number; atDate: number; count: number }; atDateKnown: boolean }) {
  return (
    <tr className="border-b border-[#ddd]">
      <td className="py-1">{label}</td>
      <td className="py-1 text-right">{t.count}</td>
      <td className="py-1 text-right">{atDateKnown ? usd(t.atDate) : "—"}</td>
      <td className="py-1 text-right">{usd(t.now)}</td>
    </tr>
  );
}

function HoldingRows({ h, i }: { h: Holding; i: number }) {
  const isName = h.kind === "nft" && h.symbol.trim().toLowerCase() === ".sns";
  const label =
    h.kind === "stake"
      ? `Staked SOL (stake account ${shortAddr(h.accounts[0], 4)})`
      : isName
        ? `${h.name}.sol (Solana name)`
        : `${h.name}${h.symbol && h.kind !== "sol" && !h.name.includes(`(${h.symbol})`) ? ` (${h.symbol})` : ""}`;
  const groupLabel = h.group === "value" ? "Has real value" : "Hard to sell";
  return (
    <>
      <tr className="avoid-break border-t border-[#ccc] align-top">
        <td className="pt-1 pr-2">{i}</td>
        <td className="pt-1 pr-2">
          <div className="font-medium">{label}</div>
          <div className="text-[10.5px] text-[#555]">
            {groupLabel}
            {h.mint ? ` · ${shortAddr(h.mint, 6)}` : ""}
          </div>
        </td>
        <td className="pt-1 pr-2 text-right">{h.quantityAtDate === null ? "?" : qty(h.quantityAtDate)}</td>
        <td className="pt-1 pr-2 text-right">{price(h.priceAtDate.usd)}</td>
        <td className="pt-1 pr-2 text-right">{usd(h.valueAtDate)}</td>
        <td className="pt-1 pr-2 text-right">{qty(h.quantity)}</td>
        <td className="pt-1 pr-2 text-right">{price(h.priceNow.usd)}</td>
        <td className="pt-1 text-right">
          {usd(h.valueNow)}
          {h.group === "hard" && h.sale?.usd != null && h.valueNow != null && h.sale.usd < h.valueNow * 0.999 && (
            <div className="text-[10.5px] text-[#555]">sale ≈ {usd(h.sale.usd)}</div>
          )}
        </td>
      </tr>
      <tr className="avoid-break align-top">
        <td />
        <td colSpan={7} className="pb-1.5 text-[10.5px] text-[#555]">
          On date: {SOURCE_LABEL[h.priceAtDate.source]}
          {h.priceAtDate.at ? `, ${dateTime(h.priceAtDate.at)}` : ""}
          {h.priceAtDate.note ? ` (${h.priceAtDate.note.replace(/\.$/, "")})` : ""}. Today: {SOURCE_LABEL[h.priceNow.source]}
          {h.priceNow.at ? `, ${dateTime(h.priceNow.at)}` : ""}. Quantity on date: {h.quantityAtDateMethod}.
        </td>
      </tr>
    </>
  );
}
