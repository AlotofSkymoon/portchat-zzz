import { NextResponse } from "next/server";

import {
  paidMatches,
  queryEnergyOrder,
  readSponsorOrder,
  SPONSOR_ENERGY_AMOUNT,
  nlPayConfig,
  verifyCallback,
  writeSponsorOrder,
} from "@/lib/nodeloc-energy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/sponsor/energy/callback —— NodeLoc 付款后的浏览器回跳。
 *
 * ⚠️ 回跳参数一律不作为到账凭证：先验签，再拿 transaction_id
 * 主动调查询接口，确认 completed 且订单号 / 金额一致才标记 paid。
 * 用户可能关掉收银台，所以另有 /status 供前端回来「检查支付」。
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  /* 反代下 x-forwarded-proto 才代表浏览器实际协议；本地 http 不强行升成 https */
  const proto =
    request.headers.get("x-forwarded-proto")?.split(",")[0]?.trim() ||
    url.protocol.replace(":", "");
  const origin = `${proto}://${url.host}`;
  const back = (state: string, orderId?: string) =>
    NextResponse.redirect(
      new URL(
        `/sponsor?pay=${state}${orderId ? `&o=${encodeURIComponent(orderId)}` : ""}`,
        origin,
      ),
      302,
    );

  const cfg = await nlPayConfig();
  if (!cfg.ready) return back("notconfigured");

  const params: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    params[k] = v;
  });
  if (!(await verifyCallback(params, cfg.token))) return back("invalidsig");

  const orderId = String(params.external_reference ?? "").trim();
  /* 订单号先校格式，再拿去读存储 —— 不让回跳参数当任意 key 用 */
  if (!/^sp_[a-z0-9]{16,64}$/.test(orderId)) return back("expired");
  const order = await readSponsorOrder(orderId);
  if (!order) return back("expired");
  if (order.status === "paid") return back("paid", orderId);

  const transactionId = String(params.transaction_id ?? "").trim() || order.transactionId;
  const query = await queryEnergyOrder(cfg, transactionId);
  if (
    query.ok &&
    paidMatches(query.data, orderId, SPONSOR_ENERGY_AMOUNT)
  ) {
    await writeSponsorOrder({ ...order, status: "paid", paidAt: Date.now() });
    return back("paid", orderId);
  }
  return back("pending", orderId);
}
