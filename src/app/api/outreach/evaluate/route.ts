import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/user";
import { evaluateOutreachLead } from "@/lib/outreach/evaluator";
import { isOutreachEnabledServer } from "@/lib/outreach/feature";
import {
  getOutreachLeadById,
  getOutreachProfile,
  updateOutreachLead,
} from "@/lib/outreach/queries";
import { scrapePublicAgencyWebsite } from "@/lib/outreach/scraper";
import { aiByokOverrideSchema } from "@/lib/validation/ai-intake";

const evaluateSchema = z.object({
  leadId: z.string().uuid(),
  campaignKey: z
    .enum(["design_agency", "docpulse_automation", "docpulse_accounting", "docpulse_freight"])
    .optional(),
  byok: aiByokOverrideSchema.optional(),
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

  const parsed = evaluateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid evaluate payload" },
      { status: 400 },
    );
  }

  const lead = await getOutreachLeadById(current.user.id, parsed.data.leadId);
  if (!lead) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  const [profile, scraped] = await Promise.all([
    getOutreachProfile(current.user.id),
    scrapePublicAgencyWebsite(lead.websiteUrl),
  ]);

  const discoveredEmails = scraped.ok
    ? Array.from(new Set([...(lead.discoveredEmails ?? []), ...scraped.emails])).slice(0, 10)
    : lead.discoveredEmails;

  const websiteSummary = scraped.ok
    ? scraped.textSummary
    : (lead.websiteSummary ?? lead.notes ?? "");

  const resolvedCampaign = parsed.data.campaignKey ?? lead.campaignKey ?? profile.activeCampaign;

  const { evaluation, mode, model, fallbackReason } = await evaluateOutreachLead({
    companyName: lead.companyName,
    websiteUrl: lead.websiteUrl,
    websiteSummary,
    discoveredEmails,
    existingEmail: lead.contactEmail,
    contactName: lead.contactName,
    location: lead.location,
    teamSize: lead.teamSize,
    campaignKey: resolvedCampaign,
    profile,
    aiByokOverride: parsed.data.byok ?? null,
  });

  const chosenEmail =
    lead.contactEmail || evaluation.suggestedContactEmail || discoveredEmails[0] || null;
  const resolvedLocation =
    lead.location ||
    (evaluation.detectedLocation ? evaluation.detectedLocation.slice(0, 160) : null);
  const nextStatus =
    lead.status === "new" || lead.status === "evaluated"
      ? evaluation.fitVerdict === "skip"
        ? "skipped"
        : "evaluated"
      : lead.status;

  const updated = await updateOutreachLead(current.user.id, lead.id, {
    campaign_key: resolvedCampaign,
    discovered_emails: discoveredEmails,
    contact_email: chosenEmail,
    location: resolvedLocation,
    website_summary: websiteSummary || null,
    fit_score: evaluation.fitScore,
    fit_verdict: evaluation.fitVerdict,
    fit_summary: evaluation.fitSummary,
    pain_points: evaluation.painPoints,
    email_subject: evaluation.emailSubject,
    email_body: evaluation.emailBody,
    status: nextStatus,
  });

  if (!updated.ok) {
    return NextResponse.json({ error: updated.message }, { status: 500 });
  }

  return NextResponse.json({
    ok: true,
    lead: updated.lead,
    mode,
    model,
    fallbackReason,
    scrapeOk: scraped.ok,
    scrapeMessage: scraped.ok ? null : scraped.message,
  });
}
