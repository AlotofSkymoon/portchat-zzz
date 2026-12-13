import { NextResponse } from "next/server";
import { cookies } from "next/headers";

import {
  createSession,
  createUserId,
  getCurrentUser,
  readOAuth,
  setSessionCookie,
} from "@/lib/auth";
import { getRedis, hasRedisConfig, hgetAll, KEYS } from "@/lib/redis";
import { issueTrustCookie } from "@/lib/two-factor";
import { requestHost } from "@/lib/oauth-config";
import { resolveNodelocOAuth } from "@/lib/nodeloc-oauth-config";
import {
  exchangeNodelocToken,
  fetchNodelocProfile,
  NODELOC_CALLBACK_PATH,
  NODELOC_STATE_COOKIE,
} from "@/lib/nodeloc-oauth";
import type { UserRecord } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET /api/auth/oauth/nodeloc/callback —— NodeLoc 授权完成后的回跳。
 *
 * state 双重校验：HttpOnly Cookie 比对 + Redis 一次性领取（del 返回值原子判定），
 * 10 分钟过期，挡 CSRF 与重放。换 token 必须用**发起时那个应用**的 Secret，
 * 所以域名从 state cookie 里取，不临场再猜。
 *
 * ⚠️ 防账号接管：不拿 NodeLoc 返回的邮箱去「认领」已有的本站账号。
 *    邮箱已被注册时明确报错，让用户先用该邮箱登录、再到账号页绑定 NodeLoc。
 */

function fail(request: Request, reason: string, redirect = "/login") {
  const url = new URL(redirect, request.url);
  url.searchParams.set("oauth_error", reason);
  return NextResponse.redirect(url);
}

export async function GET(request: Request) {
  if (!hasRedisConfig()) return fail(request, "storage");

  const url = new URL(request.url);
  const providerError = url.searchParams.get("error") || "";
  if (providerError) {
    return fail(request, providerError === "access_denied" ? "denied" : "provider_error");
  }
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  if (!code || !state || state.length > 200) return fail(request, "bad_request");

  const store = await cookies();
  const raw = store.get(NODELOC_STATE_COOKIE)?.value || "";
  store.set(NODELOC_STATE_COOKIE, "", { path: "/", maxAge: 0 });
  let saved: { state: string; host?: string; mode?: string; redirect?: string } = { state: "" };
  try { saved = JSON.parse(raw); } catch { return fail(request, "state"); }
  if (!saved.state || saved.state !== state) return fail(request, "state");

  const redis = getRedis();
  /* del 返回 1 才是首次消费；重放 / 过期都走这里 */
  const consumed = await redis.del(KEYS.nodelocState(state)).catch(() => 0);
  if (Number(consumed) !== 1) return fail(request, "state_expired");

  const host = saved.host || requestHost(request);
  const cfg = await resolveNodelocOAuth(host);
  if (!cfg.clientId || !cfg.clientSecret) return fail(request, "not_configured");

  /* redirect_uri 必须与授权请求里逐字符一致（NodeLoc 只收 HTTPS） */
  const redirectUri = `https://${host}${NODELOC_CALLBACK_PATH}`;
  const mode = saved.mode === "bind" ? "bind" : "login";
  const back = saved.redirect && /^\/(?!\/)/.test(saved.redirect) ? saved.redirect : "/chat";

  let token = "";
  try { token = await exchangeNodelocToken(cfg, code, redirectUri); } catch { /* 统一按失败处理 */ }
  if (!token) return fail(request, "token");

  let profile: Awaited<ReturnType<typeof fetchNodelocProfile>>["profile"] = null;
  let noEmail = false;
  try {
    const r = await fetchNodelocProfile(token);
    profile = r.profile;
    noEmail = r.noEmail;
  } catch { /* 同上 */ }
  if (noEmail) return fail(request, "email_required");
  if (!profile) return fail(request, "profile");

  const sub = profile.sub;

  /* ------------------------------ 绑定模式 ------------------------------ */
  /* 已登录用户点「绑定 NodeLoc」：不建会话、不改登录态，只写绑定关系 */
  if (mode === "bind") {
    const current = await getCurrentUser();
    if (!current) return fail(request, "need_login", back);

    const owner = await redis.get<string>(KEYS.nodelocId(sub)).catch(() => null);
    if (owner && owner !== current.id) return fail(request, "already_bound", back);

    const bindings = { ...readOAuth(current), nodeloc: { id: sub, login: profile.username } };
    await redis.hset(KEYS.user(current.id), { oauth: JSON.stringify(bindings) });
    await redis.set(KEYS.nodelocId(sub), current.id).catch(() => undefined);

    const done = new URL(back, request.url);
    done.searchParams.set("oauth_bound", "1");
    return NextResponse.redirect(done);
  }

  /* ------------------------------ 找用户 ------------------------------ */
  /* 只按 NodeLoc 稳定 id 找；绝不按邮箱自动合并（防接管） */
  const userId = await redis.get<string>(KEYS.nodelocId(sub)).catch(() => null);
  let user: UserRecord | null = userId ? await hgetAll<UserRecord>(KEYS.user(userId)) : null;

  /* ------------------------------ 建用户 ------------------------------ */
  if (!user) {
    /* 邮箱已被别的账号注册 → 明确失败，不自动认领 */
    const taken = await redis.get<string>(KEYS.userEmail(profile.email)).catch(() => null);
    if (taken) return fail(request, "email_taken");

    const id = createUserId();
    const now = new Date().toISOString();
    const bindings = { nodeloc: { id: sub, login: profile.username } };
    /* passwordHash 留空：这类账号没有密码，密码登录必然失败，只能走 NodeLoc */
    await redis.hset(KEYS.user(id), {
      id,
      email: profile.email,
      passwordHash: "",
      role: "user",
      createdAt: now,
      emailVerified: "true", // NodeLoc 的 email 权限已确认邮箱归属
      oauth: JSON.stringify(bindings),
    });
    await redis.set(KEYS.userEmail(profile.email), id);
    await redis.incr(KEYS.usersCount).catch(() => undefined);
    user = {
      id,
      email: profile.email,
      passwordHash: "",
      role: "user",
      createdAt: now,
      emailVerified: true,
      oauth: bindings,
    };
  } else {
    /* 老数据补绑定（索引存在但 hash 里还没写） */
    const bindings = { ...readOAuth(user), nodeloc: { id: sub, login: profile.username } };
    await redis.hset(KEYS.user(user.id), { oauth: JSON.stringify(bindings) });
    user = { ...user, oauth: bindings };
  }

  await redis.set(KEYS.nodelocId(sub), user.id).catch(() => undefined);

  /* ------------------------------ 建会话 ------------------------------ */
  const session = await createSession(user.id);
  await setSessionCookie(session.sessionId, session.maxAge);
  // NodeLoc 侧已完成一次强身份认证，直接种信任 Cookie
  await issueTrustCookie(user.id);

  const target = new URL(back, request.url);
  target.searchParams.set("oauth_ok", "1");
  return NextResponse.redirect(target);
}
