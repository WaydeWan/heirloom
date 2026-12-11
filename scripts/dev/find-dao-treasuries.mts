// Lists SPL Governance (Realms) native treasuries with SOL, to pick a public sample wallet.
import { PublicKey } from "@solana/web3.js";
const RPC = "https://api.mainnet-beta.solana.com";
const GOV = new PublicKey("GovER5Lthms3bLBqWub97yVrMmEogzX7xNjdXpPPCVZw");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function rpc<T>(method: string, params: unknown[]): Promise<T> {
  for (let i = 0; i < 8; i++) {
    const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    const j = (await r.json()) as { result?: T; error?: { code: number } };
    if (j.error?.code === 429 || r.status === 429) { await sleep(2500 * (i + 1)); continue; }
    if (j.error) throw new Error(JSON.stringify(j.error));
    return j.result as T;
  }
  throw new Error("rate limited");
}
// GovernanceV2 accounts (type byte 18 = base58 "K"); bytes 1..33 = realm.
const govs = await rpc<Array<{ pubkey: string; account: { data: [string, string] } }>>("getProgramAccounts", [
  GOV.toBase58(), { encoding: "base64", dataSlice: { offset: 1, length: 32 }, filters: [{ memcmp: { offset: 0, bytes: "K" } }] },
]);
console.log("governance accounts:", govs.length);
const treasuries = govs.map((g) => ({
  gov: g.pubkey,
  realm: new PublicKey(Buffer.from(g.account.data[0], "base64")).toBase58(),
  treasury: PublicKey.findProgramAddressSync([Buffer.from("native-treasury"), new PublicKey(g.pubkey).toBuffer()], GOV)[0].toBase58(),
}));
const rich: Array<{ treasury: string; realm: string; sol: number }> = [];
for (let i = 0; i < treasuries.length; i += 100) {
  const chunk = treasuries.slice(i, i + 100);
  const res = await rpc<{ value: Array<{ lamports: number } | null> }>("getMultipleAccounts", [chunk.map((t) => t.treasury), { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]);
  res.value.forEach((a, j) => { if (a && a.lamports > 2e9) rich.push({ treasury: chunk[j].treasury, realm: chunk[j].realm, sol: a.lamports / 1e9 }); });
  await sleep(300);
}
rich.sort((a, b) => b.sol - a.sol);
console.log("treasuries with > 2 SOL:", rich.length);
const out: Array<Record<string, unknown>> = [];
for (const t of rich.slice(0, 60)) {
  const [spl, stakeS, stakeW] = await Promise.all([
    rpc<{ value: Array<{ account: { data: { parsed: { info: { tokenAmount: { amount: string; decimals: number } } } } } }> }>("getTokenAccountsByOwner", [t.treasury, { programId: "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA" }, { encoding: "jsonParsed" }]),
    rpc<unknown[]>("getProgramAccounts", ["Stake11111111111111111111111111111111111111", { encoding: "base64", dataSlice: { offset: 0, length: 0 }, filters: [{ memcmp: { offset: 12, bytes: t.treasury } }] }]),
    rpc<unknown[]>("getProgramAccounts", ["Stake11111111111111111111111111111111111111", { encoding: "base64", dataSlice: { offset: 0, length: 0 }, filters: [{ memcmp: { offset: 44, bytes: t.treasury } }] }]),
  ]);
  const accts = spl.value.length;
  const empty = spl.value.filter((a) => a.account.data.parsed.info.tokenAmount.amount === "0").length;
  const nft = spl.value.filter((a) => a.account.data.parsed.info.tokenAmount.decimals === 0 && a.account.data.parsed.info.tokenAmount.amount === "1").length;
  const stakes = new Set([...(stakeS as Array<{ pubkey: string }>), ...(stakeW as Array<{ pubkey: string }>)].map((s) => s.pubkey)).size;
  out.push({ ...t, sol: Math.round(t.sol), accts, empty, nft, stakes });
  console.log(JSON.stringify(out[out.length - 1]));
  await sleep(400);
}
