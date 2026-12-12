import { ScanView } from "@/components/results/ScanView";
import { looksSecret } from "@/lib/secrets";
import { isValidTimeZone } from "@/lib/dates";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function WalletPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const address = typeof sp.address === "string" ? sp.address.trim() : "";
  const date = typeof sp.date === "string" ? sp.date.trim() : "";
  const tz = typeof sp.tz === "string" && isValidTimeZone(sp.tz) ? sp.tz : "UTC";
  if (!address || !date) {
    return (
      <div className="mx-auto max-w-3xl px-5 py-16">
        <h1 className="font-serif text-3xl font-semibold">Missing wallet or date</h1>
        <p className="mt-3 text-muted">Please start from the home page.</p>
        <Link href="/" className="mt-6 inline-block text-accent underline">
          Go to the start
        </Link>
      </div>
    );
  }
  if (looksSecret(address)) {
    // Never echo it: a link can carry a pasted recovery phrase or key.
    return (
      <div className="mx-auto max-w-3xl px-5 py-16">
        <h1 className="font-serif text-3xl font-semibold">That was not a wallet address</h1>
        <p className="mt-3 text-muted">
          It looked like a recovery phrase or a private key, so Heirloom did not use it. Never type or paste these into any website. Heirloom only needs the
          public wallet address.
        </p>
        <Link href="/" className="mt-6 inline-block text-accent underline">
          Go to the start
        </Link>
      </div>
    );
  }
  return <ScanView key={`${address}|${date}|${tz}`} address={address} date={date} tz={tz} isSample={sp.sample === "1"} />;
}
