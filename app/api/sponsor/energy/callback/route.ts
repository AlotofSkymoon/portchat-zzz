import { NextResponse } from "next/server";

import {
  checkNotify,
  nlPayConfig,
  originOf,
  settleSponsorOrder,
  verifyEpay,
  verifyNativeCallback,
} from "@/lib/nodeloc-energy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/sponsor/energy/callback —— 付款后的浏览器回跳（return_url）。
 *
 * 同一个端点还要接「平台把异步通知打到登记回调地址」的情况：
 * 带 trade_status 的请求一律按通知处理，回纯文本 success（否则会被重试 5 次）。
 *
 * ⚠️ 回跳参数一律不作为到账凭证：先验签，再服务端主动查单确认。
 * 用户可能关掉收银台，所以另有 /status 供前端回来「检查支付」。
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const origin = originOf(request);
  const params: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    params[k] = v;
  });

  const cfg = await nlPayConfig();

  /* 带 trade_status 的是异步通知，不是浏览器回跳 —— 复用 notify 的口径 */
  if ((params.sign || params.sign_type) && params.trade_status) {
    return handleNotify(params, cfg);
  }

  const back = (state: string, orderId?: string) =>
    NextResponse.redirect(
      new URL(
        `/sponsor?pay=${state}${orderId ? `&o=${encodeURIComponent(orderId)}` : ""}`,
        origin,
      ),
      302,
    );

  if (!cfg.ready) return back("notconfigured");

  const epayStyle = Boolean(params.sign || params.sign_type || params.out_trade_no);
  const signed = epayStyle
    ? cfg.protocol === "epay" && verifyEpay(params, cfg.key)
    : cfg.protocol === "native" && (await verifyNativeCallback(params, cfg.token));
  if (!signed) return back("invalidsig");

  const orderId = String(params.out_trade_no || params.external_reference || "").trim();
  const state = await settleSponsorOrder(cfg, orderId);
  return back(state, orderId || undefined);
}

/** 通知口径：验签 → 核对 pid / 订单号 / 金额 / 透传参数 → 主动查单 */
async function handleNotify(
  f: Record<string, string>,
  cfg: Awaited<ReturnType<typeof nlPayConfig>>,
): Promise<NextResponse> {
  const check = await checkNotify(cfg, f);
  if (!check.valid) return new NextResponse("fail", { status: 403 });
  if (!check.ignore) await settleSponsorOrder(cfg, check.orderId);
  /* 回纯文本 success + 2xx，否则平台会重试五次 */
  return new NextResponse("success");
}
