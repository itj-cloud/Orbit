import type { Metadata } from "next";
import Link from "next/link";
import { requireBusiness } from "@/lib/tenant";
import { Card } from "@/components/ui";

export const metadata: Metadata = { title: "Home" };

export default async function AppHome() {
  const { current, fullName } = await requireBusiness();
  const firstName = fullName.split(" ")[0];
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold">{firstName ? `Welcome, ${firstName}` : "Welcome"}</h1>
        <p className="text-muted">
          {current.name} · you are the {current.role_name.toLowerCase()}
        </p>
      </div>
      <Card>
        <h2 className="mb-2 text-xl font-semibold">Your business is set up</h2>
        <p className="text-muted">
          Next you&apos;ll add your hours, services and team. Customers, scheduling and invoices follow.
        </p>
      </Card>
      <p className="text-sm text-muted">
        Run more than one business?{" "}
        <Link href="/app/new-business" className="font-semibold text-accent underline-offset-2 hover:underline">
          Add another
        </Link>
      </p>
    </div>
  );
}
