// Prints the on-chain name of SPL Governance realms (printable strings in the realm account).
const RPC = "https://api.mainnet-beta.solana.com";
const realms = process.argv.slice(2);
const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "getMultipleAccounts", params: [realms, { encoding: "base64" }] }) });
const j = (await r.json()) as { result: { value: Array<{ data: [string, string] } | null> } };
j.result.value.forEach((a, i) => {
  if (!a) return console.log(realms[i], "missing");
  const b = Buffer.from(a.data[0], "base64");
  const strings = (b.toString("latin1").match(/[\x20-\x7e]{4,}/g) ?? []).filter((s) => !/^[A-Za-z0-9+/=]{20,}$/.test(s));
  console.log(realms[i].slice(0, 8), "->", strings.slice(0, 4).join(" | "));
});
