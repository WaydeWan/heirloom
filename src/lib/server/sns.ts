import "server-only";
import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { NAME_SERVICE_PROGRAM, SOL_TLD_AUTHORITY } from "../solana/constants";
import { getMultipleAccountsBase64 } from "./rpc";
import { base64ToBytes, base58 } from "../solana/metaplex";

// Resolve a `.sol` name (Solana Name Service) to the wallet that owns it.
// Name account = PDA(sha256("SPL Name Service" + name), 32 zero bytes, .sol TLD) under the name program.
// Its data starts with parent (32 bytes), owner (32 bytes), class (32 bytes).

export function solNameAccount(name: string): PublicKey {
  const label = name.toLowerCase().replace(/\.sol$/, "");
  const hashed = createHash("sha256").update("SPL Name Service" + label, "utf8").digest();
  const [key] = PublicKey.findProgramAddressSync(
    [hashed, Buffer.alloc(32), new PublicKey(SOL_TLD_AUTHORITY).toBuffer()],
    new PublicKey(NAME_SERVICE_PROGRAM),
  );
  return key;
}

export async function resolveSolName(name: string): Promise<string | null> {
  const label = name.toLowerCase().replace(/\.sol$/, "");
  if (!/^[a-z0-9-_]{1,63}$/.test(label)) return null;
  const key = solNameAccount(label);
  const [acct] = await getMultipleAccountsBase64([key.toBase58()]);
  if (!acct || acct.owner !== NAME_SERVICE_PROGRAM) return null;
  const bytes = base64ToBytes(acct.data[0]);
  if (bytes.length < 96) return null;
  return base58(bytes.slice(32, 64));
}
