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
  "collects email evidence in one website pass and auto-confirms strong matches (strong=%s)",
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
        emails: ["sales@fixture.example.org", "ops@fixture.example.org"],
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
            : payload.op === "done"
              ? { ...run, status: "done", lease: null }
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
    // strong=true 时依次调用 items + 确认官网 + 自动确认同域最优邮箱（3次）；strong=false 仅调用 items（1次）
    expect(mocks.user).toHaveBeenCalledTimes(strong ? 3 : 1);
    if (strong) {
      expect(body.updated.review.decision).toBe("已确认邮箱");
      expect(body.updated.review.email).toBe("ops@fixture.example.org");
      expect(body.updated.review.source).toBe(url);
      expect(body.updatedItems).toHaveLength(1);
    } else {
      expect(body.updated).toBeUndefined();
    }
  },
);

it("recovers idempotently when start races with an already running batch and surfaces specific errors", async () => {
  vi.stubEnv("ENABLE_OTI_SEARCH", "true");
  vi.stubEnv("OTI_OWNER_ID", "owner");
  vi.stubEnv("SERPER_API_KEY", "fixture");

  const item = {
    snapshot: {
      key: "OTI-001",
      fields: { 公司名称: "Fixture Inc" },
      raw: { Name: "Fixture Inc", City: "Test", State: "PA", Phone: "5550101234" },
    },
  };
  mocks.user.mockResolvedValue({ data: [item] });
  mocks.admin.mockImplementation((_, { payload }) => {
    if (payload.op === "start") {
      return { data: null, error: { message: "Invalid transition" } };
    }
    if (payload.op === "status") {
      return {
        data: { status: "running", requests: 0, hits: 0, ceiling: 3, price: null, tasks: {} },
        error: null,
      };
    }
    return { data: null, error: null };
  });

  const okRes = await POST(
    new Request("https://example.org", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        batch: crypto.randomUUID(),
        op: "start",
        ceiling: 3,
        price: null,
      }),
    }),
  );
  expect(okRes.status).toBe(200);
  expect((await okRes.json()).status).toBe("running");

  // 当服务端返回 Expired lease 时应透出精准原因而不是模糊提示
  mocks.admin.mockResolvedValueOnce({ data: null, error: { message: "Expired lease" } });
  const errRes = await POST(
    new Request("https://example.org", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ batch: crypto.randomUUID(), op: "status" }),
    }),
  );
  expect(errRes.status).toBe(409);
  expect((await errRes.json()).error).toContain("租约尚未释放");
});
