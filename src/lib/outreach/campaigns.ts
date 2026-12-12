import type { OutreachCampaignKey } from "@/types/database";

/**
 * 外联多战役（Multi-Campaign / ICP）配置中心、通用邮箱识别与跟进序列草稿生成器（纯函数，前后端共用）。
 */

export const DOCPULSE_DEMO_URL = "https://docpulse-ai-production.up.railway.app/?lang=en";

export const OUTREACH_CAMPAIGN_KEYS: OutreachCampaignKey[] = [
  "docpulse_automation",
  "docpulse_accounting",
  "docpulse_freight",
  "design_agency",
];

export type DiscoveryPreset = {
  labelZh: string;
  labelEn: string;
  query: string;
};

export type DirectorySource = {
  name: string;
  url: string;
  tipZh: string;
  tipEn: string;
};

export type OutreachCampaignConfig = {
  key: OutreachCampaignKey;
  labelZh: string;
  labelEn: string;
  shortLabelZh: string;
  shortLabelEn: string;
  descriptionZh: string;
  descriptionEn: string;
  defaultOfferUrl: string;
  defaultIdealCriteria: string;
  directorySources: DirectorySource[];
  discoveryPresets: DiscoveryPreset[];
  /** 用于官网信号检测与离线启发式打分的正向关键词 */
  signalKeywords: string[];
  /** 用于过滤大型巨头或无关企业的负向关键词 */
  negativeKeywords: string[];
  /** 注入给 LLM 的角色设定与打分 Rubric */
  llmRolePrompt: string;
  llmRubricLines: string[];
  llmEmailAngleRules: string[];
};

export const OUTREACH_CAMPAIGNS: Record<OutreachCampaignKey, OutreachCampaignConfig> = {
  docpulse_automation: {
    key: "docpulse_automation",
    labelZh: "DocPulse AI · 自动化代理商 (n8n / Make)",
    labelEn: "DocPulse AI · Automation Agencies (n8n / Make)",
    shortLabelZh: "AI 自动化代理商",
    shortLabelEn: "Automation Agencies",
    descriptionZh:
      "面向 n8n / Make / Zapier / Odoo 自动化工作室，提供可私有化部署的发票明细提取 + 人工复核（HITL）与 HMAC Webhook 底座。",
    descriptionEn:
      "Target n8n / Make / Zapier / ERP automation agencies needing a self-hosted HITL invoice & document review workbench with webhooks.",
    defaultOfferUrl: DOCPULSE_DEMO_URL,
    defaultIdealCriteria:
      "Small-to-mid AI workflow automation, n8n/Make/Zapier, or ERP integration agencies (2-50 people) building document/invoice pipelines for clients. Async written communication only (no live calls).",
    directorySources: [
      {
        name: "n8n 官方伙伴目录",
        url: "https://n8n.io/partners/",
        tipZh: "精准 n8n 集成代理商与自动化工作室",
        tipEn: "Official n8n automation agencies & studios",
      },
      {
        name: "Make.com 伙伴目录",
        url: "https://www.make.com/en/partners-directory",
        tipZh: "按 US/UK/EU/SG 筛选后一键书签采集官网",
        tipEn: "Filter by US/UK/EU/SG and capture agency sites",
      },
      {
        name: "Zapier 认证专家",
        url: "https://zapier.com/experts",
        tipZh: "筛选 Accounting / Finance / Operations 标签",
        tipEn: "Filter by Accounting, Finance, or Operations tags",
      },
      {
        name: "Clutch 自动化榜单",
        url: "https://clutch.co/agencies/digital-strategy",
        tipZh: "搜 Workflow Automation，筛选 2–49 人团队",
        tipEn: "Search Workflow Automation, filter 2-49 staff",
      },
    ],
    discoveryPresets: [
      {
        labelZh: "n8n 发票/单据自动化机构",
        labelEn: "n8n Invoice & Doc Agencies",
        query: '"n8n" "automation agency" ("invoice" OR "document" OR "ERP")',
      },
      {
        labelZh: "Make / Zapier 财务自动化",
        labelEn: "Make / Zapier Accounting Auto",
        query: '"Make.com" OR "Zapier" "automation agency" "accounting" OR "bookkeeping"',
      },
      {
        labelZh: "AI 工作流与单据处理工作室",
        labelEn: "AI Workflow & Doc Studios",
        query: '"AI automation agency" "document processing" OR "data entry"',
      },
      {
        labelZh: "Odoo / NetSuite 自动化顾问",
        labelEn: "Odoo / NetSuite Consultants",
        query: '"Odoo" OR "NetSuite" "accounts payable" "automation" partner',
      },
    ],
    signalKeywords: [
      "n8n",
      "make.com",
      "integromat",
      "zapier",
      "workflow automation",
      "ai automation",
      "invoice processing",
      "document extraction",
      "accounts payable",
      "erp integration",
      "odoo",
      "xero",
      "quickbooks",
      "webhook",
      "airtable",
    ],
    negativeKeywords: [
      "accenture",
      "deloitte",
      "mckinsey",
      "pwc",
      "kpmg",
      "seo agency only",
      "social media marketing",
      "influencer marketing",
      "500+ employees",
    ],
    llmRolePrompt:
      "You evaluate whether an AI workflow / no-code / ERP automation agency is a strong fit for DocPulse AI (a self-hosted Docker human-in-the-loop document extraction workbench with line-item math checks, PDF coordinate highlights, and HMAC webhooks for n8n/Make/ERP), and draft a concise, Demo-First cold outreach email.",
    llmRubricLines: [
      "- 80-100 (strong_fit): Boutique AI automation, n8n/Make/Zapier, or Odoo/ERP integration agency (2-50 people) building operational or finance automations for clients.",
      "- 50-79 (possible_fit): General AI consultancy or digital operations studio that likely encounters PDF/invoice automation requests.",
      "- 0-49 (skip): Pure SEO/ads/branding agency, giant enterprise consultancy (500+ staff), direct competing IDP SaaS vendor, or parked domain.",
    ],
    llmEmailAngleRules: [
      "- Lead with a specific observation about their automation / integration services from the website.",
      "- Pitch DocPulse AI as a self-hosted Docker HITL layer (line items + deterministic math cross-check + click-to-highlight PDF coordinates + HMAC webhooks straight into n8n/Make) they can deploy or white-label for client builds.",
      `- Include the no-signup live demo URL (${DOCPULSE_DEMO_URL}) once cleanly.`,
      "- End with a zero-friction async CTA: invite them to reply with 2 redacted sample PDFs to get a working schema + webhook payload preview within 24h (no call needed).",
    ],
  },
  docpulse_accounting: {
    key: "docpulse_accounting",
    labelZh: "DocPulse AI · 外包记账 / 财税事务所",
    labelEn: "DocPulse AI · Bookkeeping & Accounting Firms",
    shortLabelZh: "记账 / 财税事务所",
    shortLabelEn: "Accounting Firms",
    descriptionZh:
      "面向使用 Xero / QuickBooks / NetSuite 的中小型外包记账与虚拟 CFO 事务所，解决多行明细发票校验、多币种核对与按客户数计费痛点。",
    descriptionEn:
      "Target outsourced bookkeeping, CAS, and fractional CFO firms using Xero/QuickBooks/NetSuite with recurring multi-line AP invoice bottlenecks.",
    defaultOfferUrl: DOCPULSE_DEMO_URL,
    defaultIdealCriteria:
      "Outsourced bookkeeping, cloud accounting, CAS, or fractional CFO firms (5-100 people) using Xero/QuickBooks/NetSuite and handling multi-line or multi-currency supplier invoices. Async email workflow preferred.",
    directorySources: [
      {
        name: "Xero 官方会计师目录",
        url: "https://www.xero.com/advisors/",
        tipZh: "按 UK/AU/US 筛选 Gold / Platinum 云端记账所",
        tipEn: "Filter Gold/Platinum cloud bookkeepers in UK/AU/US",
      },
      {
        name: "QuickBooks ProAdvisor",
        url: "https://quickbooks.intuit.com/find-an-accountant/",
        tipZh: "按城市筛选 Bookkeeping / AP 外包事务所",
        tipEn: "Search city-by-city for Bookkeeping & AP firms",
      },
      {
        name: "Apollo.io 决策人库",
        url: "https://www.apollo.io",
        tipZh: "按域名反查 Managing Partner / Controller 个人邮箱",
        tipEn: "Enrich domains for Partner / Controller verified emails",
      },
    ],
    discoveryPresets: [
      {
        labelZh: "Xero 应付账款记账事务所",
        labelEn: "Xero AP Bookkeeping Firms",
        query: '"Xero" "bookkeeping" "accounts payable" firm',
      },
      {
        labelZh: "QuickBooks 外包财税机构",
        labelEn: "QuickBooks Outsourced Accounting",
        query: '"QuickBooks" "outsourced accounting" "invoice" firm',
      },
      {
        labelZh: "虚拟 CFO 与多币种记账",
        labelEn: "Fractional CFO & Multi-Currency",
        query: '"fractional CFO" OR "cloud accounting" "accounts payable" "multi-currency"',
      },
      {
        labelZh: "招聘信号：正在招 AP 录单会计",
        labelEn: "Hiring Signal: AP Clerk Jobs",
        query: 'site:linkedin.com/jobs "Accounts Payable" "invoices" "Xero" OR "QuickBooks"',
      },
    ],
    signalKeywords: [
      "xero",
      "quickbooks",
      "netsuite",
      "sage",
      "accounts payable",
      "bookkeeping",
      "outsourced accounting",
      "fractional cfo",
      "dext",
      "hubdoc",
      "bill.com",
      "multi-currency",
      "vat",
      "supplier invoices",
    ],
    negativeKeywords: [
      "deloitte",
      "pwc",
      "ernst & young",
      "kpmg",
      "personal wealth management",
      "insurance broker",
    ],
    llmRolePrompt:
      "You evaluate whether a bookkeeping, outsourced accounting, or fractional CFO firm is a strong fit for DocPulse AI (a self-hosted invoice review workbench with multi-line item extraction, US/EU currency & math cross-checks, PDF coordinate verification, and 3-sheet audit-trail Excel export), and draft a concise Sample-First cold email.",
    llmRubricLines: [
      "- 80-100 (strong_fit): Cloud bookkeeping, outsourced accounting (CAS), or fractional CFO firm (5-100 people) using Xero/QuickBooks/NetSuite/Sage and managing client AP/vendor bills.",
      "- 50-79 (possible_fit): Traditional CPA or tax practice that also offers monthly bookkeeping/AP support.",
      "- 0-49 (skip): Big 4 accounting firm, pure personal wealth/tax advisor, software vendor site (e.g. Xero itself), or unrelated business.",
    ],
    llmEmailAngleRules: [
      "- Reference their accounting stack (e.g. Xero/QuickBooks/CAS) or client bookkeeping services naturally.",
      "- Highlight solving messy multi-line / multi-currency supplier invoices with deterministic math checks (`subtotal + tax == total`), click-to-highlight PDF coordinates, and 3-sheet audit Excel without per-entity SaaS fees.",
      `- Include the no-signup live demo URL (${DOCPULSE_DEMO_URL}) once cleanly.`,
      "- End with a Sample-First async CTA: invite them to reply with 2 redacted sample invoices to receive a structured Excel + math-check output within 24h via email (no call needed).",
    ],
  },
  docpulse_freight: {
    key: "docpulse_freight",
    labelZh: "DocPulse AI · 跨境物流 / 货代 / 报关行",
    labelEn: "DocPulse AI · Freight Forwarders & Customs",
    shortLabelZh: "跨境货代 / 报关行",
    shortLabelEn: "Freight & Customs",
    descriptionZh:
      "面向中小型国际货代、报关行与 3PL 团队，私有化提取商业发票、装箱单、提单与空运单并一键导出或推送 ERP。",
    descriptionEn:
      "Target mid-sized freight forwarders, customs brokers, and 3PL ops teams processing non-standard commercial invoices, packing lists, and AWBs.",
    defaultOfferUrl: DOCPULSE_DEMO_URL,
    defaultIdealCriteria:
      "Independent freight forwarders, customs brokers, and 3PL logistics companies (15-250 people) manually keying commercial invoices, packing lists, B/Ls, and AWBs into ERP/CargoWise. Async email benchmark preferred.",
    directorySources: [
      {
        name: "WCAworld 独立货代联盟",
        url: "https://www.wcaworld.com/directory",
        tipZh: "按 LA / Rotterdam / Hamburg / Singapore 等港口筛选",
        tipEn: "Filter independent forwarders by port city",
      },
      {
        name: "美国报关行协会 NCBFAA",
        url: "https://www.ncbfaa.org",
        tipZh: "Member Directory 查美国持牌报关行与货代",
        tipEn: "US licensed customs brokers & freight forwarders",
      },
      {
        name: "英国货代协会 BIFA",
        url: "https://www.bifa.org",
        tipZh: "Member Directory 查英国国际货运与清关机构",
        tipEn: "UK international freight & customs member directory",
      },
      {
        name: "JCtrans 杰西圈",
        url: "https://www.jctrans.com",
        tipZh: "筛选深圳 / 上海 / 宁波跨境货代与报关操作负责人",
        tipEn: "Cross-border forwarders in Shenzhen/Shanghai/Ningbo",
      },
    ],
    discoveryPresets: [
      {
        labelZh: "国际货代与报关行",
        labelEn: "Freight Forwarders & Customs",
        query: '"freight forwarder" "customs brokerage" "commercial invoice"',
      },
      {
        labelZh: "3PL 与 CargoWise 物流操作",
        labelEn: "3PL & CargoWise Logistics Ops",
        query: '"3PL" "freight forwarding" "CargoWise" OR "customs clearance"',
      },
      {
        labelZh: "空海运提单/装箱单操作商",
        labelEn: "Air/Ocean B/L & Packing List",
        query: '"customs broker" "packing list" "air waybill" OR "bill of lading"',
      },
      {
        labelZh: "招聘信号：正在招报关单证录单员",
        labelEn: "Hiring Signal: Customs Doc Clerk",
        query:
          'site:linkedin.com/jobs "Customs Documentation" OR "Import Documentation" "data entry"',
      },
    ],
    signalKeywords: [
      "freight forwarding",
      "freight forwarder",
      "customs clearance",
      "customs broker",
      "customs brokerage",
      "air freight",
      "ocean freight",
      "bill of lading",
      "commercial invoice",
      "packing list",
      "air waybill",
      "3pl",
      "cargowise",
      "supply chain",
      "import",
      "export",
    ],
    negativeKeywords: [
      "maersk",
      "dhl",
      "fedex",
      "ups",
      "kuehne+nagel",
      "moving company",
      "local courier",
      "food delivery",
    ],
    llmRolePrompt:
      "You evaluate whether a freight forwarder, customs broker, or 3PL logistics operator is a strong fit for DocPulse AI (a private-cloud Docker workbench for extracting multi-line commercial invoices, packing lists, and AWBs with math checks, PDF coordinate verification, and ERP JSON/Excel export), and draft a concise Sample-First cold email.",
    llmRubricLines: [
      "- 80-100 (strong_fit): Independent international freight forwarder, customs broker, or 3PL (15-250 people) handling cross-border commercial invoices, packing lists, B/Ls, and AWBs.",
      "- 50-79 (possible_fit): Regional warehousing, import/export trading, or supply chain operator with moderate customs/shipping paperwork.",
      "- 0-49 (skip): Global shipping/express mega-carrier (DHL/FedEx/Maersk), local moving/courier service, competing logistics SaaS vendor, or parked domain.",
    ],
    llmEmailAngleRules: [
      "- Reference their specific freight, customs clearance, or import/export lanes from the website.",
      "- Emphasize private-cloud/Docker deployment (shipment data stays inside their network), multi-line commercial invoice & packing list extraction, automatic total cross-checks, and 10-second PDF coordinate verification before ERP import.",
      `- Include the no-signup live demo URL (${DOCPULSE_DEMO_URL}) once cleanly.`,
      "- End with an async CTA: invite them to reply with 2 redacted commercial invoices or AWBs to receive a custom template + Excel accuracy preview within 24h (no call needed).",
    ],
  },
  design_agency: {
    key: "design_agency",
    labelZh: "全栈开发外包 · 海外设计 / 品牌工作室",
    labelEn: "Full-Stack Overflow · Design & Branding Studios",
    shortLabelZh: "设计 / 品牌工作室",
    shortLabelEn: "Design Studios",
    descriptionZh:
      "你原有的独立全栈外包战役：面向海外数字设计、品牌与 Webflow/Framer 工作室，提供 Next.js / React / AI 全栈溢出开发支持。",
    descriptionEn:
      "Original full-stack overflow campaign targeting boutique digital design, branding, UI/UX, and Webflow/Framer studios.",
    defaultOfferUrl: "",
    defaultIdealCriteria:
      "Boutique digital design, branding, and UI/UX agencies (2-30 people) without a large in-house engineering team.",
    directorySources: [
      {
        name: "Clutch 数字设计榜单",
        url: "https://clutch.co/agencies/digital-design",
        tipZh: "筛选 2–49 人数字设计工作室，点书签整页抓取",
        tipEn: "Filter 2-49 person digital design studios",
      },
      {
        name: "Clutch 品牌与 UI/UX",
        url: "https://clutch.co/agencies/branding",
        tipZh: "精品品牌工作室常有 Next.js / Web 开发溢出需求",
        tipEn: "Boutique branding studios with dev overflow needs",
      },
      {
        name: "Apollo.io 决策人库",
        url: "https://www.apollo.io",
        tipZh: "导入域名反查 Founder / Creative Director 个人邮箱",
        tipEn: "Find Founder / Creative Director verified emails",
      },
    ],
    discoveryPresets: [
      {
        labelZh: "海外数字设计工作室",
        labelEn: "Digital Design Studios",
        query: "digital design agency studio",
      },
      {
        labelZh: "品牌与 UI/UX 机构",
        labelEn: "Branding & UI/UX",
        query: "branding UI UX design studio",
      },
      {
        labelZh: "Webflow / Framer 工作室",
        labelEn: "Webflow & Framer Studios",
        query: "Webflow Framer design agency",
      },
    ],
    signalKeywords: [
      "design",
      "brand",
      "branding",
      "creative",
      "ui/ux",
      "ux",
      "visual",
      "identity",
      "studio",
      "webflow",
      "framer",
      "figma",
    ],
    negativeKeywords: [
      "in-house engineering team",
      "software engineering firm",
      "enterprise devops",
      "100+ engineers",
      "500+ employees",
    ],
    llmRolePrompt:
      "You evaluate whether a digital design/branding agency is a good fit for an independent full-stack developer offering overflow engineering partnership, and draft a concise, personalized cold outreach email.",
    llmRubricLines: [
      "- 80-100 (strong_fit): Pure design, branding, UI/UX, Webflow, or boutique creative studio with no large in-house software engineering team — high need for an external full-stack partner.",
      "- 50-79 (possible_fit): Mixed digital agency that may still need overflow frontend/Next.js/AI capacity.",
      "- 0-49 (skip): Large enterprise software consultancy with big internal engineering teams, unrelated business, or parked domain.",
    ],
    llmEmailAngleRules: [
      "- Reference specific services or work from the agency's website naturally in the email.",
      "- Highlight only 4-5 most relevant skills instead of repeating a full resume list.",
    ],
  },
};

export function normalizeCampaignKey(raw?: string | null): OutreachCampaignKey {
  if (
    raw === "docpulse_automation" ||
    raw === "docpulse_accounting" ||
    raw === "docpulse_freight" ||
    raw === "design_agency"
  ) {
    return raw;
  }
  return "design_agency";
}

export function getCampaignConfig(key?: string | null): OutreachCampaignConfig {
  return OUTREACH_CAMPAIGNS[normalizeCampaignKey(key)];
}

/**
 * 识别回复率极低的企业通用/角色邮箱（如 info@、hello@、sales@、support@）。
 */
const ROLE_BASED_LOCAL_PARTS = new Set([
  "info",
  "hello",
  "hi",
  "contact",
  "contactus",
  "sales",
  "support",
  "help",
  "admin",
  "office",
  "team",
  "enquiries",
  "enquiry",
  "inquiries",
  "inquiry",
  "general",
  "mail",
  "noreply",
  "no-reply",
  "donotreply",
  "billing",
  "accounts",
  "hr",
  "careers",
  "jobs",
  "press",
  "media",
  "marketing",
  "newbiz",
  "studio",
  "work",
]);

export function isRoleBasedEmail(email?: string | null): boolean {
  if (!email) return false;
  const trimmed = email.trim().toLowerCase();
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0) return false;
  const local = trimmed.slice(0, atIndex).replace(/[._+-]/g, "");
  const rawLocal = trimmed.slice(0, atIndex);
  return ROLE_BASED_LOCAL_PARTS.has(rawLocal) || ROLE_BASED_LOCAL_PARTS.has(local);
}

/**
 * 将邮箱列表排序：个人决策人邮箱优先于 info@/hello@ 等通用邮箱。
 */
export function prioritizePersonalEmails(emails: string[]): string[] {
  const unique = Array.from(new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean)));
  return unique.sort((a, b) => {
    const aRole = isRoleBasedEmail(a) ? 1 : 0;
    const bRole = isRoleBasedEmail(b) ? 1 : 0;
    return aRole - bRole;
  });
}

/**
 * 判断某条已发送线索是否已到跟进日期（默认 follow_up_stage < 3 且 follow_up_at <= today）。
 */
export function isLeadFollowUpDue(
  lead: {
    status: string;
    followUpAt: string | null;
    followUpStage?: number;
  },
  todayIsoDate: string = new Date().toISOString().slice(0, 10),
): boolean {
  if (lead.status !== "sent") return false;
  if ((lead.followUpStage ?? 0) >= 3) return false;
  if (!lead.followUpAt) return false;
  return lead.followUpAt <= todayIsoDate;
}

/**
 * 生成 Day +3（step=1）或 Day +7（step=2）的极短全异步跟进草稿，复用 `Re:` 主题保持同一邮件线程。
 */
export function buildFollowUpEmailDraft({
  companyName,
  contactName,
  originalSubject,
  campaignKey,
  step,
  emailLanguage,
  signature,
}: {
  companyName: string;
  contactName?: string | null;
  originalSubject?: string | null;
  campaignKey: OutreachCampaignKey;
  step: 1 | 2;
  emailLanguage: "en" | "zh";
  signature?: string | null;
}): { subject: string; body: string } {
  const cleanOriginal = (originalSubject ?? "").trim();
  const subject = cleanOriginal
    ? /^re:/i.test(cleanOriginal)
      ? cleanOriginal
      : `Re: ${cleanOriginal}`
    : emailLanguage === "zh"
      ? `Re: 关于 ${companyName} 的文档自动化合作`
      : `Re: Quick follow-up for ${companyName}`;

  const firstName = contactName?.trim().split(/\s+/)[0] || "";
  const greetingEn = firstName ? `Hi ${firstName},` : `Hi ${companyName} team,`;
  const greetingZh = firstName ? `${firstName} 您好：` : `${companyName} 团队您好：`;
  const cleanSig = (signature ?? "").trim();

  let paragraphs: string[];

  if (emailLanguage === "zh") {
    if (step === 1) {
      paragraphs =
        campaignKey === "design_agency"
          ? [
              greetingZh,
              "轻提醒一下上一封邮件，以免被收件箱淹没。",
              "如果近期有设计稿需要高保真全栈落地或 AI 工作流补位，随时直接邮件回复发我需求说明或 Figma 链接即可，全程异步协作。",
            ]
          : [
              greetingZh,
              "轻提醒一下上一封邮件。免注册在线 Demo 已内置 3 行明细发票样本，30 秒即可体验财务勾稽红框拦截、原文坐标联动与 Webhook 推送：",
              DOCPULSE_DEMO_URL,
              "如果方便，随时回复发我 2 份脱敏单据样本，我 24 小时内免费跑出结构化结果发您对比（无需开会）。",
            ];
    } else {
      paragraphs = [
        greetingZh,
        "最后轻提醒一次，不打扰您的收件箱。",
        campaignKey === "design_agency"
          ? "之后如果团队遇到排期紧张需要外部全栈开发支持，随时回复这封邮件联系我即可。祝工作顺利！"
          : "之后如果团队遇到复杂单据明细核对或私有化文档提取需求，随时回复这封邮件发样本给我测试即可。祝工作顺利！",
      ];
    }
  } else {
    if (step === 1) {
      if (campaignKey === "docpulse_automation") {
        paragraphs = [
          greetingEn,
          "Quick bump in case this got buried.",
          `The live demo has a built-in 3-line invoice where you can test the math-mismatch alert, click-to-highlight PDF coordinates, and signed n8n/Make webhook payload in ~30 seconds: ${DOCPULSE_DEMO_URL}`,
          "Happy to test 2 redacted client PDFs async via email if useful.",
        ];
      } else if (campaignKey === "docpulse_accounting") {
        paragraphs = [
          greetingEn,
          "Quick follow-up—if your team handles messy multi-line or multi-currency vendor bills, you can click the built-in invoice inside this 15-second demo to see the math cross-check + 3-sheet audit Excel:",
          DOCPULSE_DEMO_URL,
          "Happy to benchmark 2 redacted bills for you anytime over email (no call needed).",
        ];
      } else if (campaignKey === "docpulse_freight") {
        paragraphs = [
          greetingEn,
          "Quick follow-up—the workbench includes a no-code template editor (with a cross-border waybill preset) and runs inside your own Docker/VPC so shipment data stays private:",
          DOCPULSE_DEMO_URL,
          "Happy to test 2 redacted commercial invoices or AWBs async whenever convenient.",
        ];
      } else {
        paragraphs = [
          greetingEn,
          "Quick bump in case my last note got buried.",
          "Whenever your team needs dependable async Next.js / full-stack overflow support, feel free to reply here with a brief scope or Figma link.",
        ];
      }
    } else {
      paragraphs = [
        greetingEn,
        "Won't crowd your inbox—closing the loop here.",
        campaignKey === "design_agency"
          ? "Feel free to keep my email handy whenever an upcoming build needs extra full-stack engineering capacity."
          : "Feel free to bookmark the no-signup demo for whenever private-cloud invoice, contract, or shipping document extraction with human review comes up.",
      ];
    }
  }

  if (cleanSig) {
    paragraphs.push(cleanSig);
  }

  return {
    subject,
    body: paragraphs.join("\n\n"),
  };
}

const LINKEDIN_SENT_MARKER_REGEX = /\[LI_SENT(?:\s+\d{4}-\d{2}-\d{2})?\]/i;

/**
 * 判断该线索是否已经在备注中标记过 LinkedIn Connect 已发送（复用现有 `notes` 字段，免 DB 迁移）。
 */
export function hasLinkedInConnectSent(notes?: string | null): boolean {
  if (!notes) return false;
  return LINKEDIN_SENT_MARKER_REGEX.test(notes);
}

/**
 * 在线索备注中幂等地写入 `[LI_SENT YYYY-MM-DD]` 标记。
 */
export function markLinkedInConnectInNotes(
  notes?: string | null,
  dateStr: string = new Date().toISOString().slice(0, 10),
): string {
  const existing = (notes ?? "").trim();
  if (hasLinkedInConnectSent(existing)) {
    return existing;
  }
  const marker = `[LI_SENT ${dateStr}]`;
  return existing ? `${existing}\n${marker}` : marker;
}

/**
 * 判断一条已发送线索是否进入 LinkedIn 协同队列，并区分“已满 24h · 今日优先”与“刚发首封 · 建议次日加”。
 */
export function getLinkedInSynergyState(
  lead: {
    status: string;
    sentAt: string | null;
    notes?: string | null;
  },
  todayIsoDate: string = new Date().toISOString().slice(0, 10),
): "due_now" | "tomorrow" | "done" | "ineligible" {
  if (lead.status !== "sent") return "ineligible";
  if (hasLinkedInConnectSent(lead.notes)) return "done";
  const sentDate = lead.sentAt ? lead.sentAt.slice(0, 10) : "";
  if (sentDate && todayIsoDate && sentDate < todayIsoDate) {
    return "due_now";
  }
  return "tomorrow";
}

/**
 * 生成 LinkedIn Day +1 协同附言（严格 ≤ 280 字符、纯文本无链接，降低账号风控）。
 */
export function buildLinkedInConnectNote({
  companyName,
  contactName,
  campaignKey,
  emailLanguage,
}: {
  companyName: string;
  contactName?: string | null;
  campaignKey: OutreachCampaignKey;
  emailLanguage: "en" | "zh";
}): string {
  const firstName = contactName?.trim().split(/\s+/)[0] || "";
  const shortCompany = companyName.trim().slice(0, 42);
  let draft: string;

  if (emailLanguage === "zh") {
    const hi = firstName ? `${firstName} 你好，` : `你好，看到你在 ${shortCompany} 负责业务，`;
    if (campaignKey === "docpulse_automation") {
      draft = `${hi}刚发了封简短邮件到你邮箱，分享了一套可私有化部署给 n8n/Make 客户的单据明细复核底座。无需开会，如有 2 份脱敏发票样本欢迎随时发我免费跑测。`;
    } else if (campaignKey === "docpulse_accounting") {
      draft = `${hi}刚发了封简短邮件，分享我们做的一款私有化多行发票校验与审计表导出工具，适合 Xero/QB 团队。无需开会，随时可发 2 份脱敏账单让我帮你试跑。`;
    } else if (campaignKey === "docpulse_freight") {
      draft = `${hi}刚发了封简短邮件，分享一套可内网部署的商业发票/装箱单/提单自动提取与坐标核对工具。无需开会，如有 2 份脱敏单证欢迎随时发我测试准确率。`;
    } else {
      draft = `${hi}刚发了封简短邮件自我介绍——我是一名独立全栈工程师（Next.js/React/AI），长期为海外设计团队提供异步外包开发支持，很高兴先加个好友保持联系。`;
    }
  } else {
    const hi = firstName ? `Hi ${firstName},` : `Hi ${shortCompany} team,`;
    if (campaignKey === "docpulse_automation") {
      draft = `${hi} sent a quick note to your inbox—I built a self-hosted HITL invoice/document review workbench with webhooks for n8n & Make agencies. No call needed; happy to run 2 redacted sample PDFs anytime.`;
    } else if (campaignKey === "docpulse_accounting") {
      draft = `${hi} sent a short note to your inbox—I built a self-hosted multi-line invoice review & audit-Excel tool for bookkeeping teams. No call needed; happy to benchmark 2 redacted bills for you anytime.`;
    } else if (campaignKey === "docpulse_freight") {
      draft = `${hi} sent a brief note to your inbox—I built a private-cloud Docker tool for commercial invoice, packing list & AWB extraction with PDF review. Happy to test 2 redacted sample docs async anytime.`;
    } else {
      draft = `${hi} sent a quick note to your inbox—I'm an independent full-stack dev (Next.js/React/AI) helping boutique studios with async overflow builds. Would love to connect here.`;
    }
  }

  return draft.length <= 280 ? draft : `${draft.slice(0, 277).trimEnd()}...`;
}

/**
 * 构建 LinkedIn 找人搜索链接（已有精准 linkedinUrl 时直接复用）。
 */
export function buildLinkedInSearchUrl(lead: {
  companyName: string;
  contactName?: string | null;
  linkedinUrl?: string | null;
  campaignKey: OutreachCampaignKey;
}): string {
  if (lead.linkedinUrl?.trim()) {
    return lead.linkedinUrl.trim();
  }
  const roleHint =
    lead.campaignKey === "docpulse_automation"
      ? "Founder Automation"
      : lead.campaignKey === "docpulse_accounting"
        ? "Managing Partner Bookkeeping"
        : lead.campaignKey === "docpulse_freight"
          ? "Operations Director Customs"
          : "Founder Creative Director";
  const keywords = lead.contactName?.trim()
    ? `${lead.contactName.trim()} ${lead.companyName.trim()}`
    : `${lead.companyName.trim()} ${roleHint}`;
  return `https://www.linkedin.com/search/results/people/?keywords=${encodeURIComponent(keywords)}`;
}
