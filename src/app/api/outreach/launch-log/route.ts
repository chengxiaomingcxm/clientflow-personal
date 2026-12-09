import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/user";
import {
  buildSentRecordFingerprint,
  extractEmailDomain,
  normalizeEmailAddress,
  resolveCheckableCompanyDomain,
} from "@/lib/outreach/duplicate-guard";
import { isOutreachEnabledServer } from "@/lib/outreach/feature";
import { upsertOutreachSentRecords } from "@/lib/outreach/queries";

const launchLogSchema = z.object({
  recipientEmail: z.string().trim().max(255).optional(),
  normalizedDomain: z.string().trim().max(255).optional(),
  subject: z.string().trim().max(300).optional(),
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

  const parsed = launchLogSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid launch-log payload" },
      { status: 400 },
    );
  }

  const normalizedEmail = normalizeEmailAddress(parsed.data.recipientEmail);
  const companyDomain = resolveCheckableCompanyDomain(
    normalizedEmail,
    parsed.data.normalizedDomain,
  );
  const fallbackDomain =
    extractEmailDomain(normalizedEmail) ||
    parsed.data.normalizedDomain
      ?.trim()
      .toLowerCase()
      .replace(/^www\./, "") ||
    "";

  const effectiveDomain = companyDomain || fallbackDomain;
  const effectiveEmail = normalizedEmail || (effectiveDomain ? `domain:${effectiveDomain}` : "");

  if (!effectiveEmail || !effectiveDomain) {
    return NextResponse.json(
      { error: "Recipient email or company domain is required." },
      { status: 400 },
    );
  }

  const sentAtIso = new Date().toISOString();
  const subject = parsed.data.subject?.trim() || null;

  const saved = await upsertOutreachSentRecords(current.user.id, [
    {
      fingerprint: buildSentRecordFingerprint({
        source: "foxmail_launch",
        recipientEmail: effectiveEmail,
        sentAtIso,
        subject,
      }),
      recipientEmail: effectiveEmail,
      recipientDomain: effectiveDomain,
      subject,
      sentAt: sentAtIso,
      source: "foxmail_launch",
      mailbox: "Foxmail",
    },
  ]);

  if (!saved.ok) {
    return NextResponse.json({ error: saved.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    record: saved.records[0] ?? null,
  });
}
