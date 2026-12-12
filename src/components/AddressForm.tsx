"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { isValidTimeZone, timeZoneLabel } from "@/lib/dates";
import { SAMPLES } from "@/lib/samples";
import { looksSecret } from "@/lib/secrets";

const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const NAME_RE = /^[a-z0-9-_]{1,63}\.sol$/i;
/** Today's date (YYYY-MM-DD) as the wall clock shows it in a time zone. */
function todayIn(tz: string): string {
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}
/** The latest date the picker offers: yesterday there, the last day that has fully ended. */
function latestIn(tz: string): string {
  const [y, m, d] = todayIn(tz).split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d - 1)).toISOString().slice(0, 10);
}
function zoneName(tz: string): string {
  return tz.startsWith("Etc/") ? timeZoneLabel(tz) : tz.replace(/_/g, " ");
}

export function AddressForm() {
  const router = useRouter();
  const [address, setAddress] = useState("");
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [phraseWarning, setPhraseWarning] = useState(false);
  // Where the person died: the day is valued as it ended there. Starts as this computer's time zone.
  const [tz, setTz] = useState("UTC");
  const [zones, setZones] = useState<string[]>(["UTC"]);
  useEffect(() => {
    // A browser that cannot tell its time zone reports none, or a name like "Etc/Unknown".
    const detected = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const local = detected && isValidTimeZone(detected) ? detected : "UTC";
    let all: string[] = [];
    try {
      all = (Intl as unknown as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
    } catch {
      all = [];
    }
    setZones([...new Set([local, "UTC", ...all])]);
    setTz(local);
  }, []);

  function onAddressChange(v: string) {
    if (looksSecret(v)) {
      // Never keep a pasted recovery phrase or private key in state.
      setAddress("");
      setPhraseWarning(true);
      setError(null);
      return;
    }
    setPhraseWarning(false);
    setAddress(v);
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const a = address.trim();
    if (!ADDRESS_RE.test(a) && !NAME_RE.test(a)) {
      setError("That doesn't look like a Solana wallet address. It is 32 to 44 letters and numbers, or a name ending in .sol.");
      return;
    }
    if (!date) {
      setError("Please enter the date of death.");
      return;
    }
    if (date > latestIn(tz)) {
      setError("Please choose a date that has already ended in that time zone.");
      return;
    }
    if (date < "2020-03-16") {
      setError("Solana started in March 2020, so the date must be on or after 16 March 2020.");
      return;
    }
    setError(null);
    router.push(`/wallet?address=${encodeURIComponent(a)}&date=${date}&tz=${encodeURIComponent(tz)}`);
  }

  return (
    <form onSubmit={submit} action="#" className="space-y-5" noValidate>
      <div>
        <label htmlFor="address" className="block text-sm font-medium text-ink">
          Their Solana wallet address
        </label>
        <p id="address-help" className="mt-1 text-sm text-muted">
          A long string of letters and numbers, or a name ending in .sol. You can usually find it in their wallet app, an exchange withdrawal email, or a note.
        </p>
        {/* No name attributes: if the form were ever submitted without this page's script (slow network,
            scripts off), the browser would put named fields in the URL. */}
        <input
          id="address"
          autoComplete="off"
          spellCheck={false}
          aria-describedby="address-help"
          value={address}
          onChange={(e) => onAddressChange(e.target.value)}
          placeholder="Paste the wallet address or .sol name"
          className="mt-2 w-full rounded-lg border border-line bg-card px-4 py-3 font-mono text-[15px] shadow-sm placeholder:text-muted/60 focus:border-accent focus:outline-none"
        />
        {phraseWarning && (
          <div role="alert" className="mt-3 rounded-lg border border-spam/40 bg-spam-soft px-4 py-3 text-sm text-spam">
            <strong>That looks like a recovery phrase or a private key, so we cleared it.</strong> Never type or paste these into any website, including
            this one. Heirloom only needs the public wallet address.
          </div>
        )}
      </div>
      <div>
        <label htmlFor="date" className="block text-sm font-medium text-ink">
          Date of death
        </label>
        <p id="date-help" className="mt-1 text-sm text-muted">
          Used to value everything as it was on that day, as many estates require.
        </p>
        <input
          id="date"
          type="date"
          min="2020-03-16"
          max={latestIn(tz)}
          aria-describedby="date-help"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="mt-2 rounded-lg border border-line bg-card px-4 py-3 text-[15px] shadow-sm focus:border-accent focus:outline-none"
        />
      </div>
      <div>
        <label htmlFor="tz" className="block text-sm font-medium text-ink">
          Time zone where they died
        </label>
        <p id="tz-help" className="mt-1 text-sm text-muted">
          The day is valued as it ended there. Your device&apos;s time zone is filled in; change it if that was somewhere else.
        </p>
        <select
          id="tz"
          value={tz}
          onChange={(e) => setTz(e.target.value)}
          aria-describedby="tz-help"
          className="mt-2 w-full max-w-sm rounded-lg border border-line bg-card px-4 py-3 text-[15px] shadow-sm focus:border-accent focus:outline-none"
        >
          {zones.map((z) => (
            <option key={z} value={z}>
              {zoneName(z)}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p role="alert" className="text-sm text-spam">
          {error}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-4">
        <button type="submit" className="rounded-lg bg-accent px-6 py-3 text-[15px] font-medium text-white shadow-sm hover:bg-accent/90">
          Show me what&apos;s in the wallet
        </button>
        {SAMPLES.map((s) => (
          <button
            key={s.address}
            type="button"
            onClick={() => router.push(`/wallet?address=${s.address}&date=${s.date}&sample=1`)}
            className="text-sm text-accent underline underline-offset-4 hover:text-ink"
            title={s.note}
          >
            Or try a sample wallet
          </button>
        ))}
      </div>
    </form>
  );
}
