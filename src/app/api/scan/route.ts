import { scanWallet } from "@/lib/server/scan";
import { resolveSolName } from "@/lib/server/sns";
import { clientIp, endScan, isSolName, isValidAddress, rateLimit, tryStartScan } from "@/lib/server/guard";
import { TtlCache } from "@/lib/server/http";
import type { ScanEvent, ScanResult } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const resultCache = new TtlCache<ScanResult>(200);

function line(ev: ScanEvent): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(JSON.stringify(ev) + "\n") as Uint8Array<ArrayBuffer>;
}

function jsonError(status: number, message: string, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify({ type: "error", message } satisfies ScanEvent) + "\n", {
    status,
    headers: { "content-type": "application/x-ndjson; charset=utf-8", ...headers },
  });
}

export async function POST(req: Request) {
  let body: { address?: unknown; date?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "Send a JSON body with an address and a date.");
  }
  const rawAddress = typeof body.address === "string" ? body.address.trim() : "";
  const date = typeof body.date === "string" ? body.date.trim() : "";
  if (!rawAddress || !date) return jsonError(400, "Please enter a wallet address and a date.");
  if (!isValidAddress(rawAddress) && !isSolName(rawAddress)) {
    return jsonError(400, "That doesn't look like a Solana wallet address. It should be 32 to 44 letters and numbers, or a name ending in .sol.");
  }

  const cacheKey = `${rawAddress}|${date}`;
  const cached = resultCache.get(cacheKey);
  if (cached) {
    return new Response(line({ type: "result", result: cached }), { headers: { "content-type": "application/x-ndjson; charset=utf-8" } });
  }

  const ip = clientIp(req);
  const rl = rateLimit(`scan:${ip}`, 20, 10 * 60_000);
  if (!rl.ok) {
    return jsonError(429, `Too many lookups from your connection. Please wait ${Math.ceil(rl.retryAfterSec / 60)} minute(s) and try again.`, {
      "retry-after": String(rl.retryAfterSec),
    });
  }
  if (!tryStartScan()) return jsonError(503, "Heirloom is busy with other lookups right now. Please try again in a minute.");

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        let address = rawAddress;
        let inputName: string | null = null;
        if (isSolName(rawAddress)) {
          controller.enqueue(line({ type: "progress", step: `Looking up ${rawAddress.toLowerCase()}` }));
          const resolved = await resolveSolName(rawAddress);
          if (!resolved) {
            controller.enqueue(line({ type: "error", message: `We couldn't find the name ${rawAddress}. Check the spelling, or paste the wallet address instead.` }));
            return;
          }
          address = resolved;
          inputName = rawAddress.toLowerCase();
        }
        for await (const ev of scanWallet({ address, inputName, dateOfDeath: date })) {
          if (ev.type === "result" && !ev.result.pricesIncomplete) resultCache.set(cacheKey, ev.result, 10 * 60_000);
          controller.enqueue(line(ev));
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : "Unknown error";
        console.error("scan failed:", msg);
        controller.enqueue(line({ type: "error", message: "Something went wrong while reading the blockchain. Please try again in a minute." }));
      } finally {
        endScan();
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" },
  });
}
