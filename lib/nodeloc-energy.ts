/**
 * NodeLoc 能量 · 赞助收款
 *
 * 接入口径照 wcvjk8tnz8-create/Noxc 的 src/lib/nodelocPay.ts，两套协议都支持：
 *
 *  A. 易支付兼容（当前启用）—— 用应用详情里的「商户号 + 密钥」
 *     · 下单 submit.php（浏览器跳转，应用详情给的就是这个地址）
 *       或 pay/create（V2 服务器下单，code:0、pay_info）
 *       或 mapi.php（旧版，code:1、payurl）
 *     · 签名 MD5：待签串排除 sign / sign_type / 空值，按 key 升序原样拼接，
 *       末尾**直接拼商户密钥**取小写十六进制；发送 sign_type=MD5
 *     · 查单 POST /payment/api/pay/query：status 1 已付 / 2 已退款 / 0 其他
 *     · 异步通知：带签名的 GET/POST，核对 pid / out_trade_no / money /
 *       trade_status=TRADE_SUCCESS，回纯文本 success
 *
 *  B. 原生能量星球支付 —— 用「应用编号 pay_ + 原生令牌 tk_」
 *     · POST /payment/pay/{appId}/process  下单（amount 是能量整数）
 *     · POST /payment/query/{appId}        查单
 *     · 签名 HMAC-SHA256：key = sha256(token).hex() 文本（不是二进制），
 *       字段升序 k=v&… 空值保留、不 URL 编码
 *
 * ⚠️ 为什么默认易支付：站长要复用 Noxc 那个**正在收款**的支付应用，
 * 而 tk_ 只在生成时显示一次、详情里只剩「重新生成」（点了旧令牌立即失效，
 * 会打断 Noxc 站）。商户号与密钥反而有「显示 / 复制」，可以直接取明文。
 * 四样凭据都填时按面板所选协议走，不会自己偷偷切到原生。
 *
 * 安全口径（两套通用）：
 *   · 回跳与通知都先验签，**绝不凭通知直接记已付**；必须服务端主动查单，
 *     确认状态 + 订单号 + 金额一致才幂等标记 paid
 *   · 金额用**下单时锁定的 money**，不按当前汇率重算（改汇率不影响历史单）
 *   · 密钥 / 令牌只在服务端使用，不下发浏览器、不进公开站点设置接口
 *   · return_url / notify_url 在**下单时传**，所以共用同一个支付应用
 *     也不需要改应用详情里登记的回调地址，不影响 Noxc 站原有收款
 */
import { configValue } from "@/lib/runtime-config";
import { getJsonValue, getRedis, hasRedisConfig } from "@/lib/redis";
import { readSiteSettings } from "@/lib/site-settings-store";
import { md5Equal, md5Hex } from "@/lib/md5";
import {
  DEFAULT_ENERGY_PER_MONEY,
  SPONSOR_ENERGY_AMOUNT,
  SPONSOR_ENERGY_CALLBACK_PATH,
  SPONSOR_ENERGY_NOTIFY_PATH,
  energyToMoney,
} from "@/lib/sponsor-energy";

export {
  SPONSOR_ENERGY_AMOUNT,
  SPONSOR_ENERGY_CALLBACK_PATH,
  SPONSOR_ENERGY_NOTIFY_PATH,
  energyToMoney,
} from "@/lib/sponsor-energy";

export const NL_PAY_ORIGIN = "https://www.nodeloc.com";
export const NL_EPAY_CREATE = "/payment/api/pay/create";
export const NL_EPAY_QUERY = "/payment/api/pay/query";
export const NL_EPAY_LEGACY_SUBMIT = "/payment/api/submit.php";
export const NL_EPAY_LEGACY_MAPI = "/payment/api/mapi.php";

/** 官方订单 30 分钟未付过期，本地单多留 10 分钟供「检查支付」 */
export const SPONSOR_ENERGY_ORDER_TTL = 40 * 60;

export type NlProtocol = "epay" | "native";
export type NlProtocolMode = "epay" | "native" | "auto";
export type NlEpayEndpoint = "submit" | "create" | "mapi";

export type NlPayConfig = {
  protocol: NlProtocol;
  protocolMode: NlProtocolMode;
  epayEndpoint: NlEpayEndpoint;
  /** 易支付商户号（应用详情里的「商户号」，例如 61） */
  pid: string;
  /** 易支付商户密钥（MD5 签名用） */
  key: string;
  /** 原生应用编号 pay_… */
  appId: string;
  /** 原生接口令牌 tk_… */
  token: string;
  /** 1 个应用币种单位折多少能量（应用编辑页可查看/更新） */
  energyPerMoney: number;
  ready: boolean;
  /** 环境变量压过管理员面板时为真 —— 面板要提示「填了也不会生效」 */
  fromEnv: boolean;
  /** 下单时传给平台的浏览器回跳 / 异步通知地址 */
  callbackUrl: string;
  notifyUrl: string;
};

export type SponsorEnergyOrder = {
  id: string;
  protocol: NlProtocol;
  /** 平台交易号 trade_no；submit.php 下单时为空，查单回退 out_trade_no */
  transactionId: string;
  /** 能量，固定 50 NL */
  amount: number;
  /** 下单时锁定的「应用币种」金额，例如 "0.50" */
  money: string;
  status: "pending" | "paid" | "failed";
  createdAt: number;
  paidAt?: number;
};

function clean(v: unknown, max = 300): string {
  return String(v ?? "").trim().slice(0, max);
}

function intVal(v: unknown, fallback: number, min: number, max: number): number {
  const n = Number(v);
  return Number.isFinite(n) && clean(v) !== ""
    ? Math.min(max, Math.max(min, Math.floor(n)))
    : fallback;
}

/**
 * 配置优先级：环境变量 > 管理员面板（存站点设置）。
 * 与 GitHub OAuth 那条口径一致，免得站长疑惑「明明填了怎么没生效」。
 *
 * 面板四样：商户号 / 密钥 / 应用编号 pay_ / 令牌 tk_。
 * 密钥与令牌留空表示「不修改已保存的值」（见 admin/settings 的 POST）。
 */
export async function nlPayConfig(): Promise<NlPayConfig> {
  const env = {
    pid: clean(configValue("NODELOC_PAY_PID")),
    key: clean(configValue("NODELOC_PAY_KEY")),
    appId: clean(configValue("NODELOC_PAY_APP_ID")),
    token: clean(configValue("NODELOC_PAY_TOKEN")),
    mode: clean(configValue("NODELOC_PAY_PROTOCOL")),
    endpoint: clean(configValue("NODELOC_PAY_EPAY_ENDPOINT")),
    rate: clean(configValue("NODELOC_ENERGY_PER_MONEY")),
  };

  let s: Record<string, unknown> = {};
  if (hasRedisConfig()) {
    try {
      s = (await readSiteSettings()) as unknown as Record<string, unknown>;
    } catch {
      /* 存储读不到就当没配，不让赞助页整页崩掉 */
    }
  }

  const pid = env.pid || clean(s.nodelocPayPid, 120);
  const key = env.key || clean(s.nodelocPayKey);
  const appId = env.appId || clean(s.nodelocPayAppId, 120);
  const token = env.token || clean(s.nodelocPayToken);
  const rawMode = env.mode || clean(s.nodelocPayProtocol, 20);
  const protocolMode: NlProtocolMode =
    rawMode === "native" ? "native" : rawMode === "auto" ? "auto" : "epay";
  const rawEp = env.endpoint || clean(s.nodelocPayEpayEndpoint, 20);
  const epayEndpoint: NlEpayEndpoint =
    rawEp === "create" ? "create" : rawEp === "mapi" ? "mapi" : "submit";
  const energyPerMoney = intVal(
    env.rate || s.nodelocEnergyPerMoney,
    DEFAULT_ENERGY_PER_MONEY,
    1,
    1000000,
  );

  const epayReady = Boolean(pid && key);
  const nativeReady = Boolean(appId && token);
  /* 默认「易支付」：复用现有应用、无需重新生成令牌。
     auto 也是「哪组齐用哪组，都齐时优先易支付」，与 Noxc 的「原生优先」
     不同 —— 因为这里 tk_ 通常拿不到明文，误走原生只会 401。 */
  let protocol: NlProtocol;
  if (protocolMode === "native") protocol = "native";
  else if (protocolMode === "epay") protocol = "epay";
  else protocol = epayReady ? "epay" : nativeReady ? "native" : "epay";

  return {
    protocol,
    protocolMode,
    epayEndpoint,
    pid,
    key,
    appId,
    token,
    energyPerMoney,
    ready: protocol === "epay" ? epayReady : nativeReady,
    fromEnv: Boolean(env.pid && env.key) || Boolean(env.appId && env.token),
    /* 由下单接口用 payUrlsOf(request) 填 —— 回调地址按当前访问域名生成，
       这样同一个支付应用被多个站点共用也不会串站 */
    callbackUrl: "",
    notifyUrl: "",
  };
}

/* ==========================================================================
 * 原生：HMAC-SHA256
 * ========================================================================== */

function hex(buf: ArrayBuffer | Uint8Array): string {
  const a = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(a)
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function nativeSignPayload(fields: Record<string, string | number>): string {
  return Object.keys(fields)
    .sort()
    .map((k) => `${k}=${fields[k] ?? ""}`)
    .join("&");
}

async function nativeSign(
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
    enc.encode(nativeSignPayload(fields)),
  );
  return hex(sig);
}

export const NATIVE_CALLBACK_FIELDS = [
  "amount",
  "external_reference",
  "merchant_points",
  "paid_at",
  "platform_fee",
  "status",
  "transaction_id",
] as const;

/** 原生回跳验签：固定七字段、缺失按空串、signature 不参与计算 */
export async function verifyNativeCallback(
  params: Record<string, string>,
  token: string,
): Promise<boolean> {
  const got = String(params.signature || "").toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(got)) return false;
  const fields: Record<string, string> = {};
  for (const k of NATIVE_CALLBACK_FIELDS) fields[k] = String(params[k] ?? "");
  const want = await nativeSign(fields, token);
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
  const signature = await nativeSign(fields, token);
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
    return { ok: false, data: {}, message: `无法连接 NodeLoc：${String(e).slice(0, 160)}`, status: 0 };
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = text ? (JSON.parse(text) as Record<string, unknown>) : {}; }
  catch { data = { raw: text.slice(0, 300) }; }
  if (!res.ok || data.success === false) {
    return {
      ok: false,
      data,
      message: `NodeLoc HTTP ${res.status}：${String(data.message ?? data.error ?? text.slice(0, 160))}`,
      status: res.status,
    };
  }
  return { ok: true, data, message: "", status: res.status };
}

/* ==========================================================================
 * 易支付：MD5
 * ========================================================================== */

/** 待签串：排除 sign / sign_type / 空值与纯空白，按 key 升序原样拼接（不 URL 编码）。
 *  数字 0 不是空值，必须保留。 */
export function epayContent(fields: Record<string, string | number>): string {
  return Object.keys(fields)
    .filter((k) => {
      if (k === "sign" || k === "sign_type") return false;
      const v = fields[k];
      if (v === undefined || v === null) return false;
      return !/^\p{White_Space}*$/u.test(String(v));
    })
    .sort()
    .map((k) => `${k}=${fields[k]}`)
    .join("&");
}

/** MD5 版签名：待签串末尾直接拼商户密钥，取小写十六进制 */
export function epayMd5Sign(
  fields: Record<string, string | number>,
  key: string,
): string {
  return md5Hex(epayContent(fields) + key);
}

/**
 * 通知 / 返回验签：MD5 用商户密钥复算。
 * ⚠️ 不降级：通知里若带 sign_type 且不是 MD5，直接拒绝。
 */
export function verifyEpay(fields: Record<string, string>, key: string): boolean {
  const got = String(fields.sign || "").toLowerCase();
  if (fields.sign_type && fields.sign_type !== "MD5") return false;
  return md5Equal(got, epayMd5Sign(fields, key));
}

function pickPayUrl(d: Record<string, unknown>): string {
  for (const k of ["pay_info", "payurl", "pay_url", "payment_url", "qrcode", "url"]) {
    const v = d?.[k];
    if (typeof v === "string" && /^(https?:|weixin:|alipay:)/i.test(v)) return v;
  }
  return "";
}

async function epayPost(
  path: string,
  fields: Record<string, string>,
  cfg: NlPayConfig,
): Promise<NlPayResult> {
  const base: Record<string, string> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v !== "" && v !== undefined && v !== null) base[k] = String(v);
  }
  base.sign_type = "MD5";
  const signature = epayMd5Sign(base, cfg.key);
  const body = new URLSearchParams({ ...base, sign: signature });
  let res: Response;
  try {
    res = await fetch(new URL(path, NL_PAY_ORIGIN), {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json, text/plain, */*",
        "User-Agent": "Pot/1.0 (+NodeLoc Energy ePay)",
      },
      body: body.toString(),
    });
  } catch (e) {
    return { ok: false, data: {}, message: `无法连接 NodeLoc：${String(e).slice(0, 160)}`, status: 0 };
  }
  const text = await res.text();
  let data: Record<string, unknown> = {};
  try { data = text ? (JSON.parse(text) as Record<string, unknown>) : {}; }
  catch { data = { raw: text.slice(0, 300) }; }
  if (!res.ok) {
    return { ok: false, data, message: `NodeLoc HTTP ${res.status}：${text.slice(0, 160)}`, status: res.status };
  }
  /* V2 /pay/* 成功是 code:0；旧版 mapi.php 成功是 code:1。
     绝不能同时接受 —— 否则 V2 的失败应答 code:1 会被当成成功。 */
  const successCode = path.includes("mapi.php") ? 1 : 0;
  const bizOk = Number(data.code) === successCode || data.success === true;
  if (!bizOk) {
    return {
      ok: false,
      data,
      message: `NodeLoc 易支付失败（期望 code=${successCode}）：${String(data.msg ?? data.message ?? data.error ?? text).slice(0, 200)}`,
      status: res.status,
    };
  }
  return { ok: true, data, message: "", status: res.status };
}

/**
 * 易支付下单：能量按应用汇率折成「应用所设币种」的 money（两位小数）。
 *
 * 字段只用官方那几个：pid / out_trade_no / money / notify_url / name /
 * return_url / param —— 不传别的易支付实现才有的扩展字段，避免平台拒收。
 *
 * submit.php 是浏览器入口：只把 sign / sign_type 放进 URL，
 * **商户密钥绝不下发浏览器**。查单统一走 /pay/query（支持 out_trade_no）。
 */
export async function createEpayOrder(
  cfg: NlPayConfig,
  orderId: string,
  description: string,
  energy = SPONSOR_ENERGY_AMOUNT,
): Promise<NlPayResult> {
  const money = energyToMoney(energy, cfg.energyPerMoney);
  const fields: Record<string, string> = {
    pid: cfg.pid,
    out_trade_no: orderId,
    name: description,
    money,
    notify_url: cfg.notifyUrl,
    return_url: cfg.callbackUrl,
    param: orderId, // 业务透传，异步通知里原样返回，可二次核对
  };

  if (cfg.epayEndpoint === "submit") {
    const base: Record<string, string> = {};
    for (const [k, v] of Object.entries(fields)) {
      if (v !== "" && v !== undefined && v !== null) base[k] = String(v);
    }
    base.sign_type = "MD5";
    const u = new URL(NL_EPAY_LEGACY_SUBMIT, NL_PAY_ORIGIN);
    for (const [k, v] of Object.entries({ ...base, sign: epayMd5Sign(base, cfg.key) })) {
      u.searchParams.set(k, v);
    }
    return {
      ok: true,
      status: 0,
      message: "",
      data: { payment_url: u.toString(), transaction_id: "", money, energy, endpoint: "submit" },
    };
  }

  const path = cfg.epayEndpoint === "mapi" ? NL_EPAY_LEGACY_MAPI : NL_EPAY_CREATE;
  const r = await epayPost(path, fields, cfg);
  if (!r.ok) return r;
  return {
    ok: true,
    status: r.status,
    message: "",
    data: {
      ...r.data,
      payment_url: pickPayUrl(r.data),
      transaction_id: String(r.data.trade_no ?? r.data.transaction_id ?? ""),
      money,
      energy,
      endpoint: cfg.epayEndpoint,
    },
  };
}

/** 易支付查单：trade_no 缺失时回退 out_trade_no */
export function queryEpayOrder(
  cfg: NlPayConfig,
  orderId: string,
  tradeNo = "",
): Promise<NlPayResult> {
  const fields: Record<string, string> = { pid: cfg.pid, out_trade_no: orderId };
  if (tradeNo) fields.trade_no = tradeNo;
  return epayPost(NL_EPAY_QUERY, fields, cfg);
}

/** 查单结果是否「已付款且订单号 / 金额都对得上」。
 *  官方 /pay/query 状态是数字：1 已付 / 2 已退款 / 0 其他；
 *  通知里才是 trade_status=TRADE_SUCCESS，两种都认。
 *  金额用**下单时锁定的 money**，不按当前汇率重算。 */
export function epayPaidMatches(
  txn: Record<string, unknown>,
  orderId: string,
  expectedMoney: number,
): boolean {
  const d = (txn?.transaction ?? txn?.data ?? txn ?? {}) as Record<string, unknown>;
  // 必须用 ??：status=0 是有效状态，用 || 会被吞成空串
  const status = String(d.trade_status ?? d.status ?? "").toUpperCase();
  const okStatus =
    status === "1" || status === "TRADE_SUCCESS" || status === "SUCCESS" ||
    status === "COMPLETED" || status === "PAID";
  const ref = String(d.out_trade_no ?? d.external_reference ?? "");
  const money = Number(d.money ?? d.amount);
  return (
    okStatus && ref === orderId &&
    Number.isFinite(money) && Number.isFinite(expectedMoney) &&
    Math.abs(money - expectedMoney) < 0.005
  );
}

/* ==========================================================================
 * 统一入口：下单 / 查单 / 判定
 * ========================================================================== */

export function createOrderFor(
  cfg: NlPayConfig,
  orderId: string,
  description: string,
): Promise<NlPayResult> {
  if (cfg.protocol === "native") {
    return nativePost(
      `/payment/pay/${encodeURIComponent(cfg.appId)}/process`,
      { amount: String(SPONSOR_ENERGY_AMOUNT), description, order_id: orderId },
      cfg.token,
      orderId,
    ).then((r) => ({
      ...r,
      data: {
        ...r.data,
        payment_url: String(r.data.payment_url ?? ""),
        transaction_id: String(r.data.transaction_id ?? ""),
        money: energyToMoney(SPONSOR_ENERGY_AMOUNT, cfg.energyPerMoney),
        energy: SPONSOR_ENERGY_AMOUNT,
      },
    }));
  }
  return createEpayOrder(cfg, orderId, description);
}

export function queryOrderFor(
  cfg: NlPayConfig,
  order: SponsorEnergyOrder,
): Promise<NlPayResult> {
  return order.protocol === "native"
    ? nativePost(
        `/payment/query/${encodeURIComponent(cfg.appId)}`,
        { transaction_id: order.transactionId },
        cfg.token,
      )
    : queryEpayOrder(cfg, order.id, order.transactionId);
}

/** 只有「服务端主动查单」的结果能作为已付款依据 */
export function paidMatchesFor(
  cfg: NlPayConfig,
  order: SponsorEnergyOrder,
  txn: Record<string, unknown>,
): boolean {
  if (order.protocol === "native") {
    const d = (txn?.transaction ?? txn?.data ?? txn ?? {}) as Record<string, unknown>;
    const status = String(d.status ?? "").toLowerCase();
    const ref = String(d.external_reference ?? d.order_id ?? "");
    const amt = Number(d.amount);
    return status === "completed" && ref === order.id && Number.isFinite(amt) && amt === order.amount;
  }
  return epayPaidMatches(txn, order.id, Number(order.money));
}

/**
 * 异步通知的字段校验（易支付）。
 * 两个端点共用：下单时传的 notify_url，以及平台可能仍会打到的「已登记回调地址」。
 *
 * 返回：
 *   valid=false → 验签失败 / pid 不符，必须回 fail（403）
 *   ignore=true → 不是本站订单、金额不符、串单、非成功状态：回 success 但**不结算**，
 *                 免得平台重试 5 次，也绝不凭通知入账
 *   其余       → 调 settleSponsorOrder() 主动查单
 */
export async function checkNotify(
  cfg: NlPayConfig,
  f: Record<string, string>,
): Promise<{ valid: boolean; orderId: string; ignore: boolean }> {
  if (cfg.protocol !== "epay" || !cfg.key || !verifyEpay(f, cfg.key)) {
    return { valid: false, orderId: "", ignore: false };
  }
  if (cfg.pid && String(f.pid || "") !== cfg.pid) {
    return { valid: false, orderId: "", ignore: false };
  }
  const id = String(f.out_trade_no || "");
  if (!/^sp_[a-z0-9]{16,64}$/.test(id)) {
    return { valid: false, orderId: "", ignore: false };
  }
  const order = await readSponsorOrder(id);
  if (!order) return { valid: true, orderId: id, ignore: true };
  if (f.param && f.param !== id) return { valid: true, orderId: id, ignore: true };
  if (f.money && Math.abs(Number(f.money) - Number(order.money)) >= 0.005) {
    return { valid: true, orderId: id, ignore: true };
  }
  if (f.trade_status && String(f.trade_status).toUpperCase() !== "TRADE_SUCCESS") {
    return { valid: true, orderId: id, ignore: true };
  }
  return { valid: true, orderId: id, ignore: false };
}

/**
 * 唯一的「到账」入口：读订单 → 主动查单 → 比对状态 / 订单号 / 金额 → 幂等标记 paid。
 *
 * 回跳、异步通知、用户点「检查支付」三条路全部调它。
 * 通知参数本身再怎么像成功，不经过这里就不算付款。
 */
export async function settleSponsorOrder(
  cfg: NlPayConfig,
  orderId: string,
): Promise<"paid" | "pending" | "expired"> {
  if (!/^sp_[a-z0-9]{16,64}$/.test(orderId)) return "expired";
  const order = await readSponsorOrder(orderId);
  if (!order) return "expired";
  if (order.status === "paid") return "paid";
  if (!cfg.ready) return "pending";

  try {
    const query = await queryOrderFor(cfg, order);
    if (query.ok && paidMatchesFor(cfg, order, query.data)) {
      await writeSponsorOrder({ ...order, status: "paid", paidAt: Date.now() });
      return "paid";
    }
  } catch {
    /* 查单失败保持 pending，用户可再点一次检查 */
  }
  return "pending";
}

/* ==========================================================================
 * 订单存储
 * ========================================================================== */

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

/** 生成下单用的 return_url / notify_url（NodeLoc 只收 HTTPS） */
export function payUrlsOf(request: Request): { callbackUrl: string; notifyUrl: string } {
  const u = new URL(request.url);
  u.protocol = "https:";
  return {
    callbackUrl: new URL(SPONSOR_ENERGY_CALLBACK_PATH, u).toString(),
    notifyUrl: new URL(SPONSOR_ENERGY_NOTIFY_PATH, u).toString(),
  };
}

/** 回跳目标：反代下 x-forwarded-proto 才代表浏览器实际协议 */
export function originOf(request: Request): string {
  const u = new URL(request.url);
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    u.protocol.replace(":", "");
  return `${proto}://${u.host}`;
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
