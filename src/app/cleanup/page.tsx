import { CleanupView } from "@/components/cleanup/CleanupView";

export const metadata = { title: "Clean-up · Heirloom" };
export const dynamic = "force-dynamic";

export default async function CleanupPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const address = typeof sp.address === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(sp.address) ? sp.address : null;
  return <CleanupView address={address} />;
}
