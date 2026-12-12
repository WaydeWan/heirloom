import { scanWallet } from "@/lib/server/scan";
import { resolveSolName } from "@/lib/server/sns";
import { clientIp, endScan, isSolName, isValidAddress, rateLimit, tryStartScan } from "@/lib/server/guard";
import { isValidTimeZone } from "@/lib/dates";
import { requestDeadline, TtlCache } from "@/lib/server/http";
import { redact } from "@/lib/server/env";
import type { ScanEvent, ScanResult } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const resultCache = new TtlCache<ScanResult>(200);

function line(ev: ScanEvent): Uint8Array<ArrayBuffer> {
  return new TextEncoder().encode(JSON.stringify(ev) + "\n") as Uint8Array<ArrayBuffer>;
}

function jsonError(status: number, message: string, headers: Record<string, string> = {}, check?: "address" | "date") {
  return new Response(JSON.stringify({ type: "error", message, check } satisfies ScanEvent) + "\n", {
    status,
    headers: { "content-type": "application/x-ndjson; charset=utf-8", ...headers },
  });
}

export async function POST(req: Request) {
  let body: { address?: unknown; date?: unknown; tz?: unknown };
  try {
    body = await req.json();
  } catch {
    return jsonError(400, "Send a JSON body with an address and a date.");
  }
  const rawAddress = typeof body.address === "string" ? body.address.trim() : "";
  const date = typeof body.date === "string" ? body.date.trim() : "";
  const tz = typeof body.tz === "string" && body.tz.trim() ? body.tz.trim() : "UTC";
  if (!rawAddress || !date) return jsonError(400, "Please enter a wallet address and a date.");
  if (!isValidTimeZone(tz)) return jsonError(400, "Please choose a time zone from the list.");
  if (!isValidAddress(rawAddress) && !isSolName(rawAddress)) {
    return jsonError(400, "That doesn't look like a Solana wallet address. It should be 32 to 44 letters and numbers, or a name ending in .sol.", {}, "address");
  }

  const cacheKey = `${rawAddress}|${date}|${tz}`;
  const cached = resultCache.get(cacheKey);
  if (cached) {
    return new Response(line({ type: "result", result: cached }), { headers: { "content-type": "application/x-ndjson; charset=utf-8" } });
  }

  // Busy first: a lookup turned away because the server is busy does not use up the visitor's allowance.
  if (!tryStartScan()) return jsonError(503, "Heirloom is busy with other lookups right now. Please try again in a minute.");
  const ip = clientIp(req);
  const rl = rateLimit(`scan:${ip}`, 20, 10 * 60_000);
  if (!rl.ok) {
    endScan();
    const minutes = Math.ceil(rl.retryAfterSec / 60);
    return jsonError(429, `Too many lookups from your connection. Please wait ${minutes} minute${minutes === 1 ? "" : "s"} and try again.`, {
      "retry-after": String(rl.retryAfterSec),
    });
  }

  // On Vercel everything the scan starts must finish inside the 60-second limit, leaving time to send
  // the result; on someone's own machine there is no such limit, so slow keyless lookups get longer.
  const deadline = Date.now() + (process.env.VERCEL ? 52_000 : 150_000);
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      return requestDeadline.run(deadline, async () => {
        try {
          let address = rawAddress;
          let inputName: string | null = null;
          if (isSolName(rawAddress)) {
            controller.enqueue(line({ type: "progress", step: `Looking up ${rawAddress.toLowerCase()}` }));
            const resolved = await resolveSolName(rawAddress);
            if (!resolved) {
              controller.enqueue(line({ type: "error", check: "address", message: `We couldn't find the name ${rawAddress}. Check the spelling, or paste the wallet address instead.` }));
              return;
            }
            address = resolved;
            inputName = rawAddress.toLowerCase();
          }
          for await (const ev of scanWallet({ address, inputName, dateOfDeath: date, timeZone: tz })) {
            // Results a retry could improve (a price or part of the history did not load) are not kept.
            const retryable = ev.type === "result" && (ev.result.pricesIncomplete || ev.result.rebuild.reason === "lookup-failed" || ev.result.rebuild.reason === "time-limit");
            if (ev.type === "result" && !retryable) resultCache.set(cacheKey, ev.result, 10 * 60_000);
            controller.enqueue(line(ev));
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : "Unknown error";
          console.error("scan failed:", redact(msg));
          controller.enqueue(line({ type: "error", message: "Something went wrong while reading the blockchain. Please try again in a minute." }));
        } finally {
          endScan();
          controller.close();
        }
      });
    },
  });
  return new Response(stream, {
    headers: { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store", "x-accel-buffering": "no" },
  });
}
