import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/user";
import { decodeBookmarkletBatch } from "@/lib/outreach/bookmarklet";
import { isOutreachEnabledServer } from "@/lib/outreach/feature";
import {
  isDirectoryDomain,
  MAX_OUTREACH_BATCH_SIZE,
  normalizeWebsiteUrl,
  parseBulkUrlLines,
  parseLeadsCsv,
  type ParsedLeadInput,
} from "@/lib/outreach/parsers";
import { insertOutreachLeads, listOutreachLeads } from "@/lib/outreach/queries";

const structuredLeadSchema = z.object({
  companyName: z.string().trim().min(1).max(200),
  websiteUrl: z.string().trim().min(4).max(500),
  source: z
    .enum(["manual", "csv", "bookmarklet", "serper", "tavily", "google_places"])
    .default("manual"),
  sourceUrl: z.string().trim().max(500).optional(),
  location: z.string().trim().max(160).optional(),
  teamSize: z.string().trim().max(80).optional(),
  contactName: z.string().trim().max(120).optional(),
  contactEmail: z.string().trim().max(200).optional(),
  notes: z.string().trim().max(1000).optional(),
});

const importRequestSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("urls"),
    text: z.string().trim().min(1).max(50_000),
  }),
  z.object({
    mode: z.literal("csv"),
    csv: z.string().trim().min(1).max(250_000),
  }),
  z.object({
    mode: z.literal("bookmarklet"),
    encoded: z.string().trim().min(1).max(100_000),
  }),
  z.object({
    mode: z.literal("items"),
    items: z.array(structuredLeadSchema).min(1).max(MAX_OUTREACH_BATCH_SIZE),
  }),
]);

export async function GET() {
  if (!isOutreachEnabledServer()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const current = await getCurrentUser();
  if (current.status !== "authenticated") {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const result = await listOutreachLeads(current.user.id);
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, leads: result.leads });
}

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

  const parsed = importRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid import payload" },
      { status: 400 },
    );
  }

  let leadsToInsert: ParsedLeadInput[] = [];

  if (parsed.data.mode === "urls") {
    leadsToInsert = parseBulkUrlLines(parsed.data.text);
  } else if (parsed.data.mode === "csv") {
    leadsToInsert = parseLeadsCsv(parsed.data.csv);
  } else if (parsed.data.mode === "bookmarklet") {
    leadsToInsert = decodeBookmarkletBatch(parsed.data.encoded);
  } else {
    const seen = new Set<string>();
    for (const item of parsed.data.items) {
      const normalized = normalizeWebsiteUrl(item.websiteUrl);
      if (!normalized || isDirectoryDomain(normalized.normalizedDomain)) continue;
      if (seen.has(normalized.normalizedDomain)) continue;
      seen.add(normalized.normalizedDomain);

      leadsToInsert.push({
        companyName: item.companyName,
        websiteUrl: normalized.websiteUrl,
        normalizedDomain: normalized.normalizedDomain,
        source: item.source,
        sourceUrl: item.sourceUrl,
        location: item.location,
        teamSize: item.teamSize,
        contactName: item.contactName,
        contactEmail: item.contactEmail,
        notes: item.notes,
      });
    }
  }

  if (leadsToInsert.length === 0) {
    return NextResponse.json(
      { error: "No valid public agency websites found in input." },
      { status: 400 },
    );
  }

  const result = await insertOutreachLeads(current.user.id, leadsToInsert);
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    inserted: result.inserted,
    insertedCount: result.inserted.length,
    enriched: result.enriched,
    enrichedCount: result.enriched.length,
    skippedDuplicates: result.skippedDuplicates,
  });
}
