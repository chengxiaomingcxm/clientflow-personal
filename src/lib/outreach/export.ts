import { buildLinkedInConnectNote, isRoleBasedEmail } from "@/lib/outreach/campaigns";
import type { OutreachLead } from "@/lib/outreach/queries";

/**
 * 外联线索 CSV 导出工具（RFC-4180 转义 + UTF-8 BOM）：
 *  1. 导出「无个人邮箱域名 CSV」→ 直接导入 Apollo.io 批量反查决策人已验证邮箱；
 *  2. 导出「Instantly / Smartlead 发信 CSV」→ 零接口开发即可把已评分、已写信的高匹配线索推入外部预热发信平台。
 */

export function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function buildCsvRows(
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>,
): string {
  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((row) => row.map(escapeCsvCell).join(",")),
  ];
  return lines.join("\r\n");
}

function extractFirstName(contactName?: string | null): string {
  const trimmed = (contactName ?? "").trim();
  if (!trimmed) return "";
  return trimmed.split(/\s+/)[0] ?? "";
}

/**
 * 筛选需要交给 Apollo 补查个人邮箱的待处理线索（无邮箱，或仅有 info@/hello@ 通用邮箱）。
 */
export function selectLeadsForApolloEnrichment(leads: OutreachLead[]): OutreachLead[] {
  return leads.filter((lead) => {
    if (lead.status !== "new" && lead.status !== "evaluated") return false;
    const email = lead.contactEmail?.trim();
    return !email || isRoleBasedEmail(email);
  });
}

/**
 * 生成可导入 Apollo.io 批量反查决策人邮箱的 CSV 文本。
 */
export function buildApolloEnrichmentCsv(leads: OutreachLead[]): string {
  const headers = [
    "Company Name",
    "Website",
    "Domain",
    "Location",
    "Team Size",
    "Campaign",
    "Fit Score",
    "Current Email",
    "Email Type",
  ];

  const rows = leads.map((lead) => {
    const email = lead.contactEmail?.trim() ?? "";
    const emailType = !email ? "missing" : isRoleBasedEmail(email) ? "generic_role" : "personal";
    return [
      lead.companyName,
      lead.websiteUrl,
      lead.normalizedDomain,
      lead.location ?? "",
      lead.teamSize ?? "",
      lead.campaignKey,
      lead.fitScore ?? "",
      email,
      emailType,
    ];
  });

  return buildCsvRows(headers, rows);
}

/**
 * 筛选可导出至 Instantly / Smartlead 发信的待处理线索（有邮箱且未处理，默认支持仅导出个人邮箱）。
 */
export function selectLeadsForInstantlyExport(
  leads: OutreachLead[],
  options?: { personalEmailOnly?: boolean; strongFitOnly?: boolean },
): OutreachLead[] {
  const personalOnly = options?.personalEmailOnly ?? false;
  const strongOnly = options?.strongFitOnly ?? false;

  return leads.filter((lead) => {
    if (lead.status !== "new" && lead.status !== "evaluated") return false;
    const email = lead.contactEmail?.trim();
    if (!email) return false;
    if (personalOnly && isRoleBasedEmail(email)) return false;
    if (strongOnly && lead.fitVerdict !== "strong_fit") return false;
    return true;
  });
}

/**
 * 生成适配 Instantly.ai / Smartlead.ai 的标准发信变量 CSV。
 */
export function buildInstantlyCampaignCsv(
  leads: OutreachLead[],
  emailLanguage: "en" | "zh" = "en",
): string {
  const headers = [
    "email",
    "first_name",
    "company_name",
    "website",
    "location",
    "campaign",
    "fit_score",
    "email_type",
    "subject",
    "body",
    "specific_service_from_site",
    "linkedin_note",
  ];

  const rows = leads.map((lead) => {
    const email = lead.contactEmail?.trim() ?? "";
    const emailType = isRoleBasedEmail(email) ? "generic_role" : "personal";
    const specificService = (lead.fitSummary ?? lead.websiteSummary ?? "")
      .replace(/\s+/g, " ")
      .trim();
    const linkedinNote = buildLinkedInConnectNote({
      companyName: lead.companyName,
      contactName: lead.contactName,
      campaignKey: lead.campaignKey,
      emailLanguage,
    });

    return [
      email,
      extractFirstName(lead.contactName),
      lead.companyName,
      lead.websiteUrl,
      lead.location ?? "",
      lead.campaignKey,
      lead.fitScore ?? "",
      emailType,
      lead.emailSubject ?? "",
      lead.emailBody ?? "",
      specificService,
      linkedinNote,
    ];
  });

  return buildCsvRows(headers, rows);
}

/**
 * 在浏览器端触发带 UTF-8 BOM 的 CSV 文件下载（避免 Windows Excel 打开乱码）。
 */
export function downloadCsvFile(filename: string, csvContent: string): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const blob = new Blob([`\uFEFF${csvContent}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.setAttribute("download", filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
