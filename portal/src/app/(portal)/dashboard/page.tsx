"use client";

import Link from "next/link";
import {
  BriefcaseIcon,
  Building2Icon,
  ChevronRightIcon,
  MapIcon,
  UserCogIcon,
  UsersIcon,
} from "lucide-react";
import { canManageChapters, canSeeVolunteers, isNational } from "@/lib/access";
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

      <div className="grid gap-4">
        {canSeeVolunteers(user) ? (
          <ShortcutCard
            href="/projects/"
            icon={BriefcaseIcon}
            title="Projects"
            text="Create projects and send them for approval, or review the projects your chapters send."
          />
        ) : null}
        {canSeeVolunteers(user) ? (
          <ShortcutCard
            href="/volunteers/"
            icon={UsersIcon}
            title="Volunteers"
            text="See who's in the chapter, approve new university Volunteers, and suspend, remove or move a Volunteer."
          />
        ) : null}
        {canManageChapters(user) ? (
          <ShortcutCard
            href="/chapters/"
            icon={Building2Icon}
            title="Chapters"
            text="Create chapters, see who leads them, and deactivate a chapter when needed."
          />
        ) : null}
        {isNational(user) ? (
          <ShortcutCard
            href="/districts/"
            icon={MapIcon}
            title="Districts"
            text="Create and rename districts. District Directors manage the chapters in their district."
          />
        ) : null}
        {user.isSuperAdmin ? (
          <ShortcutCard
            href="/admin/users/"
            icon={UserCogIcon}
            title="Portal users"
            text="Create accounts for District Directors and chapter leaders, and choose what they can manage."
          />
        ) : null}
      </div>

      <section className="rounded-md border bg-card p-6">
        <h2 className="text-label-section text-contrast">Coming next</h2>
        <p className="mt-2 text-body-md">
          Reports and gems will appear here as each part of the portal is
          switched on.
        </p>
      </section>
    </div>
  );
}

function ShortcutCard({
  href,
  icon: Icon,
  title,
  text,
}: {
  href: string;
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  text: string;
}) {
  return (
    <Link
      href={href}
      className="flex items-center gap-4 rounded-md border bg-card p-6 transition-colors hover:bg-accent"
    >
      <span className="flex size-12 items-center justify-center rounded-full bg-accent text-icon-default">
        <Icon className="size-6" />
      </span>
      <span className="flex-1">
        <span className="block text-heading-sm text-contrast">{title}</span>
        <span className="block text-body-md text-muted-foreground">{text}</span>
      </span>
      <ChevronRightIcon className="size-5 text-icon-default" />
    </Link>
  );
}
