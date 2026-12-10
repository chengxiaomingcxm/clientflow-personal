import { z } from "zod";

import {
  DOCPULSE_DEMO_URL,
  getCampaignConfig,
  isRoleBasedEmail,
  normalizeCampaignKey,
  prioritizePersonalEmails,
} from "@/lib/outreach/campaigns";
import { extractLocationHintFromWebsiteText } from "@/lib/outreach/timezone";
import type { OutreachCampaignKey, OutreachFitVerdict } from "@/types/database";

/**
 * 外联线索评估结构化校验 Schema 与离线确定性启发式评估器（纯函数）。
 *
 * 未配置 `AI_API_KEY` 且未填写 BYOK 时自动降级使用本模块生成基础评估与开发信草案。
 */

export const outreachEvaluationSchema = z.object({
  fitScore: z.coerce
    .number()
    .finite()
    .transform((val) => Math.round(val))
    .pipe(z.number().int().min(0).max(100)),
  fitVerdict: z.enum(["strong_fit", "possible_fit", "skip"]),
  fitSummary: z.string().trim().min(1).max(600),
  painPoints: z.array(z.string().trim().min(1).max(200)).max(5).default([]),
  suggestedContactEmail: z.string().trim().max(200).default(""),
  detectedLocation: z.string().trim().max(160).default(""),
  emailSubject: z.string().trim().min(1).max(200),
  emailBody: z.string().trim().min(1).max(3000),
});

export type OutreachEvaluationOutput = z.infer<typeof outreachEvaluationSchema>;

export type OutreachProfileInput = {
  senderName: string;
  headline: string;
  skills: string;
  portfolioUrl: string;
  idealClientCriteria: string;
  emailSignature: string;
  emailLanguage: "en" | "zh";
  activeCampaign?: OutreachCampaignKey;
};

/** 从长串技术栈文本中提炼前 N 项核心技能并去重，避免在开发信首段堆砌过多名词。 */
export function summarizeSkillsForPitch(skills: string, maxItems = 6): string {
  const parts = skills
    .split(/[,，/、]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const picked: string[] = [];
  for (const part of parts) {
    const key = part.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    picked.push(part);
    if (picked.length >= maxItems) break;
  }

  return picked.join(", ");
}

/** 判断开发者画像是否明确偏好异步/书面沟通（避免语音或视频会议）。 */
export function prefersAsyncCommunication(profile: OutreachProfileInput): boolean {
  const corpus = `${profile.headline} ${profile.idealClientCriteria} ${profile.emailSignature}`;
  return /(async|async-first|asynchronous|written specs|no calls|no live calls|no meetings|without live|rather than[^\n.]*calls|voice\/video|text-based|translation|translator|异步|书面|文字沟通|不语音|不开会|不打电话|靠翻译|翻译沟通)/i.test(
    corpus,
  );
}

export function evaluateLeadHeuristically({
  companyName,
  websiteUrl,
  websiteSummary,
  discoveredEmails,
  existingEmail,
  contactName,
  location,
  teamSize,
  campaignKey,
  profile,
}: {
  companyName: string;
  websiteUrl: string;
  websiteSummary: string;
  discoveredEmails: string[];
  existingEmail?: string | null;
  contactName?: string | null;
  location?: string | null;
  teamSize?: string | null;
  campaignKey?: OutreachCampaignKey | null;
  profile: OutreachProfileInput;
}): OutreachEvaluationOutput {
  const resolvedCampaign = normalizeCampaignKey(campaignKey ?? profile.activeCampaign);
  const campaign = getCampaignConfig(resolvedCampaign);
  const corpus = `${companyName} ${websiteSummary}`.toLowerCase();

  let score = 58;
  const reasons: string[] = [];
  const painPoints: string[] = [];

  const matchedSignals = campaign.signalKeywords.filter((kw) => corpus.includes(kw.toLowerCase()));
  const matchedNegatives = campaign.negativeKeywords.filter((kw) =>
    corpus.includes(kw.toLowerCase()),
  );

  if (matchedSignals.length > 0) {
    score += Math.min(28, 12 + matchedSignals.length * 5);
    reasons.push(
      `Detected ${campaign.shortLabelEn} signals: ${matchedSignals.slice(0, 5).join(", ")}.`,
    );
    if (resolvedCampaign === "design_agency") {
      painPoints.push(
        "Design-led agencies often need dependable full-stack engineering support for custom Next.js/web builds.",
      );
    } else if (resolvedCampaign === "docpulse_automation") {
      painPoints.push(
        "Raw LLM workflow nodes misread invoice line items and lack a human-in-the-loop review UI before ERP/Xero push.",
      );
    } else if (resolvedCampaign === "docpulse_accounting") {
      painPoints.push(
        "Multi-line and multi-currency supplier invoices require deterministic math cross-checks and audit-ready Excel exports.",
      );
    } else {
      painPoints.push(
        "Non-standard commercial invoices, packing lists, and AWBs create costly manual ERP keying bottlenecks.",
      );
    }
  }

  if (teamSize && /(2-9|10-49|1-10|5-20|11-50|51-200|small|boutique)/i.test(teamSize)) {
    score += 10;
    reasons.push(`Compact team size (${teamSize}) indicates agile decision-making.`);
  }

  if (matchedNegatives.length > 0) {
    score -= 32;
    reasons.push(
      `Negative ICP indicator detected (${matchedNegatives.slice(0, 3).join(", ")}).`,
    );
  }

  const prioritizedEmails = prioritizePersonalEmails(discoveredEmails);
  const chosenEmail = existingEmail?.trim() || prioritizedEmails[0] || "";
  if (chosenEmail) {
    if (isRoleBasedEmail(chosenEmail)) {
      score += 2;
      painPoints.push(
        `Role-based email detected (${chosenEmail}) — find a decision-maker personal email if possible.`,
      );
    } else {
      score += 8;
      painPoints.push(`Direct decision-maker email identified (${chosenEmail}).`);
    }
  } else {
    painPoints.push("No public email detected yet — verify via Apollo/LinkedIn before sending.");
  }

  if (painPoints.length === 0) {
    painPoints.push(
      `Review ${companyName}'s website to confirm fit for ${campaign.shortLabelEn}.`,
    );
  }

  score = Math.max(15, Math.min(95, score));
  const fitVerdict: OutreachFitVerdict =
    score >= 75 ? "strong_fit" : score >= 50 ? "possible_fit" : "skip";

  const rawHeadline = profile.headline.trim() || "Full-Stack Next.js & AI Product Engineer";
  const rawSkills =
    profile.skills.trim() || "Next.js, React, TypeScript, Supabase, AI integrations";
  const pitchSkills = summarizeSkillsForPitch(rawSkills, 6) || rawSkills;
  const portfolio = profile.portfolioUrl.trim();
  const signature = profile.emailSignature.trim();
  const isZhEmail = profile.emailLanguage === "zh";
  const isAsyncPreferred = prefersAsyncCommunication(profile);
  const firstName = contactName?.trim().split(/\s+/)[0] || "";
  const greetingEn = firstName ? `Hi ${firstName},` : `Hi ${companyName} team,`;
  const greetingZh = firstName ? `${firstName} 您好：` : `${companyName} 团队您好：`;

  let emailSubject: string;
  let rawLines: string[];

  if (resolvedCampaign === "docpulse_automation") {
    emailSubject = isZhEmail
      ? `为 ${companyName} 的 n8n/Make 客户流提供私有化发票复核工作台`
      : `Human-in-the-loop invoice UI for ${companyName}'s automation builds?`;
    rawLines = isZhEmail
      ? [
          greetingZh,
          "",
          `看到贵司（${websiteUrl}）在帮客户做自动化与系统集成。`,
          "",
          "很多 n8n/Make 发票单据流会卡在纯 LLM 算错明细合计、缺少人工复核界面，以及客户要求私有化部署这三个问题上。我做了一套单容器 Docker 可部署的 DocPulse AI 工作台（多行明细提取 + 确定性财务勾稽 + 原文坐标联动 + HMAC 签名 Webhook）。",
          "",
          `免注册在线 Demo：${DOCPULSE_DEMO_URL}`,
          "",
          "如果手头有类似客户需求，欢迎直接回复发我 2 份脱敏样本 PDF，我 24 小时内免费跑通模板与 Webhook 推送效果发您（全程邮件异步，无需开会）。",
          ...(signature ? ["", signature] : []),
        ]
      : [
          greetingEn,
          "",
          `Came across ${companyName} (${websiteUrl}) and your workflow automation work.`,
          "",
          "A recurring gap in n8n/Make document builds is that raw LLM nodes misread invoice line items or totals, and clients still want a private human-review UI before pushing into Xero/ERP.",
          "",
          `I built DocPulse AI—a self-hosted Docker workbench (BYOK / Ollama) with line-item extraction, deterministic math cross-checks, PDF coordinate highlights, and HMAC webhooks. No-signup demo: ${DOCPULSE_DEMO_URL}`,
          "",
          "If you ever need a white-label HITL layer for a client build, reply with 2 redacted sample PDFs and I'll send back a working schema + webhook test async (no call needed).",
          ...(signature ? ["", signature] : []),
        ];
  } else if (resolvedCampaign === "docpulse_accounting") {
    emailSubject = isZhEmail
      ? `帮 ${companyName} 减少多行明细发票核对与人工录单时间`
      : `Faster line-item checks for ${companyName}'s AP invoices?`;
    rawLines = isZhEmail
      ? [
          greetingZh,
          "",
          `看到贵司（${websiteUrl}）提供专业记账与财务外包服务。`,
          "",
          "针对非标多行明细与多币种供应商发票，我开发了可私有化部署的 DocPulse AI 审核工作台：自动提取明细行、实时执行财务勾稽校验（不含税+税额=合计）、点击高亮定位原文并一键导出含红绿修改审计轨迹的 3 Sheet Excel。",
          "",
          `免注册在线 Demo：${DOCPULSE_DEMO_URL}`,
          "",
          "欢迎直接回复发我 2 张脱敏样本发票，我 24 小时内免费跑出结构化 Excel 与勾稽校验结果发您对比（全程邮件异步，无需开会）。",
          ...(signature ? ["", signature] : []),
        ]
      : [
          greetingEn,
          "",
          `Noticed ${companyName}'s accounting and bookkeeping services at ${websiteUrl}.`,
          "",
          "Accounting teams often lose hours checking messy multi-line or multi-currency vendor invoices—especially when standard OCR tools miss line items or charge per client entity.",
          "",
          `I built DocPulse AI, a self-hosted review workbench with line-item extraction, automatic math cross-checks, click-to-highlight PDF coordinates, and 3-sheet audit-trail Excel export. Live no-signup demo: ${DOCPULSE_DEMO_URL}`,
          "",
          "Reply with 2 redacted sample invoices and I'll run them through and email back the structured Excel within 24h (all async, no call needed).",
          ...(signature ? ["", signature] : []),
        ];
  } else if (resolvedCampaign === "docpulse_freight") {
    emailSubject = isZhEmail
      ? `减少 ${companyName} 商业发票/装箱单/提单手工录单成本`
      : `Cutting manual entry on ${companyName}'s commercial invoices & packing lists`;
    rawLines = isZhEmail
      ? [
          greetingZh,
          "",
          `看到贵司（${websiteUrl}）开展国际货代与报关物流业务。`,
          "",
          "商业发票、装箱单与空海运提单排版繁杂，纯手工录 ERP 耗时且容易因小数点或合计算错导致清关延误。我做了支持 Docker 内网私有化部署的 DocPulse AI：自动提取多行明细、校验金额勾稽、点击定位原文并输出标准 Excel / ERP Webhook。",
          "",
          `免注册在线 Demo：${DOCPULSE_DEMO_URL}`,
          "",
          "如果方便，欢迎直接回复发我 2 份脱敏商业发票或运单 PDF，我 24 小时内为您定制模板并回传结构化结果对比（全程邮件异步，无需开会）。",
          ...(signature ? ["", signature] : []),
        ]
      : [
          greetingEn,
          "",
          `Saw ${companyName}'s freight and customs operations at ${websiteUrl}.`,
          "",
          "Ops teams lose hours keying non-standard commercial invoices, packing lists, and AWBs into ERP—where one missed line item can delay clearance.",
          "",
          `I built DocPulse AI, a private-cloud Docker workbench that extracts multi-line items, cross-checks totals automatically, links every field to its PDF coordinate, and exports clean Excel/JSON. No-signup demo: ${DOCPULSE_DEMO_URL}`,
          "",
          "Reply with 2 redacted commercial invoices or AWBs and I'll configure a template and email back the extracted Excel within 24h (async, no call needed).",
          ...(signature ? ["", signature] : []),
        ];
  } else {
    const introRoleStatement = /^independent\b/i.test(rawHeadline)
      ? `I'm an ${rawHeadline}`
      : `I'm an independent ${rawHeadline}`;

    emailSubject = isZhEmail
      ? `合作探讨：为 ${companyName} 提供独立全栈开发支持`
      : `Overflow full-stack dev support for ${companyName}`;

    rawLines = isZhEmail
      ? [
          greetingZh,
          "",
          `浏览了贵司官网（${websiteUrl}），很欣赏你们在设计交付上的专业水准。`,
          "",
          `我是一名专注于 ${pitchSkills} 的独立全栈工程师（${rawHeadline}），长期协助设计工作室将设计稿高保真落地为 Web 应用与 AI 工作流。`,
          "",
          portfolio
            ? `若你们近期排期紧张或缺少全栈开发补位，我很乐意以按项目或外包形式高效协作（作品集参考：${portfolio}）。`
            : "若你们近期排期紧张或缺少专职前端/全栈开发支持，我很乐意以按项目或外包协作者方式高效补位。",
          "",
          isAsyncPreferred
            ? "如果方便，欢迎直接回复本邮件并附上需求文档或 Figma 链接——我们可以全程通过邮件与文档异步协作。"
            : "期待有机会简短交流 10 分钟！",
          ...(signature ? ["", signature] : []),
        ]
      : [
          greetingEn,
          "",
          `I came across your work at ${websiteUrl} and really liked your studio's design direction.`,
          "",
          `${introRoleStatement} focusing on ${pitchSkills}. I help design-led studios ship custom web apps, Next.js builds, and AI workflows when teams need dependable overflow engineering support.`,
          "",
          portfolio
            ? `Happy to share relevant builds if helpful — you can also browse my recent work at ${portfolio}.`
            : "If your team ever needs extra engineering capacity without adding full-time headcount, I'd love to help on an upcoming build.",
          "",
          isAsyncPreferred
            ? "If you have an upcoming project where an async engineering partner could help, feel free to reply here with a brief scope or Figma link."
            : "Open to a quick 10-minute intro chat?",
          ...(signature ? ["", signature] : []),
        ];
  }

  const emailBody = rawLines
    .filter((line, idx, arr) => !(line === "" && (idx === 0 || arr[idx - 1] === "")))
    .join("\n")
    .trim();

  const detectedLocation =
    location?.trim() || extractLocationHintFromWebsiteText(websiteSummary) || "";

  return {
    fitScore: score,
    fitVerdict,
    fitSummary:
      reasons.join(" ") ||
      "Heuristic assessment based on agency website content (connect AI_API_KEY for deeper LLM analysis).",
    painPoints: painPoints.slice(0, 5),
    suggestedContactEmail: chosenEmail,
    detectedLocation,
    emailSubject,
    emailBody,
  };
}
