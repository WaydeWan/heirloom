import "server-only";
import { createHash } from "node:crypto";
import { PublicKey } from "@solana/web3.js";
import { NAME_SERVICE_PROGRAM, SOL_TLD_AUTHORITY, SYSTEM_PROGRAM } from "../solana/constants";
import { getMultipleAccountsBase64, rpc } from "./rpc";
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

/** The wallet holding a one-of-one token: token accounts for that mint with a balance of 1. */
async function nftHolder(mint: string): Promise<string | null> {
  type Parsed = { pubkey: string; account: { data: { parsed: { info: { owner: string; tokenAmount: { amount: string } } } } } };
  try {
    const accts = await rpc<Parsed[]>("getProgramAccounts", [
      "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
      { encoding: "jsonParsed", filters: [{ dataSize: 165 }, { memcmp: { offset: 0, bytes: mint } }] },
    ]);
    const held = accts.find((a) => a.account.data.parsed.info.tokenAmount.amount === "1");
    if (held) return held.account.data.parsed.info.owner;
  } catch {
    /* try the other method */
  }
  try {
    const largest = await rpc<{ value: Array<{ address: string; amount: string }> }>("getTokenLargestAccounts", [mint, { commitment: "confirmed" }]);
    const holding = largest.value.find((v) => v.amount === "1")?.address;
    if (!holding) return null;
    const info = await rpc<{ value: { data: { parsed?: { info?: { owner?: string } } } } | null }>("getAccountInfo", [holding, { encoding: "jsonParsed" }]);
    return info.value?.data?.parsed?.info?.owner ?? null;
  } catch {
    return null;
  }
}

// A name "tokenized" into an NFT is owned by a record of the Name Tokenizer program; the person who
// holds that NFT is the real owner. Record layout: tag, nonce, name account, owner, NFT mint.
const NAME_TOKENIZER_PROGRAM = "nftD3vbNkNqfj2Sd3HZwbpw4BxxKWr4AjGb9X38JeZk";

export async function resolveSolName(name: string): Promise<string | null> {
  const label = name.toLowerCase().replace(/\.sol$/, "");
  if (!/^[a-z0-9-_]{1,63}$/.test(label)) return null;
  const key = solNameAccount(label);
  const [acct] = await getMultipleAccountsBase64([key.toBase58()]);
  if (!acct || acct.owner !== NAME_SERVICE_PROGRAM) return null;
  const bytes = base64ToBytes(acct.data[0]);
  if (bytes.length < 96) return null;
  const owner = base58(bytes.slice(32, 64));

  const [ownerAcct] = await getMultipleAccountsBase64([owner]);
  if (ownerAcct && ownerAcct.owner === NAME_TOKENIZER_PROGRAM) {
    const rec = base64ToBytes(ownerAcct.data[0]);
    if (rec.length < 98) return null;
    const nftMint = base58(rec.slice(66, 98));
    return nftHolder(nftMint);
  }
  // Anything else owned by a program is not a person's wallet.
  if (ownerAcct && ownerAcct.owner !== SYSTEM_PROGRAM) return null;
  return owner;
}
