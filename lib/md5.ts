/**
 * 纯 TypeScript MD5 · 仅用于「NodeLoc 易支付兼容协议」的签名/验签
 *
 * Web Crypto 不提供 MD5（只有 SHA-1 / SHA-2），而 NodeLoc 易支付旧版
 * 要求 sign_type=MD5、输出 32 位小写十六进制，所以放一份无依赖实现。
 *
 * ⚠️ MD5 已不具抗碰撞性，**只用于协议兼容**，绝不用于密码、令牌、会话。
 * 真正的资金安全由「服务端主动查单 + 幂等入账」兜底，不依赖 MD5 强度。
 *
 * 标准 RFC 1321：UTF-8 输入 → 补位 → 64 轮 → 小端输出。
 * 实现与 Noxc 的 src/lib/md5.ts 逐位一致。
 */
const S = [
  7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22, 7, 12, 17, 22,
  5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20, 5, 9, 14, 20,
  4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23, 4, 11, 16, 23,
  6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21, 6, 10, 15, 21,
];

/** T[i] = floor(abs(sin(i+1)) * 2^32)，与 RFC 1321 常量表逐位一致。 */
const K = new Uint32Array(64);
for (let i = 0; i < 64; i++) K[i] = Math.floor(Math.abs(Math.sin(i + 1)) * 4294967296) >>> 0;

const rotl = (x: number, n: number) => ((x << n) | (x >>> (32 - n))) >>> 0;

function hexLE(n: number): string {
  let s = "";
  for (let i = 0; i < 4; i++) {
    const b = (n >>> (i * 8)) & 0xff;
    s += b.toString(16).padStart(2, "0");
  }
  return s;
}

export function md5Hex(input: string | Uint8Array): string {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : input;
  const n = bytes.length;
  const bitLen = n * 8;
  // 补 0x80，再补 0 到 ≡ 56 (mod 64)，末尾 8 字节小端存原始位长
  const paddedLen = Math.ceil((n + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[n] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(paddedLen - 8, bitLen >>> 0, true);
  dv.setUint32(paddedLen - 4, Math.floor(bitLen / 4294967296), true);

  let a0 = 0x67452301, b0 = 0xefcdab89, c0 = 0x98badcfe, d0 = 0x10325476;
  const M = new Uint32Array(16);
  for (let off = 0; off < paddedLen; off += 64) {
    for (let j = 0; j < 16; j++) M[j] = dv.getUint32(off + j * 4, true);
    let A = a0, B = b0, C = c0, D = d0;
    for (let i = 0; i < 64; i++) {
      let F: number, g: number;
      if (i < 16) { F = (B & C) | (~B & D); g = i; }
      else if (i < 32) { F = (D & B) | (~D & C); g = (5 * i + 1) % 16; }
      else if (i < 48) { F = B ^ C ^ D; g = (3 * i + 5) % 16; }
      else { F = C ^ (B | ~D); g = (7 * i) % 16; }
      const sum = (F + A + K[i] + M[g]) >>> 0;
      A = D; D = C; C = B;
      B = (B + rotl(sum, S[i])) >>> 0;
    }
    a0 = (a0 + A) >>> 0;
    b0 = (b0 + B) >>> 0;
    c0 = (c0 + C) >>> 0;
    d0 = (d0 + D) >>> 0;
  }
  return hexLE(a0) + hexLE(b0) + hexLE(c0) + hexLE(d0);
}

/** 常量时间比较，避免按字节早退（两个 32 位小写 hex）。 */
export function md5Equal(a: string, b: string): boolean {
  if (!/^[0-9a-f]{32}$/.test(a) || !/^[0-9a-f]{32}$/.test(b)) return false;
  let diff = 0;
  for (let i = 0; i < 32; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
