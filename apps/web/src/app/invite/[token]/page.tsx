import type { Metadata } from "next";
import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { Card, Logo } from "@/components/ui";
import { AcceptForm } from "./form";

export const metadata: Metadata = { title: "Join your team", robots: { index: false } };

const linkCls = "inline-flex min-h-12 items-center justify-center rounded-lg px-5 font-semibold";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const supabase = await createClient();
  const valid = /^[0-9a-f]{64}$/.test(token);
  const { data } = valid ? await supabase.rpc("invitation_preview", { p_token: token }) : { data: null };
  const invite = (Array.isArray(data) ? data[0] : null) as {
    business_name: string;
    role_name: string;
    email: string;
    state: string;
  } | null;
  const { data: claims } = await supabase.auth.getClaims();
  const signedInEmail = (claims?.claims?.email as string | undefined)?.toLowerCase();
  const next = encodeURIComponent(`/invite/${token}`);

  let body: React.ReactNode;
  if (!invite) {
    body = (
      <Message title="This link doesn't work">Check you copied the whole link, or ask for a new invitation.</Message>
    );
  } else if (invite.state === "expired") {
    body = (
      <Message title="This invitation has expired">
        Invitations work for 7 days. Ask {invite.business_name} for a new one.
      </Message>
    );
  } else if (invite.state !== "valid") {
    body = (
      <Message title="This invitation can't be used">
        It was cancelled or already used. Ask {invite.business_name} for a new one.
      </Message>
    );
  } else {
    body = (
      <>
        <h1 className="mb-2 text-2xl font-bold">Join {invite.business_name}</h1>
        <p className="mb-6 text-muted">
          You&apos;ve been invited as {/^[aeiou]/i.test(invite.role_name) ? "an" : "a"} {invite.role_name.toLowerCase()}
          . This invitation is for <strong className="text-ink">{invite.email}</strong>.
        </p>
        {!signedInEmail ? (
          <div className="flex flex-col gap-3 sm:flex-row">
            <Link href={`/signup?next=${next}`} className={`${linkCls} bg-accent text-accent-ink`}>
              Create an account
            </Link>
            <Link href={`/login?next=${next}`} className={`${linkCls} border border-line hover:bg-canvas`}>
              I already have one
            </Link>
          </div>
        ) : signedInEmail !== invite.email.toLowerCase() ? (
          <p role="alert" className="rounded-lg border border-danger/30 bg-danger/5 px-3 py-2 text-sm text-danger">
            You&apos;re signed in as {signedInEmail}. Sign out, then sign in or create an account with {invite.email} to
            join.
          </p>
        ) : (
          <AcceptForm token={token} />
        )}
      </>
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-10">
      <Link href="/" aria-label="Orbit home">
        <Logo />
      </Link>
      <Card>{body}</Card>
    </main>
  );
}

function Message({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <>
      <h1 className="mb-2 text-2xl font-bold">{title}</h1>
      <p className="text-muted">{children}</p>
    </>
  );
}
