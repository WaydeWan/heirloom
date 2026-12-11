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
    address: "HNT72fiRxX1QoqfWvKUd7a2vCeiJdPfcFdHfyqc7YwvL",
    date: "2026-06-01",
    note: "The public treasury of Grape DAO, an online community. Not a person's wallet.",
  },
];
