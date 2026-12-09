import { NextResponse } from "next/server";
import { z } from "zod";

import { getCurrentUser } from "@/lib/auth/user";
import {
  mergeAndSortDuplicateMatches,
  normalizeEmailAddress,
  resolveCheckableCompanyDomain,
} from "@/lib/outreach/duplicate-guard";
import { isOutreachEnabledServer } from "@/lib/outreach/feature";
import {
  imapByokOverrideSchema,
  resolveImapConfig,
  searchImapSentDuplicates,
} from "@/lib/outreach/imap";
import { findDatabaseDuplicateMatches, upsertOutreachSentRecords } from "@/lib/outreach/queries";

const checkDuplicateSchema = z.object({
  leadId: z.string().uuid().optional(),
  recipientEmail: z.string().trim().max(255).optional(),
  normalizedDomain: z.string().trim().max(255).optional(),
  imapByok: imapByokOverrideSchema.optional(),
  skipLiveImap: z.boolean().optional(),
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

  const parsed = checkDuplicateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message ?? "Invalid check-duplicate payload" },
      { status: 400 },
    );
  }

  const recipientEmail = normalizeEmailAddress(parsed.data.recipientEmail);
  const companyDomain = resolveCheckableCompanyDomain(recipientEmail, parsed.data.normalizedDomain);

  const imapConfig = parsed.data.skipLiveImap
    ? null
    : resolveImapConfig(parsed.data.imapByok ?? null);

  const [dbMatches, imapSearch] = await Promise.all([
    findDatabaseDuplicateMatches(current.user.id, {
      recipientEmail,
      companyDomain,
    }),
    imapConfig
      ? searchImapSentDuplicates(imapConfig, {
          recipientEmail,
          companyDomain,
        })
      : Promise.resolve(null),
  ]);

  let newlyCachedRecords: Awaited<ReturnType<typeof upsertOutreachSentRecords>> | null = null;
  if (imapSearch?.ok && imapSearch.rawRecords.length > 0) {
    newlyCachedRecords = await upsertOutreachSentRecords(current.user.id, imapSearch.rawRecords);
  }

  const matches = mergeAndSortDuplicateMatches([
    ...dbMatches,
    ...(imapSearch?.ok ? imapSearch.matches : []),
  ]);

  const hasExactEmailMatch = matches.some((m) => m.matchType === "exact_email");
  const hasDomainMatch = matches.some((m) => m.matchType === "same_domain");

  return NextResponse.json({
    ok: true,
    hasDuplicates: matches.length > 0,
    hasExactEmailMatch,
    hasDomainMatch,
    imapConfigured: Boolean(imapConfig),
    imapChecked: Boolean(imapSearch?.ok),
    imapError: imapSearch && !imapSearch.ok ? imapSearch.message : null,
    matches,
    newlyCachedRecords:
      newlyCachedRecords && newlyCachedRecords.ok ? newlyCachedRecords.records : [],
  });
}
