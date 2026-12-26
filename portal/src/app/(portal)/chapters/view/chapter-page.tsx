"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BriefcaseIcon,
  ChevronDownIcon,
  MailIcon,
  PhoneIcon,
  PlusIcon,
  TriangleAlertIcon,
  UsersIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Breadcrumb } from "@/components/breadcrumb";
import {
  ChapterStatusBadge,
  chapterTypeLabel,
} from "@/components/chapter-badges";
import { FormError } from "@/components/form-error";
import { initials } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { isDistrictLevel } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { ClubDetails, ClubSummary, District } from "@/lib/types";
import { UserDialog } from "../../admin/users/user-dialog";
import { AppVisibility } from "./app-visibility";
import { ClubStanding } from "./club-standing";
import { EmailDomains } from "./email-domains";
import { newRoleDraft } from "../../admin/users/roles-editor";
import {
  ActivateDialog,
  DeactivateDialog,
  DeleteDialog,
  EditChapterDialog,
} from "./chapter-dialogs";

type Open = null | "edit" | "deactivate" | "activate" | "delete" | "leader";

export function ChapterPage() {
  const id = useSearchParams().get("id");
  const { user } = useAuth();
  const router = useRouter();
  const [club, setClub] = useState<ClubDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [siblings, setSiblings] = useState<ClubSummary[]>([]);
  const [districts, setDistricts] = useState<District[]>([]);

  const load = useCallback(async () => {
    if (!id) return;
    try {
      const details = await api<ClubDetails>(`/portal/clubs/${id}`);
      setClub(details);
      setError(null);
    } catch (err) {
      setError(errorMessage(err));
    }
  }, [id]);

  useEffect(() => {
    // Fetching on mount; state is only set once the request answers.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const districtLevel = Boolean(
    user && club && isDistrictLevel(user, club.district.id),
  );

  // Chapters in the same district, for "Move all to another chapter".
  useEffect(() => {
    if (!club || !districtLevel) return;
    api<ClubSummary[]>(
      `/portal/clubs?districtId=${club.district.id}&status=ACTIVE`,
    )
      .then((list) => setSiblings(list.filter((c) => c.id !== club.id)))
      .catch(() => setSiblings([]));
  }, [club, districtLevel]);

  useEffect(() => {
    if (!user?.isSuperAdmin) return;
    api<District[]>("/portal/districts")
      .then(setDistricts)
      .catch(() => setDistricts([]));
  }, [user]);

  if (!id) {
    return (
      <FormError message="This chapter link isn't complete. Open the chapter from the Chapters list." />
    );
  }
  if (error && !club) {
    return (
      <div className="mx-auto max-w-[1100px] space-y-6">
        <Breadcrumb parent="Chapters" href="/chapters/" />
        <FormError message={error} />
      </div>
    );
  }
  if (!club || !user) {
    return (
      <div className="mx-auto max-w-[1100px] space-y-6">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-10 w-96" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  const deactivated = club.status === "DEACTIVATED";
  const meta = [
    chapterTypeLabel(club.type),
    club.university && club.university !== club.name ? club.university : null,
    `${club.district.name} district`,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <Breadcrumb parent="Chapters" href="/chapters/" current={club.name} />

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-2">
          <h1 className="text-display-md text-contrast">{club.name}</h1>
          {club.performing === false && !deactivated ? (
            <Badge data-tone="outlined">Pending</Badge>
          ) : (
            <ChapterStatusBadge status={club.status} />
          )}
          <p className="text-body-md">{meta}</p>
        </div>
        <div className="flex gap-3">
          <Button variant="outline" asChild>
            <Link href={`/volunteers/?clubId=${club.id}`}>
              <UsersIcon />
              Volunteers
            </Link>
          </Button>
          {deactivated && districtLevel ? (
            <Button onClick={() => setOpen("activate")}>
              Activate chapter
            </Button>
          ) : null}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline">
                More
                <ChevronDownIcon />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem onSelect={() => setOpen("edit")}>
                Edit details
              </DropdownMenuItem>
              {districtLevel ? (
                <>
                  <DropdownMenuSeparator />
                  {deactivated ? (
                    <DropdownMenuItem onSelect={() => setOpen("activate")}>
                      Activate chapter
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem onSelect={() => setOpen("deactivate")}>
                      Deactivate chapter
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    variant="destructive"
                    onSelect={() => setOpen("delete")}
                  >
                    Delete chapter
                  </DropdownMenuItem>
                </>
              ) : null}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>

      {/* Chapters 6: Overview, Projects, Volunteers and Gems tabs (Gems is view only for District Directors). */}
      <nav className="flex gap-1 border-b" aria-label="Chapter sections">
        {[
          { label: "Overview", href: null },
          { label: "Projects", href: `/projects/?clubId=${club.id}` },
          { label: "Volunteers", href: `/volunteers/?clubId=${club.id}` },
          { label: "Gems", href: `/gems/?clubId=${club.id}` },
        ].map((t) =>
          t.href ? (
            <Link
              key={t.label}
              href={t.href}
              className="-mb-px border-b-2 border-transparent px-4 py-2 text-body-md text-muted-foreground hover:text-contrast"
            >
              {t.label}
            </Link>
          ) : (
            <span
              key={t.label}
              aria-current="page"
              className="-mb-px border-b-2 border-primary px-4 py-2 text-body-md-strong text-contrast"
            >
              {t.label}
            </span>
          ),
        )}
      </nav>

      {deactivated ? (
        <div
          className="flex gap-3 rounded-md bg-warning-light p-4 text-warning"
          role="status"
        >
          <TriangleAlertIcon className="size-5 shrink-0" />
          <p className="text-body-md">
            This chapter is deactivated. It&apos;s hidden from volunteer sign up
            and can&apos;t create projects.
            {districtLevel
              ? " Activate it to open it again."
              : " The District Director can activate it again."}
          </p>
        </div>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          value={club.stats.volunteers}
          label="Volunteers"
          icon={UsersIcon}
        />
        <StatCard
          value={club.stats.projects}
          label="Projects"
          icon={BriefcaseIcon}
        />
      </div>

      {user.isSuperAdmin && !deactivated ? (
        <ClubStanding club={club} onSaved={setClub} />
      ) : null}

      {club.type === "UNIVERSITY" && !deactivated ? (
        <AppVisibility
          club={club}
          canEdit={user.isSuperAdmin}
          onSaved={setClub}
        />
      ) : null}

      {club.type === "UNIVERSITY" ? (
        <EmailDomains club={club} canEdit={districtLevel} onSaved={setClub} />
      ) : null}

      <section className="rounded-md border bg-card p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-heading-sm text-contrast">
              Core leaders · {club.leaders.length}
            </h2>
            <p className="mt-1 text-body-sm text-muted-foreground">
              {club.type === "UNIVERSITY"
                ? "Leaders run the chapter in the portal and check student IDs sent by Volunteers."
                : "Leaders run the chapter in the portal."}
            </p>
          </div>
          {user.isSuperAdmin && !deactivated ? (
            <div className="flex flex-wrap gap-3">
              <Button variant="outline" asChild>
                <Link href={`/exco/?clubId=${club.id}`}>
                  {club.type === "UNIVERSITY"
                    ? "Coordinator and Advisor"
                    : "Coordinator"}
                </Link>
              </Button>
              <Button onClick={() => setOpen("leader")}>
                <PlusIcon />
                Assign leader
              </Button>
            </div>
          ) : null}
        </div>
        {club.leaders.length === 0 ? (
          <p className="mt-4 rounded-md border border-dashed p-4 text-body-md text-muted-foreground">
            No leader yet.{" "}
            {user.isSuperAdmin
              ? "Assign a leader to create their portal account."
              : "Ask the national team to create a portal account for the chapter's leader."}
            {club.type === "UNIVERSITY"
              ? " Until then, the District Director checks student IDs."
              : ""}
          </p>
        ) : (
          <ul className="mt-4 divide-y border-t">
            {club.leaders.map((l) => (
              <li
                key={l.email}
                className="flex flex-wrap items-center gap-3 py-3"
              >
                <span className="flex size-10 items-center justify-center rounded-full bg-accent text-body-md-strong text-contrast">
                  {initials(l.name)}
                </span>
                <span className="min-w-[200px] flex-1">
                  <span className="block text-body-md-strong text-contrast">
                    {l.name}
                  </span>
                  <span className="block text-body-sm text-muted-foreground">
                    {l.title || "Leader"}
                  </span>
                </span>
                <span className="flex flex-wrap gap-4 text-body-sm">
                  <a
                    href={`mailto:${l.email}`}
                    className="flex items-center gap-1 text-link hover:underline"
                  >
                    <MailIcon className="size-4" />
                    {l.email}
                  </a>
                  {l.phone ? (
                    <a
                      href={`tel:${l.phone}`}
                      className="flex items-center gap-1 text-link hover:underline"
                    >
                      <PhoneIcon className="size-4" />
                      {l.phone}
                    </a>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="rounded-md border bg-card p-6">
        <h2 className="text-heading-sm text-contrast">About</h2>
        <p className="mt-2 text-body-md whitespace-pre-line">
          {club.about || "No description yet."}
        </p>
        <dl className="mt-4 grid gap-4 text-body-md sm:grid-cols-2">
          <div>
            <dt className="text-body-sm text-muted-foreground">
              Contact email
            </dt>
            <dd>{club.contactEmail || "Not set"}</dd>
          </div>
          <div>
            <dt className="text-body-sm text-muted-foreground">
              Contact phone
            </dt>
            <dd>{club.contactPhone || "Not set"}</dd>
          </div>
        </dl>
      </section>

      <EditChapterDialog
        open={open === "edit"}
        onOpenChange={(o) => setOpen(o ? "edit" : null)}
        club={club}
        typeLocked={!districtLevel}
        onSaved={setClub}
      />
      <DeactivateDialog
        open={open === "deactivate"}
        onOpenChange={(o) => setOpen(o ? "deactivate" : null)}
        club={club}
        siblings={siblings}
        onSaved={setClub}
      />
      <ActivateDialog
        open={open === "activate"}
        onOpenChange={(o) => setOpen(o ? "activate" : null)}
        club={club}
        onSaved={setClub}
      />
      <DeleteDialog
        open={open === "delete"}
        onOpenChange={(o) => setOpen(o ? "delete" : null)}
        club={club}
        onDeleted={() => {
          toast.success(`${club.name} deleted`);
          router.replace("/chapters/");
        }}
      />
      {user.isSuperAdmin ? (
        <UserDialog
          open={open === "leader"}
          onOpenChange={(o) => setOpen(o ? "leader" : null)}
          user={null}
          currentUserId={user.id}
          districts={districts}
          clubs={[
            {
              id: club.id,
              name: club.name,
              type: club.type,
              status: club.status,
              district: club.district,
            },
          ]}
          initialRoles={[
            {
              ...newRoleDraft(),
              scope: "CLUB",
              scopeId: club.id,
              title: "President",
              isClubAdmin: true,
              isCoordinator: false,
            },
          ]}
          onSaved={() => void load()}
        />
      ) : null}
    </div>
  );
}

function StatCard({
  value,
  label,
  icon: Icon,
}: {
  value: number;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}) {
  return (
    <div className="flex items-start justify-between rounded-md border bg-card p-4">
      <div>
        <p className="text-number-md text-contrast">{value.toLocaleString()}</p>
        <p className="mt-1 text-body-sm">{label}</p>
      </div>
      <Icon className="size-6 text-icon-default" />
    </div>
  );
}
