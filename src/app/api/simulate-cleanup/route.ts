import { PublicKey } from "@solana/web3.js";
import { batchItems, buildTransaction, lamportsReturned, type CleanupItem } from "@/lib/solana/cleanupTx";
import { TOKEN_2022_PROGRAM, TOKEN_PROGRAM } from "@/lib/solana/constants";
import { clientIp, isValidAddress, rateLimit } from "@/lib/server/guard";
import { getTokenAccounts, rpc } from "@/lib/server/rpc";
import { requestDeadline } from "@/lib/server/http";
import { redact } from "@/lib/server/env";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Read-only preview of the clean-up for any wallet: builds the close / burn transactions the owner
// would sign and runs them through Solana's transaction simulator (no signature, nothing is sent).

interface SimResult {
  ok: boolean;
  error: string | null;
  unitsConsumed: number | null;
  accounts: number;
  lamports: number;
}

export async function POST(req: Request) {
  // Every request it starts must finish inside the 60-second limit.
  return requestDeadline.run(Date.now() + (process.env.VERCEL ? 52_000 : 150_000), () => handle(req));
}

async function handle(req: Request): Promise<Response> {
  const rl = rateLimit(`sim:${clientIp(req)}`, 10, 10 * 60_000);
  if (!rl.ok) return Response.json({ error: "Too many requests. Please wait a few minutes." }, { status: 429 });
  let body: { address?: unknown; burn?: unknown };
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Bad request." }, { status: 400 });
  }
  const address = typeof body.address === "string" ? body.address.trim() : "";
  if (!isValidAddress(address)) return Response.json({ error: "Invalid address." }, { status: 400 });
  const burnSet = new Set(Array.isArray(body.burn) ? body.burn.filter((x): x is string => typeof x === "string").slice(0, 200) : []);

  try {
    const [spl, t22] = await Promise.all([getTokenAccounts(address, TOKEN_PROGRAM), getTokenAccounts(address, TOKEN_2022_PROGRAM).catch(() => [])]);
    const items: CleanupItem[] = [];
    for (const [list, program] of [
      [spl, "spl-token"],
      [t22, "token-2022"],
    ] as const) {
      for (const a of list) {
        const info = a.account.data.parsed.info;
        if (info.state === "frozen") continue;
        if (info.closeAuthority && info.closeAuthority !== address) continue;
        // Token-2022 accounts still holding withheld transfer fees cannot be closed as they are.
        const withheld = (info.extensions ?? []).find((e) => e.extension === "transferFeeAmount");
        if (withheld?.state && Number((withheld.state as { withheldAmount?: number }).withheldAmount ?? 0) > 0) continue;
        const empty = info.tokenAmount.amount === "0";
        // Only accounts the scan flagged as spam are burned; everything else is left alone.
        if (!empty && !burnSet.has(a.pubkey)) continue;
        items.push({
          account: a.pubkey,
          mint: info.mint,
          program,
          amountRaw: info.tokenAmount.amount,
          decimals: info.tokenAmount.decimals,
          lamports: a.account.lamports,
          action: empty ? "close" : "burn-and-close",
        });
      }
    }
    if (items.length === 0) return Response.json({ items: 0, transactions: [], lamports: 0 });

    const owner = new PublicKey(address);
    // A program-derived address (a DAO treasury, a vault) has no private key: a person cannot sign
    // for it, so the clean-up would have to go through that program.
    const programControlled = !PublicKey.isOnCurve(owner.toBytes());
    // Only what is actually simulated is reported.
    const batches = batchItems(items).slice(0, 10);
    const simulated = batches.flat();
    const { value: bh } = await rpc<{ value: { blockhash: string } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
    const results: SimResult[] = [];
    for (const batch of batches) {
      const tx = buildTransaction(owner, batch, bh.blockhash);
      const b64 = Buffer.from(tx.serialize()).toString("base64");
      const sim = await rpc<{ value: { err: unknown; unitsConsumed?: number } }>("simulateTransaction", [
        b64,
        { encoding: "base64", sigVerify: false, replaceRecentBlockhash: true, commitment: "confirmed" },
      ]);
      results.push({
        ok: sim.value.err === null,
        error: sim.value.err === null ? null : JSON.stringify(sim.value.err),
        unitsConsumed: sim.value.unitsConsumed ?? null,
        accounts: batch.length,
        lamports: lamportsReturned(batch),
      });
    }
    return Response.json({
      items: simulated.length,
      notSimulated: items.length - simulated.length,
      closeOnly: simulated.filter((i) => i.action === "close").length,
      burn: simulated.filter((i) => i.action === "burn-and-close").length,
      transactions: results,
      lamports: results.filter((r) => r.ok).reduce((s, r) => s + r.lamports, 0),
      programControlled,
    });
  } catch (e) {
    console.error("simulate-cleanup failed:", redact(e instanceof Error ? e.message : String(e)));
    return Response.json({ error: "Could not run the simulation right now. Please try again later." }, { status: 502 });
  }
}
