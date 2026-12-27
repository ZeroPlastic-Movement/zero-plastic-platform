"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ChevronRightIcon,
  PlusIcon,
  SchoolIcon,
  SearchIcon,
} from "lucide-react";
import { toast } from "sonner";
import { ChapterStatusBadge } from "@/components/chapter-badges";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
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
import { api, errorMessage } from "@/lib/api";
import { canManageChapters } from "@/lib/access";
import { useAuth } from "@/lib/auth";
import { useClubSide } from "@/lib/club-side";
import { CLUB_READY_AT } from "@/lib/clubs";
import { CLUB_SIDES_CHANGED } from "@/lib/events";
import type { ClubListItem, ClubType, SchoolSuggestion } from "@/lib/types";
import { cn } from "@/lib/utils";

const ALL = "ALL";

type Tab = "ACTIVE" | "PENDING" | "DEACTIVATED";
type Kind = typeof ALL | ClubType;
type Sort = "VOLUNTEERS" | "NAME";

const TABS: { key: Tab; title: string; hint: string }[] = [
  { key: "ACTIVE", title: "Active clubs", hint: "Performing clubs you manage" },
  {
    key: "PENDING",
    title: "Pending clubs",
    hint: "Volunteers can join, not performing yet",
  },
  { key: "DEACTIVATED", title: "Deactivated", hint: "Closed to Volunteers" },
];

const KINDS: { key: Kind; label: string }[] = [
  { key: ALL, label: "All" },
  { key: "UNIVERSITY", label: "Universities" },
  { key: "SCHOOL", label: "Schools" },
  { key: "DISTRICT", label: "Districts" },
];

function tabOf(c: ClubListItem): Tab {
  if (c.status !== "ACTIVE") return "DEACTIVATED";
  return c.performing ? "ACTIVE" : "PENDING";
}

const isReady = (c: ClubListItem) => c.volunteerCount >= CLUB_READY_AT;

/**
 * The Chapters page of District Directors and above: active clubs apart from the pending ones.
 * Only the super admin can move a club between them, or show and hide it in the app.
 */
export function ChaptersList() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const { side } = useClubSide();
  const allowed = user ? canManageChapters(user) : false;
  const admin = user?.isSuperAdmin ?? false;
  const [clubs, setClubs] = useState<ClubListItem[] | null>(null);
  const [schools, setSchools] = useState<SchoolSuggestion[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [pickedTab, setPickedTab] = useState<Tab | null>(null);
  const [kind, setKind] = useState<Kind>(ALL);
  const [districtId, setDistrictId] = useState(params.get("districtId") ?? ALL);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("VOLUNTEERS");
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    api<ClubListItem[]>("/portal/clubs")
      .then(setClubs)
      .catch((err) => setLoadError(errorMessage(err)));
    // Schools students asked for. The list still works without them.
    api<SchoolSuggestion[]>("/portal/school-suggestions")
      .then(setSchools)
      .catch(() => undefined);
  }, [allowed]);

  const districts = useMemo(
    () =>
      [...new Map((clubs ?? []).map((c) => [c.district.id, c.district]))]
        .map(([, d]) => d)
        .sort((a, b) => a.name.localeCompare(b.name)),
    [clubs],
  );

  const inDistrict = (clubs ?? []).filter(
    (c) => districtId === ALL || c.district.id === districtId,
  );
  const count = (t: Tab) => inDistrict.filter((c) => tabOf(c) === t).length;
  // Opens on the side chosen in the top bar, or on pending clubs when there is nothing active to show.
  const tab =
    pickedTab ??
    (side === "pending" ||
    (clubs && count("ACTIVE") === 0 && count("PENDING") > 0)
      ? "PENDING"
      : "ACTIVE");
  const inTab = inDistrict.filter((c) => tabOf(c) === tab);
  const q = query.trim().toLowerCase();
  const list = inTab
    .filter(
      (c) =>
        (kind === ALL || c.type === kind) &&
        (!q ||
          c.name.toLowerCase().includes(q) ||
          (c.university ?? "").toLowerCase().includes(q)),
    )
    .sort(
      (a, b) =>
        (sort === "VOLUNTEERS" ? b.volunteerCount - a.volunteerCount : 0) ||
        a.name.localeCompare(b.name),
    );
  // Schools students asked for that have no club yet: listed under Schools, and found by search.
  const asked =
    tab === "DEACTIVATED"
      ? []
      : schools.filter(
          (s) => districtId === ALL || s.district.id === districtId,
        );
  const askedRows = asked.filter(
    (s) =>
      (kind === "SCHOOL" || (kind === ALL && q)) &&
      s.name.toLowerCase().includes(q),
  );
  // Only clubs still in the list count as selected.
  const picked = list.filter((c) => selected.includes(c.id));
  const canTick = admin && tab !== "DEACTIVATED";
  const noLeader =
    tab === "ACTIVE" ? inTab.filter((c) => c.needsLeader).length : 0;
  const filtersOn = Boolean(q) || kind !== ALL || districtId !== ALL;
  const tabs = TABS.filter(
    (t) => t.key !== "DEACTIVATED" || count(t.key) > 0 || tab === t.key,
  );
  const columns = canTick ? 7 : 6;

  function openTab(t: Tab) {
    setPickedTab(t);
    setSelected([]);
  }

  async function save(
    targets: ClubListItem[],
    path: string,
    body: Record<string, boolean>,
    change: Partial<ClubListItem>,
    done: (what: string) => string,
  ) {
    const ids = targets.map((c) => c.id);
    setSaving(true);
    try {
      await api(path, { method: "PUT", body: { clubIds: ids, ...body } });
      // Stay on this tab, so making the first club active doesn't jump away from the pending list.
      setPickedTab(tab);
      setClubs(
        (all) =>
          all?.map((c) => (ids.includes(c.id) ? { ...c, ...change } : c)) ??
          null,
      );
      setSelected([]);
      window.dispatchEvent(new Event(CLUB_SIDES_CHANGED));
      toast.success(
        done(
          targets.length === 1 ? targets[0].name : `${targets.length} clubs`,
        ),
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setSaving(false);
    }
  }

  const setPerforming = (targets: ClubListItem[], performing: boolean) =>
    void save(
      targets,
      "/portal/clubs/performing",
      { performing },
      { performing },
      (what) =>
        performing
          ? `${what} moved to Active clubs`
          : `${what} moved to Pending clubs. Volunteers can still join.`,
    );

  const setShown = (targets: ClubListItem[], shown: boolean) =>
    void save(
      targets,
      "/portal/clubs/shown-in-app",
      { shown },
      { shownInApp: shown },
      (what) =>
        shown
          ? `${what} can now be seen in the app`
          : `${what} hidden from the app`,
    );

  // District clubs are always shown in the app.
  const canHide = picked.every((c) => c.type !== "DISTRICT");

  if (!allowed) return null;

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Chapters"
        description={
          admin
            ? "Only you, the super admin, can make a club active or pending"
            : districts.length === 1
              ? `Chapters in ${districts[0].name} district`
              : "Chapters in your districts"
        }
        actions={
          <Button asChild>
            <Link href="/chapters/new/">
              <PlusIcon />
              Create chapter
            </Link>
          </Button>
        }
      />

      <FormError message={loadError} />

      {schools.length > 0 ? (
        <Link
          href="/chapters/schools/"
          className="flex items-center gap-4 rounded-md border border-control bg-accent px-6 py-4 hover:border-primary"
        >
          <SchoolIcon className="size-6 shrink-0 text-contrast" />
          <span className="flex-1">
            <span className="block text-body-md-strong text-contrast">
              {schools.length === 1
                ? "1 school is waiting for a club"
                : `${schools.length} schools are waiting for a club`}
            </span>
            <span className="block text-body-sm text-muted-foreground">
              Students typed these school names when they signed up.
            </span>
          </span>
          <ChevronRightIcon className="size-5 shrink-0" />
        </Link>
      ) : null}

      <div
        className={cn(
          "grid gap-4",
          tabs.length > 2 ? "md:grid-cols-3" : "md:grid-cols-2",
        )}
      >
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-pressed={tab === t.key}
            onClick={() => openTab(t.key)}
            className={cn(
              "rounded-md border bg-card px-6 py-4 text-left transition-colors",
              tab === t.key
                ? "border-primary ring-1 ring-primary"
                : "hover:border-control",
            )}
          >
            <span className="flex items-baseline justify-between gap-3">
              <span className="text-heading-sm text-contrast">{t.title}</span>
              <span className="text-heading-lg text-contrast">
                {clubs ? count(t.key) : "–"}
              </span>
            </span>
            <span className="block text-body-sm text-muted-foreground">
              {t.hint}
              {t.key === "ACTIVE" && noLeader > 0
                ? ` · ${noLeader} without a leader`
                : ""}
            </span>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-[240px] flex-1">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-icon-subtle" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search clubs"
            style={{ paddingLeft: 48 }}
            aria-label="Search clubs"
          />
        </div>
        <div className="flex gap-2" role="group" aria-label="Type of club">
          {KINDS.map((k) => (
            <button
              key={k.key}
              type="button"
              aria-pressed={kind === k.key}
              onClick={() => setKind(k.key)}
              className={cn(
                "rounded-full border px-4 py-2 text-body-sm-strong whitespace-nowrap transition-colors",
                kind === k.key
                  ? "border-sidebar bg-sidebar text-sidebar-foreground"
                  : "bg-card text-contrast hover:border-control",
              )}
            >
              {k.label} (
              {inTab.filter((c) => k.key === ALL || c.type === k.key).length +
                (k.key === "SCHOOL" ? asked.length : 0)}
              )
            </button>
          ))}
        </div>
        {districts.length > 1 ? (
          <div className="w-[170px]">
            <Select value={districtId} onValueChange={setDistrictId}>
              <SelectTrigger aria-label="District">
                <SelectValue placeholder="All districts" />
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
        <div className="w-[180px]">
          <Select value={sort} onValueChange={(v) => setSort(v as Sort)}>
            <SelectTrigger aria-label="Sort by">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="VOLUNTEERS">Most Volunteers</SelectItem>
              <SelectItem value="NAME">Name, A to Z</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {picked.length > 0 ? (
        <div className="sticky top-19 z-10 flex min-h-[72px] flex-wrap items-center justify-between gap-3 rounded-md border bg-card px-6 py-3">
          <p className="text-body-md">
            {picked.length} {picked.length === 1 ? "club" : "clubs"} selected
          </p>
          <div className="flex flex-wrap gap-3">
            {canHide ? (
              <>
                <Button
                  variant="outline"
                  disabled={saving}
                  onClick={() => setShown(picked, false)}
                >
                  Hide from app
                </Button>
                <Button
                  variant="outline"
                  disabled={saving}
                  onClick={() => setShown(picked, true)}
                >
                  Show in app
                </Button>
              </>
            ) : null}
            <Button
              disabled={saving}
              onClick={() => setPerforming(picked, tab === "PENDING")}
            >
              {tab === "PENDING" ? "Make active" : "Move to pending"}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="overflow-hidden rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              {canTick ? (
                <TableHead className="w-10 pl-6">
                  <Checkbox
                    aria-label="Select all clubs in this list"
                    disabled={list.length === 0 || saving}
                    checked={list.length > 0 && picked.length === list.length}
                    onCheckedChange={(on) =>
                      setSelected(on === true ? list.map((c) => c.id) : [])
                    }
                  />
                </TableHead>
              ) : null}
              <TableHead className={canTick ? "" : "pl-6"}>Chapter</TableHead>
              <TableHead>District</TableHead>
              <TableHead>
                {tab === "PENDING" ? "Volunteers so far" : "Volunteers"}
              </TableHead>
              <TableHead>Leaders</TableHead>
              <TableHead>
                {tab === "DEACTIVATED" ? "Status" : "In app"}
              </TableHead>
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
            {clubs && list.length === 0 && askedRows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={columns} className="py-16 text-center">
                  <p className="text-heading-sm text-contrast">
                    {filtersOn ? "No matches" : "No clubs here yet"}
                  </p>
                  <p className="mt-1 text-body-md whitespace-normal text-muted-foreground">
                    {filtersOn
                      ? "Try another name, or clear the filters."
                      : tab === "ACTIVE" && !admin
                        ? "The super admin marks the clubs that are performing as active."
                        : tab === "ACTIVE"
                          ? "Open Pending clubs, tick the clubs that are performing, and press Make active."
                          : "Every club is active."}
                  </p>
                  {filtersOn ? (
                    <Button
                      variant="link"
                      className="mt-3"
                      onClick={() => {
                        setQuery("");
                        setKind(ALL);
                        setDistrictId(ALL);
                      }}
                    >
                      Clear filters
                    </Button>
                  ) : null}
                </TableCell>
              </TableRow>
            ) : null}
            {askedRows.map((s) => (
              <TableRow key={s.id}>
                {canTick ? <TableCell className="pl-6" /> : null}
                <TableCell
                  className={cn(
                    "py-4 whitespace-normal",
                    canTick ? "" : "pl-6",
                  )}
                >
                  <Link
                    href="/chapters/schools/"
                    className="text-body-md-strong text-contrast hover:underline"
                  >
                    {s.name}
                  </Link>
                  <p className="text-body-sm text-muted-foreground">
                    Suggested by a student, no club yet
                  </p>
                </TableCell>
                <TableCell className="text-body-md">
                  {s.district.name}
                </TableCell>
                <TableCell className="text-body-md">
                  {s.studentCount} waiting
                </TableCell>
                <TableCell className="text-body-md">–</TableCell>
                <TableCell className="text-body-md">–</TableCell>
                <TableCell className="pr-6 text-right">
                  <Link
                    href="/chapters/schools/"
                    className="inline-flex items-center gap-1 text-body-sm-strong text-link hover:underline"
                  >
                    Review
                    <ChevronRightIcon className="size-4" />
                  </Link>
                </TableCell>
              </TableRow>
            ))}
            {list.map((c) => (
              <TableRow key={c.id}>
                {canTick ? (
                  <TableCell className="pl-6">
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
                  </TableCell>
                ) : null}
                <TableCell
                  className={cn(
                    "py-4 whitespace-normal",
                    canTick ? "" : "pl-6",
                  )}
                >
                  <Link
                    href={`/chapters/view/?id=${c.id}`}
                    className="text-body-md-strong text-contrast hover:underline"
                  >
                    {c.name}
                  </Link>
                </TableCell>
                <TableCell className="text-body-md">
                  {c.district.name}
                </TableCell>
                <TableCell className="text-body-md">
                  {tab === "PENDING" ? <Progress club={c} /> : c.volunteerCount}
                </TableCell>
                <TableCell className="text-body-md">
                  {tab === "ACTIVE" && c.leaderCount === 0 ? (
                    <span className="rounded-full border border-dashed border-control px-2.5 py-1 text-label-tag text-contrast uppercase">
                      No leader
                    </span>
                  ) : (
                    c.leaderCount
                  )}
                </TableCell>
                <TableCell className="text-body-md">
                  {tab === "DEACTIVATED" ? (
                    <ChapterStatusBadge status={c.status} />
                  ) : admin && c.type !== "DISTRICT" ? (
                    <Switch
                      aria-label={`Show ${c.name} in the app`}
                      checked={c.shownInApp}
                      disabled={saving}
                      onCheckedChange={(on) => setShown([c], on)}
                    />
                  ) : (
                    <>{c.shownInApp ? "Shown" : "Hidden"}</>
                  )}
                </TableCell>
                <TableCell className="pr-6 text-right">
                  {admin && tab === "PENDING" ? (
                    <Button
                      size="sm"
                      variant={isReady(c) ? "default" : "outline"}
                      disabled={saving}
                      aria-label={`Make ${c.name} active`}
                      onClick={() => setPerforming([c], true)}
                    >
                      Make active
                    </Button>
                  ) : (
                    <Link
                      href={`/chapters/view/?id=${c.id}`}
                      className="inline-flex items-center gap-1 text-body-sm-strong text-link hover:underline"
                    >
                      View
                      <ChevronRightIcon className="size-4" />
                    </Link>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

/** How close a pending club is to having enough Volunteers. */
function Progress({ club }: { club: ClubListItem }) {
  const share = Math.min(100, (club.volunteerCount / CLUB_READY_AT) * 100);
  return (
    <div className="flex items-center gap-3">
      <span
        aria-hidden
        className="h-2 w-[90px] shrink-0 overflow-hidden rounded-full bg-muted"
      >
        <span
          className="block h-full rounded-full bg-primary"
          style={{ width: `${share}%` }}
        />
      </span>
      <span className="whitespace-nowrap">
        {isReady(club)
          ? club.volunteerCount
          : `${club.volunteerCount} of ${CLUB_READY_AT}`}
      </span>
      {isReady(club) ? <Badge data-tone="brand">Ready</Badge> : null}
    </div>
  );
}
