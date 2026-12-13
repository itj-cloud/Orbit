import type { Metadata } from "next";
import Link from "next/link";
import { ONBOARDING_STEPS, onboardingProgress } from "@orbit/core";
import { requirePermission } from "@/lib/tenant";
import { Badge, Card, PageHeader } from "@/components/ui";
import { markStep } from "./actions";

export const metadata: Metadata = { title: "Set up your business" };

const LINKS: Record<string, string> = {
  details: "/app/settings",
  hours: "/app/settings/hours",
  areas: "/app/settings/areas",
  team: "/app/team",
  services: "/app/services",
};

const HELP: Record<string, string> = {
  details: "Your phone, email, website and address, shown on quotes and invoices.",
  hours: "When you're open, so jobs get booked at the right times.",
  areas: "The ZIP codes you serve.",
  team: "Invite the people who work with you.",
  services: "Your services and prices. Your industry's usual services are already filled in.",
  payments: "Connect a way to get paid by card.",
  notifications: "Choose which messages customers get.",
};

export default async function SetupPage() {
  const { current } = await requirePermission("settings.write");
  const state = current.onboarding_state ?? {};
  const progress = onboardingProgress(state);
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Set up your business"
        description={`${progress.finished} of ${progress.total} steps finished. Skip anything and come back later.`}
      />
      <ol className="space-y-3">
        {ONBOARDING_STEPS.map((step, i) => {
          const s = state[step.key];
          return (
            <li key={step.key}>
              <Card className="!p-5">
                <div className="flex flex-wrap items-start gap-3">
                  <span
                    aria-hidden
                    className="grid size-8 shrink-0 place-items-center rounded-full bg-canvas text-sm font-bold text-muted"
                  >
                    {i + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">{step.title}</h2>
                      {!step.available ? (
                        <Badge>Coming in a later update</Badge>
                      ) : s === "done" ? (
                        <Badge tone="success">Done</Badge>
                      ) : s === "skipped" ? (
                        <Badge tone="warning">Skipped for now</Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 text-sm text-muted">{HELP[step.key]}</p>
                  </div>
                  {step.available ? (
                    <div className="flex items-center gap-2">
                      {s !== "done" && s !== "skipped" ? (
                        <form action={markStep}>
                          <input type="hidden" name="step" value={step.key} />
                          <input type="hidden" name="state" value="skipped" />
                          <button
                            type="submit"
                            className="min-h-11 rounded-lg px-3 text-sm font-semibold text-muted hover:bg-canvas"
                          >
                            Skip for now
                          </button>
                        </form>
                      ) : null}
                      <Link
                        href={LINKS[step.key]!}
                        className="inline-flex min-h-11 items-center rounded-lg border border-line px-4 text-sm font-semibold hover:bg-canvas"
                      >
                        {s === "done" ? "Edit" : "Start"}
                      </Link>
                    </div>
                  ) : null}
                </div>
              </Card>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
