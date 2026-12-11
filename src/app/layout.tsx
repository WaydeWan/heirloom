import type { Metadata } from "next";
import Link from "next/link";
import { Inter, Newsreader } from "next/font/google";
import "./globals.css";
import { Attribution, Disclaimer } from "@/components/Attribution";

const inter = Inter({ subsets: ["latin"], variable: "--font-inter", display: "swap" });
const newsreader = Newsreader({ subsets: ["latin"], variable: "--font-newsreader", display: "swap", style: ["normal", "italic"] });

export const metadata: Metadata = {
  title: "Heirloom: a loved one's Solana wallet, explained",
  description:
    "For families and executors: see what's in a loved one's Solana wallet, what it was worth on the date of death, and what to do next. No keys needed.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${inter.variable} ${newsreader.variable}`}>
      <body className="min-h-screen">
        <header className="no-print border-b border-line bg-paper/90">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-5 py-4">
            <Link href="/" className="flex items-baseline gap-2" aria-label="Heirloom home">
              <Logo />
              <span className="font-serif text-2xl font-semibold tracking-tight text-ink">Heirloom</span>
            </Link>
            <nav className="flex items-center gap-5 text-sm text-muted">
              <Link href="/about" className="hover:text-ink">
                How it works
              </Link>
              <Link href="/letter" className="hover:text-ink">
                Family letter
              </Link>
              <Link href="/cleanup" className="hover:text-ink">
                Clean-up
              </Link>
            </nav>
          </div>
        </header>
        <main>{children}</main>
        <footer className="no-print mt-16 border-t border-line">
          <div className="mx-auto max-w-5xl space-y-3 px-5 py-8">
            <Attribution />
            <Disclaimer />
            <p className="text-xs text-muted">
              Heirloom never asks for a recovery phrase or private key, and keeps no database of the wallets you look up.{" "}
              <Link href="/about#privacy" className="underline underline-offset-2">
                Privacy
              </Link>
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}

function Logo() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" className="translate-y-0.5">
      <circle cx="12" cy="12" r="10.5" fill="none" stroke="currentColor" strokeWidth="1.5" className="text-accent" />
      <path d="M12 6.5c-2.2 2-3.3 3.9-3.3 5.6a3.3 3.3 0 0 0 6.6 0c0-1.7-1.1-3.6-3.3-5.6Z" fill="currentColor" className="text-accent" />
      <path d="M12 15.5v3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" className="text-accent" />
    </svg>
  );
}
