# Submission drafts: Long Tail, Consumer Apps track

Drafts for the Superteam Earn form. The submitter fills in the form; nothing here is submitted automatically.
Items marked **TBD** wait on the team (video link) or on final checks.

## Link to your submission
https://heirloom-estate-kappa.vercel.app

## 1. Public GitHub repository
https://github.com/WaydeWan/heirloom

## 2. Demo video (up to 3 minutes)
TBD: YouTube or Loom link, viewable by anyone with the link.

## 3. Project name and one-line pitch
Heirloom: see what's in a loved one's Solana wallet, what it was worth on the date of death, and what to do next, with no keys needed.

## 4. What role does the CoinGecko API play in your project?
CoinGecko is where every number in Heirloom comes from. For each token in the wallet, the on-chain tokens endpoint gives today's price and the token's total liquidity across its pools, which Heirloom turns into a realistic sale value for thinly traded tokens (in our sample wallet on 11 Dec 2026, one token was worth about $3,000 on paper but about $2,400 if sold at once). The wallet transfers endpoint (Analyst) supplies the tokens that arrived after the date of death, so the holdings on that date can be rebuilt. For the estate valuation, coin price history (`/coins/{id}/market_chart/range`) gives the price at the end of the date of death for listed coins, and on-chain daily OHLCV gives it for long-tail tokens. Spam detection leans on CoinGecko too: token info supplies honeypot flags, mint and freeze authorities and the GeckoTerminal trust score, and the full coin list with Solana addresses lets Heirloom catch tokens that copy a real coin's name, including copies that swap in look-alike Cyrillic or Greek letters or hide invisible characters. NFT floors come from the NFT endpoints. Data is attributed on every screen and in the printed report.

## 5. How does your project use Solana?
Heirloom reads the wallet directly from Solana: SOL, SPL and Token-2022 token accounts, native stake accounts (via `getProgramAccounts` on the Stake program, filtered by staker and withdrawer, with activation state, lockups and the live time left in the epoch), Metaplex and Token-2022 metadata, and `.sol` names. It rebuilds the holdings on the date of death from the wallet's own transaction history (`getSignaturesForAddress` + `getTransaction`), flagging anything signed with the wallet's key after that date. For the optional clean-up it builds the real close-account and burn transactions and runs them through `simulateTransaction` for any mainnet wallet (read-only), and on devnet a connected wallet (Wallet Standard: Phantom, Solflare, Backpack) signs them; a practice kit creates junk Token-2022 tokens and empty accounts with `createAccountWithSeed`, so the user's wallet is the only signer.

## 6. Team members' X handles
@Stella49377834 (add teammates' handles here if more people join).

## 7. Any feedback on building with the CoinGecko API? (optional)
TBD after the Analyst-key checks. Draft points (keep only those confirmed):
- For a few tokens the "top pool" returned by the multi-token endpoint was a mispriced pool (on 11 Dec 2026, USDC's top pool was a Stellar/USDC pool, 9boM6nuEuyE7XU6rEFihLek4C3SdCDH7B7o2e5vR9B1z, whose reported reserve was far larger than its USDC side), so we estimate sale values from `total_reserve_in_usd` instead of the top pool alone.
- The wallet transfers endpoint made rebuilding holdings on a past date much faster than reading every token account's history from an RPC; the 30-day window limit means one call per month of history.
- `/coins/list?include_platform=true` made impersonation checks straightforward.
- In `/nfts/list`, Solana collections come back with an empty `contract_address`, so we matched collections by name; an on-chain collection address would make this exact.

## X post draft (for the submitter's own account)
When someone dies holding crypto, their family is left with a long string of letters and no idea what it means.

Heirloom: paste a loved one's Solana wallet address and see what's in it, what it was worth on the date of death, what's spam to leave alone, and what to do next. No keys needed.

Built for #LongTail with @coingecko_api data and @superteam.
https://heirloom-estate-kappa.vercel.app
TBD: video link.
