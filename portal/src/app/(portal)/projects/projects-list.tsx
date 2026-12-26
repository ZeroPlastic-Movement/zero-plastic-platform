"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BriefcaseIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  PlusIcon,
  SearchIcon,
} from "lucide-react";
import { ClubOptions } from "@/components/club-options";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import {
  ProjectStatusBadge,
  formatDateTime,
  formatLabel,
} from "@/components/project-badges";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  canCreateProjects,
  canSeeVolunteers,
  hostName,
  isNational,
  isProjectLeader,
  isProjectReviewer,
  projectIds,
  NATIONAL_ORGANISER,
} from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import { useAuth } from "@/lib/auth";
import type {
  ClubListItem,
  PortalProject,
  PortalUser,
  ProjectPage,
} from "@/lib/types";

const ALL = "ALL";
/** Organiser filter: projects by ZeroPlastic National Movement. */
const NATIONAL = "NATIONAL";
const PAGE_SIZE = 25;
type Tab = "ALL" | "UPCOMING" | "LIVE" | "PAST" | "DRAFTS";

export function projectHref(p: PortalProject): string {
  return p.status === "DRAFT"
    ? `/projects/edit/?id=${p.id}`
    : `/projects/view/?id=${p.id}`;
}

/** Row action by status (design: Projects 1). */
export function projectAction(p: PortalProject, user: PortalUser): string {
  const leader = isProjectLeader(user, p);
  switch (p.status) {
    case "DRAFT":
      return "Continue";
    case "PENDING_REVIEW":
      return isProjectReviewer(user, p) ? "Review" : "View project";
    case "REJECTED":
      return leader ? "Revise" : "View project";
    case "LIVE":
      return "Monitor";
    case "COMPLETED":
      if (leader && (p.reportStatus === "DUE" || p.reportStatus === "OVERDUE"))
        return "Add report";
      if (leader && p.reportStatus === "NEEDS_CHANGES") return "Fix report";
      if (isProjectReviewer(user, p) && p.reportStatus === "WAITING_FOR_REVIEW")
        return "Review report";
      return "View report";
    default:
      return "View project";
  }
}

/** RSVPs open once a project is approved. */
export function hasRsvps(p: PortalProject): boolean {
  return ["APPROVED", "LIVE", "COMPLETED", "CANCELLED"].includes(p.status);
}

function actionHref(p: PortalProject, action: string): string {
  if (action === "Revise") return `/projects/edit/?id=${p.id}`;
  if (action === "Monitor") return `/projects/view/?id=${p.id}&tab=volunteers`;
  if (action === "Add report") return `/reports/edit/?projectId=${p.id}`;
  if (
    action === "View report" ||
    action === "Fix report" ||
    action === "Review report"
  )
    return `/reports/view/?projectId=${p.id}`;
  return projectHref(p);
}

function lastMonths(n: number): Array<{ value: string; label: string }> {
  const out = [];
  const d = new Date();
  d.setDate(1);
  d.setMonth(d.getMonth() + 3);
  for (let i = 0; i < n; i++) {
    out.push({
      value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
      label: d.toLocaleDateString("en-GB", { month: "long", year: "numeric" }),
    });
    d.setMonth(d.getMonth() - 1);
  }
  return out;
}

export function ProjectsList() {
  const { user } = useAuth();
  const { addTo, pick } = useClubSide();
  const router = useRouter();
  const params = useSearchParams();
  const allowed = user
    ? canSeeVolunteers(user) || projectIds(user).length > 0
    : false;

  const [clubs, setClubs] = useState<ClubListItem[]>([]);
  const [tab, setTab] = useState<Tab>("ALL");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  // The chapter page's Projects tab opens this list for one chapter: /projects/?clubId=<id>.
  const [clubId, setClubId] = useState(params.get("clubId") ?? ALL);
  const [format, setFormat] = useState(ALL);
  const [month, setMonth] = useState(ALL);
  const [page, setPage] = useState(1);
  const [list, setList] = useState<ProjectPage | null>(null);
  const [waiting, setWaiting] = useState<PortalProject[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [stripOpen, setStripOpen] = useState(true);

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    api<ClubListItem[]>("/portal/clubs")
      .then(setClubs)
      .catch(() => setClubs([]));
  }, [allowed]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!allowed) return;
    const qs = addTo(
      new URLSearchParams({
        tab,
        page: String(page),
        pageSize: String(PAGE_SIZE),
      }),
    );
    if (debounced) qs.set("q", debounced);
    if (clubId === NATIONAL) qs.set("national", "true");
    else if (clubId !== ALL) qs.set("clubId", clubId);
    if (format !== ALL) qs.set("format", format);
    if (month !== ALL) qs.set("month", month);
    let stale = false;
    api<ProjectPage>(`/portal/projects?${qs}`)
      .then((res) => {
        if (stale) return;
        setList(res);
        setError(null);
      })
      .catch((err) => {
        if (!stale) setError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [allowed, tab, debounced, clubId, format, month, page, addTo]);

  const reviewer = user
    ? user.isSuperAdmin ||
      user.roles.some((r) => r.scope === "NATIONAL" || r.scope === "DISTRICT")
    : false;
  useEffect(() => {
    if (!allowed || !reviewer) return;
    const qs = addTo(new URLSearchParams({ tab: "WAITING", pageSize: "100" }));
    api<ProjectPage>(`/portal/projects?${qs}`)
      .then((res) => setWaiting(res.items))
      .catch(() => setWaiting([]));
  }, [allowed, reviewer, addTo]);

  if (!allowed || !user) return null;
  const leader = canCreateProjects(user);
  const filtersOn =
    Boolean(debounced) || clubId !== ALL || format !== ALL || month !== ALL;
  const showChapter = clubs.length > 1;
  const pages = list ? Math.max(1, Math.ceil(list.total / PAGE_SIZE)) : 1;

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Projects"
        description={
          isNational(user)
            ? `Publish projects by ${NATIONAL_ORGANISER}, and review project proposals from the chapters.`
            : leader
              ? "Plan projects and send them to your District Director for approval."
              : "Review project proposals from your chapters."
        }
        actions={
          leader || isNational(user) ? (
            <Button asChild>
              <Link href="/projects/new/">
                <PlusIcon />
                Create project
              </Link>
            </Button>
          ) : null
        }
      />
      <FormError message={error} />

      {reviewer && waiting.length > 0 ? (
        <section className="rounded-md border bg-card">
          <button
            type="button"
            onClick={() => setStripOpen((o) => !o)}
            className="flex w-full items-center gap-3 px-6 py-4 text-left"
            aria-expanded={stripOpen}
          >
            <ChevronDownIcon
              className={`size-5 transition-transform ${stripOpen ? "" : "-rotate-90"}`}
            />
            <span className="text-body-md text-contrast">
              {waiting.length} {waiting.length === 1 ? "project" : "projects"}{" "}
              waiting for your review
            </span>
          </button>
          {stripOpen ? (
            <ul className="divide-y border-t">
              {waiting.map((p) => (
                <li
                  key={p.id}
                  className="flex flex-wrap items-center gap-3 px-6 py-3"
                >
                  <span className="min-w-[200px] flex-1">
                    <span className="block text-body-md-strong text-contrast">
                      {p.title ?? "Untitled project"}
                    </span>
                    <span className="block text-body-sm text-muted-foreground">
                      {hostName(p)} · {formatDateTime(p.startAt)}
                      {p.resubmitted ? " · Resubmitted" : ""}
                      {p.datePassed ? " · Date passed" : ""}
                    </span>
                  </span>
                  <Link
                    href={`/projects/view/?id=${p.id}`}
                    className="flex items-center gap-1 text-body-sm-strong text-link hover:underline"
                  >
                    Review
                    <ChevronRightIcon className="size-4" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <Tabs
        value={tab}
        onValueChange={(v) => {
          setTab(v as Tab);
          setPage(1);
          setList(null);
        }}
      >
        <TabsList>
          <TabsTrigger value="ALL">All</TabsTrigger>
          <TabsTrigger value="UPCOMING">Upcoming</TabsTrigger>
          <TabsTrigger value="LIVE">Live</TabsTrigger>
          <TabsTrigger value="PAST">Past</TabsTrigger>
          {leader || isNational(user) ? (
            <TabsTrigger value="DRAFTS">Drafts</TabsTrigger>
          ) : null}
        </TabsList>
      </Tabs>

      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-[220px] flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-icon-subtle" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects"
            style={{ paddingLeft: 48 }}
            aria-label="Search projects"
          />
        </div>
        {showChapter ? (
          <div className="w-[200px]">
            <Select
              value={clubId}
              onValueChange={(v) => {
                setClubId(v);
                setPage(1);
              }}
            >
              <SelectTrigger aria-label="Organiser">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All organisers</SelectItem>
                <SelectItem value={NATIONAL}>{NATIONAL_ORGANISER}</SelectItem>
                <ClubOptions clubs={pick(clubs, clubId)} />
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <div className="w-[150px]">
          <Select
            value={format}
            onValueChange={(v) => {
              setFormat(v);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label="Format">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All formats</SelectItem>
              <SelectItem value="IN_PERSON">In person</SelectItem>
              <SelectItem value="ONLINE">Online</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="w-[180px]">
          <Select
            value={month}
            onValueChange={(v) => {
              setMonth(v);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label="Month">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Any month</SelectItem>
              {lastMonths(15).map((m) => (
                <SelectItem key={m.value} value={m.value}>
                  {m.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {list?.total === 0 && !filtersOn && tab === "ALL" ? (
        <div className="rounded-md border bg-card px-6 py-16 text-center">
          <BriefcaseIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
          <p className="text-heading-sm text-contrast">No projects yet</p>
          <p className="mx-auto mt-1 max-w-[440px] text-body-md text-muted-foreground">
            {leader
              ? "Create your first project. Send it at least 7 days before the event so your District Director can review it."
              : "Projects show here once chapter leaders send them for review."}
          </p>
          {leader ? (
            <Button asChild className="mt-6">
              <Link href="/projects/new/">
                <PlusIcon />
                Create project
              </Link>
            </Button>
          ) : null}
        </div>
      ) : (
        <div className="overflow-hidden rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Project</TableHead>
                {showChapter ? <TableHead>Organiser</TableHead> : null}
                <TableHead>Format</TableHead>
                <TableHead>RSVPs</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-6 text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list === null && !error
                ? Array.from({ length: 4 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell
                        colSpan={showChapter ? 7 : 6}
                        className="px-6 py-4"
                      >
                        <Skeleton className="h-10 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                : null}
              {list?.items.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={showChapter ? 7 : 6}
                    className="py-14 text-center"
                  >
                    <p className="text-heading-sm text-contrast">
                      No projects here
                    </p>
                    <p className="mt-1 text-body-md text-muted-foreground">
                      {filtersOn
                        ? "Try another search, or clear the filters."
                        : "Nothing in this tab yet."}
                    </p>
                    {filtersOn ? (
                      <Button
                        variant="link"
                        className="mt-3"
                        onClick={() => {
                          setQuery("");
                          setClubId(ALL);
                          setFormat(ALL);
                          setMonth(ALL);
                        }}
                      >
                        Clear search
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ) : null}
              {list?.items.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="py-3 pl-6">
                    <div className="flex items-center gap-3">
                      {p.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={p.coverUrl}
                          alt=""
                          className="size-12 shrink-0 rounded-sm object-cover"
                        />
                      ) : (
                        <span className="flex size-12 shrink-0 items-center justify-center rounded-sm bg-muted">
                          <BriefcaseIcon className="size-5 text-icon-subtle" />
                        </span>
                      )}
                      <div className="min-w-0">
                        <Link
                          href={projectHref(p)}
                          className="block max-w-[260px] truncate text-body-md-strong text-contrast hover:underline"
                        >
                          {p.title ?? "Untitled project"}
                        </Link>
                        <p className="text-body-sm text-muted-foreground">
                          {formatDateTime(p.startAt)}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  {showChapter ? (
                    <TableCell className="max-w-[170px] text-body-md whitespace-normal">
                      {hostName(p)}
                    </TableCell>
                  ) : null}
                  <TableCell className="text-body-md">
                    {formatLabel(p.format)}
                  </TableCell>
                  <TableCell className="text-body-md">
                    {hasRsvps(p) ? p.rsvpCount : "—"}
                  </TableCell>
                  <TableCell>
                    <ProjectStatusBadge status={p.status} />
                  </TableCell>
                  <TableCell className="pr-6 text-right">
                    <Link
                      href={actionHref(p, projectAction(p, user))}
                      className="inline-flex items-center gap-1 text-body-sm-strong text-link hover:underline"
                    >
                      {projectAction(p, user)}
                      <ChevronRightIcon className="size-4" />
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {list && pages > 1 ? (
        <div className="flex items-center justify-between text-body-sm">
          <span>
            Showing {(page - 1) * PAGE_SIZE + 1}–
            {Math.min(page * PAGE_SIZE, list.total)} of {list.total}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((p) => p - 1)}
            >
              <ChevronLeftIcon />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pages}
              onClick={() => setPage((p) => p + 1)}
            >
              Next
              <ChevronRightIcon />
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
