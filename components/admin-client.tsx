"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Eye,
  EyeOff,
  FileText,
  Github,
  KeyRound,
  Loader2,
  Mail,
  Plus,
  RefreshCw,
  Save,
  Gift,
  Server,
  Settings2,
  Shield,
  Trash2,
  TriangleAlert,
  User as UserIcon,
  Zap,
} from "lucide-react";
import { toast } from "sonner";

import { useI18n } from "@/components/i18n-provider";
import { PROVIDERS } from "@/lib/config";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { SiteFooter } from "@/components/site-footer";
import { parseIcpInput } from "@/lib/use-site-icp";
import { timeoutSignal } from "@/lib/fetch-timeout";
import { SiteFooterBadge } from "@/components/site-footer-badge";

interface AdminUser {
  id: string;
  email: string;
  role: "admin" | "user";
  createdAt: string;
}

export function AdminClient({ me }: { me: AdminUser }) {
  const { t } = useI18n();
  const router = useRouter();
  const [users, setUsers] = React.useState<AdminUser[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [busyId, setBusyId] = React.useState<string | null>(null);
  const [presetKey, setPresetKey] = React.useState("");
  const [showKey, setShowKey] = React.useState(false);
  const [copied, setCopied] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/users", { cache: "no-store" });
      const data = (await res.json()) as { users?: AdminUser[]; error?: string };
      if (!res.ok) {
        toast.error(data.error ?? t("admin.loadFailed"));
        return;
      }
      setUsers(data.users ?? []);
    } catch {
      toast.error(t("account.networkError"));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadKey = React.useCallback(async () => {
    try {
      const res = await fetch("/api/admin/preset-key", { cache: "no-store" });
      const data = (await res.json()) as { apiKey?: string; error?: string };
      if (res.ok) setPresetKey(data.apiKey ?? "");
    } catch {
      /* 忽略 */
    }
  }, []);

  React.useEffect(() => {
    void load();
    void loadKey();
  }, [load, loadKey]);

  async function toggleRole(user: AdminUser) {
    if (user.id === me.id) {
      toast.error(t("admin.cantDemoteSelf"));
      return;
    }
    setBusyId(user.id);
    try {
      const nextRole = user.role === "admin" ? "user" : "admin";
      const res = await fetch("/api/admin/users", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: user.id, role: nextRole }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? t("admin.changeFailed"));
        return;
      }
      toast.success(`${t("admin.roleChanged")} ${user.email} ${t("admin.roleTo")} ${nextRole === "admin" ? t("account.adminRole") : t("account.userRole")}`);
      await load();
    } catch {
      toast.error(t("common.networkError"));
    } finally {
      setBusyId(null);
    }
  }

  async function remove(user: AdminUser) {
    if (user.id === me.id) {
      toast.error(t("admin.cantDeleteSelf"));
      return;
    }
    if (!confirm(`${t("admin.confirmDelete")} ${user.email}${t("admin.deleteWarn")}`)) return;
    setBusyId(user.id);
    try {
      const res = await fetch(`/api/admin/users?userId=${encodeURIComponent(user.id)}`, {
        method: "DELETE",
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        toast.error(data.error ?? t("admin.deleteFailed"));
        return;
      }
      toast.success(t("admin.userDeleted"));
      await load();
    } catch {
      toast.error(t("common.networkError"));
    } finally {
      setBusyId(null);
    }
  }

  async function copyKey() {
    try {
      await navigator.clipboard.writeText(presetKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      toast.error(t("chat.copyFailed"));
    }
  }

  return (
    <main className="relative min-h-screen-safe px-4 py-10">
      <div className="pointer-events-none absolute inset-0 aurora" />
      <div className="relative mx-auto w-full max-w-4xl space-y-6">
        <Link
          href="/chat"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {t("admin.backToChat")}
        </Link>

        <div className="flex items-center gap-2 rounded-2xl border border-primary/40 bg-primary/10 px-4 py-3 text-sm text-primary">
          <Crown className="h-4 w-4 shrink-0" />
          {t("admin.firstAdmin")}
        </div>

        <Card>
          <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
            <div className="space-y-1.5">
              <CardTitle className="flex items-center gap-2">
                <KeyRound className="h-4 w-4" />
                {t("admin.presetKey")}
              </CardTitle>
              <CardDescription>
                {t("admin.presetKeyNote")}
              </CardDescription>
            </div>
            <Button variant="ghost" size="icon" onClick={() => void loadKey()} title={t("admin.refresh")}>
              <RefreshCw className="h-4 w-4" />
            </Button>
          </CardHeader>
          <CardContent>
            {presetKey ? (
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 truncate rounded-xl border border-border/70 bg-muted/50 px-3 py-2 text-xs">
                  {showKey ? presetKey : `${presetKey.slice(0, 6)}••••••••${presetKey.slice(-4)}`}
                </code>
                <Button variant="outline" size="sm" onClick={() => setShowKey((v) => !v)}>
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  {showKey ? t("admin.hide") : t("admin.show")}
                </Button>
                <Button variant="outline" size="sm" onClick={copyKey}>
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copied ? t("chat.copied") : t("chat.copy")}
                </Button>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">
                {t("admin.notSet")}
              </p>
            )}
          </CardContent>
        </Card>

        <SiteSettingsCard />

        <RewardCard />

        <MailCard />

        <Card>
          <CardHeader className="flex-row items-center justify-between gap-3 space-y-0">
            <div className="space-y-1.5">
              <CardTitle>{t("admin.usersTitle")}</CardTitle>
              <CardDescription>{t("admin.usersCount")} {users.length} {t("admin.usersUnit")}</CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => void load()} disabled={loading}>
              {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
              {t("admin.refresh")}
            </Button>
          </CardHeader>
          <CardContent>
            {loading ? (
              <div className="flex items-center justify-center py-8 text-sm text-muted-foreground">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                {t("common.loading")}
              </div>
            ) : (
              <div className="space-y-2">
                {users.map((u) => (
                  <div
                    key={u.id}
                    className="flex flex-col gap-3 rounded-xl border border-border/70 bg-card/50 p-3 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium">{u.email}</span>
                        {u.role === "admin" ? (
                          <Badge>
                            <Shield className="mr-1 h-3 w-3" />
                            admin
                          </Badge>
                        ) : (
                          <Badge variant="secondary">
                            <UserIcon className="mr-1 h-3 w-3" />
                            user
                          </Badge>
                        )}
                        {u.id === me.id ? <Badge variant="outline">{t("admin.me")}</Badge> : null}
                      </div>
                      <p className="mt-1 truncate text-xs text-muted-foreground">
                        id: {u.id} · {new Date(u.createdAt).toLocaleString("zh-CN")}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => toggleRole(u)}
                        disabled={busyId === u.id}
                      >
                        {u.role === "admin" ? t("admin.toUser") : t("admin.toAdmin")}
                      </Button>
                      <Button
                        variant="destructive"
                        size="sm"
                        onClick={() => remove(u)}
                        disabled={busyId === u.id}
                      >
                        <Trash2 className="h-4 w-4" />
                        {t("common.delete")}
                      </Button>
                    </div>
                  </div>
                ))}
                {users.length === 0 ? (
                  <p className="py-6 text-center text-sm text-muted-foreground">{t("admin.noUsers")}</p>
                ) : null}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
      <SiteFooter />
    </main>
  );
}


/* ========================================================================== */
/* 站点配置：原本散落在用户设置里的高级项，统一收归管理员                      */
/* ========================================================================== */

interface SiteSettings {
  defaultBaseUrl: string;
  defaultModel: string;
  cloudSaveDefault: boolean;
  /* 页脚 / 备案 */
  icpText: string;
  icpUrl: string;
  icpIconUrl: string;
  footerExtra: string;
  contactType: "" | "telegram" | "qq";
  contactValue: string;
  githubClientId: string;
  githubClientSecret: string;
  /** 多域名部署：每个域名一套独立的 OAuth App */
  githubOauthDomains: { domain: string; clientId: string; clientSecret: string }[];
  /** NodeLoc 登录（OAuth）：与应用管理页里的应用编号 / 密钥对应 */
  nodelocClientId: string;
  nodelocClientSecret: string;
  nodelocOauthDomains: { domain: string; clientId: string; clientSecret: string }[];
  /** 站点预设 API Key：内置服务商 → Key。填了所有用户都能用，不用自己填 */
  presetKeys: Record<string, string>;
  /** NodeLoc 能量赞助：应用详情里的四样凭据 + 协议 / 端点 / 汇率 */
  nodelocPayPid: string;
  nodelocPayKey: string;
  nodelocPayAppId: string;
  nodelocPayToken: string;
  nodelocPayProtocol: "epay" | "native" | "auto";
  nodelocPayEpayEndpoint: "submit" | "create" | "mapi";
  nodelocEnergyPerMoney: number;
}

/**
 * 把域名统一成一种写法再比较。
 *
 * 管理员可能填 https://chat.xyz.ci/、Chat.xyz.ci:443 这类形式，
 * 不规范化就永远匹配不上"当前域名"。
 */
function normDomain(raw: string): string {
  return (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, "")
    .replace(/\/.*$/, "")
    .replace(/:\d+$/, "")
    .replace(/\.+$/, "");
}

function SiteSettingsCard() {
  const { t } = useI18n();
  const [form, setForm] = React.useState<SiteSettings>({
    defaultBaseUrl: "",
    defaultModel: "",
    cloudSaveDefault: false,
    icpText: "",
    icpUrl: "",
    icpIconUrl: "",
    footerExtra: "",
    contactType: "",
    contactValue: "",
    githubClientId: "",
    githubClientSecret: "",
    githubOauthDomains: [],
    nodelocClientId: "",
    nodelocClientSecret: "",
    nodelocOauthDomains: [],
    presetKeys: {},
    nodelocPayPid: "",
    nodelocPayKey: "",
    nodelocPayAppId: "",
    nodelocPayToken: "",
    nodelocPayProtocol: "epay",
    nodelocPayEpayEndpoint: "submit",
    nodelocEnergyPerMoney: 100,
  });
  const [loading, setLoading] = React.useState(true);
  /** 服务端只回密钥 / 令牌掩码；fromEnv 提示「环境变量压过面板值」 */
  const [nodelocPayKeyMask, setNodelocPayKeyMask] = React.useState("");
  const [nodelocPayTokenMask, setNodelocPayTokenMask] = React.useState("");
  const [nodelocPayFromEnv, setNodelocPayFromEnv] = React.useState(false);
  const [nodelocClientSecretMask, setNodelocClientSecretMask] = React.useState("");
  const [nodelocOauthFromEnv, setNodelocOauthFromEnv] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  /**
   * 读取结果的提示。
   * fatal=true  → 拿不到配置，展示错误态 + 重试
   * fatal=false → 只是警告（如后端没配存储），表单仍可填
   */
  const [loadError, setLoadError] = React.useState<{ msg: string; fatal: boolean } | null>(
    null,
  );
  /** 环境变量里已经配了 GitHub OAuth → 面板里填的会被压过，必须告诉管理员 */
  const [githubFromEnv, setGithubFromEnv] = React.useState(false);
  /** 环境变量里已配了预设 Key 的服务商 → 面板里填的会被压过 */
  const [presetFromEnv, setPresetFromEnv] = React.useState<string[]>([]);
  /**
   * 当前访问面板所用的域名。
   * 用来当场告诉管理员「这个域名会命中哪一套 OAuth」，不用靠猜。
   */
  const [currentHost, setCurrentHost] = React.useState("");
  React.useEffect(() => {
    setCurrentHost(normDomain(window.location.host));
  }, []);
  /** 当前域名命中了哪一套配置，用于当场反馈，不用管理员自己比对 */
  const hostHit = React.useMemo(() => {
    if (!currentHost) return null;
    const list = form.githubOauthDomains;
    return (
      list.find((e) => normDomain(e.domain) === currentHost) ??
      list.find(
        (e) =>
          normDomain(e.domain).replace(/^www\./, "") === currentHost.replace(/^www\./, "") &&
          normDomain(e.domain) !== "",
      ) ??
      null
    );
  }, [currentHost, form.githubOauthDomains]);

  const load = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      /**
       * 必须带超时。之前没有，服务端一旦挂起（Upstash 慢、KV 卡住），
       * 这张卡片就会永远停在「读取中…」，而其他卡片都正常 ——
       * 看起来像整个页面坏了，实际只是这一个请求没回来。
       */
      const res = await fetch("/api/admin/settings", {
        signal: timeoutSignal(10_000),
      });

      // 403 / 500 也带 JSON，尽量读出服务端给的中文原因
      const data = (await res.json().catch(() => ({}))) as {
        settings?: SiteSettings;
        error?: string;
        storage?: boolean;
        githubFromEnv?: boolean;
        presetFromEnv?: string[];
        nodelocPayKeyMask?: string;
        nodelocPayTokenMask?: string;
        nodelocPayFromEnv?: boolean;
        nodelocClientSecretMask?: string;
        nodelocOauthFromEnv?: boolean;
      };

      if (!res.ok) {
        setLoadError({
          msg: data.error ?? t("admin.readFailedHttp", { code: res.status }),
          fatal: true,
        });
        return;
      }

      if (data.settings) {
        /**
         * 旧数据里没有页脚字段（服务端可能是旧版本或空配置），
         * 逐个兜底成空串 —— 否则受控输入拿到 undefined 会报警告，
         * 而且用户在框里一打字就崩。
         */
        setForm({
          ...data.settings,
          icpText: data.settings.icpText ?? "",
          icpUrl: data.settings.icpUrl ?? "",
          icpIconUrl: data.settings.icpIconUrl ?? "",
          footerExtra: data.settings.footerExtra ?? "",
          contactType: (data.settings.contactType ?? "") as "" | "telegram" | "qq",
          contactValue: data.settings.contactValue ?? "",
          githubClientId: data.settings.githubClientId ?? "",
          githubClientSecret: data.settings.githubClientSecret ?? "",
          nodelocClientId: data.settings.nodelocClientId ?? "",
          nodelocClientSecret: "",
          nodelocOauthDomains: Array.isArray(data.settings.nodelocOauthDomains)
            ? data.settings.nodelocOauthDomains
            : [],
          presetKeys: data.settings.presetKeys ?? {},
          nodelocPayPid: data.settings.nodelocPayPid ?? "",
          nodelocPayKey: "",
          nodelocPayAppId: data.settings.nodelocPayAppId ?? "",
          nodelocPayToken: "",
          nodelocPayProtocol:
            data.settings.nodelocPayProtocol === "native" || data.settings.nodelocPayProtocol === "auto"
              ? data.settings.nodelocPayProtocol
              : "epay",
          nodelocPayEpayEndpoint:
            data.settings.nodelocPayEpayEndpoint === "create" || data.settings.nodelocPayEpayEndpoint === "mapi"
              ? data.settings.nodelocPayEpayEndpoint
              : "submit",
          nodelocEnergyPerMoney: Number(data.settings.nodelocEnergyPerMoney ?? 100) || 100,
        });
      }
      setGithubFromEnv(Boolean(data.githubFromEnv));
      setNodelocPayKeyMask(String(data.nodelocPayKeyMask ?? ""));
      setNodelocPayTokenMask(String(data.nodelocPayTokenMask ?? ""));
      setNodelocPayFromEnv(Boolean(data.nodelocPayFromEnv));
      setNodelocClientSecretMask(String(data.nodelocClientSecretMask ?? ""));
      setNodelocOauthFromEnv(Boolean(data.nodelocOauthFromEnv));
      setPresetFromEnv(Array.isArray(data.presetFromEnv) ? data.presetFromEnv : []);
      // storage:false 表示后端没配存储，配置能读但保存会失败，提前告知
      if (data.storage === false) {
        setLoadError({
          msg: t("admin.noStorage"),
          fatal: false,
        });
      }
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      setLoadError({
        msg:
          name === "TimeoutError" || name === "AbortError"
            ? t("admin.readTimeout")
            : t("admin.readFailed"),
        fatal: true,
      });
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function save() {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
        signal: timeoutSignal(15_000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        /** 服务端回读校验：保存的值和读回来的值是否一致 */
        verified?: boolean;
        settings?: SiteSettings;
      };
      if (!res.ok) {
        // 服务端会给出中文原因（如"需要管理员权限""未配置存储"），优先展示
        toast.error(data.error ?? `${t("admin.saveFailed")}（HTTP ${res.status}）`);
        return;
      }
      /**
       * 保存后校验回读值。
       *
       * 之前这里只弹一句"已保存"，实际有没有写进去完全靠猜 ——
       * 于是出现了"保存成功但刷新还是关闭"这种无解现象。
       * 现在服务端会回读并给出 verified，存没存进去当场能看出来。
       */
      if (data.verified === false) {
        toast.error(t("admin.saveMismatch"));
      } else {
        toast.success(t("admin.saved"));
      }
      await load();
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      toast.error(
        name === "TimeoutError" || name === "AbortError" ? t("admin.saveTimeout") : t("admin.saveFailed"),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2">
            <Settings2 className="h-4 w-4" />
            {t("admin.siteSettingsTitle")}
          </CardTitle>
          <CardDescription>
            {t("admin.siteSettingsDesc")}
          </CardDescription>
        </div>
        <Button variant="ghost" size="icon" onClick={() => void load()} title={t("admin.refresh")}>
          <RefreshCw className="h-4 w-4" />
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          /* 骨架屏：保留大致布局，避免内容到达时高度突变 */
          <div className="space-y-4" aria-busy>
            <div className="space-y-2">
              <div className="h-4 w-24 animate-pulse rounded bg-muted" />
              <div className="h-9 w-full animate-pulse rounded-md bg-muted" />
            </div>
            <div className="space-y-2">
              <div className="h-4 w-20 animate-pulse rounded bg-muted" />
              <div className="h-9 w-full animate-pulse rounded-md bg-muted" />
            </div>
            <div className="h-10 w-full animate-pulse rounded-md bg-muted" />
          </div>
        ) : loadError?.fatal ? (
          /* 出错时给出原因和重试入口，而不是让用户对着空白猜 */
          <div className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/5 px-3 py-3">
            <p className="flex items-start gap-2 text-sm text-destructive">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              {loadError.msg}
            </p>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />
              {t("admin.retry")}
            </Button>
          </div>
        ) : (
          <>
            {/* 非致命警告：表单照常可用，只是提前告知保存会失败 */}
            {loadError ? (
              <p className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2.5 text-sm text-amber-700 dark:text-amber-400">
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                {loadError.msg}
              </p>
            ) : null}
            <div className="space-y-1.5">
              <Label htmlFor="ss-base" className="flex items-center gap-2">
                <Server className="h-4 w-4" />
                {t("admin.defaultBaseUrl")}
              </Label>
              <Input
                id="ss-base"
                placeholder={t("admin.baseUrlPlaceholder")}
                value={form.defaultBaseUrl}
                onChange={(e) => setForm((f) => ({ ...f, defaultBaseUrl: e.target.value }))}
                autoComplete="off"
              />
              <p className="text-[11px] text-muted-foreground">
                {t("admin.baseUrlHint")}
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="ss-model">{t("admin.defaultModel")}</Label>
              <Input
                id="ss-model"
                placeholder={t("admin.modelPlaceholder")}
                value={form.defaultModel}
                onChange={(e) => setForm((f) => ({ ...f, defaultModel: e.target.value }))}
                autoComplete="off"
              />
            </div>

            <div className="rounded-xl border border-border/70 bg-muted/30 px-3 py-3">
              <div className="pr-3">
                <p className="text-sm font-medium">{t("admin.cloudSaveDefault")}</p>
                <p className="text-xs text-muted-foreground">
                  {t("admin.cloudSaveForcedHint")}
                </p>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">
                {t("admin.cloudSaveForcedNote")}
              </p>
            </div>

            {/* ---- 页脚 / 备案：在面板里填，不用改环境变量 ---- */}
            <div className="space-y-3 rounded-xl border border-border/70 bg-muted/20 px-3 py-3">
              <p className="flex items-center gap-2 text-sm font-medium">
                <FileText className="h-4 w-4" />
                {t("admin.footer")}
              </p>

              <div className="space-y-1.5">
                <Label htmlFor="ss-icp-text">{t("admin.icpText")}</Label>
                <Input
                  id="ss-icp-text"
                  placeholder={t("admin.icpTextPlaceholder")}
                  value={form.icpText}
                  onChange={(e) => {
                    const v = e.target.value;
                    /**
                     * 支持直接粘贴第三方备案给的整段 <a> 标签：
                     * 自动拆出链接和文字，不用手动分两个框填。
                     */
                    const parsed = parseIcpInput(v);
                    if (parsed) {
                      setForm((f) => ({
                        ...f,
                        icpText: parsed.icpText || f.icpText,
                        icpUrl: parsed.icpUrl || f.icpUrl,
                      }));
                      toast.success(t("admin.icpParsed"));
                      return;
                    }
                    setForm((f) => ({ ...f, icpText: v }));
                  }}
                  autoComplete="off"
                />
                <p className="text-[11px] text-muted-foreground">
                  {t("admin.icpPasteHint")}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ss-icp-url">{t("admin.icpUrl")}</Label>
                <Input
                  id="ss-icp-url"
                  placeholder={t("admin.icpUrlPlaceholder")}
                  value={form.icpUrl}
                  onChange={(e) => {
                    const v = e.target.value;
                    const parsed = parseIcpInput(v);
                    if (parsed) {
                      setForm((f) => ({
                        ...f,
                        icpUrl: parsed.icpUrl || f.icpUrl,
                        icpText: parsed.icpText || f.icpText,
                      }));
                      return;
                    }
                    setForm((f) => ({ ...f, icpUrl: v }));
                  }}
                  autoComplete="off"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ss-icp-icon">{t("admin.icpIcon")}</Label>
                <Input
                  id="ss-icp-icon"
                  placeholder={t("admin.icpIconPlaceholder")}
                  value={form.icpIconUrl}
                  onChange={(e) => setForm((f) => ({ ...f, icpIconUrl: e.target.value }))}
                  autoComplete="off"
                />
                <p className="text-[11px] text-muted-foreground">
                  {t("admin.icpIconHint")}
                </p>
              </div>

              {/* 实时预览：填完立刻能看出效果，不用去前台刷新 */}
              {form.icpUrl || form.icpText ? (
                <div className="space-y-1.5">
                  <Label>{t("admin.badgePreview")}</Label>
                  <div className="flex items-center gap-2 rounded-lg border border-border/60 bg-muted/30 px-3 py-2 text-[11px] text-fg-tertiary">
                    <SiteFooterBadge
                      src={form.icpIconUrl || undefined}
                      alt={form.icpText || t("admin.badgeAlt")}
                      href={form.icpUrl || undefined}
                    />
                    <span>{form.icpText || t("admin.icpNotSet")}</span>
                  </div>
                </div>
              ) : null}

              <div className="space-y-1.5">
                <Label htmlFor="ss-contact-type">{t("admin.contact")}</Label>
                <div className="flex gap-2">
                  <select
                    id="ss-contact-type"
                    className="flex h-10 w-40 shrink-0 rounded-xl border border-input bg-background/60 px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    value={form.contactType}
                    onChange={(e) =>
                      setForm((f) => ({
                        ...f,
                        contactType: e.target.value as "" | "telegram" | "qq",
                      }))
                    }
                  >
                    <option value="">{t("admin.contactNone")}</option>
                    <option value="telegram">{t("admin.contactTelegram")}</option>
                    <option value="qq">{t("admin.contactQq")}</option>
                  </select>
                  <Input
                    id="ss-contact-value"
                    className="flex-1"
                    placeholder={
                      form.contactType === "qq"
                        ? t("admin.contactValueQqPlaceholder")
                        : form.contactType === "telegram"
                          ? t("admin.contactValueTelegramPlaceholder")
                          : t("admin.contactValuePlaceholder")
                    }
                    value={form.contactValue}
                    onChange={(e) => setForm((f) => ({ ...f, contactValue: e.target.value }))}
                    disabled={!form.contactType}
                    autoComplete="off"
                  />
                </div>
                {form.contactType ? (
                  <p className="text-xs text-muted-foreground">{t("admin.contactHint")}</p>
                ) : null}
              </div>

              {/* GitHub 登录：两个都填了，登录页才显示 GitHub 按钮 */}
              <div className="space-y-1.5">
                <Label htmlFor="ss-gh-id" className="flex items-center gap-2">
                  <Github className="h-4 w-4" />
                  {t("admin.githubOauth")}
                </Label>
                <Input
                  id="ss-gh-id"
                  placeholder={t("admin.githubClientIdPlaceholder")}
                  value={form.githubClientId}
                  onChange={(e) => setForm((f) => ({ ...f, githubClientId: e.target.value }))}
                  autoComplete="off"
                />
                <Input
                  id="ss-gh-secret"
                  type="password"
                  placeholder={t("admin.githubClientSecretPlaceholder")}
                  value={form.githubClientSecret}
                  onChange={(e) => setForm((f) => ({ ...f, githubClientSecret: e.target.value }))}
                  autoComplete="off"
                />
                <p className="text-[11px] text-muted-foreground">
                  {t("admin.githubOauthCallback")}{" "}
                  <code className="rounded bg-muted/50 px-1 py-0.5">
                    /api/auth/oauth/github/callback
                  </code>
                </p>
                {githubFromEnv ? (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    {t("admin.githubFromEnv")}
                  </p>
                ) : null}
              </div>

              {/* NodeLoc 登录：OAuth 应用编号 + 密钥，可与能量赞助共用同一账号体系但凭据独立 */}
              <div className="space-y-2 rounded-lg border border-dashed p-3">
                <Label className="flex items-center gap-2">
                  <Zap className="h-4 w-4" />
                  {t("admin.nodelocOauth")}
                </Label>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {t("admin.nodelocOauthIntro")}
                </p>
                <Input
                  id="ss-nl-oauth-id"
                  placeholder={t("admin.nodelocOauthClientId")}
                  value={form.nodelocClientId}
                  onChange={(e) => setForm((f) => ({ ...f, nodelocClientId: e.target.value }))}
                  autoComplete="off"
                />
                <Input
                  id="ss-nl-oauth-secret"
                  type="password"
                  placeholder={
                    nodelocClientSecretMask
                      ? t("admin.nodelocOauthSecretSaved", { mask: nodelocClientSecretMask })
                      : t("admin.nodelocOauthClientSecret")
                  }
                  value={form.nodelocClientSecret}
                  onChange={(e) => setForm((f) => ({ ...f, nodelocClientSecret: e.target.value }))}
                  autoComplete="off"
                />
                <p className="text-[11px] text-muted-foreground">
                  {t("admin.nodelocOauthCallback")}{" "}
                  <code className="rounded bg-muted/50 px-1 py-0.5">
                    /api/auth/oauth/nodeloc/callback
                  </code>
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {t("admin.nodelocOauthEmailHint")}
                </p>

                {/* 多域名：NodeLoc 应用的回调 URI 写死，一个应用只对应一个域名 */}
                <div className="space-y-2 rounded-md border border-border/60 p-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label className="text-xs">{t("admin.nodelocOauthDomains")}</Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        setForm((f) => ({
                          ...f,
                          nodelocOauthDomains: [
                            ...f.nodelocOauthDomains,
                            { domain: "", clientId: "", clientSecret: "" },
                          ],
                        }))
                      }
                    >
                      <Plus className="mr-1 h-3 w-3" />
                      {t("admin.githubOauthDomainAdd")}
                    </Button>
                  </div>
                  {form.nodelocOauthDomains.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">
                      {t("admin.nodelocOauthDomainsEmpty")}
                    </p>
                  ) : (
                    form.nodelocOauthDomains.map((entry, i) => (
                      <div key={i} className="space-y-1 rounded-md bg-muted/30 p-2">
                        <div className="flex gap-1.5">
                          <Input
                            className="h-8 text-xs"
                            placeholder={t("admin.githubOauthDomainPlaceholder")}
                            value={entry.domain}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                nodelocOauthDomains: f.nodelocOauthDomains.map((x, j) =>
                                  j === i ? { ...x, domain: e.target.value } : x,
                                ),
                              }))
                            }
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-8 w-8 shrink-0"
                            aria-label={t("admin.githubOauthDomainRemove")}
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                nodelocOauthDomains: f.nodelocOauthDomains.filter((_, j) => j !== i),
                              }))
                            }
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                        <Input
                          className="h-8 text-xs"
                          placeholder={t("admin.nodelocOauthClientId")}
                          value={entry.clientId}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              nodelocOauthDomains: f.nodelocOauthDomains.map((x, j) =>
                                j === i ? { ...x, clientId: e.target.value } : x,
                              ),
                            }))
                          }
                        />
                        <Input
                          className="h-8 text-xs"
                          type="password"
                          placeholder={t("admin.nodelocOauthClientSecret")}
                          value={entry.clientSecret}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              nodelocOauthDomains: f.nodelocOauthDomains.map((x, j) =>
                                j === i ? { ...x, clientSecret: e.target.value } : x,
                              ),
                            }))
                          }
                        />
                      </div>
                    ))
                  )}
                  <p className="text-[11px] text-muted-foreground">
                    {t("admin.nodelocOauthCurrentHost")} {currentHost || "—"}
                  </p>
                </div>

                {nodelocOauthFromEnv ? (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    {t("admin.nodelocOauthFromEnv")}
                  </p>
                ) : null}
              </div>

              {/* NodeLoc 能量赞助：应用详情里的四样凭据，全部可在后台填 */}
              <div className="space-y-2 rounded-lg border border-dashed p-3">
                <Label className="flex items-center gap-2">
                  <Zap className="h-4 w-4" />
                  {t("admin.nodelocEnergy")}
                </Label>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {t("admin.nodelocPayIntro")}
                </p>

                {/* ① 商户号 + ② 密钥：当前默认走的易支付协议 */}
                <div className="space-y-1.5">
                  <Label htmlFor="ss-nl-pid" className="text-xs">
                    {t("admin.nodelocPayPid")}
                  </Label>
                  <Input
                    id="ss-nl-pid"
                    placeholder={t("admin.nodelocPayPidPlaceholder")}
                    value={form.nodelocPayPid}
                    onChange={(e) => setForm((f) => ({ ...f, nodelocPayPid: e.target.value }))}
                    autoComplete="off"
                  />
                  <Input
                    id="ss-nl-key"
                    type="password"
                    placeholder={
                      nodelocPayKeyMask
                        ? t("admin.nodelocPayKeySaved", { mask: nodelocPayKeyMask })
                        : t("admin.nodelocPayKeyPlaceholder")
                    }
                    value={form.nodelocPayKey}
                    onChange={(e) => setForm((f) => ({ ...f, nodelocPayKey: e.target.value }))}
                    autoComplete="off"
                  />
                </div>

                {/* ③ 应用编号 + ④ 原生令牌：填着备用，切到「原生」才用 */}
                <div className="space-y-1.5">
                  <Label htmlFor="ss-nl-app" className="text-xs">
                    {t("admin.nodelocPayAppId")}
                  </Label>
                  <Input
                    id="ss-nl-app"
                    placeholder={t("admin.nodelocPayAppIdPlaceholder")}
                    value={form.nodelocPayAppId}
                    onChange={(e) => setForm((f) => ({ ...f, nodelocPayAppId: e.target.value }))}
                    autoComplete="off"
                  />
                  <Input
                    id="ss-nl-token"
                    type="password"
                    placeholder={
                      nodelocPayTokenMask
                        ? t("admin.nodelocPayTokenSaved", { mask: nodelocPayTokenMask })
                        : t("admin.nodelocPayTokenPlaceholder")
                    }
                    value={form.nodelocPayToken}
                    onChange={(e) => setForm((f) => ({ ...f, nodelocPayToken: e.target.value }))}
                    autoComplete="off"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {t("admin.nodelocPayTokenHint")}
                  </p>
                </div>

                {/* 协议 / 下单端点 / 汇率 */}
                <div className="grid gap-2 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor="ss-nl-proto" className="text-xs">
                      {t("admin.nodelocPayProtocol")}
                    </Label>
                    <select
                      id="ss-nl-proto"
                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                      value={form.nodelocPayProtocol}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          nodelocPayProtocol: e.target.value as "epay" | "native" | "auto",
                        }))
                      }
                    >
                      <option value="epay">{t("admin.nodelocPayProtocolEpay")}</option>
                      <option value="native">{t("admin.nodelocPayProtocolNative")}</option>
                      <option value="auto">{t("admin.nodelocPayProtocolAuto")}</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ss-nl-ep" className="text-xs">
                      {t("admin.nodelocPayEndpoint")}
                    </Label>
                    <select
                      id="ss-nl-ep"
                      className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm"
                      value={form.nodelocPayEpayEndpoint}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          nodelocPayEpayEndpoint: e.target.value as "submit" | "create" | "mapi",
                        }))
                      }
                    >
                      <option value="submit">submit.php</option>
                      <option value="create">pay/create</option>
                      <option value="mapi">mapi.php</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ss-nl-rate" className="text-xs">
                      {t("admin.nodelocEnergyPerMoney")}
                    </Label>
                    <Input
                      id="ss-nl-rate"
                      type="number"
                      min={1}
                      max={1000000}
                      value={form.nodelocEnergyPerMoney}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          nodelocEnergyPerMoney: Number(e.target.value) || 100,
                        }))
                      }
                    />
                  </div>
                </div>

                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {t("admin.nodelocPayCallback")}{" "}
                  <code className="rounded bg-muted/50 px-1 py-0.5">/api/sponsor/energy/callback</code>
                  {" · "}
                  <code className="rounded bg-muted/50 px-1 py-0.5">/api/sponsor/energy/notify</code>
                </p>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  {t("admin.nodelocPayHint", { amount: 50, money: (50 / (form.nodelocEnergyPerMoney || 100)).toFixed(2) })}
                </p>
                {nodelocPayFromEnv ? (
                  <p className="text-[11px] text-amber-600 dark:text-amber-400">
                    {t("admin.nodelocPayFromEnv")}
                  </p>
                ) : null}
              </div>

              {/* 多域名部署：每个域名一套 OAuth App */}
              <div className="space-y-2 rounded-lg border border-dashed p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Label className="flex items-center gap-2">
                    <Github className="h-4 w-4" />
                    {t("admin.githubOauthDomains")}
                  </Label>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setForm((f) => ({
                        ...f,
                        githubOauthDomains: [
                          ...f.githubOauthDomains,
                          { domain: "", clientId: "", clientSecret: "" },
                        ],
                      }))
                    }
                  >
                    <Plus className="mr-1 h-3.5 w-3.5" />
                    {t("admin.githubOauthDomainAdd")}
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  {t("admin.githubOauthDomainsHint")}
                </p>

                {currentHost ? (
                  <p className="text-[11px] text-muted-foreground">
                    {t("admin.githubOauthCurrentHost")}{" "}
                    <code className="rounded bg-muted/50 px-1 py-0.5">{currentHost}</code>
                    {" · "}
                    {hostHit ? (
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {t("admin.githubOauthHostMatched")}
                      </span>
                    ) : (
                      <span className="text-amber-600 dark:text-amber-400">
                        {t("admin.githubOauthHostFallback")}
                      </span>
                    )}
                  </p>
                ) : null}

                {form.githubOauthDomains.length === 0 ? (
                  <p className="text-[11px] text-muted-foreground">
                    {t("admin.githubOauthDomainsEmpty")}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {form.githubOauthDomains.map((entry, i) => (
                      <div key={i} className="space-y-1.5 rounded-md bg-muted/30 p-2">
                        <div className="flex items-center gap-2">
                          <Input
                            className="flex-1"
                            placeholder={t("admin.githubOauthDomainPlaceholder")}
                            value={entry.domain}
                            onChange={(e) =>
                              setForm((f) => ({
                                ...f,
                                githubOauthDomains: f.githubOauthDomains.map((x, j) =>
                                  j === i ? { ...x, domain: e.target.value } : x,
                                ),
                              }))
                            }
                            autoComplete="off"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={t("admin.githubOauthDomainRemove")}
                            onClick={() =>
                              setForm((f) => ({
                                ...f,
                                githubOauthDomains: f.githubOauthDomains.filter((_, j) => j !== i),
                              }))
                            }
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        <Input
                          placeholder={t("admin.githubClientIdPlaceholder")}
                          value={entry.clientId}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              githubOauthDomains: f.githubOauthDomains.map((x, j) =>
                                j === i ? { ...x, clientId: e.target.value } : x,
                              ),
                            }))
                          }
                          autoComplete="off"
                        />
                        <Input
                          type="password"
                          placeholder={t("admin.githubClientSecretPlaceholder")}
                          value={entry.clientSecret}
                          onChange={(e) =>
                            setForm((f) => ({
                              ...f,
                              githubOauthDomains: f.githubOauthDomains.map((x, j) =>
                                j === i ? { ...x, clientSecret: e.target.value } : x,
                              ),
                            }))
                          }
                          autoComplete="off"
                        />
                        {normDomain(entry.domain) ? (
                          <p className="text-[11px] text-muted-foreground">
                            {t("admin.githubOauthCallback")}{" "}
                            <code className="rounded bg-muted/50 px-1 py-0.5">
                              https://{normDomain(entry.domain)}/api/auth/oauth/github/callback
                            </code>
                          </p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* 站点预设 API Key：填了以后所有用户都能直接用这些服务商的模型 */}
              <div className="space-y-1.5">
                <Label className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4" />
                  {t("admin.presetKeys")}
                </Label>
                <p className="text-[11px] text-muted-foreground">{t("admin.presetKeysHint")}</p>
                {(Object.keys(PROVIDERS) as string[]).map((pid) => (
                  <div key={pid} className="space-y-1">
                    <Label
                      htmlFor={`ss-pk-${pid}`}
                      className="text-[11px] text-muted-foreground"
                    >
                      {PROVIDERS[pid as keyof typeof PROVIDERS]?.label ?? pid}
                    </Label>
                    <Input
                      id={`ss-pk-${pid}`}
                      type="password"
                      placeholder={presetFromEnv.includes(pid) ? t("admin.presetFromEnv") : "sk-…"}
                      value={form.presetKeys[pid] ?? ""}
                      onChange={(e) =>
                        setForm((f) => ({
                          ...f,
                          presetKeys: { ...f.presetKeys, [pid]: e.target.value },
                        }))
                      }
                      autoComplete="off"
                    />
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="ss-footer-extra">{t("admin.footerExtra")}</Label>
                <Input
                  id="ss-footer-extra"
                  placeholder={t("admin.footerExtraPlaceholder")}
                  value={form.footerExtra}
                  onChange={(e) => setForm((f) => ({ ...f, footerExtra: e.target.value }))}
                  autoComplete="off"
                />
              </div>
            </div>

            <Button onClick={() => void save()} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              {t("admin.saveConfig")}
            </Button>
          </>
        )}
      </CardContent>
    </Card>
  );
}

interface MailStatus {
  enabled: boolean;
  from?: string;
  missing?: string[];
  keyPreview?: string;
}

/* ------------------------- 月度奖励 ------------------------- */

type PendingEntry = {
  period: string;
  candidate: { subject: string; count: number; label?: string; isAdmin?: boolean } | null;
  reward: { period: string; label: string; domain: string; transferCode: string } | null;
};

/**
 * 月度榜首发奖。
 *
 * ⚠️ 为什么「已发过」和「待发奖」要同时显示：
 * 只看待发奖的话，上月漏发了管理员根本发现不了 —— 这个面板是唯一的提醒入口，
 * 所以已发的也列出来，让管理员一眼看到哪些月发了、哪些没发。
 */
function RewardCard() {
  const { t } = useI18n();
  const [list, setList] = React.useState<PendingEntry[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [openFor, setOpenFor] = React.useState("");
  const [code, setCode] = React.useState("");
  const [domain, setDomain] = React.useState("");
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/reward", { signal: timeoutSignal(10_000) });
      const data = (await res.json().catch(() => ({}))) as { list?: PendingEntry[] };
      setList(Array.isArray(data.list) ? data.list : []);
    } catch {
      setList([]);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function submit(period: string) {
    if (!code.trim()) {
      toast.error(t("admin.rewardNeedCode"));
      return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/admin/reward", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ period, transferCode: code, domain }),
        signal: timeoutSignal(15_000),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string; label?: string };
      if (!res.ok) {
        toast.error(data.error ?? t("admin.rewardFailed"));
        return;
      }
      toast.success(t("admin.rewardSent"));
      setOpenFor("");
      setCode("");
      setDomain("");
      void load();
    } catch {
      toast.error(t("auth.networkError"));
    } finally {
      setSaving(false);
    }
  }

  const pending = list.filter((x) => x.candidate && !x.reward).length;

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2">
            <Gift className="h-4 w-4" />
            {t("admin.rewardTitle")}
            {pending > 0 ? <Badge variant="destructive">{pending}</Badge> : null}
          </CardTitle>
          <CardDescription>{t("admin.rewardDesc")}</CardDescription>
        </div>
        <Button variant="ghost" size="icon" onClick={() => void load()} title={t("admin.refresh")}>
          <RefreshCw className="h-4 w-4" />
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t("common.loading")}
          </p>
        ) : null}

        {!loading && !list.length ? (
          <p className="text-sm text-muted-foreground">{t("admin.rewardNone")}</p>
        ) : null}

        {list.map((entry) => {
          const done = Boolean(entry.reward);
          const who = entry.reward?.label ?? entry.candidate?.label ?? entry.candidate?.subject ?? "";
          return (
            <div
              key={entry.period}
              className="rounded-xl border border-border/70 bg-muted/20 px-3 py-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0 space-y-0.5">
                  <p className="text-sm font-medium">
                    {entry.period}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">
                      {done ? t("admin.rewardDone") : t("admin.rewardPending")}
                    </span>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {who
                      ? `${who} · ${entry.reward ? "" : (entry.candidate?.count ?? 0)} ${t("leaderboard.rewardCount")}`
                      : t("admin.rewardNoCandidate")}
                  </p>
                </div>
                {!done && entry.candidate ? (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setOpenFor(openFor === entry.period ? "" : entry.period)}
                  >
                    {t("admin.rewardFill")}
                  </Button>
                ) : null}
              </div>

              {openFor === entry.period && !done ? (
                <div className="mt-3 space-y-2">
                  <div className="space-y-1">
                    <Label>{t("admin.rewardCode")}</Label>
                    <Input
                      value={code}
                      onChange={(e) => setCode(e.target.value)}
                      placeholder={t("admin.rewardCodeHint")}
                      autoComplete="off"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label>{t("admin.rewardDomain")}</Label>
                    <Input
                      value={domain}
                      onChange={(e) => setDomain(e.target.value)}
                      placeholder={t("admin.rewardDomainHint")}
                      autoComplete="off"
                    />
                  </div>
                  <Button onClick={() => void submit(entry.period)} disabled={saving}>
                    {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Gift className="h-4 w-4" />}
                    {t("admin.rewardSend")}
                  </Button>
                </div>
              ) : null}
            </div>
          );
        })}

        <p className="text-[11px] text-muted-foreground">{t("admin.rewardRule")}</p>
      </CardContent>
    </Card>
  );
}

/**
 * 邮箱验证状态卡片。
 *
 * 存在的理由：Resend 配没配上，以前完全没有可观测性 ——
 * 用户以为开了邮箱验证，其实 isEmailConfigured() 一直是 false，
 * 注册静默跳过验证，谁也不知道。这里把「读到了什么」直接摊开。
 */
function MailCard() {
  const { t } = useI18n();
  const [status, setStatus] = React.useState<MailStatus | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [to, setTo] = React.useState("");
  const [sending, setSending] = React.useState(false);
  const [result, setResult] = React.useState<{ ok: boolean; msg: string } | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/mail-test", { signal: timeoutSignal(10_000) });
      const data = (await res.json().catch(() => ({}))) as MailStatus & { error?: string };
      if (!res.ok) {
        setStatus(null);
        setResult({ ok: false, msg: data.error ?? t("admin.readFailedHttp", { code: res.status }) });
        return;
      }
      setStatus({ enabled: !!data.enabled, from: data.from, missing: data.missing, keyPreview: data.keyPreview });
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      setStatus(null);
      setResult({
        ok: false,
        msg: name === "TimeoutError" || name === "AbortError" ? t("admin.readTimeout") : t("admin.readFailed"),
      });
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function send() {
    setSending(true);
    setResult(null);
    try {
      const res = await fetch("/api/admin/mail-test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ to }),
        signal: timeoutSignal(20_000),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        detail?: string;
        hint?: string;
      };
      if (res.ok && data.ok) {
        setResult({ ok: true, msg: t("admin.mailTestOk") });
      } else {
        setResult({
          ok: false,
          msg: [data.hint, data.error, data.detail].filter(Boolean).join(" ｜ ") || t("admin.mailTestFailed"),
        });
      }
    } catch (err) {
      const name = err instanceof Error ? err.name : "";
      setResult({
        ok: false,
        msg: name === "TimeoutError" || name === "AbortError" ? t("admin.readTimeout") : t("admin.readFailed"),
      });
    } finally {
      setSending(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-3 space-y-0">
        <div className="space-y-1.5">
          <CardTitle className="flex items-center gap-2">
            <Mail className="h-4 w-4" />
            {t("admin.mailTitle")}
          </CardTitle>
          <CardDescription>{t("admin.mailDesc")}</CardDescription>
        </div>
        <Button variant="ghost" size="icon" onClick={() => void load()} title={t("admin.refresh")}>
          <RefreshCw className="h-4 w-4" />
        </Button>
      </CardHeader>
      <CardContent className="space-y-4">
        {loading ? (
          <div className="h-16 w-full animate-pulse rounded-md bg-muted" aria-busy />
        ) : (
          <>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <Badge variant={status?.enabled ? "secondary" : "outline"}>
                {status?.enabled ? t("admin.mailEnabled") : t("admin.mailDisabled")}
              </Badge>
              {status?.from ? (
                <span className="text-muted-foreground">
                  {t("admin.mailFrom")}: {status.from}
                </span>
              ) : null}
              {status?.keyPreview ? (
                <span className="text-muted-foreground">key: {status.keyPreview}</span>
              ) : null}
            </div>

            {status && !status.enabled && status.missing?.length ? (
              <div className="space-y-2 rounded-xl border border-amber-500/30 bg-amber-500/5 px-3 py-2.5 text-sm">
                <p className="flex items-start gap-2 text-amber-700 dark:text-amber-400">
                  <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  {t("admin.mailMissing")}: <code>{status.missing.join(", ")}</code>
                </p>
                <p className="text-[11px] text-muted-foreground">{t("admin.mailMissingHint")}</p>
              </div>
            ) : null}

            {status?.enabled ? (
              <p className="rounded-xl border border-border/70 bg-muted/30 px-3 py-2.5 text-[11px] text-muted-foreground">
                {t("admin.mailDomainHint")}
              </p>
            ) : null}

            <div className="space-y-1.5">
              <Label>{t("admin.mailTestTitle")}</Label>
              <p className="text-[11px] text-muted-foreground">{t("admin.mailTestDesc")}</p>
              <div className="flex gap-2">
                <Input
                  placeholder="you@example.com"
                  value={to}
                  onChange={(e) => setTo(e.target.value)}
                  autoComplete="off"
                  inputMode="email"
                />
                <Button
                  variant="secondary"
                  onClick={() => void send()}
                  disabled={sending || !to.trim()}
                  className="shrink-0"
                >
                  {sending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : null}
                  {t("admin.mailTestSend")}
                </Button>
              </div>
            </div>

            {result ? (
              <p
                className={`flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm ${
                  result.ok
                    ? "border border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-400"
                    : "border border-destructive/30 bg-destructive/5 text-destructive"
                }`}
              >
                <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
                {result.msg}
              </p>
            ) : null}
          </>
        )}
      </CardContent>
    </Card>
  );
}
