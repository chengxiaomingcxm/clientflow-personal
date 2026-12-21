import { NextResponse } from "next/server";
import type Stripe from "stripe";

import { getStripeClient, getStripeConfig, resolvePlanFromPriceId } from "@/lib/billing/stripe";
import { createServiceRoleSupabaseClient } from "@/lib/supabase/admin";
import type { SubscriptionPlan, SubscriptionStatus } from "@/types/database";

function mapStripeSubscriptionStatus(status: Stripe.Subscription.Status): SubscriptionStatus {
  if (status === "trialing") return "trialing";
  if (status === "past_due" || status === "unpaid" || status === "incomplete") return "past_due";
  if (status === "canceled" || status === "incomplete_expired" || status === "paused") {
    return "canceled";
  }
  return "active";
}

function readPlanMetadata(value: string | undefined): SubscriptionPlan | null {
  if (value === "free" || value === "pro" || value === "agency") {
    return value;
  }
  return null;
}

/**
 * Stripe Webhook 处理器（POST /api/stripe/webhook）。
 *
 * 安全与可靠性保障：
 *  1. 使用原始请求体 + `stripe-signature` 强验签，拒绝任何未签名或伪造请求；
 *  2. 先查询 `public.stripe_webhook_events(event_id)` 跳过已处理事件，待业务写入全部成功后才登记完成，
 *     避免「已标记处理但业务未落库」的静默丢单；
 *  3. 严格校验每一次数据库读写返回的 `error`，数据库暂时失败时返回 500 交由 Stripe 安全重试；
 *  4. 针对乱序事件（如 `invoice.paid` 或无 `userId` 的订阅更新早于 `checkout.session.completed` 到达），
 *     不登记完成并返回 503，等待 Stripe 退避重试后自动补齐。
 */
export async function POST(request: Request) {
  const stripe = getStripeClient();
  const config = getStripeConfig();
  const admin = createServiceRoleSupabaseClient();

  if (!stripe || !config?.webhookSecret || !admin) {
    return NextResponse.json(
      { error: "Stripe webhook handler is not configured for this environment." },
      { status: 503 },
    );
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return NextResponse.json({ error: "Missing stripe-signature header." }, { status: 400 });
  }

  const rawBody = await request.text();

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, signature, config.webhookSecret);
  } catch {
    return NextResponse.json({ error: "Invalid Stripe webhook signature." }, { status: 400 });
  }

  // 1. 先检查是否已处理过该事件（不提前写入，确保失败或乱序可被 Stripe 重试）
  const { data: existingEvent, error: lookupError } = await admin
    .from("stripe_webhook_events")
    .select("event_id")
    .eq("event_id", event.id)
    .maybeSingle();

  if (lookupError) {
    console.error("[clientflow:stripe-webhook] ledger lookup failed", lookupError.code);
    return NextResponse.json({ error: "Webhook ledger lookup error." }, { status: 500 });
  }

  if (existingEvent?.event_id) {
    return NextResponse.json({ received: true, duplicate: true });
  }

  // 2. 执行幂等业务写入，并检查每一次数据库操作结果
  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const userId = session.metadata?.userId ?? session.client_reference_id;
        const plan = readPlanMetadata(session.metadata?.plan) ?? "pro";
        const customerId =
          typeof session.customer === "string" ? session.customer : (session.customer?.id ?? null);
        const subscriptionId =
          typeof session.subscription === "string"
            ? session.subscription
            : (session.subscription?.id ?? null);

        if (userId && subscriptionId) {
          const current = await stripe.subscriptions.retrieve(subscriptionId);
          const { error: upsertError } = await admin.from("subscriptions").upsert({
            user_id: userId,
            plan: current.status === "canceled" ? "free" : plan,
            status: mapStripeSubscriptionStatus(current.status),
            stripe_sub_created: current.created,
            stripe_event_created: event.created,
            stripe_event_rank: 1,
            stripe_customer_id: customerId,
            stripe_subscription_id: subscriptionId,
            cancel_at_period_end: current.cancel_at_period_end,
          });

          if (upsertError) {
            console.error("[clientflow:stripe-webhook] checkout upsert failed", upsertError.code);
            return NextResponse.json({ error: "Subscription sync failed." }, { status: 500 });
          }
        }
        break;
      }

      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        const sub = event.data.object as Stripe.Subscription;
        const customerId =
          typeof sub.customer === "string" ? sub.customer : (sub.customer?.id ?? null);
        const firstPriceId = sub.items.data[0]?.price?.id;
        const resolvedPlan =
          event.type === "customer.subscription.deleted"
            ? "free"
            : (readPlanMetadata(sub.metadata?.plan) ?? resolvePlanFromPriceId(firstPriceId));
        const mappedStatus =
          event.type === "customer.subscription.deleted"
            ? "canceled"
            : mapStripeSubscriptionStatus(sub.status);

        const currentPeriodEndUnix = sub.items.data[0]?.current_period_end;
        const currentPeriodEnd = currentPeriodEndUnix
          ? new Date(currentPeriodEndUnix * 1000).toISOString()
          : null;

        const userIdFromMeta = sub.metadata?.userId;

        if (userIdFromMeta) {
          const { error: upsertError } = await admin.from("subscriptions").upsert({
            user_id: userIdFromMeta,
            plan: resolvedPlan,
            status: mappedStatus,
            stripe_customer_id: customerId,
            stripe_subscription_id: sub.id,
            stripe_sub_created: sub.created,
            stripe_event_created: event.created,
            stripe_event_rank: event.type === "customer.subscription.deleted" ? 3 : 2,
            current_period_end: currentPeriodEnd,
            cancel_at_period_end: sub.cancel_at_period_end,
          });

          if (upsertError) {
            console.error(
              "[clientflow:stripe-webhook] subscription upsert failed",
              upsertError.code,
            );
            return NextResponse.json({ error: "Subscription update failed." }, { status: 500 });
          }
        } else if (customerId) {
          const { data: updatedRows, error: updateError } = await admin
            .from("subscriptions")
            .update({
              plan: resolvedPlan,
              status: mappedStatus,
              stripe_subscription_id: sub.id,
              stripe_sub_created: sub.created,
              stripe_event_created: event.created,
              stripe_event_rank: event.type === "customer.subscription.deleted" ? 3 : 2,
              current_period_end: currentPeriodEnd,
              cancel_at_period_end: sub.cancel_at_period_end,
            })
            .eq("stripe_customer_id", customerId)
            .select("user_id");

          if (updateError) {
            console.error(
              "[clientflow:stripe-webhook] subscription update failed",
              updateError.code,
            );
            return NextResponse.json({ error: "Subscription update failed." }, { status: 500 });
          }

          // 乱序保护：checkout.session.completed 尚未落库时返回 503，等待 Stripe 自动重试
          if (!updatedRows || updatedRows.length === 0) {
            return NextResponse.json(
              { error: "Subscription record not yet provisioned; retry later." },
              { status: 503 },
            );
          }
        }
        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId =
          typeof invoice.customer === "string" ? invoice.customer : (invoice.customer?.id ?? null);

        if (customerId && invoice.id) {
          const { data: subRow, error: subLookupError } = await admin
            .from("subscriptions")
            .select("user_id")
            .eq("stripe_customer_id", customerId)
            .maybeSingle();

          if (subLookupError) {
            console.error(
              "[clientflow:stripe-webhook] invoice subscription lookup failed",
              subLookupError.code,
            );
            return NextResponse.json({ error: "Subscription lookup failed." }, { status: 500 });
          }

          // 乱序保护：invoice.paid 先于 checkout.session.completed 到达，不标记已处理并触发重试
          if (!subRow?.user_id) {
            return NextResponse.json(
              { error: "Customer subscription not yet synced; retry later." },
              { status: 503 },
            );
          }

          const { error: invoiceError } = await admin.from("billing_invoices").upsert(
            {
              user_id: subRow.user_id,
              stripe_invoice_id: invoice.id,
              amount_paid_cents: invoice.amount_paid ?? 0,
              currency: (invoice.currency ?? "usd").toLowerCase().slice(0, 3),
              status: invoice.status ?? "paid",
              hosted_invoice_url: invoice.hosted_invoice_url ?? null,
              invoice_pdf: invoice.invoice_pdf ?? null,
              period_start: invoice.period_start
                ? new Date(invoice.period_start * 1000).toISOString()
                : null,
              period_end: invoice.period_end
                ? new Date(invoice.period_end * 1000).toISOString()
                : null,
            },
            { onConflict: "stripe_invoice_id" },
          );

          if (invoiceError) {
            console.error("[clientflow:stripe-webhook] invoice upsert failed", invoiceError.code);
            return NextResponse.json({ error: "Invoice sync failed." }, { status: 500 });
          }
        }
        break;
      }

      default:
        break;
    }

    // 3. 业务数据全部确认落库后，再登记幂等事件记录
    const { error: ledgerError } = await admin.from("stripe_webhook_events").insert({
      event_id: event.id,
      event_type: event.type,
    });

    if (ledgerError) {
      if (ledgerError.code === "23505") {
        return NextResponse.json({ received: true, duplicate: true });
      }
      console.error("[clientflow:stripe-webhook] ledger insert failed", ledgerError.code);
      return NextResponse.json({ error: "Webhook ledger error." }, { status: 500 });
    }

    return NextResponse.json({ received: true });
  } catch (error) {
    console.error(
      "[clientflow:stripe-webhook] handler failed",
      error instanceof Error ? error.name : error,
    );
    return NextResponse.json({ error: "Webhook processing failed." }, { status: 500 });
  }
}
