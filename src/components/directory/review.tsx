"use client";

import { useState } from "react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { pickBestAutoEmail, rankEmails, sameSite } from "@/lib/directory/email-priority";
import {
  mockCandidate,
  score,
  type Candidate,
  type Company,
  type Item,
} from "@/lib/directory/model";
import type { Finding } from "@/lib/directory/search";
import { isPublicWebsiteUrl } from "@/lib/outreach/parsers";

export function Details({ company }: { company: Company }) {
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
        查看登记原文与跟进日志 ({company.logs.length})
      </summary>
      {company.client && (
        <a href={"/clients/" + company.client} className="mt-1 inline-block text-primary underline">
          查看关联客户 ↗
        </a>
      )}
      {[company.fields, company.raw, ...company.logs].map((row, i) => (
        <dl key={i} className="my-2 grid grid-cols-[36%_1fr] gap-1.5 border-t py-2 text-xs">
          {Object.entries(row)
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div className="contents" key={k}>
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="break-all">{v}</dd>
              </div>
            ))}
        </dl>
      ))}
    </details>
  );
}

export type QuickSavePayload = {
  action: "save_contact" | "no_email" | "not_found" | "skip" | "reject";
  url: string;
  email: string;
  source: string;
  candidate: Candidate;
};

function normalizeInputUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return "https://" + trimmed;
}

export function ReviewPanel({
  item,
  simulated,
  findings = [],
  emailOptions = [],
  lookup,
  mailStatus,
  onQuickSave,
}: {
  item: Item;
  simulated: boolean;
  findings?: Finding[];
  emailOptions?: { email: string; source: string }[];
  lookup?: () => void;
  mailStatus?: string;
  onQuickSave: (payload: QuickSavePayload) => Promise<void> | void;
}) {
  const c = item.snapshot;
  const r = item.review;
  const topFinding = findings[0];

  const usableTopFinding = topFinding && topFinding.points >= 30 ? topFinding : undefined;

  const initialCandidate: Candidate = simulated
    ? mockCandidate(c)
    : (r?.candidate ??
      usableTopFinding?.candidate ?? {
        url: c.fields.官网 || "",
        evidence: c.fields.官网 || "",
        name: c.fields.公司名称 || "",
        phone: "",
        city: "",
        state: "",
        street: "",
        freight: true,
      });

  const [selectedFindingUrl, setSelectedFindingUrl] = useState(
    r?.candidate?.url || usableTopFinding?.candidate.url || "",
  );
  const [urlInput, setUrlInput] = useState(
    r?.decision && ["未找到", "暂跳过", "拒绝"].includes(r.decision)
      ? ""
      : initialCandidate.url || "",
  );

  const mergedOptions = rankEmails(
    [
      ...emailOptions,
      ...(r?.emailOptions ?? []),
      ...(findings.find((f) => f.candidate.url === selectedFindingUrl)?.emailOptions ?? []),
      ...(topFinding?.emailOptions ?? []),
    ],
    urlInput || initialCandidate.url,
  );

  const autoPicked = pickBestAutoEmail(mergedOptions, urlInput || initialCandidate.url);
  const [emailInput, setEmailInput] = useState(
    r?.email ||
      c.fields.公开商务邮箱 ||
      autoPicked?.email ||
      (simulated ? initialCandidate.email || "" : ""),
  );
  const [emailSource, setEmailSource] = useState(
    r?.source || autoPicked?.source || (simulated ? initialCandidate.evidence : ""),
  );
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const normalizedUrl = normalizeInputUrl(urlInput);
  const activeFinding = findings.find((f) => f.candidate.url === selectedFindingUrl);
  const activeScore = activeFinding ? score(c, activeFinding.candidate) : r?.score;

  const googleQuery = encodeURIComponent(
    `"${c.raw.Name || c.fields.公司名称}" ${c.raw.City || ""} freight OR logistics`,
  );
  const linkedinQuery = encodeURIComponent(
    `${c.raw.Name || c.fields.公司名称} freight OR logistics`,
  );

  function pickCandidate(f: Finding) {
    setSelectedFindingUrl(f.candidate.url);
    setUrlInput(f.candidate.url);
    const best = pickBestAutoEmail(f.emailOptions ?? [], f.candidate.url);
    if (best) {
      setEmailInput(best.email);
      setEmailSource(best.source);
    }
    setFormError("");
  }

  async function submit(action: QuickSavePayload["action"]) {
    setFormError("");
    const cleanUrl = normalizedUrl;
    const cleanEmail = emailInput.trim().toLowerCase();

    if (action === "save_contact" || action === "no_email") {
      if (!simulated) {
        if (
          !cleanUrl ||
          !isPublicWebsiteUrl(cleanUrl) ||
          new URL(cleanUrl).hostname.endsWith(".invalid")
        ) {
          setFormError("请填写有效的公开官网网址（如 https://company.com）");
          return;
        }
        if (action === "save_contact" && cleanEmail && !z.email().safeParse(cleanEmail).success) {
          setFormError("商务邮箱格式不正确，请检查后再保存");
          return;
        }
      }
    }

    const baseCandidate: Candidate = simulated
      ? mockCandidate(c)
      : activeFinding && activeFinding.candidate.url === cleanUrl
        ? activeFinding.candidate
        : r?.candidate && r.candidate.url === cleanUrl
          ? r.candidate
          : {
              url: cleanUrl || "https://unknown.local",
              evidence: cleanUrl || "https://unknown.local",
              name: c.raw.Name || c.fields.公司名称 || "",
              phone: "",
              city: "",
              state: "",
              street: "",
              freight: true,
            };

    const resolvedSource =
      emailSource.trim() && isPublicWebsiteUrl(emailSource.trim()) ? emailSource.trim() : cleanUrl;

    setSubmitting(true);
    try {
      await onQuickSave({
        action,
        url: cleanUrl,
        email: action === "no_email" ? "" : cleanEmail,
        source: action === "no_email" ? "" : resolvedSource,
        candidate: {
          ...baseCandidate,
          url: cleanUrl || baseCandidate.url,
          evidence: baseCandidate.evidence || cleanUrl,
        },
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="grid gap-5 rounded-xl border bg-card p-4 text-sm lg:grid-cols-[2fr_3fr]">
      {/* 左侧：极简参考信息 */}
      <div className="min-w-0 space-y-3 rounded-lg bg-muted/40 p-4">
        <div className="space-y-1">
          <h3 className="text-base leading-snug font-semibold">{c.fields.公司名称}</h3>
          <p className="text-xs text-muted-foreground">
            {c.key} · {c.raw.Nation || c.fields.国家} ·{" "}
            {[c.raw.NVOCC, c.raw.FF].filter(Boolean).join(" / ") || "OTI"}
          </p>
          {(c.raw.City || c.raw.State) && (
            <p className="text-xs text-muted-foreground">
              {[c.raw.City, c.raw.State].filter(Boolean).join(", ")}
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <a
            href={`https://www.google.com/search?q=${googleQuery}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-muted"
          >
            Google 搜这家公司 ↗
          </a>
          <a
            href={`https://www.linkedin.com/search/results/people/?keywords=${linkedinQuery}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center rounded-md border bg-background px-2.5 py-1.5 text-xs font-medium hover:bg-muted"
          >
            LinkedIn 找决策人 ↗
          </a>
        </div>

        <Details company={c} />
      </div>

      {/* 右侧：极简 2 栏（只保留官网 + 商务邮箱） */}
      <div className="min-w-0 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold">
              {simulated ? "模拟数据 · 仅测试" : "填写官网与商务邮箱"}
            </span>
            {activeScore && (
              <span className="rounded-full border bg-muted/50 px-2 py-0.5 text-xs text-muted-foreground">
                {activeScore.total} 分
                {Object.keys(activeScore.matches).length > 0
                  ? " · " + Object.keys(activeScore.matches).join("✓ ") + "✓"
                  : ""}
              </span>
            )}
          </div>
          {lookup && normalizedUrl && !simulated && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={mailStatus === "正在查找公开邮箱…"}
              onClick={lookup}
            >
              {mailStatus === "正在查找公开邮箱…" ? "查找中…" : "重新扫描官网邮箱"}
            </Button>
          )}
        </div>

        {findings.length > 0 && !simulated && (
          <div className="space-y-1.5">
            <p className="text-xs text-muted-foreground">搜到的候选网址（点击快选）：</p>
            <div className="flex flex-wrap gap-1.5">
              {findings.slice(0, 4).map((f) => (
                <div key={f.candidate.url} className="inline-flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant={selectedFindingUrl === f.candidate.url ? "default" : "outline"}
                    onClick={() => pickCandidate(f)}
                    className="h-7 px-2.5 text-xs"
                  >
                    {f.points} 分 · {f.candidate.url.replace(/^https?:\/\/(www\.)?/, "")}
                  </Button>
                  <a
                    href={f.candidate.url}
                    target="_blank"
                    rel="noreferrer"
                    className="px-1 text-xs text-primary underline"
                  >
                    ↗
                  </a>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 字段 1：官网 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium">官网</label>
            {normalizedUrl && isPublicWebsiteUrl(normalizedUrl) && (
              <a
                href={normalizedUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-primary underline"
              >
                打开官网 ↗
              </a>
            )}
          </div>
          <Input
            readOnly={simulated}
            placeholder="https://example-freight.com"
            value={urlInput}
            onChange={(e) => {
              setUrlInput(e.target.value);
              setFormError("");
            }}
          />
        </div>

        {/* 字段 2：商务邮箱 */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-xs font-medium">商务邮箱（选填，留空则仅保存官网）</label>
            {mailStatus && <span className="text-xs text-muted-foreground">{mailStatus}</span>}
          </div>
          {mergedOptions.length > 0 && !simulated && (
            <div className="flex flex-wrap gap-1.5">
              {mergedOptions.slice(0, 5).map((opt) => (
                <Button
                  key={opt.email + opt.source}
                  type="button"
                  size="sm"
                  variant={
                    emailInput.toLowerCase() === opt.email.toLowerCase() ? "default" : "outline"
                  }
                  onClick={() => {
                    setEmailInput(opt.email);
                    setEmailSource(opt.source);
                    setFormError("");
                  }}
                  className="h-7 px-2.5 text-xs"
                >
                  {opt.email}
                </Button>
              ))}
            </div>
          )}
          <Input
            readOnly={simulated}
            placeholder="ops@company.com / info@company.com"
            value={emailInput}
            onChange={(e) => {
              const val = e.target.value;
              setEmailInput(val);
              const matched = mergedOptions.find(
                (o) => o.email.toLowerCase() === val.trim().toLowerCase(),
              );
              setEmailSource(matched?.source ?? "");
              setFormError("");
            }}
          />
          {!simulated &&
            emailInput.trim() &&
            normalizedUrl &&
            !sameSite(emailInput.trim(), normalizedUrl) && (
              <p className="text-xs text-amber-600 dark:text-amber-400">
                提示：邮箱域名与官网不同，确认属于这家公司再保存即可。
              </p>
            )}
        </div>

        {formError && (
          <p role="alert" className="text-xs text-destructive">
            {formError}
          </p>
        )}

        {item.undone ? (
          <p className="text-xs text-muted-foreground">该记录已撤销</p>
        ) : (
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button
              type="button"
              disabled={submitting}
              onClick={() => void submit(emailInput.trim() ? "save_contact" : "no_email")}
            >
              {submitting
                ? "保存中…"
                : emailInput.trim()
                  ? "保存官网与邮箱并下一家"
                  : "仅保存官网并下一家"}
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={submitting}
              onClick={() => void submit("not_found")}
            >
              没找到官网
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={submitting}
              onClick={() => void submit("skip")}
            >
              暂跳过
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
