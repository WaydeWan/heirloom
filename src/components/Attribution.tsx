// CoinGecko / GeckoTerminal attribution, following https://brand.coingecko.com/resources/attribution-guide
// Shown on every screen that displays data and in the printed report.

export function Attribution({ compact = false }: { compact?: boolean }) {
  return (
    <p className={compact ? "text-xs text-muted" : "text-sm text-muted"}>
      Data provided by{" "}
      <a className="underline decoration-line underline-offset-2 hover:text-ink" href="https://www.coingecko.com/en/api" target="_blank" rel="noreferrer">
        CoinGecko
      </a>
      . On-chain data provided by{" "}
      <a className="underline decoration-line underline-offset-2 hover:text-ink" href="https://www.geckoterminal.com" target="_blank" rel="noreferrer">
        GeckoTerminal
      </a>
      . Wallet contents read from the Solana blockchain.
    </p>
  );
}

export function Disclaimer() {
  return (
    <p className="text-xs leading-relaxed text-muted">
      Heirloom is an information tool, not legal, tax or financial advice. Values are estimates from market data and can be wrong or incomplete. Check
      important decisions with a qualified professional. Heirloom is not affiliated with or endorsed by CoinGecko or the Solana Foundation.
    </p>
  );
}
