import type { ComponentProps, ReactNode } from "react";

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-2xl border border-line bg-surface p-6 shadow-sm sm:p-8 ${className}`}>{children}</div>
  );
}

export function Field({
  label,
  hint,
  id,
  ...input
}: ComponentProps<"input"> & { label: string; hint?: string; id: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        className="block min-h-12 w-full rounded-lg border border-line bg-surface px-3 text-base outline-none focus:border-accent"
        aria-describedby={hint ? `${id}-hint` : undefined}
        {...input}
      />
      {hint ? (
        <p id={`${id}-hint`} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: ComponentProps<"button"> & { variant?: "primary" | "secondary" | "ghost" }) {
  const styles = {
    primary: "bg-accent text-accent-ink hover:opacity-90",
    secondary: "border border-line bg-surface hover:bg-canvas",
    ghost: "hover:bg-canvas",
  }[variant];
  return (
    <button
      className={`inline-flex min-h-12 items-center justify-center rounded-lg px-5 font-semibold disabled:cursor-not-allowed disabled:opacity-60 ${styles} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Alert({ tone, children }: { tone: "error" | "success"; children: ReactNode }) {
  const cls =
    tone === "error" ? "border-danger/30 bg-danger/5 text-danger" : "border-success/30 bg-success/5 text-success";
  return (
    <p role={tone === "error" ? "alert" : "status"} className={`rounded-lg border px-3 py-2 text-sm ${cls}`}>
      {children}
    </p>
  );
}

export function Logo() {
  return (
    <span className="inline-flex items-center gap-2">
      <span
        aria-hidden
        className="grid size-8 place-items-center rounded-full bg-accent text-sm font-bold text-accent-ink"
      >
        O
      </span>
      <span className="text-lg font-semibold">Orbit</span>
    </span>
  );
}

export function PageHeader({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children?: ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
        {description ? <p className="mt-1 text-muted">{description}</p> : null}
      </div>
      {children}
    </div>
  );
}

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: "neutral" | "success" | "warning";
  children: ReactNode;
}) {
  const cls = {
    neutral: "bg-canvas text-muted border-line",
    success: "bg-success/10 text-success border-success/20",
    warning: "bg-amber-50 text-amber-800 border-amber-200",
  }[tone];
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-semibold ${cls}`}>
      {children}
    </span>
  );
}

export const inputClass =
  "block min-h-12 w-full rounded-lg border border-line bg-surface px-3 text-base outline-none focus:border-accent";
