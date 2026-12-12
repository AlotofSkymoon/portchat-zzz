/**
 * NodeLoc 能量 · 赞助收款（原生「能量星球支付」）
 *
 * 接入口径照 wcvjk8tnz8-create/Noxc 的 src/lib/nodelocPay.ts：
 *   · POST https://www.nodeloc.com/payment/pay/{appId}/process  下单
 *       amount 是能量正整数（字符串），order_id 全局唯一
 *       返回 payment_url / transaction_id / status / amount
 *   · POST /payment/query/{appId}  查单（transaction_id）
 *   · 付款成功浏览器 GET 回跳，带 8 个参数，前七个参与验签
 *
 * 签名（务必与官方 Node 示例逐字节一致）：
 *   key = sha256(token).hex()  ← 是 64 字符小写十六进制【文本】，不是 32 字节
 *   payload = 参与字段按键名升序拼 `k=v`，用 & 连接，空值保留、不做 URL 编码
 *   signature = HMAC-SHA256(key 的 UTF-8 字节, payload).hex()
 *   signature 字段本身不参与计算
 *
 * 安全口径：
 *   · 回跳只验签，绝不凭回跳参数记「已付」；必须服务端主动 query 确认
 *     completed，并比对 external_reference(=order_id) 与 amount 才标记成功
 *   · 令牌只在服务端使用，不下发浏览器、不进公开站点设置接口
 *   · 订单存服务端（Upstash / KV），40 分钟过期；浏览器只拿到订单号
 */
import { configValue } from "@/lib/runtime-config";
import { getJsonValue, getRedis, hasRedisConfig } from "@/lib/redis";
import { readSiteSettings } from "@/lib/site-settings-store";
import {
  SPONSOR_ENERGY_AMOUNT,
  SPONSOR_ENERGY_CALLBACK_PATH,
} from "@/lib/sponsor-energy";

export { SPONSOR_ENERGY_AMOUNT, SPONSOR_ENERGY_CALLBACK_PATH } from "@/lib/sponsor-energy";

export const NL_PAY_ORIGIN = "https://www.nodeloc.com";
/** 官方订单 30 分钟未付过期，本地单多留 10 分钟供「检查支付」 */
export const SPONSOR_ENERGY_ORDER_TTL = 40 * 60;

export type SponsorEnergyOrder = {
  id: string;
  transactionId: string;
  amount: number;
  status: "pending" | "paid" | "failed";
  createdAt: number;
  paidAt?: number;
};

export type NlPayConfig = {
  appId: string;
  token: string;
  ready: boolean;
  /** 环境变量压过管理员面板时为真 —— 面板要提示「填了也不会生效」 */
  fromEnv: boolean;
};

/**
 * 配置优先级：环境变量 > 管理员面板（存站点设置）。
 * 与 GitHub OAuth 那条口径一致，免得站长疑惑「明明填了怎么没生效」。
 *
 * 面板填的是 pay_ 应用编号 + tk_ 原生接口令牌。
 * 两者都齐才算可用；缺一个就整条路关闭，绝不半配置下单。
 */
export async function nlPayConfig(): Promise<NlPayConfig> {
  const envApp = (configValue("NODELOC_PAY_APP_ID") || "").trim();
  const envToken = (configValue("NODELOC_PAY_TOKEN") || "").trim();
  let storedApp = "";
  let storedToken = "";
  if (hasRedisConfig()) {
    try {
      const s = await readSiteSettings();
      storedApp = String(s.nodelocPayAppId ?? "").trim();
      storedToken = String(s.nodelocPayToken ?? "").trim();
    } catch {
      /* 存储读不到就当没配，不让赞助页整页崩掉 */
    }
  }
  const appId = envApp || storedApp;
  const token = envToken || storedToken;
  return {
    appId,
    token,
    ready: Boolean(appId && token),
    fromEnv: Boolean(envApp && envToken),
  };
}

function hex(buf: ArrayBuffer | Uint8Array): string {
  const a = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(a)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** 按官方规则拼待签字符串：键升序、空值保留、不 URL 编码 */
export function signPayload(fields: Record<string, string | number>): string {
  return Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k] ?? ""}`)
    .join("&");
}

/** HMAC-SHA256，密钥是 sha256(token) 的十六进制文本（不是二进制） */
export async function sign(
  fields: Record<string, string | number>,
  token: string,
): Promise<string> {
  const enc = new TextEncoder();
  const digest = await globalThis.crypto.subtle.digest("SHA-256", enc.encode(token));
  const keyText = hex(digest);
  const key = await globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(keyText),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await globalThis.crypto.subtle.sign(
    "HMAC",
    key,
    enc.encode(signPayload(fields)),
  );
  return hex(sig);
}

/** 回跳验签：固定这七个字段，缺失按空字符串处理，signature 不参与计算 */
export const CALLBACK_FIELDS = [
  "amount",
  "external_reference",
  "merchant_points",
  "paid_at",
  "platform_fee",
  "status",
  "transaction_id",
] as const;

export async function verifyCallback(
  params: Record<string, string>,
  token: string,
): Promise<boolean> {
  const got = String(params.signature || "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(got)) return false;
  const fields: Record<string, string> = {};
  for (const k of CALLBACK_FIELDS) fields[k] = String(params[k] ?? "");
  const want = await sign(fields, token);
  // 常量时间比较，避免按字节早退
  let diff = 0;
  for (let i = 0; i < 64; i++) diff |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return diff === 0;
}

export type NlPayResult = {
  ok: boolean;
  data: Record<string, unknown>;
  message: string;
  status: number;
};

async function nativePost(
  path: string,
  fields: Record<string, string | number>,
  token: string,
  idempotencyKey?: string,
): Promise<NlPayResult> {
  const signature = await sign(fields, token);
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "User-Agent": "Pot/1.0 (+NodeLoc Energy)",
  };
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  let res: Response;
  try {
    res = await fetch(new URL(path, NL_PAY_ORIGIN), {
      method: "POST",
      headers,
      body: JSON.stringify({ ...fields, signature }),
    });
  } catch (e) {
    return {
      ok: false,
      data: {},
      message: `无法连接 NodeLoc：${String(e).slice(0, 160)}`,
      status: 0,
    };
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { raw: text.slice(0, 300) };
  }
  if (!res.ok) {
    let msg = String(data.message ?? data.error ?? text.slice(0, 160));
    if (res.status === 401 || res.status === 403) msg = "应用编号或令牌无效 / 应用未获批";
    if (res.status === 409) msg = "订单号重复或已支付";
    if (res.status === 429) msg = "触发限流，请稍后再试";
    return { ok: false, data, message: `NodeLoc HTTP ${res.status}：${msg}`, status: res.status };
  }
  if (data.success === false) {
    return {
      ok: false,
      data,
      message: `NodeLoc 返回失败：${String(data.message ?? data.error ?? "未知错误").slice(0, 160)}`,
      status: res.status,
    };
  }
  return { ok: true, data, message: "", status: res.status };
}

/** 下单：amount 是能量正整数，order_id 全局唯一用于幂等 */
export function createEnergyOrder(
  cfg: NlPayConfig,
  orderId: string,
  description: string,
  amount = SPONSOR_ENERGY_AMOUNT,
): Promise<NlPayResult> {
  return nativePost(
    `/payment/pay/${encodeURIComponent(cfg.appId)}/process`,
    { amount: String(amount), description, order_id: orderId },
    cfg.token,
    orderId,
  );
}

/** 查单：只有这个结果能作为「已付款」的依据 */
export function queryEnergyOrder(
  cfg: NlPayConfig,
  transactionId: string,
): Promise<NlPayResult> {
  return nativePost(
    `/payment/query/${encodeURIComponent(cfg.appId)}`,
    { transaction_id: transactionId },
    cfg.token,
  );
}

/** 查单结果是否「已完成且订单号 / 金额都对得上」 */
export function paidMatches(
  txn: Record<string, unknown>,
  orderId: string,
  amount: number,
): boolean {
  const d = (txn?.transaction ?? txn?.data ?? txn ?? {}) as Record<string, unknown>;
  const status = String(d.status ?? "").toLowerCase();
  const ref = String(d.external_reference ?? d.order_id ?? "");
  const amt = Number(d.amount);
  return status === "completed" && ref === orderId && Number.isFinite(amt) && amt === amount;
}

/* ------------------------------------------------------------------ *
 * 订单存储
 * ------------------------------------------------------------------ */

function orderKey(id: string): string {
  return `sponsor:energy:${id}`;
}

export async function readSponsorOrder(id: string): Promise<SponsorEnergyOrder | null> {
  if (!hasRedisConfig()) return null;
  try {
    return await getJsonValue<SponsorEnergyOrder>(orderKey(id));
  } catch {
    return null;
  }
}

export async function writeSponsorOrder(order: SponsorEnergyOrder): Promise<void> {
  await getRedis().set(orderKey(order.id), order, { ex: SPONSOR_ENERGY_ORDER_TTL });
}

/** 回跳地址：NodeLoc 只接受 HTTPS，反代下 URL 可能是 http，统一归一 */
export function callbackUrlOf(request: Request): string {
  try {
    const u = new URL(SPONSOR_ENERGY_CALLBACK_PATH, request.url);
    u.protocol = "https:";
    return u.toString();
  } catch {
    return SPONSOR_ENERGY_CALLBACK_PATH;
  }
}

/** 下单限流：同一 IP 每分钟最多 6 笔，IP 只存哈希前 16 位 */
export async function allowNewOrder(ip: string): Promise<boolean> {
  if (!hasRedisConfig()) return true;
  try {
    const digest = await globalThis.crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`sponsor:${ip}`),
    );
    const key = `sponsor:energy:rate:${hex(digest).slice(0, 16)}`;
    const n = await getRedis().incr(key);
    if (n === 1) await getRedis().expire(key, 60);
    return n <= 6;
  } catch {
    return true;
  }
}
