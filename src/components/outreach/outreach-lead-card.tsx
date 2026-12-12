"use client";

import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  Mail,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  Sparkles,
  Trash2,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useRef, useState } from "react";

import { useLocale } from "@/components/i18n/locale-provider";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  buildFollowUpEmailDraft,
  buildLinkedInConnectNote,
  buildLinkedInSearchUrl,
  getCampaignConfig,
  hasLinkedInConnectSent,
  isRoleBasedEmail,
  markLinkedInConnectInNotes,
} from "@/lib/outreach/campaigns";
import {
  findLocalSentRecordMatches,
  type DuplicateMatch,
  type DuplicateMatchSource,
  type OutreachSentRecord,
} from "@/lib/outreach/duplicate-guard";
import { buildFoxmailMailto } from "@/lib/outreach/mailto";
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
  bounced:
    "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200",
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
  emailLanguage = "en",
  emailSignature = "",
  forceExpanded = false,
  highlightLinkedIn = false,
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
  emailLanguage?: "en" | "zh";
  emailSignature?: string;
  forceExpanded?: boolean;
  highlightLinkedIn?: boolean;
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
      followUpStage?: number;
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
    (lead.fitVerdict === "strong_fit" || lead.status === "evaluated") &&
      lead.status !== "sent" &&
      lead.status !== "skipped" &&
      lead.status !== "converted",
  );
  const [contactEmail, setContactEmail] = useState(lead.contactEmail ?? "");
  const [emailSubject, setEmailSubject] = useState(lead.emailSubject ?? "");
  const [emailBody, setEmailBody] = useState(lead.emailBody ?? "");
  const [locationInput, setLocationInput] = useState(lead.location ?? "");
  const emailInputRef = useRef<HTMLInputElement | null>(null);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isCheckingDuplicate, setIsCheckingDuplicate] = useState(false);
  const [duplicateCheckAlert, setDuplicateCheckAlert] = useState<DuplicateCheckResult | null>(null);
  const [missingEmailAlert, setMissingEmailAlert] = useState(false);
  const [foxmailLaunchNotice, setFoxmailLaunchNotice] = useState<{
    status: "copied" | "clipboard_failed";
    hasRecipient: boolean;
  } | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [copiedBodyOnly, setCopiedBodyOnly] = useState(false);
  const [copiedSchedule, setCopiedSchedule] = useState(false);
  const [copiedLinkedInNote, setCopiedLinkedInNote] = useState(false);
  const [showLinkedInBox, setShowLinkedInBox] = useState(
    highlightLinkedIn || lead.status === "sent",
  );
  const isExpanded = forceExpanded || expanded;
  const linkedInAlreadySent = useMemo(() => hasLinkedInConnectSent(lead.notes), [lead.notes]);
  const linkedInNote = useMemo(
    () =>
      buildLinkedInConnectNote({
        companyName: lead.companyName,
        contactName: lead.contactName,
        campaignKey: lead.campaignKey,
        emailLanguage,
      }),
    [emailLanguage, lead.campaignKey, lead.companyName, lead.contactName],
  );
  const linkedInSearchUrl = useMemo(() => buildLinkedInSearchUrl(lead), [lead]);

  // 当服务端 AI 评估回写新内容时同步到本地编辑态
  const [syncedUpdatedAt, setSyncedUpdatedAt] = useState(lead.updatedAt);
  if (lead.updatedAt !== syncedUpdatedAt) {
    setSyncedUpdatedAt(lead.updatedAt);
    setContactEmail(lead.contactEmail ?? "");
    setEmailSubject(lead.emailSubject ?? "");
    setEmailBody(lead.emailBody ?? "");
    setLocationInput(lead.location ?? "");
    setDuplicateCheckAlert(null);
    setMissingEmailAlert(false);
    setFoxmailLaunchNotice(null);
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
        bounced: "已退信",
        converted: "已转客户",
        skipped: "已跳过",
      }
    : {
        new: "New",
        evaluated: "Evaluated",
        sent: "Sent",
        replied: "Replied",
        bounced: "Bounced",
        converted: "Converted",
        skipped: "Skipped",
      };

  const campaignConfig = getCampaignConfig(lead.campaignKey);
  const roleBasedWarning = isRoleBasedEmail(contactEmail);
  const nextFollowUpStep: 1 | 2 = (lead.followUpStage ?? 0) >= 2 ? 2 : 1;

  function handleGenerateFollowUpDraft() {
    const draft = buildFollowUpEmailDraft({
      companyName: lead.companyName,
      contactName: lead.contactName,
      originalSubject: emailSubject || lead.emailSubject,
      campaignKey: lead.campaignKey,
      step: nextFollowUpStep,
      emailLanguage,
      signature: emailSignature,
    });
    setEmailSubject(draft.subject);
    setEmailBody(draft.body);
    setExpanded(true);
    onNotice(
      isZh
        ? `已生成第 ${nextFollowUpStep} 次短跟进草稿（${nextFollowUpStep === 1 ? "Day+3 轻提醒 + 免注册 Demo" : "Day+7 价值收尾"}），可直接点击「在 Foxmail 中打开」发送。`
        : `Generated Follow-up #${nextFollowUpStep} draft. Click "Open in Foxmail" to send.`,
    );
  }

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

  async function proceedOpenFoxmail() {
    setDuplicateCheckAlert(null);
    setMissingEmailAlert(false);

    // Foxmail 7.2 的富文本写信模式会把 mailto:?body= 中的换行折叠为空格，因此只传收件人与主题，完整分段正文通过剪贴板粘贴
    const mailto = buildFoxmailMailto({
      to: contactEmail,
      subject: emailSubject,
      body: emailBody,
      omitBody: true,
    });

    const hasRecipient = Boolean(contactEmail.trim());
    if (mailto.fullBodyForClipboard) {
      let copied = false;
      if (navigator.clipboard?.writeText) {
        try {
          await navigator.clipboard.writeText(mailto.fullBodyForClipboard);
          copied = true;
        } catch {
          copied = false;
        }
      }

      setFoxmailLaunchNotice({
        status: copied ? "copied" : "clipboard_failed",
        hasRecipient,
      });

      if (copied) {
        onNotice(
          isZh
            ? hasRecipient
              ? "已打开 Foxmail 写信窗口（已填好收件人与主题），完整分段正文已复制到剪贴板——在 Foxmail 正文顶部直接按一下 Ctrl+V 粘贴即可（不会覆盖底部签名）。"
              : "已打开 Foxmail 写信窗口（收件人留空，主题已预填），完整分段正文已复制到剪贴板——在 Foxmail 正文顶部按 Ctrl+V 粘贴并补填收件人即可。"
            : hasRecipient
              ? "Opened Foxmail compose window (with recipient & subject) and copied the formatted body to your clipboard — press Ctrl+V at the top of the body (your signature stays intact)."
              : "Opened Foxmail compose window (no recipient set, subject filled) and copied the formatted body — press Ctrl+V and enter the recipient email.",
        );
      }
    }

    window.location.href = mailto.href;
    void onRecordFoxmailLaunch({
      recipientEmail: contactEmail,
      normalizedDomain: lead.normalizedDomain,
      subject: emailSubject,
    });
  }

  async function handleCopyBodyOnly() {
    const cleanBody = emailBody.trim();
    if (!cleanBody || !navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(cleanBody);
      setCopiedBodyOnly(true);
      setFoxmailLaunchNotice({
        status: "copied",
        hasRecipient: Boolean(contactEmail.trim()),
      });
      setTimeout(() => setCopiedBodyOnly(false), 1800);
    } catch {
      // 忽略剪贴板权限拒绝
    }
  }

  async function handleOpenFoxmail(options?: { allowEmptyEmail?: boolean }) {
    setFoxmailLaunchNotice(null);

    if (!contactEmail.trim() && !options?.allowEmptyEmail) {
      setMissingEmailAlert(true);
      emailInputRef.current?.focus();
      return;
    }

    setMissingEmailAlert(false);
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

      await proceedOpenFoxmail();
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

  async function handleCopyLinkedInNote(openLinkedIn = false) {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(linkedInNote);
        setCopiedLinkedInNote(true);
        setTimeout(() => setCopiedLinkedInNote(false), 1800);
        onNotice(
          isZh
            ? openLinkedIn
              ? "已复制 <280 字 LinkedIn 附言并打开搜索页，切过去点击 Connect → Add a note 粘贴即可。"
              : "已复制 <280 字 LinkedIn 协同附言。"
            : openLinkedIn
              ? "Copied LinkedIn note (<280 chars) and opened LinkedIn search."
              : "Copied LinkedIn note (<280 chars).",
        );
      } catch {
        // 忽略剪贴板权限拒绝
      }
    }
    if (openLinkedIn && typeof window !== "undefined") {
      window.open(linkedInSearchUrl, "_blank", "noopener,noreferrer");
    }
  }

  async function handleMarkLinkedInSent() {
    setIsUpdatingStatus(true);
    try {
      const todayStr =
        nowMs !== null
          ? new Date(nowMs).toISOString().slice(0, 10)
          : new Date().toISOString().slice(0, 10);
      await onPatch(lead.id, {
        notes: markLinkedInConnectInNotes(lead.notes, todayStr),
      });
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
              <span className="rounded border border-primary/20 bg-primary/5 px-1.5 py-0.5 text-[10px] font-medium text-primary">
                {isZh ? campaignConfig.shortLabelZh : campaignConfig.shortLabelEn}
              </span>
              {lead.status === "sent" && lead.followUpAt ? (
                <span className="rounded border border-amber-200 bg-amber-50/70 px-1.5 py-0.5 text-[10px] text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                  {isZh
                    ? `跟进日 ${lead.followUpAt} · 第 ${lead.followUpStage ?? 1} 步`
                    : `Follow-up ${lead.followUpAt} · Step ${lead.followUpStage ?? 1}`}
                </span>
              ) : null}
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

            {!forceExpanded ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setExpanded((prev) => !prev)}
              >
                {expanded ? (isZh ? "收起" : "Collapse") : isZh ? "展开 / 发信" : "Open & Email"}
              </Button>
            ) : null}
          </div>
        </div>
      </CardHeader>

      {isExpanded ? (
        <CardContent className="space-y-4 border-t pt-4">
          {highlightLinkedIn || showLinkedInBox ? (
            <div className="space-y-2.5 rounded-lg border border-sky-200 bg-sky-50/60 p-3 text-xs dark:border-sky-900 dark:bg-sky-950/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-medium text-sky-950 dark:text-sky-100">
                  <MessageSquarePlus
                    className="size-3.5 text-sky-600 dark:text-sky-400"
                    aria-hidden="true"
                  />
                  <span>
                    {isZh
                      ? "LinkedIn Day +1 协同附言（纯文本无链接，防风控）"
                      : "LinkedIn Day +1 Connect Note (plain text, no links)"}
                  </span>
                  <span className="rounded border bg-background/80 px-1.5 py-0.5 text-[10px] text-muted-foreground tabular-nums">
                    {linkedInNote.length}/280
                  </span>
                </div>
                {linkedInAlreadySent ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
                    <Check className="size-3" aria-hidden="true" />
                    {isZh ? "已发 LinkedIn Connect" : "Connect sent"}
                  </span>
                ) : null}
              </div>

              <p className="rounded border bg-background/80 p-2.5 leading-relaxed text-foreground">
                {linkedInNote}
              </p>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void handleCopyLinkedInNote(true)}
                  className="h-7 gap-1.5 px-2.5 text-xs"
                >
                  <ExternalLink className="size-3" aria-hidden="true" />
                  {isZh ? "复制附言并去 LinkedIn 搜此人" : "Copy & search on LinkedIn"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void handleCopyLinkedInNote(false)}
                  className="h-7 gap-1 px-2.5 text-xs"
                >
                  {copiedLinkedInNote ? (
                    <Check className="size-3 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3" aria-hidden="true" />
                  )}
                  {isZh ? "仅复制附言" : "Copy note"}
                </Button>
                {!linkedInAlreadySent ? (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isUpdatingStatus}
                    onClick={() => void handleMarkLinkedInSent()}
                    className="h-7 px-2.5 text-xs"
                  >
                    {isZh ? "标记已发 Connect" : "Mark Connect sent"}
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null}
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
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={`email-${lead.id}`}>
                  {isZh ? "收件人邮箱" : "Recipient email"}
                </Label>
                {!contactEmail.trim() ? (
                  <span className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
                    {isZh ? "未抓到邮箱" : "No email yet"}
                  </span>
                ) : roleBasedWarning ? (
                  <span className="rounded-full border border-amber-300 bg-amber-50 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-200">
                    {isZh ? "通用邮箱" : "Generic"}
                  </span>
                ) : (
                  <span className="rounded-full border border-emerald-300 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
                    {isZh ? "个人邮箱" : "Personal"}
                  </span>
                )}
              </div>
              <Input
                ref={emailInputRef}
                id={`email-${lead.id}`}
                type="email"
                placeholder={isZh ? "未抓到邮箱，请手动填写" : "No email detected — enter manually"}
                value={contactEmail}
                onChange={(e) => {
                  setContactEmail(e.target.value);
                  if (e.target.value.trim()) {
                    setMissingEmailAlert(false);
                  }
                }}
                className={cn(
                  missingEmailAlert &&
                    !contactEmail.trim() &&
                    "border-amber-500 ring-1 ring-amber-500/40",
                )}
              />
              {roleBasedWarning ? (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">
                  {isZh
                    ? "提示：当前为通用邮箱（回复率较低），建议优先替换为决策人个人工作邮箱。"
                    : "Tip: Role-based inbox detected — a personal decision-maker email converts much better."}
                </p>
              ) : null}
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
                  onClick={() => void proceedOpenFoxmail()}
                >
                  {isZh ? "确认仍要打开 Foxmail" : "Open Foxmail anyway"}
                </Button>
              </div>
            </div>
          ) : null}

          {missingEmailAlert && !contactEmail.trim() ? (
            <div
              role="alert"
              className="space-y-2 rounded-lg border border-amber-300 bg-amber-50/90 p-3 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-semibold">
                    {isZh
                      ? "未填写收件人邮箱：直接打开 Foxmail 时收件人栏会是空的"
                      : "Recipient email is empty — Foxmail's To field will be blank"}
                  </p>
                  <p className="opacity-90">
                    {isZh
                      ? "该机构官网暂未抓到公开邮箱。请先在上方「收件人邮箱」补填地址，或确认留空直接打开 Foxmail。"
                      : "No public email was extracted from this site. Enter an email above first, or continue with a blank To field."}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-0.5">
                <Button type="button" size="sm" onClick={() => emailInputRef.current?.focus()}>
                  {isZh ? "去填写收件人邮箱" : "Fill recipient email"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setMissingEmailAlert(false)}
                >
                  {isZh ? "取消" : "Cancel"}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => void handleOpenFoxmail({ allowEmptyEmail: true })}
                >
                  {isZh ? "仍要打开（收件人留空）" : "Open anyway (blank To)"}
                </Button>
              </div>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                onClick={() => void handleOpenFoxmail()}
                disabled={isCheckingDuplicate || (!emailBody.trim() && !contactEmail.trim())}
                className="gap-1.5"
                title={
                  isZh
                    ? "打开 Foxmail 写信窗口（预填收件人与主题），并自动复制完整分段正文到剪贴板"
                    : "Open Foxmail with recipient & subject and copy formatted body to clipboard"
                }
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

              {!highlightLinkedIn ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setShowLinkedInBox((prev) => !prev)}
                  className="gap-1.5"
                >
                  <MessageSquarePlus
                    className="size-3.5 text-sky-600 dark:text-sky-400"
                    aria-hidden="true"
                  />
                  {isZh ? "LinkedIn 附言" : "LinkedIn note"}
                </Button>
              ) : null}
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
                <>
                  {(lead.followUpStage ?? 0) < 3 ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={isUpdatingStatus}
                      onClick={handleGenerateFollowUpDraft}
                    >
                      {isZh
                        ? `生成第 ${nextFollowUpStep} 次跟进草稿`
                        : `Draft follow-up #${nextFollowUpStep}`}
                    </Button>
                  ) : null}
                  {(lead.followUpStage ?? 0) < 3 ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={isUpdatingStatus}
                      onClick={() =>
                        void onPatch(lead.id, {
                          status: "sent",
                          followUpStage: Math.min(3, (lead.followUpStage ?? 1) + 1),
                        })
                      }
                    >
                      {isZh
                        ? `已发第 ${nextFollowUpStep} 次跟进`
                        : `Log follow-up #${nextFollowUpStep}`}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    disabled={isUpdatingStatus}
                    onClick={() => void handleStatusAction("replied")}
                  >
                    {isZh ? "标记已回复" : "Mark replied"}
                  </Button>
                </>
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

              {lead.status === "skipped" ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={isUpdatingStatus}
                  onClick={() =>
                    void handleStatusAction(lead.fitScore !== null ? "evaluated" : "new")
                  }
                >
                  {isZh ? "恢复待处理" : "Restore pending"}
                </Button>
              ) : lead.status !== "converted" ? (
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

          {foxmailLaunchNotice ? (
            <div
              role="status"
              className={cn(
                "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs",
                foxmailLaunchNotice.status === "copied"
                  ? "border-emerald-300 bg-emerald-50/90 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100"
                  : "border-amber-300 bg-amber-50/90 text-amber-950 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100",
              )}
            >
              <div className="flex items-start gap-2">
                {foxmailLaunchNotice.status === "copied" ? (
                  <Check
                    className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                )}
                <span>
                  {foxmailLaunchNotice.status === "copied"
                    ? isZh
                      ? foxmailLaunchNotice.hasRecipient
                        ? "已打开 Foxmail（收件人与主题已预填），完整分段正文已复制到剪贴板 —— 切到 Foxmail 正文顶部直接按一下 Ctrl+V 粘贴即可（不会覆盖底部签名）。"
                        : "已打开 Foxmail（主题已预填，收件人留空），完整分段正文已复制到剪贴板 —— 切到 Foxmail 按 Ctrl+V 粘贴并补填收件人即可。"
                      : foxmailLaunchNotice.hasRecipient
                        ? "Foxmail opened (To & Subject filled) and formatted body copied — press Ctrl+V at the top of the body (your signature stays intact)."
                        : "Foxmail opened (Subject filled, To blank) and formatted body copied — press Ctrl+V and fill the recipient."
                    : isZh
                      ? "已打开 Foxmail，但浏览器拦截了自动复制 —— 请点击右侧「复制正文」后再切到 Foxmail 按 Ctrl+V 粘贴。"
                      : "Foxmail opened, but automatic clipboard copy was blocked — click Copy body and paste with Ctrl+V in Foxmail."}
                </span>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void handleCopyBodyOnly()}
                className="h-7 gap-1 px-2 text-[11px]"
              >
                {copiedBodyOnly ? (
                  <Check className="size-3 text-emerald-600" aria-hidden="true" />
                ) : (
                  <Copy className="size-3" aria-hidden="true" />
                )}
                {copiedBodyOnly
                  ? isZh
                    ? "已复制正文"
                    : "Body copied"
                  : isZh
                    ? "重新复制正文"
                    : "Copy body again"}
              </Button>
            </div>
          ) : null}
        </CardContent>
      ) : null}
    </Card>
  );
}
