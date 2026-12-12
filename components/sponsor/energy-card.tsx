"use client";

import * as React from "react";
import {
  Check,
  ExternalLink,
  Loader2,
  RefreshCw,
  TriangleAlert,
  Zap,
} from "lucide-react";

import { useI18n } from "@/components/i18n-provider";
import { SPONSOR_ENERGY_AMOUNT } from "@/lib/sponsor-energy";

/**
 * 赞助页的收款区：NodeLoc 能量，固定 50 NL / 次。
 *
 * 为什么不再放静态收款码：
 * 静态码没法确认「谁付了、付没付」，AlipayHK 扫某些自制码还会报
 * 「该二维码对应服务无法支持」。改成跳 NodeLoc 官方收银台后，
 * 付款在官方页面完成，本站只负责下单与服务端查单。
 *
 * 浏览器里只存订单号（localStorage），令牌、签名、金额都在服务端。
 */

const ORDER_STORAGE_KEY = "pot:sponsor:energy:order";

type Phase = "idle" | "busy" | "checking" | "paid" | "pending" | "error";

export function EnergyCard() {
  const { t } = useI18n();
  const [phase, setPhase] = React.useState<Phase>("idle");
  const [message, setMessage] = React.useState("");
  const [pendingOrder, setPendingOrder] = React.useState<string | null>(null);

  /* 回跳参数由服务端 302 带回来，不经过 fetch，所以用 window.location 读 */
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const state = params.get("pay");
    const order = params.get("o");
    if (order) {
      window.localStorage.setItem(ORDER_STORAGE_KEY, order);
      setPendingOrder(order);
    } else {
      const saved = window.localStorage.getItem(ORDER_STORAGE_KEY);
      if (saved) setPendingOrder(saved);
    }
    if (state === "paid") {
      setPhase("paid");
      window.localStorage.removeItem(ORDER_STORAGE_KEY);
    } else if (state === "pending") {
      setPhase("pending");
    } else if (state === "expired") {
      setPhase("error");
      setMessage(t("sponsor.energy.expired"));
    } else if (state === "notconfigured") {
      setPhase("error");
      setMessage(t("sponsor.energy.notConfigured"));
    } else if (state === "invalidsig") {
      setPhase("error");
      setMessage(t("sponsor.energy.invalidSig"));
    }
    // 只读一次，语言切换不重跑（否则会把已付款的感谢语刷掉）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function startPayment() {
    setPhase("busy");
    setMessage("");
    try {
      const res = await fetch("/api/sponsor/energy/order", { method: "POST" });
      const data = (await res.json().catch(() => ({}))) as {
        orderId?: string;
        paymentUrl?: string;
        error?: string;
      };
      if (!res.ok || !data.paymentUrl) {
        setPhase("error");
        setMessage(data.error || t("sponsor.energy.failed"));
        return;
      }
      if (data.orderId) {
        window.localStorage.setItem(ORDER_STORAGE_KEY, data.orderId);
        setPendingOrder(data.orderId);
      }
      /* 官方收银台在 www.nodeloc.com，付款与账号都不经过本站 */
      window.location.href = data.paymentUrl;
    } catch {
      setPhase("error");
      setMessage(t("sponsor.energy.failed"));
    }
  }

  async function checkPayment() {
    if (!pendingOrder) return;
    setPhase("checking");
    setMessage("");
    try {
      const res = await fetch(
        `/api/sponsor/energy/status?o=${encodeURIComponent(pendingOrder)}`,
      );
      const data = (await res.json().catch(() => ({}))) as { status?: string };
      if (data.status === "paid") {
        setPhase("paid");
        window.localStorage.removeItem(ORDER_STORAGE_KEY);
        setPendingOrder(null);
      } else if (data.status === "expired") {
        setPhase("error");
        setMessage(t("sponsor.energy.expired"));
        window.localStorage.removeItem(ORDER_STORAGE_KEY);
        setPendingOrder(null);
      } else {
        setPhase("pending");
        setMessage(t("sponsor.energy.notPaid"));
      }
    } catch {
      setPhase("pending");
      setMessage(t("sponsor.energy.failed"));
    }
  }

  const paid = phase === "paid";

  return (
    <section className="mx-auto w-full max-w-[560px]">
      <div className="rounded-[var(--radius-card)] border border-white/25 bg-[#082a63]/45 px-5 py-6 backdrop-blur-xl sm:px-7">
        <div className="mb-4 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-white">
              <Zap className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-white">
                {t("sponsor.energy.title")}
              </p>
              <p className="mt-0.5 text-xs text-white/70">
                {t("sponsor.energy.badge", { amount: SPONSOR_ENERGY_AMOUNT })}
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-full border border-white/30 px-2 py-0.5 font-mono text-xs font-semibold text-white">
            {SPONSOR_ENERGY_AMOUNT} NL
          </span>
        </div>

        <p className="text-xs leading-relaxed text-white/85">
          {t("sponsor.energy.desc")}
        </p>

        {paid ? (
          <div className="mt-5 flex items-center justify-center gap-2 rounded-[var(--radius-ctrl)] border border-emerald-300/40 bg-emerald-400/15 px-4 py-3 text-sm font-medium text-white">
            <Check className="h-4 w-4" />
            {t("sponsor.energy.paid", { amount: SPONSOR_ENERGY_AMOUNT })}
          </div>
        ) : (
          <button
            type="button"
            disabled={phase === "busy" || phase === "checking"}
            onClick={() => void startPayment()}
            className="mt-5 inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius-ctrl)] bg-white px-4 py-2.5 text-sm font-semibold text-[#082a63] transition-colors hover:bg-white/90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {phase === "busy" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Zap className="h-4 w-4" />
            )}
            {phase === "busy" ? t("sponsor.energy.busy") : t("sponsor.energy.cta", { amount: SPONSOR_ENERGY_AMOUNT })}
            <ExternalLink className="h-3.5 w-3.5" />
          </button>
        )}

        {pendingOrder && !paid ? (
          <button
            type="button"
            disabled={phase === "busy" || phase === "checking"}
            onClick={() => void checkPayment()}
            className="mt-2.5 inline-flex w-full items-center justify-center gap-2 rounded-[var(--radius-ctrl)] border border-white/35 px-4 py-2 text-xs font-medium text-white transition-colors hover:bg-white/10 disabled:opacity-60"
          >
            {phase === "checking" ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {phase === "checking"
              ? t("sponsor.energy.checking")
              : t("sponsor.energy.check")}
          </button>
        ) : null}

        {message ? (
          <p className="mt-3 flex items-start justify-center gap-1.5 text-center text-xs leading-relaxed text-amber-200">
            <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {message}
          </p>
        ) : null}

        <p className="mt-4 text-center text-[11px] leading-relaxed text-white/60">
          {t("sponsor.energy.hint")}
        </p>
      </div>
    </section>
  );
}
