// Parser for Metaplex Token Metadata accounts (borsh). Only the fields Heirloom needs.

export interface ParsedMetadata {
  updateAuthority: string;
  mint: string;
  name: string;
  symbol: string;
  uri: string;
  tokenStandard: number | null; // 0 NonFungible, 1 FungibleAsset, 2 Fungible, 3 NonFungibleEdition, 4 ProgrammableNonFungible
  collection: { key: string; verified: boolean } | null;
}

const ALPHABET = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

/** Minimal base58 encoder so this file has no runtime dependencies (used for 32-byte keys). */
export function base58(bytes: Uint8Array): string {
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
  const digits: number[] = [];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "1".repeat(zeros);
  for (let k = digits.length - 1; k >= 0; k--) out += ALPHABET[digits[k]];
  return out;
}

class Reader {
  o = 0;
  constructor(private b: Uint8Array) {}
  u8() {
    if (this.o + 1 > this.b.length) throw new Error("eof");
    return this.b[this.o++];
  }
  u16() {
    const v = this.b[this.o] | (this.b[this.o + 1] << 8);
    this.o += 2;
    return v;
  }
  u32() {
    if (this.o + 4 > this.b.length) throw new Error("eof");
    const v = (this.b[this.o] | (this.b[this.o + 1] << 8) | (this.b[this.o + 2] << 16)) + this.b[this.o + 3] * 0x1000000;
    this.o += 4;
    return v;
  }
  key() {
    if (this.o + 32 > this.b.length) throw new Error("eof");
    const k = base58(this.b.slice(this.o, this.o + 32));
    this.o += 32;
    return k;
  }
  str() {
    const len = this.u32();
    if (len > 1000 || this.o + len > this.b.length) throw new Error("bad string");
    const s = new TextDecoder().decode(this.b.slice(this.o, this.o + len));
    this.o += len;
    return s.replace(/\0+$/g, "").trim();
  }
}

export function parseMetadata(data: Uint8Array): ParsedMetadata | null {
  try {
    const r = new Reader(data);
    const key = r.u8();
    if (key !== 4) return null; // MetadataV1
    const updateAuthority = r.key();
    const mint = r.key();
    const name = r.str();
    const symbol = r.str();
    const uri = r.str();
    r.u16(); // seller fee basis points
    const hasCreators = r.u8();
    if (hasCreators === 1) {
      const n = r.u32();
      if (n > 10) throw new Error("bad creators");
      for (let i = 0; i < n; i++) {
        r.key();
        r.u8();
        r.u8();
      }
    }
    let tokenStandard: number | null = null;
    let collection: ParsedMetadata["collection"] = null;
    try {
      r.u8(); // primary sale happened
      r.u8(); // is mutable
      if (r.u8() === 1) r.u8(); // edition nonce
      if (r.u8() === 1) tokenStandard = r.u8();
      if (r.u8() === 1) {
        const verified = r.u8() === 1;
        const ckey = r.key();
        collection = { key: ckey, verified };
      }
    } catch {
      // Older metadata accounts end before these optional fields.
    }
    return { updateAuthority, mint, name, symbol, uri, tokenStandard, collection };
  } catch {
    return null;
  }
}

export function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== "undefined") return new Uint8Array(Buffer.from(b64, "base64"));
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
