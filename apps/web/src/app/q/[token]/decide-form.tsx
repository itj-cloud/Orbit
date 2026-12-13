"use client";
import { useActionState, useState } from "react";
import { formatMoney, quoteTotals } from "@orbit/core";
import { Alert, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { decideQuote, requestNewQuote, type DecideState } from "./actions";

export type PortalLine = {
  id: string;
  description: string;
  quantity: number;
  unit_price_cents: number;
  tax_rate_bps: number;
  is_optional: boolean;
  is_selected: boolean;
};

/** The lines and totals, with boxes for optional items while the customer can still decide. */
export function QuoteLines({
  token,
  lines,
  discountCents,
  currency,
  canDecide,
}: {
  token: string;
  lines: PortalLine[];
  discountCents: number;
  currency: string;
  canDecide: boolean;
}) {
  const [picked, setPicked] = useState<Set<string>>(
    () => new Set(lines.filter((l) => l.is_optional && l.is_selected).map((l) => l.id)),
  );
  const [state, action] = useActionState<DecideState, FormData>(decideQuote, {});
  const [declining, setDeclining] = useState(false);
  const money = (c: number) => formatMoney(c, currency);
  const totals = quoteTotals(
    lines.map((l) => ({ ...l, is_selected: l.is_optional ? picked.has(l.id) : true })),
    discountCents,
  );
  const live = canDecide && !state.done;

  return (
    <form action={action} className="space-y-6">
      <input type="hidden" name="token" value={token} />
      <ul className="divide-y divide-line">
        {lines.map((l, i) => {
          const t = totals.lines[i]!;
          const body = (
            <span className="flex flex-1 flex-wrap justify-between gap-2">
              <span>
                <span className="font-medium">{l.description}</span>
                <span className="block text-sm text-muted">
                  {Number(l.quantity)} × {money(l.unit_price_cents)}
                  {l.is_optional ? " · Optional" : ""}
                </span>
              </span>
              <span className={t.counted ? "font-semibold" : "text-muted"}>{money(t.amount_cents)}</span>
            </span>
          );
          return (
            <li key={l.id} className="py-3">
              {l.is_optional && live ? (
                <label className="flex min-h-12 cursor-pointer items-start gap-3">
                  <input
                    type="checkbox"
                    name="selected"
                    value={l.id}
                    checked={picked.has(l.id)}
                    onChange={(e) =>
                      setPicked((p) => {
                        const n = new Set(p);
                        if (e.target.checked) n.add(l.id);
                        else n.delete(l.id);
                        return n;
                      })
                    }
                    className="mt-1 size-6 accent-accent"
                    aria-label={`Add ${l.description}`}
                  />
                  {body}
                </label>
              ) : (
                <div className="flex">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      <dl className="space-y-1 border-t border-line pt-3" aria-live="polite">
        <div className="flex justify-between">
          <dt>Subtotal</dt>
          <dd>{money(totals.subtotal_cents)}</dd>
        </div>
        {totals.discount_cents ? (
          <div className="flex justify-between">
            <dt>Discount</dt>
            <dd>−{money(totals.discount_cents)}</dd>
          </div>
        ) : null}
        <div className="flex justify-between">
          <dt>Tax</dt>
          <dd>{money(totals.tax_cents)}</dd>
        </div>
        <div className="flex justify-between text-xl font-bold">
          <dt>Total</dt>
          <dd data-testid="quote-total">{money(totals.total_cents)}</dd>
        </div>
      </dl>

      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.done === "approved" ? (
        <Alert tone="success">
          Thank you! You approved this quote. The business will be in touch to book the work.
        </Alert>
      ) : null}
      {state.done === "declined" ? (
        <Alert tone="success">Thanks for letting us know. You declined this quote.</Alert>
      ) : null}

      {live ? (
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="comment" className="block text-sm font-medium">
              Note for the business (optional)
            </label>
            <textarea id="comment" name="comment" rows={3} maxLength={2000} className={`${inputClass} py-2`} />
          </div>
          {declining ? (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                type="submit"
                name="decision"
                value="decline"
                className="inline-flex min-h-12 items-center justify-center rounded-lg border border-danger px-5 font-semibold text-danger hover:bg-danger/5"
              >
                Yes, decline the quote
              </button>
              <button
                type="button"
                onClick={() => setDeclining(false)}
                className="min-h-12 rounded-lg px-4 font-semibold"
              >
                Go back
              </button>
            </div>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row">
              <input type="hidden" name="decision" value="approve" />
              <SubmitButton pendingText="Approving…" className="sm:min-w-48">
                Approve {money(totals.total_cents)}
              </SubmitButton>
              <button
                type="button"
                onClick={() => setDeclining(true)}
                className="inline-flex min-h-12 items-center justify-center rounded-lg border border-line bg-surface px-5 font-semibold hover:bg-canvas"
              >
                Decline
              </button>
            </div>
          )}
          <p className="text-sm text-muted">Approving tells the business to go ahead. Nothing is charged now.</p>
        </div>
      ) : null}
    </form>
  );
}

export function AskNewQuote({ token, alreadyAsked }: { token: string; alreadyAsked: boolean }) {
  const [state, action] = useActionState<DecideState, FormData>(requestNewQuote, {});
  if (state.done || alreadyAsked) {
    return <Alert tone="success">We let the business know you&apos;d like a new quote.</Alert>;
  }
  return (
    <form action={action} className="space-y-3">
      <input type="hidden" name="token" value={token} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <div className="space-y-1.5">
        <label htmlFor="new_comment" className="block text-sm font-medium">
          Anything to add? (optional)
        </label>
        <textarea id="new_comment" name="comment" rows={2} maxLength={2000} className={`${inputClass} py-2`} />
      </div>
      <SubmitButton pendingText="Sending…">Ask for a new quote</SubmitButton>
    </form>
  );
}
