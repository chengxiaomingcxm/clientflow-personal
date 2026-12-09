import { beforeEach, describe, expect, it, vi } from "vitest";

const { createServerSupabaseClientMock } = vi.hoisted(() => ({
  createServerSupabaseClientMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: createServerSupabaseClientMock,
}));

import { insertOutreachLeads } from "@/lib/outreach/queries";

const USER_ID = "11111111-1111-4111-8111-111111111111";

function makeLeadRow(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    company_name: "Alpha Studio",
    website_url: "https://alpha.design",
    normalized_domain: "alpha.design",
    source: "bookmarklet",
    source_url: "https://clutch.co/agencies/digital-design",
    location: null,
    team_size: "10 - 49",
    contact_name: null,
    contact_email: null,
    discovered_emails: [],
    website_summary: null,
    fit_score: null,
    fit_verdict: null,
    fit_summary: null,
    pain_points: [],
    email_subject: null,
    email_body: null,
    status: "new",
    sent_at: null,
    follow_up_at: null,
    notes: null,
    converted_client_id: null,
    created_at: "2026-12-09T04:00:00.000Z",
    updated_at: "2026-12-09T04:00:00.000Z",
    ...overrides,
  };
}

describe("insertOutreachLeads enrichment on existing domains", () => {
  beforeEach(() => {
    createServerSupabaseClientMock.mockReset();
  });

  it("inserts new domains, enriches missing location on existing ones, and preserves non-empty locations", async () => {
    const newRow = makeLeadRow({
      id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
      company_name: "Brand New Co",
      website_url: "https://brandnew.co",
      normalized_domain: "brandnew.co",
      location: "Berlin, Germany",
    });

    const existingMissingLocation = {
      id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      normalized_domain: "missing-loc.com",
      location: null,
      team_size: "10 - 49",
      contact_email: null,
    };

    const existingAlreadyFilled = {
      id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
      normalized_domain: "already-has-loc.com",
      location: "London, UK",
      team_size: "50 - 249",
      contact_email: "hi@already-has-loc.com",
    };

    const enrichedRow = makeLeadRow({
      id: existingMissingLocation.id,
      company_name: "Missing Loc Agency",
      website_url: "https://missing-loc.com",
      normalized_domain: "missing-loc.com",
      location: "Austin, TX",
      team_size: "10 - 49",
    });

    const updatePayloads: Array<Record<string, unknown>> = [];

    const stubClient = {
      from: () => ({
        upsert: () => ({
          select: () => ({
            returns: async () => ({ data: [newRow], error: null }),
          }),
        }),
        select: () => ({
          eq: () => ({
            in: () => ({
              returns: async () => ({
                data: [existingMissingLocation, existingAlreadyFilled],
                error: null,
              }),
            }),
          }),
        }),
        update: (patch: Record<string, unknown>) => {
          updatePayloads.push(patch);
          return {
            eq: () => ({
              eq: () => ({
                select: () => ({
                  maybeSingle: async () => ({ data: enrichedRow, error: null }),
                }),
              }),
            }),
          };
        },
      }),
    };

    createServerSupabaseClientMock.mockResolvedValue(stubClient);

    const result = await insertOutreachLeads(USER_ID, [
      {
        companyName: "Brand New Co",
        websiteUrl: "https://brandnew.co",
        normalizedDomain: "brandnew.co",
        source: "bookmarklet",
        location: "Berlin, Germany",
      },
      {
        companyName: "Missing Loc Agency",
        websiteUrl: "https://missing-loc.com",
        normalizedDomain: "missing-loc.com",
        source: "bookmarklet",
        location: "Austin, TX",
        teamSize: "2 - 9",
      },
      {
        companyName: "Already Filled Studio",
        websiteUrl: "https://already-has-loc.com",
        normalizedDomain: "already-has-loc.com",
        source: "bookmarklet",
        location: "Paris, France",
      },
    ]);

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.inserted).toHaveLength(1);
      expect(result.inserted[0].normalizedDomain).toBe("brandnew.co");

      expect(result.enriched).toHaveLength(1);
      expect(result.enriched[0]).toMatchObject({
        id: existingMissingLocation.id,
        normalizedDomain: "missing-loc.com",
        location: "Austin, TX",
      });

      // 只应该补全 missing-loc.com 的 location，不能覆盖其已有 team_size，也不得修改 already-has-loc.com
      expect(updatePayloads).toEqual([{ location: "Austin, TX" }]);
      expect(result.skippedDuplicates).toBe(1);
    }
  });
});
