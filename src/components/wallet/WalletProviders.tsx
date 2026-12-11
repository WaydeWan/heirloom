"use client";

import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { WalletModalProvider } from "@solana/wallet-adapter-react-ui";
import "@solana/wallet-adapter-react-ui/styles.css";

// Devnet only in this version. Wallets are found through the Wallet Standard (Phantom, Solflare,
// Backpack, ...), so no wallet-specific adapters are bundled.
export const DEVNET_RPC = process.env.NEXT_PUBLIC_SOLANA_DEVNET_RPC ?? "https://api.devnet.solana.com";

export function WalletProviders({ children }: { children: React.ReactNode }) {
  return (
    <ConnectionProvider endpoint={DEVNET_RPC} config={{ commitment: "confirmed" }}>
      <WalletProvider wallets={[]} autoConnect={false}>
        <WalletModalProvider>{children}</WalletModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
