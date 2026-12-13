/**
 * NodeLoc OAuth 2.0 / OIDC 授权码接入 · 端点与资料解析
 *
 * 接入口径照 wcvjk8tnz8-create/Noxc 的 src/lib/nodeloc.ts 与 src/routes/nodeloc.ts：
 *   authorize : https://www.nodeloc.com/oauth-provider/authorize
 *   token     : https://www.nodeloc.com/oauth-provider/token
 *   userinfo  : https://www.nodeloc.com/oauth-provider/userinfo  ← 全小写
 *
 * 官方 userInfo 响应只有 { id, username, name, avatar_url, trust_level, email }，
 * **没有 sub**，且 email 仅在应用勾选 email 权限时返回。所以：
 *   · scope 恒含 email，读不到邮箱就明确失败（不造乱码内部邮箱）
 *   · id / sub 有就用，没有则按邮箱派生稳定标识
 *
 * ⚠️ 端点里的 userinfo 是全小写，写成 userInfo 会 404 → 读不到资料。
 *    旧拼写与 ?access_token= 各兜底一次，避免整份资料因为一个大小写失败。
 */

export const NODELOC_AUTHORIZE = "https://www.nodeloc.com/oauth-provider/authorize";
export const NODELOC_TOKEN = "https://www.nodeloc.com/oauth-provider/token";
export const NODELOC_USERINFO = "https://www.nodeloc.com/oauth-provider/userinfo";
export const NODELOC_USERINFO_LEGACY = "https://www.nodeloc.com/oauth-provider/userInfo";
export const NODELOC_APPLICATIONS = "https://www.nodeloc.com/oauth-provider/applications";

/** 本站在 NodeLoc 应用管理页登记的回调地址 */
export const NODELOC_CALLBACK_PATH = "/api/auth/oauth/nodeloc/callback";

/** email 是唯一必需资料，权限恒开 */
export const NODELOC_SCOPE = "openid profile email";

/**
 * state 的 Cookie 名。与 GitHub 那个 pc_oauth_state 分开，
 * 否则两个登录同时进行会互相覆盖 state，回调必然 mismatch。
 */
export const NODELOC_STATE_COOKIE = "pc_nodeloc_state";

export interface NodelocProfile {
  /** 稳定标识：优先 provider 自带 id/sub，缺失时由邮箱派生 */
  sub: string;
  email: string;
  username: string;
  avatar: string;
}

function atPath(obj: unknown, path: string): unknown {
  let cur: any = obj;
  for (const seg of path.split(".")) {
    const m = seg.match(/^([A-Za-z0-9_$]+)\[(\d+)\]$/);
    if (m) cur = Array.isArray(cur?.[m[1]]) ? cur[m[1]][Number(m[2])] : undefined;
    else cur = cur?.[seg];
    if (cur === undefined || cur === null) return undefined;
  }
  return cur;
}

function firstText(obj: unknown, paths: string[], max = 200): string {
  for (const p of paths) {
    const v = atPath(obj, p);
    if (v === undefined || v === null) continue;
    const s = String(v).trim();
    if (s && s.length <= max) return s;
  }
  return "";
}

/** 兼容扁平 / 嵌套 / 数组三种常见 userInfo 结构 */
export function extractNodelocEmail(obj: unknown): string {
  const raw = firstText(obj, [
    "email", "mail", "user_email", "email_address", "data.email", "user.email",
    "profile.email", "attributes.email", "emails[0].email", "emails[0]",
    "response[0].email", "data.user.email", "userinfo.email",
  ], 160).toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(raw) ? raw : "";
}

function hex(buf: ArrayBuffer | Uint8Array): string {
  const a = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  return Array.from(a).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** 没有 sub / id 时用邮箱派生，避免同一账号重复建号 */
export async function emailSub(email: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(`nodeloc:email:${email}`),
  );
  return "email:" + hex(digest).slice(0, 24);
}

async function readUserinfo(url: string, token: string, viaQuery = false): Promise<unknown | null> {
  const target = viaQuery ? `${url}?access_token=${encodeURIComponent(token)}` : url;
  const headers: Record<string, string> = { Accept: "application/json" };
  if (!viaQuery) headers.Authorization = `Bearer ${token}`;
  const r = await fetch(target, { headers });
  if (!r.ok) return null;
  const text = await r.text();
  let j: any;
  try { j = JSON.parse(text); } catch { return null; }
  // 少数实现把 JSON 再包一层字符串
  if (typeof j === "string") { try { j = JSON.parse(j); } catch { return null; } }
  return j && typeof j === "object" ? j : null;
}

/**
 * 换到的 token → 用户资料。
 * 返回 null 表示端点全失败；返回带 noEmail 的对象表示端点通了但没勾 email 权限。
 */
export async function fetchNodelocProfile(
  token: string,
): Promise<{ profile: NodelocProfile | null; noEmail: boolean }> {
  const attempts: [string, boolean][] = [
    [NODELOC_USERINFO, false],
    [NODELOC_USERINFO_LEGACY, false],
    [NODELOC_USERINFO, true],
  ];
  let info: unknown = null;
  for (const [url, viaQuery] of attempts) {
    try { info = await readUserinfo(url, token, viaQuery); } catch { info = null; }
    if (info) break;
  }
  if (!info) return { profile: null, noEmail: false };

  const email = extractNodelocEmail(info);
  if (!email) return { profile: null, noEmail: true };

  let sub = firstText(info, ["sub", "id", "user_id", "uid", "data.id", "data.user.id", "user.id"], 200);
  if (!sub) sub = await emailSub(email);
  if (!sub || sub.length > 200) return { profile: null, noEmail: false };

  return {
    profile: {
      sub,
      email,
      username: firstText(info, ["preferred_username", "username", "name", "data.username", "user.username"], 80),
      avatar: firstText(info, ["avatar_url", "picture", "avatar", "data.avatar_url"], 500),
    },
    noEmail: false,
  };
}

/**
 * code 换 access_token。
 * 部分 OIDC Provider 只接受 Basic 认证，所以表单直传失败后再试一次 Basic。
 */
export async function exchangeNodelocToken(
  cfg: { clientId: string; clientSecret: string },
  code: string,
  redirectUri: string,
): Promise<string> {
  const common = { "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" };
  const form = new URLSearchParams({
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: cfg.clientId,
    client_secret: cfg.clientSecret,
  });
  let r = await fetch(NODELOC_TOKEN, { method: "POST", headers: common, body: form.toString() });
  if (!r.ok) {
    const basic = btoa(`${cfg.clientId}:${cfg.clientSecret}`);
    const bodyOnly = new URLSearchParams({
      grant_type: "authorization_code", code, redirect_uri: redirectUri,
    });
    r = await fetch(NODELOC_TOKEN, {
      method: "POST",
      headers: { ...common, Authorization: `Basic ${basic}` },
      body: bodyOnly.toString(),
    });
  }
  if (!r.ok) return "";
  const j = (await r.json().catch(() => null)) as { access_token?: string } | null;
  return String(j?.access_token ?? "").trim();
}
