"use client";

import {
  Bookmark,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  FileSpreadsheet,
  Globe,
  RefreshCw,
  Search,
  Settings2,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import { useLocale } from "@/components/i18n/locale-provider";
import {
  OutreachLeadCard,
  type DuplicateCheckResult,
} from "@/components/outreach/outreach-lead-card";
import { useClientClock } from "@/components/outreach/use-client-clock";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { buildClutchBookmarkletCode } from "@/lib/outreach/bookmarklet";
import {
  getCampaignConfig,
  isLeadFollowUpDue,
  normalizeCampaignKey,
  OUTREACH_CAMPAIGN_KEYS,
  OUTREACH_CAMPAIGNS,
} from "@/lib/outreach/campaigns";
import type { DiscoveryProvider, DiscoveryProviderStatus } from "@/lib/outreach/discovery";
import type { OutreachSentRecord, SkippedAlreadySentLead } from "@/lib/outreach/duplicate-guard";
import type { OutreachLead, OutreachProfile } from "@/lib/outreach/queries";
import { getSendTimeRecommendation } from "@/lib/outreach/timezone";
import { cn } from "@/lib/utils";
import type { OutreachCampaignKey, OutreachLeadStatus } from "@/types/database";

type AcquisitionTab = "discover" | "import" | "bookmarklet";
type ActiveFilterStatus =
  | "pending"
  | "follow_up_due"
  | "has_email"
  | "high_fit"
  | "send_now"
  | "new"
  | "evaluated";
type ProcessedFilterStatus =
  | "processed"
  | "sent"
  | "replied"
  | "bounced"
  | "converted"
  | "skipped"
  | "all";
type FilterStatus = ActiveFilterStatus | ProcessedFilterStatus;

const PROCESSED_STATUSES = new Set<OutreachLeadStatus>([
  "sent",
  "replied",
  "bounced",
  "converted",
  "skipped",
]);

const PROCESSED_FILTER_SET = new Set<FilterStatus>([
  "processed",
  "sent",
  "replied",
  "bounced",
  "converted",
  "skipped",
  "all",
]);

function isProcessedLeadStatus(status: OutreachLeadStatus): boolean {
  return PROCESSED_STATUSES.has(status);
}

function getLeadStatusLabel(status: OutreachLeadStatus, isZh: boolean): string {
  switch (status) {
    case "new":
      return isZh ? "待评估" : "New";
    case "evaluated":
      return isZh ? "已评估" : "Evaluated";
    case "sent":
      return isZh ? "已发送" : "Sent";
    case "replied":
      return isZh ? "已回复" : "Replied";
    case "bounced":
      return isZh ? "已退信" : "Bounced";
    case "converted":
      return isZh ? "已转客户" : "Converted";
    case "skipped":
      return isZh ? "已跳过" : "Skipped";
  }
}

const DEFAULT_ORIGIN = "https://clientflow.chengxiaoming.dev";

function subscribeNoop(): () => void {
  return () => {};
}

function readWindowOrigin(): string {
  return typeof window !== "undefined" ? window.location.origin : DEFAULT_ORIGIN;
}

function subscribeHash(callback: () => void): () => void {
  if (typeof window === "undefined") {
    return () => {};
  }
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

function readBatchHash(): string | null {
  if (typeof window === "undefined") {
    return null;
  }
  const hash = window.location.hash;
  if (!hash.startsWith("#batch=")) {
    return null;
  }
  const encoded = hash.slice("#batch=".length).trim();
  return encoded || null;
}

function clearBatchHash(): void {
  if (typeof window === "undefined") return;
  window.history.replaceState(null, "", window.location.pathname);
  window.dispatchEvent(new Event("hashchange"));
}

function mergeImportedLeads(
  prev: OutreachLead[],
  inserted?: OutreachLead[],
  enriched?: OutreachLead[],
): OutreachLead[] {
  const enrichedById = new Map((enriched ?? []).map((item) => [item.id, item]));
  const updatedPrev =
    enrichedById.size > 0 ? prev.map((item) => enrichedById.get(item.id) ?? item) : prev;
  return inserted && inserted.length > 0 ? [...inserted, ...updatedPrev] : updatedPrev;
}

function mergeSentRecordsList(
  prev: OutreachSentRecord[],
  incoming?: OutreachSentRecord[],
): OutreachSentRecord[] {
  if (!incoming || incoming.length === 0) return prev;
  const byKey = new Map<string, OutreachSentRecord>();
  for (const rec of [...incoming, ...prev]) {
    byKey.set(rec.fingerprint || rec.id, rec);
  }
  return Array.from(byKey.values()).sort(
    (a, b) => new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime(),
  );
}

function buildAlreadySentSuffix(
  skippedAlreadySent: SkippedAlreadySentLead[] | undefined,
  skippedAlreadySentCount: number | undefined,
  isZh: boolean,
): string {
  const count = skippedAlreadySentCount ?? skippedAlreadySent?.length ?? 0;
  if (count <= 0) return "";
  const domains = (skippedAlreadySent ?? []).slice(0, 5).map((item) => item.normalizedDomain);
  if (isZh) {
    const domainList =
      domains.length > 0 ? `（${domains.join("、")}${count > 5 ? " 等" : ""}）` : "";
    return `，自动过滤 Foxmail 已发送机构 ${count} 家${domainList}`;
  }
  const domainList = domains.length > 0 ? ` (${domains.join(", ")}${count > 5 ? "..." : ""})` : "";
  return `, auto-skipped ${count} already-sent agencies${domainList}`;
}

const IMAP_PRESETS = [
  { labelZh: "QQ / Foxmail 个人", labelEn: "QQ / Foxmail", host: "imap.qq.com", port: 993 },
  { labelZh: "腾讯企业邮", labelEn: "Tencent Exmail", host: "imap.exmail.qq.com", port: 993 },
  { labelZh: "网易 163", labelEn: "163 Mail", host: "imap.163.com", port: 993 },
  { labelZh: "Gmail", labelEn: "Gmail", host: "imap.gmail.com", port: 993 },
  { labelZh: "iCloud", labelEn: "iCloud", host: "imap.mail.me.com", port: 993 },
] as const;

export function OutreachWorkbench({
  initialProfile,
  initialLeads,
  initialSentRecords,
  discoveryStatus,
  serverAiConfigured,
  serverImapConfigured,
}: {
  initialProfile: OutreachProfile;
  initialLeads: OutreachLead[];
  initialSentRecords: OutreachSentRecord[];
  discoveryStatus: DiscoveryProviderStatus;
  serverAiConfigured: boolean;
  serverImapConfigured: boolean;
}) {
  const { locale } = useLocale();
  const isZh = locale === "zh";
  const { nowMs, userTimeZone } = useClientClock();

  const [leads, setLeads] = useState<OutreachLead[]>(initialLeads);
  const [sentRecords, setSentRecords] = useState<OutreachSentRecord[]>(initialSentRecords);
  const [profile, setProfile] = useState<OutreachProfile>(initialProfile);
  const [activeCampaign, setActiveCampaign] = useState<OutreachCampaignKey>(
    normalizeCampaignKey(initialProfile.activeCampaign),
  );
  const activeCampaignConfig = useMemo(() => getCampaignConfig(activeCampaign), [activeCampaign]);
  const [showProfilePanel, setShowProfilePanel] = useState(!initialProfile.senderName);
  const [isSavingProfile, setIsSavingProfile] = useState(false);

  const [activeTab, setActiveTab] = useState<AcquisitionTab>("discover");
  const [notice, setNotice] = useState<{ variant: "default" | "destructive"; text: string } | null>(
    null,
  );

  // API 自动发现状态
  const [provider, setProvider] = useState<DiscoveryProvider>(
    discoveryStatus.serper
      ? "serper"
      : discoveryStatus.tavily
        ? "tavily"
        : discoveryStatus.google_places
          ? "google_places"
          : "serper",
  );
  const [discoveryQuery, setDiscoveryQuery] = useState(
    getCampaignConfig(initialProfile.activeCampaign).discoveryPresets[0]?.query ??
      "digital design agency studio",
  );
  const [discoveryLocation, setDiscoveryLocation] = useState("London");
  const [discoveryLimit, setDiscoveryLimit] = useState(15);
  const [discoveryApiKey, setDiscoveryApiKey] = useState("");
  const [isDiscovering, setIsDiscovering] = useState(false);

  // 批量 URL / CSV 导入状态
  const [bulkUrlsText, setBulkUrlsText] = useState("");
  const [csvText, setCsvText] = useState("");
  const [isImporting, setIsImporting] = useState(false);

  // Bookmarklet 书签状态（使用 useSyncExternalStore 避免 SSR/CSR 不一致及 effect 内同步 setState）
  const appOrigin = useSyncExternalStore(subscribeNoop, readWindowOrigin, () => DEFAULT_ORIGIN);
  const pendingBatchParam = useSyncExternalStore(subscribeHash, readBatchHash, () => null);
  const [bookmarkletCopied, setBookmarkletCopied] = useState(false);

  // 筛选与批量评估状态（默认只展示未处理的新客户/已评估客户，隐藏已发送/已跳过/已回复/已转客户）
  const [statusFilter, setStatusFilter] = useState<FilterStatus>("pending");
  const [showProcessedFilters, setShowProcessedFilters] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [evaluatingIds, setEvaluatingIds] = useState<Set<string>>(new Set());
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(
    null,
  );

  // 可选 AI BYOK 内存状态
  const [showAiByok, setShowAiByok] = useState(false);
  const [aiApiKey, setAiApiKey] = useState("");
  const [aiBaseUrl, setAiBaseUrl] = useState("https://api.openai.com/v1");
  const [aiModel, setAiModel] = useState("gpt-4o-mini");

  // 只读 IMAP 已发送同步 & 发信防重状态（可选内存 BYOK）
  const [isSyncingImap, setIsSyncingImap] = useState(false);
  const [showImapSettings, setShowImapSettings] = useState(false);
  const [imapHost, setImapHost] = useState("imap.qq.com");
  const [imapPort, setImapPort] = useState(993);
  const [imapUser, setImapUser] = useState("");
  const [imapPass, setImapPass] = useState("");
  const [imapSentMailbox, setImapSentMailbox] = useState("");

  const bookmarkletCode = useMemo(() => buildClutchBookmarkletCode(appOrigin), [appOrigin]);

  // 绕过 React 19 对 `href="javascript:..."` 的安全拦截警告，在锚点挂载或 origin 变化时直接写入书签脚本
  const setBookmarkletLinkNode = useCallback(
    (node: HTMLAnchorElement | null) => {
      if (node) {
        node.setAttribute("href", bookmarkletCode);
      }
    },
    [bookmarkletCode],
  );

  const todayIsoDate = useMemo(
    () => (nowMs !== null ? new Date(nowMs).toISOString().slice(0, 10) : ""),
    [nowMs],
  );

  const statusCounts = useMemo(() => {
    let pending = 0;
    let processed = 0;
    let followUpDue = 0;
    let hasEmail = 0;
    let highFit = 0;
    let newCount = 0;
    let evaluated = 0;
    let sent = 0;
    let sentToday = 0;
    let replied = 0;
    let bounced = 0;
    let converted = 0;
    let skipped = 0;

    for (const lead of leads) {
      const isProcessed = isProcessedLeadStatus(lead.status);
      if (isProcessed) {
        processed += 1;
      } else {
        pending += 1;
        if (lead.contactEmail?.trim()) hasEmail += 1;
        if (lead.fitVerdict === "strong_fit") highFit += 1;
      }

      if (todayIsoDate && isLeadFollowUpDue(lead, todayIsoDate)) {
        followUpDue += 1;
      }

      if (lead.status === "new") newCount += 1;
      else if (lead.status === "evaluated") evaluated += 1;
      else if (lead.status === "sent") {
        sent += 1;
        if (todayIsoDate && lead.sentAt && lead.sentAt.slice(0, 10) === todayIsoDate) {
          sentToday += 1;
        }
      } else if (lead.status === "replied") replied += 1;
      else if (lead.status === "bounced") bounced += 1;
      else if (lead.status === "converted") converted += 1;
      else if (lead.status === "skipped") skipped += 1;
    }

    return {
      total: leads.length,
      pending,
      processed,
      followUpDue,
      hasEmail,
      highFit,
      newCount,
      evaluated,
      sent,
      sentToday,
      replied,
      bounced,
      converted,
      skipped,
    };
  }, [leads, todayIsoDate]);

  const metrics = useMemo(() => {
    return {
      total: statusCounts.total,
      pending: statusCounts.pending,
      processed: statusCounts.processed,
      followUpDue: statusCounts.followUpDue,
      strongFit: statusCounts.highFit,
      sent: statusCounts.sent,
      sentToday: statusCounts.sentToday,
      bounced: statusCounts.bounced,
      converted: statusCounts.replied + statusCounts.converted,
    };
  }, [statusCounts]);

  const sendNowIds = useMemo(() => {
    const ids = new Set<string>();
    if (nowMs === null || !userTimeZone) return ids;
    const now = new Date(nowMs);
    for (const lead of leads) {
      if (isProcessedLeadStatus(lead.status)) {
        continue;
      }
      const rec = getSendTimeRecommendation({
        location: lead.location,
        normalizedDomain: lead.normalizedDomain,
        websiteSummary: lead.websiteSummary,
        now,
        userTimeZone,
        locale,
      });
      if (rec && (rec.status === "optimal" || rec.status === "good")) {
        ids.add(lead.id);
      }
    }
    return ids;
  }, [leads, locale, nowMs, userTimeZone]);

  const matchesSearchQuery = useCallback((lead: OutreachLead, normalizedQuery: string) => {
    if (!normalizedQuery) return true;
    return (
      lead.companyName.toLowerCase().includes(normalizedQuery) ||
      lead.normalizedDomain.toLowerCase().includes(normalizedQuery) ||
      (lead.contactEmail ?? "").toLowerCase().includes(normalizedQuery) ||
      (lead.location ?? "").toLowerCase().includes(normalizedQuery)
    );
  }, []);

  const filteredLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leads.filter((lead) => {
      const processed = isProcessedLeadStatus(lead.status);
      if (statusFilter === "pending") {
        if (processed) return false;
      } else if (statusFilter === "follow_up_due") {
        if (!todayIsoDate || !isLeadFollowUpDue(lead, todayIsoDate)) return false;
      } else if (statusFilter === "has_email") {
        if (processed || !lead.contactEmail?.trim()) return false;
      } else if (statusFilter === "high_fit") {
        if (processed || lead.fitVerdict !== "strong_fit") return false;
      } else if (statusFilter === "send_now") {
        if (!sendNowIds.has(lead.id)) return false;
      } else if (statusFilter === "processed") {
        if (!processed) return false;
      } else if (statusFilter !== "all" && lead.status !== statusFilter) {
        return false;
      }

      return matchesSearchQuery(lead, q);
    });
  }, [leads, matchesSearchQuery, searchQuery, sendNowIds, statusFilter, todayIsoDate]);

  const hiddenSearchMatchCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || PROCESSED_FILTER_SET.has(statusFilter)) return 0;
    return leads.filter((lead) => isProcessedLeadStatus(lead.status) && matchesSearchQuery(lead, q))
      .length;
  }, [leads, matchesSearchQuery, searchQuery, statusFilter]);

  const pendingEvaluateLeads = useMemo(
    () =>
      leads.filter(
        (l) => !isProcessedLeadStatus(l.status) && (l.status === "new" || l.fitScore === null),
      ),
    [leads],
  );

  async function handleSwitchCampaign(nextCampaign: OutreachCampaignKey) {
    setActiveCampaign(nextCampaign);
    const nextConfig = getCampaignConfig(nextCampaign);
    if (nextConfig.discoveryPresets[0]?.query) {
      setDiscoveryQuery(nextConfig.discoveryPresets[0].query);
    }
    const nextProfile: OutreachProfile = { ...profile, activeCampaign: nextCampaign };
    setProfile(nextProfile);
    setNotice({
      variant: "default",
      text: isZh
        ? `已切换至「${nextConfig.labelZh}」战役：采集信号词、AI 评估打分规则与开发信角度已同步更新。`
        : `Switched to "${nextConfig.labelEn}" campaign: discovery presets, AI rubric, and outreach angle updated.`,
    });
    try {
      await fetch("/api/outreach/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(nextProfile),
      });
    } catch {
      // 本地状态已切换，服务端同步失败不阻断操作
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setIsSavingProfile(true);
    setNotice(null);
    try {
      const response = await fetch("/api/outreach/profile", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...profile, activeCampaign }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        profile?: OutreachProfile;
        error?: string;
      };
      if (!response.ok || !data.ok || !data.profile) {
        setNotice({
          variant: "destructive",
          text: data.error ?? (isZh ? "保存个人画像失败。" : "Could not save profile."),
        });
        return;
      }
      setProfile(data.profile);
      setShowProfilePanel(false);
      setNotice({
        variant: "default",
        text: isZh
          ? "已保存你的个人能力画像，后续 AI 评估与写信将自动引用。"
          : "Saved developer profile for AI scoring and email drafting.",
      });
    } catch {
      setNotice({
        variant: "destructive",
        text: isZh ? "网络异常，保存画像失败。" : "Network error while saving profile.",
      });
    } finally {
      setIsSavingProfile(false);
    }
  }

  async function handleDiscover(e: React.FormEvent) {
    e.preventDefault();
    setIsDiscovering(true);
    setNotice(null);

    try {
      const response = await fetch("/api/outreach/discover", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          provider,
          query: discoveryQuery,
          location: discoveryLocation,
          maxResults: discoveryLimit,
          campaignKey: activeCampaign,
          ...(discoveryApiKey.trim() ? { apiKeyOverride: discoveryApiKey.trim() } : {}),
        }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        discoveredCount?: number;
        inserted?: OutreachLead[];
        insertedCount?: number;
        enriched?: OutreachLead[];
        enrichedCount?: number;
        skippedAlreadySent?: SkippedAlreadySentLead[];
        skippedAlreadySentCount?: number;
        skippedDuplicates?: number;
        error?: string;
      };

      if (!response.ok || !data.ok) {
        setNotice({
          variant: "destructive",
          text: data.error ?? (isZh ? "自动发现失败，请检查配置。" : "Discovery failed."),
        });
        return;
      }

      if (
        (data.inserted && data.inserted.length > 0) ||
        (data.enriched && data.enriched.length > 0)
      ) {
        setLeads((prev) => mergeImportedLeads(prev, data.inserted, data.enriched));
      }

      if (data.inserted && data.inserted.length > 0 && PROCESSED_FILTER_SET.has(statusFilter)) {
        setStatusFilter("pending");
        setShowProcessedFilters(false);
      }

      const enrichedSuffixZh =
        data.enrichedCount && data.enrichedCount > 0
          ? `，补全已存在线索地区/信息 ${data.enrichedCount} 条`
          : "";
      const enrichedSuffixEn =
        data.enrichedCount && data.enrichedCount > 0 ? `, enriched ${data.enrichedCount}` : "";
      const alreadySentSuffix = buildAlreadySentSuffix(
        data.skippedAlreadySent,
        data.skippedAlreadySentCount,
        isZh,
      );

      setNotice({
        variant: "default",
        text: isZh
          ? `自动发现 ${data.discoveredCount ?? 0} 家机构：新增入库 ${data.insertedCount ?? 0} 家${enrichedSuffixZh}${alreadySentSuffix}，跳过重复域名 ${data.skippedDuplicates ?? 0} 家。`
          : `Found ${data.discoveredCount ?? 0} agencies: added ${data.insertedCount ?? 0} new leads${enrichedSuffixEn}${alreadySentSuffix} (${data.skippedDuplicates ?? 0} duplicates skipped).`,
      });
    } catch {
      setNotice({
        variant: "destructive",
        text: isZh ? "请求发现服务时网络异常。" : "Network error during discovery.",
      });
    } finally {
      setIsDiscovering(false);
    }
  }

  async function submitImport(payload: {
    mode: "urls" | "csv" | "bookmarklet";
    text?: string;
    csv?: string;
    encoded?: string;
  }) {
    setIsImporting(true);
    setNotice(null);

    try {
      const response = await fetch("/api/outreach/leads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...payload, campaignKey: activeCampaign }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        inserted?: OutreachLead[];
        insertedCount?: number;
        enriched?: OutreachLead[];
        enrichedCount?: number;
        skippedAlreadySent?: SkippedAlreadySentLead[];
        skippedAlreadySentCount?: number;
        skippedDuplicates?: number;
        sentRecords?: OutreachSentRecord[];
        error?: string;
      };

      if (!response.ok || !data.ok) {
        setNotice({
          variant: "destructive",
          text: data.error ?? (isZh ? "导入失败，请检查格式。" : "Import failed."),
        });
        return false;
      }

      if (data.sentRecords) {
        setSentRecords(data.sentRecords);
      }

      if (
        (data.inserted && data.inserted.length > 0) ||
        (data.enriched && data.enriched.length > 0)
      ) {
        setLeads((prev) => mergeImportedLeads(prev, data.inserted, data.enriched));
      }

      if (data.inserted && data.inserted.length > 0 && PROCESSED_FILTER_SET.has(statusFilter)) {
        setStatusFilter("pending");
        setShowProcessedFilters(false);
      }

      const enrichedSuffixZh =
        data.enrichedCount && data.enrichedCount > 0
          ? `，补全已存在线索地区/信息 ${data.enrichedCount} 条`
          : "";
      const enrichedSuffixEn =
        data.enrichedCount && data.enrichedCount > 0 ? `, enriched ${data.enrichedCount}` : "";
      const alreadySentSuffix = buildAlreadySentSuffix(
        data.skippedAlreadySent,
        data.skippedAlreadySentCount,
        isZh,
      );

      setNotice({
        variant: "default",
        text: isZh
          ? `导入完成：新增 ${data.insertedCount ?? 0} 条线索${enrichedSuffixZh}${alreadySentSuffix}，跳过重复 ${data.skippedDuplicates ?? 0} 条。`
          : `Imported ${data.insertedCount ?? 0} new leads${enrichedSuffixEn}${alreadySentSuffix} (${data.skippedDuplicates ?? 0} duplicates skipped).`,
      });
      return true;
    } catch {
      setNotice({
        variant: "destructive",
        text: isZh ? "导入时发生网络错误。" : "Network error while importing leads.",
      });
      return false;
    } finally {
      setIsImporting(false);
    }
  }

  async function handleCsvFileChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setCsvText(text);
  }

  async function handleImportBookmarkletHash() {
    if (!pendingBatchParam) return;
    const ok = await submitImport({ mode: "bookmarklet", encoded: pendingBatchParam });
    if (ok) {
      clearBatchHash();
    }
  }

  async function evaluateSingleLead(
    leadId: string,
    showNotice = true,
  ): Promise<{
    ok: boolean;
    mode?: "llm" | "heuristic";
    model?: string;
    fallbackReason?: string | null;
  }> {
    setEvaluatingIds((prev) => new Set(prev).add(leadId));
    try {
      const byok = aiApiKey.trim()
        ? { apiKey: aiApiKey.trim(), baseUrl: aiBaseUrl.trim(), model: aiModel.trim() }
        : undefined;

      const response = await fetch("/api/outreach/evaluate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leadId, campaignKey: activeCampaign, ...(byok ? { byok } : {}) }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        lead?: OutreachLead;
        mode?: "llm" | "heuristic";
        model?: string;
        fallbackReason?: string | null;
        scrapeOk?: boolean;
        error?: string;
      };

      if (!response.ok || !data.ok || !data.lead) {
        setNotice({
          variant: "destructive",
          text: data.error ?? (isZh ? "评估线索失败。" : "Failed to evaluate lead."),
        });
        return { ok: false };
      }

      setLeads((prev) => prev.map((item) => (item.id === leadId ? data.lead! : item)));

      if (showNotice) {
        if (data.mode === "llm") {
          setNotice({
            variant: "default",
            text: isZh
              ? `已完成「${data.lead.companyName}」官网抓取与定制写信（由 AI 模型 ${data.model ?? "LLM"} 生成）。`
              : `Evaluated "${data.lead.companyName}" using AI model (${data.model ?? "LLM"}).`,
          });
        } else {
          setNotice({
            variant: "default",
            text: isZh
              ? `已完成「${data.lead.companyName}」评估，但本次降级为本地启发式模板（原因：${data.fallbackReason ?? "未配置 AI 密钥"}）。`
              : `Evaluated "${data.lead.companyName}" with local heuristic template (${data.fallbackReason ?? "AI unavailable"}).`,
          });
        }
      }

      return {
        ok: true,
        mode: data.mode,
        model: data.model,
        fallbackReason: data.fallbackReason ?? null,
      };
    } catch {
      setNotice({
        variant: "destructive",
        text: isZh ? "评估时网络异常。" : "Network error while evaluating lead.",
      });
      return { ok: false };
    } finally {
      setEvaluatingIds((prev) => {
        const next = new Set(prev);
        next.delete(leadId);
        return next;
      });
    }
  }

  async function handleBatchEvaluate() {
    const queue = pendingEvaluateLeads.slice(0, 15);
    if (queue.length === 0) return;

    setNotice(null);
    setBatchProgress({ current: 0, total: queue.length });

    let llmCount = 0;
    let heuristicCount = 0;
    let failedCount = 0;
    let lastFallbackReason: string | null = null;
    let lastLlmModel = "";

    for (let i = 0; i < queue.length; i += 1) {
      setBatchProgress({ current: i + 1, total: queue.length });
      const res = await evaluateSingleLead(queue[i].id, false);
      if (!res.ok) {
        failedCount += 1;
      } else if (res.mode === "llm") {
        llmCount += 1;
        lastLlmModel = res.model ?? lastLlmModel;
      } else {
        heuristicCount += 1;
        if (res.fallbackReason) {
          lastFallbackReason = res.fallbackReason;
        }
      }
    }

    setBatchProgress(null);

    const summaryPartsZh: string[] = [];
    if (llmCount > 0) summaryPartsZh.push(`AI 模型(${lastLlmModel || "LLM"}) ${llmCount} 家`);
    if (heuristicCount > 0) {
      summaryPartsZh.push(
        `本地规则模板 ${heuristicCount} 家${lastFallbackReason ? `（原因：${lastFallbackReason}）` : ""}`,
      );
    }
    if (failedCount > 0) summaryPartsZh.push(`失败 ${failedCount} 家`);

    setNotice({
      variant: failedCount === queue.length ? "destructive" : "default",
      text: isZh
        ? `批量评估完成（共 ${queue.length} 家）：${summaryPartsZh.join("，")}。`
        : `Batch evaluation finished (${queue.length} leads): ${llmCount} via AI, ${heuristicCount} via heuristic${lastFallbackReason ? ` (${lastFallbackReason})` : ""}${failedCount > 0 ? `, ${failedCount} failed` : ""}.`,
    });
  }

  async function handlePatchLead(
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
  ) {
    const response = await fetch(`/api/outreach/leads/${leadId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = (await response.json()) as {
      ok?: boolean;
      lead?: OutreachLead;
      error?: string;
    };
    if (!response.ok || !data.ok || !data.lead) {
      setNotice({
        variant: "destructive",
        text: data.error ?? (isZh ? "更新线索失败。" : "Could not update lead."),
      });
      return;
    }
    setLeads((prev) => prev.map((item) => (item.id === leadId ? data.lead! : item)));
    if (patch.status && isProcessedLeadStatus(patch.status)) {
      const label = getLeadStatusLabel(patch.status, isZh);
      setNotice({
        variant: "default",
        text: isZh
          ? `已将「${data.lead.companyName}」标记为${label}，已从待处理列表自动隐藏（可在「已隐藏已处理」中随时查看）。`
          : `Marked "${data.lead.companyName}" as ${label} and hid it from the active queue.`,
      });
    } else if (patch.status) {
      const label = getLeadStatusLabel(patch.status, isZh);
      setNotice({
        variant: "default",
        text: isZh
          ? `已将「${data.lead.companyName}」恢复为${label}。`
          : `Moved "${data.lead.companyName}" back to ${label}.`,
      });
    } else {
      setNotice({
        variant: "default",
        text: isZh ? "线索状态/邮件草稿已更新。" : "Lead updated.",
      });
    }
  }

  async function handleConvertLead(leadId: string) {
    const response = await fetch(`/api/outreach/leads/${leadId}/convert`, { method: "POST" });
    const data = (await response.json()) as {
      ok?: boolean;
      lead?: OutreachLead;
      error?: string;
    };
    if (!response.ok || !data.ok || !data.lead) {
      setNotice({
        variant: "destructive",
        text: data.error ?? (isZh ? "转为客户失败。" : "Could not convert lead."),
      });
      return;
    }
    setLeads((prev) => prev.map((item) => (item.id === leadId ? data.lead! : item)));
    setNotice({
      variant: "default",
      text: isZh
        ? `已将「${data.lead.companyName}」转入 ClientFlow 正式客户目录！`
        : `Converted ${data.lead.companyName} into a ClientFlow client.`,
    });
  }

  async function handleDeleteLead(leadId: string) {
    const response = await fetch(`/api/outreach/leads/${leadId}`, { method: "DELETE" });
    if (!response.ok) {
      setNotice({
        variant: "destructive",
        text: isZh ? "删除线索失败。" : "Could not delete lead.",
      });
      return;
    }
    setLeads((prev) => prev.filter((item) => item.id !== leadId));
  }

  function buildImapByokPayload() {
    if (!imapHost.trim() || !imapUser.trim() || !imapPass) {
      return undefined;
    }
    return {
      host: imapHost.trim(),
      port: imapPort,
      user: imapUser.trim(),
      pass: imapPass,
      ...(imapSentMailbox.trim() ? { sentMailbox: imapSentMailbox.trim() } : {}),
    };
  }

  async function handleSyncImap() {
    const imapByok = buildImapByokPayload();
    if (!serverImapConfigured && !imapByok) {
      setShowImapSettings(true);
      setNotice({
        variant: "destructive",
        text: isZh
          ? "尚未配置服务端 IMAP 环境变量，请在下方展开「IMAP 设置」填入邮箱地址与授权码后再同步。"
          : "IMAP credentials not configured yet. Enter your IMAP email & app password below.",
      });
      return;
    }

    setIsSyncingImap(true);
    setNotice(null);
    try {
      const response = await fetch("/api/outreach/imap/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ daysBack: 180, syncInbox: true, ...(imapByok ? { imapByok } : {}) }),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        mailbox?: string;
        fetchedCount?: number;
        syncedCount?: number;
        records?: OutreachSentRecord[];
        repliedCount?: number;
        bouncedCount?: number;
        leads?: OutreachLead[];
        error?: string;
      };

      if (!response.ok || !data.ok) {
        setNotice({
          variant: "destructive",
          text: data.error ?? (isZh ? "IMAP 同步失败。" : "IMAP sync failed."),
        });
        return;
      }

      if (data.records) {
        setSentRecords(data.records);
      }
      if (data.leads) {
        setLeads(data.leads);
      }

      const inboxSummaryZh =
        (data.repliedCount ?? 0) > 0 || (data.bouncedCount ?? 0) > 0
          ? `；收件箱自动识别回复 ${data.repliedCount ?? 0} 条、退信 ${data.bouncedCount ?? 0} 条`
          : "；已扫描收件箱回复/退信信号";
      const inboxSummaryEn =
        (data.repliedCount ?? 0) > 0 || (data.bouncedCount ?? 0) > 0
          ? `; INBOX auto-marked ${data.repliedCount ?? 0} replied, ${data.bouncedCount ?? 0} bounced`
          : "; INBOX checked for replies/bounces";

      setNotice({
        variant: "default",
        text: isZh
          ? `已从邮箱「${data.mailbox ?? "Sent"}」只读扫描 ${data.fetchedCount ?? 0} 封已发送邮件，成功同步 ${data.syncedCount ?? 0} 条发信防重记录${inboxSummaryZh}。`
          : `Synced ${data.syncedCount ?? 0} recipient records from read-only folder "${data.mailbox ?? "Sent"}" (${data.fetchedCount ?? 0} messages scanned)${inboxSummaryEn}.`,
      });
    } catch {
      setNotice({
        variant: "destructive",
        text: isZh ? "同步 IMAP 时发生网络异常。" : "Network error during IMAP sync.",
      });
    } finally {
      setIsSyncingImap(false);
    }
  }

  async function handleCheckDuplicate(params: {
    leadId: string;
    recipientEmail: string;
    normalizedDomain: string;
  }): Promise<DuplicateCheckResult> {
    const imapByok = buildImapByokPayload();
    try {
      const response = await fetch("/api/outreach/check-duplicate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...params,
          ...(imapByok ? { imapByok } : {}),
        }),
      });
      const data = (await response.json()) as DuplicateCheckResult & {
        newlyCachedRecords?: OutreachSentRecord[];
      };

      if (!response.ok || !data.ok) {
        return {
          ok: false,
          hasDuplicates: false,
          hasExactEmailMatch: false,
          hasDomainMatch: false,
          imapConfigured: false,
          imapChecked: false,
          imapError: data.error ?? null,
          matches: [],
          error: data.error ?? (isZh ? "防重接口返回异常。" : "Duplicate check failed."),
        };
      }

      if (data.newlyCachedRecords && data.newlyCachedRecords.length > 0) {
        setSentRecords((prev) => mergeSentRecordsList(prev, data.newlyCachedRecords));
      }

      return data;
    } catch {
      return {
        ok: false,
        hasDuplicates: false,
        hasExactEmailMatch: false,
        hasDomainMatch: false,
        imapConfigured: false,
        imapChecked: false,
        imapError: isZh ? "网络异常，未能完成实时防重检查。" : "Network error checking duplicates.",
        matches: [],
        error: isZh ? "网络异常，未能完成实时防重检查。" : "Network error checking duplicates.",
      };
    }
  }

  async function handleRecordFoxmailLaunch(params: {
    recipientEmail: string;
    normalizedDomain: string;
    subject: string;
  }) {
    try {
      const response = await fetch("/api/outreach/launch-log", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(params),
      });
      const data = (await response.json()) as {
        ok?: boolean;
        record?: OutreachSentRecord | null;
      };
      if (response.ok && data.ok && data.record) {
        setSentRecords((prev) => mergeSentRecordsList(prev, [data.record!]));
      }
    } catch {
      // 忽略本地唤起日志写入网络错误
    }
  }

  return (
    <div className="space-y-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-2">
          <div className="inline-flex items-center gap-1.5 rounded-full border bg-muted/50 px-2.5 py-0.5 text-xs font-medium">
            <UserCheck className="size-3.5" aria-hidden="true" />
            {isZh ? "个人正式版专属 · 客户演示站完全不可见" : "Personal Workspace Only"}
          </div>
          <h1 className="text-3xl font-semibold tracking-tight">
            {isZh ? "外联拓客与 Foxmail 工作台" : "Lead Outreach & Foxmail Workbench"}
          </h1>
          <p className="text-muted-foreground">
            {isZh
              ? "自动发现设计机构官网、批量导入 Clutch/Apollo 线索、AI 评估适配度并一键唤起本地 Foxmail 发送定制开发信。"
              : "Discover design agencies automatically, import Clutch or Apollo lists, score fit with AI, and open tailored emails directly in Foxmail."}
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setShowProfilePanel((prev) => !prev)}
          className="gap-1.5"
        >
          {showProfilePanel ? (
            <ChevronUp className="size-4" aria-hidden="true" />
          ) : (
            <ChevronDown className="size-4" aria-hidden="true" />
          )}
          {isZh ? "我的开发者画像" : "My Developer Profile"}
        </Button>
      </header>

      {notice ? (
        <Alert variant={notice.variant} role="status">
          <AlertTitle>
            {notice.variant === "destructive"
              ? isZh
                ? "操作提示"
                : "Error"
              : isZh
                ? "已完成"
                : "Success"}
          </AlertTitle>
          <AlertDescription>{notice.text}</AlertDescription>
        </Alert>
      ) : null}

      {pendingBatchParam ? (
        <Alert className="border-primary/40 bg-primary/5">
          <Bookmark className="size-4" aria-hidden="true" />
          <AlertTitle>
            {isZh ? "检测到来自浏览器书签的整页采集数据！" : "Bookmarklet batch ready to import"}
          </AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <span>
              {isZh
                ? "点击右侧按钮即可将刚刚采集的机构一次性去重入库。"
                : "Click to import the agencies captured from your browser tab."}
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                disabled={isImporting}
                onClick={() => void handleImportBookmarkletHash()}
              >
                {isImporting
                  ? isZh
                    ? "正在导入…"
                    : "Importing…"
                  : isZh
                    ? "确认导入线索池"
                    : "Confirm Import"}
              </Button>
              <Button type="button" variant="ghost" size="sm" onClick={clearBatchHash}>
                {isZh ? "忽略" : "Dismiss"}
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      {/* 顶部多战役 / ICP 切换器 */}
      <Card>
        <CardContent className="space-y-3 py-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">
                {isZh ? "当前外联战役 / ICP 模板" : "Active Outreach Campaign / ICP"}
              </p>
              <p className="text-xs text-muted-foreground">
                {isZh ? activeCampaignConfig.descriptionZh : activeCampaignConfig.descriptionEn}
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {OUTREACH_CAMPAIGN_KEYS.map((key) => {
              const cfg = OUTREACH_CAMPAIGNS[key];
              const isActive = key === activeCampaign;
              return (
                <Button
                  key={key}
                  type="button"
                  size="sm"
                  variant={isActive ? "default" : "outline"}
                  onClick={() => void handleSwitchCampaign(key)}
                >
                  {isZh ? cfg.labelZh : cfg.labelEn}
                </Button>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* 顶部统计指标 */}
      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          label={isZh ? "待处理线索" : "Pending leads"}
          value={metrics.pending}
          hint={
            metrics.processed > 0
              ? isZh
                ? `总计 ${metrics.total} · 已隐藏已处理 ${metrics.processed}`
                : `${metrics.total} total · ${metrics.processed} processed hidden`
              : undefined
          }
        />
        <StatCard
          label={isZh ? "待处理高匹配" : "Pending strong fit"}
          value={metrics.strongFit}
          tone="text-emerald-600 dark:text-emerald-400"
          hint={
            metrics.followUpDue > 0
              ? isZh
                ? `今日到期跟进 ${metrics.followUpDue} 条`
                : `${metrics.followUpDue} follow-ups due today`
              : undefined
          }
        />
        <StatCard
          label={isZh ? "已发送邮件" : "Emails sent"}
          value={metrics.sent}
          hint={
            isZh
              ? `今日已发 ${metrics.sentToday} / 建议单日 ≤ 25${metrics.bounced > 0 ? ` · 退信 ${metrics.bounced}` : ""}`
              : `${metrics.sentToday} sent today (cap ≤ 25/day)${metrics.bounced > 0 ? ` · ${metrics.bounced} bounced` : ""}`
          }
        />
        <StatCard
          label={isZh ? "已回复 / 转客户" : "Replied / Converted"}
          value={metrics.converted}
          tone="text-primary"
        />
      </section>

      {/* 个人开发者画像配置 */}
      {showProfilePanel ? (
        <Card>
          <CardHeader>
            <CardTitle>
              <h2>
                {isZh
                  ? "我的独立开发者画像（用于 AI 打分与写信）"
                  : "Developer Positioning Profile"}
              </h2>
            </CardTitle>
            <CardDescription>
              {isZh
                ? "配置一次即可：AI 会根据你的技术栈和理想客户标准判断对方是否适合你，并自动带上你的作品集与签名。"
                : "Configured once: AI uses your stack, portfolio, and criteria to score agencies and write tailored outreach emails."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form onSubmit={(e) => void handleSaveProfile(e)} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-name">{isZh ? "发件人署名" : "Sender name"}</Label>
                  <Input
                    id="prof-name"
                    placeholder="Alex / Xiaoming"
                    value={profile.senderName}
                    onChange={(e) => setProfile({ ...profile, senderName: e.target.value })}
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
                    onChange={(e) => setProfile({ ...profile, portfolioUrl: e.target.value })}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="prof-headline">{isZh ? "个人定位标题" : "Headline"}</Label>
                  <Input
                    id="prof-headline"
                    value={profile.headline}
                    onChange={(e) => setProfile({ ...profile, headline: e.target.value })}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="prof-lang">
                    {isZh ? "生成开发信默认语言" : "Outreach email language"}
                  </Label>
                  <select
                    id="prof-lang"
                    value={profile.emailLanguage}
                    onChange={(e) =>
                      setProfile({ ...profile, emailLanguage: e.target.value as "en" | "zh" })
                    }
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
                  >
                    <option value="en">
                      {isZh
                        ? "英文（适合海外 Clutch 机构）"
                        : "English (recommended for overseas agencies)"}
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
                  onChange={(e) => setProfile({ ...profile, skills: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-criteria">
                  {isZh ? "理想客户筛选标准" : "Ideal agency criteria"}
                </Label>
                <Textarea
                  id="prof-criteria"
                  rows={2}
                  value={profile.idealClientCriteria}
                  onChange={(e) => setProfile({ ...profile, idealClientCriteria: e.target.value })}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="prof-sig">
                  {isZh ? "邮件签名（可选）" : "Email signature (optional)"}
                </Label>
                <Textarea
                  id="prof-sig"
                  rows={2}
                  placeholder={"Best,\nXiaoming\nhttps://chengxiaoming.dev"}
                  value={profile.emailSignature}
                  onChange={(e) => setProfile({ ...profile, emailSignature: e.target.value })}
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
          </CardContent>
        </Card>
      ) : null}

      {/* 三合一线索采集面板 */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle>
                <h2>{isZh ? "1. 自动采集与导入供应商线索" : "1. Acquire Agency Leads"}</h2>
              </CardTitle>
              <CardDescription>
                {isZh
                  ? "支持官方搜索/地图 API 自动拉取、批量网址或 Apollo CSV 导入、以及 Clutch 整页一键书签，入库自动按域名去重。"
                  : "Pull leads via search/maps APIs, upload Apollo CSVs or bulk URLs, or capture an entire Clutch directory page in one click."}
              </CardDescription>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={activeTab === "discover" ? "default" : "outline"}
                onClick={() => setActiveTab("discover")}
                className="gap-1.5"
              >
                <Globe className="size-3.5" aria-hidden="true" />
                {isZh ? "API 自动发现" : "API Discovery"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeTab === "import" ? "default" : "outline"}
                onClick={() => setActiveTab("import")}
                className="gap-1.5"
              >
                <FileSpreadsheet className="size-3.5" aria-hidden="true" />
                {isZh ? "批量 URL / CSV" : "Bulk URL / CSV"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={activeTab === "bookmarklet" ? "default" : "outline"}
                onClick={() => setActiveTab("bookmarklet")}
                className="gap-1.5"
              >
                <Bookmark className="size-3.5" aria-hidden="true" />
                {isZh ? "Clutch 整页书签" : "Clutch Bookmarklet"}
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent>
          {activeTab === "discover" ? (
            <form onSubmit={(e) => void handleDiscover(e)} className="space-y-4">
              <div className="flex flex-wrap gap-2">
                {activeCampaignConfig.discoveryPresets.map((preset) => (
                  <Button
                    key={preset.query}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setDiscoveryQuery(preset.query)}
                  >
                    {isZh ? preset.labelZh : preset.labelEn}
                  </Button>
                ))}
              </div>

              <div className="grid gap-4 sm:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="disc-provider">{isZh ? "发现引擎" : "Provider"}</Label>
                  <select
                    id="disc-provider"
                    value={provider}
                    onChange={(e) => setProvider(e.target.value as DiscoveryProvider)}
                    className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 text-sm shadow-xs"
                  >
                    <option value="serper">
                      Serper (Google){discoveryStatus.serper ? " ✓" : ""}
                    </option>
                    <option value="tavily">Tavily{discoveryStatus.tavily ? " ✓" : ""}</option>
                    <option value="google_places">
                      Google Places{discoveryStatus.google_places ? " ✓" : ""}
                    </option>
                  </select>
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="disc-query">{isZh ? "搜索关键词" : "Search query"}</Label>
                  <Input
                    id="disc-query"
                    required
                    value={discoveryQuery}
                    onChange={(e) => setDiscoveryQuery(e.target.value)}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="disc-location">{isZh ? "目标城市 / 地区" : "Location"}</Label>
                  <Input
                    id="disc-location"
                    placeholder="London / New York"
                    value={discoveryLocation}
                    onChange={(e) => setDiscoveryLocation(e.target.value)}
                  />
                </div>
              </div>

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="disc-limit">{isZh ? "单次拉取上限" : "Max results"}</Label>
                  <Input
                    id="disc-limit"
                    type="number"
                    min={5}
                    max={30}
                    value={discoveryLimit}
                    onChange={(e) => setDiscoveryLimit(Number(e.target.value) || 15)}
                  />
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="disc-key">
                    {discoveryStatus[provider]
                      ? isZh
                        ? "临时 API Key（服务端已配置，留空即可）"
                        : "API Key override (server key configured)"
                      : isZh
                        ? "API Key（暂未配置服务端环境变量，可在此临时粘贴）"
                        : "API Key (leave empty if configured in Vercel env)"}
                  </Label>
                  <Input
                    id="disc-key"
                    type="password"
                    autoComplete="off"
                    placeholder={
                      discoveryStatus[provider]
                        ? "••••••••"
                        : "Paste Serper / Tavily / Places key..."
                    }
                    value={discoveryApiKey}
                    onChange={(e) => setDiscoveryApiKey(e.target.value)}
                  />
                </div>
              </div>

              <Button type="submit" disabled={isDiscovering}>
                {isDiscovering
                  ? isZh
                    ? "正在发现机构…"
                    : "Discovering…"
                  : isZh
                    ? "自动发现并去重入库"
                    : "Discover & Import Leads"}
              </Button>
            </form>
          ) : null}

          {activeTab === "import" ? (
            <div className="grid gap-6 lg:grid-cols-2">
              <div className="space-y-3">
                <Label htmlFor="bulk-urls">
                  {isZh
                    ? "批量粘贴机构网址（每行一个 URL，或「机构名 | URL | 邮箱」）"
                    : "Paste agency URLs (one per line, or 'Name | URL | Email')"}
                </Label>
                <Textarea
                  id="bulk-urls"
                  rows={6}
                  placeholder={
                    "https://studio-alpha.co.uk\nNorth Design | https://northdesign.io | hello@northdesign.io"
                  }
                  value={bulkUrlsText}
                  onChange={(e) => setBulkUrlsText(e.target.value)}
                />
                <Button
                  type="button"
                  disabled={isImporting || !bulkUrlsText.trim()}
                  onClick={() => {
                    void submitImport({ mode: "urls", text: bulkUrlsText }).then((ok) => {
                      if (ok) setBulkUrlsText("");
                    });
                  }}
                >
                  {isZh ? "解析并批量入库" : "Import URLs"}
                </Button>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="csv-import">
                    {isZh ? "Apollo / Hunter CSV 导入" : "Apollo / Hunter CSV import"}
                  </Label>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(e) => void handleCsvFileChange(e)}
                    className="text-xs text-muted-foreground file:mr-2 file:rounded file:border file:bg-muted file:px-2 file:py-1 file:text-xs"
                  />
                </div>
                <Textarea
                  id="csv-import"
                  rows={6}
                  placeholder={
                    "Company,Website,Email,Location,# Employees\nStudio Beta,https://studiobeta.com,hi@studiobeta.com,Berlin,12"
                  }
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={isImporting || !csvText.trim()}
                  onClick={() => {
                    void submitImport({ mode: "csv", csv: csvText }).then((ok) => {
                      if (ok) setCsvText("");
                    });
                  }}
                >
                  {isZh ? "导入 CSV 线索" : "Import CSV"}
                </Button>
              </div>
            </div>
          ) : null}

          {activeTab === "bookmarklet" ? (
            <div className="space-y-4">
              <div className="rounded-lg border bg-muted/20 p-4 text-sm">
                <p className="font-medium">
                  {isZh
                    ? "Clutch 列表页「整页一键采集」用法（3 步）："
                    : "3-step Clutch Directory Capture:"}
                </p>
                <ol className="mt-2 list-decimal space-y-1 pl-5 text-muted-foreground">
                  <li>
                    {isZh
                      ? "把下方蓝色按钮直接拖到浏览器「书签栏」（或点击右侧复制脚本手动新建书签）。"
                      : "Drag the button below to your browser bookmarks bar (or copy the script into a bookmark)."}
                  </li>
                  <li>
                    {isZh
                      ? "在浏览器打开 Clutch 榜单页（例如 https://clutch.co/agencies/digital-design）或任意设计机构官网。"
                      : "Open a Clutch directory page or any agency homepage in your browser."}
                  </li>
                  <li>
                    {isZh
                      ? "点一下书签：自动提取整页所有机构官网外链与地区/人数，跳转回本页一键确认入库！"
                      : "Click the bookmark: it extracts all agency links on that page and opens ClientFlow to import them."}
                  </li>
                </ol>
                <p className="mt-2 text-xs text-muted-foreground">
                  {isZh
                    ? "提示：采集前建议先关闭当前页的浏览器自动翻译以保留英文原名；导入时会自动比对 Foxmail 已发送记录并跳过已联系过的机构；重复采集同一列表页会自动补全缺失地区且不产生重复记录。"
                    : "Tip: disable browser auto-translation before capturing to keep original agency names; imports automatically match Foxmail Sent history and skip already-contacted agencies while enriching missing locations."}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <a
                  ref={setBookmarkletLinkNode}
                  href="#bookmarklet"
                  onClick={(e) => e.preventDefault()}
                  className="inline-flex cursor-grab items-center gap-1.5 rounded-md bg-primary px-3 py-2 text-sm font-medium text-primary-foreground shadow-xs"
                >
                  <Bookmark className="size-4" aria-hidden="true" />
                  {isZh ? "采集本页机构到 ClientFlow" : "Capture Agencies to ClientFlow"}
                </a>

                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    if (navigator.clipboard?.writeText) {
                      void navigator.clipboard.writeText(bookmarkletCode);
                      setBookmarkletCopied(true);
                      setTimeout(() => setBookmarkletCopied(false), 1800);
                    }
                  }}
                  className="gap-1.5"
                >
                  {bookmarkletCopied ? (
                    <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
                  ) : (
                    <Copy className="size-3.5" aria-hidden="true" />
                  )}
                  {isZh ? "复制书签脚本代码" : "Copy bookmarklet code"}
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>

      {/* 线索池、AI 批量评估与 Foxmail 发信区 */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <h2 className="text-xl font-semibold tracking-tight">
              {isZh ? "2. AI 适配度评估与 Foxmail 发信池" : "2. AI Fit Scoring & Foxmail Queue"}
            </h2>
            <p className="text-xs text-muted-foreground">
              {serverAiConfigured
                ? isZh
                  ? "已连接个人正式版 AI 接口：将自动抓取机构官网、提取邮箱并撰写定制开发信。"
                  : "Server AI key active: scrapes each agency site, extracts emails, and writes tailored pitches."
                : isZh
                  ? "当前未配置 AI_API_KEY，将自动使用内置启发式评估器（也可点击右侧临时填入 BYOK Key）。"
                  : "No server AI_API_KEY configured — using heuristic evaluator (or configure BYOK on the right)."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sentRecords.length > 0 ? (
              <span className="rounded-full border bg-muted/40 px-2.5 py-1 text-[11px] text-muted-foreground tabular-nums">
                {isZh
                  ? `已同步 ${sentRecords.length} 条防重记录`
                  : `${sentRecords.length} sent guarded`}
              </span>
            ) : null}

            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isSyncingImap}
              onClick={() => void handleSyncImap()}
              className="gap-1.5"
            >
              <RefreshCw
                className={cn("size-3.5", isSyncingImap && "animate-spin")}
                aria-hidden="true"
              />
              {isSyncingImap
                ? isZh
                  ? "同步已发送中…"
                  : "Syncing Sent…"
                : isZh
                  ? "同步 Foxmail 已发送 (IMAP)"
                  : "Sync Sent (IMAP)"}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowImapSettings((prev) => !prev)}
              className="gap-1.5"
            >
              <Settings2 className="size-3.5" aria-hidden="true" />
              {isZh ? "IMAP 设置" : "IMAP Settings"}
            </Button>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setShowAiByok((prev) => !prev)}
            >
              {isZh ? "AI Key (BYOK)" : "AI Key (BYOK)"}
            </Button>

            <Button
              type="button"
              size="sm"
              disabled={batchProgress !== null || pendingEvaluateLeads.length === 0}
              onClick={() => void handleBatchEvaluate()}
              className="gap-1.5"
            >
              <Sparkles className="size-3.5" aria-hidden="true" />
              {batchProgress
                ? isZh
                  ? `批量评估中 (${batchProgress.current}/${batchProgress.total})…`
                  : `Evaluating (${batchProgress.current}/${batchProgress.total})…`
                : isZh
                  ? `批量 AI 评估待处理 (${pendingEvaluateLeads.length})`
                  : `Batch Evaluate (${pendingEvaluateLeads.length})`}
            </Button>
          </div>
        </div>

        {showImapSettings ? (
          <Card size="sm">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                {isZh
                  ? "IMAP 只读连接配置（核对 Foxmail 真实「已发送」文件夹）"
                  : "Read-Only IMAP Settings (Sent Folder Sync & Live Guard)"}
              </CardTitle>
              <CardDescription className="text-xs">
                {serverImapConfigured
                  ? isZh
                    ? "服务端已配置 OUTREACH_IMAP_* 环境变量，可直接点「同步 Foxmail 已发送」；若需临时切换其他邮箱，可在下方覆盖。"
                    : "Server OUTREACH_IMAP_* env vars are active. Leave fields empty or fill below to override for this session."
                  : isZh
                    ? "仅以 IMAP EXAMINE 只读模式扫描收件人、主题与日期（绝不读取邮件正文）。QQ/Foxmail/163 邮箱请填写「IMAP 授权码」而非登录密码（仅存当前页面内存）。"
                    : "Uses strict read-only EXAMINE mode (metadata only, never reads email body). Enter your IMAP app password / auth code in session memory."}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              <div className="flex flex-wrap gap-1.5">
                {IMAP_PRESETS.map((preset) => (
                  <Button
                    key={preset.host}
                    type="button"
                    size="sm"
                    variant={imapHost === preset.host ? "default" : "outline"}
                    onClick={() => {
                      setImapHost(preset.host);
                      setImapPort(preset.port);
                    }}
                  >
                    {isZh ? preset.labelZh : preset.labelEn}
                  </Button>
                ))}
              </div>

              <div className="grid gap-3 sm:grid-cols-5">
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="imap-host">{isZh ? "IMAP 服务器" : "IMAP Host"}</Label>
                  <Input
                    id="imap-host"
                    value={imapHost}
                    onChange={(e) => setImapHost(e.target.value)}
                    placeholder="imap.qq.com"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="imap-port">{isZh ? "端口" : "Port"}</Label>
                  <Input
                    id="imap-port"
                    type="number"
                    value={imapPort}
                    onChange={(e) => setImapPort(Number(e.target.value) === 143 ? 143 : 993)}
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="imap-user">{isZh ? "邮箱账号" : "Email Address"}</Label>
                  <Input
                    id="imap-user"
                    type="email"
                    value={imapUser}
                    onChange={(e) => setImapUser(e.target.value)}
                    placeholder="contact@chengxiaoming.dev"
                  />
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1 sm:col-span-2">
                  <Label htmlFor="imap-pass">
                    {isZh ? "IMAP 授权码 / 应用密码（仅内存）" : "IMAP Auth Code / App Password"}
                  </Label>
                  <Input
                    id="imap-pass"
                    type="password"
                    autoComplete="off"
                    value={imapPass}
                    onChange={(e) => setImapPass(e.target.value)}
                    placeholder="••••••••"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="imap-sent-box">
                    {isZh ? "已发送文件夹名（可选，默认自动探测）" : "Sent Folder (optional)"}
                  </Label>
                  <Input
                    id="imap-sent-box"
                    value={imapSentMailbox}
                    onChange={(e) => setImapSentMailbox(e.target.value)}
                    placeholder={isZh ? "留空自动探测 \\Sent" : "Auto-detect \\Sent"}
                  />
                </div>
              </div>

              <Button
                type="button"
                size="sm"
                disabled={isSyncingImap}
                onClick={() => void handleSyncImap()}
              >
                {isSyncingImap
                  ? isZh
                    ? "正在只读扫描…"
                    : "Scanning Sent…"
                  : isZh
                    ? "立即只读同步已发送邮件"
                    : "Sync Sent Mailbox Now"}
              </Button>
            </CardContent>
          </Card>
        ) : null}

        {showAiByok ? (
          <Card size="sm">
            <CardContent className="grid gap-3 pt-4 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="outreach-ai-key">
                  {isZh ? "AI API Key（仅内存）" : "AI API Key"}
                </Label>
                <Input
                  id="outreach-ai-key"
                  type="password"
                  placeholder="sk-..."
                  value={aiApiKey}
                  onChange={(e) => setAiApiKey(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="outreach-ai-url">Base URL (HTTPS)</Label>
                <Input
                  id="outreach-ai-url"
                  value={aiBaseUrl}
                  onChange={(e) => setAiBaseUrl(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="outreach-ai-model">{isZh ? "模型名称" : "Model"}</Label>
                <Input
                  id="outreach-ai-model"
                  value={aiModel}
                  onChange={(e) => setAiModel(e.target.value)}
                />
              </div>
            </CardContent>
          </Card>
        ) : null}

        {/* 筛选与搜索栏 */}
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: "pending",
                    zh: `待处理 (${statusCounts.pending})`,
                    en: `Pending (${statusCounts.pending})`,
                  },
                  {
                    id: "follow_up_due",
                    zh: `待跟进 (${statusCounts.followUpDue})`,
                    en: `Follow-up due (${statusCounts.followUpDue})`,
                  },
                  {
                    id: "has_email",
                    zh: `已有邮箱 (${statusCounts.hasEmail})`,
                    en: `Has email (${statusCounts.hasEmail})`,
                  },
                  {
                    id: "high_fit",
                    zh: `高匹配推荐 (${statusCounts.highFit})`,
                    en: `Strong fit (${statusCounts.highFit})`,
                  },
                  {
                    id: "send_now",
                    zh: nowMs !== null ? `适合现在发送 (${sendNowIds.size})` : "适合现在发送",
                    en:
                      nowMs !== null ? `Best to send now (${sendNowIds.size})` : "Best to send now",
                  },
                  {
                    id: "new",
                    zh: `待评估 (${statusCounts.newCount})`,
                    en: `New (${statusCounts.newCount})`,
                  },
                  {
                    id: "evaluated",
                    zh: `已评估 (${statusCounts.evaluated})`,
                    en: `Evaluated (${statusCounts.evaluated})`,
                  },
                ] as const
              ).map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={statusFilter === item.id ? "default" : "outline"}
                  onClick={() => setStatusFilter(item.id)}
                >
                  {isZh ? item.zh : item.en}
                </Button>
              ))}

              {statusCounts.processed > 0 || showProcessedFilters ? (
                <Button
                  type="button"
                  size="sm"
                  variant={showProcessedFilters ? "secondary" : "ghost"}
                  onClick={() => {
                    if (showProcessedFilters) {
                      setShowProcessedFilters(false);
                      if (PROCESSED_FILTER_SET.has(statusFilter)) {
                        setStatusFilter("pending");
                      }
                    } else {
                      setShowProcessedFilters(true);
                      setStatusFilter("processed");
                    }
                  }}
                  className="gap-1.5 text-muted-foreground hover:text-foreground"
                >
                  {showProcessedFilters ? (
                    <Eye className="size-3.5" aria-hidden="true" />
                  ) : (
                    <EyeOff className="size-3.5" aria-hidden="true" />
                  )}
                  {showProcessedFilters
                    ? isZh
                      ? `隐藏已处理 (${statusCounts.processed})`
                      : `Hide processed (${statusCounts.processed})`
                    : isZh
                      ? `已隐藏已处理 (${statusCounts.processed})`
                      : `Hidden processed (${statusCounts.processed})`}
                </Button>
              ) : null}
            </div>

            <div className="relative w-full sm:w-64">
              <Search
                className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                aria-label={isZh ? "搜索机构或域名" : "Search agencies"}
                placeholder={isZh ? "搜索机构名、域名或邮箱..." : "Search agency, domain, email..."}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="pl-8"
              />
            </div>
          </div>

          {showProcessedFilters ? (
            <div className="flex flex-wrap items-center gap-1.5 rounded-lg border bg-muted/30 px-3 py-2">
              <span className="mr-1 text-xs font-medium text-muted-foreground">
                {isZh ? "已处理记录（默认隐藏）：" : "Processed leads (hidden by default):"}
              </span>
              {(
                [
                  {
                    id: "processed",
                    zh: `全部已处理 (${statusCounts.processed})`,
                    en: `All processed (${statusCounts.processed})`,
                  },
                  {
                    id: "sent",
                    zh: `已发送 (${statusCounts.sent})`,
                    en: `Sent (${statusCounts.sent})`,
                  },
                  {
                    id: "replied",
                    zh: `已回复 (${statusCounts.replied})`,
                    en: `Replied (${statusCounts.replied})`,
                  },
                  {
                    id: "bounced",
                    zh: `已退信 (${statusCounts.bounced})`,
                    en: `Bounced (${statusCounts.bounced})`,
                  },
                  {
                    id: "converted",
                    zh: `已转客户 (${statusCounts.converted})`,
                    en: `Converted (${statusCounts.converted})`,
                  },
                  {
                    id: "skipped",
                    zh: `已跳过 (${statusCounts.skipped})`,
                    en: `Skipped (${statusCounts.skipped})`,
                  },
                  {
                    id: "all",
                    zh: `全部含待处理 (${statusCounts.total})`,
                    en: `All including pending (${statusCounts.total})`,
                  },
                ] as const
              ).map((item) => (
                <Button
                  key={item.id}
                  type="button"
                  size="sm"
                  variant={statusFilter === item.id ? "default" : "outline"}
                  onClick={() => setStatusFilter(item.id)}
                  className="h-7 px-2.5 text-xs"
                >
                  {isZh ? item.zh : item.en}
                </Button>
              ))}
            </div>
          ) : null}
        </div>

        {filteredLeads.length === 0 ? (
          <Card>
            <CardContent className="space-y-3 py-10 text-center text-sm text-muted-foreground">
              <p>
                {leads.length === 0
                  ? isZh
                    ? "暂无线索。请在上方使用「API 自动发现」、CSV 导入或 Clutch 整页书签添加首批设计机构。"
                    : "No leads yet. Use API Discovery, CSV import, or the Clutch Bookmarklet above to add agencies."
                  : hiddenSearchMatchCount > 0
                    ? isZh
                      ? `当前待处理列表中未找到匹配项，但在已隐藏的已处理记录中有 ${hiddenSearchMatchCount} 条匹配。`
                      : `No pending leads match your search, but ${hiddenSearchMatchCount} processed lead(s) match.`
                    : !searchQuery.trim() &&
                        !PROCESSED_FILTER_SET.has(statusFilter) &&
                        statusCounts.pending === 0 &&
                        statusCounts.processed > 0
                      ? isZh
                        ? `当前批次线索已全部处理完成（已自动隐藏 ${statusCounts.processed} 条已发送 / 已跳过 / 已回复 / 已转客户记录），可直接导入下一批新客户。`
                        : `All leads in this batch are done (${statusCounts.processed} sent / skipped / replied / converted leads are hidden). Ready to import your next batch.`
                      : isZh
                        ? "当前筛选条件下暂无匹配的线索。"
                        : "No leads match your current filter."}
              </p>

              {hiddenSearchMatchCount > 0 ? (
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setShowProcessedFilters(true);
                      setStatusFilter("processed");
                    }}
                  >
                    {isZh
                      ? `查看已处理中的匹配项 (${hiddenSearchMatchCount})`
                      : `View matches in processed (${hiddenSearchMatchCount})`}
                  </Button>
                </div>
              ) : !searchQuery.trim() &&
                !PROCESSED_FILTER_SET.has(statusFilter) &&
                statusCounts.pending === 0 &&
                statusCounts.processed > 0 ? (
                <div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setShowProcessedFilters(true);
                      setStatusFilter("processed");
                    }}
                  >
                    {isZh
                      ? `查看已处理记录 (${statusCounts.processed})`
                      : `View processed leads (${statusCounts.processed})`}
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-3">
            {filteredLeads.map((lead) => (
              <OutreachLeadCard
                key={lead.id}
                lead={lead}
                sentRecords={sentRecords}
                nowMs={nowMs}
                userTimeZone={userTimeZone}
                emailLanguage={profile.emailLanguage}
                emailSignature={profile.emailSignature}
                isEvaluating={evaluatingIds.has(lead.id)}
                onEvaluate={async (leadId) => {
                  await evaluateSingleLead(leadId, true);
                }}
                onPatch={handlePatchLead}
                onConvert={handleConvertLead}
                onDelete={handleDeleteLead}
                onCheckDuplicate={handleCheckDuplicate}
                onRecordFoxmailLaunch={handleRecordFoxmailLaunch}
                onNotice={(text) => setNotice({ variant: "default", text })}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function StatCard({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: number;
  tone?: string;
  hint?: string;
}) {
  return (
    <Card size="sm">
      <CardHeader>
        <CardDescription>{label}</CardDescription>
        <CardTitle className={cn("text-2xl font-semibold tabular-nums", tone)}>{value}</CardTitle>
        {hint ? <p className="text-[11px] text-muted-foreground tabular-nums">{hint}</p> : null}
      </CardHeader>
    </Card>
  );
}
