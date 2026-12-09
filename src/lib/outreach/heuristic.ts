import { z } from "zod";

import { extractLocationHintFromWebsiteText } from "@/lib/outreach/timezone";
import type { OutreachFitVerdict } from "@/types/database";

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
};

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
  location,
  teamSize,
  profile,
}: {
  companyName: string;
  websiteUrl: string;
  websiteSummary: string;
  discoveredEmails: string[];
  existingEmail?: string | null;
  location?: string | null;
  teamSize?: string | null;
  profile: OutreachProfileInput;
}): OutreachEvaluationOutput {
  const corpus = `${companyName} ${websiteSummary}`.toLowerCase();

  let score = 62;
  const reasons: string[] = [];
  const painPoints: string[] = [];

  const isDesignFocused =
    /(design|brand|branding|creative|ui\/ux|ux|visual|identity|studio|webflow|figma|设计|品牌)/i.test(
      corpus,
    );
  const mentionsHeavyEngineering =
    /(in-house engineering team|software engineering firm|enterprise devops|erp implementation|100\+ engineers|500\+ employees)/i.test(
      corpus,
    );

  if (isDesignFocused) {
    score += 20;
    reasons.push("Focuses on brand, UI/UX, or digital design services.");
    painPoints.push(
      "Design-led agencies often need dependable full-stack engineering support for custom Next.js/web builds.",
    );
  }

  if (teamSize && /(2-9|10-49|1-10|5-20|small|boutique)/i.test(teamSize)) {
    score += 10;
    reasons.push(
      `Compact team size (${teamSize}) indicates high likelihood of external dev needs.`,
    );
  }

  if (mentionsHeavyEngineering) {
    score -= 30;
    reasons.push("Appears to maintain a large internal engineering organization.");
  }

  const chosenEmail = existingEmail?.trim() || discoveredEmails[0] || "";
  if (chosenEmail) {
    score += 5;
    painPoints.push(`Direct contact email identified (${chosenEmail}).`);
  } else {
    painPoints.push("No public email detected yet — verify contact page before sending.");
  }

  if (painPoints.length === 0) {
    painPoints.push("Review recent portfolio projects to pinpoint overflow web engineering needs.");
  }

  score = Math.max(15, Math.min(95, score));
  const fitVerdict: OutreachFitVerdict =
    score >= 75 ? "strong_fit" : score >= 50 ? "possible_fit" : "skip";

  const senderName = profile.senderName.trim() || "Independent Full-Stack Developer";
  const headline = profile.headline.trim() || "Full-Stack Next.js & AI Product Engineer";
  const skills = profile.skills.trim() || "Next.js, React, TypeScript, Supabase, AI integrations";
  const portfolio = profile.portfolioUrl.trim();
  const signature =
    profile.emailSignature.trim() || [senderName, headline, portfolio].filter(Boolean).join("\n");

  const isZhEmail = profile.emailLanguage === "zh";
  const isAsyncPreferred = prefersAsyncCommunication(profile);
  const introRoleStatement = /^independent\b/i.test(headline)
    ? `I'm an ${headline}`
    : `I'm an independent ${headline}`;

  const emailSubject = isZhEmail
    ? `合作探讨：为 ${companyName} 提供独立全栈开发支持`
    : `Overflow full-stack dev support for ${companyName}`;

  const emailBody = isZhEmail
    ? [
        `${companyName} 团队您好：`,
        "",
        `浏览了贵司官网（${websiteUrl}），很欣赏你们在设计交付上的专业水准。`,
        `我是一名专注于 ${skills} 的独立全栈工程师（${headline}），长期协助设计工作室将设计稿高保真落地为可上线的 Web 应用与 AI 功能。`,
        "",
        "如果你们近期有项目排期紧张或缺少专职前端/全栈开发支持，我很乐意以按项目或外包协作者的方式快速补位。",
        portfolio ? `作品集与过往案例参考：${portfolio}` : "",
        "",
        isAsyncPreferred
          ? "如果方便，欢迎直接回复本邮件并附上需求文档或 Figma 链接——我们可以全程通过邮件与文档异步高效协作。"
          : "期待有机会简短交流 10 分钟！",
        "",
        signature,
      ]
        .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
        .join("\n")
    : [
        `Hi ${companyName} team,`,
        "",
        `I came across your work at ${websiteUrl} and really liked your studio's design direction.`,
        `${introRoleStatement} specializing in ${skills}. I partner with design-led agencies as a reliable white-label or overflow engineering partner when client projects require custom full-stack builds, Next.js apps, or AI workflows.`,
        "",
        "If your team ever needs extra engineering capacity without adding full-time headcount, I'd love to share a few recent builds and see if I can help on an upcoming project.",
        portfolio ? `Portfolio: ${portfolio}` : "",
        "",
        isAsyncPreferred
          ? "If you have an upcoming project where an async engineering partner could help, feel free to reply here with a brief scope or Figma link."
          : "Open to a quick 10-minute intro chat?",
        "",
        signature,
      ]
        .filter((line, idx, arr) => !(line === "" && arr[idx - 1] === ""))
        .join("\n");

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
