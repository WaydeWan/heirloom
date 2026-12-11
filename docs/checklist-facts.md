# Sources for the facts in Heirloom's next-steps checklist

Every factual statement in `src/lib/checklist.ts` and `src/lib/solana/stake.ts`, with where it was checked (2026-12-10).

| Statement in the app | Source |
|---|---|
| Closing an empty token account returns its SOL deposit (rent) to the wallet; a token account must be empty to be closed. | SPL Token docs, "Rent-exemption" and "Closing accounts": token accounts "must contain enough SOL to be considered rent exempt"; "When closing an Account, all remaining SOL will be transferred to another Solana account"; "Non-native Accounts must have a balance of zero to be closed." https://www.solana-program.com/docs/token |
| Staked SOL has to be unstaked (deactivated) before it can be withdrawn, and that usually completes at the end of the current epoch, though it can take more epochs. | Anza (Agave) docs, "Stake Delegation and Rewards": "some cooldown epochs are required before the account is fully deactivated, and the stake available for withdrawal." https://docs.anza.xyz/consensus/stake-delegation-and-rewards |
| How long until the current epoch ends. | Computed live from `getEpochInfo` (slots left in the epoch) and `getRecentPerformanceSamples` (recent seconds per slot). |
| Epochs last about two days (used only when the live figure is unavailable). | 432,000 slots per epoch (from `getEpochInfo`, `slotsInEpoch`) at roughly 0.4 s per slot ≈ 2 days. |
| A stake account may have a lockup and a separate withdraw authority. | Stake account state as returned by the RPC (`meta.lockup`, `meta.authorized.withdrawer`); same Anza page. |
| Burning tokens and closing their account is possible only for the account's owner, and only if the issuer has not frozen it. | SPL Token docs, "Burning" and "Freezing accounts". https://www.solana-program.com/docs/token |
| Liquid staking tokens can be swapped on an exchange or redeemed through their issuer. | They are ordinary SPL tokens issued by stake pools (e.g. Jito, Marinade); Heirloom shows their live CoinGecko market and liquidity. |
| Whoever has the recovery phrase or private key controls the wallet. | Basic property of Solana keypairs: transactions are authorised only by signatures from the private key. |
| Coins held on an exchange do not appear on the person's own wallet address. | Exchange balances are held in the exchange's own wallets; they are not on the customer's address. |
