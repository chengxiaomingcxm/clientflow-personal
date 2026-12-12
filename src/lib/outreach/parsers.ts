import type { OutreachLeadSource } from "@/types/database";

/**
 * 外联线索 URL 归一化、SSRF 安全校验、目录域名过滤与多源导入解析器（纯函数）。
 */

export const MAX_OUTREACH_BATCH_SIZE = 100;

export type ParsedLeadInput = {
  companyName: string;
  websiteUrl: string;
  normalizedDomain: string;
  source: OutreachLeadSource;
  sourceUrl?: string;
  location?: string;
  teamSize?: string;
  contactName?: string;
  contactEmail?: string;
  notes?: string;
};

const DIRECTORY_AND_SOCIAL_DOMAINS = new Set([
  "clutch.co",
  "r.clutch.co",
  "linkedin.com",
  "facebook.com",
  "fb.com",
  "instagram.com",
  "dribbble.com",
  "behance.net",
  "yelp.com",
  "glassdoor.com",
  "indeed.com",
  "x.com",
  "twitter.com",
  "youtube.com",
  "youtu.be",
  "reddit.com",
  "wikipedia.org",
  "github.com",
  "medium.com",
  "pinterest.com",
  "tiktok.com",
  "goodfirms.co",
  "sortlist.com",
  "designrush.com",
  "awwwards.com",
  "upwork.com",
  "fiverr.com",
  "google.com",
  "maps.google.com",
  "apple.com",
  "apps.apple.com",
  "play.google.com",
  // 垂直行业伙伴目录与名录站点（避免误将目录自身域名当成客户入库）
  "make.com",
  "n8n.io",
  "zapier.com",
  "xero.com",
  "intuit.com",
  "wcaworld.com",
  "ncbfaa.org",
  "bifa.org",
  "jctrans.com",
  "apollo.io",
]);

const EMAIL_PATTERN = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/;

/**
 * 将 `r.clutch.co/redirect?...&u=...` 跳板链接解包为真实供应商官网 URL。
 */
export function unwrapClutchRedirectUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return "";

  try {
    const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
    const parsed = new URL(candidate);
    if (parsed.hostname.toLowerCase() === "r.clutch.co") {
      const target =
        parsed.searchParams.get("u") ??
        parsed.searchParams.get("url") ??
        parsed.searchParams.get("target");
      if (target && target.trim().length > 0) {
        return target.trim();
      }
    }
  } catch {
    return trimmed;
  }

  return trimmed;
}

/**
 * 校验一个 URL 是否为允许服务端抓取的公网 HTTP(S) 地址，防止 SSRF 访问内网或云元数据。
 */
export function isPublicWebsiteUrl(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }

  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return false;
  }

  if (parsed.username || parsed.password) {
    return false;
  }

  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost")) {
    return false;
  }

  if (
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa") ||
    !host.includes(".")
  ) {
    return false;
  }

  // 禁止 IPv6 回环与私有/链路本地地址
  if (
    host === "::1" ||
    host.startsWith("fe80:") ||
    host.startsWith("fc") ||
    host.startsWith("fd")
  ) {
    return false;
  }

  // 检查 IPv4 私有网段、回环、链路本地（含 AWS/GCP 元数据 169.254.169.254）与 CGNAT
  const ipv4Match = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4Match) {
    const octets = ipv4Match.slice(1).map((part) => Number.parseInt(part, 10));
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

  return true;
}

/**
 * 判断规范化域名是否为聚合榜单/社交平台而非独立设计/开发机构官网。
 */
export function isDirectoryDomain(normalizedDomain: string): boolean {
  const domain = normalizedDomain.toLowerCase().replace(/^www\./, "");
  for (const blocked of DIRECTORY_AND_SOCIAL_DOMAINS) {
    if (domain === blocked || domain.endsWith(`.${blocked}`)) {
      return true;
    }
  }
  return false;
}

/**
 * 归一化官网 URL，返回 `{ websiteUrl, normalizedDomain }`；非法或内网地址返回 `null`。
 */
export function normalizeWebsiteUrl(
  rawUrl: string,
): { websiteUrl: string; normalizedDomain: string } | null {
  const unwrapped = unwrapClutchRedirectUrl(rawUrl);
  const cleaned = unwrapped.trim().replace(/^<|>$/g, "");
  if (!cleaned || cleaned.length > 500) {
    return null;
  }

  const withScheme = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
  if (!isPublicWebsiteUrl(withScheme)) {
    return null;
  }

  try {
    const parsed = new URL(withScheme);
    const normalizedDomain = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!normalizedDomain || normalizedDomain.length < 3 || normalizedDomain.length > 255) {
      return null;
    }

    // 保留根路径或非空路径，去掉追踪参数（utm_* / ref）
    const cleanParams = new URLSearchParams();
    for (const [k, v] of parsed.searchParams.entries()) {
      if (!/^utm_/i.test(k) && k.toLowerCase() !== "ref") {
        cleanParams.set(k, v);
      }
    }
    const search = cleanParams.toString();
    const pathname = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, "");
    const websiteUrl = `${parsed.protocol}//${parsed.hostname.toLowerCase()}${pathname}${search ? `?${search}` : ""}`;

    return { websiteUrl, normalizedDomain };
  } catch {
    return null;
  }
}

export function deriveCompanyNameFromDomain(normalizedDomain: string): string {
  const stem = normalizedDomain.split(".")[0] ?? normalizedDomain;
  const words = stem
    .split(/[-_]+/)
    .map((w) => w.trim())
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1));
  return words.join(" ") || normalizedDomain;
}

export function extractValidEmail(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const match = raw.trim().match(EMAIL_PATTERN);
  return match ? match[0].toLowerCase() : undefined;
}

/**
 * 解析批量粘贴文本（支持每行 URL、`公司名 | URL` 或 `公司名, URL, 邮箱`），并按域名去重。
 */
export function parseBulkUrlLines(input: string): ParsedLeadInput[] {
  const lines = input
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  const seen = new Set<string>();
  const results: ParsedLeadInput[] = [];

  for (const line of lines) {
    if (results.length >= MAX_OUTREACH_BATCH_SIZE) break;

    let rawUrl = "";
    let companyName = "";
    let contactEmail: string | undefined;

    if (line.includes("|")) {
      const parts = line.split("|").map((p) => p.trim());
      if (parts.length >= 2) {
        if (/^https?:\/\/|\.[a-z]{2,}/i.test(parts[0]) && !parts[0].includes(" ")) {
          rawUrl = parts[0];
          companyName = parts[1];
        } else {
          companyName = parts[0];
          rawUrl = parts[1];
        }
        contactEmail = extractValidEmail(parts[2]);
      }
    } else if (line.includes(",")) {
      const parts = line.split(",").map((p) => p.trim());
      const urlIndex = parts.findIndex(
        (p) =>
          /^https?:\/\//i.test(p) || (/^[a-z0-9.-]+\.[a-z]{2,}(\/|$)/i.test(p) && !p.includes("@")),
      );
      if (urlIndex !== -1) {
        rawUrl = parts[urlIndex];
        companyName = parts.find((_, idx) => idx !== urlIndex && !parts[idx].includes("@")) ?? "";
        contactEmail = parts.map((p) => extractValidEmail(p)).find(Boolean);
      }
    } else {
      rawUrl = line.split(/\s+/)[0] ?? "";
    }

    const normalized = normalizeWebsiteUrl(rawUrl);
    if (!normalized || isDirectoryDomain(normalized.normalizedDomain)) {
      continue;
    }

    if (seen.has(normalized.normalizedDomain)) {
      continue;
    }
    seen.add(normalized.normalizedDomain);

    results.push({
      companyName: (companyName || deriveCompanyNameFromDomain(normalized.normalizedDomain)).slice(
        0,
        200,
      ),
      websiteUrl: normalized.websiteUrl,
      normalizedDomain: normalized.normalizedDomain,
      source: "manual",
      ...(contactEmail ? { contactEmail } : {}),
    });
  }

  return results;
}

/** RFC-4180 安全 CSV 行解析，支持引号内逗号与双引号转义。 */
function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = "";
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, "");

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      currentRow.push(currentField.trim());
      currentField = "";
    } else if (ch === "\r" || ch === "\n") {
      if (ch === "\r" && text[i + 1] === "\n") {
        i += 1;
      }
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      currentField = "";
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

function findColumnIndex(headers: string[], candidates: string[]): number {
  const normalizedHeaders = headers.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  for (const candidate of candidates) {
    const idx = normalizedHeaders.indexOf(candidate);
    if (idx !== -1) return idx;
  }
  for (const candidate of candidates) {
    const idx = normalizedHeaders.findIndex((h) => h.includes(candidate));
    if (idx !== -1) return idx;
  }
  return -1;
}

/**
 * 解析 Apollo / Hunter / 表格导出的 CSV 文本，自动映射公司、官网、邮箱、联系人、人数与地区字段。
 */
export function parseLeadsCsv(csvText: string): ParsedLeadInput[] {
  const rows = parseCsvRows(csvText);
  if (rows.length < 2) {
    return [];
  }

  const headers = rows[0];
  const companyIdx = findColumnIndex(headers, [
    "companyname",
    "company",
    "organization",
    "agency",
    "accountname",
    "name",
  ]);
  const websiteIdx = findColumnIndex(headers, [
    "website",
    "websiteurl",
    "companywebsite",
    "domain",
    "url",
    "homepage",
  ]);
  const emailIdx = findColumnIndex(headers, [
    "email",
    "workemail",
    "businessemail",
    "contactemail",
  ]);
  const fullNameIdx = findColumnIndex(headers, ["contactname", "fullname", "personname"]);
  const firstNameIdx = findColumnIndex(headers, ["firstname"]);
  const lastNameIdx = findColumnIndex(headers, ["lastname"]);
  const locationIdx = findColumnIndex(headers, ["location", "city", "country", "headquarters"]);
  const teamSizeIdx = findColumnIndex(headers, [
    "employees",
    "numemployees",
    "teamsize",
    "headcount",
    "companysize",
  ]);
  const notesIdx = findColumnIndex(headers, ["notes", "description", "industry", "keywords"]);

  if (websiteIdx === -1 && emailIdx === -1) {
    return [];
  }

  const seen = new Set<string>();
  const results: ParsedLeadInput[] = [];

  for (let i = 1; i < rows.length; i += 1) {
    if (results.length >= MAX_OUTREACH_BATCH_SIZE) break;

    const row = rows[i];
    const rawWebsite = websiteIdx !== -1 ? (row[websiteIdx] ?? "") : "";
    const email = emailIdx !== -1 ? extractValidEmail(row[emailIdx]) : undefined;

    // 若缺少 Website 列但有企业邮箱，则回退推导企业域名
    let websiteCandidate = rawWebsite;
    if (!websiteCandidate && email) {
      const domainPart = email.split("@")[1];
      if (domainPart && !/^(gmail|outlook|hotmail|yahoo|icloud|qq|163)\.com$/i.test(domainPart)) {
        websiteCandidate = `https://${domainPart}`;
      }
    }

    const normalized = normalizeWebsiteUrl(websiteCandidate);
    if (!normalized || isDirectoryDomain(normalized.normalizedDomain)) {
      continue;
    }

    if (seen.has(normalized.normalizedDomain)) {
      continue;
    }
    seen.add(normalized.normalizedDomain);

    const rawCompany = companyIdx !== -1 ? (row[companyIdx] ?? "").trim() : "";
    const first = firstNameIdx !== -1 ? (row[firstNameIdx] ?? "").trim() : "";
    const last = lastNameIdx !== -1 ? (row[lastNameIdx] ?? "").trim() : "";
    const combinedName = [first, last].filter(Boolean).join(" ").trim();
    const contactName =
      (fullNameIdx !== -1 ? (row[fullNameIdx] ?? "").trim() : "") || combinedName || undefined;

    results.push({
      companyName: (rawCompany || deriveCompanyNameFromDomain(normalized.normalizedDomain)).slice(
        0,
        200,
      ),
      websiteUrl: normalized.websiteUrl,
      normalizedDomain: normalized.normalizedDomain,
      source: "csv",
      ...(contactName ? { contactName: contactName.slice(0, 120) } : {}),
      ...(email ? { contactEmail: email } : {}),
      ...(locationIdx !== -1 && row[locationIdx]
        ? { location: row[locationIdx].slice(0, 160) }
        : {}),
      ...(teamSizeIdx !== -1 && row[teamSizeIdx]
        ? { teamSize: row[teamSizeIdx].slice(0, 80) }
        : {}),
      ...(notesIdx !== -1 && row[notesIdx] ? { notes: row[notesIdx].slice(0, 1000) } : {}),
    });
  }

  return results;
}
