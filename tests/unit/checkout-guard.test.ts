// @vitest-environment node
import { expect, it, vi } from "vitest";
import { POST } from "@/app/api/stripe/checkout/route";

const { create, lookup } = vi.hoisted(() => ({
  create: vi.fn(),
  lookup: vi.fn(),
}));
vi.mock("@/lib/auth/user", () => ({
  requireAuthenticatedUser: async () => ({ ok: true, user: { id: "account" } }),
}));
vi.mock("@/lib/billing/queries", () => ({ getUserSubscription: lookup }));
vi.mock("@/lib/billing/stripe", () => ({
  getStripeClient: () => ({ checkout: { sessions: { create } } }),
  getPriceIdForPlan: () => "price",
  resolveAppOrigin: () => "https://example.org",
}));

function checkout() {
  return POST(new Request("https://example.org", { method: "POST", body: '{"plan":"pro"}' }));
}

it.each(["active", "trialing", "past_due"])(
  "blocks a second subscription when %s",
  async (status) => {
    lookup.mockResolvedValueOnce({ status, stripeSubscriptionId: "sub" });
    expect((await checkout()).status).toBe(409);
    expect(lookup).toHaveBeenCalledWith("account", true);
    expect(create).not.toHaveBeenCalled();
  },
);

it("allows a new customer and reuses the retry key", async () => {
  lookup.mockResolvedValue({ status: "active", plan: "free" });
  create.mockResolvedValue({ url: "https://example.org/pay" });
  vi.spyOn(Date, "now").mockReturnValue(10000);
  expect((await checkout()).status).toBe(200);
  expect((await checkout()).status).toBe(200);
  expect(create.mock.calls[0][1].idempotencyKey).toBeTruthy();
  expect(create.mock.calls[1][1]).toEqual(create.mock.calls[0][1]);
});
