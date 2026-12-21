import "server-only";

import { isPublicEnvConfigured } from "@/lib/env";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import type { Database, SubscriptionPlan, SubscriptionStatus } from "@/types/database";

import { resolveEffectivePlan } from "./plans";

type SubscriptionRow = Database["public"]["Tables"]["subscriptions"]["Row"];
type InvoiceRow = Omit<Database["public"]["Tables"]["billing_invoices"]["Row"], "user_id">;

export type AccountSubscription = {
  plan: SubscriptionPlan;
  effectivePlan: SubscriptionPlan;
  status: SubscriptionStatus;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
};

export type BillingInvoice = {
  id: string;
  stripeInvoiceId: string;
  amountPaidCents: number;
  currency: string;
  status: string;
  hostedInvoiceUrl: string | null;
  invoicePdf: string | null;
  createdAt: string;
};

const DEFAULT_SUBSCRIPTION: AccountSubscription = {
  plan: "free",
  effectivePlan: "free",
  status: "active",
  stripeCustomerId: null,
  stripeSubscriptionId: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
};

function toAccountSubscription(row: SubscriptionRow): AccountSubscription {
  return {
    plan: row.plan,
    effectivePlan: resolveEffectivePlan(row.plan, row.status),
    status: row.status,
    stripeCustomerId: row.stripe_customer_id,
    stripeSubscriptionId: row.stripe_subscription_id,
    currentPeriodEnd: row.current_period_end,
    cancelAtPeriodEnd: row.cancel_at_period_end,
  };
}

function toBillingInvoice(row: InvoiceRow): BillingInvoice {
  return {
    id: row.id,
    stripeInvoiceId: row.stripe_invoice_id,
    amountPaidCents: row.amount_paid_cents,
    currency: row.currency,
    status: row.status,
    hostedInvoiceUrl: row.hosted_invoice_url,
    invoicePdf: row.invoice_pdf,
    createdAt: row.created_at,
  };
}

/**
 * 读取当前用户的订阅状态。
 * 若尚未推送 V1.5 迁移或无订阅行，则安全回落为 `free` 套餐，绝不阻断现有业务。
 */
export async function getUserSubscription(
  userId: string,
  strict = false,
): Promise<AccountSubscription> {
  if (!isPublicEnvConfigured()) {
    if (strict) throw new Error("Billing storage unavailable");
    return DEFAULT_SUBSCRIPTION;
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("subscriptions")
      .select(
        "user_id, plan, status, stripe_customer_id, stripe_subscription_id, current_period_end, cancel_at_period_end, created_at, updated_at",
      )
      .eq("user_id", userId)
      .maybeSingle();

    if (strict && error) throw error;
    if (error || !data) {
      return DEFAULT_SUBSCRIPTION;
    }

    return toAccountSubscription(data as SubscriptionRow);
  } catch (error) {
    if (strict) throw error;
    return DEFAULT_SUBSCRIPTION;
  }
}

/** 读取当前用户的历史发票记录（按时间倒序）。 */
export async function listBillingInvoices(userId: string): Promise<BillingInvoice[]> {
  if (!isPublicEnvConfigured()) {
    return [];
  }

  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from("billing_invoices")
      .select(
        "id, stripe_invoice_id, amount_paid_cents, currency, status, hosted_invoice_url, invoice_pdf, period_start, period_end, created_at",
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(20);

    if (error || !data) {
      return [];
    }

    return (data as InvoiceRow[]).map(toBillingInvoice);
  } catch {
    return [];
  }
}
