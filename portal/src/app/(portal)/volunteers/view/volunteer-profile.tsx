"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowRightLeftIcon,
  BadgeCheckIcon,
  BanIcon,
  CircleCheckIcon,
  CirclePauseIcon,
  InfoIcon,
  PlusCircleIcon,
  ShieldXIcon,
  UserMinusIcon,
} from "lucide-react";
import { Breadcrumb } from "@/components/breadcrumb";
import { FormError } from "@/components/form-error";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  StudentVerifyBadge,
  VerifiedBadge,
  VolunteerAvatar,
  VolunteerStatusBadge,
  formatDate,
  volunteerName,
} from "@/components/volunteer-badges";
import { isDistrictLevel } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { ReasonDialog } from "@/components/reason-dialog";
import type { VolunteerPosition, VolunteerProjectRole } from "@/lib/types";
import type {
  ClubVolunteerDetails,
  Verification,
  PointsHistoryItem,
  PointsOverview,
} from "@/lib/types";
import { ALL_CLUBS, SIDE_CLUBS, clubListHref } from "../club-picker";
import { PointsHistory, PointsSide } from "./volunteer-points";
import { FeedCard } from "./feed-card";
import { VolunteerGems } from "./volunteer-gems";
import { VolunteerOldAppTab } from "./volunteer-old-app";
import { GivePointsDialog } from "./give-points-dialog";
import {
  MoveDialog,
  RejectDialog,
  RejectStudentIdDialog,
  RemoveDialog,
  SuspendDialog,
  UnverifyStudentDialog,
  VerifyStudentDialog,
  runVolunteerAction,
} from "../volunteer-dialogs";

const VOLUNTEER_TYPE_LABEL = {
  SCHOOL_STUDENT: "School student",
  UNIVERSITY_STUDENT: "University student",
  PROFESSIONAL: "Professional",
  CORPORATE: "Corporate employee",
  OTHER: "Other",
} as const;

const TABS = ["profile", "points", "old-app", "gems"] as const;
type Tab = (typeof TABS)[number];

type Open =
  | null
  | "reject"
  | "suspend"
  | "remove"
  | "move"
  | "blacklist"
  | "points"
  | "verify"
  | "not-verify"
  | "unverify";

export function VolunteerProfile() {
  const { user } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const clubId = params.get("clubId") ?? "";
  const id = params.get("id") ?? "";
  // Back to the list the profile was opened from: all clubs, or this club.
  const listHref = clubListHref(
    [ALL_CLUBS, SIDE_CLUBS].find((v) => v === params.get("from")) ?? clubId,
  );

  const [v, setV] = useState<ClubVolunteerDetails | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState(false);
  const [points, setPoints] = useState<PointsOverview | null>(null);
  const [deleting, setDeleting] = useState<PointsHistoryItem | null>(null);
  const [pointsFailed, setPointsFailed] = useState(false);
  const [tab, setTab] = useState<Tab>(
    TABS.includes(params.get("tab") as Tab)
      ? (params.get("tab") as Tab)
      : "profile",
  );

  const load = useCallback(() => {
    if (!clubId || !id) {
      setError("This Volunteer link is incomplete.");
      return;
    }
    api<ClubVolunteerDetails>(`/portal/clubs/${clubId}/volunteers/${id}`)
      .then((res) => {
        setV(res);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
    // Points load on their own, so the profile still shows if they fail.
    setPointsFailed(false);
    api<PointsOverview>(`/portal/clubs/${clubId}/volunteers/${id}/points`)
      .then(setPoints)
      .catch(() => setPointsFailed(true));
  }, [clubId, id]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(load, [load]);

  async function deletePoints(reason: string) {
    if (!deleting) return;
    try {
      await api(`/portal/bonus-points/${deleting.id}/delete`, {
        method: "POST",
        body: { reason },
      });
      toast.success(`${deleting.points} extra points deleted`);
      setDeleting(null);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function blacklist(reason: string) {
    if (!v) return;
    try {
      await api(`/portal/volunteers/${v.userId}/blacklist`, {
        method: "POST",
        body: { reason },
      });
      toast.success(`${volunteerName(v)} is blacklisted`);
      setOpen(null);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    }
  }

  async function liftBlacklist() {
    if (!v) return;
    setBusy(true);
    try {
      await api(`/portal/volunteers/${v.userId}/unblacklist`, {
        method: "POST",
      });
      toast.success(`${volunteerName(v)} can sign in again`);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function quick(action: "approve" | "activate") {
    if (!v) return;
    setBusy(true);
    try {
      await runVolunteerAction(clubId, v, action);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (error) {
    return (
      <div className="mx-auto max-w-[1100px] space-y-6">
        <Breadcrumb parent="Volunteers" href={listHref} />
        <FormError message={error} />
      </div>
    );
  }
  if (!v || !user) {
    return (
      <div className="mx-auto max-w-[1100px] space-y-6">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  const inChapter = v.status === "ACTIVE" || v.status === "SUSPENDED";
  const districtLevel = isDistrictLevel(user, v.club.districtId);
  const university = v.club.type === "UNIVERSITY";
  const name = volunteerName(v);

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <Breadcrumb parent="Volunteers" href={listHref} current={name} />

      <header className="flex flex-wrap items-center gap-4">
        <VolunteerAvatar name={v.name} photoUrl={v.photoUrl} verified={v.verified} size={72} />
        <div className="space-y-2">
          <h1 className="text-display-md text-contrast">{name}</h1>
          <div className="flex flex-wrap items-center gap-3">
            <VolunteerStatusBadge status={v.status} />
            <VerifiedBadge verified={!!v.verified} />
            {v.club.type === "UNIVERSITY" && v.verifyStatus ? (
              <StudentVerifyBadge status={v.verifyStatus} />
            ) : null}
            <span className="text-body-md">{v.club.name}</span>
          </div>
        </div>
      </header>

      {v.blacklisted ? (
        <div
          className="flex gap-3 rounded-md bg-destructive/10 p-4 text-destructive"
          role="status"
        >
          <BanIcon className="size-5 shrink-0" />
          <p className="text-body-md">
            Blacklisted. They can&apos;t sign in to the app, join a chapter or
            RSVP.
            {v.blacklistReason ? ` Reason: ${sentence(v.blacklistReason)}` : ""}
          </p>
        </div>
      ) : null}

      <StatusBanner
        v={v}
        busy={busy}
        onApprove={() => void quick("approve")}
        onReject={() => setOpen("reject")}
        onActivate={() => void quick("activate")}
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <section className="rounded-md border bg-card p-6">
          <Tabs value={tab} onValueChange={(t) => setTab(t as Tab)}>
            <TabsList>
              <TabsTrigger value="profile">Profile</TabsTrigger>
              <TabsTrigger value="points">Points history</TabsTrigger>
              <TabsTrigger value="old-app">Old app history</TabsTrigger>
              <TabsTrigger value="gems">Gems</TabsTrigger>
            </TabsList>
          </Tabs>
          {tab === "gems" ? (
            <div className="mt-6">
              <VolunteerGems clubId={clubId} membershipId={id} />
            </div>
          ) : tab === "old-app" ? (
            <div className="mt-6">
              <VolunteerOldAppTab userId={v.userId} name={name} onChange={load} />
            </div>
          ) : tab === "points" ? (
            <div className="mt-6">
              {pointsFailed ? (
                <p className="text-body-md">
                  Points couldn&apos;t load. Refresh the page to try again.
                </p>
              ) : (
                <PointsHistory
                  points={points}
                  onDelete={user?.isSuperAdmin ? setDeleting : undefined}
                />
              )}
            </div>
          ) : (
            <>
              <h2 className="mt-6 text-heading-sm text-contrast">Profile</h2>
              <dl className="mt-4 grid grid-cols-[170px_1fr] gap-x-4 gap-y-3 text-body-md">
                <Row label="Email">{v.email ?? "—"}</Row>
                <Row label="Phone">{v.phone ?? "—"}</Row>
                <Row label="Volunteer type">
                  {v.volunteerType
                    ? `${VOLUNTEER_TYPE_LABEL[v.volunteerType]}${v.companyName ? ` · ${v.companyName}` : ""}`
                    : "Not given"}
                </Row>
                {v.interestUniversity ? (
                  <Row label="Interest university">{v.interestUniversity}</Row>
                ) : null}
                {points?.volunteerSince ? (
                  <Row label="Volunteer since">
                    {formatDate(points.volunteerSince)}
                    {points.oldApp?.linked ? " (from the old app)" : ""}
                  </Row>
                ) : null}
                {v.status === "PENDING" ? (
                  <Row label="Applied">{formatDate(v.requestedAt)}</Row>
                ) : (
                  <Row label="Joined chapter">{formatDate(v.joinedAt)}</Row>
                )}
                {university ? (
                  <>
                    <Row label="Faculty and year">
                      {[v.faculty, v.studyYear ? `Year ${v.studyYear}` : null]
                        .filter(Boolean)
                        .join(" · ") || "—"}
                    </Row>
                    <Row label="University email">
                      {v.universityEmail ?? "—"}
                      {v.verifyMethod === "UNIVERSITY_EMAIL" &&
                      v.verifyStatus === "VERIFIED"
                        ? " (verified by email code)"
                        : ""}
                    </Row>
                    <Row label="Student ID">{v.studentId ?? "—"}</Row>
                    <Row label="Student profile">
                      {v.verifyStatus === "VERIFIED"
                        ? `Verified${v.verifiedAt ? ` ${formatDate(v.verifiedAt)}` : ""}${v.verifyMethod === "STUDENT_ID" && v.verifyReason ? `. Comment: ${v.verifyReason}` : ""}`
                        : v.verifyStatus === "WAITING"
                          ? `Student ID sent${v.verifyAskedAt ? ` ${formatDate(v.verifyAskedAt)}` : ""}, waiting for you to check`
                          : v.verifyStatus === "REJECTED"
                            ? `Not verified${v.verifyReason ? `: ${v.verifyReason}` : ""}`
                            : "Not verified yet"}
                    </Row>
                  </>
                ) : null}
                {v.verification ? (
                  <Row label="Verified Volunteer">
                    {verificationText(v.verification)}
                  </Row>
                ) : null}
                <Row label="Previous chapter">
                  {v.previousClubName ?? "None"}
                </Row>
              </dl>
              <h2 className="mt-8 text-heading-sm text-contrast">Positions</h2>
              <Positions
                current={v.positions.current}
                history={v.positions.history}
              />
              <h2 className="mt-8 text-heading-sm text-contrast">
                Project roles
              </h2>
              <ProjectRoles roles={v.positions.projects} />
            </>
          )}
        </section>

        <div className="space-y-4">
          {pointsFailed ? (
            <p className="rounded-md border bg-card p-4 text-body-sm">
              Points couldn&apos;t load. Refresh the page to try again.
            </p>
          ) : (
            <PointsSide
              points={points}
              certificatePath={`/portal/clubs/${clubId}/volunteers/${id}/certificate`}
            />
          )}
          {inChapter ? (
            <aside className="h-fit space-y-2 rounded-md border bg-card p-4">
              <h2 className="px-2 pb-2 text-label-section text-contrast">
                Actions
              </h2>
              {v.status === "ACTIVE" ? (
                <ActionButton
                  icon={CirclePauseIcon}
                  onClick={() => setOpen("suspend")}
                >
                  Suspend
                </ActionButton>
              ) : (
                <ActionButton
                  icon={CircleCheckIcon}
                  onClick={() => void quick("activate")}
                  disabled={busy}
                >
                  Activate
                </ActionButton>
              )}
              {districtLevel ? (
                <ActionButton
                  icon={ArrowRightLeftIcon}
                  onClick={() => setOpen("move")}
                >
                  Move to another chapter
                </ActionButton>
              ) : null}
              <ActionButton
                icon={UserMinusIcon}
                destructive
                onClick={() => setOpen("remove")}
              >
                Remove from chapter
              </ActionButton>
            </aside>
          ) : null}
          {university && inChapter ? (
            <aside className="h-fit space-y-2 rounded-md border bg-card p-4">
              <h2 className="px-2 pb-2 text-label-section text-contrast">
                Student profile
              </h2>
              <p className="px-2 pb-2 text-body-sm text-muted-foreground">
                {v.verifyStatus === "VERIFIED"
                  ? "Verified. They can download their certificate and letters."
                  : v.verification?.verified
                    ? "Not needed: they are a verified Volunteer, so their certificate and letters are open."
                    : "Needed before they download their certificate or recommendation letters."}
              </p>
              {v.verifyStatus === "VERIFIED" ? (
                <ActionButton
                  icon={ShieldXIcon}
                  onClick={() => setOpen("unverify")}
                >
                  Take back verification
                </ActionButton>
              ) : (
                <>
                  <ActionButton
                    icon={BadgeCheckIcon}
                    onClick={() => setOpen("verify")}
                    disabled={busy}
                  >
                    Verify student
                  </ActionButton>
                  {v.verifyStatus === "WAITING" ? (
                    <ActionButton
                      icon={ShieldXIcon}
                      onClick={() => setOpen("not-verify")}
                    >
                      Don&apos;t verify
                    </ActionButton>
                  ) : null}
                </>
              )}
            </aside>
          ) : null}
          {inChapter ? (
            <FeedCard
              clubId={clubId}
              membershipId={id}
              name={name}
              feed={v.feed}
              canChange={v.canAwardPoints}
              onChange={(feed) => setV({ ...v, feed })}
            />
          ) : null}
          {v.canAwardPoints && v.status === "ACTIVE" ? (
            <aside className="h-fit space-y-2 rounded-md border bg-card p-4">
              <h2 className="px-2 pb-2 text-label-section text-contrast">
                Extra points
              </h2>
              <ActionButton
                icon={PlusCircleIcon}
                onClick={() => setOpen("points")}
              >
                Give points
              </ActionButton>
            </aside>
          ) : null}
          {v.canBlacklist ? (
            <aside className="h-fit space-y-2 rounded-md border bg-card p-4">
              <h2 className="px-2 pb-2 text-label-section text-contrast">
                District Director
              </h2>
              {v.blacklisted ? (
                <ActionButton
                  icon={CircleCheckIcon}
                  disabled={busy}
                  onClick={() => void liftBlacklist()}
                >
                  Lift blacklist
                </ActionButton>
              ) : (
                <ActionButton
                  icon={BanIcon}
                  destructive
                  onClick={() => setOpen("blacklist")}
                >
                  Blacklist
                </ActionButton>
              )}
            </aside>
          ) : null}
        </div>
      </div>

      <GivePointsDialog
        open={open === "points"}
        clubId={clubId}
        userId={v.userId}
        name={name}
        districtLevel={districtLevel}
        onOpenChange={(o) => !o && setOpen(null)}
        onDone={() => {
          setOpen(null);
          load();
        }}
      />
      {deleting ? (
        <ReasonDialog
          open
          title={`Delete ${deleting.points} extra points?`}
          text={`${deleting.title ?? "Extra points"} (${deleting.reason}). ${
            deleting.status === "ADDED"
              ? `The points leave ${name}'s total and level, and the certificate is withdrawn if the total drops under 500. ${name} gets an alert with your reason.`
              : `They are not counted in ${name}'s total now, and never will be.`
          } This can't be undone.`}
          button="Delete points"
          onOpenChange={(o) => !o && setDeleting(null)}
          onConfirm={deletePoints}
        />
      ) : null}
      <ReasonDialog
        open={open === "blacklist"}
        title={`Blacklist ${name}?`}
        text="They leave this chapter and any Exco or board position, their upcoming RSVPs are cancelled, and they can't sign in to the app until a District Director lifts it."
        button="Blacklist"
        onOpenChange={(o) => !o && setOpen(null)}
        onConfirm={blacklist}
      />
      <RejectDialog
        clubId={clubId}
        volunteer={open === "reject" ? v : null}
        onOpenChange={(o) => !o && setOpen(null)}
        onDone={load}
      />
      <VerifyStudentDialog
        clubId={clubId}
        volunteer={open === "verify" ? v : null}
        onOpenChange={(o) => !o && setOpen(null)}
        onDone={load}
      />
      <RejectStudentIdDialog
        clubId={clubId}
        volunteer={open === "not-verify" ? v : null}
        onOpenChange={(o) => !o && setOpen(null)}
        onDone={load}
      />
      <UnverifyStudentDialog
        clubId={clubId}
        volunteer={open === "unverify" ? v : null}
        onOpenChange={(o) => !o && setOpen(null)}
        onDone={load}
      />
      <SuspendDialog
        clubId={clubId}
        volunteer={open === "suspend" ? v : null}
        onOpenChange={(o) => !o && setOpen(null)}
        onDone={load}
      />
      <RemoveDialog
        clubId={clubId}
        volunteer={open === "remove" ? v : null}
        onOpenChange={(o) => !o && setOpen(null)}
        onDone={load}
      />
      <MoveDialog
        clubId={clubId}
        districtId={v.club.districtId}
        volunteer={open === "move" ? v : null}
        onOpenChange={(o) => !o && setOpen(null)}
        onDone={() => router.push(listHref)}
      />
    </div>
  );
}

function StatusBanner({
  v,
  busy,
  onApprove,
  onReject,
  onActivate,
}: {
  v: ClubVolunteerDetails;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
  onActivate: () => void;
}) {
  if (v.status === "PENDING") {
    return (
      <div
        className="flex flex-wrap items-center gap-4 rounded-md bg-info-light p-4 text-info"
        role="status"
      >
        <InfoIcon className="size-5 shrink-0" />
        <p className="flex-1 text-body-md">
          {volunteerName(v)} asked to join on {formatDate(v.requestedAt)}.
          Approve to add them to the chapter.
        </p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={onReject} disabled={busy}>
            Reject
          </Button>
          <Button onClick={onApprove} disabled={busy}>
            Approve
          </Button>
        </div>
      </div>
    );
  }
  if (v.status === "SUSPENDED") {
    return (
      <div
        className="flex flex-wrap items-center gap-4 rounded-md bg-warning-light p-4 text-warning"
        role="status"
      >
        <CirclePauseIcon className="size-5 shrink-0" />
        <p className="flex-1 text-body-md">
          Suspended since {formatDate(v.decidedAt)}.
          {v.reason ? ` Reason: ${sentence(v.reason)}` : ""} There&apos;s no end
          date, so activate them when they can take part again.
        </p>
        <Button onClick={onActivate} disabled={busy}>
          Activate
        </Button>
      </div>
    );
  }
  if (v.status === "ACTIVE") return null;
  const text =
    v.status === "REJECTED"
      ? "This join request was rejected."
      : v.status === "REMOVED"
        ? "This Volunteer was removed from the chapter. Their account, points and gems stay."
        : "This Volunteer left the chapter.";
  return (
    <div className="flex gap-3 rounded-md bg-muted p-4" role="status">
      <BanIcon className="size-5 shrink-0" />
      <p className="text-body-md">
        {text}
        {v.reason ? ` Reason: ${sentence(v.reason)}` : ""}
      </p>
    </div>
  );
}

function verificationText(x: Verification): string {
  if (!x.verified)
    return `Not yet. Checked in at ${x.checkIns} of ${x.checkInsNeeded} projects.`;
  const when = x.verifiedAt ? ` since ${formatDate(x.verifiedAt)}` : "";
  return `Yes${when}.${x.note ? ` Comment: ${x.note}` : ""}`;
}

function Row({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-contrast">{children}</dd>
    </>
  );
}

function ActionButton({
  icon: Icon,
  children,
  destructive,
  ...props
}: React.ComponentProps<"button"> & {
  icon: React.ComponentType<{ className?: string }>;
  destructive?: boolean;
}) {
  return (
    <button
      type="button"
      className={`flex w-full items-center gap-3 rounded-sm px-2 py-2.5 text-left text-body-md hover:bg-accent disabled:opacity-50 ${
        destructive ? "text-destructive" : "text-contrast"
      }`}
      {...props}
    >
      <Icon className="size-5" />
      {children}
    </button>
  );
}

function sentence(text: string): string {
  return /[.!?]$/.test(text.trim()) ? text.trim() : `${text.trim()}.`;
}

function Positions({
  current,
  history,
}: {
  current: VolunteerPosition[];
  history: VolunteerPosition[];
}) {
  if (!current.length && !history.length) {
    return (
      <p className="mt-3 text-body-md text-muted-foreground">
        No Exco or board positions yet.
      </p>
    );
  }
  const row = (p: VolunteerPosition) => (
    <li key={p.id} className="flex flex-wrap items-center gap-2 py-2">
      <span className="text-body-md-strong text-contrast">{p.title}</span>
      <span className="text-body-md text-muted-foreground">
        {p.term} {p.kind === "EXCO" ? "Exco" : "board"} · {p.clubName}
      </span>
      {p.status === "SUSPENDED" ? (
        <Badge data-tone="amber">Suspended</Badge>
      ) : p.status === "REMOVED" ? (
        <Badge data-tone="muted">Removed</Badge>
      ) : null}
    </li>
  );
  return (
    <div className="mt-3 space-y-3">
      {current.length ? <ul className="divide-y">{current.map(row)}</ul> : null}
      {history.length ? (
        <>
          <p className="text-label-section text-muted-foreground">History</p>
          <ul className="divide-y">{history.map(row)}</ul>
        </>
      ) : null}
    </div>
  );
}

function ProjectRoles({ roles }: { roles: VolunteerProjectRole[] }) {
  if (!roles.length) {
    return (
      <p className="mt-3 text-body-md text-muted-foreground">
        No organizing committee roles yet.
      </p>
    );
  }
  return (
    <ul className="mt-3 divide-y">
      {roles.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
          <span className="text-body-md-strong text-contrast">{r.title}</span>
          <a
            href={`/projects/view/?id=${r.projectId}`}
            className="text-body-md text-link hover:underline"
          >
            {r.projectTitle ?? "Untitled project"}
          </a>
          <span className="text-body-sm text-muted-foreground">
            {r.date ? formatDate(r.date) : ""} · {r.clubName}
          </span>
          {r.cancelled ? <Badge data-tone="muted">Cancelled</Badge> : null}
        </li>
      ))}
    </ul>
  );
}
