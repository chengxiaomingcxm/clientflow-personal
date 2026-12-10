import "server-only";

import {
  extractEmailDomain,
  isFreeEmailDomain,
  mergeAndSortDuplicateMatches,
  normalizeEmailAddress,
  partitionAlreadySentLeads,
  type DuplicateMatch,
  type OutreachSentRecord,
  type SkippedAlreadySentLead,
} from "@/lib/outreach/duplicate-guard";
import { normalizeCampaignKey } from "@/lib/outreach/campaigns";
import type { OutreachProfileInput } from "@/lib/outreach/heuristic";
import type { InboxSignalSummary, NewOutreachSentRecordInput } from "@/lib/outreach/imap";
import type { ParsedLeadInput } from "@/lib/outreach/parsers";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type {
  Database,
  OutreachCampaignKey,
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
type OutreachSentRecordDbRow = Omit<
  Database["public"]["Tables"]["outreach_sent_records"]["Row"],
  "user_id"
>;

export type OutreachProfile = OutreachProfileInput & {
  activeCampaign: OutreachCampaignKey;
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
  campaignKey: OutreachCampaignKey;
  followUpStage: number;
  linkedinUrl: string | null;
  sentAt: string | null;
  followUpAt: string | null;
  notes: string | null;
  convertedClientId: string | null;
  createdAt: string;
  updatedAt: string;
};

const PROFILE_COLUMNS =
  "sender_name, headline, skills, portfolio_url, ideal_client_criteria, email_signature, email_language, active_campaign, updated_at";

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
  "campaign_key",
  "follow_up_stage",
  "linkedin_url",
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
  activeCampaign: "docpulse_automation",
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
    activeCampaign: normalizeCampaignKey(row.active_campaign),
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
    campaignKey: normalizeCampaignKey(row.campaign_key),
    followUpStage: typeof row.follow_up_stage === "number" ? row.follow_up_stage : 0,
    linkedinUrl: row.linkedin_url ?? null,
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
          active_campaign: normalizeCampaignKey(input.activeCampaign),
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
  options?: { campaignKey?: OutreachCampaignKey },
): Promise<
  | {
      ok: true;
      inserted: OutreachLead[];
      enriched: OutreachLead[];
      skippedAlreadySent: SkippedAlreadySentLead[];
      skippedDuplicates: number;
    }
  | { ok: false; message: string }
> {
  if (leads.length === 0) {
    return {
      ok: true,
      inserted: [],
      enriched: [],
      skippedAlreadySent: [],
      skippedDuplicates: 0,
    };
  }

  try {
    const supabase = await createServerSupabaseClient();

    // 导入前先比对用户已同步的真实已发送邮件记录，命中收件邮箱或公司主域名直接自动跳过
    let sentRecords: OutreachSentRecord[] = [];
    try {
      const { data: sentRows, error: sentError } = await supabase
        .from("outreach_sent_records")
        .select(SENT_RECORD_COLUMNS)
        .eq("user_id", userId)
        .eq("source", "imap_sent")
        .order("sent_at", { ascending: false })
        .limit(2000)
        .returns<OutreachSentRecordDbRow[]>();

      if (!sentError && sentRows) {
        sentRecords = sentRows.map(mapSentRecordRow);
      }
    } catch {
      // 防重历史读取失败时不阻塞导入
    }

    const { remaining, skippedAlreadySent } = partitionAlreadySentLeads(leads, sentRecords);
    if (remaining.length === 0) {
      return {
        ok: true,
        inserted: [],
        enriched: [],
        skippedAlreadySent,
        skippedDuplicates: 0,
      };
    }

    const campaignKey = normalizeCampaignKey(options?.campaignKey);
    const rows: Database["public"]["Tables"]["outreach_leads"]["Insert"][] = remaining.map(
      (lead) => ({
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
        campaign_key: campaignKey,
      }),
    );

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
    const enrichCandidates = remaining.filter(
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
      skippedAlreadySent,
      skippedDuplicates: Math.max(0, remaining.length - inserted.length - enriched.length),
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

const SENT_RECORD_COLUMNS =
  "id, fingerprint, recipient_email, recipient_domain, subject, sent_at, source, mailbox";

function mapSentRecordRow(row: OutreachSentRecordDbRow): OutreachSentRecord {
  return {
    id: row.id,
    fingerprint: row.fingerprint,
    recipientEmail: row.recipient_email,
    recipientDomain: row.recipient_domain,
    subject: row.subject,
    sentAt: row.sent_at,
    source: row.source,
    mailbox: row.mailbox,
  };
}

export async function listOutreachSentRecords(
  userId: string,
  limit = 1000,
): Promise<{ ok: true; records: OutreachSentRecord[] } | { ok: false; message: string }> {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("outreach_sent_records")
      .select(SENT_RECORD_COLUMNS)
      .eq("user_id", userId)
      .order("sent_at", { ascending: false })
      .limit(limit)
      .returns<OutreachSentRecordDbRow[]>();

    if (error) {
      return { ok: false, message: "Sent guard history table is unavailable." };
    }

    return { ok: true, records: (data ?? []).map(mapSentRecordRow) };
  } catch {
    return { ok: false, message: "Sent guard history table is unavailable." };
  }
}

export async function upsertOutreachSentRecords(
  userId: string,
  records: NewOutreachSentRecordInput[],
): Promise<
  | { ok: true; records: OutreachSentRecord[]; upsertedCount: number }
  | { ok: false; message: string }
> {
  if (records.length === 0) {
    return { ok: true, records: [], upsertedCount: 0 };
  }

  try {
    const supabase = await createServerSupabaseClient();
    const rows: Database["public"]["Tables"]["outreach_sent_records"]["Insert"][] = records.map(
      (rec) => ({
        user_id: userId,
        fingerprint: rec.fingerprint.slice(0, 200),
        recipient_email: rec.recipientEmail.toLowerCase().slice(0, 255),
        recipient_domain: rec.recipientDomain.toLowerCase().slice(0, 255),
        subject: rec.subject ? rec.subject.slice(0, 300) : null,
        sent_at: rec.sentAt,
        source: rec.source,
        mailbox: rec.mailbox ? rec.mailbox.slice(0, 200) : null,
      }),
    );

    const saved: OutreachSentRecord[] = [];
    const CHUNK_SIZE = 200;
    for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
      const chunk = rows.slice(i, i + CHUNK_SIZE);
      const { data, error } = await supabase
        .from("outreach_sent_records")
        .upsert(chunk, { onConflict: "user_id,fingerprint" })
        .select(SENT_RECORD_COLUMNS)
        .returns<OutreachSentRecordDbRow[]>();

      if (error) {
        return { ok: false, message: "Failed to save sent email records." };
      }

      if (data) {
        for (const row of data) {
          saved.push(mapSentRecordRow(row));
        }
      }
    }

    return { ok: true, records: saved, upsertedCount: saved.length };
  } catch {
    return { ok: false, message: "Failed to save sent email records." };
  }
}

/**
 * 查询站内 `outreach_leads` 与 `outreach_sent_records` 中所有命中目标邮箱或公司主域名的历史发信记录。
 */
export async function findDatabaseDuplicateMatches(
  userId: string,
  {
    recipientEmail,
    companyDomain,
  }: {
    recipientEmail?: string | null;
    companyDomain?: string | null;
  },
): Promise<DuplicateMatch[]> {
  const targetEmail = normalizeEmailAddress(recipientEmail);
  const cleanDomain = (companyDomain ?? "")
    .trim()
    .toLowerCase()
    .replace(/^www\./, "");
  const safeDomain = cleanDomain && !isFreeEmailDomain(cleanDomain) ? cleanDomain : "";

  if (!targetEmail && !safeDomain) {
    return [];
  }

  try {
    const supabase = await createServerSupabaseClient();
    const matches: DuplicateMatch[] = [];

    const sentLeadsPromise = supabase
      .from("outreach_leads")
      .select(
        "id, company_name, normalized_domain, contact_email, email_subject, sent_at, updated_at, status",
      )
      .eq("user_id", userId)
      .or("status.in.(sent,replied,converted),sent_at.not.is.null")
      .returns<
        Array<{
          id: string;
          company_name: string;
          normalized_domain: string;
          contact_email: string | null;
          email_subject: string | null;
          sent_at: string | null;
          updated_at: string;
          status: OutreachLeadStatus;
        }>
      >();

    const exactRecordPromise = targetEmail
      ? supabase
          .from("outreach_sent_records")
          .select(SENT_RECORD_COLUMNS)
          .eq("user_id", userId)
          .eq("recipient_email", targetEmail)
          .order("sent_at", { ascending: false })
          .limit(20)
          .returns<OutreachSentRecordDbRow[]>()
      : Promise.resolve({ data: [] as OutreachSentRecordDbRow[], error: null });

    const domainRecordPromise = safeDomain
      ? supabase
          .from("outreach_sent_records")
          .select(SENT_RECORD_COLUMNS)
          .eq("user_id", userId)
          .eq("recipient_domain", safeDomain)
          .order("sent_at", { ascending: false })
          .limit(20)
          .returns<OutreachSentRecordDbRow[]>()
      : Promise.resolve({ data: [] as OutreachSentRecordDbRow[], error: null });

    const [leadsRes, exactRecRes, domainRecRes] = await Promise.all([
      sentLeadsPromise,
      exactRecordPromise,
      domainRecordPromise,
    ]);

    if (!leadsRes.error && leadsRes.data) {
      for (const row of leadsRes.data) {
        const rowEmail = normalizeEmailAddress(row.contact_email);
        const rowDomain = row.normalized_domain
          .trim()
          .toLowerCase()
          .replace(/^www\./, "");
        const rowEmailDomain = extractEmailDomain(rowEmail);
        const sentAt = row.sent_at ?? row.updated_at;

        if (targetEmail && rowEmail === targetEmail) {
          matches.push({
            id: `crm:${row.id}`,
            matchType: "exact_email",
            source: "crm_lead",
            recipientEmail: rowEmail,
            recipientDomain: rowDomain || rowEmailDomain,
            companyName: row.company_name,
            subject: row.email_subject,
            sentAt,
          });
        } else if (
          safeDomain &&
          (rowDomain === safeDomain ||
            (rowEmailDomain === safeDomain && !isFreeEmailDomain(rowEmailDomain)))
        ) {
          matches.push({
            id: `crm:${row.id}`,
            matchType: "same_domain",
            source: "crm_lead",
            recipientEmail: rowEmail || row.normalized_domain,
            recipientDomain: rowDomain || rowEmailDomain,
            companyName: row.company_name,
            subject: row.email_subject,
            sentAt,
          });
        }
      }
    }

    const recordRows = [...(exactRecRes.data ?? []), ...(domainRecRes.data ?? [])];
    for (const row of recordRows) {
      const recEmail = normalizeEmailAddress(row.recipient_email);
      const recDomain = row.recipient_domain
        .trim()
        .toLowerCase()
        .replace(/^www\./, "");
      const source = row.source === "imap_sent" ? "imap_synced" : "foxmail_launch";

      if (targetEmail && recEmail === targetEmail) {
        matches.push({
          id: row.id,
          matchType: "exact_email",
          source,
          recipientEmail: recEmail,
          recipientDomain: recDomain,
          subject: row.subject,
          sentAt: row.sent_at,
          mailbox: row.mailbox,
        });
      } else if (safeDomain && recDomain === safeDomain && !isFreeEmailDomain(recDomain)) {
        matches.push({
          id: row.id,
          matchType: "same_domain",
          source,
          recipientEmail: recEmail || row.recipient_email,
          recipientDomain: recDomain,
          subject: row.subject,
          sentAt: row.sent_at,
          mailbox: row.mailbox,
        });
      }
    }

    return mergeAndSortDuplicateMatches(matches);
  } catch {
    return [];
  }
}

/**
 * 将 IMAP INBOX 扫描出的回复（reply）与退信（bounce）信号自动回写到 `status = 'sent'` 的外联线索。
 */
export async function applyInboxSignalsToSentLeads(
  userId: string,
  signals: InboxSignalSummary,
): Promise<{ repliedLeadIds: string[]; bouncedLeadIds: string[] }> {
  const repliedEmailSet = new Set(signals.repliedEmails.map((e) => normalizeEmailAddress(e)));
  const repliedDomainSet = new Set(signals.repliedDomains.map((d) => d.trim().toLowerCase()));
  const bouncedEmailSet = new Set(signals.bouncedEmails.map((e) => normalizeEmailAddress(e)));
  const bouncedSubjects = signals.bouncedSubjects;

  if (
    repliedEmailSet.size === 0 &&
    repliedDomainSet.size === 0 &&
    bouncedEmailSet.size === 0 &&
    bouncedSubjects.length === 0
  ) {
    return { repliedLeadIds: [], bouncedLeadIds: [] };
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data: sentLeads, error } = await supabase
      .from("outreach_leads")
      .select("id, contact_email, normalized_domain, email_subject")
      .eq("user_id", userId)
      .eq("status", "sent")
      .returns<
        Array<{
          id: string;
          contact_email: string | null;
          normalized_domain: string;
          email_subject: string | null;
        }>
      >();

    if (error || !sentLeads || sentLeads.length === 0) {
      return { repliedLeadIds: [], bouncedLeadIds: [] };
    }

    const repliedIds: string[] = [];
    const bouncedIds: string[] = [];

    for (const lead of sentLeads) {
      const leadEmail = normalizeEmailAddress(lead.contact_email);
      const leadDomain = lead.normalized_domain
        .trim()
        .toLowerCase()
        .replace(/^www\./, "");
      const leadSubjectLower = (lead.email_subject ?? "").trim().toLowerCase();

      const isReplied =
        (leadEmail && repliedEmailSet.has(leadEmail)) ||
        (leadDomain && !isFreeEmailDomain(leadDomain) && repliedDomainSet.has(leadDomain));

      if (isReplied) {
        repliedIds.push(lead.id);
        continue;
      }

      const isBounced =
        (leadEmail && bouncedEmailSet.has(leadEmail)) ||
        (leadSubjectLower.length >= 12 &&
          bouncedSubjects.some((subj) => subj.includes(leadSubjectLower)));

      if (isBounced) {
        bouncedIds.push(lead.id);
      }
    }

    if (repliedIds.length > 0) {
      await supabase
        .from("outreach_leads")
        .update({ status: "replied" })
        .eq("user_id", userId)
        .in("id", repliedIds);
    }

    if (bouncedIds.length > 0) {
      await supabase
        .from("outreach_leads")
        .update({ status: "bounced" })
        .eq("user_id", userId)
        .in("id", bouncedIds);
    }

    return { repliedLeadIds: repliedIds, bouncedLeadIds: bouncedIds };
  } catch {
    return { repliedLeadIds: [], bouncedLeadIds: [] };
  }
}
