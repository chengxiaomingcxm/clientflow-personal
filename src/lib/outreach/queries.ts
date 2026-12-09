import "server-only";

import type { OutreachProfileInput } from "@/lib/outreach/heuristic";
import type { ParsedLeadInput } from "@/lib/outreach/parsers";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type {
  Database,
  OutreachFitVerdict,
  OutreachLeadSource,
  OutreachLeadStatus,
} from "@/types/database";

/**
 * 外联画像与线索数据访问层（`server-only`，受 RLS 与显式 `user_id` 过滤双重保护）。
 */

type OutreachProfileDbRow = Omit<
  Database["public"]["Tables"]["outreach_profiles"]["Row"],
  "user_id"
>;
type OutreachLeadDbRow = Omit<Database["public"]["Tables"]["outreach_leads"]["Row"], "user_id">;

export type OutreachProfile = OutreachProfileInput & {
  updatedAt: string | null;
};

export type OutreachLead = {
  id: string;
  companyName: string;
  websiteUrl: string;
  normalizedDomain: string;
  source: OutreachLeadSource;
  sourceUrl: string | null;
  location: string | null;
  teamSize: string | null;
  contactName: string | null;
  contactEmail: string | null;
  discoveredEmails: string[];
  websiteSummary: string | null;
  fitScore: number | null;
  fitVerdict: OutreachFitVerdict | null;
  fitSummary: string | null;
  painPoints: string[];
  emailSubject: string | null;
  emailBody: string | null;
  status: OutreachLeadStatus;
  sentAt: string | null;
  followUpAt: string | null;
  notes: string | null;
  convertedClientId: string | null;
  createdAt: string;
  updatedAt: string;
};

const PROFILE_COLUMNS =
  "sender_name, headline, skills, portfolio_url, ideal_client_criteria, email_signature, email_language, updated_at";

const LEAD_COLUMNS = [
  "id",
  "company_name",
  "website_url",
  "normalized_domain",
  "source",
  "source_url",
  "location",
  "team_size",
  "contact_name",
  "contact_email",
  "discovered_emails",
  "website_summary",
  "fit_score",
  "fit_verdict",
  "fit_summary",
  "pain_points",
  "email_subject",
  "email_body",
  "status",
  "sent_at",
  "follow_up_at",
  "notes",
  "converted_client_id",
  "created_at",
  "updated_at",
].join(", ");

export const DEFAULT_OUTREACH_PROFILE: OutreachProfile = {
  senderName: "",
  headline: "Independent Full-Stack Developer (Next.js / React / AI)",
  skills: "Next.js, React, TypeScript, Supabase, PostgreSQL, AI Integrations",
  portfolioUrl: "",
  idealClientCriteria:
    "Boutique digital design, branding, and UI/UX agencies (2-30 people) without a large in-house engineering team.",
  emailSignature: "",
  emailLanguage: "en",
  updatedAt: null,
};

function mapProfileRow(row: OutreachProfileDbRow | null): OutreachProfile {
  if (!row) return { ...DEFAULT_OUTREACH_PROFILE };

  return {
    senderName: row.sender_name ?? "",
    headline: row.headline ?? DEFAULT_OUTREACH_PROFILE.headline,
    skills: row.skills ?? DEFAULT_OUTREACH_PROFILE.skills,
    portfolioUrl: row.portfolio_url ?? "",
    idealClientCriteria: row.ideal_client_criteria ?? DEFAULT_OUTREACH_PROFILE.idealClientCriteria,
    emailSignature: row.email_signature ?? "",
    emailLanguage: row.email_language === "zh" ? "zh" : "en",
    updatedAt: row.updated_at,
  };
}

function mapLeadRow(row: OutreachLeadDbRow): OutreachLead {
  return {
    id: row.id,
    companyName: row.company_name,
    websiteUrl: row.website_url,
    normalizedDomain: row.normalized_domain,
    source: row.source,
    sourceUrl: row.source_url,
    location: row.location,
    teamSize: row.team_size,
    contactName: row.contact_name,
    contactEmail: row.contact_email,
    discoveredEmails: row.discovered_emails ?? [],
    websiteSummary: row.website_summary,
    fitScore: row.fit_score,
    fitVerdict: row.fit_verdict,
    fitSummary: row.fit_summary,
    painPoints: row.pain_points ?? [],
    emailSubject: row.email_subject,
    emailBody: row.email_body,
    status: row.status,
    sentAt: row.sent_at,
    followUpAt: row.follow_up_at,
    notes: row.notes,
    convertedClientId: row.converted_client_id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function getOutreachProfile(userId: string): Promise<OutreachProfile> {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("outreach_profiles")
      .select(PROFILE_COLUMNS)
      .eq("user_id", userId)
      .maybeSingle<OutreachProfileDbRow>();

    if (error) {
      return { ...DEFAULT_OUTREACH_PROFILE };
    }

    return mapProfileRow(data);
  } catch {
    return { ...DEFAULT_OUTREACH_PROFILE };
  }
}

export async function upsertOutreachProfile(
  userId: string,
  input: OutreachProfileInput,
): Promise<{ ok: true; profile: OutreachProfile } | { ok: false; message: string }> {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("outreach_profiles")
      .upsert(
        {
          user_id: userId,
          sender_name: input.senderName.trim() || null,
          headline: input.headline.trim() || null,
          skills: input.skills.trim() || null,
          portfolio_url: input.portfolioUrl.trim() || null,
          ideal_client_criteria: input.idealClientCriteria.trim() || null,
          email_signature: input.emailSignature.trim() || null,
          email_language: input.emailLanguage,
        },
        { onConflict: "user_id" },
      )
      .select(PROFILE_COLUMNS)
      .single<OutreachProfileDbRow>();

    if (error || !data) {
      return { ok: false, message: "Could not save outreach profile." };
    }

    return { ok: true, profile: mapProfileRow(data) };
  } catch {
    return { ok: false, message: "Could not save outreach profile." };
  }
}

export async function listOutreachLeads(
  userId: string,
): Promise<{ ok: true; leads: OutreachLead[] } | { ok: false; message: string }> {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("outreach_leads")
      .select(LEAD_COLUMNS)
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .returns<OutreachLeadDbRow[]>();

    if (error) {
      return { ok: false, message: "Outreach table is unavailable." };
    }

    return { ok: true, leads: (data ?? []).map(mapLeadRow) };
  } catch {
    return { ok: false, message: "Outreach table is unavailable." };
  }
}

export async function getOutreachLeadById(
  userId: string,
  leadId: string,
): Promise<OutreachLead | null> {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("outreach_leads")
      .select(LEAD_COLUMNS)
      .eq("user_id", userId)
      .eq("id", leadId)
      .maybeSingle<OutreachLeadDbRow>();

    if (error || !data) {
      return null;
    }

    return mapLeadRow(data);
  } catch {
    return null;
  }
}

export async function insertOutreachLeads(
  userId: string,
  leads: ParsedLeadInput[],
): Promise<
  | { ok: true; inserted: OutreachLead[]; enriched: OutreachLead[]; skippedDuplicates: number }
  | { ok: false; message: string }
> {
  if (leads.length === 0) {
    return { ok: true, inserted: [], enriched: [], skippedDuplicates: 0 };
  }

  try {
    const supabase = await createServerSupabaseClient();
    const rows: Database["public"]["Tables"]["outreach_leads"]["Insert"][] = leads.map((lead) => ({
      user_id: userId,
      company_name: lead.companyName,
      website_url: lead.websiteUrl,
      normalized_domain: lead.normalizedDomain,
      source: lead.source,
      source_url: lead.sourceUrl ?? null,
      location: lead.location ?? null,
      team_size: lead.teamSize ?? null,
      contact_name: lead.contactName ?? null,
      contact_email: lead.contactEmail ?? null,
      notes: lead.notes ?? null,
    }));

    const { data, error } = await supabase
      .from("outreach_leads")
      .upsert(rows, { onConflict: "user_id,normalized_domain", ignoreDuplicates: true })
      .select(LEAD_COLUMNS)
      .returns<OutreachLeadDbRow[]>();

    if (error) {
      return { ok: false, message: "Failed to save leads to database." };
    }

    const inserted = (data ?? []).map(mapLeadRow);
    const insertedDomains = new Set(inserted.map((item) => item.normalizedDomain));

    // 对已存在域名的重复记录，若库中对应字段为空且新导入携带有效值，则仅补全缺失字段，绝不覆盖已有值
    const enrichCandidates = leads.filter(
      (lead) =>
        !insertedDomains.has(lead.normalizedDomain) &&
        Boolean(lead.location?.trim() || lead.teamSize?.trim() || lead.contactEmail?.trim()),
    );

    const enriched: OutreachLead[] = [];
    if (enrichCandidates.length > 0) {
      const candidateDomains = enrichCandidates.map((item) => item.normalizedDomain);
      const { data: existingRows } = await supabase
        .from("outreach_leads")
        .select("id, normalized_domain, location, team_size, contact_email")
        .eq("user_id", userId)
        .in("normalized_domain", candidateDomains)
        .returns<
          Array<{
            id: string;
            normalized_domain: string;
            location: string | null;
            team_size: string | null;
            contact_email: string | null;
          }>
        >();

      const existingByDomain = new Map(
        (existingRows ?? []).map((row) => [row.normalized_domain, row]),
      );

      const updateTasks = enrichCandidates.flatMap((candidate) => {
        const existing = existingByDomain.get(candidate.normalizedDomain);
        if (!existing) return [];

        const patch: Database["public"]["Tables"]["outreach_leads"]["Update"] = {};
        if (!existing.location?.trim() && candidate.location?.trim()) {
          patch.location = candidate.location.trim().slice(0, 160);
        }
        if (!existing.team_size?.trim() && candidate.teamSize?.trim()) {
          patch.team_size = candidate.teamSize.trim().slice(0, 80);
        }
        if (!existing.contact_email?.trim() && candidate.contactEmail?.trim()) {
          patch.contact_email = candidate.contactEmail.trim().slice(0, 200);
        }

        if (Object.keys(patch).length === 0) return [];

        return [
          supabase
            .from("outreach_leads")
            .update(patch)
            .eq("user_id", userId)
            .eq("id", existing.id)
            .select(LEAD_COLUMNS)
            .maybeSingle<OutreachLeadDbRow>(),
        ];
      });

      if (updateTasks.length > 0) {
        const updateResults = await Promise.all(updateTasks);
        for (const res of updateResults) {
          if (!res.error && res.data) {
            enriched.push(mapLeadRow(res.data));
          }
        }
      }
    }

    return {
      ok: true,
      inserted,
      enriched,
      skippedDuplicates: Math.max(0, leads.length - inserted.length - enriched.length),
    };
  } catch {
    return { ok: false, message: "Failed to save leads to database." };
  }
}

export async function updateOutreachLead(
  userId: string,
  leadId: string,
  patch: Database["public"]["Tables"]["outreach_leads"]["Update"],
): Promise<{ ok: true; lead: OutreachLead } | { ok: false; message: string }> {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("outreach_leads")
      .update(patch)
      .eq("user_id", userId)
      .eq("id", leadId)
      .select(LEAD_COLUMNS)
      .maybeSingle<OutreachLeadDbRow>();

    if (error || !data) {
      return { ok: false, message: "Could not update outreach lead." };
    }

    return { ok: true, lead: mapLeadRow(data) };
  } catch {
    return { ok: false, message: "Could not update outreach lead." };
  }
}

export async function deleteOutreachLead(
  userId: string,
  leadId: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase
      .from("outreach_leads")
      .delete()
      .eq("user_id", userId)
      .eq("id", leadId);

    if (error) {
      return { ok: false, message: "Could not delete outreach lead." };
    }

    return { ok: true };
  } catch {
    return { ok: false, message: "Could not delete outreach lead." };
  }
}
