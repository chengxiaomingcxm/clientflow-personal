import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { constructEventMock, createAdminClientMock } = vi.hoisted(() => ({
  constructEventMock: vi.fn(),
  createAdminClientMock: vi.fn(),
}));

vi.mock("@/lib/billing/stripe", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/billing/stripe")>();
  return {
    ...actual,
    getStripeClient: () => ({
      subscriptions: {
        retrieve: async () => ({ created: 100, status: "active", cancel_at_period_end: false }),
      },
      webhooks: {
        constructEvent: constructEventMock,
      },
    }),
  };
});

vi.mock("@/lib/supabase/admin", () => ({
  createServiceRoleSupabaseClient: createAdminClientMock,
}));

import { POST } from "@/app/api/stripe/webhook/route";

function createLedgerMock({
  existingEventId = null,
  lookupError = null,
  insertError = null,
}: {
  existingEventId?: string | null;
  lookupError?: { code: string } | null;
  insertError?: { code: string } | null;
} = {}) {
  const maybeSingle = vi.fn().mockResolvedValue({
    data: existingEventId ? { event_id: existingEventId } : null,
    error: lookupError,
  });
  const eq = vi.fn().mockReturnValue({ maybeSingle });
  const select = vi.fn().mockReturnValue({ eq });
  const insert = vi.fn().mockResolvedValue({ error: insertError });
  return { select, insert };
}

describe("POST /api/stripe/webhook", () => {
  beforeEach(() => {
    vi.stubEnv("STRIPE_SECRET_KEY", "sk_test_mock");
    vi.stubEnv("STRIPE_WEBHOOK_SECRET", "whsec_mock");
    constructEventMock.mockReset();
    createAdminClientMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("rejects requests without stripe-signature header with 400", async () => {
    createAdminClientMock.mockReturnValue({ from: vi.fn() });

    const req = new Request("http://localhost:3000/api/stripe/webhook", {
      method: "POST",
      body: "{}",
    });
    const res = await POST(req);

    expect(res.status).toBe(400);
  });

  it("rejects invalid signatures with 400", async () => {
    createAdminClientMock.mockReturnValue({ from: vi.fn() });
    constructEventMock.mockImplementation(() => {
      throw new Error("bad signature");
    });

    const req = new Request("http://localhost:3000/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": "t=1,v1=bad" },
      body: "{}",
    });
    const res = await POST(req);

    expect(res.status).toBe(400);
  });

  it("returns 200 duplicate=true without re-running writes when event_id was already processed", async () => {
    const ledger = createLedgerMock({ existingEventId: "evt_duplicate_1" });
    const subscriptionsUpsert = vi.fn();
    createAdminClientMock.mockReturnValue({
      from: (table: string) =>
        table === "stripe_webhook_events" ? ledger : { upsert: subscriptionsUpsert },
    });
    constructEventMock.mockReturnValue({
      id: "evt_duplicate_1",
      type: "checkout.session.completed",
      data: { object: {} },
    });

    const req = new Request("http://localhost:3000/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": "t=1,v1=valid" },
      body: "{}",
    });
    const res = await POST(req);
    const json = (await res.json()) as { received: boolean; duplicate?: boolean };

    expect(res.status).toBe(200);
    expect(json).toEqual({ received: true, duplicate: true });
    expect(subscriptionsUpsert).not.toHaveBeenCalled();
    expect(ledger.insert).not.toHaveBeenCalled();
  });

  it("upserts subscription on checkout.session.completed and only then records the event", async () => {
    const callOrder: string[] = [];
    const ledger = createLedgerMock();
    ledger.insert.mockImplementation(async () => {
      callOrder.push("ledger.insert");
      return { error: null };
    });
    const upsertMock = vi.fn().mockImplementation(async () => {
      callOrder.push("subscriptions.upsert");
      return { error: null };
    });

    createAdminClientMock.mockReturnValue({
      from: (table: string) =>
        table === "stripe_webhook_events" ? ledger : { upsert: upsertMock },
    });

    constructEventMock.mockReturnValue({
      id: "evt_checkout_1",
      created: 120,
      type: "checkout.session.completed",
      data: {
        object: {
          client_reference_id: "11111111-1111-4111-8111-111111111111",
          metadata: { userId: "11111111-1111-4111-8111-111111111111", plan: "pro" },
          customer: "cus_test_123",
          subscription: "sub_test_456",
        },
      },
    });

    const req = new Request("http://localhost:3000/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": "t=1,v1=valid" },
      body: "{}",
    });
    const res = await POST(req);

    expect(res.status).toBe(200);
    expect(callOrder).toEqual(["subscriptions.upsert", "ledger.insert"]);
    expect(upsertMock).toHaveBeenCalledWith({
      user_id: "11111111-1111-4111-8111-111111111111",
      plan: "pro",
      status: "active",
      stripe_customer_id: "cus_test_123",
      stripe_subscription_id: "sub_test_456",
      cancel_at_period_end: false,
      stripe_sub_created: 100,
      stripe_event_created: 120,
      stripe_event_rank: 1,
    });
  });

  it("returns 500 without marking the event processed when a transient DB error occurs so Stripe can retry", async () => {
    const ledger = createLedgerMock();
    const upsertMock = vi.fn().mockResolvedValue({ error: { code: "08006" } });

    createAdminClientMock.mockReturnValue({
      from: (table: string) =>
        table === "stripe_webhook_events" ? ledger : { upsert: upsertMock },
    });

    constructEventMock.mockReturnValue({
      id: "evt_transient_fail_1",
      type: "checkout.session.completed",
      data: {
        object: {
          client_reference_id: "11111111-1111-4111-8111-111111111111",
          metadata: { userId: "11111111-1111-4111-8111-111111111111", plan: "pro" },
          customer: "cus_test_123",
          subscription: "sub_test_456",
        },
      },
    });

    const req = new Request("http://localhost:3000/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": "t=1,v1=valid" },
      body: "{}",
    });
    const res = await POST(req);

    expect(res.status).toBe(500);
    expect(ledger.insert).not.toHaveBeenCalled();
  });

  it("returns 503 without marking processed when invoice.paid arrives out of order before subscription sync", async () => {
    const ledger = createLedgerMock();
    const invoiceUpsert = vi.fn();

    createAdminClientMock.mockReturnValue({
      from: (table: string) => {
        if (table === "stripe_webhook_events") return ledger;
        if (table === "subscriptions") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
              }),
            }),
          };
        }
        return { upsert: invoiceUpsert };
      },
    });

    constructEventMock.mockReturnValue({
      id: "evt_invoice_early_1",
      type: "invoice.paid",
      data: {
        object: {
          id: "in_early_1",
          customer: "cus_not_synced_yet",
          amount_paid: 2900,
          currency: "usd",
          status: "paid",
        },
      },
    });

    const req = new Request("http://localhost:3000/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": "t=1,v1=valid" },
      body: "{}",
    });
    const res = await POST(req);

    expect(res.status).toBe(503);
    expect(invoiceUpsert).not.toHaveBeenCalled();
    expect(ledger.insert).not.toHaveBeenCalled();
  });

  it("returns 503 without marking processed when subscription update by customerId arrives out of order", async () => {
    const ledger = createLedgerMock();

    createAdminClientMock.mockReturnValue({
      from: (table: string) => {
        if (table === "stripe_webhook_events") return ledger;
        return {
          update: () => ({
            eq: () => ({
              select: vi.fn().mockResolvedValue({ data: [], error: null }),
            }),
          }),
        };
      },
    });

    constructEventMock.mockReturnValue({
      id: "evt_sub_early_1",
      type: "customer.subscription.updated",
      data: {
        object: {
          id: "sub_early_1",
          customer: "cus_not_synced_yet",
          status: "active",
          cancel_at_period_end: false,
          metadata: {},
          items: { data: [{ price: { id: "price_pro" }, current_period_end: 1800000000 }] },
        },
      },
    });

    const req = new Request("http://localhost:3000/api/stripe/webhook", {
      method: "POST",
      headers: { "stripe-signature": "t=1,v1=valid" },
      body: "{}",
    });
    const res = await POST(req);

    expect(res.status).toBe(503);
    expect(ledger.insert).not.toHaveBeenCalled();
  });
});
