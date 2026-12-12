import { NextResponse } from "next/server";

import { serverT as st } from "@/lib/i18n/server";
import {
  allowNewOrder,
  createOrderFor,
  nlPayConfig,
  payUrlsOf,
  SPONSOR_ENERGY_AMOUNT,
  writeSponsorOrder,
} from "@/lib/nodeloc-energy";
import { energyToMoney } from "@/lib/sponsor-energy";
import { SITE_NAME } from "@/lib/site";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for") ?? "";
  return (
    forwarded.split(",")[0]?.trim() ||
    request.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

/**
 * POST /api/sponsor/energy/order —— 生成一笔 50 NL 的赞助订单。
 *
 * 浏览器只拿到订单号和官方收银台地址；密钥、令牌、签名、查单全在服务端。
 * 订单号由服务端生成，不接受客户端传入，避免伪造金额或订单号。
 *
 * ⚠️ return_url / notify_url 是**下单时传的参数**，不是应用详情里登记的地址。
 * 所以共用 Noxc 那个正在收款的支付应用也不影响它 —— 两边各自下单、各自收通知。
 */
export async function POST(request: Request) {
  const cfg = await nlPayConfig();
  if (!cfg.ready) {
    return NextResponse.json(
      { error: st(request, "api.sponsorNotConfigured") },
      { status: 503 },
    );
  }

  if (!(await allowNewOrder(clientIp(request)))) {
    return NextResponse.json(
      { error: st(request, "api.sponsorRateLimited") },
      { status: 429 },
    );
  }

  const urls = payUrlsOf(request);
  const cfgFull = { ...cfg, ...urls };
  const orderId = `sp_${globalThis.crypto.randomUUID().replace(/-/g, "")}`;
  const result = await createOrderFor(
    cfgFull,
    orderId,
    `赞助 ${SITE_NAME} · ${SPONSOR_ENERGY_AMOUNT} NL`,
  );
  const paymentUrl = String(result.data.payment_url ?? "").trim();
  const transactionId = String(result.data.transaction_id ?? "").trim();

  /* 只接受 NodeLoc 官方收银台：上游应答若被篡改，不把访客送去别的站 */
  let official = false;
  try {
    const u = new URL(paymentUrl);
    official = u.protocol === "https:" && u.hostname === "www.nodeloc.com";
  } catch {
    official = false;
  }

  if (!result.ok || !paymentUrl || !official) {
    return NextResponse.json(
      { error: result.message || st(request, "api.sponsorOrderFailed") },
      { status: 502 },
    );
  }

  try {
    await writeSponsorOrder({
      id: orderId,
      protocol: cfg.protocol,
      transactionId,
      amount: SPONSOR_ENERGY_AMOUNT,
      /* 锁定下单时的金额；站长后来改汇率不影响历史订单的核对 */
      money: energyToMoney(SPONSOR_ENERGY_AMOUNT, cfg.energyPerMoney),
      status: "pending",
      createdAt: Date.now(),
    });
  } catch {
    // 订单写不进存储时不能把人送去付款 —— 付了也查不到单
    return NextResponse.json(
      { error: st(request, "api.sponsorOrderFailed") },
      { status: 500 },
    );
  }

  return NextResponse.json({ ok: true, orderId, paymentUrl, amount: SPONSOR_ENERGY_AMOUNT });
}
