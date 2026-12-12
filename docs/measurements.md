# Measurements

Two numbers, both reproducible from the scripts and data in this repository. Run them with a CoinGecko Analyst key in `.env`.

Price and market data in this document: data provided by [CoinGecko](https://www.coingecko.com); on-chain data provided by [GeckoTerminal](https://www.geckoterminal.com).

## 1. Are the date-of-death prices right?

**Question.** When Heirloom says what a token was worth at the end of a given day, how close is that to what the market actually paid?

**Reference (independent of CoinGecko).** The daily closing price on Coinbase Exchange, or on Kraken for tokens Coinbase does not list.

**Sample.** All 21 Solana tokens we found with a USD market on Coinbase or Kraken (SOL, JUP, BONK, WIF, PYTH, JTO, RAY, ORCA, RENDER, HNT, JitoSOL, mSOL, W, TRUMP, POPCAT, MEW, KMNO, DRIFT, TNSR, ZEUS, FIDA), on 45 dates: the 1st and 15th of every month from 15 January 2025 to 15 November 2026. That is 933 token-days with a reference price.

**Heirloom's method** (the same functions the app runs, `pickAtOrBefore` and `reconcileDatePrice` in `src/lib/pricing.ts`):
1. CoinGecko's aggregated price: the last hourly point of `/coins/{id}/market_chart/range` at or before 00:00 UTC of the next day.
2. Cross-check: GeckoTerminal's on-chain daily close for the token (`/onchain/networks/solana/tokens/{mint}/ohlcv/day`). If the two differ by more than 5%, Heirloom uses the on-chain close and shows both numbers to the user.

This measures days that end at midnight UTC. The app also lets the user pick the time zone where the person died; for a day that ends at another hour it applies the same rule at that moment, with the last hourly on-chain close by then (`/ohlcv/hour`) as the cross-check. That variant is not separately measured here.

**Result** (`data/measure/valuation/summary.json`, generated 2026-12-11):

| | Heirloom (with cross-check) | Aggregated price only |
|---|---|---|
| Median difference from the exchange close | 0.14% | 0.14% |
| Within 1% | 95.1% | 93.4% |
| Within 5% | 99.1% | 96.9% |
| 99th percentile | 4.4% | 22.2% |
| Largest difference | 24.4% | 151.5% |

The cross-check replaced the aggregated price in 29 of 933 token-days. What it fixed: CoinGecko's aggregated history for JitoSOL and mSOL ran 5-20% below both exchanges on several dates in January-May 2026, DRIFT ran 10-60% above them in February-May 2026, and ZEUS ran up to 2.5 times Kraken's close; the on-chain closes agreed with the exchanges.

What is left above 5% (8 token-days, all listed in `results.csv`):
- mSOL on 4 dates: there was no on-chain daily close to check against, so the aggregated price (6-20% low) was kept.
- TRUMP on 3 dates and TNSR on 1: here the on-chain close was the outlier (22-24% and 6% above the exchanges) and the aggregated price was right, so the cross-check made these 4 worse; the largest remaining difference (24.4%) is one of them. Heirloom shows both prices in these cases, so an adviser can check.

**Limits.** Only tokens that trade on a big exchange can be checked this way, so this sample is the liquid end of the market; long-tail tokens have no independent price to compare with. The cross-check rule was added after seeing the outliers in this same sample, so the "with cross-check" column is not a held-out test of the rule; the "aggregated price only" column is the untuned baseline.

Reproduce: `node --conditions=react-server --import tsx scripts/measure/valuation-check.ts` (inputs in `data/measure/valuation/inputs.json`, every observed price in `results.csv`). A new run fetches live data and overwrites these files (`git diff` shows what changed). To recompute the summary offline from the saved prices: `node --import tsx scripts/measure/summarize.ts`.

## 2. How often does Heirloom tell a family to ignore a real token?

**Question.** The worst mistake Heirloom can make is to put a real asset in "spam or scam: don't touch": the family would ignore it. How often does that happen?

**Reference (independent of Heirloom and CoinGecko).** Jupiter's list of verified Solana tokens: 3,842 tokens on 2026-12-11 (`data/measure/spam/jupiter-verified.json`). A verified token that Heirloom labels spam is a false alarm.

**Method** (`scripts/measure/spam-false-alarms.ts`). Each token goes through the app's own classifier (`classify` in `src/lib/classify.ts`) with the same CoinGecko inputs a scan uses: on-chain market data and liquidity, token security info for tokens CoinGecko does not list, and the index of CoinGecko-listed Solana coins used to catch copies. Wallet context does not exist here, so two settings are reported: the token was already held on the date of death (the usual case), and a worst case in which every token arrived after it. Two differences from a real scan: token names come from Jupiter's list rather than on-chain metadata, and the "several tokens with the same name in one wallet" rule cannot fire (there is no wallet), so the figures do not bound false alarms caused by that rule. `results.csv` keeps each token's decision in both settings and the main CoinGecko inputs (listing, liquidity, last trade, security flags), so the counts can be recomputed offline (`scripts/measure/summarize.ts`) and any single decision checked by hand. Re-running the classifier itself needs the API: the CoinGecko name index used to catch copies is not saved, and `--snapshot` reuses the saved Jupiter list but fetches current CoinGecko data.

**Result.**

| | Result (`summary.json`, `results.csv`) |
|---|---|
| False alarms, held on the date | 1 of 3,842 (0.03%; 95% CI 0.005-0.15%) |
| False alarms, worst case (every token arrived after the date) | 6 of 3,842 (0.16%) |

**What changed before this run, and why.** An earlier run, before the three rule changes below, put 15 of these verified tokens in "spam" when they were held on the date (listed below). Its full output was not saved, so it is not counted here, and its worst-case figure is not reported. That run showed three rules that hurt real tokens:
1. A web address or a bait word in the name ("looksmax.org", "Free Joby") was treated as a scam signal even for tokens with a real market. Now it counts only when the token has less than $1,000 of liquidity; tokenized stocks named after their company ("JD.com xStock") are no longer read as links.
2. A token sharing the name of a CoinGecko-listed coin was treated as a copy on that alone, which caught genuine tokens such as "Bitget Staked SOL". Now a same-name token is a scam only if it also arrived after the date of death or uses bait.
3. Any worthless token that arrived after the date of death counted as spam. That is also what a dead but genuine project looks like, so such tokens now go to "hard to sell" (value unknown) unless they show bait or deception.

The remaining false alarm is a token called "Watchtower" that uses the symbol wSOL without being Wrapped SOL; Heirloom's rule that a different token using a top token's symbol is an imitation still applies.

**Be careful with this result.** The rules were changed after looking at the earlier run's false alarms, so this run is not an independent test: it shows the rules no longer make those mistakes. `summary.json` and `results.csv` hold this run; the earlier run's 15 false alarms were:

| Symbol | Name | Rule that fired |
|---|---|---|
| LOOKSMAX | looksmax.org | name has a web address |
| Joby | Free Joby | bait word |
| MOTION | MOTION | same name as a listed coin, no market |
| BYE | Bye.fun | name has a web address |
| ETHICS | ethics.ltd | name has a web address |
| wSOL | Watchtower | uses a top token's symbol (still flagged) |
| AAA | aiagent.app | name has a web address |
| MER | Merchs.fun | name has a web address |
| cudisSOL | CUDIS | same name as a listed coin, no market |
| JDx | JD.com xStock | name has a web address |
| FLWSx | 1-800-Flowers.com xStock | name has a web address |
| ENERGY | Energy Dollar | same name as a listed coin, no market |
| BGSOL | Bitget Staked SOL | same name as a listed coin, no market |
| 420BLAZEIT | 🔥420BLAZEIT🔥 | bait emoji |
| TEST | Test | same name as a listed coin, no market |

**Not measured.** How much real spam Heirloom catches: there is no independent public list of Solana spam tokens to check against, so we only report the false-alarm side. Collectibles (NFTs, including compressed ones) were not part of this test; their checks are covered by unit tests only. Every "spam" label in the app shows the reasons that triggered it.
