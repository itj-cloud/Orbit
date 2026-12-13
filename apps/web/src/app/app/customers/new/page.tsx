import type { Metadata } from "next";
import { requirePermission } from "@/lib/tenant";
import { PageHeader } from "@/components/ui";
import { entryCodesEnabled } from "@/lib/entry-code.server";
import { CustomerForm } from "../customer-form";

export const metadata: Metadata = { title: "Add a customer" };

export default async function NewCustomerPage() {
  await requirePermission("customers.write");
  return (
    <div className="max-w-2xl">
      <PageHeader title="Add a customer" />
      <CustomerForm mode="create" initial={{}} entryCodes={entryCodesEnabled() ? "new" : "off"} />
    </div>
  );
}
