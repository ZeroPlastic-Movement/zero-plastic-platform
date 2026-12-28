"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  ImageIcon,
  SearchIcon,
} from "lucide-react";
import {
  ACTIVITY_HINTS,
  ACTIVITY_LABELS,
  GemCount,
  formatDay,
} from "@/components/gem-badges";
import { ClubOptions } from "@/components/club-options";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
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
import { VolunteerAvatar } from "@/components/volunteer-badges";
import { canSeeVolunteers, clubIds, isNational } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import { useAuth } from "@/lib/auth";
import type { ClubGemsPage, ClubListItem, GemActivity } from "@/lib/types";

const PAGE_SIZE = 25;
const ALL = "ALL";
/** In place of a chapter: Volunteers without a club, whose claims the head office reviews. */
const NO_CLUB = "NO_CLUB";
const ACTIVITY_ORDER: GemActivity[] = [
  "COLLECTING",
  "QUIET",
  "STOPPED",
  "NONE",
];
const ACTIVITY_COLOURS: Record<GemActivity, string> = {
  COLLECTING: "var(--brand)",
  QUIET: "#E2A33B",
  STOPPED: "var(--brand-accent)",
  NONE: "var(--muted)",
};

function gemsPath(clubId: string, params: Record<string, string | number>) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params))
    if (v !== "" && v !== ALL) qs.set(k, String(v));
  const base =
    clubId === NO_CLUB
      ? "/portal/gems/no-club"
      : `/portal/clubs/${clubId}/gems`;
  return `${base}${qs.size ? `?${qs}` : ""}`;
}

function csvCell(value: string): string {
  const safe = /^(=|@|[+\-](?!\d))/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function GemsList() {
  const { user } = useAuth();
  const { pick } = useClubSide();
  const router = useRouter();
  const params = useSearchParams();
  const allowed = user ? canSeeVolunteers(user) : false;

  const [loadedClubs, setClubs] = useState<ClubListItem[] | null>(null);
  const [data, setData] = useState<ClubGemsPage | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [activity, setActivity] = useState<string>(ALL);
  const [page, setPage] = useState(1);
  const [stripOpen, setStripOpen] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    api<ClubListItem[]>("/portal/clubs")
      .then(setClubs)
      .catch((err) => setError(errorMessage(err)));
  }, [allowed]);

  const requested = params.get("clubId");
  const clubs = loadedClubs && pick(loadedClubs, requested);
  const own = user ? clubIds(user) : [];
  const headOffice = user ? isNational(user) : false;
  const noClub = headOffice && requested === NO_CLUB;
  const club = noClub
    ? null
    : (clubs?.find((c) => c.id === requested) ??
      clubs?.find((c) => own.includes(c.id)) ??
      clubs?.[0] ??
      null);
  const clubId = noClub ? NO_CLUB : (club?.id ?? null);
  const title = noClub ? "Volunteers without a club" : club?.name;

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(query.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!clubId) return;
    let stale = false;
    api<ClubGemsPage>(
      gemsPath(clubId, { q: debounced, activity, page, pageSize: PAGE_SIZE }),
    )
      .then((res) => {
        if (stale) return;
        setData(res);
        setError(null);
      })
      .catch((err) => {
        if (!stale) setError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [clubId, debounced, activity, page]);

  function pickChapter(id: string) {
    setData(null);
    setPage(1);
    router.replace(`/gems/?clubId=${id}`);
  }

  async function exportCsv() {
    if (!clubId || !title) return;
    setExporting(true);
    try {
      const res = await api<ClubGemsPage>(
        gemsPath(clubId, { q: debounced, activity, page: 1, pageSize: 100 }),
      );
      const rows = [...res.items];
      for (let p = 2; rows.length < res.total; p++) {
        const more = await api<ClubGemsPage>(
          gemsPath(clubId, { q: debounced, activity, page: p, pageSize: 100 }),
        );
        if (!more.items.length) break;
        rows.push(...more.items);
      }
      const header = [
        "Name",
        "Gems",
        "Claims approved",
        "Last claim",
        "Activity",
      ];
      const lines = rows.map((r) =>
        [
          r.name,
          String(r.gems),
          String(r.claimsApproved),
          r.lastClaimAt ? r.lastClaimAt.slice(0, 10) : "",
          ACTIVITY_LABELS[r.activity],
        ]
          .map(csvCell)
          .join(","),
      );
      const blob = new Blob([[header.join(","), ...lines].join("\r\n")], {
        type: "text/csv;charset=utf-8",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${title.replace(/[^\w-]+/g, "-")}-gems.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  if (!user || !allowed) return null;
  const m = data?.metrics;
  const totalPeople = data
    ? ACTIVITY_ORDER.reduce((s, k) => s + data.activity[k], 0)
    : 0;
  const pages = data ? Math.max(1, Math.ceil(data.total / PAGE_SIZE)) : 1;

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <PageHeader
        title="Gems"
        description={
          title ? `${title} · Kindness Quest claims and gem holders` : undefined
        }
        actions={
          <>
            {clubs && (clubs.length > 1 || headOffice) && clubId ? (
              <div className="w-[260px]">
                <Select value={clubId} onValueChange={pickChapter}>
                  <SelectTrigger aria-label="Chapter">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {headOffice ? (
                      <>
                        <SelectItem value={NO_CLUB}>
                          Volunteers without a club
                        </SelectItem>
                        <SelectSeparator />
                      </>
                    ) : null}
                    <ClubOptions clubs={clubs} />
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <Button
              variant="outline"
              onClick={() => void exportCsv()}
              disabled={!data || data.total === 0 || exporting}
            >
              <DownloadIcon />
              {exporting ? "Exporting…" : "Export"}
            </Button>
          </>
        }
      />

      <FormError message={error} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Total gems" value={m?.totalGems} />
        <Metric label="Gem holders" value={m?.gemHolders} />
        <Metric label="Claims approved" value={m?.claimsApproved} />
        <Metric label="Claims waiting" value={m?.claimsWaiting} />
      </div>

      {data && data.waiting.length > 0 ? (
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
              {data.waiting.length} gem{" "}
              {data.waiting.length === 1 ? "claim" : "claims"} for review
            </span>
          </button>
          {stripOpen ? (
            <ul className="divide-y border-t">
              {data.waiting.map((c) => (
                <li key={c.id} className="flex items-center gap-4 px-6 py-3">
                  <VolunteerAvatar
                    name={c.volunteer.name}
                    photoUrl={c.volunteer.photoUrl}
                    verified={c.volunteer.verified}
                    size={36}
                  />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-body-md-strong text-contrast">
                      {c.title}
                    </p>
                    <p className="text-body-sm text-muted-foreground">
                      {c.volunteer.name} · sent {formatDay(c.createdAt)} ·{" "}
                      <ImageIcon className="inline size-3.5" /> {c.photoCount}
                    </p>
                  </div>
                  {c.resubmitted ? (
                    <Badge data-tone="outlined">Resubmitted</Badge>
                  ) : null}
                  <Button asChild size="sm">
                    <Link href={`/gems/review/?id=${c.id}`}>
                      {data.canReview ? "Review" : "View"}
                    </Link>
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      <section className="space-y-3 rounded-md border bg-card p-6">
        <h2 className="text-label-section text-contrast">Gem activity</h2>
        {data ? (
          <>
            <div className="flex h-3 overflow-hidden rounded-full bg-muted">
              {ACTIVITY_ORDER.map((k) =>
                data.activity[k] ? (
                  <div
                    key={k}
                    style={{
                      width: `${(data.activity[k] / Math.max(1, totalPeople)) * 100}%`,
                      background: ACTIVITY_COLOURS[k],
                    }}
                  />
                ) : null,
              )}
            </div>
            <ul className="flex flex-wrap gap-x-6 gap-y-2 text-body-sm">
              {ACTIVITY_ORDER.map((k) => (
                <li key={k} className="flex items-center gap-2">
                  <span
                    className="size-2.5 rounded-full border"
                    style={{ background: ACTIVITY_COLOURS[k] }}
                  />
                  <span className="text-contrast">
                    {ACTIVITY_LABELS[k]} {data.activity[k]}
                  </span>
                  <span className="text-muted-foreground">
                    ({ACTIVITY_HINTS[k]})
                  </span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <Skeleton className="h-10 w-full" />
        )}
      </section>

      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-[220px] flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-icon-subtle" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name"
            aria-label="Search gem holders"
            style={{ paddingLeft: 48 }}
          />
        </div>
        <div className="w-[220px]">
          <Select
            value={activity}
            onValueChange={(v) => {
              setActivity(v);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label="Gem activity">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All activity</SelectItem>
              {ACTIVITY_ORDER.filter((k) => k !== "NONE").map((k) => (
                <SelectItem key={k} value={k}>
                  {ACTIVITY_LABELS[k]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Volunteer</TableHead>
              <TableHead>Gems</TableHead>
              <TableHead>Claims approved</TableHead>
              <TableHead>Last claim</TableHead>
              <TableHead>Activity</TableHead>
              <TableHead className="pr-6 text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data === null && !error
              ? Array.from({ length: 4 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={6} className="px-6 py-4">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              : null}
            {data && data.items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-16 text-center">
                  <p className="text-heading-sm text-contrast">
                    {debounced || activity !== ALL
                      ? "No matches"
                      : "No gem holders yet"}
                  </p>
                  <p className="mt-1 text-body-md text-muted-foreground">
                    {debounced || activity !== ALL
                      ? "Try another name, or clear the filters."
                      : "Volunteers show here once a claim is approved."}
                  </p>
                </TableCell>
              </TableRow>
            ) : null}
            {data?.items.map((r) => (
              <TableRow key={r.userId}>
                <TableCell className="py-3 pl-6">
                  <div className="flex items-center gap-3">
                    <VolunteerAvatar
                      name={r.name}
                      photoUrl={r.photoUrl}
                      verified={r.verified}
                      size={36}
                    />
                    <span className="text-body-md-strong text-contrast">
                      {r.name}
                    </span>
                  </div>
                </TableCell>
                <TableCell>
                  <GemCount gems={r.gems} />
                </TableCell>
                <TableCell className="text-body-md">
                  {r.claimsApproved}
                </TableCell>
                <TableCell className="text-body-md">
                  {formatDay(r.lastClaimAt)}
                </TableCell>
                <TableCell className="text-body-md">
                  {ACTIVITY_LABELS[r.activity]}
                </TableCell>
                <TableCell className="pr-6 text-right">
                  {r.membershipId || noClub ? (
                    <Link
                      href={
                        r.membershipId
                          ? `/volunteers/view/?clubId=${clubId}&id=${r.membershipId}&tab=gems`
                          : `/volunteers/view/?user=${r.userId}&tab=gems`
                      }
                      className="inline-flex items-center gap-1 text-body-sm-strong text-link hover:underline"
                    >
                      View profile
                      <ChevronRightIcon className="size-4" />
                    </Link>
                  ) : null}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      {data && pages > 1 ? (
        <div className="flex items-center justify-between text-body-sm">
          <span>
            Page {page} of {pages}
          </span>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => p - 1)}
              disabled={page <= 1}
            >
              <ChevronLeftIcon />
              Previous
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPage((p) => p + 1)}
              disabled={page >= pages}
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

function Metric({
  label,
  value,
}: {
  label: string;
  value: number | undefined;
}) {
  return (
    <div className="rounded-md border bg-card p-4">
      {value === undefined ? (
        <Skeleton className="h-8 w-16" />
      ) : (
        <p className="text-number-md text-contrast">{value.toLocaleString()}</p>
      )}
      <p className="mt-1 text-body-sm">{label}</p>
    </div>
  );
}
