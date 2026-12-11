import { LetterView } from "@/components/letter/LetterView";

export const metadata = { title: "A letter for your family · Heirloom" };
export const dynamic = "force-dynamic";

export default async function LetterPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const address = typeof sp.address === "string" ? sp.address.trim() : "";
  return <LetterView initialAddress={address} />;
}
