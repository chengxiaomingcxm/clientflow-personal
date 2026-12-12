"use client";

import {
  Archive,
  Bookmark,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  Filter,
  Mail,
  MessageSquarePlus,
  Plus,
  RefreshCw,
  Search,
  Send,
  Settings2,
  Sparkles,
  UserCheck,
} from "lucide-react";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import { useLocale } from "@/components/i18n/locale-provider";
import { OutreachAcquirePanel } from "@/components/outreach/outreach-acquire-panel";
import {
  OutreachLeadCard,
  type DuplicateCheckResult,
} from "@/components/outreach/outreach-lead-card";
import {
  OutreachSettingsDrawer,
  type SettingsDrawerTab,
} from "@/components/outreach/outreach-settings-drawer";
import { useClientClock } from "@/components/outreach/use-client-clock";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { buildClutchBookmarkletCode } from "@/lib/outreach/bookmarklet";
import {
  getCampaignConfig,
  getLinkedInSynergyState,
  isLeadFollowUpDue,
  isRoleBasedEmail,
  normalizeCampaignKey,
  OUTREACH_CAMPAIGN_KEYS,
  OUTREACH_CAMPAIGNS,
} from "@/lib/outreach/campaigns";
import type { DiscoveryProvider, DiscoveryProviderStatus } from "@/lib/outreach/discovery";
import type { OutreachSentRecord, SkippedAlreadySentLead } from "@/lib/outreach/duplicate-guard";
import {
  buildApolloEnrichmentCsv,
  buildInstantlyCampaignCsv,
  downloadCsvFile,
  selectLeadsForApolloEnrichment,
  selectLeadsForInstantlyExport,
} from "@/lib/outreach/export";
import type { OutreachLead, OutreachProfile } from "@/lib/outreach/queries";
import { getSendTimeRecommendation } from "@/lib/outreach/timezone";
import { cn } from "@/lib/utils";
import type { OutreachCampaignKey, OutreachLeadStatus } from "@/types/database";

type WorkbenchTab = "today" | "triage" | "acquire" | "archive";
type TodaySubQueue = "ready_to_send" | "follow_up" | "linkedin";
type TriageFilter = "all_pending" | "new" | "missing_personal_email" | "low_fit" | "evaluated";
type ArchiveFilter = "processed" | "replied" | "sent" | "bounced" | "converted" | "skipped" | "all";
type CampaignScope = "active" | "all";

const PROCESSED_STATUSES = new Set<OutreachLeadStatus>([
  "sent",
  "replied",
  "bounced",
  "converted",
  "skipped",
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

/**
 * 为「今日执行 · 待发首封」队列计算优先级：已评估且有个人邮箱的高分机构优先置顶。
 */
function scoreLeadExecutionPriority(lead: OutreachLead): number {
  let score = 0;
  if (lead.status === "evaluated") score += 400;
  const email = lead.contactEmail?.trim();
  if (email) {
    score += isRoleBasedEmail(email) ? 150 : 300;
  }
  if (lead.fitVerdict === "strong_fit") score += 200;
  else if (lead.fitVerdict === "possible_fit") score += 80;
  score += lead.fitScore ?? 0;
  return score;
}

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
  const [campaignScope, setCampaignScope] = useState<CampaignScope>("active");
  const activeCampaignConfig = useMemo(() => getCampaignConfig(activeCampaign), [activeCampaign]);

  // 顶层 4 个 SOP 工作区 Tab 与设置抽屉状态
  const [workbenchTab, setWorkbenchTab] = useState<WorkbenchTab>("today");
  const [todaySubQueue, setTodaySubQueue] = useState<TodaySubQueue>("ready_to_send");
  const [triageFilter, setTriageFilter] = useState<TriageFilter>("all_pending");
  const [archiveFilter, setArchiveFilter] = useState<ArchiveFilter>("processed");
  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);

  // 今日执行队列快捷属性过滤
  const [filterHasEmail, setFilterHasEmail] = useState(false);
  const [filterPersonalEmail, setFilterPersonalEmail] = useState(false);
  const [filterStrongFit, setFilterStrongFit] = useState(false);
  const [filterSendNow, setFilterSendNow] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");

  // 设置抽屉状态（开发者画像 / IMAP / AI BYOK）
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsDrawerTab>("profile");
  const [isSavingProfile, setIsSavingProfile] = useState(false);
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

  // Bookmarklet 书签状态
  const appOrigin = useSyncExternalStore(subscribeNoop, readWindowOrigin, () => DEFAULT_ORIGIN);
  const pendingBatchParam = useSyncExternalStore(subscribeHash, readBatchHash, () => null);

  // 批量评估 / 批量跳过状态
  const [evaluatingIds, setEvaluatingIds] = useState<Set<string>>(new Set());
  const [batchProgress, setBatchProgress] = useState<{ current: number; total: number } | null>(
    null,
  );
  const [isBulkSkippingLowFit, setIsBulkSkippingLowFit] = useState(false);

  // AI BYOK 内存状态
  const [aiApiKey, setAiApiKey] = useState("");
  const [aiBaseUrl, setAiBaseUrl] = useState("https://api.openai.com/v1");
  const [aiModel, setAiModel] = useState("gpt-4o-mini");

  // 只读 IMAP 同步内存状态
  const [isSyncingImap, setIsSyncingImap] = useState(false);
  const [imapHost, setImapHost] = useState("imap.qq.com");
  const [imapPort, setImapPort] = useState(993);
  const [imapUser, setImapUser] = useState("");
  const [imapPass, setImapPass] = useState("");
  const [imapSentMailbox, setImapSentMailbox] = useState("");

  const bookmarkletCode = useMemo(() => buildClutchBookmarkletCode(appOrigin), [appOrigin]);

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

  // 按当前战役范围过滤视图线索（默认隔离当前战役，防止 4 条业务线串台；可一键切换查看全部战役）
  const scopedLeads = useMemo(() => {
    if (campaignScope === "all") return leads;
    return leads.filter((lead) => lead.campaignKey === activeCampaign);
  }, [activeCampaign, campaignScope, leads]);

  const otherCampaignLeadsCount = useMemo(
    () => leads.filter((lead) => lead.campaignKey !== activeCampaign).length,
    [activeCampaign, leads],
  );

  const sendNowIds = useMemo(() => {
    const ids = new Set<string>();
    if (nowMs === null || !userTimeZone) return ids;
    const now = new Date(nowMs);
    for (const lead of scopedLeads) {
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
  }, [locale, nowMs, scopedLeads, userTimeZone]);

  const statusCounts = useMemo(() => {
    let pending = 0;
    let processed = 0;
    let followUpDue = 0;
    let linkedInEligible = 0;
    let linkedInDueNow = 0;
    let hasEmail = 0;
    let personalEmail = 0;
    let missingPersonalEmail = 0;
    let highFit = 0;
    let lowFit = 0;
    let newCount = 0;
    let evaluated = 0;
    let sent = 0;
    let sentToday = 0;
    let replied = 0;
    let bounced = 0;
    let converted = 0;
    let skipped = 0;

    for (const lead of scopedLeads) {
      const processedFlag = isProcessedLeadStatus(lead.status);
      if (processedFlag) {
        processed += 1;
      } else {
        pending += 1;
        const email = lead.contactEmail?.trim();
        if (email) {
          hasEmail += 1;
          if (!isRoleBasedEmail(email)) {
            personalEmail += 1;
          } else {
            missingPersonalEmail += 1;
          }
        } else {
          missingPersonalEmail += 1;
        }
        if (lead.fitVerdict === "strong_fit") highFit += 1;
        if (lead.fitScore !== null && lead.fitScore < 60) lowFit += 1;
      }

      if (todayIsoDate && isLeadFollowUpDue(lead, todayIsoDate)) {
        followUpDue += 1;
      }

      const liState = getLinkedInSynergyState(lead, todayIsoDate);
      if (liState === "due_now" || liState === "tomorrow") {
        linkedInEligible += 1;
        if (liState === "due_now") linkedInDueNow += 1;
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

    const totalDeliveredAttempts = sent + replied + converted + bounced;
    const replyRatePct =
      totalDeliveredAttempts > 0
        ? Math.round(((replied + converted) / totalDeliveredAttempts) * 1000) / 10
        : 0;
    const bounceRatePct =
      totalDeliveredAttempts > 0 ? Math.round((bounced / totalDeliveredAttempts) * 1000) / 10 : 0;

    return {
      total: scopedLeads.length,
      pending,
      processed,
      followUpDue,
      linkedInEligible,
      linkedInDueNow,
      hasEmail,
      personalEmail,
      missingPersonalEmail,
      highFit,
      lowFit,
      newCount,
      evaluated,
      sent,
      sentToday,
      replied,
      bounced,
      converted,
      skipped,
      replyRatePct,
      bounceRatePct,
    };
  }, [scopedLeads, todayIsoDate]);

  const matchesSearchQuery = useCallback((lead: OutreachLead, normalizedQuery: string) => {
    if (!normalizedQuery) return true;
    return (
      lead.companyName.toLowerCase().includes(normalizedQuery) ||
      lead.normalizedDomain.toLowerCase().includes(normalizedQuery) ||
      (lead.contactName ?? "").toLowerCase().includes(normalizedQuery) ||
      (lead.contactEmail ?? "").toLowerCase().includes(normalizedQuery) ||
      (lead.location ?? "").toLowerCase().includes(normalizedQuery)
    );
  }, []);

  // Tab 1（今日执行）当前子队列线索
  const todayQueueLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = scopedLeads.filter((lead) => {
      if (todaySubQueue === "follow_up") {
        if (!todayIsoDate || !isLeadFollowUpDue(lead, todayIsoDate)) return false;
      } else if (todaySubQueue === "linkedin") {
        const liState = getLinkedInSynergyState(lead, todayIsoDate);
        if (liState !== "due_now" && liState !== "tomorrow") return false;
      } else {
        // ready_to_send：所有待处理线索（隐藏已发送/已跳过/已回复/已退信/已转客户）
        if (isProcessedLeadStatus(lead.status)) return false;
        const email = lead.contactEmail?.trim();
        if (filterHasEmail && !email) return false;
        if (filterPersonalEmail && (!email || isRoleBasedEmail(email))) return false;
        if (filterStrongFit && lead.fitVerdict !== "strong_fit") return false;
        if (filterSendNow && !sendNowIds.has(lead.id)) return false;
      }

      return matchesSearchQuery(lead, q);
    });

    if (todaySubQueue === "ready_to_send") {
      return [...list].sort(
        (a, b) => scoreLeadExecutionPriority(b) - scoreLeadExecutionPriority(a),
      );
    }
    if (todaySubQueue === "linkedin") {
      return [...list].sort((a, b) => {
        const aDue = getLinkedInSynergyState(a, todayIsoDate) === "due_now" ? 1 : 0;
        const bDue = getLinkedInSynergyState(b, todayIsoDate) === "due_now" ? 1 : 0;
        if (aDue !== bDue) return bDue - aDue;
        return (b.fitScore ?? 0) - (a.fitScore ?? 0);
      });
    }
    return list;
  }, [
    filterHasEmail,
    filterPersonalEmail,
    filterSendNow,
    filterStrongFit,
    matchesSearchQuery,
    scopedLeads,
    searchQuery,
    sendNowIds,
    todayIsoDate,
    todaySubQueue,
  ]);

  // Master-Detail 当前选中线索（自动回退到队列第一条）
  const selectedTodayLead = useMemo(() => {
    if (todayQueueLeads.length === 0) return null;
    if (selectedLeadId) {
      const found = todayQueueLeads.find((item) => item.id === selectedLeadId);
      if (found) return found;
    }
    return todayQueueLeads[0];
  }, [selectedLeadId, todayQueueLeads]);

  const selectedTodayIndex = useMemo(() => {
    if (!selectedTodayLead) return -1;
    return todayQueueLeads.findIndex((item) => item.id === selectedTodayLead.id);
  }, [selectedTodayLead, todayQueueLeads]);

  // Tab 2（线索初筛池）过滤线索
  const triageLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedLeads.filter((lead) => {
      if (isProcessedLeadStatus(lead.status)) return false;
      if (triageFilter === "new" && lead.status !== "new") return false;
      if (triageFilter === "evaluated" && lead.status !== "evaluated") return false;
      if (triageFilter === "missing_personal_email") {
        const email = lead.contactEmail?.trim();
        if (email && !isRoleBasedEmail(email)) return false;
      }
      if (triageFilter === "low_fit" && (lead.fitScore === null || lead.fitScore >= 60)) {
        return false;
      }
      return matchesSearchQuery(lead, q);
    });
  }, [matchesSearchQuery, scopedLeads, searchQuery, triageFilter]);

  // Tab 4（历史与转化）过滤线索
  const archiveLeads = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedLeads.filter((lead) => {
      const processedFlag = isProcessedLeadStatus(lead.status);
      if (archiveFilter === "processed" && !processedFlag) return false;
      if (
        archiveFilter !== "processed" &&
        archiveFilter !== "all" &&
        lead.status !== archiveFilter
      ) {
        return false;
      }
      return matchesSearchQuery(lead, q);
    });
  }, [archiveFilter, matchesSearchQuery, scopedLeads, searchQuery]);

  // 搜索穿透：在「今日执行」或「初筛池」搜不到时，提示历史池中的匹配数量
  const hiddenSearchMatchCount = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q || workbenchTab === "archive") return 0;
    return scopedLeads.filter(
      (lead) => isProcessedLeadStatus(lead.status) && matchesSearchQuery(lead, q),
    ).length;
  }, [matchesSearchQuery, scopedLeads, searchQuery, workbenchTab]);

  const pendingEvaluateLeads = useMemo(
    () =>
      scopedLeads.filter(
        (l) => !isProcessedLeadStatus(l.status) && (l.status === "new" || l.fitScore === null),
      ),
    [scopedLeads],
  );

  const lowFitPendingLeads = useMemo(
    () =>
      scopedLeads.filter(
        (l) => !isProcessedLeadStatus(l.status) && l.fitScore !== null && l.fitScore < 60,
      ),
    [scopedLeads],
  );

  const apolloExportCandidates = useMemo(
    () => selectLeadsForApolloEnrichment(scopedLeads),
    [scopedLeads],
  );

  const instantlyExportCandidates = useMemo(
    () => selectLeadsForInstantlyExport(scopedLeads),
    [scopedLeads],
  );

  async function handleSwitchCampaign(nextCampaign: OutreachCampaignKey) {
    setActiveCampaign(nextCampaign);
    setSelectedLeadId(null);
    const nextConfig = getCampaignConfig(nextCampaign);
    if (nextConfig.discoveryPresets[0]?.query) {
      setDiscoveryQuery(nextConfig.discoveryPresets[0].query);
    }
    const nextProfile: OutreachProfile = { ...profile, activeCampaign: nextCampaign };
    setProfile(nextProfile);
    setNotice({
      variant: "default",
      text: isZh
        ? `已切换至「${nextConfig.labelZh}」战役：采集目录、AI 打分规则、开发信与 LinkedIn 协同模板已同步更新。`
        : `Switched to "${nextConfig.labelEn}": directories, AI rubric, email & LinkedIn templates updated.`,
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
      setSettingsOpen(false);
      setNotice({
        variant: "default",
        text: isZh
          ? "已保存开发者画像，后续 AI 评估与写信将自动引用。"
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

      if (data.inserted && data.inserted.length > 0) {
        setWorkbenchTab("triage");
        setTriageFilter("new");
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

      if (data.inserted && data.inserted.length > 0) {
        setWorkbenchTab("triage");
        setTriageFilter("new");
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
          ? `导入完成：新增 ${data.insertedCount ?? 0} 条线索${enrichedSuffixZh}${alreadySentSuffix}，跳过重复 ${data.skippedDuplicates ?? 0} 条。已自动切至「线索初筛池」方便批量 AI 评估。`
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

  async function handleBulkSkipLowFit() {
    if (lowFitPendingLeads.length === 0) return;
    setIsBulkSkippingLowFit(true);
    setNotice(null);
    let skippedOk = 0;

    try {
      for (const lead of lowFitPendingLeads) {
        const response = await fetch(`/api/outreach/leads/${lead.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: "skipped" }),
        });
        const data = (await response.json()) as { ok?: boolean; lead?: OutreachLead };
        if (response.ok && data.ok && data.lead) {
          skippedOk += 1;
          setLeads((prev) => prev.map((item) => (item.id === lead.id ? data.lead! : item)));
        }
      }

      setNotice({
        variant: "default",
        text: isZh
          ? `已批量跳过 ${skippedOk} 条低匹配线索（< 60 分），已自动归入「历史与转化」隐藏。`
          : `Skipped ${skippedOk} low-fit leads (<60) and moved them to Archive.`,
      });
    } catch {
      setNotice({
        variant: "destructive",
        text: isZh ? "批量跳过低分线索时网络异常。" : "Network error while skipping low-fit leads.",
      });
    } finally {
      setIsBulkSkippingLowFit(false);
    }
  }

  function handleExportApolloCsv() {
    if (apolloExportCandidates.length === 0) return;
    const csv = buildApolloEnrichmentCsv(apolloExportCandidates);
    const dateTag = todayIsoDate || new Date().toISOString().slice(0, 10);
    downloadCsvFile(`clientflow-apollo-enrich-${activeCampaign}-${dateTag}.csv`, csv);
    setNotice({
      variant: "default",
      text: isZh
        ? `已导出 ${apolloExportCandidates.length} 条无个人邮箱机构域名 CSV，可直接导入 Apollo.io 反查已验证个人邮箱。`
        : `Exported ${apolloExportCandidates.length} domains for Apollo enrichment.`,
    });
  }

  function handleExportInstantlyCsv() {
    if (instantlyExportCandidates.length === 0) return;
    const csv = buildInstantlyCampaignCsv(instantlyExportCandidates, profile.emailLanguage);
    const dateTag = todayIsoDate || new Date().toISOString().slice(0, 10);
    downloadCsvFile(`clientflow-instantly-${activeCampaign}-${dateTag}.csv`, csv);
    setNotice({
      variant: "default",
      text: isZh
        ? `已导出 ${instantlyExportCandidates.length} 条可发信线索 CSV（含定制主题、正文、官网亮点与 LinkedIn 附言），可直接导入 Instantly / Smartlead。`
        : `Exported ${instantlyExportCandidates.length} ready leads in Instantly/Smartlead CSV format.`,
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
    // 若当前处于「今日执行」左右分栏且即将移出当前队列，提前记住下一家 ID 实现无缝推进
    let nextLeadIdAfterRemoval: string | null = null;
    if (workbenchTab === "today" && selectedTodayLead?.id === leadId && selectedTodayIndex >= 0) {
      const nextItem =
        todayQueueLeads[selectedTodayIndex + 1] ?? todayQueueLeads[selectedTodayIndex - 1] ?? null;
      nextLeadIdAfterRemoval = nextItem?.id ?? null;
    }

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

    if (
      nextLeadIdAfterRemoval &&
      ((patch.status && isProcessedLeadStatus(patch.status)) ||
        (todaySubQueue === "linkedin" && patch.notes))
    ) {
      setSelectedLeadId(nextLeadIdAfterRemoval);
    }

    if (patch.status && isProcessedLeadStatus(patch.status)) {
      const label = getLeadStatusLabel(patch.status, isZh);
      setNotice({
        variant: "default",
        text: isZh
          ? `已将「${data.lead.companyName}」标记为${label}，已从待处理队列自动隐藏（可在「历史与转化」随时查看）。`
          : `Marked "${data.lead.companyName}" as ${label} and moved it to Archive.`,
      });
    } else if (patch.status) {
      const label = getLeadStatusLabel(patch.status, isZh);
      setNotice({
        variant: "default",
        text: isZh
          ? `已将「${data.lead.companyName}」恢复为${label}。`
          : `Moved "${data.lead.companyName}" back to ${label}.`,
      });
    } else if (patch.notes && /\[LI_SENT/i.test(patch.notes)) {
      setNotice({
        variant: "default",
        text: isZh
          ? `已记录「${data.lead.companyName}」完成 LinkedIn Connect 协同触达。`
          : `Recorded LinkedIn Connect sent for "${data.lead.companyName}".`,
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
      setSettingsTab("imap");
      setSettingsOpen(true);
      setNotice({
        variant: "destructive",
        text: isZh
          ? "尚未配置服务端 IMAP 环境变量，请在右侧「设置 → IMAP 邮箱同步」填入邮箱与授权码后再同步。"
          : "IMAP credentials not configured yet. Fill them in Settings → IMAP Sync.",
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
    <div className="space-y-5">
      {/* 1. 精简顶栏：全局战役上下文 + 同步 / 采集 / 设置抽屉 */}
      <header className="flex flex-wrap items-center justify-between gap-3 border-b pb-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">
                {isZh ? "外联拓客工作台" : "Lead Outreach Workbench"}
              </h1>
              <span className="inline-flex items-center gap-1 rounded-full border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                <UserCheck className="size-3" aria-hidden="true" />
                {isZh ? "个人正式版" : "Personal"}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {isZh ? activeCampaignConfig.descriptionZh : activeCampaignConfig.descriptionEn}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5">
            <select
              aria-label={isZh ? "切换当前外联战役" : "Active outreach campaign"}
              value={activeCampaign}
              onChange={(e) => void handleSwitchCampaign(e.target.value as OutreachCampaignKey)}
              className="h-8 rounded-md border border-input bg-background px-2.5 text-xs font-medium shadow-xs"
            >
              {OUTREACH_CAMPAIGN_KEYS.map((key) => {
                const cfg = OUTREACH_CAMPAIGNS[key];
                const count = leads.filter(
                  (l) => l.campaignKey === key && !isProcessedLeadStatus(l.status),
                ).length;
                return (
                  <option key={key} value={key}>
                    {isZh ? `${cfg.labelZh} (${count}待发)` : `${cfg.labelEn} (${count})`}
                  </option>
                );
              })}
            </select>

            <Button
              type="button"
              size="sm"
              variant={campaignScope === "all" ? "secondary" : "outline"}
              onClick={() => setCampaignScope((prev) => (prev === "active" ? "all" : "active"))}
              className="h-8 px-2.5 text-xs"
              title={
                isZh
                  ? "切换仅看当前战役线索或查看全部战役"
                  : "Toggle between current campaign only and all campaigns"
              }
            >
              {campaignScope === "active"
                ? isZh
                  ? "仅当前战役"
                  : "This campaign"
                : isZh
                  ? `全部战役 (${leads.length})`
                  : `All (${leads.length})`}
            </Button>
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSyncingImap}
            onClick={() => void handleSyncImap()}
            className="h-8 gap-1.5 text-xs"
          >
            <RefreshCw
              className={cn("size-3.5", isSyncingImap && "animate-spin")}
              aria-hidden="true"
            />
            {isSyncingImap
              ? isZh
                ? "同步中…"
                : "Syncing…"
              : isZh
                ? `同步 IMAP${sentRecords.length > 0 ? ` (${sentRecords.length})` : ""}`
                : `Sync IMAP${sentRecords.length > 0 ? ` (${sentRecords.length})` : ""}`}
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={() => setWorkbenchTab("acquire")}
            className="h-8 gap-1.5 text-xs"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            {isZh ? "采集线索" : "Acquire"}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              setSettingsTab(!profile.senderName ? "profile" : "imap");
              setSettingsOpen(true);
            }}
            className="h-8 gap-1.5 text-xs"
          >
            <Settings2 className="size-3.5" aria-hidden="true" />
            {isZh ? "设置" : "Settings"}
          </Button>
        </div>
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
                ? `点击右侧按钮即可将刚刚采集的机构一键入库到「${activeCampaignConfig.shortLabelZh}」战役。`
                : `Import captured agencies into "${activeCampaignConfig.shortLabelEn}".`}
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

      {/* 2. 四格行动导向看板（可点击直达对应队列） */}
      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <ActionStatCard
          label={isZh ? "待发首封（待处理）" : "Ready to send"}
          value={statusCounts.pending}
          hint={
            isZh
              ? `今日已发 ${statusCounts.sentToday} / 建议 ≤ 20 · 高匹配 ${statusCounts.highFit}`
              : `${statusCounts.sentToday} sent today (cap ≤ 20) · ${statusCounts.highFit} strong fit`
          }
          tone={statusCounts.sentToday >= 20 ? "text-amber-600 dark:text-amber-400" : undefined}
          active={workbenchTab === "today" && todaySubQueue === "ready_to_send"}
          onClick={() => {
            setWorkbenchTab("today");
            setTodaySubQueue("ready_to_send");
          }}
        />
        <ActionStatCard
          label={isZh ? "到期跟进 (Day+3 / +7)" : "Follow-ups due"}
          value={statusCounts.followUpDue}
          hint={
            isZh
              ? statusCounts.followUpDue > 0
                ? "优先处理：冷邮件 50%+ 回复来自跟进"
                : "暂无到期跟进，可专注首封发信"
              : statusCounts.followUpDue > 0
                ? "Priority: follow-ups drive 50%+ of replies"
                : "No follow-ups due today"
          }
          tone={statusCounts.followUpDue > 0 ? "text-amber-600 dark:text-amber-400" : undefined}
          active={workbenchTab === "today" && todaySubQueue === "follow_up"}
          onClick={() => {
            setWorkbenchTab("today");
            setTodaySubQueue("follow_up");
          }}
        />
        <ActionStatCard
          label={isZh ? "LinkedIn 隔日协同" : "LinkedIn synergy"}
          value={statusCounts.linkedInEligible}
          hint={
            isZh
              ? `已满 24h 优先 ${statusCounts.linkedInDueNow} · 单日建议 ≤ 15`
              : `${statusCounts.linkedInDueNow} ready (>24h) · cap ≤ 15/day`
          }
          tone={statusCounts.linkedInDueNow > 0 ? "text-sky-600 dark:text-sky-400" : undefined}
          active={workbenchTab === "today" && todaySubQueue === "linkedin"}
          onClick={() => {
            setWorkbenchTab("today");
            setTodaySubQueue("linkedin");
          }}
        />
        <ActionStatCard
          label={isZh ? "回复 / 投递健康" : "Replies & deliverability"}
          value={statusCounts.replied + statusCounts.converted}
          hint={
            isZh
              ? `回复率 ${statusCounts.replyRatePct}% · 退信 ${statusCounts.bounced} (${statusCounts.bounceRatePct}%)`
              : `Reply ${statusCounts.replyRatePct}% · Bounced ${statusCounts.bounced} (${statusCounts.bounceRatePct}%)`
          }
          tone={
            statusCounts.bounceRatePct > 2
              ? "text-rose-600 dark:text-rose-400"
              : "text-emerald-600 dark:text-emerald-400"
          }
          active={workbenchTab === "archive"}
          onClick={() => {
            setWorkbenchTab("archive");
            setArchiveFilter(statusCounts.replied > 0 ? "replied" : "processed");
          }}
        />
      </section>

      {/* 3. 四个按每日 SOP 划分的一级工作区 Tab */}
      <nav
        aria-label={isZh ? "外联工作台视图切换" : "Outreach workspace views"}
        className="flex flex-wrap items-center justify-between gap-3 border-b pb-3"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              {
                id: "today",
                icon: Send,
                zh: `今日执行 (${statusCounts.pending + statusCounts.followUpDue})`,
                en: `Today's Queue (${statusCounts.pending + statusCounts.followUpDue})`,
              },
              {
                id: "triage",
                icon: Filter,
                zh: `线索初筛池 (${statusCounts.pending})`,
                en: `Lead Triage (${statusCounts.pending})`,
              },
              {
                id: "acquire",
                icon: Bookmark,
                zh: "采集与目录",
                en: "Acquire & Directories",
              },
              {
                id: "archive",
                icon: Archive,
                zh: `历史与转化 (${statusCounts.processed})`,
                en: `Archive (${statusCounts.processed})`,
              },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <Button
                key={tab.id}
                type="button"
                size="sm"
                variant={workbenchTab === tab.id ? "default" : "ghost"}
                onClick={() => setWorkbenchTab(tab.id)}
                className="gap-1.5"
              >
                <Icon className="size-3.5" aria-hidden="true" />
                {isZh ? tab.zh : tab.en}
              </Button>
            );
          })}
        </div>

        {workbenchTab !== "acquire" ? (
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
              className="h-9 pl-8"
            />
          </div>
        ) : null}
      </nav>

      {/* ==================== TAB 1: 今日执行（Master-Detail 左右分栏） ==================== */}
      {workbenchTab === "today" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant={todaySubQueue === "ready_to_send" ? "default" : "outline"}
                onClick={() => setTodaySubQueue("ready_to_send")}
                className="h-8 text-xs"
              >
                {isZh
                  ? `待发首封 (${statusCounts.pending})`
                  : `Ready to send (${statusCounts.pending})`}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={todaySubQueue === "follow_up" ? "default" : "outline"}
                onClick={() => setTodaySubQueue("follow_up")}
                className="h-8 gap-1 text-xs"
              >
                <Clock className="size-3.5" aria-hidden="true" />
                {isZh
                  ? `到期跟进 (${statusCounts.followUpDue})`
                  : `Follow-up due (${statusCounts.followUpDue})`}
              </Button>
              <Button
                type="button"
                size="sm"
                variant={todaySubQueue === "linkedin" ? "default" : "outline"}
                onClick={() => setTodaySubQueue("linkedin")}
                className="h-8 gap-1 text-xs"
              >
                <MessageSquarePlus className="size-3.5" aria-hidden="true" />
                {isZh
                  ? `LinkedIn 协同 (${statusCounts.linkedInEligible})`
                  : `LinkedIn (${statusCounts.linkedInEligible})`}
              </Button>
            </div>

            {todaySubQueue === "ready_to_send" ? (
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant={filterHasEmail ? "secondary" : "outline"}
                  onClick={() => setFilterHasEmail((prev) => !prev)}
                  className="h-7 px-2.5 text-xs"
                >
                  {isZh
                    ? `已有邮箱 (${statusCounts.hasEmail})`
                    : `Has email (${statusCounts.hasEmail})`}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={filterPersonalEmail ? "secondary" : "outline"}
                  onClick={() => setFilterPersonalEmail((prev) => !prev)}
                  className="h-7 px-2.5 text-xs"
                >
                  {isZh
                    ? `仅个人邮箱 (${statusCounts.personalEmail})`
                    : `Personal email (${statusCounts.personalEmail})`}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={filterStrongFit ? "secondary" : "outline"}
                  onClick={() => setFilterStrongFit((prev) => !prev)}
                  className="h-7 px-2.5 text-xs"
                >
                  {isZh
                    ? `高匹配推荐 (${statusCounts.highFit})`
                    : `Strong fit (${statusCounts.highFit})`}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={filterSendNow ? "secondary" : "outline"}
                  onClick={() => setFilterSendNow((prev) => !prev)}
                  className="h-7 px-2.5 text-xs"
                >
                  {nowMs !== null
                    ? isZh
                      ? `适合现在发 (${sendNowIds.size})`
                      : `Send now (${sendNowIds.size})`
                    : isZh
                      ? "适合现在发"
                      : "Send now"}
                </Button>
                {pendingEvaluateLeads.length > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    disabled={batchProgress !== null}
                    onClick={() => void handleBatchEvaluate()}
                    className="h-7 gap-1 px-2.5 text-xs"
                  >
                    <Sparkles className="size-3" aria-hidden="true" />
                    {batchProgress
                      ? isZh
                        ? `评估中 (${batchProgress.current}/${batchProgress.total})`
                        : `Evaluating (${batchProgress.current}/${batchProgress.total})`
                      : isZh
                        ? `批量 AI 评估待处理 (${pendingEvaluateLeads.length})`
                        : `Batch Evaluate (${pendingEvaluateLeads.length})`}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>

          {todayQueueLeads.length === 0 ? (
            <Card>
              <CardContent className="space-y-3 py-10 text-center text-sm text-muted-foreground">
                <p>
                  {scopedLeads.length === 0 &&
                  otherCampaignLeadsCount > 0 &&
                  campaignScope === "active"
                    ? isZh
                      ? `当前「${activeCampaignConfig.shortLabelZh}」战役暂无线索（其他战役共有 ${otherCampaignLeadsCount} 条线索）。`
                      : `No leads in "${activeCampaignConfig.shortLabelEn}" yet (${otherCampaignLeadsCount} leads in other campaigns).`
                    : leads.length === 0
                      ? isZh
                        ? "暂无线索。点击右上角「采集线索」前往官方垂直目录或导入 Apollo CSV 开始首批外联。"
                        : "No leads yet. Click Acquire to capture from vertical directories or import an Apollo CSV."
                      : hiddenSearchMatchCount > 0
                        ? isZh
                          ? `当前待处理列表中未找到匹配项，但在已隐藏的历史记录中有 ${hiddenSearchMatchCount} 条匹配。`
                          : `No pending leads match your search, but ${hiddenSearchMatchCount} archived lead(s) match.`
                        : todaySubQueue === "ready_to_send" &&
                            !searchQuery.trim() &&
                            !filterHasEmail &&
                            !filterPersonalEmail &&
                            !filterStrongFit &&
                            !filterSendNow &&
                            statusCounts.pending === 0 &&
                            statusCounts.processed > 0
                          ? isZh
                            ? `当前批次线索已全部处理完成（已自动隐藏 ${statusCounts.processed} 条已发送 / 已跳过 / 已回复 / 已转客户记录），可直接采集下一批新客户。`
                            : `All leads in this batch are done (${statusCounts.processed} processed leads hidden). Ready for your next batch.`
                          : isZh
                            ? "当前队列下暂无匹配线索。"
                            : "No leads in this queue right now."}
                </p>

                <div className="flex flex-wrap justify-center gap-2">
                  {scopedLeads.length === 0 &&
                  otherCampaignLeadsCount > 0 &&
                  campaignScope === "active" ? (
                    <>
                      <Button type="button" size="sm" onClick={() => setWorkbenchTab("acquire")}>
                        {isZh ? "去采集本战役线索" : "Acquire for this campaign"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setCampaignScope("all")}
                      >
                        {isZh
                          ? `查看全部战役 (${leads.length})`
                          : `Show all campaigns (${leads.length})`}
                      </Button>
                    </>
                  ) : null}

                  {hiddenSearchMatchCount > 0 ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setWorkbenchTab("archive");
                        setArchiveFilter("processed");
                      }}
                    >
                      {isZh
                        ? `查看历史记录中的匹配项 (${hiddenSearchMatchCount})`
                        : `View matches in Archive (${hiddenSearchMatchCount})`}
                    </Button>
                  ) : null}

                  {todaySubQueue === "ready_to_send" &&
                  !searchQuery.trim() &&
                  statusCounts.pending === 0 &&
                  statusCounts.processed > 0 ? (
                    <>
                      <Button type="button" size="sm" onClick={() => setWorkbenchTab("acquire")}>
                        {isZh ? "采集下一批新客户" : "Acquire next batch"}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setWorkbenchTab("archive");
                          setArchiveFilter("processed");
                        }}
                      >
                        {isZh
                          ? `查看已处理记录 (${statusCounts.processed})`
                          : `View Archive (${statusCounts.processed})`}
                      </Button>
                    </>
                  ) : null}
                </div>
              </CardContent>
            </Card>
          ) : (
            <div className="grid items-start gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
              {/* 左侧高密度队列列表 */}
              <div className="overflow-hidden rounded-xl border bg-card">
                <div className="flex items-center justify-between border-b bg-muted/30 px-3 py-2 text-xs">
                  <span className="font-medium text-muted-foreground tabular-nums">
                    {isZh
                      ? `队列 ${selectedTodayIndex + 1} / ${todayQueueLeads.length}`
                      : `Lead ${selectedTodayIndex + 1} of ${todayQueueLeads.length}`}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={selectedTodayIndex <= 0}
                      onClick={() => {
                        const prevLead = todayQueueLeads[selectedTodayIndex - 1];
                        if (prevLead) setSelectedLeadId(prevLead.id);
                      }}
                      className="h-6 px-1.5 text-xs"
                      aria-label={isZh ? "上一家" : "Previous lead"}
                    >
                      <ChevronLeft className="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={selectedTodayIndex >= todayQueueLeads.length - 1}
                      onClick={() => {
                        const nextLead = todayQueueLeads[selectedTodayIndex + 1];
                        if (nextLead) setSelectedLeadId(nextLead.id);
                      }}
                      className="h-6 px-1.5 text-xs"
                      aria-label={isZh ? "下一家" : "Next lead"}
                    >
                      <ChevronRight className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                <div className="max-h-[720px] divide-y overflow-y-auto">
                  {todayQueueLeads.map((lead) => {
                    const isSelected = selectedTodayLead?.id === lead.id;
                    const email = lead.contactEmail?.trim();
                    const emailRole = email ? isRoleBasedEmail(email) : false;
                    const isSendNow = sendNowIds.has(lead.id);
                    const liState = getLinkedInSynergyState(lead, todayIsoDate);

                    return (
                      <button
                        key={lead.id}
                        type="button"
                        onClick={() => setSelectedLeadId(lead.id)}
                        className={cn(
                          "flex w-full flex-col gap-1.5 px-3 py-2.5 text-left transition-colors hover:bg-muted/40",
                          isSelected && "bg-primary/5 ring-1 ring-primary/30 ring-inset",
                        )}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="line-clamp-1 text-sm font-medium text-foreground">
                            {lead.companyName}
                          </span>
                          {lead.fitScore !== null ? (
                            <span
                              className={cn(
                                "shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                                lead.fitVerdict === "strong_fit"
                                  ? "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                                  : lead.fitVerdict === "possible_fit"
                                    ? "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-900 dark:bg-sky-950 dark:text-sky-200"
                                    : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950 dark:text-rose-200",
                              )}
                            >
                              {lead.fitScore}
                            </span>
                          ) : (
                            <span className="shrink-0 rounded-full border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                              {isZh ? "待评" : "New"}
                            </span>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                          <span className="truncate">{lead.normalizedDomain}</span>
                          {email ? (
                            <span
                              className={cn(
                                "inline-flex items-center gap-0.5 rounded px-1 py-0.5 text-[10px] font-medium",
                                emailRole
                                  ? "bg-amber-100/80 text-amber-800 dark:bg-amber-950 dark:text-amber-200"
                                  : "bg-emerald-100/80 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
                              )}
                            >
                              <Mail className="size-2.5" aria-hidden="true" />
                              {emailRole ? (isZh ? "通用" : "Role") : isZh ? "个人" : "Direct"}
                            </span>
                          ) : (
                            <span className="rounded bg-muted px-1 py-0.5 text-[10px]">
                              {isZh ? "缺邮箱" : "No email"}
                            </span>
                          )}
                          {todaySubQueue === "ready_to_send" && isSendNow ? (
                            <span className="rounded bg-emerald-50 px-1 py-0.5 text-[10px] text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                              {isZh ? "适合现在发" : "Send now"}
                            </span>
                          ) : null}
                          {todaySubQueue === "linkedin" ? (
                            <span
                              className={cn(
                                "rounded px-1 py-0.5 text-[10px]",
                                liState === "due_now"
                                  ? "bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200"
                                  : "bg-muted text-muted-foreground",
                              )}
                            >
                              {liState === "due_now"
                                ? isZh
                                  ? "满24h优先"
                                  : "Ready >24h"
                                : isZh
                                  ? "建议次日加"
                                  : "Tomorrow"}
                            </span>
                          ) : null}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 右侧专注写信与操作区 */}
              <div>
                {selectedTodayLead ? (
                  <OutreachLeadCard
                    key={selectedTodayLead.id}
                    lead={selectedTodayLead}
                    sentRecords={sentRecords}
                    nowMs={nowMs}
                    userTimeZone={userTimeZone}
                    emailLanguage={profile.emailLanguage}
                    emailSignature={profile.emailSignature}
                    forceExpanded={true}
                    highlightLinkedIn={todaySubQueue === "linkedin"}
                    isEvaluating={evaluatingIds.has(selectedTodayLead.id)}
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
                ) : null}
              </div>
            </div>
          )}
        </section>
      ) : null}

      {/* ==================== TAB 2: 线索初筛池（批量 AI 评估 + 导出 Apollo / Instantly CSV） ==================== */}
      {workbenchTab === "triage" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/20 p-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  {
                    id: "all_pending",
                    zh: `全部待处理 (${statusCounts.pending})`,
                    en: `All pending (${statusCounts.pending})`,
                  },
                  {
                    id: "new",
                    zh: `待评估 (${statusCounts.newCount})`,
                    en: `New (${statusCounts.newCount})`,
                  },
                  {
                    id: "missing_personal_email",
                    zh: `缺个人邮箱待补 (${statusCounts.missingPersonalEmail})`,
                    en: `Needs personal email (${statusCounts.missingPersonalEmail})`,
                  },
                  {
                    id: "low_fit",
                    zh: `低分待清理 <60 (${statusCounts.lowFit})`,
                    en: `Low fit <60 (${statusCounts.lowFit})`,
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
                  variant={triageFilter === item.id ? "default" : "outline"}
                  onClick={() => setTriageFilter(item.id)}
                  className="h-7 px-2.5 text-xs"
                >
                  {isZh ? item.zh : item.en}
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                disabled={batchProgress !== null || pendingEvaluateLeads.length === 0}
                onClick={() => void handleBatchEvaluate()}
                className="h-8 gap-1.5 text-xs"
              >
                <Sparkles className="size-3.5" aria-hidden="true" />
                {batchProgress
                  ? isZh
                    ? `批量评估中 (${batchProgress.current}/${batchProgress.total})…`
                    : `Evaluating (${batchProgress.current}/${batchProgress.total})…`
                  : isZh
                    ? `批量 AI 评估 (${pendingEvaluateLeads.length})`
                    : `Batch Evaluate (${pendingEvaluateLeads.length})`}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={apolloExportCandidates.length === 0}
                onClick={handleExportApolloCsv}
                className="h-8 gap-1.5 text-xs"
              >
                <Download className="size-3.5" aria-hidden="true" />
                {isZh
                  ? `导出 Apollo 补查 CSV (${apolloExportCandidates.length})`
                  : `Apollo CSV (${apolloExportCandidates.length})`}
              </Button>

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={instantlyExportCandidates.length === 0}
                onClick={handleExportInstantlyCsv}
                className="h-8 gap-1.5 text-xs"
              >
                <Download className="size-3.5" aria-hidden="true" />
                {isZh
                  ? `导出 Instantly 发信 CSV (${instantlyExportCandidates.length})`
                  : `Instantly CSV (${instantlyExportCandidates.length})`}
              </Button>

              {lowFitPendingLeads.length > 0 ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={isBulkSkippingLowFit}
                  onClick={() => void handleBulkSkipLowFit()}
                  className="h-8 text-xs text-rose-700 hover:text-rose-800 dark:text-rose-300"
                >
                  {isBulkSkippingLowFit
                    ? isZh
                      ? "跳过中…"
                      : "Skipping…"
                    : isZh
                      ? `一键跳过低分 (${lowFitPendingLeads.length})`
                      : `Skip low fit (${lowFitPendingLeads.length})`}
                </Button>
              ) : null}
            </div>
          </div>

          {triageLeads.length === 0 ? (
            <Card>
              <CardContent className="space-y-3 py-10 text-center text-sm text-muted-foreground">
                <p>
                  {hiddenSearchMatchCount > 0
                    ? isZh
                      ? `初筛池中未找到匹配项，但在已隐藏的历史记录中有 ${hiddenSearchMatchCount} 条匹配。`
                      : `No pending leads match, but ${hiddenSearchMatchCount} archived lead(s) match.`
                    : isZh
                      ? "当前初筛条件下暂无待处理线索。"
                      : "No leads match this triage filter."}
                </p>
                {hiddenSearchMatchCount > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setWorkbenchTab("archive");
                      setArchiveFilter("processed");
                    }}
                  >
                    {isZh
                      ? `查看历史记录中的匹配项 (${hiddenSearchMatchCount})`
                      : `View matches in Archive (${hiddenSearchMatchCount})`}
                  </Button>
                ) : null}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {triageLeads.map((lead) => (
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
      ) : null}

      {/* ==================== TAB 3: 采集与垂直目录 ==================== */}
      {workbenchTab === "acquire" ? (
        <OutreachAcquirePanel
          isZh={isZh}
          activeCampaignConfig={activeCampaignConfig}
          discoveryStatus={discoveryStatus}
          provider={provider}
          discoveryQuery={discoveryQuery}
          discoveryLocation={discoveryLocation}
          discoveryLimit={discoveryLimit}
          discoveryApiKey={discoveryApiKey}
          isDiscovering={isDiscovering}
          onProviderChange={setProvider}
          onDiscoveryQueryChange={setDiscoveryQuery}
          onDiscoveryLocationChange={setDiscoveryLocation}
          onDiscoveryLimitChange={setDiscoveryLimit}
          onDiscoveryApiKeyChange={setDiscoveryApiKey}
          onDiscoverSubmit={handleDiscover}
          bulkUrlsText={bulkUrlsText}
          csvText={csvText}
          isImporting={isImporting}
          onBulkUrlsTextChange={setBulkUrlsText}
          onCsvTextChange={setCsvText}
          onCsvFileChange={handleCsvFileChange}
          onSubmitImport={submitImport}
          bookmarkletCode={bookmarkletCode}
          setBookmarkletLinkNode={setBookmarkletLinkNode}
        />
      ) : null}

      {/* ==================== TAB 4: 历史与转化 ==================== */}
      {workbenchTab === "archive" ? (
        <section className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border bg-muted/20 p-3">
            {(
              [
                {
                  id: "processed",
                  zh: `全部已处理 (${statusCounts.processed})`,
                  en: `All processed (${statusCounts.processed})`,
                },
                {
                  id: "replied",
                  zh: `已回复 (${statusCounts.replied})`,
                  en: `Replied (${statusCounts.replied})`,
                },
                {
                  id: "sent",
                  zh: `已发送 (${statusCounts.sent})`,
                  en: `Sent (${statusCounts.sent})`,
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
                  en: `All (${statusCounts.total})`,
                },
              ] as const
            ).map((item) => (
              <Button
                key={item.id}
                type="button"
                size="sm"
                variant={archiveFilter === item.id ? "default" : "outline"}
                onClick={() => setArchiveFilter(item.id)}
                className="h-7 px-2.5 text-xs"
              >
                {isZh ? item.zh : item.en}
              </Button>
            ))}
          </div>

          {archiveLeads.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                {isZh ? "当前历史筛选条件下暂无线索记录。" : "No archived leads match this filter."}
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {archiveLeads.map((lead) => (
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
      ) : null}

      {/* 右侧设置抽屉（开发者画像 / IMAP / AI BYOK） */}
      <OutreachSettingsDrawer
        open={settingsOpen}
        activeTab={settingsTab}
        onTabChange={setSettingsTab}
        onClose={() => setSettingsOpen(false)}
        isZh={isZh}
        profile={profile}
        onProfileChange={setProfile}
        isSavingProfile={isSavingProfile}
        onSaveProfile={handleSaveProfile}
        serverImapConfigured={serverImapConfigured}
        isSyncingImap={isSyncingImap}
        imapHost={imapHost}
        imapPort={imapPort}
        imapUser={imapUser}
        imapPass={imapPass}
        imapSentMailbox={imapSentMailbox}
        onImapHostChange={setImapHost}
        onImapPortChange={setImapPort}
        onImapUserChange={setImapUser}
        onImapPassChange={setImapPass}
        onImapSentMailboxChange={setImapSentMailbox}
        onSyncImap={handleSyncImap}
        serverAiConfigured={serverAiConfigured}
        aiApiKey={aiApiKey}
        aiBaseUrl={aiBaseUrl}
        aiModel={aiModel}
        onAiApiKeyChange={setAiApiKey}
        onAiBaseUrlChange={setAiBaseUrl}
        onAiModelChange={setAiModel}
      />
    </div>
  );
}

function ActionStatCard({
  label,
  value,
  hint,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: number;
  hint?: string;
  tone?: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-xl text-left transition-all focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
        active && "ring-2 ring-primary/40",
      )}
    >
      <Card size="sm" className="h-full hover:border-primary/40">
        <CardHeader className="pb-2">
          <CardDescription>{label}</CardDescription>
          <CardTitle className={cn("text-2xl font-semibold tabular-nums", tone)}>{value}</CardTitle>
          {hint ? <p className="text-[11px] text-muted-foreground tabular-nums">{hint}</p> : null}
        </CardHeader>
      </Card>
    </button>
  );
}
