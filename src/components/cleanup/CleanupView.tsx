"use client";

import dynamic from "next/dynamic";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { LAMPORTS_PER_SOL, PublicKey, type ParsedAccountData, type TransactionInstruction } from "@solana/web3.js";
import { useCallback, useEffect, useState } from "react";
import { nameFlags } from "@/lib/classify";
import { checkLookalike } from "@/lib/lookalike";
import { shortAddr } from "@/lib/format";
import { looksSecret } from "@/lib/secrets";
import { batchItems, instructionsFor, lamportsReturned, type CleanupItem } from "@/lib/solana/cleanupTx";
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from "@/lib/solana/constants";
import { buildPracticeKit, toTransaction } from "@/lib/solana/practiceKit";
import type { ScanResult } from "@/lib/types";
import { DEVNET_GENESIS_HASH, WalletProviders } from "@/components/wallet/WalletProviders";

const WalletMultiButton = dynamic(() => import("@solana/wallet-adapter-react-ui").then((m) => m.WalletMultiButton), { ssr: false });

const TOKEN_ERRORS: Record<number, string> = {
  1: "not enough tokens to burn",
  4: "this wallet is not the account's owner",
  11: "the account still holds tokens",
  17: "the token's issuer has frozen this account",
  18: "token decimals did not match",
  35: "the account still holds fees that the token keeps back; they have to be collected first",
};

export function explainSimError(err: string | null): string {
  if (!err) return "";
  if (/InsufficientFundsForFee|AccountNotFound|insufficient lamports/i.test(err)) return "The wallet needs a little SOL (about 0.00001) to pay the network fee.";
  const m = /"Custom":(\d+)/.exec(err);
  if (m && TOKEN_ERRORS[Number(m[1])]) return `It would fail: ${TOKEN_ERRORS[Number(m[1])]}.`;
  return `It would fail (${err.slice(0, 120)}).`;
}

export function CleanupView({ address: initial }: { address: string | null }) {
  const [address, setAddress] = useState<string | null>(initial);
  const [input, setInput] = useState("");
  const [inputError, setInputError] = useState<string | null>(null);
  return (
    <div className="mx-auto max-w-4xl px-5 py-10">
      <h1 className="font-serif text-4xl font-semibold tracking-tight">Optional clean-up</h1>
      <p className="mt-3 max-w-2xl text-lg leading-relaxed text-muted">
        Once someone with the right to manage the wallet has access to it, two small jobs make it safer and simpler: closing empty token accounts returns their
        SOL deposits, and burning spam tokens removes the bait. Heirloom prepares the transactions and checks them first; you approve each one in your own
        wallet app. Heirloom never sees the recovery phrase or the private key.
      </p>
      {address ? (
        <MainnetPreview key={address} address={address} />
      ) : (
        <section className="mt-8 rounded-xl border border-line bg-card p-6 shadow-sm">
          <h2 className="font-serif text-2xl font-semibold">Preview the clean-up for a wallet</h2>
          <p className="mt-1 text-[15px] text-muted">Solana mainnet, read-only: Heirloom builds the transactions and simulates them. Nothing is signed or sent.</p>
          <form
            className="mt-4 flex flex-wrap gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              const a = input.trim();
              if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) {
                setInputError("Please paste a Solana wallet address (32 to 44 letters and numbers).");
                return;
              }
              setInputError(null);
              setAddress(a);
            }}
          >
            <input
              value={input}
              onChange={(e) => {
                const v = e.target.value;
                if (looksSecret(v)) {
                  setInput("");
                  setInputError("That looks like a recovery phrase or a private key, so it was cleared. Only the public address is needed.");
                  return;
                }
                setInput(v);
              }}
              placeholder="Wallet address"
              aria-label="Wallet address"
              className="min-w-0 flex-1 rounded-lg border border-line bg-card px-4 py-2.5 font-mono text-[15px] focus:border-accent focus:outline-none"
            />
            <button type="submit" className="rounded-lg bg-accent px-5 py-2.5 text-white">
              Preview
            </button>
          </form>
          {inputError && (
            <p role="alert" className="mt-2 text-sm text-spam">
              {inputError}
            </p>
          )}
        </section>
      )}
      <WalletProviders>
        <DevnetPractice />
      </WalletProviders>
    </div>
  );
}

// ---------------------------------------------------------------- mainnet preview (read-only)

interface SimResponse {
  items?: number;
  notSimulated?: number;
  programControlled?: boolean;
  closeOnly?: number;
  burn?: number;
  lamports?: number;
  transactions?: Array<{ ok: boolean; error: string | null; accounts: number; lamports: number }>;
  error?: string;
}

/**
 * Token accounts of the spam that can be burned (tokens and ordinary collectibles; compressed ones
 * cannot be burned this way), from the most recent lookup of this wallet in this browser tab. Null
 * when the wallet was not looked up in this tab, so spam was not identified.
 */
function spamAccountsFromCache(address: string): string[] | null {
  let latest: ScanResult | null = null;
  try {
    for (let i = 0; i < sessionStorage.length; i++) {
      const k = sessionStorage.key(i) ?? "";
      if (!k.startsWith("heirloom:scan:")) continue;
      // Matched by the wallet itself, so a lookup by .sol name counts too.
      const r = JSON.parse(sessionStorage.getItem(k) ?? "null") as ScanResult | null;
      if (r && r.address === address && (!latest || r.generatedAt > latest.generatedAt)) latest = r;
    }
  } catch {
    /* ignore */
  }
  if (!latest) return null;
  return latest.holdings
    .filter((h) => h.group === "spam" && (h.kind === "token" || (h.kind === "nft" && h.program !== "compressed")))
    .flatMap((h) => h.accounts);
}

function MainnetPreview({ address }: { address: string }) {
  const [state, setState] = useState<"idle" | "running" | "done">("idle");
  const [res, setRes] = useState<SimResponse | null>(null);
  const [spamChecked, setSpamChecked] = useState(true);
  const run = useCallback(async () => {
    setState("running");
    const burn = spamAccountsFromCache(address);
    setSpamChecked(burn !== null);
    try {
      const r = await fetch("/api/simulate-cleanup", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ address, burn: burn ?? [] }),
      });
      setRes((await r.json()) as SimResponse);
    } catch {
      setRes({ error: "Could not reach Heirloom's server." });
    }
    setState("done");
  }, [address]);

  const okTx = res?.transactions?.filter((t) => t.ok).length ?? 0;
  const allTx = res?.transactions?.length ?? 0;
  return (
    <section className="mt-8 rounded-xl border border-line bg-card p-6 shadow-sm">
      <h2 className="font-serif text-2xl font-semibold">Preview for this wallet</h2>
      <p className="mt-1 text-[15px] text-muted">
        Wallet <span className="font-mono">{shortAddr(address, 6)}</span> on Solana mainnet. This only simulates: nothing is signed or sent.
      </p>
      {state === "idle" && (
        <button onClick={run} className="mt-4 rounded-lg bg-accent px-5 py-2.5 text-white shadow-sm hover:bg-accent/90">
          Simulate the clean-up
        </button>
      )}
      {state === "running" && <p className="mt-4 text-ink">Building and simulating the transactions on Solana…</p>}
      {state === "done" && res && (
        <div className="mt-4 space-y-2 text-[15px] leading-relaxed">
          {res.error && <p className="text-spam">{res.error}</p>}
          {!res.error && (res.items ?? 0) === 0 && (
            <p>
              {spamChecked
                ? "Nothing to clean up: this wallet has no empty token accounts, and no spam tokens Heirloom would burn."
                : "No empty token accounts to close."}
            </p>
          )}
          {!res.error && !spamChecked && (
            <p className="text-muted">
              Spam was not included: Heirloom identifies spam during a lookup. Look this wallet up first (in this tab), then come back to include its spam tokens.
            </p>
          )}
          {!res.error && (res.items ?? 0) > 0 && (
            <>
              <p>
                Closing <strong>{res.closeOnly}</strong> empty account{res.closeOnly === 1 ? "" : "s"}
                {(res.burn ?? 0) > 0 ? (
                  <>
                    {" "}
                    and burning <strong>{res.burn}</strong> spam token{res.burn === 1 ? "" : "s"}
                  </>
                ) : null}{" "}
                would return <strong>{((res.lamports ?? 0) / LAMPORTS_PER_SOL).toFixed(6)} SOL</strong> to the wallet.
              </p>
              <p className={okTx === allTx ? "text-value" : "text-hard"}>
                Solana&apos;s simulator ran {allTx} transaction{allTx === 1 ? "" : "s"} just now: {okTx} would succeed.
                {(res.notSimulated ?? 0) > 0 ? ` ${res.notSimulated} more accounts were not simulated in this preview.` : ""}
              </p>
              {res.transactions
                ?.filter((t) => !t.ok)
                .slice(0, 3)
                .map((t, i) => (
                  <p key={i} className="text-sm text-muted">
                    {explainSimError(t.error)}
                  </p>
                ))}
              {res.programControlled ? (
                <p className="text-sm text-muted">
                  This address is controlled by a program (for example a DAO&apos;s governance or a vault), not by a personal key, so a clean-up would have to be
                  approved through that program. The simulation shows the transactions themselves are valid.
                </p>
              ) : (
                <p className="text-sm text-muted">
                  To carry it out, whoever controls the wallet signs these transactions in their own wallet app. In this version Heirloom signs only on devnet,
                  the practice network below.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
}

// ---------------------------------------------------------------- devnet practice (real signing)

interface Row extends CleanupItem {
  name: string;
  symbol: string;
  why: string;
  selected: boolean;
}

function DevnetPractice() {
  const { connection } = useConnection();
  const { publicKey, sendTransaction, connected } = useWallet();
  const [balance, setBalance] = useState<number | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [log, setLog] = useState<Array<{ text: string; sig?: string; tone?: "ok" | "bad" }>>([]);

  const say = (text: string, extra: { sig?: string; tone?: "ok" | "bad" } = {}) => setLog((l) => [...l, { text, ...extra }]);

  const refresh = useCallback(async () => {
    if (!publicKey) return;
    const [bal, spl, t22] = await Promise.all([
      connection.getBalance(publicKey),
      connection.getParsedTokenAccountsByOwner(publicKey, { programId: new PublicKey(TOKEN_PROGRAM) }),
      connection.getParsedTokenAccountsByOwner(publicKey, { programId: new PublicKey(TOKEN_2022_PROGRAM) }),
    ]);
    setBalance(bal / LAMPORTS_PER_SOL);
    const accts = [
      ...spl.value.map((a) => ({ a, program: "spl-token" as const })),
      ...t22.value.map((a) => ({ a, program: "token-2022" as const })),
    ];
    const mints = [...new Set(accts.map(({ a }) => (a.account.data as ParsedAccountData).parsed.info.mint as string))];
    const mintInfos = mints.length ? await connection.getMultipleParsedAccounts(mints.map((m) => new PublicKey(m))) : { value: [] };
    const names = new Map<string, { name: string; symbol: string }>();
    mintInfos.value.forEach((acc, i) => {
      const data = acc?.data as ParsedAccountData | undefined;
      const ext = (data?.parsed?.info?.extensions as Array<{ extension: string; state?: { name?: string; symbol?: string } }> | undefined)?.find(
        (e) => e.extension === "tokenMetadata",
      );
      if (ext?.state) names.set(mints[i], { name: ext.state.name ?? "", symbol: ext.state.symbol ?? "" });
    });
    const out: Row[] = [];
    for (const { a, program } of accts) {
      const info = (a.account.data as ParsedAccountData).parsed.info;
      if (info.isNative || info.state === "frozen") continue;
      const mint = info.mint as string;
      const amountRaw = info.tokenAmount.amount as string;
      const nm = names.get(mint) ?? { name: `Unknown token ${shortAddr(mint)}`, symbol: "?" };
      const empty = amountRaw === "0";
      const flags = [...nameFlags(nm.name, nm.symbol, mint, false)];
      const la = checkLookalike(nm.name, nm.symbol, mint, null);
      const spam = flags.some((f) => f.strength === "strong") || la.invisible || la.mixedScript;
      if (!empty && !spam) continue; // never offer to burn anything that is not flagged
      out.push({
        account: a.pubkey.toBase58(),
        mint,
        program,
        amountRaw,
        decimals: info.tokenAmount.decimals,
        lamports: a.account.lamports,
        action: empty ? "close" : "burn-and-close",
        name: nm.name,
        symbol: nm.symbol,
        why: empty ? "Empty: closing it returns the deposit." : (flags.find((f) => f.strength === "strong")?.text ?? "Flagged as spam."),
        selected: true,
      });
    }
    setRows(out);
  }, [connection, publicKey]);

  useEffect(() => {
    if (connected) refresh().catch(() => say("Could not read the wallet on devnet.", { tone: "bad" }));
    else {
      setRows(null);
      setBalance(null);
    }
  }, [connected, refresh]);

  /** Refuses to send anything unless the connection really is Solana devnet. */
  async function onDevnet(): Promise<boolean> {
    try {
      if ((await connection.getGenesisHash()) === DEVNET_GENESIS_HASH) return true;
    } catch {
      /* fall through */
    }
    say("Stopped: the connection is not Solana devnet, so nothing was sent.", { tone: "bad" });
    return false;
  }

  async function sendAll(groups: TransactionInstruction[][], label: string) {
    if (!publicKey || !(await onDevnet())) return false;
    for (let i = 0; i < groups.length; i++) {
      // Each transaction gets a fresh blockhash right before it is simulated and signed.
      const latest = await connection.getLatestBlockhash("confirmed");
      const tx = toTransaction(publicKey, groups[i], latest.blockhash);
      const sim = await connection.simulateTransaction(tx, { sigVerify: false });
      if (sim.value.err) {
        say(`${label} ${i + 1}/${groups.length}: simulation failed. ${explainSimError(JSON.stringify(sim.value.err))}`, { tone: "bad" });
        return false;
      }
      say(`${label} ${i + 1}/${groups.length}: simulation passed. Please approve it in your wallet.`);
      const sig = await sendTransaction(tx, connection);
      const conf = await connection.confirmTransaction({ signature: sig, blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight }, "confirmed");
      if (conf.value.err) {
        say(`${label} ${i + 1}/${groups.length}: the transaction failed on devnet. ${explainSimError(JSON.stringify(conf.value.err))}`, { sig, tone: "bad" });
        return false;
      }
      say(`${label} ${i + 1}/${groups.length}: confirmed on devnet.`, { sig, tone: "ok" });
    }
    return true;
  }

  async function createKit() {
    if (!publicKey) return;
    setBusy("Creating practice items…");
    try {
      await sendAll(await buildPracticeKit(connection, publicKey), "Practice items");
      await refresh();
    } catch (e) {
      say(`Stopped: ${e instanceof Error ? e.message : "the wallet did not approve the transaction"}.`, { tone: "bad" });
    }
    setBusy(null);
  }

  async function cleanUp() {
    if (!publicKey || !rows) return;
    const chosen = rows.filter((r) => r.selected);
    if (chosen.length === 0) return;
    setBusy("Cleaning up…");
    try {
      const groups = batchItems(chosen).map((b) => b.flatMap((it) => instructionsFor(publicKey, it)));
      const ok = await sendAll(groups, "Clean-up");
      if (ok) say(`Done. ${(lamportsReturned(chosen) / LAMPORTS_PER_SOL).toFixed(6)} SOL of deposits went back to the wallet.`, { tone: "ok" });
      await refresh();
    } catch (e) {
      say(`Stopped: ${e instanceof Error ? e.message : "the wallet did not approve the transaction"}.`, { tone: "bad" });
    }
    setBusy(null);
  }

  const selected = rows?.filter((r) => r.selected) ?? [];
  return (
    <section className="mt-8 rounded-xl border border-line bg-card p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-xl">
          <h2 className="font-serif text-2xl font-semibold">Practise on devnet</h2>
          <p className="mt-1 text-[15px] leading-relaxed text-muted">
            Devnet is Solana&apos;s practice network: same software, no real money. Switch your wallet app to devnet (in Phantom: Settings → Developer
            settings → Testnet mode), connect it here, and try the whole clean-up safely.
          </p>
        </div>
        <div className="flex flex-col items-end gap-1">
          <WalletMultiButton />
          <span className="text-xs text-muted">No wallet yet? Install Phantom or Solflare, then switch it to devnet.</span>
        </div>
      </div>

      {connected && publicKey && (
        <div className="mt-6 space-y-5">
          <p className="text-[15px]">
            Connected: <span className="font-mono">{shortAddr(publicKey.toBase58(), 6)}</span> · {balance === null ? "…" : `${balance.toFixed(4)} devnet SOL`}
            {balance !== null && balance < 0.05 && (
              <>
                {" "}
                ·{" "}
                <a className="text-accent underline" href="https://faucet.solana.com" target="_blank" rel="noreferrer">
                  get free devnet SOL
                </a>
              </>
            )}
          </p>

          {rows && rows.length === 0 && (
            <div className="rounded-lg border border-line bg-paper px-4 py-4 text-[15px]">
              <p>This devnet wallet has nothing to clean up. Create a few practice items: two junk tokens (a &quot;claim&quot; link and a fake USDC) and three empty accounts.</p>
              <button onClick={createKit} disabled={!!busy} className="mt-3 rounded-lg bg-accent px-5 py-2.5 text-white disabled:opacity-50">
                Create practice items (2 approvals)
              </button>
            </div>
          )}

          {rows && rows.length > 0 && (
            <div>
              <ul className="divide-y divide-line rounded-lg border border-line">
                {rows.map((r, i) => (
                  <li key={r.account} className="flex items-start gap-3 px-4 py-3">
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4"
                      checked={r.selected}
                      onChange={() => setRows((rs) => rs!.map((x, j) => (j === i ? { ...x, selected: !x.selected } : x)))}
                      aria-label={`Include ${r.name}`}
                    />
                    <div className="text-[15px]">
                      <div className="font-medium">
                        {r.action === "close" ? "Close" : "Burn and close"}: {r.name}
                      </div>
                      <div className="text-sm text-muted">
                        {r.why} Returns {(r.lamports / LAMPORTS_PER_SOL).toFixed(6)} SOL.
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              <button onClick={cleanUp} disabled={!!busy || selected.length === 0} className="mt-4 rounded-lg bg-accent px-5 py-2.5 text-white disabled:opacity-50">
                Check and sign: {selected.length} item{selected.length === 1 ? "" : "s"}, {(lamportsReturned(selected) / LAMPORTS_PER_SOL).toFixed(6)} SOL back
              </button>
            </div>
          )}

          {busy && <p className="text-ink">{busy}</p>}
          {log.length > 0 && (
            <ol className="space-y-1 rounded-lg bg-paper px-4 py-3 text-sm" aria-live="polite">
              {log.map((l, i) => (
                <li key={i} className={l.tone === "bad" ? "text-spam" : l.tone === "ok" ? "text-value" : "text-ink"}>
                  {l.text}{" "}
                  {l.sig && (
                    <a className="underline" href={`https://explorer.solana.com/tx/${l.sig}?cluster=devnet`} target="_blank" rel="noreferrer">
                      view on Solana Explorer
                    </a>
                  )}
                </li>
              ))}
            </ol>
          )}
        </div>
      )}
    </section>
  );
}
