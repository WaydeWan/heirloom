import Link from "next/link";
import { AddressForm } from "@/components/AddressForm";

export default function Home() {
  return (
    <div className="mx-auto max-w-5xl px-5">
      <section className="grid gap-10 pt-12 pb-10 md:grid-cols-[1.15fr_1fr] md:pt-16">
        <div>
          <p className="text-sm font-medium uppercase tracking-wider text-accent">For families and executors</p>
          <h1 className="mt-3 font-serif text-4xl leading-tight font-semibold tracking-tight text-ink md:text-5xl">
            When someone you love leaves behind a crypto wallet.
          </h1>
          <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted">
            Heirloom shows what is in their Solana wallet, what it was worth on the day they died, and what to do next, in plain words. You only need
            the wallet&apos;s public address.
          </p>
          <div className="mt-8 rounded-xl border border-line bg-card p-6 shadow-sm">
            <AddressForm />
          </div>
        </div>
        <aside className="space-y-5 md:pt-24">
          <div className="rounded-xl border border-spam/30 bg-spam-soft p-5">
            <h2 className="font-serif text-xl font-semibold text-spam">Never share the recovery phrase</h2>
            <p className="mt-2 text-[15px] leading-relaxed text-ink">
              Heirloom never asks for a recovery phrase (12 or 24 words) or a private key, and you should never type them into any website. Anyone who
              asks for them, even someone offering help, can take everything in the wallet.
            </p>
          </div>
          <Link href="/letter" className="block rounded-xl border border-accent/30 bg-accent-soft p-5 hover:shadow-sm">
            <span className="font-serif text-lg font-semibold text-accent">Planning ahead for your own wallet?</span>
            <span className="mt-1 block text-[15px] leading-relaxed text-ink">
              Print a one-page letter for your family: what your wallet holds, what is easy to miss, and what to do. No vault and no keys. →
            </span>
          </Link>
          <ol className="space-y-4 rounded-xl border border-line bg-card p-5 text-[15px] leading-relaxed">
            <li>
              <span className="font-serif text-lg font-semibold">1. A complete list.</span> SOL, tokens, staked SOL, collectibles, and the small deposits
              you can get back, including things wallet apps often hide.
            </li>
            <li>
              <span className="font-serif text-lg font-semibold">2. Value on two dates.</span> The date of death and today, using CoinGecko market data,
              with the source of every price.
            </li>
            <li>
              <span className="font-serif text-lg font-semibold">3. Three simple groups.</span> Has real value, hard to sell, and spam to leave alone,
              each with the reason.
            </li>
            <li>
              <span className="font-serif text-lg font-semibold">4. A report and next steps.</span> A printable report for the lawyer or accountant, and a
              checklist of what to do.
            </li>
          </ol>
        </aside>
      </section>
    </div>
  );
}
