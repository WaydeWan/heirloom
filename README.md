# Heirloom

**See what's in a loved one's Solana wallet, what it was worth, and what to do next. No keys needed.**

Heirloom is a web app for families and executors sorting out the estate of someone who died holding crypto on Solana. Paste the wallet's public address and the date of death. Heirloom finds everything the wallet holds (including the things wallet apps tend to hide), values it on the date of death and today with CoinGecko data, sorts it into three plain-language groups, and produces a printable report for the estate's lawyer or accountant plus a checklist of next steps.

Built for the Long Tail hackathon (Superteam × CoinGecko), Consumer Apps track. **Everything in this repository was built from 2026-12-10 onwards.**

- Live app: https://heirloom-estate-kappa.vercel.app
- Demo video (2:40): https://youtu.be/hFeb-S7AX5M

> Heirloom never asks for a recovery phrase or a private key, and it warns the user if they paste one.

![Home](docs/screenshots/1-home.png)

| Results | Reasons and sources | Printable report |
|---|---|---|
| ![Results](docs/screenshots/2-results.png) | ![Groups](docs/screenshots/3-groups.png) | ![Report](docs/screenshots/4-report.png) |

Screenshots use the sample wallet: the public treasury of a Solana DAO, not a person's wallet, with an example date.

## What it does

1. **A complete inventory.** SOL, SPL and Token-2022 tokens, native stake accounts (with validator, activation state, lockups and who can withdraw), liquid staking tokens, NFTs (compressed NFTs too, when a DAS provider is configured), and empty token accounts whose SOL deposit can be reclaimed.
2. **Holdings on the date of death, rebuilt.** A wallet keeps changing after its owner dies: spam arrives, payments come in, and sometimes someone uses the key. Heirloom reverses every balance change after the end of the date of death, so the quantities on that date are rebuilt rather than assumed: the wallet's own transactions come from the Solana RPC, and tokens sent into its existing token accounts come from CoinGecko's wallet transfers endpoint (or, without an Analyst key, from each token account's history on the RPC). Items that arrived later are marked, and any transaction signed with the wallet's own key after that date raises a warning.
3. **Value on two dates.** Every holding is valued at the end of the date of death in the time zone where the person died (the user picks it; the browser's own zone is filled in) and today, with the source and timestamp of each price.
4. **Three groups, each with its reasons.**
   - *Has real value*: liquid, valued at the market price.
   - *Hard to sell*: thin liquidity or no market. Heirloom estimates a realistic sale value for the whole holding from the token's pool balances, next to the face value.
   - *Spam or scam, don't touch*: links and bait words in names, copies of CoinGecko-listed tokens (including look-alike letters from other alphabets and invisible characters), CoinGecko honeypot flags, and unrequested copies of real tokens. For compressed NFTs the description is read too: bait with a web address, invisible characters or look-alike letters hidden in the words (their creators verify their own "collections", so that flag proves nothing). A token or collectible that is merely worthless, with no sign of bait, goes to "hard to sell" instead.
5. **A printable estate report** (print-styled page, save as PDF) and a **CSV** for the accountant.
6. **A next-steps checklist** in plain words: unstaking, deposits to reclaim, spam to leave alone, records to keep, other wallets to look for. Sources for each fact: [docs/checklist-facts.md](docs/checklist-facts.md).
7. **A family letter, for planning ahead.** A living owner enters their own public address and prints a short map for their family (usually one page, with the handwritten part on a second page when the list is long): what the wallet holds, what is easy to miss, what to do, and blanks to fill in by hand (where the recovery phrase is kept, who to call). Nothing private is typed into the site and nothing is locked in a contract. It is not a will: it does not decide who inherits, it helps whoever does.
8. **Optional clean-up.** A read-only mainnet preview builds the transactions that would close the empty accounts and burn the spam and runs them through Solana's transaction simulator (it reports whether each would succeed and how much SOL would come back; nothing is signed or sent). A devnet practice flow lets a connected wallet sign the real close and burn transactions.

## How the CoinGecko API is used

CoinGecko data drives every value, every "hard to sell" estimate and most spam signals. All calls are made server-side; the key never reaches the browser.

| What Heirloom needs | CoinGecko endpoint |
|---|---|
| Today's price, total liquidity and the most liquid pool (with its token balances) for every token in the wallet | `GET /onchain/networks/solana/tokens/multi/{addresses}?include=top_pools&include_composition=true` |
| Wallet holdings with USD value and liquidity, used to fill in names and prices missing from the on-chain token data (Analyst plan) | `GET /onchain/wallets/{address}/balances?networks=solana` |
| Tokens that arrived in existing token accounts after the date of death, for the rebuild (Analyst plan) | `GET /onchain/networks/solana/wallets/{address}/transfers` (30-day windows) |
| Today's price of listed coins (SOL, USDC, JUP, ...) | `GET /simple/price` |
| Price on the date of death for listed coins (last hourly price before the end of the day), cross-checked against the on-chain close | `GET /coins/{id}/market_chart/range` + `GET /onchain/networks/solana/tokens/{address}/ohlcv/day` (`/ohlcv/hour` when the day does not end at midnight UTC) |
| Price on the date of death for long-tail tokens (last daily or hourly close, Analyst plan) | `GET /onchain/networks/solana/tokens/{address}/ohlcv/day` or `/ohlcv/hour` |
| Fallback: the same from the token's main pool | `GET /onchain/networks/solana/pools/{pool}/ohlcv/day` or `/ohlcv/hour` |
| Security signals for unknown tokens: honeypot, mint and freeze authority, GeckoTerminal trust score, holders | `GET /onchain/networks/solana/tokens/{address}/info` |
| Catching copies of real tokens: names, symbols and Solana addresses of every listed coin | `GET /coins/list?include_platform=true` |
| NFT collections, floor price today and on the date of death | `GET /nfts/list`, `GET /nfts/{id}`, `GET /nfts/{id}/market_chart` |

The realistic sale value of a thinly traded token comes from its total trading liquidity across all pools (`total_reserve_in_usd`, `R`): `R` counts both sides of every pool, so treated as one balanced pool the seller is paid from the other half, and selling a holding with face value `F` brings about `F·(R/2)/(R/2+F) = F·R/(R+2F)` before fees. When the total is missing, the price impact of the most liquid pool (from `include_composition`) is used instead. Both are labelled as rough estimates.

## Measured: how accurate is it?

Both numbers reproduce from the scripts and data in this repo ([docs/measurements.md](docs/measurements.md)).

- **Date-of-death prices.** For 21 Solana tokens that also trade on Coinbase or Kraken, on 45 dates from January 2025 to November 2026 (933 token-days, each ending at midnight UTC), Heirloom's end-of-day price was within 1% of the exchange's daily close 95.1% of the time and within 5% 99.1% of the time (median difference 0.14%). Cross-checking CoinGecko's aggregated price against the on-chain close lifts the 5% figure from 96.9%; the largest remaining difference (24%, TRUMP on one date) is a case where the on-chain close was the outlier, and Heirloom shows both prices there.
- **False alarms.** Of Jupiter's 3,842 verified tokens, Heirloom labels 1 as spam (0.03%) when the token was held on the date of death, and 6 (0.16%) in a worst case where every token arrived afterwards. An earlier run flagged 15 (listed in the doc; its full output was not kept); three rules were changed after seeing those cases, so this is not an independent test.

## How Solana is used

- **RPC reads** (server-side): `getBalance`; `getTokenAccountsByOwner` for both the Token and Token-2022 programs; `getProgramAccounts` on the Stake program filtered by staker and withdrawer authority; `getMultipleAccounts` for mints (supply, authorities, Token-2022 extensions such as metadata, permanent delegate and transfer hook) and Metaplex metadata; `getEpochInfo` and `getRecentPerformanceSamples` for the time left in the epoch; `getSignaturesForAddress` and `getTransaction` to rebuild balances on the date of death; `.sol` names resolved through the Solana Name Service program.
- **Transaction simulation**: the clean-up preview builds the real close and burn transactions for any wallet and runs them through `simulateTransaction` (no signature, nothing sent).
- **Wallet signing (devnet)**: Wallet Standard wallets (Phantom, Solflare, Backpack) connect through `@solana/wallet-adapter`. The practice kit creates junk Token-2022 tokens (with on-chain metadata) and empty accounts in the user's devnet wallet using `createAccountWithSeed`, so the wallet is the only signer and no keypair is ever generated; the clean-up then closes and burns them in transactions the user approves.

## Run it locally

Requirements: Node.js 22.12 or newer (developed and tested on Node 24).

```bash
npm install
cp .env.example .env    # then fill in the keys you have (see below)
npm run dev             # http://localhost:3000
```

`.env` (see [.env.example](.env.example)):

| Variable | Needed? | What for |
|---|---|---|
| `COINGECKO_API_KEY` | Recommended | CoinGecko API key. The app was built and tested with an Analyst plan key. Without a key the app falls back to CoinGecko's keyless API and GeckoTerminal's public API, which works but is slow and skips the Analyst-only endpoints. |
| `COINGECKO_API_TIER` | Optional | `pro` (default) for paid/Analyst keys, `demo` for a free Demo key. |
| `HELIUS_API_KEY` | Optional | Faster Solana RPC and compressed NFTs (DAS). Without it the public mainnet RPC is used, which is rate-limited. |
| `SOLANA_RPC_URL` | Optional | Any other mainnet RPC URL. |

Try it with the sample wallet button on the home page (a public DAO treasury, not a person's wallet).

Tests and checks:

```bash
npm test            # unit tests: classification, look-alike detection, stake states, metadata parsing, dates
npm run typecheck
node --conditions=react-server --import tsx scripts/scan-cli.ts <address> <YYYY-MM-DD>   # scan from the command line
```

## Safety and privacy

- Heirloom never asks for, accepts or stores a recovery phrase or private key. If one is pasted into the address field, it is cleared and the user is warned.
- No accounts and no database. The server keeps a result in memory for about ten minutes (so the report loads quickly); the browser keeps it in the open tab.
- API keys are read only on the server. The public API routes validate input and are rate-limited per IP.
- Token images are not loaded for items flagged as spam.

## Limits

- One Solana wallet at a time. Exchange balances and other blockchains are not visible.
- Holdings on the date of death are rebuilt from up to 400 transactions after that date within about 35 seconds (60 transactions on the public RPC), plus the history of up to 20 stake accounts. When a wallet had more activity than that, Heirloom says what it held on that date is not known and gives no total for it (each item still shows its price on that date), and the check for use of the wallet's key covers only the most recent transactions, which the page says.
- Compressed collectibles' history is not rebuilt, so whether each one was held on the date is unknown and they are left out of the date-of-death total. CoinGecko lists no Solana collection addresses, so collections are matched by name and compressed collectibles never get a floor price that way.
- Staked SOL on the date of death includes the staking rewards added since; rewards are not transactions, so they cannot be reversed.
- Deposits in DeFi apps appear only as the receipt tokens those apps issue, often without a price.
- Values are market estimates, not appraisals. Heirloom is not legal, tax or financial advice.

## Attribution

Data provided by [CoinGecko](https://www.coingecko.com/en/api). On-chain data provided by [GeckoTerminal](https://www.geckoterminal.com). Heirloom is not affiliated with or endorsed by CoinGecko.

## License

MIT
