"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { SAMPLES } from "@/lib/samples";

const ADDRESS_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const NAME_RE = /^[a-z0-9-_]{1,63}\.sol$/i;
// Things that look like secrets: a recovery phrase (12-24 words, in any language), a keypair file
// (a JSON list of numbers), or a long base58 / hex private key. None of these is ever needed here.
const PHRASE_RE = /^\s*(\p{L}+[\s\u3000]+){11,23}\p{L}+\s*$/u;
const KEY_ARRAY_RE = /^\s*\[?\s*\d{1,3}(\s*,\s*\d{1,3}){31,}\s*\]?\s*$/;
const LONG_BASE58_RE = /^\s*[1-9A-HJ-NP-Za-km-z]{60,}\s*$/;
const LONG_HEX_RE = /^\s*(0x)?[0-9a-fA-F]{64,}\s*$/;

function looksSecret(v: string): boolean {
  return PHRASE_RE.test(v) || KEY_ARRAY_RE.test(v) || LONG_BASE58_RE.test(v) || LONG_HEX_RE.test(v);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function AddressForm() {
  const router = useRouter();
  const [address, setAddress] = useState("");
  const [date, setDate] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [phraseWarning, setPhraseWarning] = useState(false);

  function onAddressChange(v: string) {
    if (looksSecret(v)) {
      // Never keep a pasted recovery phrase or private key in state.
      setAddress("");
      setPhraseWarning(true);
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
    if (date >= todayIso()) {
      setError("Please choose a date before today.");
      return;
    }
    if (date < "2020-03-16") {
      setError("Solana started in March 2020, so the date must be on or after 16 March 2020.");
      return;
    }
    setError(null);
    router.push(`/wallet?address=${encodeURIComponent(a)}&date=${date}`);
  }

  return (
    <form onSubmit={submit} className="space-y-5" noValidate>
      <div>
        <label htmlFor="address" className="block text-sm font-medium text-ink">
          Their Solana wallet address
        </label>
        <p id="address-help" className="mt-1 text-sm text-muted">
          A long string of letters and numbers, or a name ending in .sol. You can usually find it in their wallet app, an exchange withdrawal email, or a note.
        </p>
        <input
          id="address"
          name="address"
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
          name="date"
          type="date"
          min="2020-03-16"
          max={todayIso()}
          aria-describedby="date-help"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          className="mt-2 rounded-lg border border-line bg-card px-4 py-3 text-[15px] shadow-sm focus:border-accent focus:outline-none"
        />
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
