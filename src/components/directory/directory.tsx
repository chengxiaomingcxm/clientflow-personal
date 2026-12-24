"use client";

import type { Workbook } from "exceljs";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  classify,
  noEmail,
  reviewLabel,
  type Batch,
  type ClientRef,
  type Company,
  type Entry,
  type Item,
} from "@/lib/directory/model";
import { Details, type QuickSavePayload } from "./review";
import { SearchPanel } from "./search-panel";

async function api<T>(op: string, params: object = {}): Promise<T> {
  const response = await fetch("/api/outreach/directory", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...params, op }),
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw Error(data?.error || "无法完成操作，请检查登录和功能开关");
  return data;
}

type Page = { total: number; rows: Entry[] };

async function readAll(filters: object) {
  const rows: Entry[] = [];
  for (;;) {
    const page = await api<Page>("list", { ...filters, size: 500, offset: rows.length });
    rows.push(...page.rows);
    if (rows.length >= page.total) return rows;
    if (!page.rows.length) throw Error("数据变化，请重新读取");
  }
}

function eligible(c: Company) {
  return (
    c.key.startsWith("OTI-") &&
    !/勿联系|拒联|不再联系|禁止联系|do not contact/i.test(c.fields.跟进状态)
  );
}

const initial = { q: "", country: "", license: "", status: "", missing: "", all: "" };

export function Directory({ searchEnabled = false }: { searchEnabled?: boolean }) {
  const [page, setPage] = useState<Page>({ total: 0, rows: [] });
  const [offset, setOffset] = useState(0);
  const [filter, setFilter] = useState(initial);
  const [active, setActive] = useState(initial);
  const [selected, setSelected] = useState<string[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [batch, setBatch] = useState<Batch>();
  const [autoStartBatchId, setAutoStartBatchId] = useState<string | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [batchNotice, setBatchNotice] = useState("");
  const [showImportDrawer, setShowImportDrawer] = useState(false);
  const [preview, setPreview] = useState<ReturnType<typeof classify>>([]);
  const [errors, setErrors] = useState<string[]>([]);
  const [resolved, setResolved] = useState<Record<number, string>>({});
  const [sim, setSim] = useState(false);
  const [pushingTop, setPushingTop] = useState(false);
  const [topPushMessage, setTopPushMessage] = useState<string | null>(null);

  const file = useRef<File | null>(null);
  const refresh = useRef(0);
  const workspaceRef = useRef<HTMLElement>(null);

  const batchReadyEmailCount = useMemo(
    () =>
      items.filter((i) => {
        if (i.undone) return false;
        const u = (i.review?.candidate?.url || i.snapshot.fields.官网 || "").trim();
        const em = (i.review?.email || i.snapshot.fields.公开商务邮箱 || "").trim();
        return Boolean(u && em && em.includes("@"));
      }).length,
    [items],
  );

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setNotice("");
    try {
      await work();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  const load = useCallback(async (start: number, f: typeof initial) => {
    const version = ++refresh.current;
    const result = await api<Page>("list", { ...f, offset: start });
    if (version !== refresh.current) return;
    setOffset(start);
    setActive(f);
    setPage(result);
  }, []);

  useEffect(() => {
    let live = true;
    Promise.all([api<Page>("list"), api<Batch[]>("batches")])
      .then(([p, b]) => {
        if (live) {
          setPage(p);
          setBatches(b);
        }
      })
      .catch((e) => {
        if (live) setNotice(e.message);
      });
    return () => {
      live = false;
    };
  }, []);

  async function inspect(input: File) {
    setPreview([]);
    setErrors([]);
    setResolved({});
    file.current = null;
    const { parseBook } = await import("@/lib/directory/workbook");
    const parsed = await parseBook(await input.arrayBuffer());
    const clients: ClientRef[] = [];
    for (;;) {
      const chunk = await api<ClientRef[]>("clients", { offset: clients.length });
      clients.push(...chunk);
      if (chunk.length < 500) break;
    }
    const known = await readAll({ all: "yes" });
    setPreview(classify(parsed.companies, known, clients));
    setErrors(parsed.errors);
    file.current = input;
  }

  const pendingImport = preview.filter((p) => p.action === "冲突" || p.action === "错误");

  async function commitImport() {
    if (!file.current) return;
    const rows = preview
      .filter(
        (p) =>
          ["新增", "更新"].includes(p.action) ||
          (p.action === "冲突" && resolved[p.c.line] && resolved[p.c.line] !== "skip"),
      )
      .map(({ c }) => ({
        ...c,
        client: resolved[c.line]?.includes("-") ? resolved[c.line] : undefined,
      }));
    for (let i = 0; i < rows.length; i += 200) {
      setNotice(`正在导入 ${i} / ${rows.length}，中断后请重新预览`);
      try {
        await api("import", { rows: rows.slice(i, i + 200) });
      } catch (e) {
        setPreview([]);
        throw Error(
          `已完成 ${i} 条。请重新选择文件预览后续行。${e instanceof Error ? e.message : ""}`,
        );
      }
    }
    setNotice(`导入完成：共处理 ${rows.length} 条`);
    setPreview([]);
    await load(0, active);
  }

  async function openBatch(job: Batch, shouldAutoStart = false) {
    const list = await api<Item[]>("items", { batch: job.id });
    setBatch(job);
    setAutoStartBatchId(shouldAutoStart ? job.id : null);
    setItems(list);
    setBatchNotice("");
    setTopPushMessage(null);
    requestAnimationFrame(() =>
      workspaceRef.current?.scrollIntoView?.({ behavior: "smooth", block: "start" }),
    );
  }

  async function createAndLaunchBatch() {
    if (!selected.length) return;
    const id = crypto.randomUUID();
    await api("create", { batch: id, simulated: sim, members: selected });
    const jobs = await api<Batch[]>("batches");
    setBatches(jobs);
    setSelected([]);
    const created = jobs.find((j) => j.id === id);
    if (created) {
      await openBatch(created, !sim && searchEnabled);
    }
  }

  async function handleQuickSave(target: Item, payload: QuickSavePayload) {
    if (!batch) return;
    const key = target.snapshot.key;

    if (
      payload.action === "not_found" ||
      payload.action === "skip" ||
      payload.action === "reject"
    ) {
      const decision =
        payload.action === "not_found" ? "未找到" : payload.action === "skip" ? "暂跳过" : "拒绝";
      const list = await api<Item[]>("review", {
        batch: batch.id,
        key,
        previous: target.review,
        review: {
          decision,
          candidate: payload.candidate,
          error: "",
        },
      });
      setItems(list);
      setBatchNotice(
        `✓ 已标记「${target.snapshot.fields.公司名称}」为${decision}，已自动切换下一家`,
      );
      void load(offset, active).catch(() => undefined);
      return;
    }

    // 1 步搞定：如果尚未确认官网则先确认官网，随后按是否有邮箱自动写回邮箱或标为无公开邮箱
    let latestList = items;
    let latestItem = target;
    const alreadyConfirmedSite =
      latestItem.review?.decision === "已确认官网" ||
      latestItem.review?.decision === "已确认邮箱" ||
      latestItem.review?.decision === noEmail;

    try {
      if (!alreadyConfirmedSite) {
        latestList = await api<Item[]>("review", {
          batch: batch.id,
          key,
          previous: latestItem.review,
          review: {
            decision: "已确认官网",
            candidate: payload.candidate,
            error: "人工确认官网",
          },
        });
        latestItem = latestList.find((i) => i.snapshot.key === key) ?? latestItem;
        setItems(latestList);
      }

      if (payload.email) {
        latestList = await api<Item[]>("review", {
          batch: batch.id,
          key,
          previous: latestItem.review,
          review: {
            decision: "已确认邮箱",
            candidate: latestItem.review?.candidate ?? payload.candidate,
            email: payload.email,
            source: payload.source || payload.url,
            error: "人工确认邮箱",
          },
        });
        setItems(latestList);
        setBatchNotice(
          `✓ 已保存「${target.snapshot.fields.公司名称}」官网与邮箱，已自动切换下一家`,
        );
      } else if (latestItem.review?.decision === "已确认官网") {
        try {
          latestList = await api<Item[]>("review", {
            batch: batch.id,
            key,
            previous: latestItem.review,
            review: {
              decision: noEmail,
              candidate: latestItem.review.candidate,
              error: "仅保存官网",
            },
          });
          setItems(latestList);
        } catch {
          // 若旧库未应用 20261225 迁移，保留已确认官网状态
        }
        setBatchNotice(
          `✓ 已保存「${target.snapshot.fields.公司名称}」官网（暂无邮箱），已自动切换下一家`,
        );
      }

      void load(offset, active).catch(() => undefined);
    } catch (error) {
      setBatchNotice(error instanceof Error ? error.message : "保存失败");
    }
  }

  async function handleQuickSwitchEmail(target: Item, email: string, source: string) {
    if (!batch || !target.review) return;
    const key = target.snapshot.key;
    const list = await api<Item[]>("review", {
      batch: batch.id,
      key,
      previous: target.review,
      review: {
        decision: "已确认邮箱",
        candidate: target.review.candidate,
        email,
        source: source || target.review.candidate.url,
        error: "快速切换邮箱",
      },
    });
    setItems(list);
    setBatchNotice(`✓ 已将「${target.snapshot.fields.公司名称}」的商务邮箱切换为 ${email}`);
    void load(offset, active).catch(() => undefined);
  }

  async function handleUndoBatch() {
    if (!batch) return;
    if (!window.confirm("撤销本批所有写回并关闭复核？后续已变更的记录将保留。")) return;
    const conflicts = await api<string[]>("undo", { batch: batch.id });
    await openBatch(batch, false);
    await load(offset, active);
    setNotice(conflicts.length ? "已保留冲突记录：" + conflicts.join(", ") : "本批已撤销");
  }

  async function handlePushTopOutreach() {
    if (!batch || batch.simulated || batchReadyEmailCount === 0) return;
    setPushingTop(true);
    setTopPushMessage(null);
    setNotice("");
    try {
      const res = await fetch("/api/outreach/directory/push-outreach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ batch: batch.id, campaignKey: "docpulse_freight" }),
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
        setNotice(data?.error || "推送到外联工作台失败");
        return;
      }
      const parts = [
        `已送入 DocPulse 货代战役 ${data.insertedCount ?? 0} 家`,
        data.enrichedCount ? `补全已有线索 ${data.enrichedCount} 家` : "",
        data.skippedAlreadySentCount ? `跳过 Foxmail 已发 ${data.skippedAlreadySentCount} 家` : "",
        data.skippedDuplicates ? `跳过重复 ${data.skippedDuplicates} 家` : "",
      ].filter(Boolean);
      setTopPushMessage(parts.join("，") + "。");
    } catch {
      setNotice("推送到外联工作台时网络异常");
    } finally {
      setPushingTop(false);
    }
  }

  async function download(mode: string) {
    const { parseBook, exportBook } = await import("@/lib/directory/workbook");
    let book: Workbook | undefined;
    let companies: Company[];
    if (mode === "batch") {
      companies = items
        .filter((i) => !i.undone && i.review?.decision.startsWith("已确认"))
        .map((i) => ({
          ...i.snapshot,
          fields: {
            ...i.snapshot.fields,
            官网: i.review!.candidate.url,
            公开商务邮箱: i.review!.email || i.snapshot.fields.公开商务邮箱,
            核验日期: i.review!.time.slice(0, 10),
          },
        }));
    } else {
      if (mode === "full") {
        if (!file.current) throw Error("请先在「导入 / 导出 Excel」中选择原始工作簿作为模板");
        const template = await parseBook(await file.current.arrayBuffer());
        if (template.errors.length) throw Error("请先修正模板中的编号错误");
        book = template.book;
      }
      companies = (await readAll(mode === "full" ? { all: "yes" } : active)).map((r) => r.data);
    }
    const detail: Item[] = [];
    if (mode === "batch") detail.push(...items);
    else {
      const keys = new Set(companies.map((c) => c.key));
      for (const job of batches.filter((b) => !b.simulated && b.members.some((k) => keys.has(k)))) {
        const entries = await api<Item[]>("items", { batch: job.id });
        detail.push(...entries.filter((i) => keys.has(i.snapshot.key)));
      }
    }
    const bytes = await exportBook(companies, detail, book, mode === "batch" && !!batch?.simulated);
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([bytes]));
    link.download = "OTI-" + (mode === "batch" && batch?.simulated ? "模拟-" : "") + mode + ".xlsx";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 3000);
  }

  const panel = "rounded-xl border bg-card p-5 space-y-4";
  const dropdown = "h-9 rounded-md border bg-background px-2.5 text-sm";

  return (
    <fieldset disabled={busy} className="min-w-0 space-y-5">
      {/* 顶部栏：标题 + 一键推送外联工作台 + 折叠导入导出 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold">企业名录 · OTI</h1>
          <p className="text-sm text-muted-foreground">
            筛选美国货代 → 一键 5 路并发自动找官网与商务邮箱 → 一键送入外联工作台发开发信
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setShowImportDrawer((prev) => !prev)}
          >
            {showImportDrawer ? "收起导入 / 导出 Excel ▲" : "导入 / 导出 Excel ▾"}
          </Button>

          {batch && !batch.simulated ? (
            <Button
              type="button"
              size="sm"
              disabled={pushingTop || batchReadyEmailCount === 0}
              onClick={() => void handlePushTopOutreach()}
            >
              {pushingTop
                ? "推送中…"
                : `🚀 一键送入外联工作台（DocPulse 货代战役 · ${batchReadyEmailCount}家）`}
            </Button>
          ) : (
            <Link
              href="/outreach"
              className="inline-flex h-8 items-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
            >
              前往外联工作台（DocPulse 货代战役） ↗
            </Link>
          )}
        </div>
      </div>

      {topPushMessage && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-sm text-emerald-700 dark:text-emerald-300"
        >
          <span>{topPushMessage}</span>
          <Link href="/outreach" className="font-semibold underline">
            去外联工作台写信 ↗
          </Link>
        </div>
      )}

      {(notice || busy) && (
        <div
          role="status"
          className="sticky top-1 z-10 rounded-lg border bg-background px-4 py-2.5 text-sm shadow-xs"
        >
          {notice || "处理中…"}
        </div>
      )}

      {/* 折叠式 Excel 导入 / 导出抽屉 */}
      {showImportDrawer && (
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-medium">导入与完整导出 Excel</h2>
              <p className="text-xs text-muted-foreground">
                选择企业跟进工作簿或 OTI List（原件留在本机，完整导出时复用本次选择的工作簿模板）。
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void run(() => download("filter"))}
              >
                导出当前筛选结果
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void run(() => download("full"))}
              >
                导出完整工作簿
              </Button>
            </div>
          </div>

          <Input
            type="file"
            accept=".xlsx"
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void run(() => inspect(f));
            }}
          />

          {errors.map((e) => (
            <p key={e} className="text-xs text-destructive">
              {e}
            </p>
          ))}

          {preview.length > 0 && (
            <div className="space-y-3 rounded-lg border p-3 text-sm">
              <p className="font-medium">
                {["新增", "更新", "跳过", "冲突", "错误"]
                  .map((a) => `${a} ${preview.filter((p) => p.action === a).length}`)
                  .join(" · ")}
              </p>
              {pendingImport.length > 0 && (
                <div className="max-h-60 space-y-2 overflow-auto text-xs">
                  {pendingImport.map(({ c, similar, duplicate, existing, action }) => (
                    <div key={c.line} className="flex flex-wrap items-center gap-2 border-b pb-1.5">
                      <span>
                        第 {c.line} 行 · {action} · {c.key} {c.fields.公司名称}{" "}
                        {existing?.data.fields.公司名称}
                      </span>
                      {duplicate || !/^OTI-\d+$|^UK00[12]$/.test(c.key) || action === "错误" ? (
                        <span className="text-destructive">请在原件修正，当前跳过</span>
                      ) : (
                        <select
                          className={dropdown}
                          value={resolved[c.line] || "skip"}
                          onChange={(e) => setResolved({ ...resolved, [c.line]: e.target.value })}
                        >
                          <option value="skip">跳过待核实</option>
                          <option value="approve">
                            {existing ? "保留原名，更新登记资料" : "独立建档"}
                          </option>
                          {similar.map((s) => (
                            <option key={s.id} value={s.id}>
                              关联 {s.company || s.name} {s.phone}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <Button
                type="button"
                size="sm"
                disabled={!!errors.length}
                onClick={() => void run(commitImport)}
              >
                确认导入
              </Button>
            </div>
          )}
        </section>
      )}

      {/* 区域 1：极简选企与 1 步启动区 */}
      <section className={panel}>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => load(0, filter));
          }}
        >
          <Input
            className="w-44"
            placeholder="公司名称 / 编号 / 城市"
            value={filter.q}
            onChange={(e) => setFilter({ ...filter, q: e.target.value })}
          />
          <Input
            className="w-40"
            placeholder="国家（如 UNITED STATES）"
            value={filter.country}
            onChange={(e) => setFilter({ ...filter, country: e.target.value })}
          />
          <Button
            type="button"
            size="sm"
            variant="ghost"
            className="h-9 px-2 text-xs text-muted-foreground"
            onClick={() => {
              const next = {
                ...filter,
                country: "UNITED STATES",
                license: "both",
                missing: "官网",
              };
              setFilter(next);
              void run(() => load(0, next));
            }}
          >
            快捷：美国双资质缺官网
          </Button>
          <select
            className={dropdown}
            value={filter.license}
            onChange={(e) => setFilter({ ...filter, license: e.target.value })}
          >
            <option value="">全部资质</option>
            <option value="both">双资质 (NVOCC+FF)</option>
            <option value="NVOCC">NVOCC</option>
            <option value="FF">FF</option>
          </select>
          <select
            className={dropdown}
            value={filter.missing}
            onChange={(e) => setFilter({ ...filter, missing: e.target.value })}
          >
            <option value="">资料缺失</option>
            <option value="官网">缺少官网</option>
            <option value="公开商务邮箱">缺少邮箱</option>
          </select>
          <select
            className={dropdown}
            value={filter.status}
            onChange={(e) => setFilter({ ...filter, status: e.target.value })}
          >
            <option value="">核验状态</option>
            <option value="未核验">未核验</option>
            <option value="已确认官网">已确认官网</option>
            <option value={noEmail}>仅官网·无邮箱</option>
            <option value="已确认邮箱">已有官网和邮箱</option>
          </select>
          <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={filter.all === "yes"}
              onChange={(e) => setFilter({ ...filter, all: e.target.checked ? "yes" : "" })}
            />
            含已核验/样本
          </label>
          <Button type="submit" size="sm">
            筛选
          </Button>
        </form>

        {/* 1 步启动操作条 */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground tabular-nums">
              匹配 <strong>{page.total}</strong> · 已选 <strong>{selected.length} / 50</strong>
            </span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                const add = page.rows
                  .map((r) => r.data)
                  .filter(eligible)
                  .map((c) => c.key)
                  .filter((k) => !selected.includes(k));
                setSelected([...selected, ...add].slice(0, 50));
              }}
            >
              选择本页
            </Button>
            {selected.length > 0 && (
              <Button type="button" size="sm" variant="ghost" onClick={() => setSelected([])}>
                清空
              </Button>
            )}
            {batches.length > 0 && (
              <select
                aria-label="切换历史批次"
                className={dropdown}
                value={batch?.id || ""}
                onChange={(e) => {
                  const job = batches.find((b) => b.id === e.target.value);
                  if (job) void run(() => openBatch(job, false));
                }}
              >
                <option value="">历史批次 ({batches.length})</option>
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.simulated ? "[模拟] " : ""}
                    {new Date(b.created_at).toLocaleString()} · {b.members.length} 家
                  </option>
                ))}
              </select>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
              <input type="checkbox" checked={sim} onChange={(e) => setSim(e.target.checked)} />
              模拟测试
            </label>
            <Button
              type="button"
              size="sm"
              disabled={!selected.length}
              onClick={() => void run(createAndLaunchBatch)}
            >
              {sim
                ? `建模拟批次 (${selected.length}家)`
                : searchEnabled
                  ? `⚡ 一键全自动补全官网与邮箱 (${selected.length}家)`
                  : `建立核验批次 (${selected.length}家)`}
            </Button>
          </div>
        </div>

        {/* 精简 5 列企业列表 */}
        <div className="max-h-96 overflow-auto rounded-lg border">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 border-b bg-muted/60 text-xs text-muted-foreground backdrop-blur">
              <tr>
                <th className="w-10 px-3 py-2">选</th>
                <th className="px-3 py-2">公司名称 / 编号</th>
                <th className="px-3 py-2">国家与资质</th>
                <th className="px-3 py-2">官网</th>
                <th className="px-3 py-2">商务邮箱 / 状态</th>
              </tr>
            </thead>
            <tbody>
              {page.rows.map(({ data: c }) => {
                const isChecked = selected.includes(c.key);
                const website = c.fields.官网;
                const email = c.fields.公开商务邮箱;
                return (
                  <tr key={c.key} className="border-b align-top last:border-b-0">
                    <td className="px-3 py-2.5">
                      <input
                        aria-label={c.key}
                        type="checkbox"
                        checked={isChecked}
                        disabled={!eligible(c) || (selected.length >= 50 && !isChecked)}
                        onChange={(e) =>
                          setSelected(
                            e.target.checked
                              ? [...selected, c.key]
                              : selected.filter((k) => k !== c.key),
                          )
                        }
                      />
                    </td>
                    <td className="max-w-sm px-3 py-2.5">
                      <div className="font-medium">{c.fields.公司名称}</div>
                      <div className="text-xs text-muted-foreground">{c.key}</div>
                      <Details company={c} />
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      <div>
                        {c.fields.国家} {c.fields.城市}
                      </div>
                      <div className="text-muted-foreground">
                        {[c.raw.NVOCC, c.raw.FF].filter(Boolean).join(" / ")}
                      </div>
                    </td>
                    <td className="max-w-xs px-3 py-2.5 text-xs break-all">
                      {website ? (
                        <a
                          href={website}
                          target="_blank"
                          rel="noreferrer"
                          className="text-primary underline"
                        >
                          {website.replace(/^https?:\/\/(www\.)?/, "")} ↗
                        </a>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      {email ? (
                        <div className="font-mono text-emerald-700 dark:text-emerald-400">
                          {email}
                        </div>
                      ) : null}
                      <div className="text-muted-foreground">
                        {reviewLabel(c.verified || "未核验")}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {/* 分页 */}
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>
            第 {Math.floor(offset / 50) + 1} / {Math.max(1, Math.ceil(page.total / 50))} 页
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={offset === 0}
              onClick={() => void run(() => load(Math.max(0, offset - 50), active))}
            >
              上一页
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={offset + 50 >= page.total}
              onClick={() => void run(() => load(offset + 50, active))}
            >
              下一页
            </Button>
          </div>
        </div>
      </section>

      {/* 区域 2：全自动批处理结果看板（3 分组 Tab） */}
      {batch && (
        <section ref={workspaceRef} className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">
              当前批次 · {new Date(batch.created_at).toLocaleString()}（{batch.members.length} 家）
            </h2>
          </div>

          <SearchPanel
            key={batch.id}
            batch={batch.id}
            simulated={batch.simulated}
            searchEnabled={searchEnabled}
            autoStart={autoStartBatchId === batch.id}
            items={items}
            batchNotice={batchNotice}
            onBatchItemsUpdated={(updatedList) => {
              const byKey = new Map(updatedList.map((u) => [u.snapshot.key, u]));
              setItems((prev) => prev.map((it) => byKey.get(it.snapshot.key) ?? it));
            }}
            onComplete={() => {
              void load(offset, active).catch(() => undefined);
            }}
            onQuickSave={handleQuickSave}
            onQuickSwitchEmail={handleQuickSwitchEmail}
            onExportBatch={() => void run(() => download("batch"))}
            onUndoBatch={() => void run(handleUndoBatch)}
          />
        </section>
      )}
    </fieldset>
  );
}
