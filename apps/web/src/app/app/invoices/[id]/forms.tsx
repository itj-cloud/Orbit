"use client";
import { useActionState, useState } from "react";
import { MANUAL_PAYMENT_METHODS, paymentMethodLabel } from "@orbit/core";
import { Alert, inputClass } from "@/components/ui";
import { SubmitButton } from "@/components/submit-button";
import {
  copyInvoiceLink,
  recordPayment,
  refundPayment,
  remindInvoice,
  sendInvoice,
  voidInvoice,
  voidPayment,
  type InvoiceFormState,
} from "../actions";

function Hidden({ values }: { values: Record<string, string> }) {
  return (
    <>
      {Object.entries(values).map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
    </>
  );
}

const secondary =
  "inline-flex min-h-12 items-center justify-center rounded-lg border border-line bg-surface px-4 font-semibold hover:bg-canvas";

/** The customer's link, with a button that copies it. */
function LinkBox({ link }: { link: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-2">
      <label htmlFor="customer_link" className="block text-sm font-medium">
        Link for the customer
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input
          id="customer_link"
          readOnly
          value={link}
          onFocus={(e) => e.currentTarget.select()}
          className={`${inputClass} min-w-0 flex-1 text-sm`}
        />
        <button
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link);
              setCopied(true);
            } catch {
              setCopied(false);
            }
          }}
          className={secondary}
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <p className="text-sm text-muted">
        Anyone with this link can see the invoice, so share it only with the customer.
      </p>
    </div>
  );
}

export function SendForm({ id, version, again }: { id: string; version: number; again: boolean }) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(sendInvoice, {});
  return (
    <form action={action} className="space-y-3">
      <Hidden values={{ invoice_id: id, version: String(version) }} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      {state.link ? <LinkBox link={state.link} /> : null}
      {!state.link ? (
        <SubmitButton pendingText="Sending…" className="w-full sm:w-auto">
          {again ? "Send again" : "Send to customer"}
        </SubmitButton>
      ) : null}
    </form>
  );
}

export function CopyLinkForm({ id }: { id: string }) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(copyInvoiceLink, {});
  return (
    <form action={action} className="space-y-3">
      <Hidden values={{ invoice_id: id }} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.link ? (
        <LinkBox link={state.link} />
      ) : (
        <button type="submit" className={secondary}>
          Get a link to share
        </button>
      )}
    </form>
  );
}

export function RemindForm({ id }: { id: string }) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(remindInvoice, {});
  if (state.message) return <Alert tone="success">{state.message}</Alert>;
  return (
    <form action={action} className="space-y-3">
      <Hidden values={{ invoice_id: id }} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <button type="submit" className={secondary}>
        Email a reminder now
      </button>
    </form>
  );
}

export function PaymentForm({ id, today, balance }: { id: string; today: string; balance: string }) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(recordPayment, {});
  const v = state.message ? null : state.fields;
  const values = v ?? { amount: balance, method: "cash", received_on: today, reference: "", note: "" };
  return (
    <form action={action} className="space-y-4" noValidate key={state.message ? "done" : JSON.stringify(values)}>
      <Hidden values={{ invoice_id: id }} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      {state.message ? <Alert tone="success">{state.message}</Alert> : null}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="space-y-1.5">
          <label htmlFor="amount" className="block text-sm font-medium">
            Amount
          </label>
          <input id="amount" name="amount" inputMode="decimal" defaultValue={values.amount} className={inputClass} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="method" className="block text-sm font-medium">
            How they paid
          </label>
          <select id="method" name="method" defaultValue={values.method} className={inputClass}>
            {MANUAL_PAYMENT_METHODS.map((m) => (
              <option key={m} value={m}>
                {paymentMethodLabel(m)}
              </option>
            ))}
          </select>
        </div>
        <div className="space-y-1.5">
          <label htmlFor="received_on" className="block text-sm font-medium">
            Paid on
          </label>
          <input
            id="received_on"
            name="received_on"
            type="date"
            max={today}
            defaultValue={values.received_on}
            className={inputClass}
          />
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <label htmlFor="reference" className="block text-sm font-medium">
            Check number or reference (optional)
          </label>
          <input
            id="reference"
            name="reference"
            maxLength={100}
            defaultValue={values.reference}
            className={inputClass}
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="note" className="block text-sm font-medium">
            Note (optional)
          </label>
          <input id="note" name="note" maxLength={500} defaultValue={values.note} className={inputClass} />
        </div>
      </div>
      <SubmitButton pendingText="Saving…">Save payment</SubmitButton>
    </form>
  );
}

export function RemovePaymentForm({ invoiceId, paymentId }: { invoiceId: string; paymentId: string }) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(voidPayment, {});
  const [open, setOpen] = useState(false);
  if (state.message) return <p className="text-sm text-success">{state.message}</p>;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-12 rounded-lg px-3 text-sm font-semibold text-danger hover:bg-danger/5"
      >
        Remove
      </button>
    );
  }
  return (
    <form action={action} className="mt-2 w-full space-y-2 rounded-lg border border-line p-3">
      <Hidden values={{ invoice_id: invoiceId, payment_id: paymentId }} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <label htmlFor={`reason_${paymentId}`} className="block text-sm font-medium">
        Why is it being removed?
      </label>
      <input id={`reason_${paymentId}`} name="reason" required maxLength={500} className={inputClass} />
      <div className="flex flex-wrap gap-2">
        <SubmitButton pendingText="Removing…">Remove payment</SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="min-h-12 rounded-lg px-4 font-semibold">
          Keep it
        </button>
      </div>
    </form>
  );
}

export function VoidForm({ id, version }: { id: string; version: number }) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(voidInvoice, {});
  const [open, setOpen] = useState(false);
  if (state.message) return <Alert tone="success">{state.message}</Alert>;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-12 rounded-lg px-4 font-semibold text-danger hover:bg-danger/5"
      >
        Cancel this invoice
      </button>
    );
  }
  return (
    <form action={action} className="space-y-3 rounded-lg border border-line p-4">
      <Hidden values={{ invoice_id: id, version: String(version) }} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <div className="space-y-1.5">
        <label htmlFor="void_reason" className="block text-sm font-medium">
          Why? (optional, only your team sees this)
        </label>
        <input id="void_reason" name="reason" maxLength={500} className={inputClass} />
      </div>
      <p className="text-sm text-muted">
        The customer&apos;s link stops working and any jobs on it can be billed again. This can&apos;t be undone.
      </p>
      <div className="flex flex-wrap gap-2">
        <SubmitButton pendingText="Cancelling…">Yes, cancel the invoice</SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="min-h-12 rounded-lg px-4 font-semibold">
          Keep it
        </button>
      </div>
    </form>
  );
}

export function RefundForm({ invoiceId, paymentId, max }: { invoiceId: string; paymentId: string; max: string }) {
  const [state, action] = useActionState<InvoiceFormState, FormData>(refundPayment, {});
  const [open, setOpen] = useState(false);
  if (state.message) return <p className="text-sm text-success">{state.message}</p>;
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-12 rounded-lg px-3 text-sm font-semibold text-danger hover:bg-danger/5"
      >
        Refund
      </button>
    );
  }
  return (
    <form action={action} className="mt-2 w-full space-y-2 rounded-lg border border-line p-3">
      <Hidden values={{ invoice_id: invoiceId, payment_id: paymentId }} />
      {state.error ? <Alert tone="error">{state.error}</Alert> : null}
      <label htmlFor={`refund_amount_${paymentId}`} className="block text-sm font-medium">
        Amount to refund (up to ${max})
      </label>
      <input
        id={`refund_amount_${paymentId}`}
        name="amount"
        inputMode="decimal"
        required
        defaultValue={state.fields?.amount ?? max}
        className={inputClass}
      />
      <label htmlFor={`refund_reason_${paymentId}`} className="block text-sm font-medium">
        Reason (only your team sees this)
      </label>
      <input
        id={`refund_reason_${paymentId}`}
        name="reason"
        maxLength={500}
        defaultValue={state.fields?.reason ?? ""}
        className={inputClass}
      />
      <p className="text-sm text-muted">
        The money goes back to the customer&apos;s card and can&apos;t be taken back. What&apos;s refunded counts as
        owed again on this invoice.
      </p>
      <div className="flex flex-wrap gap-2">
        <SubmitButton pendingText="Refunding…">Refund to card</SubmitButton>
        <button type="button" onClick={() => setOpen(false)} className="min-h-12 rounded-lg px-4 font-semibold">
          Keep it
        </button>
      </div>
    </form>
  );
}
