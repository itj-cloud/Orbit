import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { canEditInvoice, centsToInput } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { PageHeader } from "@/components/ui";
import { isId } from "../../../jobs/form-read";
import { loadFormChoices } from "../../../estimates/data";
import { QuoteForm } from "../../../estimates/quote-form";
import { loadInvoice } from "../../data";

export const metadata: Metadata = { title: "Change invoice" };

export default async function EditInvoicePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isId(id)) notFound();
  const { supabase, current } = await requirePermission("finance.write");
  const loaded = await loadInvoice(supabase, current.id, id);
  if (!loaded) notFound();
  const { invoice, lines } = loaded;
  if (!canEditInvoice(invoice.status)) redirect(`/app/invoices/${id}`);
  const choices = await loadFormChoices(supabase, current.id, invoice.customer_id);
  return (
    <div className="max-w-3xl space-y-6">
      <p className="text-sm">
        <Link href={`/app/invoices/${id}`} className="text-muted hover:underline">
          ← Invoice #{invoice.number}
        </Link>
      </p>
      <PageHeader title={`Change invoice #${invoice.number}`} />
      <QuoteForm
        mode="invoice"
        hidden={{ invoice_id: invoice.id, version: String(invoice.version), customer_id: invoice.customer_id }}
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
          is_optional: false,
          job_id: l.job_id,
        }))}
        initial={{
          due_date: invoice.due_date,
          property_id: invoice.property_id ?? "",
          title: invoice.title ?? "",
          notes: invoice.notes ?? "",
          terms: invoice.terms ?? "",
          discount: invoice.discount_cents ? centsToInput(invoice.discount_cents) : "",
        }}
        currency={choices.currency}
        submitLabel="Save changes"
      />
    </div>
  );
}
