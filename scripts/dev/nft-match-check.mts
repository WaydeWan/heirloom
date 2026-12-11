// Checks the NFT -> CoinGecko collection matching chain for one NFT mint (read-only).
import { existsSync, readFileSync } from "node:fs";
for (const line of existsSync(".env") ? readFileSync(".env", "utf8").split(/\r?\n/) : []) {
  const m = /^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2];
}
const { PublicKey } = await import("@solana/web3.js");
const { getMultipleAccountsBase64, rpc } = await import("../../src/lib/server/rpc");
const { parseMetadata, base64ToBytes } = await import("../../src/lib/solana/metaplex");
const { nftListSolana, nftCollection } = await import("../../src/lib/server/coingecko");
const { foldName } = await import("../../src/lib/lookalike");
const META = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
const pda = (m: string) => PublicKey.findProgramAddressSync([Buffer.from("metadata"), META.toBuffer(), new PublicKey(m).toBuffer()], META)[0].toBase58();
const mint = process.argv[2];
const [a] = await getMultipleAccountsBase64([pda(mint)]);
const md = parseMetadata(base64ToBytes(a!.data[0]))!;
console.log("item:", md.name, "| symbol:", md.symbol, "| collection:", md.collection);
const [c] = await getMultipleAccountsBase64([pda(md.collection!.key)]);
const cmd = parseMetadata(base64ToBytes(c!.data[0]))!;
console.log("collection NFT name:", cmd.name);
const list = await nftListSolana();
const hit = list.find((n) => foldName(n.name) === foldName(cmd.name));
console.log("CoinGecko match:", hit?.id ?? "none", "| solana collections in list:", list.length);
if (hit) console.log("floor:", (await nftCollection(hit.id))?.floor_price);
try {
const largest = await rpc<{ value: Array<{ address: string; amount: string }> }>("getTokenLargestAccounts", [mint]);
const holderAcct = largest.value.find((v) => v.amount === "1")?.address;
const info = await rpc<{ value: { data: { parsed: { info: { owner: string } } } } }>("getAccountInfo", [holderAcct, { encoding: "jsonParsed" }]);
console.log("holder (for an internal test scan only):", info.value.data.parsed.info.owner);
} catch (e) { console.log("holder lookup failed:", (e as Error).message); }
