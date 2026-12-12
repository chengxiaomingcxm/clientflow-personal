"use client";

import { KeyRound, Mail, RefreshCw, Settings2, UserCheck, X } from "lucide-react";
import { useEffect } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { OutreachProfile } from "@/lib/outreach/queries";
import { cn } from "@/lib/utils";

export type SettingsDrawerTab = "profile" | "imap" | "ai";

const IMAP_PRESETS = [
  { labelZh: "QQ / Foxmail 个人", labelEn: "QQ / Foxmail", host: "imap.qq.com", port: 993 },
  { labelZh: "腾讯企业邮", labelEn: "Tencent Exmail", host: "imap.exmail.qq.com", port: 993 },
  { labelZh: "网易 163", labelEn: "163 Mail", host: "imap.163.com", port: 993 },
  { labelZh: "Gmail", labelEn: "Gmail", host: "imap.gmail.com", port: 993 },
  { labelZh: "iCloud", labelEn: "iCloud", host: "imap.mail.me.com", port: 993 },
] as const;

export function OutreachSettingsDrawer({
  open,
  activeTab,
  onTabChange,
  onClose,
  isZh,
  profile,
  onProfileChange,
  isSavingProfile,
  onSaveProfile,
  serverImapConfigured,
  isSyncingImap,
  imapHost,
  imapPort,
  imapUser,
  imapPass,
  imapSentMailbox,
  onImapHostChange,
  onImapPortChange,
  onImapUserChange,
  onImapPassChange,
  onImapSentMailboxChange,
  onSyncImap,
  serverAiConfigured,
  aiApiKey,
  aiBaseUrl,
  aiModel,
  onAiApiKeyChange,
  onAiBaseUrlChange,
  onAiModelChange,
}: {
  open: boolean;
  activeTab: SettingsDrawerTab;
  onTabChange: (tab: SettingsDrawerTab) => void;
  onClose: () => void;
  isZh: boolean;
  profile: OutreachProfile;
  onProfileChange: (next: OutreachProfile) => void;
  isSavingProfile: boolean;
  onSaveProfile: (e: React.FormEvent) => Promise<void>;
  serverImapConfigured: boolean;
  isSyncingImap: boolean;
  imapHost: string;
  imapPort: number;
  imapUser: string;
  imapPass: string;
  imapSentMailbox: string;
  onImapHostChange: (value: string) => void;
  onImapPortChange: (value: number) => void;
  onImapUserChange: (value: string) => void;
  onImapPassChange: (value: string) => void;
  onImapSentMailboxChange: (value: string) => void;
  onSyncImap: () => Promise<void>;
  serverAiConfigured: boolean;
  aiApiKey: string;
  aiBaseUrl: string;
  aiModel: string;
  onAiApiKeyChange: (value: string) => void;
  onAiBaseUrlChange: (value: string) => void;
  onAiModelChange: (value: string) => void;
}) {
  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        onClose();
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true">
      <div
        className="fixed inset-0 bg-background/70 backdrop-blur-xs"
        aria-hidden="true"
        onClick={onClose}
      />

      <div className="relative z-10 flex h-full w-full max-w-xl flex-col border-l bg-background shadow-2xl">
        <div className="flex items-center justify-between border-b px-5 py-4">
          <div className="flex items-center gap-2">
            <Settings2 className="size-4 text-muted-foreground" aria-hidden="true" />
            <h2 className="text-base font-semibold">
              {isZh ? "外联工作台设置" : "Outreach Workbench Settings"}
            </h2>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onClose}
            aria-label={isZh ? "关闭设置抽屉" : "Close settings drawer"}
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>

        <div className="flex flex-wrap gap-1.5 border-b bg-muted/20 px-5 py-3">
          {(
            [
              {
                id: "profile",
                icon: UserCheck,
                zh: "开发者画像",
                en: "Developer Profile",
              },
              {
                id: "imap",
                icon: Mail,
                zh: "IMAP 邮箱同步",
                en: "IMAP Sync",
              },
              {
                id: "ai",
                icon: KeyRound,
                zh: "AI 模型 (BYOK)",
                en: "AI Key (BYOK)",
              },
            ] as const
          ).map((item) => {
            const Icon = item.icon;
            return (
              <Button
                key={item.id}
                type="button"
                size="sm"
                variant={activeTab === item.id ? "default" : "outline"}
                onClick={() => onTabChange(item.id)}
                className="gap-1.5"
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {isZh ? item.zh : item.en}
              </Button>
            );
          })}
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {activeTab === "profile" ? (
            <form onSubmit={(e) => void onSaveProfile(e)} className="space-y-4">
              <p className="text-xs text-muted-foreground">
                {isZh
                  ? "配置一次即可：AI 会根据你的署名、技术栈与沟通偏好评估机构适配度，并自动生成定制开发信与跟进草稿。"
                  : "Configured once: AI uses your sender profile, stack, and async preferences to score leads and write tailored emails."}
              </p>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-name">{isZh ? "发件人署名" : "Sender name"}</Label>
                  <Input
                    id="prof-name"
                    placeholder="Alex / Xiaoming"
                    value={profile.senderName}
                    onChange={(e) => onProfileChange({ ...profile, senderName: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-portfolio">
                    {isZh ? "个人主页 / 作品集 URL" : "Portfolio URL"}
                  </Label>
                  <Input
                    id="prof-portfolio"
                    type="url"
                    placeholder="https://chengxiaoming.dev"
                    value={profile.portfolioUrl}
                    onChange={(e) => onProfileChange({ ...profile, portfolioUrl: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-headline">{isZh ? "个人定位标题" : "Headline"}</Label>
                  <Input
                    id="prof-headline"
                    value={profile.headline}
                    onChange={(e) => onProfileChange({ ...profile, headline: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-lang">
                    {isZh ? "开发信默认语言" : "Default email language"}
                  </Label>
                  <select
                    id="prof-lang"
                    value={profile.emailLanguage}
                    onChange={(e) =>
                      onProfileChange({
                        ...profile,
                        emailLanguage: e.target.value as "en" | "zh",
                      })
                    }
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
                  >
                    <option value="en">
                      {isZh
                        ? "英文（适合海外目标机构）"
                        : "English (recommended for overseas leads)"}
                    </option>
                    <option value="zh">{isZh ? "简体中文" : "Simplified Chinese"}</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-skills">{isZh ? "核心技术栈" : "Core tech stack"}</Label>
                <Input
                  id="prof-skills"
                  value={profile.skills}
                  onChange={(e) => onProfileChange({ ...profile, skills: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-criteria">
                  {isZh ? "理想客户筛选标准与沟通偏好" : "Ideal client criteria & preferences"}
                </Label>
                <Textarea
                  id="prof-criteria"
                  rows={3}
                  value={profile.idealClientCriteria}
                  onChange={(e) =>
                    onProfileChange({ ...profile, idealClientCriteria: e.target.value })
                  }
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-sig">
                  {isZh
                    ? "附加签名（可选，Foxmail 已有默认签名可留空）"
                    : "Email signature (optional)"}
                </Label>
                <Textarea
                  id="prof-sig"
                  rows={2}
                  placeholder={"Best,\nXiaoming\nhttps://chengxiaoming.dev"}
                  value={profile.emailSignature}
                  onChange={(e) => onProfileChange({ ...profile, emailSignature: e.target.value })}
                />
              </div>

              <Button type="submit" size="sm" disabled={isSavingProfile}>
                {isSavingProfile
                  ? isZh
                    ? "保存中…"
                    : "Saving…"
                  : isZh
                    ? "保存画像设置"
                    : "Save profile"}
              </Button>
            </form>
          ) : null}

          {activeTab === "imap" ? (
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground">
                {serverImapConfigured
                  ? isZh
                    ? "服务端已配置 OUTREACH_IMAP_* 环境变量，可直接点下方按钮同步「已发送」防重记录并自动识别收件箱回复/退信；若需临时切换其他邮箱，可在下方覆盖（仅存页面内存）。"
                    : "Server OUTREACH_IMAP_* env vars are active. Leave fields blank or fill below to override for this session."
                  : isZh
                    ? "仅以 IMAP EXAMINE 只读模式扫描收件人、主题与退信/回复信号（绝不读取正文）。QQ/Foxmail/163 请填写「IMAP 授权码」而非登录密码。"
                    : "Uses strict read-only EXAMINE mode (metadata only, never reads body). Enter your IMAP app password in session memory."}
              </p>

              <div className="flex flex-wrap gap-1.5">
                {IMAP_PRESETS.map((preset) => (
                  <Button
                    key={preset.host}
                    type="button"
                    size="sm"
                    variant={imapHost === preset.host ? "default" : "outline"}
                    onClick={() => {
                      onImapHostChange(preset.host);
                      onImapPortChange(preset.port);
                    }}
                  >
                    {isZh ? preset.labelZh : preset.labelEn}
                  </Button>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-5">
                <div className="space-y-1 sm:col-span-3">
                  <Label htmlFor="imap-host">{isZh ? "IMAP 服务器" : "IMAP Host"}</Label>
                  <Input
                    id="imap-host"
                    value={imapHost}
                    onChange={(e) => onImapHostChange(e.target.value)}
                    placeholder="imap.qq.com"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="imap-port">{isZh ? "端口" : "Port"}</Label>
                  <Input
                    id="imap-port"
                    type="number"
                    value={imapPort}
                    onChange={(e) => onImapPortChange(Number(e.target.value) === 143 ? 143 : 993)}
                  />
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor="imap-user">{isZh ? "邮箱账号" : "Email Address"}</Label>
                <Input
                  id="imap-user"
                  type="email"
                  value={imapUser}
                  onChange={(e) => onImapUserChange(e.target.value)}
                  placeholder="contact@chengxiaoming.dev"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="imap-pass">
                  {isZh ? "IMAP 授权码 / 应用密码（仅内存）" : "IMAP Auth Code / App Password"}
                </Label>
                <Input
                  id="imap-pass"
                  type="password"
                  autoComplete="off"
                  value={imapPass}
                  onChange={(e) => onImapPassChange(e.target.value)}
                  placeholder="••••••••"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="imap-sent-box">
                  {isZh ? "已发送文件夹名（可选，留空自动探测）" : "Sent Folder (optional)"}
                </Label>
                <Input
                  id="imap-sent-box"
                  value={imapSentMailbox}
                  onChange={(e) => onImapSentMailboxChange(e.target.value)}
                  placeholder={isZh ? "留空自动探测 \\Sent" : "Auto-detect \\Sent"}
                />
              </div>

              <Button
                type="button"
                size="sm"
                disabled={isSyncingImap}
                onClick={() => void onSyncImap()}
                className="gap-1.5"
              >
                <RefreshCw
                  className={cn("size-3.5", isSyncingImap && "animate-spin")}
                  aria-hidden="true"
                />
                {isSyncingImap
                  ? isZh
                    ? "正在只读扫描…"
                    : "Scanning Sent & Inbox…"
                  : isZh
                    ? "立即同步已发送与回复/退信"
                    : "Sync Sent & Replies/Bounces Now"}
              </Button>
            </div>
          ) : null}

          {activeTab === "ai" ? (
            <div className="space-y-4">
              <p className="text-xs text-muted-foreground">
                {serverAiConfigured
                  ? isZh
                    ? "服务端已配置个人正式版 AI 接口。若你想临时使用其他 OpenAI 兼容模型（仅存当前页面内存），可在下方填入覆盖。"
                    : "Server AI provider is active. Optionally override with a session-only OpenAI-compatible key below."
                  : isZh
                    ? "服务端暂未配置 AI_API_KEY，当前将回退到本地启发式评估器。可在此临时填入 API Key（仅存页面内存）。"
                    : "No server AI_API_KEY configured — using heuristic evaluator unless you enter a temporary key below."}
              </p>

              <div className="space-y-1.5">
                <Label htmlFor="outreach-ai-key">
                  {isZh ? "AI API Key（仅内存）" : "AI API Key (session only)"}
                </Label>
                <Input
                  id="outreach-ai-key"
                  type="password"
                  placeholder="sk-..."
                  value={aiApiKey}
                  onChange={(e) => onAiApiKeyChange(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="outreach-ai-url">Base URL (HTTPS)</Label>
                <Input
                  id="outreach-ai-url"
                  value={aiBaseUrl}
                  onChange={(e) => onAiBaseUrlChange(e.target.value)}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="outreach-ai-model">{isZh ? "模型名称" : "Model"}</Label>
                <Input
                  id="outreach-ai-model"
                  value={aiModel}
                  onChange={(e) => onAiModelChange(e.target.value)}
                />
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
