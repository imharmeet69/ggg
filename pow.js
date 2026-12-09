// Proof-of-work solver for sign-up (browser side).
// The server sends a random salt and a difficulty (bits). We search for a nonce
// whose SHA-256(salt + ':' + nonce) starts with that many zero bits. A real
// player waits a second or two once; a bot making thousands of accounts pays
// that cost every single time. Pure JS so it also works on plain http:// LAN.

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);
const Wb = new Uint32Array(64);

// SHA-256 of an ASCII string (< 56 bytes, so a single block). Returns the first word.
function sha256FirstWords(str, out) {
  const w = Wb;
  w.fill(0, 0, 16);
  const n = str.length;
  for (let i = 0; i < n; i++) w[i >> 2] |= str.charCodeAt(i) << (24 - (i & 3) * 8);
  w[n >> 2] |= 0x80 << (24 - (n & 3) * 8);
  w[15] = n * 8;
  for (let i = 16; i < 64; i++) {
    const a = w[i - 15], b = w[i - 2];
    const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
    const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
    w[i] = (w[i - 16] + s0 + w[i - 7] + s1) | 0;
  }
  let A = 0x6a09e667, B = 0xbb67ae85, C = 0x3c6ef372, D = 0xa54ff53a,
    E = 0x510e527f, F = 0x9b05688c, G = 0x1f83d9ab, H = 0x5be0cd19;
  for (let i = 0; i < 64; i++) {
    const S1 = ((E >>> 6) | (E << 26)) ^ ((E >>> 11) | (E << 21)) ^ ((E >>> 25) | (E << 7));
    const ch = (E & F) ^ (~E & G);
    const t1 = (H + S1 + ch + K[i] + w[i]) | 0;
    const S0 = ((A >>> 2) | (A << 30)) ^ ((A >>> 13) | (A << 19)) ^ ((A >>> 22) | (A << 10));
    const mj = (A & B) ^ (A & C) ^ (B & C);
    const t2 = (S0 + mj) | 0;
    H = G; G = F; F = E; E = (D + t1) | 0; D = C; C = B; B = A; A = (t1 + t2) | 0;
  }
  out[0] = (0x6a09e667 + A) >>> 0;
  out[1] = (0xbb67ae85 + B) >>> 0;
}

function leadingZeros(words) {
  if (words[0] !== 0) return Math.clz32(words[0]);
  return 32 + Math.clz32(words[1]);
}

/** Finds a nonce. onProgress(0..1) is an estimate. Yields to the UI between chunks. */
export async function solveChallenge({ salt, bits }, onProgress) {
  const out = new Uint32Array(2);
  const expected = 2 ** bits;
  let nonce = 0;
  for (;;) {
    const end = nonce + 20000;
    for (; nonce < end; nonce++) {
      sha256FirstWords(`${salt}:${nonce}`, out);
      if (leadingZeros(out) >= bits) return nonce;
    }
    if (onProgress) onProgress(Math.min(0.99, 1 - Math.exp(-nonce / expected)));
    await new Promise((r) => setTimeout(r, 0));
  }
}
