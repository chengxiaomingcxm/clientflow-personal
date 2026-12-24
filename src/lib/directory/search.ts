import { rankEmails } from "./email-priority";
import "server-only";
import { discoverAgencyLeads } from "@/lib/outreach/discovery";
import {
  autoMatch,
  clean,
  companyName,
  street,
  phone,
  score,
  type Company,
  type Candidate,
} from "./model";
import { visitSite, allowedSite } from "./public-site";

export type Finding = {
  emailOptions?: { email: string; source: string }[];
  candidate: Candidate;
  points: number;
  pages: string[];
  time: string;
  snippets: string[];
};
export type Task = {
  calls: number;
  round: number;
  queue: string[];
  seen: string[];
  findings: Finding[];
  state: string;
  error?: string;
  wait?: number;
  failures: number;
  retryUrls?: string[];
};
export type Run = {
  status: string;
  requests: number;
  hits: number;
  price: number | null;
  ceiling: number;
  tasks: Record<string, Task>;
  lease?: string;
};
export function queries(c: Company) {
  const r = c.raw;
  const company = '"' + (r.Name || c.fields.公司名称) + '"';
  const alias = Object.entries(r).find(([k, v]) => k.includes("DBA") && v)?.[1];
  return [
    ...new Set(
      [
        [company, r.City, r.State].filter(Boolean).join(" "),
        r.Phone ? company + ' "' + r.Phone + '"' : "",
        alias
          ? '"' + alias + '" ' + r.City + " " + r.State
          : r["License Number"]
            ? company + ' "' + r["License Number"] + '"'
            : "",
      ].filter(Boolean),
    ),
  ];
}
export function evaluate(
  c: Company,
  url: string,
  pages: Awaited<ReturnType<typeof visitSite>>,
): Finding {
  const r = c.raw;
  const aliases = [
    r.Name,
    c.fields.公司名称,
    ...Object.entries(r)
      .filter(([k]) => k.includes("DBA"))
      .map(([, v]) => v),
  ].filter(Boolean);
  const results = pages
    .map((p) => {
      const text = clean(p.text);
      const numbers = p.text.match(/(?:\+?1[ .-]?)?\(?\d{3}\)?[ .-]?\d{3}[ .-]?\d{4}/g) || [];
      const city = r.City && r.State && text.includes(clean(r.City + r.State));
      const addr = r["Street 1"];
      const candidate = {
        url,
        evidence: p.url,
        name:
          aliases.find((a) => companyName(a).length >= 4 && text.includes(companyName(a))) || "",
        city: city ? r.City : "",
        state: city ? r.State : "",
        phone: numbers.find((n) => phone(n) === phone(r.Phone)) || numbers[0] || "",
        street: addr && street(p.text).includes(street(addr)) ? addr : "",
        freight: /freight|NVOCC|forwarding|ocean cargo/i.test(p.text),
      };
      const points = score(c, candidate).total;
      const position = p.text.search(/freight|NVOCC|forwarding|ocean cargo|contact/i);
      return {
        page: p.url,
        candidate,
        points,
        snippet: p.text.slice(Math.max(0, position - 65), Math.max(0, position) + 150),
      };
    })
    .sort((a, b) => b.points - a.points);
  return {
    emailOptions: rankEmails(
      pages.flatMap((p) => p.emails.map((email) => ({ email, source: p.url }))),
      url,
    ).slice(0, 20),
    candidate: results[0].candidate,
    points: results[0].points,
    pages: results.map((p) => p.page),
    snippets: results.map((p) => p.snippet),
    time: pages[0].collectedAt ?? new Date().toISOString(),
  };
}
function domainAffinity(c: Company, origin: string): number {
  try {
    const host = new URL(origin).hostname.replace(/^www\./, "").toLowerCase();
    const label = host.split(".")[0] ?? "";
    const target = companyName(c.raw.Name || c.fields.公司名称);
    if (!label || !target) return 0;
    if (target === label) return 100;
    if (target.includes(label) && label.length >= 4) return 70;
    if (label.includes(target.slice(0, 6)) && target.length >= 6) return 60;
    const words = (c.raw.Name || c.fields.公司名称)
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(
        (w) =>
          w.length >= 3 &&
          !/^(inc|llc|corp|ltd|usa|intl|international|freight|logistics|cargo|shipping|transport|express|global|group|services)$/.test(
            w,
          ),
      );
    return words.reduce((acc, w) => acc + (label.includes(w) ? 25 : 0), 0);
  } catch {
    return 0;
  }
}

export function newTask(): Task {
  return { calls: 0, round: 0, queue: [], seen: [], findings: [], state: "pending", failures: 0 };
}
export async function step(
  c: Company,
  t: Task,
  request: (op: string, args: object) => Promise<unknown>,
  timing?: (name: string, ms: number) => void,
) {
  async function measure<T>(name: string, work: () => Promise<T>) {
    const start = performance.now();
    try {
      return await work();
    } finally {
      timing?.(name, performance.now() - start);
    }
  }
  const qs = queries(c);
  const url = t.queue[0];
  if (!url && t.round >= qs.length) {
    t.state = "未找到";
    return;
  }
  const kind = url ? "site" : "search";
  const token = url ? "site:v3:" + url : "search:" + qs[t.round];
  const reservation = (await request("reserve", { kind, token })) as {
    cached: Finding["pages"] | Awaited<ReturnType<typeof visitSite>> | null;
    blocked?: boolean;
    stale?: boolean;
  } | null;
  if (!reservation || reservation.stale) return;
  if (reservation.blocked) {
    t.state = "预算已用尽";
    return;
  }
  try {
    if (url) {
      const pages =
        (reservation.cached as Awaited<ReturnType<typeof visitSite>>) ||
        (await measure("website", () => visitSite(url, false)));
      if (!reservation.cached) await request("cache", { token, result: pages });
      t.findings.push(evaluate(c, url, pages));
      t.findings.sort((a, b) => b.points - a.points);
      t.seen.push(url);
      t.queue.shift();
    } else {
      let urls = reservation.cached as string[] | null;
      if (!urls) {
        const result = await measure("serper", () =>
          discoverAgencyLeads({
            provider: "serper",
            query: qs[t.round],
            maxResults: 8,
          }),
        );
        if (!result.ok) throw Error(result.message);
        urls = result.leads
          .map((l) => new URL(l.websiteUrl))
          .filter(allowedSite)
          .map((u) => u.origin);
        await request("cache", { token, result: urls });
      }
      t.round++;
      const fresh = [...new Set(urls)].filter((u) => !t.seen.includes(u));
      fresh.sort((a, b) => domainAffinity(c, b) - domainAffinity(c, a));
      t.queue = fresh.slice(0, 2);
    }
    t.wait = 0;
  } catch (error) {
    t.failures++;
    t.error =
      error instanceof Error && error.message.includes("429") ? "搜索限流" : "访问失败或超时";
    if (url) {
      (t.retryUrls ??= []).push(url);
      t.queue.shift();
      t.seen.push(url);
    } else {
      t.wait = Date.now() + Math.min(60000, 3000 * 2 ** t.failures);
      if (t.failures >= 2) t.state = "failed";
      return;
    }
  }
  const best = t.findings[0];
  const strong = best && autoMatch(c, best.candidate);
  if (strong) t.queue = [];
  if (!t.queue.length && (t.round >= qs.length || strong))
    t.state = t.findings.length ? "待复核" : t.error ? "failed" : "未找到";
}

/**
 * 在给定的时间片预算内连续推进单家企业的搜索与抓站步骤，
 * 避免每家企业被拆成 3-4 次前端轮询往返。
 */
export async function runCompanyTask(
  c: Company,
  t: Task,
  request: (op: string, args: object) => Promise<unknown>,
  deadlineMs: number,
  timing?: (name: string, ms: number) => void,
) {
  let guard = 0;
  while (t.state === "pending" && guard < 8 && Date.now() < deadlineMs) {
    if ((t.wait ?? 0) > Date.now()) break;
    const before = `${t.round}:${t.queue.length}:${t.seen.length}:${t.failures}:${t.state}`;
    await step(c, t, request, timing);
    guard += 1;
    const after = `${t.round}:${t.queue.length}:${t.seen.length}:${t.failures}:${t.state}`;
    if (before === after) break;
  }
}
