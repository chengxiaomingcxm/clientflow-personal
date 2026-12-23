// @vitest-environment node
import { afterEach, it, expect, vi } from "vitest";
import { POST } from "@/app/api/outreach/directory/search/route";
import { newTask } from "@/lib/directory/search";
const mocks = vi.hoisted(() => ({ visit: vi.fn(), admin: vi.fn(), user: vi.fn() }));
vi.mock("@/lib/directory/public-site", () => ({ visitSite: mocks.visit, allowedSite: () => true }));
vi.mock("@/lib/directory/feature", () => ({ directoryEnabled: () => true }));
vi.mock("@/lib/auth/user", () => ({
  getCurrentUser: async () => ({ status: "authenticated", user: { id: "owner" } }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createServiceRoleSupabaseClient: () => ({ rpc: mocks.admin }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createServerSupabaseClient: () => ({ rpc: mocks.user }),
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});
it.each([true, false])(
  "collects email evidence in one website pass and gates the write (strong=%s)",
  async (strong) => {
    vi.stubEnv("ENABLE_OTI_SEARCH", "true");
    vi.stubEnv("OTI_OWNER_ID", "owner");
    vi.stubEnv("SERPER_API_KEY", "fixture");
    const key = "OTI-001",
      url = "https://fixture.example.org";
    const item = {
      snapshot: {
        key,
        fields: { 公司名称: "Fixture Inc" },
        raw: { Name: "Fixture Inc", City: "Test", State: "PA", Phone: "5550101234" },
      },
    };
    const run = {
      status: "running",
      lease: "lease",
      tasks: { [key]: { ...newTask(), queue: [url], round: 3 } },
    };
    mocks.visit.mockResolvedValue([
      {
        url,
        text: strong ? "Fixture Inc freight Test PA 555-010-1234" : "Fixture Inc freight",
        emails: ["sales@example.org", "info@example.org"],
      },
    ]);
    mocks.user.mockImplementation((_, { payload }) => ({
      data: [{ ...item, review: payload.review }],
    }));
    mocks.admin.mockImplementation((_, { payload }) => ({
      data:
        payload.op === "reserve"
          ? { cached: null }
          : payload.op === "finish"
            ? { ...run, tasks: { [key]: payload.task } }
            : run,
    }));
    const result = await POST(
      new Request("https://example.org", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ batch: crypto.randomUUID(), op: "tick", auto: true }),
      }),
    );
    expect(result.status).toBe(200);
    const body = await result.json();
    expect(mocks.visit).toHaveBeenCalledTimes(1);
    expect(mocks.user).toHaveBeenCalledTimes(strong ? 2 : 1);
    if (strong) {
      expect(body.updated.review.decision).toBe("已确认官网");
      expect(body.updated.review.emailOptions[0]).toEqual({
        email: "info@example.org",
        source: url,
      });
      expect(body.updated.review.email).toBeUndefined();
    } else expect(body.updated).toBeUndefined();
  },
);
