import { NextResponse } from "next/server";
import { cookies } from "next/headers";

import { serverT as st } from "@/lib/i18n/server";
import { getCurrentUser } from "@/lib/auth";
import { getRedis, hasRedisConfig, KEYS } from "@/lib/redis";
import { requestHost, STATE_TTL_SECONDS } from "@/lib/oauth-config";
import { resolveNodelocOAuth } from "@/lib/nodeloc-oauth-config";
import {
  NODELOC_APPLICATIONS,
  NODELOC_AUTHORIZE,
  NODELOC_CALLBACK_PATH,
  NODELOC_SCOPE,
  NODELOC_STATE_COOKIE,
} from "@/lib/nodeloc-oauth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/auth/oauth/nodeloc —— 跳到 NodeLoc 授权页。
 *
 * 配置项，任选：
 *   A. 环境变量 NODELOC_CLIENT_ID / NODELOC_CLIENT_SECRET
 *   B. 管理员面板 → 站点设置 → NodeLoc 登录（不用重新部署）
 *   C. 多域名：面板里按域名各填一套应用
 *
 * 在 https://www.nodeloc.com/oauth-provider/applications 创建应用，
 * 回调 URI 逐字符填：https://<你的域名>/api/auth/oauth/nodeloc/callback
 * 并勾选 email 权限（唯一必需资料，scope 恒含 email）。
 *
 * state 双重校验：HttpOnly Cookie + Redis 一次性 key，10 分钟过期。
 */

/** NodeLoc 只接受 HTTPS 回调；反代下 request.url 可能是 http: */
function callbackUrlOf(host: string): string {
  return `https://${host}${NODELOC_CALLBACK_PATH}`;
}

export async function GET(request: Request) {
  const host = requestHost(request);
  const cfg = await resolveNodelocOAuth(host);

  /* ?probe=1 —— 只问「配没配」，登录页据此决定是否显示按钮 */
  if (new URL(request.url).searchParams.get("probe") === "1") {
    return NextResponse.json({
      enabled: cfg.source !== "none",
      source: cfg.source,
      domain: cfg.domain ?? null,
      applications: NODELOC_APPLICATIONS,
    });
  }

  if (!cfg.clientId || !cfg.clientSecret) {
    return NextResponse.json({ error: st(request, "api.auth.oauthNotConfigured") }, { status: 501 });
  }
  if (!hasRedisConfig()) {
    return NextResponse.json({ error: st(request, "err.storageNotConfigured") }, { status: 503 });
  }

  const url = new URL(request.url);
  const raw = url.searchParams.get("redirect") || "/chat";
  const redirect = /^\/(?!\/)/.test(raw) ? raw : "/chat";

  /* login（默认）/ bind（已登录用户把 NodeLoc 绑到现有账号） */
  const mode = url.searchParams.get("mode") === "bind" ? "bind" : "login";
  if (mode === "bind" && !(await getCurrentUser())) {
    return NextResponse.json({ error: st(request, "api.notLoggedIn") }, { status: 401 });
  }

  const callbackUrl = callbackUrlOf(host);
  const state = crypto.randomUUID().replace(/-/g, "") + crypto.randomUUID().replace(/-/g, "");

  /* Redis 只存一次性领取标记；mode / redirect 随 HttpOnly Cookie 保存，
     这样回调无需再读一份已被删除的数据（del 的返回值就是原子判定） */
  await getRedis().set(KEYS.nodelocState(state), "1", { ex: STATE_TTL_SECONDS });

  (await cookies()).set(NODELOC_STATE_COOKIE, JSON.stringify({ state, host, mode, redirect }), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: STATE_TTL_SECONDS,
  });

  const params = new URLSearchParams({
    client_id: cfg.clientId,
    redirect_uri: callbackUrl,
    response_type: "code",
    scope: NODELOC_SCOPE,
    state,
  });
  return NextResponse.redirect(`${NODELOC_AUTHORIZE}?${params.toString()}`);
}
