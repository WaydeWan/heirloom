import { resolveSolName } from "../../src/lib/server/sns";
for (const n of process.argv.slice(2)) console.log(n, "->", await resolveSolName(n));
