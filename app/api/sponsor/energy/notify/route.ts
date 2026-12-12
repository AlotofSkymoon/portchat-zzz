import { NextResponse } from "next/server";

import {
  checkNotify,
  nlPayConfig,
  settleSponsorOrder,
} from "@/lib/nodeloc-energy";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function toFields(request: Request): Record<string, string> {
  const u = new URL(request.url);
  const f: Record<string, string> = {};
  u.searchParams.forEach((v, k) => {
    f[k] = v;
  });
  return f;
}

/**
 * 易支付异步通知 notify_url —— 下单时传给平台的，不用预先登记。
 *
 * 验签 + 核对 pid / out_trade_no / money / trade_status，再走主动查单入账。
 * 只要验签通过就回纯文本 success（不回会被重试 5 次）；验签失败必须 fail。
 * ⚠️ 通知本身绝不发货，最终以服务端查单为准。
 */
async function handle(request: Request): Promise<NextResponse> {
  let f = toFields(request);
  if (request.method === "POST") {
    try {
      const form = await request.formData();
      form.forEach((v, k) => {
        f[k] = String(v);
      });
    } catch {
      /* 不是 form 就沿用 query 参数 */
    }
  }
  const cfg = await nlPayConfig();
  const check = await checkNotify(cfg, f);
  if (!check.valid) return new NextResponse("fail", { status: 403 });
  if (!check.ignore) await settleSponsorOrder(cfg, check.orderId);
  return new NextResponse("success");
}

export async function GET(request: Request) {
  return handle(request);
}

export async function POST(request: Request) {
  return handle(request);
}
