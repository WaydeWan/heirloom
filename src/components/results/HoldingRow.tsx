import { dateTime, price, qty, shortAddr, solscanAccount, solscanTx, SOURCE_LABEL, usd } from "@/lib/format";
import { stakeStatusText } from "@/lib/solana/stake";
import type { Holding } from "@/lib/types";

export function HoldingRow({ h, epochEndsInHours, dodLabel }: { h: Holding; epochEndsInHours: number | null; dodLabel: string }) {
  const qtyChanged = h.quantityAtDate !== null && Math.abs(h.quantityAtDate - h.quantity) > 1e-9;
  const showSale = h.group === "hard" && h.sale?.usd != null && h.valueNow != null && h.sale.usd < h.valueNow * 0.999;
  return (
    <details className="group border-b border-line last:border-b-0">
      <summary className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-paper/70 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_1.25rem]">
        <div className="flex min-w-0 items-center gap-3">
          <TokenIcon h={h} />
          <div className="min-w-0">
            <div className="truncate font-medium text-ink">{displayName(h)}</div>
            <div className="truncate text-sm text-muted">
              {kindLabel(h)}
              {h.symbol && h.kind !== "sol" && h.kind !== "stake" && !isSolName(h) ? ` · ${h.symbol}` : ""}
            </div>
          </div>
        </div>
        <div className="num text-right text-sm sm:text-[15px]">
          <div className="text-ink">{qty(h.quantity)}</div>
          {qtyChanged && <div className="text-xs text-muted">{qty(h.quantityAtDate)} on the date</div>}
        </div>
        <div className="num hidden text-right sm:block">
          <div className="text-[15px] text-ink">{usd(h.valueAtDate)}</div>
          <div className="text-xs text-muted">on the date</div>
        </div>
        <div className="num hidden text-right sm:block">
          <div className="text-[15px] text-ink">{showSale ? usd(h.sale!.usd) : usd(h.valueNow)}</div>
          <div className="text-xs text-muted">{showSale ? `if sold today (listed ${usd(h.valueNow)})` : "today"}</div>
        </div>
        <span className="hidden text-muted transition group-open:rotate-90 sm:block" aria-hidden>
          ›
        </span>
        <div className="num col-span-2 flex justify-between text-sm text-muted sm:hidden">
          <span>On the date: {usd(h.valueAtDate)}</span>
          <span>Today: {showSale ? usd(h.sale!.usd) : usd(h.valueNow)}</span>
        </div>
      </summary>
      <div className="space-y-4 bg-paper/60 px-4 pt-1 pb-5 text-[15px] leading-relaxed">
        <ul className="space-y-1.5">
          {h.reasons.map((r, i) => (
            <li key={i} className={i === 0 ? "font-medium text-ink" : "text-ink/90"}>
              {r}
            </li>
          ))}
        </ul>
        {h.kind === "stake" && h.stake && (
          <p className="text-ink/90">
            {stakeStatusText(h.stake, epochEndsInHours)}
            {h.stake.lockedUntil && h.stake.state !== "inactive" && h.stake.state !== "not-delegated" ? ` It is locked until ${h.stake.lockedUntil}.` : ""}
            {!h.stake.walletCanWithdraw ? " Note: another address is the withdraw authority for this account." : ""}
          </p>
        )}
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <Detail label={`Price on ${dodLabel}`}>
            {price(h.priceAtDate.usd)} · {SOURCE_LABEL[h.priceAtDate.source]}
            {h.priceAtDate.at ? ` · ${dateTime(h.priceAtDate.at)}` : ""}
            {h.priceAtDate.note ? <span className="block text-muted">{h.priceAtDate.note}</span> : null}
          </Detail>
          <Detail label="Price today">
            {price(h.priceNow.usd)} · {SOURCE_LABEL[h.priceNow.source]}
            {h.priceNow.at ? ` · ${dateTime(h.priceNow.at)}` : ""}
          </Detail>
          <Detail label={`Quantity on ${dodLabel}`}>
            {h.quantityAtDate === null ? "Unknown" : qty(h.quantityAtDate)} <span className="text-muted">({h.quantityAtDateMethod})</span>
          </Detail>
          {h.sale && (h.group === "hard" || (h.sale.usd !== null && h.valueNow !== null && h.sale.usd < h.valueNow * 0.995)) && (
            <Detail label="Realistic sale value today">
              {h.sale.usd === null ? "Could not be estimated" : usd(h.sale.usd)}
              <span className="block text-muted">{h.sale.method}</span>
              {h.sale.reserveUsd !== null && <span className="block text-muted">Total trading liquidity: {usd(h.sale.reserveUsd, { cents: false })}</span>}
            </Detail>
          )}
          {h.market?.gtScore != null && (
            <Detail label="GeckoTerminal trust score">
              {Math.round(h.market.gtScore)} / 100{h.market.holders != null ? ` · ${h.market.holders.toLocaleString("en-US")} holders` : ""}
            </Detail>
          )}
          {h.nft?.collectionName && <Detail label="Collection">{h.nft.collectionName}</Detail>}
          <Detail label={h.kind === "stake" ? "Stake account" : h.mint ? (h.kind === "nft" ? "Collectible address" : "Token address") : "Wallet"}>
            <a className="font-mono underline decoration-line underline-offset-2" href={solscanAccount(h.kind === "stake" ? h.accounts[0] : (h.mint ?? h.accounts[0]))} target="_blank" rel="noreferrer">
              {shortAddr(h.kind === "stake" ? h.accounts[0] : (h.mint ?? h.accounts[0]), 6)}
            </a>
            {h.stake?.voteAccount && (
              <span className="block text-muted">
                Validator vote account:{" "}
                <a className="font-mono underline decoration-line underline-offset-2" href={solscanAccount(h.stake.voteAccount)} target="_blank" rel="noreferrer">
                  {shortAddr(h.stake.voteAccount, 6)}
                </a>
              </span>
            )}
          </Detail>
        </dl>
        {(h.priceNow.source !== "none" || h.priceAtDate.source !== "none") && (
          <p className="text-xs text-muted">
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
        )}
        {h.changes.length > 0 && (
          <div className="text-sm">
            <div className="font-medium text-ink">Changes after {dodLabel}</div>
            <ul className="mt-1 space-y-0.5">
              {h.changes.slice(0, 12).map((c) => (
                <li key={c.signature + c.delta} className="num text-ink/90">
                  {dateTime(c.at)}: {c.delta > 0 ? "+" : ""}
                  {qty(c.delta)} {h.symbol}{" "}
                  <a className="text-muted underline decoration-line underline-offset-2" href={solscanTx(c.signature)} target="_blank" rel="noreferrer">
                    view
                  </a>
                </li>
              ))}
              {h.changes.length > 12 && <li className="text-muted">…and {h.changes.length - 12} more.</li>}
            </ul>
          </div>
        )}
      </div>
    </details>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-muted">{label}</dt>
      <dd className="text-ink">{children}</dd>
    </div>
  );
}

export function displayName(h: Holding): string {
  if (h.kind === "stake") return "Staked SOL";
  if (isSolName(h)) return `${h.name}.sol`;
  return h.name;
}

function isSolName(h: Holding): boolean {
  return h.kind === "nft" && h.symbol.trim().toLowerCase() === ".sns";
}

export function kindLabel(h: Holding): string {
  switch (h.kind) {
    case "sol":
      return "SOL in the wallet";
    case "stake":
      return h.stake ? stakeShort(h.stake.state) : h.quantity === 0 ? "Stake account · closed since" : "Stake account";
    case "lst":
      return "Liquid staking token";
    case "nft":
      if (isSolName(h)) return "Solana name (.sol)";
      return h.nft?.compressed ? "Collectible (compressed NFT)" : "Collectible (NFT)";
    default:
      return h.quantity === 0 ? "Token (no longer in the wallet)" : "Token";
  }
}

function stakeShort(s: string): string {
  return s === "active" ? "Stake account · earning rewards" : s === "deactivating" ? "Stake account · unstaking" : s === "activating" ? "Stake account · starting" : "Stake account · no longer staked";
}

function TokenIcon({ h }: { h: Holding }) {
  const letter = (h.kind === "stake" ? "S" : h.symbol || h.name || "?").replace(/[^A-Za-z0-9]/g, "").slice(0, 1).toUpperCase() || "?";
  const tone = h.group === "value" ? "bg-value-soft text-value" : h.group === "hard" ? "bg-hard-soft text-hard" : "bg-spam-soft text-spam";
  // Images from token metadata are not loaded for spam (they can be tracking pixels or offensive).
  if (h.image && h.group !== "spam") {
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={h.image} alt="" width={32} height={32} className="h-8 w-8 shrink-0 rounded-full bg-line object-cover" loading="lazy" referrerPolicy="no-referrer" />;
  }
  return <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${tone}`}>{letter}</span>;
}
