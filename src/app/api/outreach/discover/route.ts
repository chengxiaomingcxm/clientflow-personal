import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/user";
import { discoverAgencyLeads } from "@/lib/outreach/discovery";
import { isOutreachEnabledServer } from "@/lib/outreach/feature";
import { insertOutreachLeads } from "@/lib/outreach/queries";

const discoverSchema = z.object({
  provider: z.enum(["serper", "tavily", "google_places"]),
  query: z.string().trim().min(2).max(200),
  location: z.string().trim().max(120).optional(),
  maxResults: z.number().int().min(5).max(30).default(15),
  apiKeyOverride: z.string().trim().max(300).optional(),
  campaignKey: z
    .enum(["design_agency", "docpulse_automation", "docpulse_accounting", "docpulse_freight"])
    .optional(),
});

export async function POST(request: Request) {
  if (!isOutreachEnabledServer()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const current = await getCurrentUser();
  if (current.status !== "authenticated") {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = discoverSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid discovery parameters" },
      { status: 400 },
    );
  }

  const discovery = await discoverAgencyLeads(parsed.data);
  if (!discovery.ok) {
    return NextResponse.json(
      { error: discovery.message },
      { status: discovery.code === "not_configured" ? 400 : 502 },
    );
  }

  if (discovery.leads.length === 0) {
    return NextResponse.json({
      ok: true,
      discoveredCount: 0,
      inserted: [],
      insertedCount: 0,
      enriched: [],
      enrichedCount: 0,
      skippedAlreadySent: [],
      skippedAlreadySentCount: 0,
      skippedDuplicates: 0,
    });
  }

  const saved = await insertOutreachLeads(current.user.id, discovery.leads, {
    campaignKey: parsed.data.campaignKey,
  });
  if (!saved.ok) {
    return NextResponse.json({ error: saved.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    discoveredCount: discovery.leads.length,
    inserted: saved.inserted,
    insertedCount: saved.inserted.length,
    enriched: saved.enriched,
    enrichedCount: saved.enriched.length,
    skippedAlreadySent: saved.skippedAlreadySent,
    skippedAlreadySentCount: saved.skippedAlreadySent.length,
    skippedDuplicates: saved.skippedDuplicates,
  });
}
