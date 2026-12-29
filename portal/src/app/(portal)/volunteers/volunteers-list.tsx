"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  BadgeCheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  DownloadIcon,
  EyeIcon,
  SearchIcon,
  UsersIcon,
  XIcon,
} from "lucide-react";
import { toast } from "sonner";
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
import {
  StudentVerifyBadge,
  VerifiedBadge,
  VolunteerAvatar,
  VolunteerStatusBadge,
  formatDate,
  studentVerifyLabel,
  volunteerName,
  volunteerStatusLabel,
} from "@/components/volunteer-badges";
import {
  canManageChapters,
  canSeeVolunteers,
  clubIds,
  isNational,
} from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { downloadCsv } from "@/lib/csv";
import type {
  ClubListItem,
  ClubVolunteer,
  ClubVolunteerPage,
} from "@/lib/types";
import { AllVolunteers } from "./all-volunteers";
import { ALL_CLUBS, ClubPicker, clubListHref } from "./club-picker";
import { Metric } from "./metric";
import {
  ANY_VERIFIED,
  VerifiedFilter,
  verifiedParam,
} from "./verified-filter";
import {
  QuickViewDialog,
  RejectDialog,
  RejectStudentIdDialog,
  VerifyStudentDialog,
  runVolunteerAction,
} from "./volunteer-dialogs";

const IN_CHAPTER = "IN_CHAPTER";
const ALL_STUDENTS = "ALL";

const VERIFY_OPTIONS = [
  { value: ALL_STUDENTS, label: "All students" },
  { value: "VERIFIED", label: "Verified students" },
  { value: "WAITING", label: "Student ID to check" },
  { value: "NOT_VERIFIED", label: "Student not verified" },
  { value: "REJECTED", label: "Sent back" },
];
const PAGE_SIZE = 25;

const STATUS_OPTIONS = [
  { value: IN_CHAPTER, label: "In the chapter" },
  { value: "ACTIVE", label: "Active" },
  { value: "SUSPENDED", label: "Suspended" },
  { value: "REMOVED", label: "Removed" },
  { value: "LEFT", label: "Left" },
  { value: "REJECTED", label: "Rejected" },
];

function volunteersPath(
  clubId: string,
  params: Record<string, string | number | undefined>,
) {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params))
    if (v !== undefined && v !== "") qs.set(k, String(v));
  return `/portal/clubs/${clubId}/volunteers${qs.size ? `?${qs}` : ""}`;
}

export function VolunteersList() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const allowed = user ? canSeeVolunteers(user) : false;

  const [clubs, setClubs] = useState<ClubListItem[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [status, setStatus] = useState(IN_CHAPTER);
  // University chapters: filter by student profile verification.
  const [verify, setVerify] = useState(params.get("verify") ?? ALL_STUDENTS);
  const [verified, setVerified] = useState(ANY_VERIFIED);
  const [idsWaiting, setIdsWaiting] = useState<ClubVolunteer[]>([]);
  const [verifying, setVerifying] = useState<ClubVolunteer | null>(null);
  const [notVerifying, setNotVerifying] = useState<ClubVolunteer | null>(null);
  const [page, setPage] = useState(1);
  const [list, setList] = useState<ClubVolunteerPage | null>(null);
  const [pending, setPending] = useState<ClubVolunteer[]>([]);
  const [counts, setCounts] = useState<{
    total: number;
    active: number;
    closeToNextLevel: number;
  } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [stripOpen, setStripOpen] = useState(false);
  const [quickView, setQuickView] = useState<ClubVolunteer | null>(null);
  const [rejecting, setRejecting] = useState<ClubVolunteer | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    if (user && !allowed) router.replace("/dashboard/");
  }, [user, allowed, router]);

  useEffect(() => {
    if (!allowed) return;
    api<ClubListItem[]>("/portal/clubs")
      .then(setClubs)
      .catch((err) => setLoadError(errorMessage(err)));
  }, [allowed]);

  // Shown: the club in the link. Without one, the national team and District Directors
  // see all the clubs of the chosen side together, and club leaders see their own club.
  const requested = params.get("clubId");
  const own = user ? clubIds(user) : [];
  const linked = clubs?.find((c) => c.id === requested);
  const opensOnAll = user ? canManageChapters(user) : false;
  const showAll =
    requested === ALL_CLUBS ||
    (opensOnAll && (!requested || (clubs !== null && !linked)));
  const club = showAll
    ? null
    : (linked ??
      clubs?.find((c) => own.includes(c.id)) ??
      clubs?.[0] ??
      null);
  const clubId = club?.id ?? null;
  const university = club?.type === "UNIVERSITY";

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
    api<ClubVolunteerPage>(
      volunteersPath(clubId, {
        q: debounced,
        status: status === IN_CHAPTER ? undefined : status,
        verify: university && verify !== ALL_STUDENTS ? verify : undefined,
        verified: verifiedParam(verified),
        page,
        pageSize: PAGE_SIZE,
      }),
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
  }, [clubId, university, debounced, status, verify, verified, page, reloadKey]);

  useEffect(() => {
    if (!clubId) return;
    let stale = false;
    const one = (s?: string) =>
      api<ClubVolunteerPage>(
        volunteersPath(clubId, { status: s, pageSize: 1 }),
      );
    Promise.all([
      one().then((r) => r.total),
      one("ACTIVE").then((r) => r.total),
      one().then((r) => r.closeToNextLevel),
      university
        ? api<ClubVolunteerPage>(
            volunteersPath(clubId, { status: "PENDING", pageSize: 100 }),
          ).then((r) => r.items)
        : Promise.resolve([] as ClubVolunteer[]),
      university
        ? api<ClubVolunteerPage>(
            volunteersPath(clubId, { verify: "WAITING", pageSize: 100 }),
          ).then((r) => r.items)
        : Promise.resolve([] as ClubVolunteer[]),
    ])
      .then(([total, active, closeToNextLevel, waiting, ids]) => {
        if (stale) return;
        setCounts({ total, active, closeToNextLevel });
        setPending(waiting);
        setIdsWaiting(ids);
      })
      .catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [clubId, university, reloadKey]);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  function pickChapter(id: string) {
    setList(null);
    setCounts(null);
    setPending([]);
    setIdsWaiting([]);
    setPage(1);
    setQuery("");
    setStatus(IN_CHAPTER);
    setVerify(ALL_STUDENTS);
    setVerified(ANY_VERIFIED);
    setStripOpen(false);
    router.replace(clubListHref(id));
  }

  async function approve(v: ClubVolunteer) {
    if (!clubId) return;
    setBusy(true);
    try {
      await runVolunteerAction(clubId, v, "approve");
      setQuickView(null);
      reload();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function exportCsv() {
    if (!clubId || !club) return;
    setExporting(true);
    try {
      const rows: ClubVolunteer[] = [];
      for (let p = 1; ; p++) {
        const res = await api<ClubVolunteerPage>(
          volunteersPath(clubId, {
            q: debounced,
            status: status === IN_CHAPTER ? undefined : status,
            verify: university && verify !== ALL_STUDENTS ? verify : undefined,
        verified: verifiedParam(verified),
            page: p,
            pageSize: 100,
          }),
        );
        rows.push(...res.items);
        if (rows.length >= res.total || res.items.length === 0) break;
      }
      const header = [
        "Name",
        "Volunteer number",
        "Email",
        "Phone",
        "Status",
        "Verified",
        "Volunteer since",
        "Joined club",
        "Points",
        "Level",
        "Faculty",
        "Year",
        "University email",
        "Student profile",
        "Student ID",
      ];
      downloadCsv(
        `${club.name.replace(/[^\w-]+/g, "-")}-volunteers.csv`,
        header,
        rows.map((v) => [
          v.name ?? "",
          v.volunteerNumber ?? "",
          v.email ?? "",
          v.phone ?? "",
          volunteerStatusLabel(v.status),
          v.verified ? "Verified" : "Unverified",
          (v.volunteerSince ?? v.joinedAt)?.slice(0, 10) ?? "",
          v.joinedAt ? v.joinedAt.slice(0, 10) : "",
          String(v.points ?? 0),
          v.level ?? "",
          v.faculty ?? "",
          v.studyYear?.toString() ?? "",
          v.universityEmail ?? "",
          university && v.verifyStatus ? studentVerifyLabel(v.verifyStatus) : "",
          v.studentId ?? "",
        ]),
      );
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setExporting(false);
    }
  }

  if (!allowed) return null;

  if (clubs && clubs.length === 0) {
    return (
      <div className="mx-auto max-w-[1100px] space-y-6">
        <PageHeader title="Volunteers" />
        <div className="rounded-md border bg-card px-6 py-16 text-center">
          <UsersIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
          <p className="text-heading-sm text-contrast">No chapter yet</p>
          <p className="mx-auto mt-1 max-w-[420px] text-body-md text-muted-foreground">
            Volunteers show here once you lead a chapter or there&apos;s a
            chapter in your district.
          </p>
        </div>
      </div>
    );
  }

  if (showAll && user) {
    return (
      <AllVolunteers
        // Search, status and page start again when the picker changes the clubs.
        key={requested}
        clubs={clubs}
        national={isNational(user)}
        oldApp={opensOnAll}
        everyClub={requested === ALL_CLUBS}
        onPickClub={pickChapter}
      />
    );
  }

  const filtersOn =
    Boolean(debounced) ||
    status !== IN_CHAPTER ||
    verified !== ANY_VERIFIED ||
    (university && verify !== ALL_STUDENTS);
  const pages = list ? Math.max(1, Math.ceil(list.total / PAGE_SIZE)) : 1;
  const emptyChapter = list?.total === 0 && !filtersOn;

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Volunteers"
        description={
          club ? `${club.name} · ${club.district.name} district` : " "
        }
        actions={
          <>
            {clubs && clubs.length > 1 && clubId ? (
              <ClubPicker
                clubs={clubs}
                value={clubId}
                onChange={pickChapter}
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
          </>
        }
      />

      <FormError message={loadError} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Metric label="Total volunteers" value={counts?.total} />
        <Metric label="Active volunteers" value={counts?.active} />
        <Metric label="Close to next level" value={counts?.closeToNextLevel} />
        {university ? (
          <Metric
            label="Student IDs to check"
            value={counts ? idsWaiting.length : undefined}
          />
        ) : null}
      </div>

      {university && idsWaiting.length > 0 ? (
        <section className="rounded-md border bg-card">
          <div className="px-6 py-4">
            <p className="text-body-md-strong text-contrast">
              {idsWaiting.length}{" "}
              {idsWaiting.length === 1 ? "student ID" : "student IDs"} to check
            </p>
            <p className="text-body-sm text-muted-foreground">
              Volunteers take part straight away. Verify a student before they
              download their certificate or recommendation letters, unless
              they are already a verified Volunteer. Students
              with a university email verify themselves.
            </p>
          </div>
          <ul className="divide-y border-t">
            {idsWaiting.map((v) => (
              <li
                key={v.membershipId}
                className="flex flex-wrap items-center gap-3 px-6 py-3"
              >
                <VolunteerAvatar name={v.name} photoUrl={v.photoUrl} verified={v.verified} size={36} />
                <span className="min-w-[180px] flex-1">
                  <Link
                    href={`/volunteers/view/?clubId=${clubId}&id=${v.membershipId}`}
                    className="block text-body-md-strong text-contrast hover:underline"
                  >
                    {volunteerName(v)}
                  </Link>
                  <span className="block text-body-sm text-muted-foreground">
                    {[
                      `Student ID ${v.studentId ?? "—"}`,
                      v.faculty,
                      v.studyYear ? `Year ${v.studyYear}` : null,
                      v.verifyAskedAt ? `Sent ${formatDate(v.verifyAskedAt)}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => setNotVerifying(v)}
                  disabled={busy}
                >
                  Don&apos;t verify
                </Button>
                <Button
                  size="sm"
                  onClick={() => setVerifying(v)}
                  disabled={busy}
                >
                  <BadgeCheckIcon />
                  Verify
                </Button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {university && pending.length > 0 ? (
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
              {pending.length}{" "}
              {pending.length === 1 ? "volunteer" : "volunteers"} waiting for
              approval
            </span>
          </button>
          {stripOpen ? (
            <ul className="divide-y border-t">
              {pending.map((v) => (
                <li
                  key={v.membershipId}
                  className="flex flex-wrap items-center gap-3 px-6 py-3"
                >
                  <VolunteerAvatar
                    name={v.name}
                    photoUrl={v.photoUrl}
                    verified={v.verified}
                    size={36}
                  />
                  <span className="min-w-[180px] flex-1">
                    <span className="block text-body-md-strong text-contrast">
                      {volunteerName(v)}
                    </span>
                    <span className="block text-body-sm text-muted-foreground">
                      {[
                        v.faculty,
                        v.studyYear ? `Year ${v.studyYear}` : null,
                        `Applied ${formatDate(v.requestedAt)}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </span>
                  </span>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => setQuickView(v)}
                  >
                    <EyeIcon />
                    Quick view
                  </Button>
                  <Button
                    variant="outline"
                    size="icon"
                    aria-label={`Reject ${volunteerName(v)}`}
                    onClick={() => setRejecting(v)}
                    disabled={busy}
                  >
                    <XIcon />
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => void approve(v)}
                    disabled={busy}
                  >
                    Approve
                  </Button>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      ) : null}

      {emptyChapter ? (
        <div className="rounded-md border bg-card px-6 py-16 text-center">
          <UsersIcon className="mx-auto mb-3 size-8 text-icon-subtle" />
          <p className="text-heading-sm text-contrast">No volunteers yet</p>
          <p className="mx-auto mt-1 max-w-[460px] text-body-md text-muted-foreground">
            {university
              ? "Volunteers join from the app and take part straight away. Students verify their student profile with a university email, or send you their student ID to check here."
              : "Volunteers join this chapter from the app, and show here straight away."}
          </p>
        </div>
      ) : (
        <>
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
                  {STATUS_OPTIONS.map((o) => (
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
            {university ? (
              <div className="w-[210px]">
                <Select
                  value={verify}
                  onValueChange={(v) => {
                    setVerify(v);
                    setPage(1);
                  }}
                >
                  <SelectTrigger aria-label="Student profile">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {VERIFY_OPTIONS.map((o) => (
                      <SelectItem key={o.value} value={o.value}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>

          <div className="overflow-hidden rounded-md border bg-card">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="pl-6">Volunteer</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Volunteer since</TableHead>
                  <TableHead>Points</TableHead>
                  <TableHead>Status</TableHead>
                  {university ? <TableHead>Student</TableHead> : null}
                  <TableHead className="pr-6 text-right">Action</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {list === null && !loadError
                  ? Array.from({ length: 4 }).map((_, i) => (
                      <TableRow key={i}>
                        <TableCell colSpan={university ? 7 : 6} className="px-6 py-4">
                          <Skeleton className="h-8 w-full" />
                        </TableCell>
                      </TableRow>
                    ))
                  : null}
                {list?.items.length === 0 && filtersOn ? (
                  <TableRow>
                    <TableCell colSpan={university ? 7 : 6} className="py-16 text-center">
                      <p className="text-heading-sm text-contrast">
                        No matches
                      </p>
                      <p className="mt-1 text-body-md text-muted-foreground">
                        Try another name, or clear the filters.
                      </p>
                      <Button
                        variant="link"
                        className="mt-3"
                        onClick={() => {
                          setQuery("");
                          setStatus(IN_CHAPTER);
                          setVerify(ALL_STUDENTS);
                          setVerified(ANY_VERIFIED);
                          setPage(1);
                        }}
                      >
                        Clear search
                      </Button>
                    </TableCell>
                  </TableRow>
                ) : null}
                {list?.items.map((v) => (
                  <TableRow key={v.membershipId}>
                    <TableCell className="py-3 pl-6">
                      <div className="flex items-center gap-3">
                        <VolunteerAvatar
                          name={v.name}
                          photoUrl={v.photoUrl}
                          verified={v.verified}
                          size={36}
                        />
                        <div className="min-w-0">
                          <Link
                            href={`/volunteers/view/?clubId=${clubId}&id=${v.membershipId}`}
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
                    <TableCell className="text-body-md">
                      {v.phone ?? "—"}
                    </TableCell>
                    <TableCell className="text-body-md">
                      {formatDate(v.volunteerSince ?? v.joinedAt)}
                    </TableCell>
                    <TableCell>
                      <p className="text-body-md text-contrast">
                        {(v.points ?? 0).toLocaleString()}
                      </p>
                      <p className="text-body-sm text-muted-foreground">
                        {v.level ?? ""}
                      </p>
                    </TableCell>
                    <TableCell>
                      <div className="flex flex-wrap gap-1.5">
                        <VolunteerStatusBadge status={v.status} />
                        <VerifiedBadge verified={!!v.verified} />
                      </div>
                    </TableCell>
                    {university ? (
                      <TableCell>
                        {v.verifyStatus ? (
                          <StudentVerifyBadge status={v.verifyStatus} />
                        ) : null}
                      </TableCell>
                    ) : null}
                    <TableCell className="pr-6 text-right">
                      <Link
                        href={`/volunteers/view/?clubId=${clubId}&id=${v.membershipId}`}
                        className="inline-flex items-center gap-1 text-body-sm-strong text-link hover:underline"
                      >
                        View profile
                        <ChevronRightIcon className="size-4" />
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>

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
        </>
      )}

      <QuickViewDialog
        volunteer={quickView}
        onOpenChange={(o) => !o && setQuickView(null)}
        onApprove={(v) => void approve(v)}
        onReject={(v) => {
          setQuickView(null);
          setRejecting(v);
        }}
        busy={busy}
      />
      {clubId ? (
        <VerifyStudentDialog
          clubId={clubId}
          volunteer={verifying}
          onOpenChange={(o) => !o && setVerifying(null)}
          onDone={reload}
        />
      ) : null}
      {clubId ? (
        <RejectStudentIdDialog
          clubId={clubId}
          volunteer={notVerifying}
          onOpenChange={(o) => !o && setNotVerifying(null)}
          onDone={reload}
        />
      ) : null}
      {clubId ? (
        <RejectDialog
          clubId={clubId}
          volunteer={rejecting}
          onOpenChange={(o) => !o && setRejecting(null)}
          onDone={reload}
        />
      ) : null}
    </div>
  );
}
