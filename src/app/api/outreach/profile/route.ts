import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/user";
import { isOutreachEnabledServer } from "@/lib/outreach/feature";
import { getOutreachProfile, upsertOutreachProfile } from "@/lib/outreach/queries";

const profileSchema = z.object({
  senderName: z.string().trim().max(120).default(""),
  headline: z.string().trim().max(240).default(""),
  skills: z.string().trim().max(500).default(""),
  portfolioUrl: z
    .string()
    .trim()
    .max(300)
    .refine((val) => !val || /^https?:\/\//i.test(val), {
      error: "Portfolio URL must start with http:// or https://",
    })
    .default(""),
  idealClientCriteria: z.string().trim().max(800).default(""),
  emailSignature: z.string().trim().max(600).default(""),
  emailLanguage: z.enum(["en", "zh"]).default("en"),
  activeCampaign: z
    .enum(["design_agency", "docpulse_automation", "docpulse_accounting", "docpulse_freight"])
    .default("docpulse_automation"),
});

export async function GET() {
  if (!isOutreachEnabledServer()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const current = await getCurrentUser();
  if (current.status !== "authenticated") {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const profile = await getOutreachProfile(current.user.id);
  return NextResponse.json({ ok: true, profile });
}

export async function PUT(request: Request) {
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

  const parsed = profileSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid profile input" },
      { status: 400 },
    );
  }

  const result = await upsertOutreachProfile(current.user.id, parsed.data);
  if (!result.ok) {
    return NextResponse.json({ error: result.message }, { status: 500 });
  }

  return NextResponse.json({ ok: true, profile: result.profile });
}
