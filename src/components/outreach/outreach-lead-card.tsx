"use client";

import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FileDown,
  Mail,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";

import { useLocale } from "@/components/i18n/locale-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  findLocalSentRecordMatches,
  type DuplicateMatch,
  type DuplicateMatchSource,
  type OutreachSentRecord,
} from "@/lib/outreach/duplicate-guard";
import { buildFoxmailMailto, buildOutreachEmlDraft } from "@/lib/outreach/mailto";
import type { OutreachLead } from "@/lib/outreach/queries";
import { getSendTimeRecommendation, type SendWindowStatus } from "@/lib/outreach/timezone";
import { cn } from "@/lib/utils";
import type { OutreachFitVerdict, OutreachLeadStatus } from "@/types/database";

export type DuplicateCheckResult = {
  ok: boolean;
  hasDuplicates: boolean;
  hasExactEmailMatch: boolean;
  hasDomainMatch: boolean;
  imapConfigured: boolean;
  imapChecked: boolean;
  imapError: string | null;
  matches: DuplicateMatch[];
  error?: string;
};

const STATUS_BADGE_STYLES: Record<OutreachLeadStatus, string> = {
  new: "border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300",
  evaluated:
    "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200",
  sent: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200",
  replied:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  converted:
    "border-purple-200 bg-purple-50 text-purple-800 dark:border-purple-900 dark:bg-purple-950 dark:text-purple-200",
  skipped: "border-muted bg-muted/40 text-muted-foreground",
};

const VERDICT_STYLES: Record<OutreachFitVerdict, string> = {
  strong_fit:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  possible_fit:
    "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200",
  skip: "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200",
};

const SEND_WINDOW_BADGE_STYLES: Record<SendWindowStatus, string> = {
  optimal:
    "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200",
  good: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200",
  wait: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200",
};

export function OutreachLeadCard({
  lead,
  sentRecords,
  nowMs,
  userTimeZone,
  isEvaluating,
  onEvaluate,
  onPatch,
  onConvert,
  onDelete,
  onCheckDuplicate,
  onRecordFoxmailLaunch,
  onNotice,
}: {
  lead: OutreachLead;
  sentRecords: OutreachSentRecord[];
  nowMs: number | null;
  userTimeZone: string | null;
  isEvaluating: boolean;
  onEvaluate: (leadId: string) => Promise<void>;
  onPatch: (
    leadId: string,
    patch: {
      contactName?: string;
      contactEmail?: string;
      emailSubject?: string;
      emailBody?: string;
      location?: string;
      status?: OutreachLeadStatus;
      notes?: string;
    },
  ) => Promise<void>;
  onConvert: (leadId: string) => Promise<void>;
  onDelete: (leadId: string) => Promise<void>;
  onCheckDuplicate: (params: {
    leadId: string;
    recipientEmail: string;
    normalizedDomain: string;
  }) => Promise<DuplicateCheckResult>;
  onRecordFoxmailLaunch: (params: {
    recipientEmail: string;
    normalizedDomain: string;
    subject: string;
  }) => Promise<void>;
  onNotice: (text: string) => void;
}) {
  const { locale } = useLocale();
  const isZh = locale === "zh";

  const [expanded, setExpanded] = useState(
    lead.fitVerdict === "strong_fit" || lead.status === "evaluated",
  );
  const [contactEmail, setContactEmail] = useState(lead.contactEmail ?? "");
  const [emailSubject, setEmailSubject] = useState(lead.emailSubject ?? "");
  const [emailBody, setEmailBody] = useState(lead.emailBody ?? "");
  const [locationInput, setLocationInput] = useState(lead.location ?? "");
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isCheckingDuplicate, setIsCheckingDuplicate] = useState(false);
  const [pendingLaunchMode, setPendingLaunchMode] = useState<"mailto" | "eml">("mailto");
  const [duplicateCheckAlert, setDuplicateCheckAlert] = useState<DuplicateCheckResult | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedSchedule, setCopiedSchedule] = useState(false);

  // 当服务端 AI 评估回写新内容时同步到本地编辑态
  const [syncedUpdatedAt, setSyncedUpdatedAt] = useState(lead.updatedAt);
  if (lead.updatedAt !== syncedUpdatedAt) {
    setSyncedUpdatedAt(lead.updatedAt);
    setContactEmail(lead.contactEmail ?? "");
    setEmailSubject(lead.emailSubject ?? "");
    setEmailBody(lead.emailBody ?? "");
    setLocationInput(lead.location ?? "");
    setDuplicateCheckAlert(null);
    if (lead.status === "evaluated" && lead.fitVerdict === "strong_fit") {
      setExpanded(true);
    }
  }

  const localDuplicateMatches = useMemo(
    () =>
      findLocalSentRecordMatches(sentRecords, {
        recipientEmail: contactEmail,
        normalizedDomain: lead.normalizedDomain,
      }),
    [sentRecords, contactEmail, lead.normalizedDomain],
  );
  const hasLocalExactMatch = localDuplicateMatches.some((m) => m.matchType === "exact_email");
  const hasLocalImapSent = localDuplicateMatches.some((m) => m.source === "imap_synced");

  const sendTime =
    nowMs !== null && userTimeZone
      ? getSendTimeRecommendation({
          location: locationInput.trim() || lead.location,
          normalizedDomain: lead.normalizedDomain,
          websiteSummary: lead.websiteSummary,
          now: new Date(nowMs),
          userTimeZone,
          locale,
        })
      : null;

  const statusLabels: Record<OutreachLeadStatus, string> = isZh
    ? {
        new: "待评估",
        evaluated: "已评估",
        sent: "已发送",
        replied: "已回复",
        converted: "已转客户",
        skipped: "已跳过",
      }
    : {
        new: "New",
        evaluated: "Evaluated",
        sent: "Sent",
        replied: "Replied",
        converted: "Converted",
        skipped: "Skipped",
      };

  const verdictLabels: Record<OutreachFitVerdict, string> = isZh
    ? {
        strong_fit: "高匹配推荐",
        possible_fit: "可尝试",
        skip: "建议跳过",
      }
    : {
        strong_fit: "Strong fit",
        possible_fit: "Possible fit",
        skip: "Skip",
      };

  async function handleSaveDraft() {
    setIsSavingDraft(true);
    try {
      await onPatch(lead.id, {
        contactEmail: contactEmail.trim(),
        emailSubject: emailSubject.trim(),
        emailBody: emailBody.trim(),
        location: locationInput.trim(),
      });
    } finally {
      setIsSavingDraft(false);
    }
  }

  async function handleCopyScheduleAt(scheduleAt: string) {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(scheduleAt);
      setCopiedSchedule(true);
      setTimeout(() => setCopiedSchedule(false), 1800);
      onNotice(
        isZh
          ? `已复制建议定时发送时间：${scheduleAt}（可直接粘贴到 Foxmail 定时发送设置中）。`
          : `Copied Foxmail schedule time: ${scheduleAt}`,
      );
    }
  }

  const duplicateSourceLabels: Record<DuplicateMatchSource, string> = isZh
    ? {
        imap_live: "实时 IMAP 已发送",
        imap_synced: "IMAP 历史已发送",
        crm_lead: "站内已发送线索",
        foxmail_launch: "曾唤起 Foxmail",
      }
    : {
        imap_live: "Live IMAP Sent",
        imap_synced: "Synced IMAP Sent",
        crm_lead: "Sent CRM Lead",
        foxmail_launch: "Foxmail Opened",
      };

  async function proceedSendLaunch(mode: "mailto" | "eml") {
    setDuplicateCheckAlert(null);

    if (mode === "eml") {
      const eml = buildOutreachEmlDraft({
        to: contactEmail,
        subject: emailSubject,
        body: emailBody,
        domain: lead.normalizedDomain,
      });
      const blob = new Blob([eml.content], { type: "message/rfc822;charset=utf-8" });
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = blobUrl;
      link.download = eml.filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1500);

      onNotice(
        isZh
          ? `已生成完整排版草稿「${eml.filename}」：用 Foxmail 打开即可直接呈现分段换行与原样 & 符号。`
          : `Downloaded formatted draft "${eml.filename}" — open it in Foxmail to preserve line breaks and symbols.`,
      );
      void onRecordFoxmailLaunch({
        recipientEmail: contactEmail,
        normalizedDomain: lead.normalizedDomain,
        subject: emailSubject,
      });
      return;
    }

    const mailto = buildFoxmailMailto({
      to: contactEmail,
      subject: emailSubject,
      body: emailBody,
    });

    // 每次唤起 Foxmail 都同步将带完整换行与原样 `&` 的正文写入剪贴板，便于直接 Ctrl+A -> Ctrl+V 恢复排版
    if (mailto.fullBodyForClipboard && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(mailto.fullBodyForClipboard);
        onNotice(
          isZh
            ? mailto.exceedsMailtoLimit
              ? "邮件正文较长：已唤起 Foxmail，同时将完整正文自动复制到剪贴板（若窗口内被截断，在正文区按 Ctrl+A → Ctrl+V 粘贴即可）。"
              : "已唤起 Foxmail，同时已将带完整段落换行的正文自动复制到剪贴板（若 Foxmail 合并了换行，在正文区按 Ctrl+A → Ctrl+V 即可恢复完整排版）。"
            : mailto.exceedsMailtoLimit
              ? "Long email: opened Foxmail and copied the full body to your clipboard (press Ctrl+A then Ctrl+V if truncated)."
              : "Opened Foxmail and copied the formatted email body to your clipboard (press Ctrl+A then Ctrl+V to restore line breaks).",
        );
      } catch {
        // 忽略剪贴板权限拒绝
      }
    }

    window.location.href = mailto.href;
    void onRecordFoxmailLaunch({
      recipientEmail: contactEmail,
      normalizedDomain: lead.normalizedDomain,
      subject: emailSubject,
    });
  }

  async function handleLaunchFoxmail(mode: "mailto" | "eml") {
    setPendingLaunchMode(mode);
    setIsCheckingDuplicate(true);
    setDuplicateCheckAlert(null);

    try {
      const checkResult = await onCheckDuplicate({
        leadId: lead.id,
        recipientEmail: contactEmail,
        normalizedDomain: lead.normalizedDomain,
      });

      if (!checkResult.ok) {
        setDuplicateCheckAlert({
          ...checkResult,
          imapError:
            checkResult.error ??
            (isZh ? "发信前防重检查请求失败。" : "Duplicate check request failed."),
        });
        return;
      }

      if (checkResult.hasDuplicates || checkResult.imapError) {
        setDuplicateCheckAlert(checkResult);
        return;
      }

      await proceedSendLaunch(mode);
    } finally {
      setIsCheckingDuplicate(false);
    }
  }

  async function handleCopyEmail() {
    const text = [
      contactEmail ? `To: ${contactEmail}` : null,
      emailSubject ? `Subject: ${emailSubject}` : null,
      "",
      emailBody,
    ]
      .filter((line) => line !== null)
      .join("\n");

    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      setCopiedId(true);
      setTimeout(() => setCopiedId(false), 1800);
      onNotice(isZh ? "已复制收件人、主题与邮件正文。" : "Copied email draft to clipboard.");
    }
  }

  async function handleStatusAction(nextStatus: OutreachLeadStatus) {
    setIsUpdatingStatus(true);
    try {
      await onPatch(lead.id, { status: nextStatus });
    } finally {
      setIsUpdatingStatus(false);
    }
  }

  return (
    <Card size="sm" className={cn(lead.fitVerdict === "strong_fit" && "border-emerald-500/40")}>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">{lead.companyName}</CardTitle>
              <span
                className={cn(
                  "rounded-full border px-2 py-0.5 text-[11px] font-medium",
                  STATUS_BADGE_STYLES[lead.status],
                )}
              >
                {statusLabels[lead.status]}
              </span>
              {lead.fitScore !== null && lead.fitVerdict ? (
                <span
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums",
                    VERDICT_STYLES[lead.fitVerdict],
                  )}
                >
                  {lead.fitScore}/100 · {verdictLabels[lead.fitVerdict]}
                </span>
              ) : null}
              <span className="rounded border bg-muted/40 px-1.5 py-0.5 text-[10px] text-muted-foreground uppercase">
                {lead.source}
              </span>
              {localDuplicateMatches.length > 0 ? (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                    hasLocalExactMatch
                      ? "border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200"
                      : "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200",
                  )}
                >
                  <ShieldAlert className="size-3" aria-hidden="true" />
                  {hasLocalExactMatch
                    ? hasLocalImapSent
                      ? isZh
                        ? "IMAP 已发过"
                        : "Sent in IMAP"
                      : isZh
                        ? "曾唤起 Foxmail"
                        : "Foxmail opened"
                    : isZh
                      ? "同域名已联系"
                      : "Domain contacted"}
                </span>
              ) : null}
              {sendTime ? (
                <span
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium tabular-nums",
                    SEND_WINDOW_BADGE_STYLES[sendTime.status],
                  )}
                  title={sendTime.headline}
                >
                  <Clock className="size-3" aria-hidden="true" />
                  {sendTime.status === "optimal"
                    ? isZh
                      ? `对方 ${sendTime.recipientClockTime} · 建议立刻发送`
                      : `${sendTime.recipientClockTime} local · Send now`
                    : sendTime.status === "good"
                      ? isZh
                        ? `对方 ${sendTime.recipientClockTime} · 现在可发`
                        : `${sendTime.recipientClockTime} local · Good to send`
                      : isZh
                        ? `对方 ${sendTime.recipientClockTime} · 建议 ${sendTime.recommendedWindowUser}`
                        : `${sendTime.recipientClockTime} local · Best: ${sendTime.recommendedWindowUser}`}
                </span>
              ) : null}
            </div>

            <CardDescription className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
              <a
                href={lead.websiteUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 underline underline-offset-4 hover:text-foreground"
              >
                {lead.normalizedDomain}
                <ExternalLink className="size-3" aria-hidden="true" />
              </a>
              {lead.location ? <span>· {lead.location}</span> : null}
              {lead.teamSize ? <span>· {lead.teamSize}</span> : null}
              {lead.contactEmail ? (
                <span className="inline-flex items-center gap-1 font-medium text-foreground">
                  · <Mail className="size-3" aria-hidden="true" /> {lead.contactEmail}
                </span>
              ) : null}
              {lead.followUpAt && lead.status === "sent" ? (
                <span>
                  · {isZh ? "建议跟进：" : "Follow up:"} {lead.followUpAt}
                </span>
              ) : null}
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isEvaluating}
              onClick={() => void onEvaluate(lead.id)}
              className="gap-1.5"
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              {isEvaluating
                ? isZh
                  ? "评估中…"
                  : "Analyzing…"
                : lead.fitScore !== null
                  ? isZh
                    ? "重新评估"
                    : "Re-evaluate"
                  : isZh
                    ? "AI 评估与写信"
                    : "AI Analyze"}
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setExpanded((prev) => !prev)}
            >
              {expanded ? (isZh ? "收起" : "Collapse") : isZh ? "展开 / 发信" : "Open & Email"}
            </Button>
          </div>
        </div>
      </CardHeader>

      {expanded ? (
        <CardContent className="space-y-4 border-t pt-4">
          {lead.fitSummary ? (
            <div className="space-y-2 rounded-lg border bg-muted/20 p-3 text-xs">
              <p className="font-medium text-foreground">{lead.fitSummary}</p>
              {lead.painPoints.length > 0 ? (
                <ul className="list-disc space-y-1 pl-4 text-muted-foreground">
                  {lead.painPoints.map((point, idx) => (
                    <li key={idx}>{point}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}

          {lead.discoveredEmails.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5 text-xs">
              <span className="text-muted-foreground">
                {isZh ? "官网抓取到的邮箱：" : "Discovered emails:"}
              </span>
              {lead.discoveredEmails.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setContactEmail(em)}
                  className={cn(
                    "rounded-full border px-2 py-0.5 transition-colors",
                    contactEmail === em
                      ? "border-primary bg-primary/10 font-medium text-primary"
                      : "hover:bg-muted",
                  )}
                >
                  {em}
                </button>
              ))}
            </div>
          ) : null}

          {sendTime ? (
            <div className="space-y-2 rounded-lg border bg-muted/20 p-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                  <Clock className="size-3.5 text-muted-foreground" aria-hidden="true" />
                  <span>
                    {isZh ? sendTime.resolved.regionLabelZh : sendTime.resolved.regionLabelEn}
                  </span>
                  <span className="text-muted-foreground">·</span>
                  <span className="tabular-nums">{sendTime.recipientTimeFormatted}</span>
                  <span className="rounded border bg-background px-1.5 py-0.5 text-[10px] text-muted-foreground tabular-nums">
                    {sendTime.recipientUtcOffsetLabel} · {sendTime.offsetDiffLabel}
                  </span>
                </div>

                {sendTime.resolved.source !== "location" ? (
                  <span className="text-[11px] text-muted-foreground">
                    {isZh
                      ? "由域名/官网推断，可在下方补充精确城市"
                      : "Inferred from domain/site — set city below for precision"}
                  </span>
                ) : null}
              </div>

              <div className="space-y-0.5">
                <p className="font-medium text-foreground">{sendTime.headline}</p>
                <p className="text-muted-foreground">{sendTime.reason}</p>
              </div>

              <div className="grid gap-2 pt-1 sm:grid-cols-2">
                <div className="rounded border bg-background/70 px-2.5 py-1.5">
                  <span className="text-muted-foreground">
                    {isZh ? "你的本地建议发信窗口：" : "Your local best window: "}
                  </span>
                  <span className="font-medium text-foreground tabular-nums">
                    {sendTime.recommendedWindowUser}
                  </span>
                </div>
                <div className="rounded border bg-background/70 px-2.5 py-1.5">
                  <span className="text-muted-foreground">
                    {isZh ? "对应对方当地时间：" : "Recipient local window: "}
                  </span>
                  <span className="font-medium text-foreground tabular-nums">
                    {sendTime.recommendedWindowRecipient}
                  </span>
                </div>
              </div>

              {sendTime.status === "wait" ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-amber-200/70 bg-amber-50/60 px-2.5 py-1.5 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                  <span className="tabular-nums">{sendTime.foxmailScheduleTip}</span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => void handleCopyScheduleAt(sendTime.foxmailScheduleAt)}
                    className="h-7 gap-1 px-2 text-[11px]"
                  >
                    {copiedSchedule ? (
                      <Check className="size-3 text-emerald-600" aria-hidden="true" />
                    ) : (
                      <Copy className="size-3" aria-hidden="true" />
                    )}
                    {isZh ? "复制定时时间" : "Copy schedule"}
                  </Button>
                </div>
              ) : null}
            </div>
          ) : nowMs !== null ? (
            <div className="rounded-lg border border-dashed px-3 py-2 text-xs text-muted-foreground">
              {isZh
                ? "暂未识别出该公司所在时区：可在下方「公司所在地」填写城市或国家（如 London、San Francisco、Berlin）并保存草稿，即可自动计算最佳发信时间。"
                : "Timezone unknown yet: enter a city or country in Company location below (e.g., London, San Francisco, Berlin) and save to calculate send timing."}
            </div>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor={`email-${lead.id}`}>{isZh ? "收件人邮箱" : "Recipient email"}</Label>
              <Input
                id={`email-${lead.id}`}
                type="email"
                placeholder="hello@agency.com"
                value={contactEmail}
                onChange={(e) => setContactEmail(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`location-${lead.id}`}>
                {isZh ? "公司所在地（用于时区计算）" : "Company location (timezone)"}
              </Label>
              <Input
                id={`location-${lead.id}`}
                type="text"
                placeholder="London / New York / Berlin"
                value={locationInput}
                onChange={(e) => setLocationInput(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={`subject-${lead.id}`}>{isZh ? "邮件主题" : "Email subject"}</Label>
              <Input
                id={`subject-${lead.id}`}
                type="text"
                placeholder={isZh ? "合作探讨..." : "Overflow engineering support..."}
                value={emailSubject}
                onChange={(e) => setEmailSubject(e.target.value)}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`body-${lead.id}`}>
              {isZh ? "定制开发信正文" : "Outreach email body"}
            </Label>
            <Textarea
              id={`body-${lead.id}`}
              rows={7}
              value={emailBody}
              onChange={(e) => setEmailBody(e.target.value)}
              placeholder={
                isZh
                  ? "点击上方「AI 评估与写信」即可根据对方官网自动生成定制开发信..."
                  : "Click 'AI Analyze' above to scrape their site and generate a tailored email..."
              }
            />
          </div>

          {duplicateCheckAlert ? (
            <div
              role="alert"
              className={cn(
                "space-y-2.5 rounded-lg border p-3 text-xs",
                duplicateCheckAlert.hasExactEmailMatch
                  ? "border-rose-300 bg-rose-50/80 text-rose-950 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-100"
                  : "border-amber-300 bg-amber-50/80 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100",
              )}
            >
              <div className="flex items-start gap-2 font-medium">
                {duplicateCheckAlert.hasExactEmailMatch ? (
                  <ShieldAlert
                    className="mt-0.5 size-4 shrink-0 text-rose-600"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertTriangle
                    className="mt-0.5 size-4 shrink-0 text-amber-600"
                    aria-hidden="true"
                  />
                )}
                <div className="space-y-1">
                  <p>
                    {duplicateCheckAlert.hasExactEmailMatch
                      ? isZh
                        ? "防重拦截：检测到此前已向该精确收件邮箱发送/联系过！"
                        : "Duplicate Blocked: This exact email address was already contacted!"
                      : duplicateCheckAlert.hasDomainMatch
                        ? isZh
                          ? "防重预警：同公司主域名下已有已发送或唤起记录，请核对是否为不同联系人。"
                          : "Duplicate Warning: This company domain already has outreach history."
                        : isZh
                          ? "实时 IMAP 核对提示：本次未能连上邮箱服务器核对，请确认未重复发送后再继续。"
                          : "Live IMAP check could not complete — verify manually before opening Foxmail."}
                  </p>
                  {duplicateCheckAlert.imapError && duplicateCheckAlert.hasDuplicates ? (
                    <p className="text-[11px] opacity-80">
                      {isZh ? "附注：" : "Note: "}
                      {duplicateCheckAlert.imapError}
                    </p>
                  ) : null}
                  {duplicateCheckAlert.imapError && !duplicateCheckAlert.hasDuplicates ? (
                    <p className="text-[11px] opacity-90">{duplicateCheckAlert.imapError}</p>
                  ) : null}
                </div>
              </div>

              {duplicateCheckAlert.matches.length > 0 ? (
                <ul className="space-y-1.5 border-t border-current/15 pt-2">
                  {duplicateCheckAlert.matches.slice(0, 6).map((match) => (
                    <li
                      key={`${match.id}-${match.matchType}-${match.source}`}
                      className="flex flex-wrap items-center gap-x-2 gap-y-0.5 rounded bg-background/70 px-2 py-1 text-[11px] text-foreground"
                    >
                      <span
                        className={cn(
                          "rounded px-1.5 py-0.5 font-medium",
                          match.matchType === "exact_email"
                            ? "bg-rose-100 text-rose-800 dark:bg-rose-900/60 dark:text-rose-200"
                            : "bg-amber-100 text-amber-800 dark:bg-amber-900/60 dark:text-amber-200",
                        )}
                      >
                        {match.matchType === "exact_email"
                          ? isZh
                            ? "精确邮箱"
                            : "Exact email"
                          : isZh
                            ? "同域名"
                            : "Same domain"}
                      </span>
                      <span className="rounded border px-1.5 py-0.5 text-[10px] text-muted-foreground">
                        {duplicateSourceLabels[match.source]}
                      </span>
                      <span className="font-medium">{match.recipientEmail}</span>
                      {match.subject ? (
                        <span className="truncate text-muted-foreground">· {match.subject}</span>
                      ) : null}
                      <span className="ml-auto text-muted-foreground tabular-nums">
                        {new Date(match.sentAt).toLocaleString(isZh ? "zh-CN" : "en-US", {
                          month: "2-digit",
                          day: "2-digit",
                          hour: "2-digit",
                          minute: "2-digit",
                          hour12: false,
                        })}
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setDuplicateCheckAlert(null)}
                >
                  {isZh ? "取消发送" : "Cancel"}
                </Button>

                {lead.status !== "sent" &&
                lead.status !== "converted" &&
                duplicateCheckAlert.matches.some((m) => m.source !== "foxmail_launch") ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={isUpdatingStatus}
                    onClick={() => {
                      setDuplicateCheckAlert(null);
                      void handleStatusAction("sent");
                    }}
                  >
                    {isZh ? "直接标记已发送" : "Mark sent instead"}
                  </Button>
                ) : null}

                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  onClick={() => void proceedSendLaunch(pendingLaunchMode)}
                >
                  {pendingLaunchMode === "eml"
                    ? isZh
                      ? "确认仍要导出草稿 (.eml)"
                      : "Download draft anyway"
                    : isZh
                      ? "确认仍要打开 Foxmail"
                      : "Open Foxmail anyway"}
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => void handleLaunchFoxmail("mailto")}
                disabled={isCheckingDuplicate || (!emailBody.trim() && !contactEmail.trim())}
                className="gap-1.5"
              >
                <Send className="size-3.5" aria-hidden="true" />
                {isCheckingDuplicate
                  ? isZh
                    ? "检查已发送…"
                    : "Checking sent…"
                  : isZh
                    ? "在 Foxmail 中打开"
                    : "Open in Foxmail"}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleLaunchFoxmail("eml")}
                disabled={isCheckingDuplicate || (!emailBody.trim() && !contactEmail.trim())}
                className="gap-1.5"
                title={
                  isZh
                    ? "生成带完整换行和原样符号的标准 .eml 草稿文件"
                    : "Download RFC-822 .eml draft preserving all line breaks"
                }
              >
                <FileDown className="size-3.5" aria-hidden="true" />
                {isZh ? "Foxmail 草稿 (.eml)" : "Foxmail Draft (.eml)"}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyEmail()}
                className="gap-1.5"
              >
                {copiedId ? (
                  <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" aria-hidden="true" />
                )}
                {isZh ? "复制邮件" : "Copy email"}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSavingDraft}
                onClick={() => void handleSaveDraft()}
              >
                {isSavingDraft ? (isZh ? "保存中…" : "Saving…") : isZh ? "保存草稿" : "Save draft"}
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {lead.status !== "sent" && lead.status !== "converted" ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isUpdatingStatus}
                  onClick={() => void handleStatusAction("sent")}
                >
                  {isZh ? "标记已发送" : "Mark sent"}
                </Button>
              ) : null}

              {lead.status === "sent" ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={isUpdatingStatus}
                  onClick={() => void handleStatusAction("replied")}
                >
                  {isZh ? "标记已回复" : "Mark replied"}
                </Button>
              ) : null}

              {lead.convertedClientId ? (
                <Link
                  href={`/clients/${lead.convertedClientId}`}
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                >
                  {isZh ? "查看正式客户 →" : "View client →"}
                </Link>
              ) : (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isUpdatingStatus}
                  onClick={() => void onConvert(lead.id)}
                  className="gap-1"
                >
                  <UserPlus className="size-3.5" aria-hidden="true" />
                  {isZh ? "转为正式客户" : "Convert to client"}
                </Button>
              )}

              {lead.status !== "skipped" && lead.status !== "converted" ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isUpdatingStatus}
                  onClick={() => void handleStatusAction("skipped")}
                >
                  {isZh ? "跳过" : "Skip"}
                </Button>
              ) : null}

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void onDelete(lead.id)}
                className="text-destructive"
                aria-label={isZh ? `删除 ${lead.companyName}` : `Delete ${lead.companyName}`}
              >
                <Trash2 className="size-3.5" aria-hidden="true" />
              </Button>
            </div>
          </div>
        </CardContent>
      ) : null}
    </Card>
  );
}
