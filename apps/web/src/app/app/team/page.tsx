import type { Metadata } from "next";
import Link from "next/link";
import { requireBusiness } from "@/lib/tenant";
import { Badge, Card, PageHeader } from "@/components/ui";
import { revokeInvite, setActive } from "./actions";
import { InviteForm } from "./invite-form";

export const metadata: Metadata = { title: "Team" };

type Member = {
  membership_id: string;
  user_id: string;
  full_name: string;
  email: string;
  role_key: string;
  role_name: string;
  is_field_staff: boolean;
  status: string;
};

const date = (iso: string) => new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });

export default async function TeamPage() {
  const { supabase, current, can, userId } = await requireBusiness();
  const manage = can("staff.manage");
  const isOwner = can("business.billing");
  const { data: members } = await supabase.rpc("team_members", { p_business_id: current.id });
  const team = (members ?? []) as Member[];

  let roles: { key: string; name: string }[] = [];
  let invites: { id: string; email: string; expires_at: string; role_id: string }[] = [];
  let roleNames: Record<string, string> = {};
  if (manage) {
    const [r, i] = await Promise.all([
      supabase.from("roles").select("id, key, name").eq("business_id", current.id),
      supabase
        .from("staff_invitations")
        .select("id, email, expires_at, role_id")
        .eq("business_id", current.id)
        .is("accepted_at", null)
        .is("revoked_at", null)
        .gt("expires_at", new Date().toISOString())
        .order("created_at", { ascending: false }),
    ]);
    const order = ["technician", "field_employee", "office_manager", "admin"];
    roles = (r.data ?? [])
      .filter((x) => order.includes(x.key) && (x.key !== "admin" || isOwner))
      .sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    roleNames = Object.fromEntries((r.data ?? []).map((x) => [x.id, x.name]));
    invites = i.data ?? [];
  }

  const active = team.filter((m) => m.status === "active");
  const former = team.filter((m) => m.status !== "active");

  return (
    <div className="max-w-3xl space-y-6">
      <PageHeader
        title="Team"
        description={`${active.length} ${active.length === 1 ? "person" : "people"} at ${current.name}`}
      />

      {manage ? (
        <Card>
          <h2 className="mb-1 text-xl font-semibold">Invite someone</h2>
          <p className="mb-5 text-sm text-muted">
            You&apos;ll get a link to send them. It works for 7 days, and only for the email you enter.
          </p>
          <InviteForm roles={roles} />
        </Card>
      ) : null}

      <section aria-labelledby="active-h">
        <h2 id="active-h" className="mb-3 text-lg font-semibold">
          People
        </h2>
        <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
          {active.map((m) => (
            <MemberRow
              key={m.membership_id}
              m={m}
              canChange={
                manage && m.user_id !== userId && m.role_key !== "owner" && (m.role_key !== "admin" || isOwner)
              }
              you={m.user_id === userId}
              canSeeAvailability={manage || m.user_id === userId}
            />
          ))}
        </ul>
      </section>

      {manage && invites.length ? (
        <section aria-labelledby="inv-h">
          <h2 id="inv-h" className="mb-3 text-lg font-semibold">
            Waiting to join
          </h2>
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {invites.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 p-4">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium">{i.email}</p>
                  <p className="text-sm text-muted">
                    {roleNames[i.role_id]} · link works until {date(i.expires_at)}
                  </p>
                </div>
                <form action={revokeInvite}>
                  <input type="hidden" name="id" value={i.id} />
                  <button
                    type="submit"
                    className="min-h-11 rounded-lg px-3 text-sm font-semibold text-danger hover:bg-danger/5"
                  >
                    Cancel invitation
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {manage && former.length ? (
        <section aria-labelledby="former-h">
          <h2 id="former-h" className="mb-3 text-lg font-semibold">
            No longer active
          </h2>
          <p className="mb-3 text-sm text-muted">
            They can&apos;t sign in to this business. Their past work stays on record.
          </p>
          <ul className="divide-y divide-line rounded-2xl border border-line bg-surface">
            {former.map((m) => (
              <MemberRow
                key={m.membership_id}
                m={m}
                canChange={m.role_key !== "admin" || isOwner}
                you={false}
                canSeeAvailability={false}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}

function MemberRow({
  m,
  canChange,
  you,
  canSeeAvailability,
}: {
  m: Member;
  canChange: boolean;
  you: boolean;
  canSeeAvailability: boolean;
}) {
  const isActive = m.status === "active";
  return (
    <li className="flex flex-wrap items-center gap-3 p-4">
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-center gap-2 font-medium">
          <span className="truncate">{m.full_name || m.email}</span>
          {you ? <Badge>You</Badge> : null}
          {m.is_field_staff ? <Badge>Field</Badge> : null}
        </p>
        <p className="truncate text-sm text-muted">
          {m.role_name} · {m.email}
        </p>
      </div>
      {canSeeAvailability ? (
        <Link
          href={`/app/team/${m.membership_id}`}
          className="inline-flex min-h-11 items-center rounded-lg border border-line px-3 text-sm font-semibold hover:bg-canvas"
        >
          Availability
        </Link>
      ) : null}
      {canChange ? (
        <form action={setActive}>
          <input type="hidden" name="membership_id" value={m.membership_id} />
          <input type="hidden" name="active" value={isActive ? "false" : "true"} />
          <button
            type="submit"
            className={`min-h-11 rounded-lg px-3 text-sm font-semibold ${isActive ? "text-danger hover:bg-danger/5" : "text-accent hover:bg-accent/5"}`}
          >
            {isActive ? "Remove access" : "Give access back"}
          </button>
        </form>
      ) : null}
    </li>
  );
}
