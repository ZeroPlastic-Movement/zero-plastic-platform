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
import { toast } from "sonner";
import {
  ChapterStatusBadge,
  chapterTypeLabel,
} from "@/components/chapter-badges";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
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

const ALL = "ALL";

/** What Volunteers see in the app's club list: deactivated chapters are never there. */
function inApp(c: ClubListItem) {
  return c.status === "ACTIVE" && c.shownInApp;
}

/** Only active university clubs can be switched; district clubs are always shown. */
function canSwitch(c: ClubListItem) {
  return c.type === "UNIVERSITY" && c.status === "ACTIVE";
}

export function ChaptersList() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const allowed = user ? canManageChapters(user) : false;

  const superAdmin = Boolean(user?.isSuperAdmin);

  const [loaded, setLoaded] = useState<ClubListItem[] | null>(null);
  const [appFilter, setAppFilter] = useState(ALL);
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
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
  const switchable = superAdmin ? (clubs ?? []).filter(canSwitch) : [];
  // Only clubs still in the list count as selected.
  const picked = switchable.filter((c) => selected.includes(c.id));

  async function setShown(targets: ClubListItem[], shown: boolean) {
    const ids = targets.map((c) => c.id);
    setSaving(true);
    try {
      await api("/portal/clubs/shown-in-app", {
        method: "PUT",
        body: { clubIds: ids, shown },
      });
      setLoaded(
        (list) =>
          list?.map((c) =>
            ids.includes(c.id) ? { ...c, shownInApp: shown } : c,
          ) ?? null,
      );
      setSelected([]);
      const what =
        targets.length === 1 ? targets[0].name : `${targets.length} clubs`;
      toast.success(
        shown
          ? `${what} can now be seen in the app`
          : `${what} hidden from the app`,
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  if (!allowed) return null;

  const showDistrict = districts.length > 1;
  const filtersOn =
    Boolean(debounced) ||
    districtId !== ALL ||
    status !== ALL ||
    type !== ALL ||
    appFilter !== ALL;
  const columns = 7 + (showDistrict ? 1 : 0) + (superAdmin ? 1 : 0);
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

          {superAdmin ? (
            <div className="sticky top-3 z-10 flex min-h-[72px] flex-wrap items-center justify-between gap-3 rounded-md border bg-card px-6 py-3">
              <p className="text-body-md">
                {picked.length > 0
                  ? `${picked.length} university ${picked.length === 1 ? "club" : "clubs"} selected`
                  : "Tick university clubs to show or hide them in the app together. District clubs are always shown."}
              </p>
              {picked.length > 0 ? (
                <div className="flex flex-wrap gap-3">
                  <Button
                    variant="outline"
                    disabled={saving}
                    onClick={() => void setShown(picked, false)}
                  >
                    Hide from app
                  </Button>
                  <Button
                    disabled={saving}
                    onClick={() => void setShown(picked, true)}
                  >
                    Show in app
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="overflow-hidden rounded-md border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  {superAdmin ? (
                    <TableHead className="w-10 pl-6">
                      <Checkbox
                        aria-label="Select all university clubs in this list"
                        disabled={switchable.length === 0 || saving}
                        checked={
                          switchable.length > 0 &&
                          picked.length === switchable.length
                        }
                        onCheckedChange={(on) =>
                          setSelected(
                            on === true ? switchable.map((c) => c.id) : [],
                          )
                        }
                      />
                    </TableHead>
                  ) : null}
                  <TableHead className={superAdmin ? "" : "pl-6"}>
                    Chapter
                  </TableHead>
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
                    {superAdmin ? (
                      <TableCell className="pl-6">
                        {canSwitch(c) ? (
                          <Checkbox
                            aria-label={`Select ${c.name}`}
                            disabled={saving}
                            checked={selected.includes(c.id)}
                            onCheckedChange={(on) =>
                              setSelected((ids) =>
                                on === true
                                  ? [...ids, c.id]
                                  : ids.filter((id) => id !== c.id),
                              )
                            }
                          />
                        ) : null}
                      </TableCell>
                    ) : null}
                    <TableCell
                      className={`py-4 whitespace-normal ${superAdmin ? "" : "pl-6"}`}
                    >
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
                      {superAdmin && canSwitch(c) ? (
                        <Switch
                          aria-label={`Show ${c.name} in the app`}
                          checked={c.shownInApp}
                          disabled={saving}
                          onCheckedChange={(on) => void setShown([c], on)}
                        />
                      ) : inApp(c) ? (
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
