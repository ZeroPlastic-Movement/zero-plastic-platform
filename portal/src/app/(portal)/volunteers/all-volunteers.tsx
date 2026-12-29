"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  MegaphoneIcon,
  SearchIcon,
  UsersIcon,
} from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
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
  VerifiedBadge,
  VolunteerAvatar,
  VolunteerStatusBadge,
  formatDate,
  volunteerName,
  volunteerStatusLabel,
} from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import { type ClubSide, useClubSide } from "@/lib/club-side";
import { downloadCsv } from "@/lib/csv";
import type {
  AllVolunteersPage,
  AllVolunteersSummary,
  ClubListItem,
  IndependentSummary,
  VolunteerWithClub,
} from "@/lib/types";
import { ALL_CLUBS, ClubPicker, SIDE_CLUBS } from "./club-picker";
import { Metric } from "./metric";
import { ANY_VERIFIED, VerifiedFilter, verifiedParam } from "./verified-filter";
import { NoClubPoints } from "./no-club-points";
import { NotJoined } from "./not-joined";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

const PAGE_SIZE = 25;
const EVERYONE = "EVERYONE";
const NO_CLUB = "NO_CLUB";

const STATUS_OPTIONS = [
  { value: EVERYONE, label: "All volunteers" },
  { value: "ACTIVE", label: "Active" },
  { value: "SUSPENDED", label: "Suspended" },
  { value: "REMOVED", label: "Removed" },
  { value: "LEFT", label: "Left" },
  { value: "REJECTED", label: "Rejected" },
];

/** Of Volunteers without a club. */
const NO_CLUB_OPTIONS = [
  { value: NO_CLUB, label: "All without a club" },
  { value: "INDEPENDENT", label: "Independent" },
  { value: "SCHOOL_REQUESTED", label: "Waiting for school club" },
  { value: "STILL_CHOOSING", label: "No club yet" },
  { value: "NO_CLUB_SUSPENDED", label: "Suspended" },
];

type View = "joined" | "independent" | "old";

function allVolunteersPath(
  q: string,
  status: string,
  page: number,
  pageSize: number,
  side: ClubSide | null,
  verified: string,
) {
  const qs = new URLSearchParams({
    page: String(page),
    pageSize: String(pageSize),
  });
  if (q) qs.set("q", q);
  if (status !== EVERYONE) qs.set("status", status);
  if (side) qs.set("clubs", side);
  const v = verifiedParam(verified);
  if (v) qs.set("verified", v);
  return `/portal/volunteers?${qs}`;
}

function noClubLabel(v: VolunteerWithClub): string {
  if (v.noClub === "INDEPENDENT") return "Independent";
  if (v.noClub === "SCHOOL_REQUESTED") return "Waiting for school club";
  return v.turnedDown ? "Turned down by a club" : "No club yet";
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
}

function profileHref(v: VolunteerWithClub, from: string): string {
  return v.club && v.membershipId
    ? `/volunteers/view/?clubId=${v.club.id}&id=${v.membershipId}&from=${from}`
    : `/volunteers/view/?user=${v.userId}`;
}

/** Volunteers of every club the user can see, newest registration first. */
export function AllVolunteers({
  clubs,
  national,
  oldApp,
  everyClub,
  onPickClub,
}: {
  clubs: ClubListItem[] | null;
  /** The national team also sees Volunteers who haven't picked a club. */
  national: boolean;
  /** District Directors and the national team also see who hasn't joined from the old app. */
  oldApp: boolean;
  /** Active and pending clubs together, whatever the top bar says. */
  everyClub: boolean;
  onPickClub: (id: string) => void;
}) {
  const club = useClubSide();
  // Null: every club.
  const clubSide = club.on && !everyClub ? club.side : null;
  const params = useSearchParams();
  const [view, setView] = useState<View>(
    national && params.get("tab") === "independent" ? "independent" : "joined",
  );
  // Volunteers without a club are a group of their own, on neither side.
  const without = view === "independent";
  const side = without ? null : clubSide;
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState(without ? NO_CLUB : EVERYONE);
  const [verified, setVerified] = useState(ANY_VERIFIED);
  const [page, setPage] = useState(1);
  const [list, setList] = useState<AllVolunteersPage | null>(null);
  const [summary, setSummary] = useState<AllVolunteersSummary | null>(null);
  const [group, setGroup] = useState<IndependentSummary | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [givingTo, setGivingTo] = useState<VolunteerWithClub | null>(null);
  // Counts up to load the list again after points were given.
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const next = query.trim();
    if (next === debounced) return;
    const t = setTimeout(() => {
      setDebounced(next);
      setPage(1);
    }, 300);
    return () => clearTimeout(t);
  }, [query, debounced]);

  useEffect(() => {
    let stale = false;
    api<AllVolunteersPage>(
      allVolunteersPath(debounced, status, page, PAGE_SIZE, side, verified),
    )
      .then((res) => {
        if (stale) return;
        setList(res);
        setLoadError(null);
      })
      .catch((err) => {
        if (!stale) setLoadError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [debounced, status, page, side, verified, reload]);

  useEffect(() => {
    let stale = false;
    api<AllVolunteersSummary>(
      `/portal/volunteers/summary${side ? `?clubs=${side}` : ""}`,
    )
      .then((res) => {
        if (!stale) setSummary(res);
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [side]);

  useEffect(() => {
    if (!without) return;
    let stale = false;
    api<IndependentSummary>("/portal/volunteers/without-club/summary")
      .then((res) => {
        if (!stale) setGroup(res);
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [without]);

  function openView(next: View) {
    setView(next);
    setStatus(next === "independent" ? NO_CLUB : EVERYONE);
    setQuery("");
    setDebounced("");
    setVerified(ANY_VERIFIED);
    setPage(1);
    setList(null);
    // The address follows, so going back from a profile opens the same list.
    const qs = new URLSearchParams(params.toString());
    if (next === "independent") qs.set("tab", next);
    else qs.delete("tab");
    window.history.replaceState(null, "", `/volunteers/?${qs}`);
  }

  async function exportCsv() {
    setExporting(true);
    try {
      const rows: VolunteerWithClub[] = [];
      for (let p = 1; ; p++) {
        const res = await api<AllVolunteersPage>(
          allVolunteersPath(debounced, status, p, 100, side, verified),
        );
        rows.push(...res.items);
        if (rows.length >= res.total || res.items.length === 0) break;
      }
      downloadCsv(
        without
          ? "independent-volunteers.csv"
          : `${side ?? "all"}-clubs-volunteers.csv`,
        [
          "Name",
          "Volunteer number",
          "Email",
          "Phone",
          "Club",
          "Status",
          "Verified",
          "Volunteer since",
          "Signed up in this app",
          "Points",
          "Level",
        ],
        rows.map((v) => [
          v.name ?? "",
          v.volunteerNumber ?? "",
          v.email ?? "",
          v.phone ?? "",
          v.club?.name ?? "",
          v.status
            ? volunteerStatusLabel(v.status)
            : `${noClubLabel(v)}${v.noClubSuspended ? ", suspended" : ""}`,
          v.verified ? "Verified" : "Unverified",
          formatDate(v.volunteerSince ?? v.registeredAt),
          `${formatDate(v.registeredAt)} ${formatTime(v.registeredAt)}`,
          String(v.points),
          v.level,
        ]),
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  const anyStatus = without ? NO_CLUB : EVERYONE;
  const filtersOn =
    Boolean(debounced) || status !== anyStatus || verified !== ANY_VERIFIED;
  const pages = list ? Math.max(1, Math.ceil(list.total / PAGE_SIZE)) : 1;
  // What's on screen is the page that came back, which can lag behind a click.
  const shown = list?.page ?? page;

  const tabs = oldApp ? (
    <Tabs value={view} onValueChange={(v) => openView(v as View)}>
      <TabsList>
        <TabsTrigger value="joined">In clubs</TabsTrigger>
        {national ? (
          <TabsTrigger value="independent">
            Independent{summary?.noClub != null ? ` (${summary.noClub})` : ""}
          </TabsTrigger>
        ) : null}
        <TabsTrigger value="old">Old app, not joined yet</TabsTrigger>
      </TabsList>
    </Tabs>
  ) : null;

  if (oldApp && view === "old") {
    return (
      <div className="mx-auto max-w-[1100px] space-y-6">
        <PageHeader
          title="Volunteers"
          description="From the previous app. They aren't counted as Volunteers here until they sign in to the new app."
        />
        {tabs}
        <NotJoined />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Volunteers"
        description={
          without
            ? "Volunteers without a club, looked after by the head office · newest sign-ups first"
            : `${side === "active" ? "Active clubs" : side === "pending" ? "Pending clubs" : "All clubs"} · newest sign-ups first`
        }
        actions={
          <>
            {!without && clubs?.length ? (
              <ClubPicker
                clubs={clubs}
                value={side ? SIDE_CLUBS : ALL_CLUBS}
                onChange={onPickClub}
              />
            ) : null}
            <Button
              variant="outline"
              onClick={() => void exportCsv()}
              disabled={!list || list.total === 0 || exporting}
            >
              <DownloadIcon />
              {exporting ? "Exporting…" : "Export"}
            </Button>
            {without ? (
              <Button asChild>
                <Link href="/messages/?tab=independent&new=1">
                  <MegaphoneIcon /> Message them
                </Link>
              </Button>
            ) : null}
          </>
        }
      />

      {tabs}

      <FormError message={loadError} />

      {without ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="Without a club" value={group?.total} />
          <Metric
            label="Waiting for a school club"
            value={group?.waitingForSchool}
          />
          <Metric label="Suspended" value={group?.suspended} />
          <Link
            href="/gems/?clubId=NO_CLUB"
            className="rounded-md hover:bg-accent"
          >
            <Metric label="Gem claims to check" value={group?.gemClaims} />
          </Link>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Metric label="Total volunteers" value={summary?.total} />
          <Metric label="Active volunteers" value={summary?.active} />
          <Metric label="Verified volunteers" value={summary?.verified} />
          <Metric
            label="Close to next level"
            value={summary?.closeToNextLevel}
          />
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-[240px] flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-icon-subtle" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by name, number, email or phone"
            style={{ paddingLeft: 48 }}
            aria-label="Search volunteers"
          />
        </div>
        <div className="w-[190px]">
          <Select
            value={status}
            onValueChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
          >
            <SelectTrigger aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(without ? NO_CLUB_OPTIONS : STATUS_OPTIONS).map((o) => (
                <SelectItem key={o.value} value={o.value}>
                  {o.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <VerifiedFilter
          value={verified}
          onChange={(v) => {
            setVerified(v);
            setPage(1);
          }}
        />
      </div>

      <div className="overflow-hidden rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Volunteer</TableHead>
              {without ? null : <TableHead>Club</TableHead>}
              <TableHead>Phone</TableHead>
              <TableHead>Volunteer since</TableHead>
              <TableHead>Points</TableHead>
              <TableHead className="pr-6">Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {list === null && !loadError
              ? Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={6} className="px-6 py-4">
                      <Skeleton className="h-8 w-full" />
                    </TableCell>
                  </TableRow>
                ))
              : null}
            {list?.items.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-16 text-center">
                  <UsersIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
                  <p className="text-heading-sm text-contrast">
                    {filtersOn
                      ? "No matches"
                      : without
                        ? "Everyone is in a club"
                        : "No volunteers yet"}
                  </p>
                  <p className="mt-1 text-body-md text-muted-foreground">
                    {filtersOn
                      ? "Try another name, or clear the filters."
                      : without
                        ? "Volunteers without a club show here."
                        : "Volunteers show here as soon as they register in the app."}
                  </p>
                  {filtersOn ? (
                    <Button
                      variant="link"
                      className="mt-3"
                      onClick={() => {
                        setQuery("");
                        setDebounced("");
                        setStatus(anyStatus);
                        setVerified(ANY_VERIFIED);
                        setPage(1);
                      }}
                    >
                      Clear search
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ) : null}
            {list?.items.map((v) => {
              const href = profileHref(v, side ? SIDE_CLUBS : ALL_CLUBS);
              return (
                <TableRow key={v.userId}>
                  <TableCell className="py-3 pl-6">
                    <div className="flex items-center gap-3">
                      <VolunteerAvatar
                        name={v.name}
                        photoUrl={v.photoUrl}
                        verified={v.verified}
                        size={36}
                      />
                      <div className="max-w-[220px] min-w-0">
                        <Link
                          href={href}
                          className="block truncate text-body-md-strong text-contrast hover:underline"
                        >
                          {volunteerName(v)}
                        </Link>
                        <p className="truncate text-body-sm text-muted-foreground">
                          {v.email ?? ""}
                        </p>
                        {v.volunteerNumber ? (
                          <p className="text-body-sm text-muted-foreground">
                            {v.volunteerNumber}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </TableCell>
                  {without ? null : (
                    <TableCell className="max-w-[200px] text-body-md whitespace-normal">
                      {v.club?.name ?? "—"}
                    </TableCell>
                  )}
                  <TableCell className="text-body-md">
                    {v.phone ?? "—"}
                  </TableCell>
                  <TableCell className="text-body-md">
                    <p>{formatDate(v.volunteerSince ?? v.registeredAt)}</p>
                    <p className="text-body-sm text-muted-foreground">
                      {v.volunteerSince && v.volunteerSince < v.registeredAt
                        ? `Signed up here ${formatDate(v.registeredAt)}`
                        : formatTime(v.registeredAt)}
                    </p>
                  </TableCell>
                  <TableCell>
                    <p className="text-body-md text-contrast">
                      {v.points.toLocaleString()}
                    </p>
                    <p className="text-body-sm text-muted-foreground">
                      {v.level}
                    </p>
                    {v.noClub && !v.noClubSuspended ? (
                      <Button
                        variant="link"
                        size="sm"
                        className="h-auto p-0"
                        aria-label={`Give points to ${volunteerName(v)}`}
                        onClick={() => setGivingTo(v)}
                      >
                        Give points
                      </Button>
                    ) : null}
                  </TableCell>
                  <TableCell className="pr-6">
                    <div className="flex flex-wrap gap-1.5">
                      {v.status ? (
                        <VolunteerStatusBadge status={v.status} />
                      ) : (
                        <Badge data-tone="outlined">{noClubLabel(v)}</Badge>
                      )}
                      {v.noClubSuspended ? (
                        <VolunteerStatusBadge status="SUSPENDED" />
                      ) : null}
                      <VerifiedBadge verified={!!v.verified} />
                    </div>
                    {v.schoolName ? (
                      <p className="mt-1 text-body-sm text-muted-foreground">
                        {v.schoolName}
                      </p>
                    ) : null}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {list && pages > 1 ? (
        <div className="flex items-center justify-between text-body-sm">
          <span>
            Showing {(shown - 1) * PAGE_SIZE + 1}–
            {Math.min(shown * PAGE_SIZE, list.total)} of{" "}
            {list.total.toLocaleString()}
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
      {givingTo ? (
        <NoClubPoints
          volunteer={givingTo}
          onClose={() => setGivingTo(null)}
          onChanged={() => setReload((n) => n + 1)}
        />
      ) : null}
    </div>
  );
}
