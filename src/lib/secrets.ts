// Detecting pasted secrets, so they can be cleared before they go anywhere.

// Things that look like secrets: a recovery phrase (12-24 words, in any language), a keypair file
// (a JSON list of numbers), or a long base58 / hex private key. None of these is ever needed here.
// Words may carry combining marks (accents typed or pasted in decomposed form, Indic and Japanese marks).
const PHRASE_RE = /^\s*([\p{L}\p{M}]+[\s\u3000]+){11,23}[\p{L}\p{M}]+\s*$/u;
const KEY_ARRAY_RE = /^\s*\[?\s*\d{1,3}(\s*,\s*\d{1,3}){31,}\s*\]?\s*$/;
const LONG_BASE58_RE = /^\s*[1-9A-HJ-NP-Za-km-z]{60,}\s*$/;
const LONG_HEX_RE = /^\s*(0x)?[0-9a-fA-F]{64,}\s*$/;

export function looksSecret(v: string): boolean {
  const s = v.normalize("NFC");
  return PHRASE_RE.test(s) || KEY_ARRAY_RE.test(s) || LONG_BASE58_RE.test(s) || LONG_HEX_RE.test(s);
}

