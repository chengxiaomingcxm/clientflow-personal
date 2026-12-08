import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";

import { getCurrentUser } from "@/lib/auth/user";
import { checkResourceLimit } from "@/lib/billing/plans";
import { getUserSubscription } from "@/lib/billing/queries";
import { createClient, listClients } from "@/lib/clients/queries";
import { isOutreachEnabledServer } from "@/lib/outreach/feature";
import { getOutreachLeadById, updateOutreachLead } from "@/lib/outreach/queries";
import { clientSchema } from "@/lib/validation/clients";

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(_request: Request, context: { params: Promise<{ leadId: string }> }) {
  if (!isOutreachEnabledServer()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const current = await getCurrentUser();
  if (current.status !== "authenticated") {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const { leadId } = await context.params;
  if (!UUID_REGEX.test(leadId)) {
    return NextResponse.json({ error: "Invalid lead id" }, { status: 400 });
  }

  const lead = await getOutreachLeadById(current.user.id, leadId);
  if (!lead) {
    return NextResponse.json({ error: "Lead not found" }, { status: 404 });
  }

  if (lead.convertedClientId) {
    return NextResponse.json({
      ok: true,
      clientId: lead.convertedClientId,
      lead,
    });
  }

  const [subscription, clientsResult] = await Promise.all([
    getUserSubscription(current.user.id),
    listClients(current.user.id),
  ]);

  if (!clientsResult.ok) {
    return NextResponse.json({ error: clientsResult.failure.message }, { status: 500 });
  }

  const limitCheck = checkResourceLimit(
    subscription.effectivePlan,
    "clients",
    clientsResult.clients.length,
  );
  if (!limitCheck.allowed) {
    return NextResponse.json({ error: limitCheck.message }, { status: 403 });
  }

  const rawEmail = lead.contactEmail?.trim() ?? "";
  const safeNotes = [
    `Website: ${lead.websiteUrl}`,
    lead.location ? `Location: ${lead.location}` : null,
    lead.fitSummary ? `Outreach Fit (${lead.fitScore ?? "-"}/100): ${lead.fitSummary}` : null,
    lead.notes ? `Notes: ${lead.notes}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  const parsedClient = clientSchema.safeParse({
    name: (lead.contactName?.trim() || lead.companyName).slice(0, 120),
    company: lead.companyName.slice(0, 120),
    email: rawEmail,
    phone: "",
    notes: safeNotes.slice(0, 1900),
  });

  const clientInput = parsedClient.success
    ? parsedClient.data
    : {
        name: lead.companyName.slice(0, 120),
        company: lead.companyName.slice(0, 120),
        email: "",
        phone: "",
        notes: safeNotes.slice(0, 1900),
      };

  const created = await createClient(current.user.id, clientInput);
  if (!created.ok) {
    return NextResponse.json({ error: created.failure.message }, { status: 500 });
  }

  const updated = await updateOutreachLead(current.user.id, lead.id, {
    converted_client_id: created.client.id,
    status: "converted",
  });

  revalidatePath("/clients");
  revalidatePath("/dashboard");

  return NextResponse.json({
    ok: true,
    clientId: created.client.id,
    lead: updated.ok ? updated.lead : lead,
  });
}
