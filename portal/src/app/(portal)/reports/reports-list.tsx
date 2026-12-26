"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ClipboardCheckIcon,
  DownloadIcon,
  SearchIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { ClubOptions } from "@/components/club-options";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { formatDateTime } from "@/components/project-badges";
import {
  ReportStatusBadge,
  reportAction,
  reportStatusLabel,
} from "@/components/report-badges";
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
import {
  canCreateProjects,
  canSeeVolunteers,
  clubIds,
  projectIds,
  hostName,
  isNational,
} from "@/lib/access";
import { api, downloadFile, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import { toast } from "sonner";
import { useAuth } from "@/lib/auth";
import type {
  ClubListItem,
  PortalUser,
  ReportListItem,
  ReportListPage,
  ReportListStatus,
} from "@/lib/types";

const ALL = "ALL";
const PAGE_SIZE = 25;
const STATUSES: ReportListStatus[] = [
  "DUE",
  "OVERDUE",
  "WAITING_FOR_REVIEW",
  "NEEDS_CHANGES",
  "APPROVED",
];

function isLeaderOf(
  user: PortalUser,
  clubId: string | null,
  projectId: string,
): boolean {
  return (
    user.isSuperAdmin ||
    // No chapter: a national project, run by the national team and its project head.
    (clubId ? clubIds(user).includes(clubId) : isNational(user)) ||
    user.roles.some((r) => r.scope === "PROJECT" && r.scopeId === projectId)
  );
}

function isReviewer(user: PortalUser): boolean {
  return (
    user.isSuperAdmin ||
    user.roles.some((r) => r.scope === "NATIONAL" || r.scope === "DISTRICT")
  );
}

export function reportHref(
  r: { projectId: string; status: ReportListStatus; hasDraft?: boolean },
  user: PortalUser,
  clubId: string | null,
): { label: string; href: string } {
  const a = reportAction(r.status, {
    leader: isLeaderOf(user, clubId, r.projectId),
    reviewer: isReviewer(user) && (clubId !== null || isNational(user)),
    hasDraft: Boolean(r.hasDraft),
  });
  return {
    label: a.label,
    href: `/reports/${a.edit ? "edit" : "view"}/?projectId=${r.projectId}`,
  };
}

function shortDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
  });
}

export function ReportsList() {
  const { user } = useAuth();
  const { addTo, pick } = useClubSide();
  const router = useRouter();
  const allowed = user
    ? canSeeVolunteers(user) || projectIds(user).length > 0
    : false;

  const [clubs, setClubs] = useState<ClubListItem[]>([]);
  const [exporting, setExporting] = useState(false);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [clubId, setClubId] = useState(ALL);
  const [status, setStatus] = useState(ALL);
  const [page, setPage] = useState(1);
  const [list, setList] = useState<ReportListPage | null>(null);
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
        page: String(page),
        pageSize: String(PAGE_SIZE),
      }),
    );
    if (debounced) qs.set("q", debounced);
    if (clubId !== ALL) qs.set("clubId", clubId);
    if (status !== ALL) qs.set("status", status);
    let stale = false;
    api<ReportListPage>(`/portal/reports?${qs}`)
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
  }, [allowed, debounced, clubId, status, page, addTo]);

  if (!allowed || !user) return null;
  const leader = canCreateProjects(user);
  const reviewer = isReviewer(user);
  const filtersOn = Boolean(debounced) || clubId !== ALL || status !== ALL;
  const showChapter = clubs.length > 1;
  const pages = list ? Math.max(1, Math.ceil(list.total / PAGE_SIZE)) : 1;
  const m = list?.metrics;
  async function exportCsv() {
    const qs = addTo(new URLSearchParams());
    if (debounced) qs.set("q", debounced);
    if (clubId !== ALL) qs.set("clubId", clubId);
    if (status !== ALL) qs.set("status", status);
    setExporting(true);
    try {
      await downloadFile(`/portal/reports/export?${qs}`, "reports.csv");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(false);
    }
  }
  const clear = () => {
    setQuery("");
    setClubId(ALL);
    setStatus(ALL);
  };

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Reports"
        description={
          reviewer && !leader
            ? "Review project reports from your chapters. Approving a report releases points to the Volunteers who attended."
            : "Send a report within 7 days of each project. Points reach Volunteers once the report is approved."
        }
        actions={
          <Button
            variant="outline"
            disabled={exporting || !list || list.metrics.total === 0}
            onClick={() => void exportCsv()}
          >
            <DownloadIcon /> {exporting ? "Exporting…" : "Export"}
          </Button>
        }
      />

      <div className="grid gap-4 sm:grid-cols-4">
        {[
          { label: "Completed projects", value: m?.total },
          { label: "Waiting for review", value: m?.waitingForReview },
          { label: "Overdue", value: m?.overdue },
          {
            label: "Plastic collected",
            value: m ? `${m.plasticKg.toLocaleString("en-GB")} kg` : undefined,
          },
        ].map((c) => (
          <div key={c.label} className="rounded-md border bg-card p-4">
            <p className="text-body-sm text-muted-foreground">{c.label}</p>
            <p className="mt-1 text-heading-lg text-contrast">
              {c.value ?? "–"}
            </p>
          </div>
        ))}
      </div>

      {leader && m && m.overdue > 0 ? (
        <div
          className="flex gap-3 rounded-md bg-warning-light p-4 text-warning"
          role="status"
        >
          <TriangleAlertIcon className="size-5 shrink-0" />
          <p className="text-body-md">
            {m.overdue === 1
              ? "1 report is overdue."
              : `${m.overdue} reports are overdue.`}{" "}
            You can still send it. Volunteers get their points once it&apos;s
            approved.
          </p>
        </div>
      ) : null}

      {reviewer && list && list.waiting.length > 0 ? (
        <section className="overflow-hidden rounded-md border bg-card">
          <button
            type="button"
            onClick={() => setStripOpen(!stripOpen)}
            className="flex w-full items-center gap-3 px-6 py-4 text-left"
            aria-expanded={stripOpen}
          >
            <ChevronDownIcon
              className={`size-5 transition-transform ${stripOpen ? "" : "-rotate-90"}`}
            />
            <span className="text-body-md-strong text-contrast">
              {list.waiting.length}{" "}
              {list.waiting.length === 1 ? "report" : "reports"} waiting for
              your review
            </span>
          </button>
          {stripOpen ? (
            <ul className="divide-y border-t">
              {list.waiting.map((r) => (
                <li
                  key={r.projectId}
                  className="flex items-center justify-between gap-4 px-6 py-3"
                >
                  <div className="min-w-0">
                    <p className="truncate text-body-md-strong text-contrast">
                      {r.title ?? "Untitled project"}
                    </p>
                    <p className="text-body-sm text-muted-foreground">
                      {hostName(r)} · sent {shortDate(r.submittedAt)}
                    </p>
                  </div>
                  <Link
                    href={`/reports/view/?projectId=${r.projectId}`}
                    className="inline-flex items-center gap-1 text-body-sm-strong text-link hover:underline"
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

      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-[240px] flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-icon-subtle" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search projects"
            aria-label="Search projects"
            style={{ paddingLeft: 48 }}
          />
        </div>
        {showChapter ? (
          <Select
            value={clubId}
            onValueChange={(v) => {
              setClubId(v);
              setPage(1);
            }}
          >
            <SelectTrigger className="w-[200px]" aria-label="Chapter">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All chapters</SelectItem>
              <ClubOptions clubs={pick(clubs, clubId)} />
            </SelectContent>
          </Select>
        ) : null}
        <Select
          value={status}
          onValueChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-[200px]" aria-label="Status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ALL}>All statuses</SelectItem>
            {STATUSES.map((s) => (
              <SelectItem key={s} value={s}>
                {reportStatusLabel(s)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <FormError message={error} />

      {list && list.metrics.total === 0 && !filtersOn ? (
        <div className="rounded-md border bg-card py-16 text-center">
          <ClipboardCheckIcon className="mx-auto size-10 text-icon-subtle" />
          <p className="mt-3 text-heading-sm text-contrast">No reports yet</p>
          <p className="mt-1 text-body-md text-muted-foreground">
            A report is due once a project has ended.
          </p>
          <Button asChild variant="outline" className="mt-4">
            <Link href="/projects/">Go to projects</Link>
          </Button>
        </div>
      ) : (
        <div className="overflow-hidden rounded-md border bg-card">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-6">Project</TableHead>
                {showChapter ? <TableHead>Chapter</TableHead> : null}
                <TableHead>Due</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-6 text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {list === null && !error
                ? Array.from({ length: 4 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={5} className="px-6 py-4">
                        <Skeleton className="h-10 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                : null}
              {list?.items.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="py-14 text-center">
                    <p className="text-heading-sm text-contrast">
                      No reports found
                    </p>
                    <Button variant="link" className="mt-2" onClick={clear}>
                      Clear search
                    </Button>
                  </TableCell>
                </TableRow>
              ) : null}
              {list?.items.map((r: ReportListItem) => {
                const a = reportHref(r, user, r.club?.id ?? null);
                return (
                  <TableRow key={r.projectId}>
                    <TableCell className="py-3 pl-6">
                      <Link
                        href={a.href}
                        className="block truncate text-body-md-strong text-contrast hover:underline"
                      >
                        {r.title ?? "Untitled project"}
                      </Link>
                      <p className="text-body-sm text-muted-foreground">
                        {formatDateTime(r.startAt)}
                      </p>
                    </TableCell>
                    {showChapter ? (
                      <TableCell className="text-body-md">
                        {hostName(r)}
                      </TableCell>
                    ) : null}
                    <TableCell className="text-body-md">
                      {shortDate(r.dueAt)}
                    </TableCell>
                    <TableCell>
                      <ReportStatusBadge status={r.status} />
                    </TableCell>
                    <TableCell className="pr-6 text-right">
                      <Link
                        href={a.href}
                        className="inline-flex items-center gap-1 text-body-sm-strong text-link hover:underline"
                      >
                        {a.label}
                        <ChevronRightIcon className="size-4" />
                      </Link>
                    </TableCell>
                  </TableRow>
                );
              })}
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
              onClick={() => setPage(page - 1)}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pages}
              onClick={() => setPage(page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
