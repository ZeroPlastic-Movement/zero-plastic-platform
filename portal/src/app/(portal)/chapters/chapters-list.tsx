"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  Building2Icon,
  ChevronDownIcon,
  ChevronRightIcon,
  PlusIcon,
  SearchIcon,
  UserXIcon,
} from "lucide-react";
import {
  ChapterStatusBadge,
  chapterTypeLabel,
} from "@/components/chapter-badges";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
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
import { canManageChapters } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { ClubListItem, District } from "@/lib/types";
import { SuperClubs } from "./super-clubs";

const ALL = "ALL";

/** What Volunteers see in the app's club list: deactivated chapters are never there. */
function inApp(c: ClubListItem) {
  return c.status === "ACTIVE" && c.shownInApp;
}

/** The super admin sorts clubs into active and pending; everyone else sees one list. */
export function ChaptersList() {
  const { user } = useAuth();
  return user?.isSuperAdmin ? <SuperClubs /> : <Chapters />;
}

function Chapters() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const allowed = user ? canManageChapters(user) : false;

  const [loaded, setLoaded] = useState<ClubListItem[] | null>(null);
  const [appFilter, setAppFilter] = useState(ALL);
  const [districts, setDistricts] = useState<District[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [districtId, setDistrictId] = useState(params.get("districtId") ?? ALL);
  const [status, setStatus] = useState(ALL);
  const [type, setType] = useState(ALL);
  const [stripOpen, setStripOpen] = useState(false);

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);

  useEffect(() => {
    if (!allowed) return;
    api<District[]>("/portal/districts")
      .then(setDistricts)
      .catch(() => setDistricts([]));
  }, [allowed]);

  useEffect(() => {
    if (!allowed) return;
    const qs = new URLSearchParams();
    if (debounced) qs.set("q", debounced);
    if (districtId !== ALL) qs.set("districtId", districtId);
    if (status !== ALL) qs.set("status", status);
    if (type !== ALL) qs.set("type", type);
    let stale = false;
    api<ClubListItem[]>(`/portal/clubs${qs.size ? `?${qs}` : ""}`)
      .then((list) => {
        if (stale) return;
        setLoaded(list);
        setLoadError(null);
      })
      .catch((err) => {
        if (!stale) setLoadError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [allowed, debounced, districtId, status, type]);

  const clubs = useMemo(
    () =>
      loaded?.filter(
        (c) => appFilter === ALL || inApp(c) === (appFilter === "SHOWN"),
      ) ?? null,
    [loaded, appFilter],
  );
  // Clubs hidden from the app aren't running yet, so they don't need a leader now.
  const needLeader = useMemo(
    () => (clubs ?? []).filter((c) => c.needsLeader && inApp(c)),
    [clubs],
  );
  if (!allowed) return null;

  const showDistrict = districts.length > 1;
  const filtersOn =
    Boolean(debounced) ||
    districtId !== ALL ||
    status !== ALL ||
    type !== ALL ||
    appFilter !== ALL;
  const columns = 7 + (showDistrict ? 1 : 0);
  const firstUse = clubs?.length === 0 && !filtersOn;

  function clearFilters() {
    setQuery("");
    setDistrictId(ALL);
    setStatus(ALL);
    setType(ALL);
    setAppFilter(ALL);
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Chapters"
        description={
          districts.length === 1
            ? `Chapters in ${districts[0].name} district`
            : "Chapters in every district"
        }
        actions={
          districts.length > 0 ? (
            <Button asChild>
              <Link href="/chapters/new/">
                <PlusIcon />
                Create chapter
              </Link>
            </Button>
          ) : null
        }
      />

      <FormError message={loadError} />

      {needLeader.length > 0 ? (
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
              {needLeader.length}{" "}
              {needLeader.length === 1 ? "chapter has" : "chapters have"} no
              leader
            </span>
          </button>
          {stripOpen ? (
            <ul className="divide-y border-t">
              {needLeader.map((c) => (
                <li key={c.id} className="flex items-center gap-3 px-6 py-3">
                  <span className="flex size-9 items-center justify-center rounded-sm bg-muted text-icon-subtle">
                    <UserXIcon className="size-5" />
                  </span>
                  <span className="flex-1">
                    <span className="block text-body-md-strong text-contrast">
                      {c.name}
                    </span>
                    <span className="block text-body-sm text-muted-foreground">
                      {c.district.name} · no leader yet
                    </span>
                  </span>
                  <Link
                    href={`/chapters/view/?id=${c.id}`}
                    className="flex items-center gap-1 text-body-sm-strong text-link hover:underline"
                  >
                    Assign leader
                    <ChevronRightIcon className="size-4" />
                  </Link>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {firstUse ? (
        <div className="rounded-md border bg-card px-6 py-16 text-center">
          <Building2Icon className="mx-auto mb-3 size-8 text-icon-subtle" />
          <p className="text-heading-sm text-contrast">No chapters yet</p>
          <p className="mx-auto mt-1 max-w-[420px] text-body-md text-muted-foreground">
            {districts.length === 0
              ? "There are no districts yet. The national team creates districts first."
              : "Create the first chapter. Volunteers can join it from the app as soon as it's created."}
          </p>
          {districts.length > 0 ? (
            <Button asChild className="mt-6">
              <Link href="/chapters/new/">
                <PlusIcon />
                Create chapter
              </Link>
            </Button>
          ) : null}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap gap-3">
            <div className="relative min-w-[240px] flex-1">
              <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-icon-subtle" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search chapters"
                style={{ paddingLeft: 48 }}
                aria-label="Search chapters"
              />
            </div>
            {showDistrict ? (
              <div className="w-[190px]">
                <Select value={districtId} onValueChange={setDistrictId}>
                  <SelectTrigger aria-label="District">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All districts</SelectItem>
                    {districts.map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="w-[160px]">
              <Select value={type} onValueChange={setType}>
                <SelectTrigger aria-label="Type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All types</SelectItem>
                  <SelectItem value="DISTRICT">District</SelectItem>
                  <SelectItem value="UNIVERSITY">University</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="w-[170px]">
              <Select value={status} onValueChange={setStatus}>
                <SelectTrigger aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>All statuses</SelectItem>
                  <SelectItem value="ACTIVE">Active</SelectItem>
                  <SelectItem value="DEACTIVATED">Deactivated</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="w-[190px]">
              <Select value={appFilter} onValueChange={setAppFilter}>
                <SelectTrigger aria-label="In the app">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL}>In app: all</SelectItem>
                  <SelectItem value="SHOWN">Shown in app</SelectItem>
                  <SelectItem value="HIDDEN">Hidden from app</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="overflow-hidden rounded-md border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Chapter</TableHead>
                  {showDistrict ? <TableHead>District</TableHead> : null}
                  <TableHead>Type</TableHead>
                  <TableHead>Volunteers</TableHead>
                  <TableHead>Leaders</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>In app</TableHead>
                  <TableHead className="pr-6 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {clubs === null && !loadError
                  ? Array.from({ length: 4 }).map((_, i) => (
                      <TableRow key={i}>
                        <TableCell colSpan={columns} className="px-6 py-4">
                          <Skeleton className="h-8 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  : null}
                {clubs?.length === 0 && filtersOn ? (
                  <TableRow>
                    <TableCell colSpan={columns} className="py-16 text-center">
                      <p className="text-heading-sm text-contrast">
                        No matches
                      </p>
                      <p className="mt-1 text-body-md text-muted-foreground">
                        Try another name, or clear the filters.
                      </p>
                      <Button
                        variant="link"
                        className="mt-3"
                        onClick={clearFilters}
                      >
                        Clear search
                      </Button>
                    </TableCell>
                  </TableRow>
                ) : null}
                {clubs?.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="py-4 pl-6 whitespace-normal">
                      <Link
                        href={`/chapters/view/?id=${c.id}`}
                        className="text-body-md-strong text-contrast hover:underline"
                      >
                        {c.name}
                      </Link>
                      {c.university && c.university !== c.name ? (
                        <p className="text-body-sm text-muted-foreground">
                          {c.university}
                        </p>
                      ) : null}
                    </TableCell>
                    {showDistrict ? (
                      <TableCell className="text-body-md">
                        {c.district.name}
                      </TableCell>
                    ) : null}
                    <TableCell className="text-body-md">
                      {chapterTypeLabel(c.type)}
                    </TableCell>
                    <TableCell className="text-body-md">
                      {c.volunteerCount}
                    </TableCell>
                    <TableCell className="text-body-md">
                      {c.leaderCount === 0 ? (
                        <span className="rounded-full border border-dashed border-control px-2.5 py-1 text-label-tag text-contrast uppercase">
                          No leader
                        </span>
                      ) : (
                        c.leaderCount
                      )}
                    </TableCell>
                    <TableCell>
                      <ChapterStatusBadge status={c.status} />
                    </TableCell>
                    <TableCell className="text-body-md">
                      {inApp(c) ? (
                        "Shown"
                      ) : (
                        <span className="text-muted-foreground">Hidden</span>
                      )}
                    </TableCell>
                    <TableCell className="pr-6 text-right">
                      <Link
                        href={`/chapters/view/?id=${c.id}`}
                        className="inline-flex items-center gap-1 text-body-sm-strong text-link hover:underline"
                      >
                        View
                        <ChevronRightIcon className="size-4" />
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </>
      )}
    </div>
  );
}
