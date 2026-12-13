import type { Metadata } from "next";
import Link from "next/link";
import { LoginForm } from "./form";
import { ClearOfflinePages } from "@/components/offline-cache";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string; error?: string }>;
}) {
  const { next, error } = await searchParams;
  return (
    <>
      <ClearOfflinePages />
      <LoginForm next={next} linkError={error === "link"} />
      <p className="text-center text-sm text-muted">
        New to Orbit?{" "}
        <Link
          href={next ? `/signup?next=${encodeURIComponent(next)}` : "/signup"}
          className="font-semibold text-accent underline-offset-2 hover:underline"
        >
          Create an account
        </Link>
      </p>
    </>
  );
}
