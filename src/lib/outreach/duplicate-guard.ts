import type { OutreachSentRecordSource } from "@/types/database";

/**
 * 外联邮件防重匹配纯函数库（前后端共用，零服务端依赖）。
 *
 * 覆盖：
 *  - 邮箱与公司域名归一化、公共免费邮箱域名识别（防止 gmail.com / qq.com 等相互误拦）；
 *  - 确定性发信指纹生成（供 `outreach_sent_records` 幂等同步）；
 *  - 本地与聚合防重匹配结果去重、排序；
 *  - IMAP 主机名 SSRF 安全校验。
 */

export const FREE_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "outlook.com",
  "hotmail.com",
  "live.com",
  "msn.com",
  "yahoo.com",
  "ymail.com",
  "icloud.com",
  "me.com",
  "mac.com",
  "qq.com",
  "foxmail.com",
  "163.com",
  "126.com",
  "yeah.net",
  "sina.com",
  "sohu.com",
  "aliyun.com",
  "proton.me",
  "protonmail.com",
  "pm.me",
  "aol.com",
  "zoho.com",
  "gmx.com",
  "mail.com",
]);

export type DuplicateMatchType = "exact_email" | "same_domain";

export type DuplicateMatchSource = "imap_live" | "imap_synced" | "crm_lead" | "foxmail_launch";

export type OutreachSentRecord = {
  id: string;
  fingerprint: string;
  recipientEmail: string;
  recipientDomain: string;
  subject: string | null;
  sentAt: string;
  source: OutreachSentRecordSource;
  mailbox: string | null;
};

export type DuplicateMatch = {
  id: string;
  matchType: DuplicateMatchType;
  source: DuplicateMatchSource;
  recipientEmail: string;
  recipientDomain: string;
  companyName?: string | null;
  subject: string | null;
  sentAt: string;
  mailbox?: string | null;
};

export type SkippedAlreadySentLead = {
  companyName: string;
  normalizedDomain: string;
  matchedEmail: string;
  sentAt: string;
};

/**
 * 导入前防重过滤：将待导入线索按 Foxmail/IMAP 真实已发送记录（`source === "imap_sent"`）过滤，
 * 命中精确收件邮箱或同公司非免费主域名时自动跳过，避免已发过邮件的机构再次进入发信池。
 */
export function partitionAlreadySentLeads<
  T extends { companyName: string; normalizedDomain: string; contactEmail?: string | null },
>(
  leads: T[],
  sentRecords: OutreachSentRecord[],
): {
  remaining: T[];
  skippedAlreadySent: SkippedAlreadySentLead[];
} {
  const byEmail = new Map<string, OutreachSentRecord>();
  const byDomain = new Map<string, OutreachSentRecord>();

  for (const rec of sentRecords) {
    if (rec.source !== "imap_sent") continue;
    const recEmail = normalizeEmailAddress(rec.recipientEmail);
    const recDomain = rec.recipientDomain
      .trim()
      .toLowerCase()
      .replace(/^www\./, "");

    if (recEmail && !byEmail.has(recEmail)) {
      byEmail.set(recEmail, rec);
    }
    if (recDomain && !isFreeEmailDomain(recDomain) && !byDomain.has(recDomain)) {
      byDomain.set(recDomain, rec);
    }
  }

  const remaining: T[] = [];
  const skippedAlreadySent: SkippedAlreadySentLead[] = [];

  for (const lead of leads) {
    const leadEmail = normalizeEmailAddress(lead.contactEmail);
    const checkableDomain = resolveCheckableCompanyDomain(leadEmail, lead.normalizedDomain);

    const matched =
      (leadEmail ? byEmail.get(leadEmail) : undefined) ??
      (checkableDomain ? byDomain.get(checkableDomain) : undefined);

    if (matched) {
      skippedAlreadySent.push({
        companyName: lead.companyName,
        normalizedDomain: lead.normalizedDomain,
        matchedEmail: matched.recipientEmail,
        sentAt: matched.sentAt,
      });
    } else {
      remaining.push(lead);
    }
  }

  return { remaining, skippedAlreadySent };
}

const EMAIL_EXTRACT_PATTERN = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;

/** 归一化邮箱地址（兼容 `"Name <a@b.com>"` 格式），非法输入返回空字符串。 */
export function normalizeEmailAddress(raw?: string | null): string {
  if (!raw) return "";
  const match = raw.trim().match(EMAIL_EXTRACT_PATTERN);
  return match ? match[0].toLowerCase() : "";
}

/** 提取邮箱 `@` 后的域名（去除前导 `www.` 并转小写）。 */
export function extractEmailDomain(email?: string | null): string {
  const normalized = normalizeEmailAddress(email);
  if (!normalized) return "";
  const domain = normalized.split("@")[1] ?? "";
  return domain.replace(/^www\./, "");
}

/** 判断域名是否为常见个人免费邮箱提供商，避免把同用 Gmail/QQ 邮箱的不同公司误判为同公司域名。 */
export function isFreeEmailDomain(domain?: string | null): boolean {
  if (!domain) return false;
  const cleaned = domain
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  return FREE_EMAIL_DOMAINS.has(cleaned);
}

/**
 * 解析用于「同公司域名」防重核对的主域名：
 *  1. 若线索自身的 `normalizedDomain` 非空且不是免费邮箱域名，优先采用；
 *  2. 否则回退使用收件邮箱的域名（同样排除免费邮箱域名）。
 */
export function resolveCheckableCompanyDomain(
  recipientEmail?: string | null,
  normalizedDomain?: string | null,
): string {
  const cleanLeadDomain = (normalizedDomain ?? "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  if (cleanLeadDomain && !isFreeEmailDomain(cleanLeadDomain)) {
    return cleanLeadDomain;
  }

  const emailDomain = extractEmailDomain(recipientEmail);
  if (emailDomain && !isFreeEmailDomain(emailDomain)) {
    return emailDomain;
  }

  return "";
}

function fnv1aHex(input: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
}

/**
 * 为已发送邮件或 Foxmail 唤起事件生成确定性、长度不超过 200 字符的幂等去重指纹。
 */
export function buildSentRecordFingerprint({
  source,
  messageId,
  recipientEmail,
  sentAtIso,
  subject,
}: {
  source: OutreachSentRecordSource;
  messageId?: string | null;
  recipientEmail: string;
  sentAtIso: string;
  subject?: string | null;
}): string {
  const email = normalizeEmailAddress(recipientEmail) || "unknown";
  const subjectHash = fnv1aHex((subject ?? "").trim().toLowerCase());

  if (source === "imap_sent") {
    const cleanMsgId = (messageId ?? "").trim().replace(/^<|>$/g, "");
    if (cleanMsgId) {
      const direct = `imap:${cleanMsgId}:${email}`;
      return direct.length <= 180 ? direct : `imap:${fnv1aHex(cleanMsgId)}:${email.slice(0, 120)}`;
    }
    return `imap_ts:${sentAtIso.slice(0, 19)}:${email}:${subjectHash}`;
  }

  // Foxmail 唤起记录按小时窗口聚合，避免手误连点产生多条冗余日志
  const hourBucket = sentAtIso.slice(0, 13);
  return `launch:${hourBucket}:${email}:${subjectHash}`.slice(0, 180);
}

/**
 * 合并多来源（实时 IMAP、历史同步表、站内线索、Foxmail 唤起日志）命中的重复记录并排序：
 * 精确邮箱命中优先于同域名命中，同级别按发信时间倒序排列。
 */
export function mergeAndSortDuplicateMatches(matches: DuplicateMatch[]): DuplicateMatch[] {
  const deduped = new Map<string, DuplicateMatch>();

  for (const item of matches) {
    const email = normalizeEmailAddress(item.recipientEmail) || item.recipientEmail.toLowerCase();
    const timeKey = item.sentAt ? item.sentAt.slice(0, 16) : "";
    const key = `${item.source}|${email}|${timeKey}`;
    const existing = deduped.get(key);

    if (!existing) {
      deduped.set(key, { ...item, recipientEmail: email });
      continue;
    }

    // 同一来源/收件人/分钟既匹配精确邮箱又匹配域名时，优先保留 exact_email
    if (existing.matchType === "same_domain" && item.matchType === "exact_email") {
      deduped.set(key, { ...item, recipientEmail: email });
    }
  }

  return Array.from(deduped.values()).sort((a, b) => {
    if (a.matchType !== b.matchType) {
      return a.matchType === "exact_email" ? -1 : 1;
    }
    return new Date(b.sentAt).getTime() - new Date(a.sentAt).getTime();
  });
}

/**
 * 使用前端已加载的历史发信记录实时比对单个线索，供卡片头部立即展示防重提示徽章。
 */
export function findLocalSentRecordMatches(
  records: OutreachSentRecord[],
  {
    recipientEmail,
    normalizedDomain,
  }: {
    recipientEmail?: string | null;
    normalizedDomain?: string | null;
  },
): DuplicateMatch[] {
  const targetEmail = normalizeEmailAddress(recipientEmail);
  const checkableDomain = resolveCheckableCompanyDomain(targetEmail, normalizedDomain);
  if (!targetEmail && !checkableDomain) {
    return [];
  }

  const hits: DuplicateMatch[] = [];

  for (const rec of records) {
    const recEmail = normalizeEmailAddress(rec.recipientEmail);
    const recDomain = rec.recipientDomain
      .trim()
      .toLowerCase()
      .replace(/^www\./, "");
    const source: DuplicateMatchSource =
      rec.source === "imap_sent" ? "imap_synced" : "foxmail_launch";

    if (targetEmail && recEmail === targetEmail) {
      hits.push({
        id: rec.id,
        matchType: "exact_email",
        source,
        recipientEmail: recEmail,
        recipientDomain: recDomain,
        subject: rec.subject,
        sentAt: rec.sentAt,
        mailbox: rec.mailbox,
      });
      continue;
    }

    if (checkableDomain && recDomain === checkableDomain && !isFreeEmailDomain(recDomain)) {
      hits.push({
        id: rec.id,
        matchType: "same_domain",
        source,
        recipientEmail: recEmail || rec.recipientEmail,
        recipientDomain: recDomain,
        subject: rec.subject,
        sentAt: rec.sentAt,
        mailbox: rec.mailbox,
      });
    }
  }

  return mergeAndSortDuplicateMatches(hits);
}

/**
 * 校验用户输入的 IMAP 服务器主机名是否为安全的公网域名，阻止 SSRF 探测内网/回环/云元数据服务。
 */
export function isSafeImapHost(rawHost?: string | null): boolean {
  if (!rawHost) return false;
  const host = rawHost
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, "");
  if (!host || host.length > 253) return false;

  if (
    host.includes("://") ||
    host.includes("/") ||
    host.includes("@") ||
    host.includes(":") ||
    /\s/.test(host)
  ) {
    return false;
  }

  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa") ||
    !host.includes(".")
  ) {
    return false;
  }

  // 禁止所有 IPv4 私有/回环/链路本地/CGNAT/组播地址（并避免纯 IP 直接直连元数据）
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((p) => Number.parseInt(p, 10));
    if (octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
      return false;
    }
    const [a, b] = octets;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    ) {
      return false;
    }
  }

  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/.test(
    host,
  );
}
