import { describe, expect, it } from "vitest";
import { noteStakeAccounts } from "./stakeOps";
import type { ParsedTransaction } from "./rpc";

// Made-up addresses: the wallet, a stake account and a newly created one.
const OWNER = "Owner1111111111111111111111111111111111111";
const STAKE_A = "StakeA111111111111111111111111111111111111";
const STAKE_B = "StakeB111111111111111111111111111111111111";
const STAKE_PROGRAM = "Stake11111111111111111111111111111111111111";
const SYSTEM_PROGRAM = "11111111111111111111111111111111";

function tx(slot: number, keys: string[], pre: number[], instructions: ParsedTransaction["transaction"]["message"]["instructions"]): ParsedTransaction {
  return {
    slot,
    blockTime: slot,
    meta: { err: null, fee: 5000, preBalances: pre, postBalances: pre, preTokenBalances: [], postTokenBalances: [] },
    transaction: { message: { accountKeys: keys.map((pubkey) => ({ pubkey, signer: pubkey === OWNER, writable: true })), instructions } },
  };
}

describe("stake operations after the date", () => {
  it("keeps the balance before the first withdrawal, and who could withdraw", () => {
    const into = new Map();
    const withdraw = (slot: number, before: number) =>
      tx(slot, [OWNER, STAKE_A], [1, before], [
        { programId: STAKE_PROGRAM, program: "stake", parsed: { type: "withdraw", info: { stakeAccount: STAKE_A, destination: OWNER, withdrawAuthority: OWNER, lamports: before } } },
      ]);
    noteStakeAccounts(withdraw(200, 4_000_000_000), OWNER, into);
    noteStakeAccounts(withdraw(100, 10_000_000_000), OWNER, into);
    expect(into.get(STAKE_A)).toMatchObject({ lamportsBefore: 10_000_000_000, createdAfter: false, ownerAuthority: true });
  });

  it("marks a stake account created after the date", () => {
    const into = new Map();
    noteStakeAccounts(
      tx(300, [OWNER, STAKE_B], [5, 0], [
        { programId: SYSTEM_PROGRAM, program: "system", parsed: { type: "createAccount", info: { source: OWNER, newAccount: STAKE_B, owner: STAKE_PROGRAM, lamports: 2 } } },
      ]),
      OWNER,
      into,
    );
    expect(into.get(STAKE_B)?.createdAfter).toBe(true);
  });

  it("does not credit a stake account someone else controls", () => {
    const into = new Map();
    noteStakeAccounts(
      tx(100, [OWNER, STAKE_A], [1, 9], [
        { programId: STAKE_PROGRAM, program: "stake", parsed: { type: "withdraw", info: { stakeAccount: STAKE_A, destination: OWNER, withdrawAuthority: "Someone11111111111111111111111111111111111" } } },
      ]),
      OWNER,
      into,
    );
    expect(into.get(STAKE_A)?.ownerAuthority).toBe(false);
  });
});
