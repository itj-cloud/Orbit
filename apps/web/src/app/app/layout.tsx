import Link from "next/link";
import { getTenant } from "@/lib/tenant";
import { signOut } from "../(auth)/actions";
import { switchBusiness } from "./actions";
import { Logo } from "@/components/ui";
import { AppNav } from "@/components/nav";
import { FieldSyncProvider } from "@/components/field-sync";
import { OfflineHelper } from "@/components/offline-cache";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { memberships, current, fullName, email, can, userId } = await getTenant();
  const links = current
    ? [
        { href: "/app", label: "Home" },
        ...(can("jobs.update_assigned") ? [{ href: "/app/my-day", label: "My day" }] : []),
        ...(can("settings.write") ? [{ href: "/app/setup", label: "Setup" }] : []),
        ...(can("jobs.read_all") || can("jobs.read_assigned") ? [{ href: "/app/schedule", label: "Schedule" }] : []),
        ...(can("customers.read") ? [{ href: "/app/customers", label: "Customers" }] : []),
        ...(can("finance.read")
          ? [
              { href: "/app/estimates", label: "Quotes" },
              { href: "/app/invoices", label: "Invoices" },
            ]
          : []),
        { href: "/app/services", label: "Services" },
        { href: "/app/team", label: "Team" },
        ...(can("settings.write") ? [{ href: "/app/settings", label: "Settings" }] : []),
      ]
    : [];
  return (
    <div className="min-h-dvh">
      <header className="sticky top-0 z-10 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <Link href="/app" aria-label="Orbit home">
            <Logo />
          </Link>
          {memberships.length > 1 && current ? (
            <form action={switchBusiness} className="flex items-center gap-2">
              <label htmlFor="business_id" className="sr-only">
                Business
              </label>
              <select
                id="business_id"
                name="business_id"
                defaultValue={current.id}
                className="min-h-10 max-w-48 rounded-lg border border-line bg-surface px-2 text-sm"
              >
                {memberships.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                className="min-h-10 rounded-lg border border-line px-3 text-sm font-semibold hover:bg-canvas"
              >
                Switch
              </button>
            </form>
          ) : current ? (
            <span className="truncate text-sm font-medium text-muted">{current.name}</span>
          ) : null}
          <div className="ml-auto flex items-center gap-3">
            <span className="hidden text-sm text-muted sm:inline" title={email}>
              {fullName || email}
            </span>
            <form action={signOut}>
              <button type="submit" className="min-h-10 rounded-lg px-3 text-sm font-semibold hover:bg-canvas">
                Sign out
              </button>
            </form>
          </div>
        </div>
      </header>
      {links.length ? <AppNav links={links} /> : null}
      <OfflineHelper userId={userId} />
      <FieldSyncProvider userId={userId}>
        <div className="mx-auto max-w-6xl px-4 py-8">{children}</div>
      </FieldSyncProvider>
    </div>
  );
}
