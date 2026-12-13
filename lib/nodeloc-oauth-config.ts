/**
 * NodeLoc OAuth 凭证解析。
 *
 * 与 GitHub 完全同一套口径（见 lib/oauth-config.ts 顶部的说明）：
 *   1. 按域名配置的应用（管理员面板，多域名部署用）
 *   2. 环境变量 NODELOC_CLIENT_ID / NODELOC_CLIENT_SECRET
 *   3. 面板里的单一配置
 *
 * NodeLoc 应用的回调 URI 也是写死在应用里的，一个应用只能对应一个域名。
 * 站点同时跑多个域名时，每个域名要在 NodeLoc 应用管理页各建一个应用，
 * 回调分别登记为 https://<该域名>/api/auth/oauth/nodeloc/callback。
 *
 * 注意与「NodeLoc 能量赞助」那套凭据（商户号/密钥/pay_/tk_）**完全无关**：
 * 那边是收款，这边是登录，别混用环境变量。
 */
import { configValue } from "@/lib/runtime-config";
import { matchDomainEntry, normalizeHost } from "@/lib/oauth-config";
import { hasRedisConfig } from "@/lib/redis";
import { readSiteSettings } from "@/lib/site-settings-store";
import type { GithubOauthDomainEntry, SiteSettings } from "@/lib/types";

export interface NodelocOAuthConfig {
  clientId: string;
  clientSecret: string;
  source: "site-domain" | "env" | "site" | "none";
  domain?: string;
}

/** 环境变量是否完整配置了 NodeLoc OAuth —— 后台要提示「填了也不会生效」 */
export function nodelocOAuthFromEnv(): boolean {
  return Boolean(
    configValue("NODELOC_CLIENT_ID")?.trim() && configValue("NODELOC_CLIENT_SECRET")?.trim(),
  );
}

export async function resolveNodelocOAuth(host?: string): Promise<NodelocOAuthConfig> {
  const h = normalizeHost(host ?? "");

  let settings: SiteSettings | null = null;
  if (hasRedisConfig()) {
    try {
      settings = await readSiteSettings();
    } catch {
      settings = null;
    }
  }

  /* 1) 按域名配置 */
  if (h && settings) {
    const list: GithubOauthDomainEntry[] = Array.isArray(settings.nodelocOauthDomains)
      ? settings.nodelocOauthDomains
      : [];
    const hit = matchDomainEntry(h, list);
    if (hit) {
      const id = (hit.clientId ?? "").trim();
      const secret = (hit.clientSecret ?? "").trim();
      if (id && secret) {
        return {
          clientId: id,
          clientSecret: secret,
          source: "site-domain",
          domain: normalizeHost(hit.domain ?? ""),
        };
      }
    }
  }

  /* 2) 环境变量 */
  const envId = configValue("NODELOC_CLIENT_ID")?.trim() ?? "";
  const envSecret = configValue("NODELOC_CLIENT_SECRET")?.trim() ?? "";
  if (envId && envSecret) return { clientId: envId, clientSecret: envSecret, source: "env" };

  /* 3) 面板单一配置 */
  if (settings) {
    const id = (settings.nodelocClientId ?? "").trim();
    const secret = (settings.nodelocClientSecret ?? "").trim();
    if (id && secret) return { clientId: id, clientSecret: secret, source: "site" };
  }

  return { clientId: "", clientSecret: "", source: "none" };
}
