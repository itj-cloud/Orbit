"use client";
import { useActionState, useMemo, useState } from "react";
import { centsToInput, formatMoney, formatPercent, parseMoney, quoteTotals } from "@orbit/core";
import { Alert, Card, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import { saveQuote, type QuoteFormState } from "./actions";
import { saveInvoice } from "../invoices/actions";

export type QuoteService = {
  id: string;
  name: string;
  pricing_type: string;
  price_cents: number | null;
  unit_label: string | null;
  tax_rate_id: string | null;
};
export type QuoteTax = { id: string; name: string; rate_bps: number };
export type QuotePlace = { id: string; label: string };

export type EditLine = {
  key: string;
  service_id: string | null;
  description: string;
  quantity: string;
  price: string;
  tax_rate_id: string;
  is_optional: boolean;
  /** On an invoice: the job this line bills, kept so the line stays tied to it. */
  job_id?: string | null;
};

let counter = 0;
const newKey = () => `l${Date.now()}-${counter++}`;

function toNumber(q: string): number {
  const n = Number(q.trim());
  return Number.isFinite(n) ? n : NaN;
}

/**
 * Make or change a quote (FR-FIN-01) or an invoice (FR-FIN-04). The total shown here is a preview; the server
 * works it out again.
 */
export function QuoteForm(props: QuoteFormProps) {
  const [state, action] = useActionState<QuoteFormState, FormData>(
    props.mode === "invoice" ? saveInvoice : saveQuote,
    {},
  );
  // A new key after the server answers, so the form shows what was sent back (React clears forms after an action).
  return <QuoteFormInner key={JSON.stringify(state.fields ?? {})} {...props} state={state} action={action} />;
}

type QuoteFormProps = {
  hidden: Record<string, string>;
  services: QuoteService[];
  taxes: QuoteTax[];
  places: QuotePlace[];
  initialLines: EditLine[];
  initial: Record<string, string>;
  currency: string;
  submitLabel: string;
  /** "quote" (the default) or "invoice": invoices have no optional items and a due date instead of an expiry. */
  mode?: "quote" | "invoice";
};

function QuoteFormInner({
  hidden,
  services,
  taxes,
  places,
  initialLines,
  initial,
  currency,
  submitLabel,
  mode = "quote",
  state,
  action,
}: QuoteFormProps & { state: QuoteFormState; action: (form: FormData) => void }) {
  const [lines, setLines] = useState<EditLine[]>(() =>
    state.fields?.lines ? fromJson(state.fields.lines) : initialLines,
  );
  const [discount, setDiscount] = useState((state.fields ?? initial).discount ?? "");
  const [picker, setPicker] = useState("");
  const v = state.fields ?? initial;
  const rateOf = useMemo(() => new Map(taxes.map((t) => [t.id, t.rate_bps])), [taxes]);

  const priced = lines.map((l) => {
    const cents = l.price.trim() === "" ? 0 : parseMoney(l.price);
    return {
      quantity: toNumber(l.quantity),
      unit_price_cents: cents ?? NaN,
      tax_rate_bps: rateOf.get(l.tax_rate_id) ?? 0,
      is_optional: l.is_optional,
      is_selected: false,
    };
  });
  const valid = priced.every(
    (p) => Number.isFinite(p.quantity) && p.quantity > 0 && Number.isFinite(p.unit_price_cents),
  );
  const discountCents = discount.trim() === "" ? 0 : parseMoney(discount);
  const totals = valid && discountCents !== null ? quoteTotals(priced, discountCents) : null;
  const allTotals =
    valid && discountCents !== null
      ? quoteTotals(
          priced.map((p) => ({ ...p, is_selected: true })),
          discountCents,
        )
      : null;
  const invoice = mode === "invoice";
  const hasOptional = !invoice && lines.some((l) => l.is_optional);

  const payload = JSON.stringify(
    lines.map((l, i) => ({
      service_id: l.service_id,
      description: l.description,
      quantity: priced[i]!.quantity,
      unit_price_cents: priced[i]!.unit_price_cents,
      tax_rate_id: l.tax_rate_id || null,
      is_optional: invoice ? false : l.is_optional,
      job_id: l.job_id ?? null,
    })),
  );

  const update = (key: string, patch: Partial<EditLine>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const move = (index: number, by: number) =>
    setLines((ls) => {
      const to = index + by;
      if (to < 0 || to >= ls.length) return ls;
      const copy = [...ls];
      [copy[index], copy[to]] = [copy[to]!, copy[index]!];
      return copy;
    });

  function addService(id: string) {
    const s = services.find((x) => x.id === id);
    if (!s) return;
    setLines((ls) => [
      ...ls,
      {
        key: newKey(),
        service_id: s.id,
        description: s.name,
        quantity: "1",
        price: s.price_cents === null ? "" : centsToInput(s.price_cents),
        tax_rate_id: s.tax_rate_id ?? "",
        is_optional: false,
      },
    ]);
    setPicker("");
  }

  return (
    <form action={action} className="space-y-6" noValidate>
      {Object.entries(hidden).map(([k, val]) => (
        <input key={k} type="hidden" name={k} value={val} />
      ))}
      <input type="hidden" name="lines" value={payload} />
      <input type="hidden" name="discount_cents" value={discountCents === null ? "x" : String(discountCents)} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-1 text-lg font-semibold">{invoice ? "What they're paying for" : "What's included"}</h2>
        {invoice ? (
          <p className="mb-4 text-sm text-muted">Change prices or add extra charges before you send it.</p>
        ) : (
          <p className="mb-4 text-sm text-muted">
            Tick &ldquo;Optional&rdquo; for extras the customer can choose to add. They&apos;re left out of the total
            until the customer picks them.
          </p>
        )}
        {lines.length === 0 ? <p className="mb-4 text-muted">No lines yet. Add a service or your own line.</p> : null}
        <ol className="space-y-3">
          {lines.map((l, i) => (
            <li key={l.key} className="rounded-lg border border-line p-3" data-testid="quote-line">
              <div className="grid gap-3 sm:grid-cols-[1fr_6rem_8rem]">
                <div className="space-y-1">
                  <label htmlFor={`d_${l.key}`} className="block text-xs font-medium text-muted">
                    Description
                  </label>
                  <input
                    id={`d_${l.key}`}
                    value={l.description}
                    maxLength={200}
                    onChange={(e) => update(l.key, { description: e.target.value })}
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`q_${l.key}`} className="block text-xs font-medium text-muted">
                    How many
                  </label>
                  <input
                    id={`q_${l.key}`}
                    inputMode="decimal"
                    value={l.quantity}
                    onChange={(e) => update(l.key, { quantity: e.target.value })}
                    className={inputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor={`p_${l.key}`} className="block text-xs font-medium text-muted">
                    Price each ($)
                  </label>
                  <input
                    id={`p_${l.key}`}
                    inputMode="decimal"
                    value={l.price}
                    onChange={(e) => update(l.key, { price: e.target.value })}
                    className={inputClass}
                  />
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                {taxes.length ? (
                  <div className="flex items-center gap-2">
                    <label htmlFor={`t_${l.key}`} className="text-sm text-muted">
                      Tax
                    </label>
                    <select
                      id={`t_${l.key}`}
                      value={l.tax_rate_id}
                      onChange={(e) => update(l.key, { tax_rate_id: e.target.value })}
                      className="min-h-11 rounded-lg border border-line bg-surface px-2 text-sm"
                    >
                      <option value="">No tax</option>
                      {taxes.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name} ({formatPercent(t.rate_bps)})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}
                {invoice ? null : (
                  <label className="flex min-h-11 items-center gap-2 text-sm font-medium">
                    <input
                      type="checkbox"
                      checked={l.is_optional}
                      onChange={(e) => update(l.key, { is_optional: e.target.checked })}
                      className="size-5 accent-accent"
                    />
                    Optional
                  </label>
                )}
                <span className="ml-auto flex gap-1">
                  <button
                    type="button"
                    onClick={() => move(i, -1)}
                    disabled={i === 0}
                    aria-label={`Move line ${i + 1} up`}
                    className="min-h-11 min-w-11 rounded-lg border border-line text-sm disabled:opacity-40"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => move(i, 1)}
                    disabled={i === lines.length - 1}
                    aria-label={`Move line ${i + 1} down`}
                    className="min-h-11 min-w-11 rounded-lg border border-line text-sm disabled:opacity-40"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
                    className="min-h-11 rounded-lg px-3 text-sm font-semibold text-danger hover:bg-danger/5"
                  >
                    Remove
                  </button>
                </span>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-4 flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:items-end">
          {services.length ? (
            <div className="flex-1 space-y-1">
              <label htmlFor="add_service" className="block text-sm font-medium">
                Add a service
              </label>
              <select
                id="add_service"
                value={picker}
                onChange={(e) => addService(e.target.value)}
                className={inputClass}
              >
                <option value="">Choose a service…</option>
                {services.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.price_cents === null ? "" : ` · ${formatMoney(s.price_cents, currency)}`}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <button
            type="button"
            onClick={() =>
              setLines((ls) => [
                ...ls,
                {
                  key: newKey(),
                  service_id: null,
                  description: "",
                  quantity: "1",
                  price: "",
                  tax_rate_id: "",
                  is_optional: false,
                },
              ])
            }
            className="inline-flex min-h-12 items-center justify-center rounded-lg border border-line bg-surface px-4 font-semibold hover:bg-canvas"
          >
            Add your own line
          </button>
        </div>
      </Card>

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-4 text-lg font-semibold">Price</h2>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="discount" className="block text-sm font-medium">
              Discount ($, optional)
            </label>
            <input
              id="discount"
              name="discount"
              inputMode="decimal"
              value={discount}
              onChange={(e) => setDiscount(e.target.value)}
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor={invoice ? "due_date" : "expires_on"} className="block text-sm font-medium">
              {invoice ? "Due by" : "Good until"}
            </label>
            <input
              id={invoice ? "due_date" : "expires_on"}
              name={invoice ? "due_date" : "expires_on"}
              type="date"
              required
              defaultValue={invoice ? v.due_date : v.expires_on}
              className={inputClass}
            />
          </div>
        </div>
        <dl className="mt-5 space-y-1 border-t border-line pt-4 text-sm" aria-live="polite">
          {totals ? (
            <>
              <Row label="Subtotal" value={formatMoney(totals.subtotal_cents, currency)} />
              {totals.discount_cents ? (
                <Row label="Discount" value={`−${formatMoney(totals.discount_cents, currency)}`} />
              ) : null}
              <Row label="Tax" value={formatMoney(totals.tax_cents, currency)} />
              <Row label="Total" value={formatMoney(totals.total_cents, currency)} strong />
              {hasOptional && allTotals ? (
                <p className="pt-1 text-muted">
                  With every optional item: {formatMoney(allTotals.total_cents, currency)}
                </p>
              ) : null}
              {discountCents !== null && discountCents > totals.subtotal_cents ? (
                <p className="pt-1 text-danger">The discount is more than the subtotal.</p>
              ) : null}
            </>
          ) : (
            <p className="text-muted">Fill in each amount and price to see the total.</p>
          )}
        </dl>
      </Card>

      <Card className="!p-5 sm:!p-6">
        <h2 className="mb-4 text-lg font-semibold">Details</h2>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="title" className="block text-sm font-medium">
              Short title (optional)
            </label>
            <input
              id="title"
              name="title"
              maxLength={120}
              placeholder={invoice ? "Like January visits" : "Like Pump repair"}
              defaultValue={v.title}
              className={inputClass}
            />
          </div>
          {places.length ? (
            <div className="space-y-1.5">
              <label htmlFor="property_id" className="block text-sm font-medium">
                {invoice ? "Which place is this for? (optional)" : "Where is the work?"}
              </label>
              <select id="property_id" name="property_id" defaultValue={v.property_id ?? ""} className={inputClass}>
                <option value="">{invoice ? "Not tied to one place" : "Not decided yet"}</option>
                {places.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <label htmlFor="notes" className="block text-sm font-medium">
              Message to the customer (optional)
            </label>
            <textarea id="notes" name="notes" rows={3} defaultValue={v.notes} className={`${inputClass} py-2`} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="terms" className="block text-sm font-medium">
              Terms (optional)
            </label>
            <textarea
              id="terms"
              name="terms"
              rows={3}
              placeholder={
                invoice ? "Like: Make checks payable to our business name" : "Like: 50% is due when work starts"
              }
              defaultValue={v.terms}
              className={`${inputClass} py-2`}
            />
          </div>
        </div>
      </Card>

      <SubmitButton pendingText="Saving…">{submitLabel}</SubmitButton>
    </form>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "text-base font-bold" : ""}`}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** Puts the lines back after the server turned the form down, so nothing typed is lost. */
function fromJson(json: string): EditLine[] {
  try {
    const raw = JSON.parse(json) as {
      service_id: string | null;
      description: string;
      quantity: number;
      unit_price_cents: number;
      tax_rate_id: string | null;
      is_optional: boolean;
      job_id?: string | null;
    }[];
    return raw.map((r) => ({
      key: newKey(),
      service_id: r.service_id,
      description: r.description,
      quantity: Number.isFinite(r.quantity) ? String(r.quantity) : "",
      price: Number.isFinite(r.unit_price_cents) ? centsToInput(r.unit_price_cents) : "",
      tax_rate_id: r.tax_rate_id ?? "",
      is_optional: r.is_optional,
      job_id: r.job_id ?? null,
    }));
  } catch {
    return [];
  }
}
