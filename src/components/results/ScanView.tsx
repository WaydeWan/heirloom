"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Attribution } from "@/components/Attribution";
import { buildChecklist } from "@/lib/checklist";
import { loadCached, runScan, saveCached } from "@/lib/client/scanClient";
import { toCsv } from "@/lib/csv";
import { localTime, longDate, timeZoneLabel } from "@/lib/dates";
import { qty, qtyShort, shortAddr, usd } from "@/lib/format";
import { SAMPLES } from "@/lib/samples";
import type { Group, Holding, ScanResult } from "@/lib/types";
import { HoldingRow } from "./HoldingRow";

const GROUP_META: Record<Group, { title: string; blurb: string; tone: string; soft: string; border: string }> = {
  value: {
    title: "Has real value",
    blurb: "Widely traded. These can be sold or moved at about the value shown.",
    tone: "text-value",
    soft: "bg-value-soft",
    border: "border-value/30",
  },
  hard: {
    title: "Hard to sell",
    blurb: "There is a price, but few buyers, or no market at all. The realistic sale value can be much lower than the listed value.",
    tone: "text-hard",
    soft: "bg-hard-soft",
    border: "border-hard/30",
  },
  spam: {
    title: "Spam or scam: don't touch",
    blurb: "Unrequested tokens and collectibles. Don't visit any website they mention and don't \"claim\" anything. Holding them is harmless.",
    tone: "text-spam",
    soft: "bg-spam-soft",
    border: "border-spam/30",
  },
};

type Phase = { step: string; detail?: string };

export function ScanView({ address, date, tz = "UTC", isSample }: { address: string; date: string; tz?: string; isSample: boolean }) {
  const [phases, setPhases] = useState<Phase[]>([]);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<{ message: string; check?: "address" | "date" } | null>(null);
  const started = useRef(false);
  const sample = SAMPLES.find((s) => s.address === address);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const cached = loadCached(address, date, tz);
    if (cached) {
      setResult(cached);
      return;
    }
    // One request per page view. (React's development mode mounts effects twice; the ref above
    // stops the second run, so the request must not be aborted on that first unmount.)
    runScan(
      address,
      date,
      (ev) => {
        if (ev.type === "progress") setPhases((p) => [...p, { step: ev.step, detail: ev.detail }]);
        if (ev.type === "error") setError({ message: ev.message, check: ev.check });
        if (ev.type === "result") {
          saveCached(address, date, ev.result, tz);
          setResult(ev.result);
        }
      },
      undefined,
      tz,
    ).catch(() => setError({ message: "We couldn't reach Heirloom's server. Check your connection and try again." }));
  }, [address, date, tz]);

  if (error) {
    return (
      <div className="mx-auto max-w-3xl px-5 py-16">
        <h1 className="font-serif text-3xl font-semibold">{error.check ? `Please check the ${error.check}` : "We couldn't finish the lookup"}</h1>
        <p className="mt-4 text-lg break-words text-muted">{error.message}</p>
        <Link href="/" className="mt-8 inline-block rounded-lg bg-accent px-5 py-3 text-white">
          Back to the start
        </Link>
      </div>
    );
  }

  if (!result) return <Progress phases={phases} address={address} date={date} />;
  // Only the listed sample addresses are labelled as samples, whatever the URL says.
  void isSample;
  return <Results r={result} isSample={Boolean(sample)} sampleNote={sample?.note} />;
}

function Progress({ phases, address, date }: { phases: Phase[]; address: string; date: string }) {
  const steps = [
    "Reading the wallet on the Solana blockchain",
    "Reading token names and collectibles",
    `Checking what changed after ${longDate(date)}`,
    "Getting today's prices from CoinGecko",
    "Checking for spam and scam tokens",
    `Looking up prices on ${longDate(date)}`,
  ];
  // Steps arrive in order; count only the known ones (a ".sol" lookup adds an extra first event).
  const doneCount = steps.filter((s) => phases.some((p) => p.step === s)).length;
  return (
    <div className="mx-auto max-w-2xl px-5 py-16" aria-live="polite">
      <h1 className="font-serif text-3xl font-semibold">Looking through the wallet…</h1>
      <p className="mt-2 text-muted">
        Wallet <span className="font-mono">{shortAddr(address, 6)}</span>. This usually takes 10 to 40 seconds. Nothing is changed in the wallet; Heirloom
        only reads public information.
      </p>
      <ol className="mt-8 space-y-3">
        {steps.map((s, i) => {
          const state = i < doneCount - 1 ? "done" : i === doneCount - 1 ? "active" : "todo";
          return (
            <li key={s} className="flex items-center gap-3 text-[15px]">
              <span
                className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs ${
                  state === "done" ? "bg-value text-white" : state === "active" ? "animate-pulse bg-accent text-white" : "border border-line text-muted"
                }`}
                aria-hidden
              >
                {state === "done" ? "✓" : i + 1}
              </span>
              <span className={state === "todo" ? "text-muted" : "text-ink"}>{s}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

// Long lists show their first rows; the rest open with one click. "Has real value" always shows everything.
const LIST_LIMIT: Record<Group, number> = { value: Infinity, hard: 10, spam: 6 };

function Results({ r, isSample, sampleNote }: { r: ScanResult; isSample: boolean; sampleNote?: string }) {
  const [expanded, setExpanded] = useState<Partial<Record<Group, boolean>>>({});
  const dodLabel = longDate(r.dateOfDeath);
  const checklist = useMemo(() => buildChecklist(r), [r]);
  const groups: Group[] = ["value", "hard", "spam"];
  const byGroup = (g: Group) => r.holdings.filter((h) => h.group === g);
  const stakes = r.holdings.filter((h) => h.kind === "stake" && h.quantity > 0);
  const signed = r.ownerActivityAfterDate?.signedByOwner ?? 0;
  const signedCheckPartial = Boolean(r.ownerActivityAfterDate?.incomplete);
  const closable = r.emptyAccounts.filter((e) => e.closable);
  // The biggest quantity changes after the date (spam left out), by today's value of the change.
  const changesSince = r.holdings
    .filter((h) => h.group !== "spam" && h.quantityAtDate !== null && Math.abs(h.quantity - h.quantityAtDate) > 1e-9)
    .map((h) => {
      const delta = h.quantity - (h.quantityAtDate as number);
      const unit = h.priceNow.usd ?? h.priceAtDate.usd ?? 0;
      const label = h.kind === "sol" ? "SOL" : h.symbol;
      return {
        key: h.key,
        weight: Math.abs(delta) * unit,
        text: delta < 0 ? `${qtyShort(-delta)} ${label} left the wallet` : `${qtyShort(delta)} ${label} arrived`,
      };
    })
    .filter((c) => c.weight >= 1)
    .sort((a, b) => b.weight - a.weight)
    .slice(0, 4);
  // A lookup by .sol name keeps the name, so the report says how the wallet was found.
  const reportHref = `/report?address=${encodeURIComponent(r.inputName ?? r.address)}&date=${r.dateOfDeath}&tz=${encodeURIComponent(r.timeZone ?? "UTC")}`;

  function downloadCsv() {
    const blob = new Blob([toCsv(r)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `heirloom-${r.address.slice(0, 6)}-${r.dateOfDeath}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mx-auto max-w-5xl px-5 pt-8">
      {isSample && (
        <div className="mb-6 rounded-lg border border-accent/30 bg-accent-soft px-4 py-3 text-sm text-ink">
          <strong>Sample wallet.</strong> {sampleNote ?? "A public organisation's address, used to show how Heirloom works."} The date is an example, not a
          real date of death.
        </div>
      )}

      <section className="flex flex-wrap items-end justify-between gap-6">
        <div>
          <p className="text-sm text-muted">
            Wallet{" "}
            <span className="font-mono text-ink" title={r.address}>
              {r.inputName ? `${r.inputName} (${shortAddr(r.address, 5)})` : shortAddr(r.address, 6)}
            </span>
          </p>
          <h1 className="mt-1 font-serif text-3xl font-semibold tracking-tight md:text-4xl">What this wallet holds</h1>
        </div>
        <div className="no-print flex flex-wrap gap-3">
          <Link href={reportHref} className="rounded-lg bg-accent px-5 py-2.5 text-[15px] font-medium text-white shadow-sm hover:bg-accent/90">
            Printable report
          </Link>
          <button onClick={downloadCsv} className="rounded-lg border border-line bg-card px-5 py-2.5 text-[15px] text-ink shadow-sm hover:border-accent">
            Download spreadsheet
          </button>
        </div>
      </section>

      <section className="mt-6 grid gap-4 md:grid-cols-2">
        <BigNumber
          label={`Worth on ${dodLabel}`}
          value={r.rebuild.complete ? r.totals.valueAtDate : null}
          note={
            r.rebuild.complete
              ? [
                  `Value at the end of that day (${timeZoneLabel(r.timeZone)}), from the quantities held then, excluding spam.`,
                  r.totals.unpricedAtDateCount > 0
                    ? `${r.totals.unpricedAtDateCount} item${r.totals.unpricedAtDateCount === 1 ? " is" : "s are"} not included: no price for that day, or not known to be held then.`
                    : "",
                ]
                  .filter(Boolean)
                  .join(" ")
              : r.rebuild.reason === "too-much-activity"
                ? "Not worked out: the wallet had too much activity after that date to rebuild what it held then. Each item still shows its price on that date."
                : "Not worked out this time: part of the wallet's history could not be read. Run the lookup again in a minute."
          }
        />
        <BigNumber label="Worth today" value={r.totals.valueNow} note="Today's prices, using realistic sale values for hard-to-sell items, excluding spam." />
      </section>

      <p className="mt-2 text-xs text-muted">
        Prices: data provided by{" "}
        <a className="underline underline-offset-2" href="https://www.coingecko.com" target="_blank" rel="noreferrer">
          CoinGecko
        </a>
        ; on-chain data provided by{" "}
        <a className="underline underline-offset-2" href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">
          GeckoTerminal
        </a>
        .
      </p>

      <section className="mt-4 grid gap-3 sm:grid-cols-3">
        {groups.map((g) => {
          const m = GROUP_META[g];
          const t = r.totals.byGroup[g];
          return (
            <a key={g} href={`#group-${g}`} className={`rounded-xl border ${m.border} ${m.soft} px-4 py-3 hover:shadow-sm`}>
              <div className={`text-sm font-semibold ${m.tone}`}>{m.title}</div>
              <div className="num mt-1 text-[15px] text-ink">
                {t.count} item{t.count === 1 ? "" : "s"}
                {g !== "spam" && r.rebuild.complete ? (t.atDate > 0 ? ` · ${usd(t.atDate, { cents: false })} on the date` : " · no price on the date") : ""}
              </div>
            </a>
          );
        })}
      </section>

      {r.inputName && (
        <section className="mt-6">
          <Alert tone="accent" title={`Looked up ${r.inputName}`}>
            Heirloom used the wallet that owns {r.inputName} today. If the name changed hands after {dodLabel}, enter the wallet address itself instead.
          </Alert>
        </section>
      )}

      {r.pricesIncomplete && (
        <section className="mt-6">
          <Alert tone="spam" title="Some prices could not be loaded">
            The price service did not answer for every item, so some values are missing and the totals are too low.{" "}
            <button onClick={() => window.location.reload()} className="font-medium underline underline-offset-2">
              Run the lookup again
            </button>{" "}
            in a minute.
          </Alert>
        </section>
      )}

      {changesSince.length > 0 && (
        <section className="mt-6">
          <Alert tone="accent" title={`What changed after ${dodLabel}`}>
            {changesSince.map((c, i) => (
              <span key={c.key}>
                {i > 0 ? (i === changesSince.length - 1 ? " and " : ", ") : ""}
                {c.text}
              </span>
            ))}
            . Heirloom rebuilt what the wallet held on that date from its transaction history, so the values on that date use the quantities it held then.
            {r.programControlled
              ? " This address is controlled by a program (here, a DAO's governance), not by a personal key, so money can leave it without anyone signing with its key; that is why there is no warning about the wallet being used."
              : ""}
          </Alert>
        </section>
      )}

      {(signed > 0 || stakes.length > 0 || closable.length > 0) && (
        <section className="mt-6 space-y-3">
          {signed > 0 && (
            <Alert tone="spam" title={`This wallet was used after ${dodLabel}`}>
              {signedCheckPartial ? "At least " : ""}
              {signed} transaction{signed === 1 ? " was" : "s were"} signed with this wallet&apos;s key after the date of death. If the family or executor
              did not do this, someone else may have the recovery phrase. Tell the estate&apos;s lawyer straight away.
            </Alert>
          )}
          {signed === 0 && signedCheckPartial && !r.programControlled && (
            <Alert tone="accent" title="Use of the wallet's key could only be partly checked">
              The wallet had too many transactions after {dodLabel} to check them all. None of the most recent ones were signed with its key, but Heirloom cannot
              rule out earlier use. If that matters, ask an adviser to review the full history.
            </Alert>
          )}
          {stakes.length > 0 && (
            <Alert tone="accent" title={`${qty(stakes.reduce((s, h) => s + h.quantity, 0))} SOL is in stake accounts`}>
              {stakes.some((h) => h.stake?.state === "active" || h.stake?.state === "activating")
                ? "Staked SOL is easy to miss: many wallet apps show it separately, and it has to be unstaked before it can be moved. See the next steps below."
                : stakes.some((h) => h.stake?.state === "deactivating")
                  ? "Stake accounts are easy to miss: many wallet apps show them separately. This SOL is already being unstaked; see the next steps below."
                  : stakes.every((h) => h.stake?.walletCanWithdraw && !h.stake.lockedUntil)
                    ? "Stake accounts are easy to miss: many wallet apps show them separately. This SOL is no longer staked, so it can be withdrawn without waiting; see the next steps below."
                    : "Stake accounts are easy to miss: many wallet apps show them separately. This SOL is no longer staked, but a lockup or a different withdraw authority applies to some of it; see the next steps below."}
            </Alert>
          )}
          {closable.length > 0 && (
            <Alert tone="value" title={`${r.totals.reclaimableRentSol.toFixed(4)} SOL can be reclaimed from ${closable.length} empty account${closable.length === 1 ? "" : "s"}`}>
              Each token account holds a small SOL deposit. Closing empty ones returns it.{" "}
              <Link href={`/cleanup?address=${r.address}`} className="underline underline-offset-2">
                See the optional clean-up
              </Link>
              .
            </Alert>
          )}
        </section>
      )}

      {groups.map((g) => {
        const list = byGroup(g);
        if (list.length === 0) return null;
        const m = GROUP_META[g];
        return (
          <section key={g} id={`group-${g}`} className="mt-10 scroll-mt-6">
            <h2 className={`font-serif text-2xl font-semibold ${m.tone}`}>{m.title}</h2>
            <p className="mt-1 text-[15px] text-muted">{m.blurb}</p>
            <div className="mt-4 overflow-hidden rounded-xl border border-line bg-card shadow-sm">
              <div className="hidden grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_1.25rem] gap-x-4 border-b border-line bg-paper/60 px-4 py-2 text-xs font-medium tracking-wide text-muted uppercase sm:grid">
                <span>Item</span>
                <span className="text-right">Quantity today</span>
                <span className="text-right">Value on {dodLabel}</span>
                <span className="text-right">Value today</span>
                <span />
              </div>
              {(expanded[g] ? list : list.slice(0, LIST_LIMIT[g])).map((h: Holding) => (
                <HoldingRow key={h.key} h={h} epochEndsInHours={r.epoch?.endsInHours ?? null} dodLabel={dodLabel} />
              ))}
              {!expanded[g] && list.length > LIST_LIMIT[g] && (
                <button
                  type="button"
                  onClick={() => setExpanded((e) => ({ ...e, [g]: true }))}
                  className="w-full border-t border-line px-4 py-3 text-left text-sm font-medium text-accent hover:bg-paper"
                >
                  Show all {list.length} ({list.length - LIST_LIMIT[g]} more
                  {g === "spam"
                    ? ", all to leave alone"
                    : list.slice(LIST_LIMIT[g]).every((h) => h.kind === "nft" && h.priceNow.usd === null)
                      ? ", all collectibles with no market"
                      : ""}
                  )
                </button>
              )}
            </div>
            <p className="mt-2 text-xs text-muted">
              Click any row to see why it is in this group and where each price came from. Prices: data provided by{" "}
              <a className="underline underline-offset-2" href="https://www.coingecko.com" target="_blank" rel="noreferrer">
                CoinGecko
              </a>
              ; on-chain data provided by{" "}
              <a className="underline underline-offset-2" href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">
                GeckoTerminal
              </a>
              .
            </p>
          </section>
        );
      })}

      {r.emptyAccounts.length > 0 && (
        <section className="mt-10">
          <h2 className="font-serif text-2xl font-semibold text-ink">Deposits you can get back</h2>
          <p className="mt-1 text-[15px] text-muted">
            {r.emptyAccounts.length} empty token account{r.emptyAccounts.length === 1 ? "" : "s"}. Closing{" "}
            {closable.length === r.emptyAccounts.length ? "them" : `${closable.length} of them`} returns {r.totals.reclaimableRentSol.toFixed(4)} SOL
            to the wallet.
          </p>
        </section>
      )}

      <section className="mt-12 rounded-xl border border-line bg-card p-6 shadow-sm">
        <h2 className="font-serif text-2xl font-semibold">What to do next</h2>
        <ol className="mt-4 space-y-4">
          {checklist.map((c, i) => (
            <li key={c.id} className="flex gap-4">
              <span className="num mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-sm font-semibold text-accent">
                {i + 1}
              </span>
              <div>
                <div className="font-medium text-ink">{c.title}</div>
                <p className="mt-0.5 text-[15px] leading-relaxed text-ink/85">{c.body}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="mt-10 grid gap-6 text-sm text-muted md:grid-cols-2">
        <div>
          <h3 className="font-medium text-ink">How these numbers were made</h3>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            <li>
              {r.rebuild.complete
                ? `Quantities on ${dodLabel} are rebuilt from the wallet's transactions after that date.`
                : `What the wallet held on ${dodLabel} could not be rebuilt, so no values are given for that date; each item's price on that date is still listed.`}
            </li>
            <li>
              Prices on the date are the last CoinGecko price, or the last on-chain closing price, before the end of that day (
              {localTime(Date.parse(r.dateCutoff) / 1000, r.timeZone ?? "UTC")} {timeZoneLabel(r.timeZone)}).
            </li>
            {r.caveats.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
        <div>
          <h3 className="font-medium text-ink">Data sources</h3>
          <ul className="mt-2 space-y-1">
            {r.sources.map((s) => (
              <li key={s.name}>
                <a className="underline decoration-line underline-offset-2" href={s.url} target="_blank" rel="noreferrer">
                  {s.name}
                </a>
              </li>
            ))}
          </ul>
          <div className="mt-3">
            <Attribution compact />
          </div>
          <p className="mt-2 text-xs">Generated {new Date(r.generatedAt).toUTCString()}.</p>
        </div>
      </section>
    </div>
  );
}

function BigNumber({ label, value, note }: { label: string; value: number | null; note: string }) {
  return (
    <div className="rounded-xl border border-line bg-card px-6 py-5 shadow-sm">
      <div className="text-sm text-muted">{label}</div>
      <div className="num mt-1 font-serif text-4xl font-semibold tracking-tight text-ink">
        {value === null ? <span className="text-muted">Not known</span> : usd(value, { cents: value < 100 })}
      </div>
      <div className="mt-1 text-xs text-muted">{note}</div>
    </div>
  );
}

function Alert({ tone, title, children }: { tone: "spam" | "accent" | "value"; title: string; children: React.ReactNode }) {
  const cls = tone === "spam" ? "border-spam/30 bg-spam-soft" : tone === "value" ? "border-value/30 bg-value-soft" : "border-accent/30 bg-accent-soft";
  const tcls = tone === "spam" ? "text-spam" : tone === "value" ? "text-value" : "text-accent";
  return (
    <div className={`rounded-xl border ${cls} px-5 py-4`} role={tone === "spam" ? "alert" : undefined}>
      <div className={`font-semibold ${tcls}`}>{title}</div>
      <p className="mt-1 text-[15px] leading-relaxed text-ink">{children}</p>
    </div>
  );
}
