import { Attribution } from "@/components/Attribution";

export const metadata = { title: "How Heirloom works" };

export default function About() {
  return (
    <article className="mx-auto max-w-3xl px-5 py-12 text-[16px] leading-relaxed">
      <h1 className="font-serif text-4xl font-semibold tracking-tight">How Heirloom works</h1>
      <p className="mt-4 text-lg text-muted">
        Heirloom reads only public information. It never asks for a recovery phrase or private key, and it cannot move anything in a wallet.
      </p>

      <h2 className="mt-10 font-serif text-2xl font-semibold">1. Finding everything in the wallet</h2>
      <p className="mt-2">
        Heirloom reads the wallet straight from the Solana blockchain: its SOL, every token account (both the original token program and the newer
        Token-2022), stake accounts that this wallet controls, and collectibles (NFTs). It also lists empty token accounts, because each one holds a small
        refundable SOL deposit.
      </p>

      <h2 className="mt-8 font-serif text-2xl font-semibold">2. What it held on the date of death</h2>
      <p className="mt-2">
        A wallet can change after its owner dies: people send tokens to it, and spam arrives. Heirloom downloads the transactions after the end of the date
        of death (up to 400 in one lookup) and reverses each balance change, so the quantities on that date are rebuilt rather than guessed. Items that
        arrived later are marked, and any transaction signed with the wallet&apos;s own key after that date is flagged as a warning. When there is too much
        activity to rebuild, Heirloom says so and gives no total for that date rather than guess. Staked SOL on the date includes rewards earned since.
      </p>

      <h2 className="mt-8 font-serif text-2xl font-semibold">3. Prices, from CoinGecko</h2>
      <ul className="mt-2 list-disc space-y-1 pl-6">
        <li>
          Coins listed on CoinGecko: the CoinGecko price history, taking the last hourly price at or before the end of the date of death in the time
          zone where the person died (you choose it; UTC for the sample). It is checked against the token&apos;s on-chain closing price for that day (for a
          day that does not end at midnight UTC, the hourly close at its end); if they differ by more than 5%, the on-chain price is used and both are shown.
        </li>
        <li>
          Other Solana tokens: the token&apos;s last on-chain closing price before that moment, or its main pool&apos;s, from CoinGecko&apos;s on-chain data
          (GeckoTerminal): the daily close when the day ends at midnight UTC, the hourly close otherwise.
        </li>
        <li>
          Collectibles: the CoinGecko floor price of the collection, when CoinGecko tracks it. CoinGecko does not list Solana collection addresses, so the
          collection is matched by its name; compressed collectibles never get a floor price this way, since copies named after a real collection cost
          almost nothing to make.
        </li>
        <li>Today&apos;s prices come from the same sources. Every price in the report shows where it came from and when.</li>
      </ul>

      <h2 className="mt-8 font-serif text-2xl font-semibold">4. Three groups</h2>
      <ul className="mt-2 list-disc space-y-1 pl-6">
        <li>
          <strong>Has real value:</strong> SOL, staked SOL, and tokens with enough buyers that the whole holding could be sold close to its listed value.
        </li>
        <li>
          <strong>Hard to sell:</strong> tokens with a price but few buyers. Heirloom estimates what selling the whole holding at once would bring, using the
          token&apos;s total trading liquidity from CoinGecko&apos;s on-chain data (treated as one pool, so a seller is paid from the half on the other side).
          Also tokens with no market at all, and collectibles.
        </li>
        <li>
          <strong>Spam or scam:</strong> tokens and collectibles with web links or bait words in their names, copies of well-known tokens, tokens CoinGecko
          flags as honeypots, and unrequested copies of real tokens. For compressed collectibles the description is read too, for bait with a web
          address and for invisible characters or look-alike letters hidden in the words, and collectibles from the same batch as bait join it. A token that
          is merely worthless, with no sign of bait, goes to &quot;hard to sell&quot; instead. Each item lists the reasons.
        </li>
      </ul>

      <h2 className="mt-8 font-serif text-2xl font-semibold">5. Optional clean-up</h2>
      <p className="mt-2">
        Heirloom builds the transactions that would close a wallet&apos;s empty accounts (getting the deposits back) and burn its spam tokens, and runs
        them through Solana&apos;s simulator for any mainnet wallet, so a family can see the result first; nothing is signed or sent. Connecting a wallet
        and signing those transactions, always in the person&apos;s own wallet app, is a practice feature on Solana devnet in this version.
      </p>

      <h2 id="accuracy" className="mt-8 font-serif text-2xl font-semibold">How accurate is it?</h2>
      <ul className="mt-2 list-disc space-y-2 pl-6">
        <li>
          <strong>Prices on the date of death.</strong> For 21 Solana tokens that also trade on Coinbase or Kraken, on 45 dates from January 2025 to
          November 2026 (933 checks), Heirloom&apos;s end-of-day price was within 1% of the exchange&apos;s closing price 95% of the time and within 5% 99%
          of the time.
        </li>
        <li>
          <strong>False alarms.</strong> Of the 3,842 tokens Jupiter has verified as genuine, Heirloom calls one &quot;spam or scam&quot; when they were
          already in the wallet on the date of death, and six in a worst case where every one arrived after it. Collectibles were not part of this test. Every
          spam label shows the reasons behind it.
        </li>
      </ul>
      <p className="mt-2 text-sm text-muted">
        Method, raw data and caveats:{" "}
        <a className="underline underline-offset-2" href="https://github.com/WaydeWan/heirloom/blob/main/docs/measurements.md" target="_blank" rel="noreferrer">
          docs/measurements.md
        </a>
        .
      </p>

      <h2 id="privacy" className="mt-8 font-serif text-2xl font-semibold">Privacy</h2>
      <p className="mt-2">
        Heirloom has no accounts and no database. A lookup sends the wallet address and date to Heirloom&apos;s server, which reads public blockchain data
        and market data and returns the result. The server reuses the result for up to ten minutes so that the printable report loads quickly; it is kept
        only in the server&apos;s memory, never written to disk, and gone when that server instance stops. Your browser keeps it in this tab until you
        close it.
      </p>

      <h2 className="mt-8 font-serif text-2xl font-semibold">Limits</h2>
      <ul className="mt-2 list-disc space-y-1 pl-6">
        <li>Only Solana, and only the one wallet you enter. Coins on exchanges or other blockchains are not visible.</li>
        <li>Deposits inside apps (lending, liquidity pools, vaults) show up only as the receipt tokens those apps issue, often with no price.</li>
        <li>Market prices for small tokens can be thin or out of date. Values are estimates, not appraisals.</li>
      </ul>

      <div className="mt-10">
        <Attribution />
      </div>
    </article>
  );
}
