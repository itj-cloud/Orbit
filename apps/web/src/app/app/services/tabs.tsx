import Link from "next/link";

const TABS = [
  { key: "services", href: "/app/services", label: "Services" },
  { key: "checklists", href: "/app/services/checklists", label: "Checklists" },
  { key: "taxes", href: "/app/services/taxes", label: "Tax rates" },
] as const;

export function CatalogTabs({ active }: { active: (typeof TABS)[number]["key"] }) {
  return (
    <nav aria-label="Catalog" className="mb-6 flex gap-2 overflow-x-auto">
      {TABS.map((t) => (
        <Link
          key={t.key}
          href={t.href}
          aria-current={t.key === active ? "page" : undefined}
          className={`inline-flex min-h-11 shrink-0 items-center rounded-full border px-4 text-sm font-semibold ${
            t.key === active ? "border-accent bg-accent text-accent-ink" : "border-line bg-surface hover:bg-canvas"
          }`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
