import type { Metadata } from "next";
import Link from "next/link";
import { requirePermission } from "@/lib/tenant";
import { PageHeader } from "@/components/ui";
import { UploadForm } from "./upload-form";

export const metadata: Metadata = { title: "Import customers" };

export default async function ImportPage() {
  await requirePermission("customers.write");
  return (
    <div className="max-w-2xl">
      <p className="mb-2 text-sm">
        <Link href="/app/customers" className="text-muted hover:underline">
          ← Customers
        </Link>
      </p>
      <PageHeader
        title="Import customers"
        description="Bring in the list you already keep. Each row becomes a customer, and a row with an address also gets that place."
      />
      <UploadForm />
    </div>
  );
}
