import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/user";
import { isOutreachEnabledServer } from "@/lib/outreach/feature";
import {
  imapByokOverrideSchema,
  resolveImapConfig,
  syncImapSentRecords,
} from "@/lib/outreach/imap";
import { listOutreachSentRecords, upsertOutreachSentRecords } from "@/lib/outreach/queries";

const syncSchema = z.object({
  daysBack: z.number().int().min(1).max(730).default(180),
  imapByok: imapByokOverrideSchema.optional(),
});

export async function POST(request: Request) {
  if (!isOutreachEnabledServer()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const current = await getCurrentUser();
  if (current.status !== "authenticated") {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  let body: unknown = {};
  try {
    const text = await request.text();
    if (text.trim()) {
      body = JSON.parse(text);
    }
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = syncSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid IMAP sync payload" },
      { status: 400 },
    );
  }

  const config = resolveImapConfig(parsed.data.imapByok ?? null);
  if (!config) {
    return NextResponse.json(
      {
        error:
          "IMAP is not configured. Configure OUTREACH_IMAP_HOST / USER / PASS in Vercel env vars or click 'IMAP Settings' to enter credentials in memory.",
      },
      { status: 400 },
    );
  }

  const syncResult = await syncImapSentRecords(config, {
    daysBack: parsed.data.daysBack,
  });

  if (!syncResult.ok) {
    return NextResponse.json({ error: syncResult.message }, { status: 502 });
  }

  const saved = await upsertOutreachSentRecords(current.user.id, syncResult.records);
  if (!saved.ok) {
    return NextResponse.json({ error: saved.message }, { status: 500 });
  }

  const allRecords = await listOutreachSentRecords(current.user.id, 1000);

  return NextResponse.json({
    ok: true,
    mailbox: syncResult.mailbox,
    fetchedCount: syncResult.fetchedCount,
    syncedCount: saved.upsertedCount,
    records: allRecords.ok ? allRecords.records : saved.records,
  });
}
