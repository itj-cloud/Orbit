import type { Metadata } from "next";
import Link from "next/link";
import { formatPhoneUS, hiddenSteps, invoiceSettings, quoteSettings } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Card, PageHeader } from "@/components/ui";
import { DetailsForm, LabelsForm } from "./forms";
import { QuoteSettingsForm } from "../estimates/settings-form";
import { InvoiceSettingsForm } from "../invoices/settings-form";

export const metadata: Metadata = { title: "Settings" };

export default async function SettingsPage() {
  const { supabase, current, can } = await requirePermission("settings.write");
  const { data: b } = await supabase
    .from("businesses")
    .select(
      "name, email, phone_e164, website, address_line1, address_line2, city, region, postal_code, status_labels, settings",
    )
    .eq("id", current.id)
    .single();
  if (!b) throw new Error("Business not found");

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader title="Settings" description={current.name}>
        <div className="flex gap-2 text-sm font-semibold">
          <Link href="/app/settings/hours" className="rounded-lg border border-line px-3 py-2 hover:bg-canvas">
            Hours
          </Link>
          <Link href="/app/settings/areas" className="rounded-lg border border-line px-3 py-2 hover:bg-canvas">
            Service areas
          </Link>
          {can("stripe.manage") ? (
            <Link href="/app/settings/payments" className="rounded-lg border border-line px-3 py-2 hover:bg-canvas">
              Card payments
            </Link>
          ) : null}
        </div>
      </PageHeader>
      <Card>
        <h2 className="mb-1 text-xl font-semibold">Business details</h2>
        <p className="mb-5 text-sm text-muted">Shown to your customers on quotes, invoices and messages.</p>
        <DetailsForm
          initial={{
            name: b.name ?? "",
            email: b.email ?? "",
            phone: formatPhoneUS(b.phone_e164),
            website: b.website ?? "",
            address_line1: b.address_line1 ?? "",
            address_line2: b.address_line2 ?? "",
            city: b.city ?? "",
            region: b.region ?? "",
            postal_code: b.postal_code ?? "",
          }}
        />
      </Card>
      <Card>
        <h2 className="mb-1 text-xl font-semibold">Job status names</h2>
        <p className="mb-5 text-sm text-muted">
          Rename the steps a job moves through, to match how your business talks, or skip the ones you don&apos;t use.
        </p>
        <LabelsForm labels={(b.status_labels ?? {}) as Record<string, string>} hidden={hiddenSteps(b.settings)} />
      </Card>
      <Card>
        <h2 className="mb-1 text-xl font-semibold">Quotes</h2>
        <p className="mb-5 text-sm text-muted">How long a quote lasts, and when customers get a reminder.</p>
        <QuoteSettingsForm settings={quoteSettings(b.settings)} />
      </Card>
      <Card>
        <h2 className="mb-1 text-xl font-semibold">Invoices</h2>
        <p className="mb-5 text-sm text-muted">When invoices are due, and when customers get a reminder to pay.</p>
        <InvoiceSettingsForm settings={invoiceSettings(b.settings)} />
      </Card>
    </div>
  );
}
