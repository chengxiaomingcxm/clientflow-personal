import { isBusinessEmail, sameSite } from "./email-priority";
import "server-only";
import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import ipaddr from "ipaddr.js";
import robotsParser from "robots-parser";
import { setTimeout as delay } from "node:timers/promises";
import { isDirectoryDomain, isPublicWebsiteUrl } from "@/lib/outreach/parsers";
import {
  extractVisibleText,
  extractEmailsFromHtml,
  findContactAndAboutLinks,
} from "@/lib/outreach/scraper";

export function directoryEmails(html: string, url: string) {
  return extractEmailsFromHtml(html).filter(
    (address) =>
      isBusinessEmail(address) ||
      (sameSite(address, url) &&
        !/^(?:no[._-]?reply|do[._-]?not[._-]?reply|postmaster|abuse|privacy|webmaster|careers?|jobs?|hr)(?:[.@_+-])/i.test(
          address,
        )),
  );
}
export function allowedSite(url: URL) {
  return (
    !url.port &&
    isPublicWebsiteUrl(url.href) &&
    !isDirectoryDomain(url.hostname) &&
    !/(^|\.)(google|bing|yelp|panjiva|importgenius|importyeti|dnb|freightos|fmc\.gov|fmcsa\.dot\.gov|dot\.gov|distributionpublication|descartes|datamyne|yellowpages|whitepages|tariffaccess|zoominfo|mapquest|opencorporates|loadmatch|quicktransportsolutions|bizapedia|manta|buzzfile|chamberofcommerce|thomasnet|kompass|bbb|crunchbase|pitchbook|bloomberg|wikipedia|indeed|glassdoor|facebook|instagram|twitter|youtube|tiktok|x\.com|dockflow|huodaitianyan|govtribe|exportgenius|volza|trademo|seair|portexaminer|importinfo)(\.|$)/i.test(
      url.hostname,
    )
  );
}
export function publicAddress(ip: string) {
  return ipaddr.process(ip).range() === "unicast";
}
const agent = "ClientFlowOTI";
async function read(url: URL, signal: AbortSignal) {
  if (!allowedSite(url)) throw Error("非公开或目录地址");
  const addresses = await lookup(url.hostname, { all: true, family: 4 });
  if (!addresses.length || !addresses.every((a) => publicAddress(a.address)))
    throw Error("非公网目标");
  signal.throwIfAborted();
  return new Promise<{ status: number; body: string; location?: string }>((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    const req = transport.get(
      url,
      {
        signal,
        agent: false,
        family: 4,
        lookup: (_host, _opts, cb) => cb(null, addresses[0].address, 4),
        headers: { "user-agent": agent, "accept-encoding": "identity" },
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status !== 200) {
          res.destroy();
          resolve({ status, location: res.headers.location, body: "" });
          return;
        }
        if (!/text\/(plain|html)|application\/xhtml/i.test(res.headers["content-type"] || "")) {
          res.destroy();
          reject(Error("非文本页面"));
          return;
        }
        const chunks: Buffer[] = [];
        let length = 0;
        res.on("data", (chunk: Buffer) => {
          length += chunk.length;
          if (length > 450000) res.destroy(Error("页面过大"));
          else chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => resolve({ status, body: Buffer.concat(chunks).toString() }));
      },
    );
    req.on("error", reject);
  });
}
export async function visitSite(input: string, emails: boolean) {
  const signal = AbortSignal.timeout(emails ? 12000 : 9000);
  const root = new URL(input);
  const rules = new Map<string, ReturnType<typeof robotsParser>>();
  let pageCount = 0;
  async function page(url: URL, depth = 0): Promise<{ url: string; html: string }> {
    if (depth > 3 || url.hostname.replace(/^www\./, "") !== root.hostname.replace(/^www\./, ""))
      throw Error("跨站或重定向过多");
    let robots = rules.get(url.origin);
    if (!robots) {
      const path = new URL("/robots.txt", url);
      const policy = await read(path, signal);
      if (![200, 404, 410].includes(policy.status)) throw Error("站点访问规则不可用");
      robots = robotsParser(path.href, policy.body);
      rules.set(url.origin, robots);
    }
    if (robots.isAllowed(url.href, agent) !== true) throw Error("站点限制访问");
    const declaredDelay = robots.getCrawlDelay(agent) || 0;
    const waitMs =
      declaredDelay > 0 ? Math.min(3000, declaredDelay * 1000) : pageCount > 0 ? 150 : 0;
    if (waitMs > 0) await delay(waitMs, undefined, { signal });
    pageCount += 1;
    const result = await read(url, signal);
    if (result.status >= 300 && result.status < 400 && result.location)
      return page(new URL(result.location, url), depth + 1);
    if (result.status !== 200) throw Error("页面访问失败");
    return { url: url.href, html: result.body };
  }
  const home = await page(root);
  const pages = [home];
  const homeEmails = directoryEmails(home.html, home.url);
  const subLinks = findContactAndAboutLinks(home.html, home.url, true);
  // 首页已拿到同域有效邮箱且非专门补查邮箱时，最多再抓 1 个联系/位置页加速完成
  const targetLinks =
    !emails && homeEmails.some((e) => sameSite(e, home.url))
      ? subLinks.slice(0, 1)
      : subLinks.slice(0, 2);
  for (const link of targetLinks) {
    try {
      pages.push(await page(new URL(link)));
    } catch {
      if (signal.aborted) break;
    }
  }
  return pages.map((p) => ({
    url: p.url,
    collectedAt: new Date().toISOString(),
    text: emails
      ? ""
      : extractVisibleText(p.html)
          .slice(0, 24000)
          .replace(/[\w.+-]+@[\w.-]+/g, "[邮箱]"),
    emails: directoryEmails(p.html, p.url),
  }));
}
