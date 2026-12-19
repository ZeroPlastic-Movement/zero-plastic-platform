"use client";

import Link from "next/link";
import { ChevronRightIcon, UserCogIcon } from "lucide-react";
import { useAuth } from "@/lib/auth";

export default function DashboardPage() {
  const { user } = useAuth();
  if (!user) return null;
  const firstName = user.name.split(/\s+/)[0];

  return (
    <div className="mx-auto max-w-[1100px] space-y-8">
      <header>
        <h1 className="text-heading-lg text-contrast">Hi, {firstName}</h1>
        <p className="mt-1 text-body-md text-subtle">
          Welcome to the Zero Plastic portal
        </p>
      </header>

      {user.isSuperAdmin ? (
        <Link
          href="/admin/users/"
          className="flex items-center gap-4 rounded-md border bg-card p-6 transition-colors hover:bg-accent"
        >
          <span className="flex size-12 items-center justify-center rounded-full bg-accent text-icon-default">
            <UserCogIcon className="size-6" />
          </span>
          <span className="flex-1">
            <span className="block text-heading-sm text-contrast">
              Portal users
            </span>
            <span className="block text-body-md text-muted-foreground">
              Create accounts for District Directors and chapter leaders, and
              choose what they can manage.
            </span>
          </span>
          <ChevronRightIcon className="size-5 text-icon-default" />
        </Link>
      ) : null}

      <section className="rounded-md border bg-card p-6">
        <h2 className="text-label-section text-contrast">Coming next</h2>
        <p className="mt-2 text-body-md">
          Chapters, projects, reports and Volunteers will appear here as each
          part of the portal is switched on.
        </p>
      </section>
    </div>
  );
}
