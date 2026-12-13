import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { canEditQuote, centsToInput } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { PageHeader } from "@/components/ui";
import { isId } from "../../../jobs/form-read";
import { loadFormChoices, loadQuote } from "../../data";
import { QuoteForm } from "../../quote-form";

export const metadata: Metadata = { title: "Change quote" };

export default async function EditQuotePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id)) notFound();
  const { supabase, current } = await requirePermission("finance.write");
  const loaded = await loadQuote(supabase, current.id, id);
  if (!loaded) notFound();
  const { quote, lines } = loaded;
  if (!canEditQuote(quote.status)) redirect(`/app/estimates/${id}`);
  const choices = await loadFormChoices(supabase, current.id, quote.customer_id);
  const awaiting = quote.status === "sent" || quote.status === "viewed";
  return (
    <div className="max-w-3xl space-y-6">
      <p className="text-sm">
        <Link href={`/app/estimates/${id}`} className="text-muted hover:underline">
          ← Quote #{quote.number}
        </Link>
      </p>
      <PageHeader title={`Change quote #${quote.number}`} />
      {awaiting ? (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
          The customer already has this quote. Saving changes takes it back to a draft, and their link stops working for
          approval until you send it again.
        </p>
      ) : null}
      <QuoteForm
        hidden={{ estimate_id: quote.id, version: String(quote.version), customer_id: quote.customer_id }}
        services={choices.services}
        taxes={choices.taxes}
        places={choices.places}
        initialLines={lines.map((l) => ({
          key: l.id,
          service_id: l.service_id,
          description: l.description,
          quantity: String(Number(l.quantity)),
          price: centsToInput(l.unit_price_cents),
          tax_rate_id: l.tax_rate_id ?? "",
          is_optional: l.is_optional,
        }))}
        initial={{
          expires_on: quote.expires_on,
          property_id: quote.property_id ?? "",
          title: quote.title ?? "",
          notes: quote.notes ?? "",
          terms: quote.terms ?? "",
          discount: quote.discount_cents ? centsToInput(quote.discount_cents) : "",
        }}
        currency={choices.currency}
        submitLabel="Save changes"
      />
    </div>
  );
}
