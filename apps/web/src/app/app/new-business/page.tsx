import type { Metadata } from "next";
import { getTenant } from "@/lib/tenant";
import { NewBusinessForm } from "./form";

export const metadata: Metadata = { title: "Set up your business" };

export default async function NewBusinessPage() {
  const { supabase, memberships } = await getTenant();
  const { data: industries } = await supabase.from("industries").select("key,name").order("sort_order");
  return (
    <div className="mx-auto max-w-lg">
      <NewBusinessForm industries={industries ?? []} first={memberships.length === 0} />
    </div>
  );
}
