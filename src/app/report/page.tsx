import { ReportView } from "@/components/report/ReportView";
import { isValidTimeZone } from "@/lib/dates";

export const dynamic = "force-dynamic";

export default async function ReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const address = typeof sp.address === "string" ? sp.address.trim() : "";
  const date = typeof sp.date === "string" ? sp.date.trim() : "";
  const tz = typeof sp.tz === "string" && isValidTimeZone(sp.tz) ? sp.tz : "UTC";
  if (!address || !date) return <div className="mx-auto max-w-3xl px-5 py-16">Missing wallet or date.</div>;
  return <ReportView address={address} date={date} tz={tz} />;
}
