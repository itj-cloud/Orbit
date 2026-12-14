import "server-only";
import { formatAddress } from "@orbit/core";
import type { requireBusiness } from "@/lib/tenant";
import type { QuotePlace, QuoteService, QuoteTax } from "./quote-form";

type Supabase = Awaited<ReturnType<typeof requireBusiness>>["supabase"];

export type QuoteRow = {
  id: string;
  number: number;
  title: string | null;
  status: string;
  customer_id: string;
  property_id: string | null;
  issue_date: string;
  expires_on: string;
  subtotal_cents: number;
  discount_cents: number;
  tax_cents: number;
  total_cents: number;
  approved_total_cents: number | null;
  notes: string | null;
  terms: string | null;
  sent_at: string | null;
  viewed_at: string | null;
  decided_at: string | null;
  decision_comment: string | null;
  new_quote_requested_at: string | null;
  converted_job_id: string | null;
  converted_schedule_id: string | null;
  converted_invoice_id: string | null;
  void_reason: string | null;
  followups_sent: number;
  version: number;
  created_at: string;
};

export type QuoteLineRow = {
  id: string;
  service_id: string | null;
  description: string;
  quantity: number;
  unit_price_cents: number;
  tax_rate_id: string | null;
  is_optional: boolean;
  is_selected: boolean;
  sort_order: number;
};

export const QUOTE_COLUMNS =
  "id, number, title, status, customer_id, property_id, issue_date, expires_on, subtotal_cents, discount_cents, tax_cents, total_cents, approved_total_cents, notes, terms, sent_at, viewed_at, decided_at, decision_comment, new_quote_requested_at, converted_job_id, converted_schedule_id, converted_invoice_id, void_reason, followups_sent, version, created_at";

export async function loadQuote(supabase: Supabase, businessId: string, id: string) {
  const { data: quote } = await supabase
    .from("estimates")
    .select(QUOTE_COLUMNS)
    .eq("id", id)
    .eq("business_id", businessId)
    .maybeSingle();
  if (!quote) return null;
  const { data: lines } = await supabase
    .from("estimate_line_items")
    .select(
      "id, service_id, description, quantity, unit_price_cents, tax_rate_id, is_optional, is_selected, sort_order",
    )
    .eq("estimate_id", id)
    .order("sort_order")
    .order("id");
  return { quote: quote as QuoteRow, lines: (lines ?? []) as QuoteLineRow[] };
}

/** Services, tax rates and the customer's places for the quote form. */
export async function loadFormChoices(supabase: Supabase, businessId: string, customerId: string) {
  const [{ data: svc }, { data: taxes }, { data: places }, { data: biz }] = await Promise.all([
    supabase
      .from("services")
      .select("id, name, pricing_type, price_cents, unit_label, tax_rate_id")
      .eq("business_id", businessId)
      .eq("active", true)
      .order("sort_order")
      .order("name"),
    supabase.from("tax_rates").select("id, name, rate_bps").eq("business_id", businessId).order("name"),
    supabase
      .from("properties")
      .select("id, label, line1, line2, city, region, postal_code")
      .eq("business_id", businessId)
      .eq("customer_id", customerId)
      .eq("status", "active")
      .order("created_at"),
    supabase.from("businesses").select("currency, settings").eq("id", businessId).maybeSingle(),
  ]);
  type Place = {
    id: string;
    label: string | null;
    line1: string;
    city: string;
    region: string | null;
    postal_code: string;
  };
  return {
    services: (svc ?? []) as QuoteService[],
    taxes: (taxes ?? []) as QuoteTax[],
    places: ((places ?? []) as Place[]).map((p): QuotePlace => ({
      id: p.id,
      label: p.label ? `${p.label}: ${formatAddress(p)}` : formatAddress(p),
    })),
    currency: (biz?.currency as string | undefined) ?? "USD",
    settings: biz?.settings as unknown,
  };
}

export async function loadTaxRates(supabase: Supabase, businessId: string): Promise<Map<string, QuoteTax>> {
  const { data } = await supabase.from("tax_rates").select("id, name, rate_bps").eq("business_id", businessId);
  return new Map(((data ?? []) as QuoteTax[]).map((t) => [t.id, t]));
}

export function badgeTone(status: string): "neutral" | "success" | "warning" {
  if (status === "approved" || status === "converted") return "success";
  if (status === "sent" || status === "viewed") return "warning";
  return "neutral";
}
