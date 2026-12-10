import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/user";
import { isOutreachEnabledServer } from "@/lib/outreach/feature";
import { deleteOutreachLead, updateOutreachLead } from "@/lib/outreach/queries";
import type { Database } from "@/types/database";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const patchLeadSchema = z.object({
  contactName: z.string().trim().max(120).optional(),
  contactEmail: z
    .string()
    .trim()
    .max(200)
    .refine((val) => !val || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val), {
      error: "Please enter a valid email address",
    })
    .optional(),
  emailSubject: z.string().trim().max(200).optional(),
  emailBody: z.string().trim().max(3000).optional(),
  location: z.string().trim().max(160).optional(),
  status: z
    .enum(["new", "evaluated", "sent", "replied", "bounced", "converted", "skipped"])
    .optional(),
  campaignKey: z
    .enum(["design_agency", "docpulse_automation", "docpulse_accounting", "docpulse_freight"])
    .optional(),
  followUpStage: z.number().int().min(0).max(3).optional(),
  linkedinUrl: z
    .string()
    .trim()
    .max(300)
    .refine((val) => !val || /^https?:\/\//i.test(val), {
      error: "LinkedIn URL must start with http:// or https://",
    })
    .optional(),
  notes: z.string().trim().max(2000).optional(),
  followUpAt: z
    .string()
    .trim()
    .refine((val) => !val || /^\d{4}-\d{2}-\d{2}$/.test(val), {
      error: "Follow-up date must be YYYY-MM-DD",
    })
    .optional(),
});

export async function PATCH(request: Request, context: { params: Promise<{ leadId: string }> }) {
  if (!isOutreachEnabledServer()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const current = await getCurrentUser();
  if (current.status !== "authenticated") {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { leadId } = await context.params;
  if (!UUID_REGEX.test(leadId)) {
    return NextResponse.json({ error: "Invalid lead id" }, { status: 400 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  const parsed = patchLeadSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid update payload" },
      { status: 400 },
    );
  }

  const patch: Database["public"]["Tables"]["outreach_leads"]["Update"] = {};
  if (parsed.data.contactName !== undefined) {
    patch.contact_name = parsed.data.contactName || null;
  }
  if (parsed.data.contactEmail !== undefined) {
    patch.contact_email = parsed.data.contactEmail || null;
  }
  if (parsed.data.emailSubject !== undefined) {
    patch.email_subject = parsed.data.emailSubject || null;
  }
  if (parsed.data.emailBody !== undefined) {
    patch.email_body = parsed.data.emailBody || null;
  }
  if (parsed.data.location !== undefined) {
    patch.location = parsed.data.location || null;
  }
  if (parsed.data.notes !== undefined) {
    patch.notes = parsed.data.notes || null;
  }
  if (parsed.data.followUpAt !== undefined) {
    patch.follow_up_at = parsed.data.followUpAt || null;
  }
  if (parsed.data.campaignKey !== undefined) {
    patch.campaign_key = parsed.data.campaignKey;
  }
  if (parsed.data.followUpStage !== undefined) {
    patch.follow_up_stage = parsed.data.followUpStage;
  }
  if (parsed.data.linkedinUrl !== undefined) {
    patch.linkedin_url = parsed.data.linkedinUrl || null;
  }
  if (parsed.data.status !== undefined) {
    patch.status = parsed.data.status;
    if (parsed.data.status === "sent") {
      const now = new Date();
      patch.sent_at = now.toISOString();
      if (parsed.data.followUpStage === undefined) {
        patch.follow_up_stage = 1;
      }
      if (parsed.data.followUpAt === undefined) {
        // 默认 3 天后进入「待跟进」队列（B2B 冷外联黄金跟进窗口）
        const nextStage = patch.follow_up_stage ?? 1;
        const daysDelay = nextStage >= 2 ? 4 : 3;
        const followUp = new Date(now.getTime() + daysDelay * 24 * 60 * 60 * 1000);
        patch.follow_up_at = followUp.toISOString().slice(0, 10);
      }
    }
  }

  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "No fields provided to update" }, { status: 400 });
  }

  const result = await updateOutreachLead(current.user.id, leadId, patch);
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: 404 });
  }

  return NextResponse.json({ ok: true, lead: result.lead });
}

export async function DELETE(_request: Request, context: { params: Promise<{ leadId: string }> }) {
  if (!isOutreachEnabledServer()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const current = await getCurrentUser();
  if (current.status !== "authenticated") {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { leadId } = await context.params;
  if (!UUID_REGEX.test(leadId)) {
    return NextResponse.json({ error: "Invalid lead id" }, { status: 400 });
  }

  const result = await deleteOutreachLead(current.user.id, leadId);
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true });
}
