import { ScanView } from "@/components/results/ScanView";
import Link from "next/link";

export const dynamic = "force-dynamic";

export default async function WalletPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const address = typeof sp.address === "string" ? sp.address.trim() : "";
  const date = typeof sp.date === "string" ? sp.date.trim() : "";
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
  return <ScanView key={`${address}|${date}`} address={address} date={date} isSample={sp.sample === "1"} />;
}
