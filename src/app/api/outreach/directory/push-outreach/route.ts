import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/user";
import { directoryEnabled } from "@/lib/directory/feature";
import type { Batch, Item } from "@/lib/directory/model";
import { normalizeWebsiteUrl, type ParsedLeadInput } from "@/lib/outreach/parsers";
import { insertOutreachLeads } from "@/lib/outreach/queries";
import { createServerSupabaseClient } from "@/lib/supabase/server";

const pushSchema = z.object({
  batch: z.uuid(),
  campaignKey: z
    .enum(["docpulse_freight", "docpulse_automation", "docpulse_accounting", "design_agency"])
    .default("docpulse_freight"),
});

/**
 * 将指定 OTI 核验批次中所有已拿到「官网 + 公开商务邮箱」的真实企业，
 * 一键推入外联工作台（默认归属 DocPulse AI · 跨境物流/货代/报关行战役），
 * 自动走域名去重与 Foxmail 已发送防重。
 */
export async function POST(req: Request) {
  if (!directoryEnabled()) {
    return new Response(null, { status: 404 });
  }
  if (!req.headers.get("content-type")?.startsWith("application/json")) {
    return new Response(null, { status: 415 });
  }

  const current = await getCurrentUser();
  if (current.status !== "authenticated") {
    return NextResponse.json({ error: "请先登录" }, { status: 401 });
  }

  const parsed = pushSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: "批次参数无效" }, { status: 400 });
  }

  const supabase = await createServerSupabaseClient();
  const [{ data: batchesData, error: batchErr }, { data: itemsData, error: itemsErr }] =
    await Promise.all([
      supabase.rpc("directory_request", { payload: { op: "batches" } }),
      supabase.rpc("directory_request", {
        payload: { op: "items", batch: parsed.data.batch },
      }),
    ]);

  if (batchErr || itemsErr || !Array.isArray(batchesData) || !Array.isArray(itemsData)) {
    return NextResponse.json({ error: "无法读取该核验批次" }, { status: 404 });
  }

  const batch = (batchesData as unknown as Batch[]).find((b) => b.id === parsed.data.batch);
  if (!batch) {
    return NextResponse.json({ error: "批次不存在" }, { status: 404 });
  }
  if (batch.simulated) {
    return NextResponse.json(
      { error: "模拟测试批次包含虚拟数据，禁止推送到外联工作台" },
      { status: 400 },
    );
  }

  const items = itemsData as unknown as Item[];
  const leads: ParsedLeadInput[] = [];
  const seenDomains = new Set<string>();

  for (const item of items) {
    if (item.undone) continue;
    const review = item.review;
    const rawUrl = (review?.candidate?.url || item.snapshot.fields.官网 || "").trim();
    const rawEmail = (review?.email || item.snapshot.fields.公开商务邮箱 || "")
      .trim()
      .toLowerCase();
    if (!rawUrl || !rawEmail || !rawEmail.includes("@")) continue;
    if (rawUrl.includes(".invalid") || rawEmail.includes(".invalid")) continue;

    const normalized = normalizeWebsiteUrl(rawUrl);
    if (!normalized) continue;
    if (seenDomains.has(normalized.normalizedDomain)) continue;
    seenDomains.add(normalized.normalizedDomain);

    const f = item.snapshot.fields;
    const r = item.snapshot.raw;
    const location = [r.City || f.城市, r.State, r.Nation || f.国家]
      .map((s) => (s ?? "").trim())
      .filter(Boolean)
      .join(", ");
    const licenses = [r.NVOCC, r.FF].filter(Boolean).join("/");
    const contactName = (f.联系人 || r["QI 1"] || "").trim() || undefined;

    leads.push({
      companyName: (f.公司名称 || r.Name || normalized.normalizedDomain).slice(0, 200),
      websiteUrl: normalized.websiteUrl,
      normalizedDomain: normalized.normalizedDomain,
      source: "manual",
      ...(review?.source ? { sourceUrl: review.source.slice(0, 500) } : {}),
      ...(location ? { location: location.slice(0, 160) } : {}),
      ...(contactName ? { contactName: contactName.slice(0, 120) } : {}),
      contactEmail: rawEmail.slice(0, 200),
      notes: [item.snapshot.key, licenses ? `FMC ${licenses}` : ""].filter(Boolean).join(" · "),
    });
  }

  if (leads.length === 0) {
    return NextResponse.json(
      { error: "本批次中暂无同时具备有效官网与商务邮箱的企业可推送" },
      { status: 400 },
    );
  }

  const saved = await insertOutreachLeads(current.user.id, leads, {
    campaignKey: parsed.data.campaignKey,
  });

  if (!saved.ok) {
    return NextResponse.json({ error: saved.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    totalReady: leads.length,
    insertedCount: saved.inserted.length,
    enrichedCount: saved.enriched.length,
    skippedAlreadySentCount: saved.skippedAlreadySent.length,
    skippedDuplicates: saved.skippedDuplicates,
    campaignKey: parsed.data.campaignKey,
  });
}
