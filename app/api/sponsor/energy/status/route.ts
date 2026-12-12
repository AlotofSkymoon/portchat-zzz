import { NextResponse } from "next/server";

import { serverT as st } from "@/lib/i18n/server";
import { nlPayConfig, settleSponsorOrder } from "@/lib/nodeloc-energy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/sponsor/energy/status?o=订单号
 *
 * 关掉收银台、回跳丢失、或回跳时平台还没结算完，
 * 用户点「我已付款，检查状态」就走这里 —— 结果仍以服务端主动查单为准。
 */
export async function GET(request: Request) {
  const orderId = (new URL(request.url).searchParams.get("o") ?? "").trim();
  if (!/^sp_[a-z0-9]{16,64}$/.test(orderId)) {
    return NextResponse.json(
      { error: st(request, "api.sponsorBadOrder") },
      { status: 400 },
    );
  }

  const cfg = await nlPayConfig();
  const status = await settleSponsorOrder(cfg, orderId);
  return NextResponse.json({ status });
}
