import { NextResponse } from "next/server";

import { getCurrentUser, readOAuth } from "@/lib/auth";
import { getRedis, KEYS, hasRedisConfig } from "@/lib/redis";
import { serverT as st } from "@/lib/i18n/server";
import { requestHost } from "@/lib/oauth-config";
import { resolveNodelocOAuth } from "@/lib/nodeloc-oauth-config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * GET    /api/auth/oauth/nodeloc/bind —— 查当前账号的 NodeLoc 绑定状态
 * DELETE /api/auth/oauth/nodeloc/bind —— 解绑
 *
 * 绑定本身由 /api/auth/oauth/nodeloc?mode=bind 发起，回调写库。
 */

export async function GET(request: Request) {
  const cfg = await resolveNodelocOAuth(requestHost(request));
  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: st(request, "api.notLoggedIn") }, { status: 401 });
  }
  const nl = readOAuth(user)?.nodeloc ?? null;
  return NextResponse.json({
    enabled: cfg.source !== "none",
    bound: !!nl?.id,
    login: nl?.login ?? null,
  });
}

export async function DELETE(request: Request) {
  if (!hasRedisConfig()) {
    return NextResponse.json({ error: st(request, "err.storageNotConfigured") }, { status: 503 });
  }

  const user = await getCurrentUser();
  if (!user) {
    return NextResponse.json({ error: st(request, "api.notLoggedIn") }, { status: 401 });
  }

  const nl = readOAuth(user)?.nodeloc ?? null;
  if (!nl?.id) {
    return NextResponse.json({ error: st(request, "api.auth.oauthNotBound") }, { status: 400 });
  }

  /* 没有密码不给解绑：这类账号当初由 NodeLoc 建号，解了就再也进不来 */
  if (!user.passwordHash) {
    return NextResponse.json({ error: st(request, "api.auth.oauthNeedPasswordFirst") }, { status: 400 });
  }

  const redis = getRedis();
  const bindings = { ...readOAuth(user) };
  delete bindings.nodeloc;
  await redis.hset(KEYS.user(user.id), { oauth: JSON.stringify(bindings) });

  /* 索引只在仍指向本人时才删 */
  const owner = await redis.get<string>(KEYS.nodelocId(nl.id)).catch(() => null);
  if (owner === user.id) await redis.del(KEYS.nodelocId(nl.id)).catch(() => undefined);

  return NextResponse.json({ ok: true });
}
