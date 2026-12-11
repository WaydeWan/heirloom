// Sample wallets for trying Heirloom. These are public organisations' addresses, not people.
// The "date" is an arbitrary example date, not a real date of death.

export interface Sample {
  label: string;
  address: string;
  date: string;
  note: string;
}

export const SAMPLES: Sample[] = [
  {
    label: "Sample: a DAO treasury",
    address: "7A6CrNWAFFBpQTBRo5fULibqqB3MouNLgbVBf8D3MJAx",
    date: "2026-09-15",
    note: "The public treasury of Dean's List Network State, a Solana DAO (an online organisation). Not a person's wallet.",
  },
];
