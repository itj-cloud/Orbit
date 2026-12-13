import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-2xl flex-col justify-center gap-8 px-6 py-16">
      <div className="flex items-center gap-3">
        <span
          aria-hidden
          className="grid size-10 place-items-center rounded-full bg-accent text-lg font-bold text-accent-ink"
        >
          O
        </span>
        <span className="text-xl font-semibold">Orbit</span>
      </div>
      <div className="space-y-4">
        <h1 className="text-4xl font-bold tracking-tight sm:text-5xl">Run your service business in one place.</h1>
        <p className="text-lg text-muted">
          Customers, schedules, jobs, photos, estimates, invoices and payments, for the office and the field.
        </p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link
          href="/signup"
          className="inline-flex min-h-12 items-center rounded-lg bg-accent px-6 font-semibold text-accent-ink hover:opacity-90"
        >
          Start free
        </Link>
        <Link
          href="/login"
          className="inline-flex min-h-12 items-center rounded-lg border border-line bg-surface px-6 font-semibold hover:bg-canvas"
        >
          Sign in
        </Link>
      </div>
    </main>
  );
}
