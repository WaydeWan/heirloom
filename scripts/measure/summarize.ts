// Recomputes both measurement summaries from the saved CSV files, without any network access.
// Usage: node --import tsx scripts/measure/summarize.ts

import { readFileSync } from "node:fs";

function parseCsv(text: string): Array<Record<string, string>> {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const [head, ...body] = rows.filter((r) => r.length > 1);
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

function quantile(xs: number[], q: number) {
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * q;
  const lo = Math.floor(i);
  const hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}

// 1. Date-of-death prices.
const val = parseCsv(readFileSync("data/measure/valuation/results.csv", "utf8"));
const diffs: number[] = [];
const agg: number[] = [];
for (const r of val) {
  const d = r.heirloom_diff_vs_coinbase_pct || r.heirloom_diff_vs_kraken_pct;
  if (d) diffs.push(Number(d));
  if (r.aggregated_diff_vs_reference_pct) agg.push(Number(r.aggregated_diff_vs_reference_pct));
}
const share = (xs: number[], x: number) => (xs.filter((d) => d <= x).length / xs.length) * 100;
for (const [label, xs] of [
  ["with cross-check", diffs],
  ["aggregated only", agg],
] as const) {
  console.log(
    `Prices, ${label}: n=${xs.length} median=${quantile(xs, 0.5).toFixed(3)}% within1%=${share(xs, 1).toFixed(1)}% within5%=${share(xs, 5).toFixed(1)}% p99=${quantile(xs, 0.99).toFixed(2)}% max=${Math.max(...xs).toFixed(2)}%`,
  );
}
console.log(`On-chain close used: ${val.filter((r) => r.heirloom_source === "onchain").length}`);

// 2. False spam alarms.
const spam = parseCsv(readFileSync("data/measure/spam/results.csv", "utf8"));
const held = spam.filter((r) => r.group_held_on_date === "spam");
const worst = spam.filter((r) => r.group_worst_case === "spam");
console.log(`False alarms: ${held.length} of ${spam.length} held on the date; ${worst.length} in the worst case`);
for (const r of held) console.log(`  ${r.symbol} (${r.mint}): ${r.flags}`);
