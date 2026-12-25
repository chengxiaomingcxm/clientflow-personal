"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { rankEmails } from "@/lib/directory/email-priority";
import { autoMatch, noEmail, type Item } from "@/lib/directory/model";
import type { Run } from "@/lib/directory/search";
import { ReviewPanel, type QuickSavePayload } from "./review";

async function callSearch<T>(batch: string, op: string, params: object = {}): Promise<T> {
  const res = await fetch("/api/outreach/directory/search", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ batch, op, ...params }),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok) throw Error(body?.error || "请检查个人账号及联网开关");
  return body;
}

type ResultTab = "ready" | "website_only" | "manual" | "dismissed";

function hasConfirmedEmail(item: Item): boolean {
  if (item.undone) return false;
  const url = (item.review?.candidate?.url || item.snapshot.fields.官网 || "").trim();
  const email = (item.review?.email || item.snapshot.fields.公开商务邮箱 || "").trim();
  return Boolean(url && email && email.includes("@"));
}

function hasWebsiteOnly(item: Item): boolean {
  if (item.undone || hasConfirmedEmail(item)) return false;
  return item.review?.decision === noEmail || item.review?.decision === "已确认官网";
}

function isDismissedItem(item: Item): boolean {
  if (item.undone || hasConfirmedEmail(item) || hasWebsiteOnly(item)) return false;
  return Boolean(
    item.review?.decision &&
    ["未找到", "暂跳过", "拒绝", "访问失败"].includes(item.review.decision),
  );
}

function getPendingAutoBackfill(list: Item[], r: Run | undefined): Item[] {
  if (!r) return [];
  return list.filter((i) => {
    const t = r.tasks[i.snapshot.key];
    const f = t?.findings?.[0];
    return (
      !i.undone &&
      !i.review &&
      !i.snapshot.verified &&
      !i.snapshot.fields.官网 &&
      t?.state === "待复核" &&
      f &&
      autoMatch(i.snapshot, f.candidate)
    );
  });
}

export function SearchPanel({
  batch,
  simulated,
  searchEnabled,
  autoStart = false,
  items,
  batchNotice,
  onBatchItemsUpdated,
  onComplete,
  onQuickSave,
  onQuickSwitchEmail,
  onExportBatch,
  onUndoBatch,
}: {
  batch: string;
  simulated: boolean;
  searchEnabled: boolean;
  autoStart?: boolean;
  items: Item[];
  batchNotice?: string;
  onBatchItemsUpdated: (updated: Item[]) => void;
  onComplete: () => void;
  onQuickSave: (item: Item, payload: QuickSavePayload) => Promise<void>;
  onQuickSwitchEmail: (item: Item, email: string, source: string) => Promise<void>;
  onExportBatch: () => void;
  onUndoBatch: () => void;
}) {
  const [run, setRun] = useState<Run>();
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [activeTab, setActiveTab] = useState<ResultTab>(() =>
    items.some(hasConfirmedEmail)
      ? "ready"
      : items.some(
            (i) => !i.undone && !hasConfirmedEmail(i) && !hasWebsiteOnly(i) && !isDismissedItem(i),
          )
        ? "manual"
        : "ready",
  );
  const [manualIndex, setManualIndex] = useState(0);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [emailsByKey, setEmailsByKey] = useState<
    Record<string, { email: string; source: string }[]>
  >({});
  const [mailStatusByKey, setMailStatusByKey] = useState<Record<string, string>>({});
  const [pushingOutreach, setPushingOutreach] = useState(false);
  const [pushResult, setPushResult] = useState<string | null>(null);

  const generation = useRef(0);
  const autoStartTriggered = useRef(false);

  const readyItems = useMemo(() => items.filter(hasConfirmedEmail), [items]);
  const websiteOnlyItems = useMemo(() => items.filter(hasWebsiteOnly), [items]);
  const dismissedItems = useMemo(() => items.filter(isDismissedItem), [items]);
  const manualItems = useMemo(
    () =>
      items.filter(
        (i) => !i.undone && !hasConfirmedEmail(i) && !hasWebsiteOnly(i) && !isDismissedItem(i),
      ),
    [items],
  );
  const pendingBackfillCount = useMemo(
    () => getPendingAutoBackfill(items, run).length,
    [items, run],
  );

  // 搜索进度统计
  const totalCount = items.filter((i) => !i.undone).length;
  const processedCount = useMemo(() => {
    if (!run) return readyItems.length + websiteOnlyItems.length;
    return items.filter((i) => {
      if (i.undone) return false;
      if (i.review) return true;
      const st = run.tasks[i.snapshot.key]?.state;
      return Boolean(st && st !== "pending");
    }).length;
  }, [items, readyItems.length, run, websiteOnlyItems.length]);

  const progressPct =
    totalCount > 0 ? Math.min(100, Math.round((processedCount / totalCount) * 100)) : 0;

  const execute = useCallback(
    async (op: string) => {
      if (simulated || !searchEnabled) return;
      if (op === "cancel" && !confirm("取消本批剩余搜索？已完成的官网和邮箱会保留。")) return;

      const ticket = ++generation.current;
      setBusy(true);
      setMsg("");

      try {
        let current = run;
        const tried = new Set<string>();

        async function runBackfill(r: Run) {
          const targets = getPendingAutoBackfill(items, r).filter(
            (i) => !tried.has(i.snapshot.key),
          );
          for (const [idx, target] of targets.entries()) {
            if (ticket !== generation.current) return;
            setMsg(`正在自动整理高分官网与邮箱 (${idx + 1} / ${targets.length})…`);
            const res = await callSearch<{ updated?: Item }>(batch, "backfill", {
              key: target.snapshot.key,
            });
            if (ticket !== generation.current) return;
            if (res.updated) onBatchItemsUpdated([res.updated]);
          }
          setMsg("本批全自动查找已完成！已自动归类到下方 3 个分组。");
          setActiveTab("ready");
          onComplete();
        }

        if (op === "backfill" && current) {
          await runBackfill(current);
          return;
        }

        if (op === "start") {
          const preview = await callSearch<{
            count: number;
            price: number | null;
            ceiling: number;
            hits: number;
          }>(batch, "preview");
          if (ticket !== generation.current) return;
          if (!preview.ceiling) {
            setMsg("本批没有待搜索企业或请求额度已用完");
            return;
          }
          const estText =
            preview.price === null
              ? "单价未配置（免费额度或按实际账单计）"
              : `上限约 $${(preview.price * preview.ceiling).toFixed(4)}`;
          if (
            !confirm(
              `将为 ${preview.count} 家企业并发自动查找官网与商务邮箱（5路并发），最多消耗 ${preview.ceiling} 次 Serper 搜索（含重试），可复用缓存 ${preview.hits} 条。${estText}。\n\n满 60 分且公司名匹配将自动落库官网及最优邮箱，仅未找到/低分项留待人工确认。确认启动？`,
            )
          ) {
            return;
          }
          if (ticket !== generation.current) return;
          current = await callSearch<Run>(batch, "start", preview);
        } else if (op !== "continue") {
          current = await callSearch<Run>(batch, op);
        }

        if (ticket !== generation.current) return;
        setRun(current);
        if (current?.status !== "running") return;

        while (ticket === generation.current) {
          const next = await callSearch<Run & { updated?: Item; updatedItems?: Item[] }>(
            batch,
            "tick",
            { auto: true },
          );
          if (ticket !== generation.current) break;

          const newlyUpdated =
            next.updatedItems && next.updatedItems.length > 0
              ? next.updatedItems
              : next.updated
                ? [next.updated]
                : [];
          if (newlyUpdated.length > 0) {
            for (const u of newlyUpdated) tried.add(u.snapshot.key);
            onBatchItemsUpdated(newlyUpdated);
          }

          setRun(next);
          if (next.status === "done") {
            await runBackfill(next);
            break;
          }
          if (next.status !== "running") break;
          if (JSON.stringify(current?.tasks) === JSON.stringify(next.tasks)) {
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
          current = next;
        }
      } catch (e) {
        if (ticket === generation.current) {
          setMsg(e instanceof Error ? e.message : "搜索任务执行失败");
          // 同步最新服务端批次状态，避免数据库已切换状态但前端仍停留在「准备就绪」
          if (["start", "continue", "resume", "retry"].includes(op)) {
            callSearch<Run>(batch, "status")
              .then((latest) => {
                if (ticket === generation.current) setRun(latest);
              })
              .catch(() => undefined);
          }
        }
      } finally {
        if (ticket === generation.current) setBusy(false);
      }
    },
    [batch, items, onBatchItemsUpdated, onComplete, run, searchEnabled, simulated],
  );

  useEffect(() => {
    if (simulated || !searchEnabled) {
      return;
    }
    let live = true;
    autoStartTriggered.current = false;
    callSearch<Run>(batch, "status")
      .then((r) => {
        if (!live) return;
        setRun(r);
        if (autoStart && r.status === "ready" && !autoStartTriggered.current) {
          autoStartTriggered.current = true;
          void execute("start");
        }
      })
      .catch((e) => {
        if (live) setMsg(e.message);
      });
    return () => {
      live = false;
      generation.current += 1;
    };
    // 仅在切换 batch 时重新拉取状态
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [batch, simulated, searchEnabled]);

  async function handleLookupEmails(targetKey: string) {
    setMailStatusByKey((prev) => ({ ...prev, [targetKey]: "正在查找公开邮箱…" }));
    try {
      const list = await callSearch<{ email: string; source: string }[]>(batch, "emails", {
        key: targetKey,
      });
      setEmailsByKey((prev) => ({ ...prev, [targetKey]: list }));
      setMailStatusByKey((prev) => ({
        ...prev,
        [targetKey]: list.length ? `找到 ${list.length} 个候选邮箱` : "官网未扫描到公开邮箱",
      }));
    } catch {
      setMailStatusByKey((prev) => ({ ...prev, [targetKey]: "扫描失败，可直接手动填写" }));
    }
  }

  async function handlePushBatchToOutreach() {
    if (simulated || readyItems.length === 0) return;
    setPushingOutreach(true);
    setPushResult(null);
    setMsg("");
    try {
      const res = await fetch("/api/outreach/directory/push-outreach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batch, campaignKey: "docpulse_freight" }),
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        insertedCount?: number;
        enrichedCount?: number;
        skippedAlreadySentCount?: number;
        skippedDuplicates?: number;
        error?: string;
      } | null;
      if (!res.ok || !data?.ok) {
        setMsg(data?.error || "推送到外联工作台失败");
        return;
      }
      const parts = [
        `已送入 DocPulse 货代战役 ${data.insertedCount ?? 0} 家`,
        data.enrichedCount ? `补全已有线索 ${data.enrichedCount} 家` : "",
        data.skippedAlreadySentCount ? `跳过 Foxmail 已发 ${data.skippedAlreadySentCount} 家` : "",
        data.skippedDuplicates ? `跳过重复域名 ${data.skippedDuplicates} 家` : "",
      ].filter(Boolean);
      setPushResult(parts.join("，") + "。");
    } catch {
      setMsg("推送到外联工作台时网络异常");
    } finally {
      setPushingOutreach(false);
    }
  }

  const safeManualIdx = manualItems.length > 0 ? Math.min(manualIndex, manualItems.length - 1) : 0;
  const currentManualItem = manualItems[safeManualIdx];
  const editingItem = editingKey ? items.find((i) => i.snapshot.key === editingKey) : undefined;
  const activeReviewItem = editingItem ?? currentManualItem;

  return (
    <div className="space-y-4">
      {/* 吸顶进度条与主操作栏 */}
      <div className="space-y-3 rounded-xl border bg-muted/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-sm font-medium">
              <span>
                {simulated
                  ? "模拟测试批次（仅验证流程，不写回真实名录）"
                  : run?.status === "running"
                    ? busy
                      ? "⚡ 5路并发自动查找中…"
                      : "等待继续执行"
                    : run?.status === "paused"
                      ? "已暂停"
                      : run?.status === "done"
                        ? "本批自动查找已完成"
                        : busy
                          ? "正在准备启动全自动查找…"
                          : "准备就绪"}
              </span>
              <span className="text-xs text-muted-foreground tabular-nums">
                进度 {processedCount} / {totalCount} ({progressPct}%)
                {run ? ` · Serper ${run.requests}/${run.ceiling} · 缓存 ${run.hits}` : ""}
                {run?.price ? ` · 约 $${(run.price * run.requests).toFixed(4)}` : ""}
              </span>
            </div>
            <div className="h-2 w-64 max-w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full bg-primary transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {!simulated && searchEnabled && run && (
              <>
                {run.status === "ready" && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => void execute("start")}
                  >
                    {busy ? "准备启动中…" : "⚡ 开始全自动查找"}
                  </Button>
                )}
                {run.status === "running" && !busy && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => void execute("continue")}
                  >
                    继续搜索
                  </Button>
                )}
                {run.status === "running" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void execute("pause")}
                  >
                    暂停
                  </Button>
                )}
                {run.status === "paused" && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={busy}
                    onClick={() => void execute("resume")}
                  >
                    恢复
                  </Button>
                )}
                {["running", "paused"].includes(run.status) && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void execute("cancel")}
                  >
                    取消
                  </Button>
                )}
                {run.status === "done" &&
                  Object.values(run.tasks).some((t) => t.state === "failed") && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void execute("retry")}
                    >
                      重试失败项
                    </Button>
                  )}
                {run.status === "done" && !busy && pendingBackfillCount > 0 && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void execute("backfill")}
                  >
                    补处理高分项 ({pendingBackfillCount})
                  </Button>
                )}
              </>
            )}

            <Button type="button" size="sm" variant="outline" onClick={onExportBatch}>
              导出本批 Excel
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={onUndoBatch}>
              撤销本批
            </Button>
          </div>
        </div>

        {/* 一键推本批全部有邮箱企业到外联工作台（DocPulse 货代战役） */}
        {!simulated && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
            <p className="text-xs text-muted-foreground">
              满 60 分且公司名匹配已自动保存官网与同域最优邮箱；其余未找到项集中在「待人工确认」。
            </p>
            <Button
              type="button"
              size="sm"
              disabled={pushingOutreach || readyItems.length === 0}
              onClick={() => void handlePushBatchToOutreach()}
            >
              {pushingOutreach
                ? "正在推送到外联工作台…"
                : `🚀 一键送入外联工作台 · DocPulse 货代战役 (${readyItems.length} 家)`}
            </Button>
          </div>
        )}

        {pushResult && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-700 dark:text-emerald-300"
          >
            <span>{pushResult}</span>
            <Link href="/outreach" className="font-semibold underline">
              前往外联工作台开始写信 ↗
            </Link>
          </div>
        )}

        {msg && (
          <p role="status" className="text-xs text-muted-foreground">
            {msg}
          </p>
        )}
      </div>

      {/* 3 分组 Tab */}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant={activeTab === "ready" && !editingKey ? "default" : "outline"}
          onClick={() => {
            setEditingKey(null);
            setActiveTab("ready");
          }}
        >
          ✅ 已自动完成 · 有邮箱 ({readyItems.length})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "website_only" && !editingKey ? "default" : "outline"}
          onClick={() => {
            setEditingKey(null);
            setActiveTab("website_only");
          }}
        >
          🟡 仅找到官网 · 无邮箱 ({websiteOnlyItems.length})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "manual" && !editingKey ? "default" : "outline"}
          onClick={() => {
            setEditingKey(null);
            setActiveTab("manual");
          }}
        >
          🔴 待人工确认 ({manualItems.length})
        </Button>
        <Button
          type="button"
          size="sm"
          variant={activeTab === "dismissed" && !editingKey ? "default" : "outline"}
          onClick={() => {
            setEditingKey(null);
            setActiveTab("dismissed");
          }}
        >
          ⚪ 未找到 / 已跳过 ({dismissedItems.length})
        </Button>
        {editingKey && (
          <Button type="button" size="sm" variant="secondary" onClick={() => setEditingKey(null)}>
            ← 返回列表
          </Button>
        )}
      </div>

      {/* 批次内就近反馈条：点保存/没找到/跳过后立刻在当前视线内提示 */}
      {batchNotice && (
        <div
          role="status"
          className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-xs font-medium text-foreground"
        >
          {batchNotice}
        </div>
      )}

      {/* 单条编辑态（从 Tab 1 / Tab 2 点修改/补填邮箱时展开） */}
      {editingItem ? (
        <ReviewPanel
          key={
            editingItem.snapshot.key +
            ":" +
            (editingItem.review?.time ?? "") +
            ":" +
            (run?.tasks[editingItem.snapshot.key]?.findings?.[0]?.candidate.url ?? "")
          }
          item={editingItem}
          simulated={simulated}
          findings={run?.tasks[editingItem.snapshot.key]?.findings ?? []}
          emailOptions={
            emailsByKey[editingItem.snapshot.key] ?? editingItem.review?.emailOptions ?? []
          }
          lookup={
            !simulated && searchEnabled
              ? () => void handleLookupEmails(editingItem.snapshot.key)
              : undefined
          }
          mailStatus={mailStatusByKey[editingItem.snapshot.key]}
          onQuickSave={async (payload) => {
            await onQuickSave(editingItem, payload);
            setEditingKey(null);
          }}
        />
      ) : activeTab === "ready" ? (
        /* Tab 1: 已自动完成（官网 + 邮箱），0 点击紧凑表格 */
        readyItems.length === 0 ? (
          <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            {busy
              ? "正在并发查找中，匹配成功的企业会自动出现在这里…"
              : "暂无同时具备官网和商务邮箱的企业。"}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5">公司名称</th>
                  <th className="px-3 py-2.5">官网</th>
                  <th className="px-3 py-2.5">商务邮箱</th>
                  <th className="px-3 py-2.5 text-right">微调</th>
                </tr>
              </thead>
              <tbody>
                {readyItems.map((entry) => {
                  const key = entry.snapshot.key;
                  const siteUrl = entry.review?.candidate?.url || entry.snapshot.fields.官网 || "";
                  const currentEmail =
                    entry.review?.email || entry.snapshot.fields.公开商务邮箱 || "";
                  const altOptions = rankEmails(
                    [
                      ...(emailsByKey[key] ?? []),
                      ...(entry.review?.emailOptions ?? []),
                      ...(run?.tasks[key]?.findings?.[0]?.emailOptions ?? []),
                    ],
                    siteUrl,
                  );

                  return (
                    <tr key={key} className="border-b last:border-b-0">
                      <td className="px-3 py-2.5">
                        <div className="font-medium">{entry.snapshot.fields.公司名称}</div>
                        <div className="text-xs text-muted-foreground">
                          {key}
                          {entry.review?.score ? ` · ${entry.review.score.total}分` : ""}
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <a
                          href={siteUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="break-all text-primary underline"
                        >
                          {siteUrl.replace(/^https?:\/\/(www\.)?/, "")} ↗
                        </a>
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="font-mono text-xs">{currentEmail}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          {altOptions.length > 1 && !simulated && (
                            <select
                              aria-label={`切换 ${entry.snapshot.fields.公司名称} 的邮箱`}
                              value={currentEmail}
                              onChange={(e) => {
                                const picked = altOptions.find((o) => o.email === e.target.value);
                                if (picked) {
                                  void onQuickSwitchEmail(entry, picked.email, picked.source);
                                }
                              }}
                              className="h-7 max-w-44 rounded-md border bg-background px-2 text-xs"
                            >
                              {altOptions.map((o) => (
                                <option key={o.email + o.source} value={o.email}>
                                  {o.email}
                                </option>
                              ))}
                            </select>
                          )}
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            className="h-7 px-2 text-xs"
                            onClick={() => setEditingKey(key)}
                          >
                            修改
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : activeTab === "website_only" ? (
        /* Tab 2: 仅找到官网，无公开邮箱 */
        websiteOnlyItems.length === 0 ? (
          <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            暂无仅找到官网但无公开邮箱的企业。
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5">公司名称</th>
                  <th className="px-3 py-2.5">已确认官网</th>
                  <th className="px-3 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {websiteOnlyItems.map((entry) => {
                  const key = entry.snapshot.key;
                  const siteUrl = entry.review?.candidate?.url || entry.snapshot.fields.官网 || "";
                  const linkedinQ = encodeURIComponent(
                    `${entry.snapshot.raw.Name || entry.snapshot.fields.公司名称} freight OR logistics`,
                  );
                  return (
                    <tr key={key} className="border-b last:border-b-0">
                      <td className="px-3 py-2.5">
                        <div className="font-medium">{entry.snapshot.fields.公司名称}</div>
                        <div className="text-xs text-muted-foreground">{key}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <a
                          href={siteUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="break-all text-primary underline"
                        >
                          {siteUrl.replace(/^https?:\/\/(www\.)?/, "")} ↗
                        </a>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <a
                            href={`https://www.linkedin.com/search/results/people/?keywords=${linkedinQ}`}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex h-7 items-center rounded-md border px-2 text-xs hover:bg-muted"
                          >
                            LinkedIn 找人 ↗
                          </a>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 px-2.5 text-xs"
                            onClick={() => setEditingKey(key)}
                          >
                            补填邮箱
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : activeTab === "dismissed" ? (
        /* Tab 4: 已标记未找到 / 暂跳过 / 拒绝 */
        dismissedItems.length === 0 ? (
          <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
            暂无标记为「未找到」或「已跳过」的企业。
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-left text-sm">
              <thead className="border-b bg-muted/40 text-xs text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5">公司名称</th>
                  <th className="px-3 py-2.5">标记状态</th>
                  <th className="px-3 py-2.5 text-right">操作</th>
                </tr>
              </thead>
              <tbody>
                {dismissedItems.map((entry) => {
                  const key = entry.snapshot.key;
                  return (
                    <tr key={key} className="border-b last:border-b-0">
                      <td className="px-3 py-2.5">
                        <div className="font-medium">{entry.snapshot.fields.公司名称}</div>
                        <div className="text-xs text-muted-foreground">{key}</div>
                      </td>
                      <td className="px-3 py-2.5 text-xs text-muted-foreground">
                        {entry.review?.decision || "未找到"}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="h-7 px-2.5 text-xs"
                          onClick={() => setEditingKey(key)}
                        >
                          重新填写
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )
      ) : /* Tab 3: 待人工确认（仅没找到 / 低分项） */
      manualItems.length === 0 || !activeReviewItem ? (
        <div className="rounded-xl border border-dashed p-8 text-center text-sm text-muted-foreground">
          🎉 本批没有需要人工兜底的企业！可以直接点击上方按钮将已拿到邮箱的企业送入外联工作台。
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
            <span>
              待人工处理第 <strong>{safeManualIdx + 1}</strong> / {manualItems.length} 家
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-xs"
                disabled={safeManualIdx <= 0}
                onClick={() => setManualIndex((i) => Math.max(0, i - 1))}
              >
                上一家
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 px-2.5 text-xs"
                disabled={safeManualIdx >= manualItems.length - 1}
                onClick={() => setManualIndex((i) => Math.min(manualItems.length - 1, i + 1))}
              >
                下一家
              </Button>
            </div>
          </div>

          <ReviewPanel
            key={
              activeReviewItem.snapshot.key +
              ":" +
              (activeReviewItem.review?.time ?? "") +
              ":" +
              (run?.tasks[activeReviewItem.snapshot.key]?.findings?.[0]?.candidate.url ?? "")
            }
            item={activeReviewItem}
            simulated={simulated}
            findings={run?.tasks[activeReviewItem.snapshot.key]?.findings ?? []}
            emailOptions={
              emailsByKey[activeReviewItem.snapshot.key] ??
              activeReviewItem.review?.emailOptions ??
              []
            }
            lookup={
              !simulated && searchEnabled && activeReviewItem.applied
                ? () => void handleLookupEmails(activeReviewItem.snapshot.key)
                : undefined
            }
            mailStatus={mailStatusByKey[activeReviewItem.snapshot.key]}
            onQuickSave={async (payload) => {
              await onQuickSave(activeReviewItem, payload);
            }}
          />
        </div>
      )}
    </div>
  );
}
