import "server-only";

import { prioritizePersonalEmails } from "@/lib/outreach/campaigns";
import { isPublicWebsiteUrl } from "@/lib/outreach/parsers";

/**
 * 安全的机构官网公开信息与联系邮箱抓取器（仅限服务端，带严格 SSRF 与大小/超时保护）。
 */

const FETCH_TIMEOUT_MS = 8_000;
const MAX_HTML_BYTES = 250_000;
const MAX_SUMMARY_CHARS = 4_000;
const MAX_REDIRECT_HOPS = 3;

const IGNORED_EMAIL_EXTENSIONS =
  /\.(png|jpe?g|gif|webp|svg|ico|css|js|woff2?|ttf|eot|pdf|mp4|webm)$/i;
const IGNORED_EMAIL_DOMAINS = new Set([
  "example.com",
  "example.org",
  "sentry.io",
  "wixpress.com",
  "w3.org",
  "schema.org",
  "googleapis.com",
  "cloudflare.com",
  "wordpress.org",
]);

export type ScrapedWebsiteResult =
  | {
      ok: true;
      finalUrl: string;
      title: string;
      metaDescription: string;
      textSummary: string;
      emails: string[];
    }
  | {
      ok: false;
      message: string;
    };

async function fetchPublicHtml(
  initialUrl: string,
): Promise<{ ok: true; finalUrl: string; html: string } | { ok: false; message: string }> {
  let currentUrl = initialUrl;

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    if (!isPublicWebsiteUrl(currentUrl)) {
      return { ok: false, message: "Blocked non-public or invalid website URL." };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    try {
      const response = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          "User-Agent": "ClientFlowOutreachAssistant/1.0 (+https://clientflow.app)",
          Accept: "text/html,application/xhtml+xml",
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          return { ok: false, message: "Website returned an empty redirect." };
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      if (!response.ok) {
        return { ok: false, message: `Website returned HTTP ${response.status}.` };
      }

      const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
      if (
        contentType &&
        !contentType.includes("text/html") &&
        !contentType.includes("application/xhtml+xml") &&
        !contentType.includes("text/plain")
      ) {
        return { ok: false, message: "Website did not return an HTML page." };
      }

      const rawText = await response.text();
      return {
        ok: true,
        finalUrl: currentUrl,
        html: rawText.slice(0, MAX_HTML_BYTES),
      };
    } catch {
      return { ok: false, message: "Could not reach website within timeout." };
    } finally {
      clearTimeout(timer);
    }
  }

  return { ok: false, message: "Too many redirects while fetching website." };
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&nbsp;/gi, " ");
}

function extractTagText(html: string, regex: RegExp): string {
  const match = html.match(regex);
  if (!match?.[1]) return "";
  return decodeHtmlEntities(match[1].replace(/<[^>]+>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

function extractMetaDescription(html: string): string {
  const patterns = [
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["'][^>]*>/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']description["'][^>]*>/i,
    /<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["'][^>]*>/i,
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match?.[1]) {
      return decodeHtmlEntities(match[1]).replace(/\s+/g, " ").trim();
    }
  }
  return "";
}

export function extractVisibleText(html: string): string {
  const stripped = html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, " ")
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, " ")
    .replace(/<noscript\b[^<]*(?:(?!<\/noscript>)<[^<]*)*<\/noscript>/gi, " ")
    .replace(/<svg\b[^<]*(?:(?!<\/svg>)<[^<]*)*<\/svg>/gi, " ")
    .replace(/<[^>]+>/g, " ");

  return decodeHtmlEntities(stripped).replace(/\s+/g, " ").trim();
}

// Public organization and contactPoint records can carry the only plain-text
// address on a page. Read explicit JSON-LD fields without running page scripts.
function collectStructuredEmails(html: string, found: Set<string>) {
  const blocks =
    /<script\b[^>]*?\stype\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi;
  for (const block of html.matchAll(blocks)) {
    const pending: unknown[] = [];
    try {
      pending.push(JSON.parse(block[1]));
    } catch {
      continue;
    }
    while (pending.length) {
      const node = pending.pop();
      if (!node || typeof node !== "object") continue;
      for (const [key, value] of Object.entries(node)) {
        if (key === "email") {
          for (const address of Array.isArray(value) ? value : [value]) {
            if (typeof address === "string") {
              addIfCleanEmail(address.trim().replace(/^mailto:/i, ""), found);
            }
          }
        } else if (value && typeof value === "object") {
          pending.push(value);
        }
      }
    }
  }
}

export function extractEmailsFromHtml(html: string): string[] {
  const found = new Set<string>();

  // 1. 优先提取 mailto: 链接
  const mailtoPattern = /href=["']mailto:([^"'?#\s]+)["']/gi;
  let mailtoMatch: RegExpExecArray | null;
  while ((mailtoMatch = mailtoPattern.exec(html)) !== null) {
    addIfCleanEmail(mailtoMatch[1], found);
  }

  // 2. 从可见文本中提取公开邮箱
  const text = extractVisibleText(html);
  const emailPattern = /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/g;
  let textMatch: RegExpExecArray | null;
  while ((textMatch = emailPattern.exec(text)) !== null) {
    addIfCleanEmail(textMatch[0], found);
  }

  collectStructuredEmails(html, found);
  // 优先将个人决策人邮箱排在前面，info@/hello@/support@ 等通用邮箱排在后面
  return prioritizePersonalEmails(Array.from(found));
}

function addIfCleanEmail(raw: string, target: Set<string>): void {
  let candidate: string;
  try {
    candidate = decodeURIComponent(raw).trim().toLowerCase();
  } catch {
    return;
  }
  if (!candidate || candidate.length > 160) return;
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(candidate)) return;
  if (IGNORED_EMAIL_EXTENSIONS.test(candidate)) return;
  const domain = candidate.split("@")[1] ?? "";
  if (!domain || IGNORED_EMAIL_DOMAINS.has(domain)) return;
  target.add(candidate);
}

export function findContactAndAboutLinks(
  html: string,
  baseUrl: string,
  directory = false,
): string[] {
  const baseHost = new URL(baseUrl).hostname.toLowerCase();
  const preferred = new Set<string>();
  const links = new Set<string>();
  const hrefPattern = /<a[^>]+href=["']([^"']+)["'][^>]*>/gi;
  let match: RegExpExecArray | null;

  while ((match = hrefPattern.exec(html)) !== null) {
    const rawHref = match[1].trim();
    if (!rawHref || rawHref.startsWith("#") || rawHref.startsWith("mailto:")) continue;

    try {
      const resolved = new URL(rawHref, baseUrl);
      if (resolved.hostname.toLowerCase() !== baseHost) continue;
      if (
        directory &&
        /(?:contact|locations?|offices?)/i.test(resolved.pathname) &&
        isPublicWebsiteUrl(resolved.href)
      ) {
        resolved.hash = "";
        if (resolved.href !== baseUrl) preferred.add(resolved.href);
        if (preferred.size >= 2) break;
        continue;
      }
      if (
        !/(contact|about|studio|team|leadership|services|work-with-us)/i.test(resolved.pathname)
      ) {
        continue;
      }
      if (!isPublicWebsiteUrl(resolved.toString())) continue;
      links.add(resolved.toString());
      if (!directory && links.size >= 2) break;
    } catch {
      continue;
    }
  }

  return [...preferred, ...links].slice(0, 2);
}

/**
 * 抓取目标机构官网首页及最多 2 个联系/关于页面，提取公开文案摘要与联系邮箱。
 */
export async function scrapePublicAgencyWebsite(websiteUrl: string): Promise<ScrapedWebsiteResult> {
  const home = await fetchPublicHtml(websiteUrl);
  if (!home.ok) {
    return home;
  }

  const title = extractTagText(home.html, /<title[^>]*>([\s\S]*?)<\/title>/i);
  const metaDescription = extractMetaDescription(home.html);
  const emails = new Set<string>(extractEmailsFromHtml(home.html));
  const summaryParts = [
    title ? `Title: ${title}` : "",
    metaDescription ? `Description: ${metaDescription}` : "",
    extractVisibleText(home.html),
  ].filter(Boolean);

  // 若首页未提取到邮箱或摘要太短，补充抓取同域 /contact、/about 页面
  if (emails.size === 0 || summaryParts.join("\n").length < 800) {
    const subLinks = findContactAndAboutLinks(home.html, home.finalUrl);
    for (const subUrl of subLinks) {
      const subPage = await fetchPublicHtml(subUrl);
      if (!subPage.ok) continue;
      for (const email of extractEmailsFromHtml(subPage.html)) {
        emails.add(email);
      }
      const subText = extractVisibleText(subPage.html);
      if (subText) {
        summaryParts.push(subText.slice(0, 1200));
      }
    }
  }

  return {
    ok: true,
    finalUrl: home.finalUrl,
    title,
    metaDescription,
    textSummary: summaryParts.join("\n\n").slice(0, MAX_SUMMARY_CHARS),
    emails: prioritizePersonalEmails(Array.from(emails)).slice(0, 10),
  };
}
