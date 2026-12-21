import { NextResponse } from "next/server";
import { z } from "zod";

import { logAuthFailure } from "@/lib/auth/errors";
import { requireAuthenticatedUser } from "@/lib/auth/user";
import { getUserSubscription } from "@/lib/billing/queries";
import { getPriceIdForPlan, getStripeClient, resolveAppOrigin } from "@/lib/billing/stripe";

const checkoutBodySchema = z.object({
  plan: z.enum(["pro", "agency"]),
});

/**
 * 创建 Stripe Checkout 订阅会话（POST /api/stripe/checkout）。
 * 仅允许已登录的 Workspace Owner 发起，并在 `metadata` 中绑定服务端验证后的 `userId`。
 */
export async function POST(request: Request) {
  const auth = await requireAuthenticatedUser("manage_billing");

  if (!auth.ok) {
    logAuthFailure(auth.failure);
    return NextResponse.json({ error: auth.failure.message }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request payload." }, { status: 400 });
  }

  const parsed = checkoutBodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Choose a valid paid plan (Pro or Agency)." },
      { status: 400 },
    );
  }

  const stripe = getStripeClient();
  const priceId = getPriceIdForPlan(parsed.data.plan);

  if (!stripe || !priceId) {
    return NextResponse.json(
      {
        error:
          "Stripe Test Mode is not configured yet. Add STRIPE_SECRET_KEY and STRIPE_PRICE_PRO_MONTHLY / STRIPE_PRICE_AGENCY_MONTHLY to .env.local.",
      },
      { status: 503 },
    );
  }

  try {
    const subscription = await getUserSubscription(auth.user.id, true);
    if (
      subscription.status !== "canceled" &&
      (subscription.stripeSubscriptionId || subscription.plan !== "free")
    ) {
      return NextResponse.json(
        { error: "Manage your existing subscription in the billing portal." },
        { status: 409 },
      );
    }
    const origin = resolveAppOrigin(request.headers.get("origin"));

    const session = await stripe.checkout.sessions.create(
      {
        mode: "subscription",
        line_items: [{ price: priceId, quantity: 1 }],
        client_reference_id: auth.user.id,
        ...(subscription.stripeCustomerId
          ? { customer: subscription.stripeCustomerId }
          : auth.user.email
            ? { customer_email: auth.user.email }
            : {}),
        metadata: {
          userId: auth.user.id,
          plan: parsed.data.plan,
        },
        subscription_data: {
          metadata: {
            userId: auth.user.id,
            plan: parsed.data.plan,
          },
        },
        success_url: `${origin}/billing?checkout=success`,
        cancel_url: `${origin}/billing?checkout=canceled`,
        allow_promotion_codes: true,
      },
      {
        idempotencyKey: `checkout:${auth.user.id}:${subscription.stripeSubscriptionId ?? "new"}:${Math.floor(Date.now() / 3600000)}`,
      },
    );

    if (!session.url) {
      return NextResponse.json({ error: "Unable to create checkout session." }, { status: 502 });
    }

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error(
      "[clientflow:billing] checkout failed",
      error instanceof Error ? error.name : error,
    );
    return NextResponse.json(
      { error: "Unable to start Stripe Checkout right now. Please try again." },
      { status: 502 },
    );
  }
}
