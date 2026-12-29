"use client";

import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  BanIcon,
  CircleCheckIcon,
  CirclePauseIcon,
  InfoIcon,
  PlusCircleIcon,
  UserRoundCheckIcon,
  UsersIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Breadcrumb } from "@/components/breadcrumb";
import { FormError } from "@/components/form-error";
import { ReasonDialog } from "@/components/reason-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  VerifiedBadge,
  VolunteerAvatar,
  VolunteerStatusBadge,
  formatDate,
  volunteerName,
} from "@/components/volunteer-badges";
import { api, errorMessage } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type {
  IndependentVolunteer,
  PointsHistoryItem,
  PointsOverview,
} from "@/lib/types";
import { INDEPENDENT_LIST } from "../club-picker";
import { FeedCard } from "./feed-card";
import { GivePointsDialog } from "./give-points-dialog";
import { JoinAccounts } from "./join-accounts";
import { PlaceDialog } from "./place-dialog";
import {
  ActionButton,
  Positions,
  ProjectRoles,
  Row,
  VOLUNTEER_TYPE_LABEL,
  sentence,
  verificationText,
} from "./profile-parts";
import { VerifyByHand } from "./verify-by-hand";
import { VolunteerGems } from "./volunteer-gems";
import { VolunteerOldAppTab } from "./volunteer-old-app";
import { PointsHistory, PointsSide } from "./volunteer-points";

const TABS = ["profile", "points", "old-app", "gems"] as const;
type Tab = (typeof TABS)[number];
type Open = null | "points" | "place" | "suspend" | "blacklist";

/** The page of a Volunteer without a club. The head office does here what a club's leaders do for theirs. */
export function IndependentProfile({ userId }: { userId: string }) {
  const { user } = useAuth();
  const params = useSearchParams();
  const path = `/portal/volunteers/${userId}`;

  const [v, setV] = useState<IndependentVolunteer | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [points, setPoints] = useState<PointsOverview | null>(null);
  const [pointsFailed, setPointsFailed] = useState(false);
  const [deleting, setDeleting] = useState<PointsHistoryItem | null>(null);
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState<Tab>(
    TABS.find((t) => t === params.get("tab")) ?? "profile",
  );

  const load = useCallback(() => {
    api<IndependentVolunteer>(path)
      .then((res) => {
        setV(res);
        setError(null);
      })
      .catch((err) => setError(errorMessage(err)));
    // Points load on their own, so the profile still shows if they fail.
    api<PointsOverview>(`${path}/points`)
      .then((res) => {
        setPoints(res);
        setPointsFailed(false);
      })
      .catch(() => setPointsFailed(true));
  }, [path]);
  useEffect(load, [load]);

  if (error) {
    return (
      <div className="mx-auto max-w-[1100px] space-y-6">
        <Breadcrumb parent="Independent Volunteers" href={INDEPENDENT_LIST} />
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

  const name = volunteerName(v);

  /** Runs one action, says it worked and loads the page again. */
  async function run(action: string, done: string, body: object = {}) {
    setBusy(true);
    try {
      await api(`${path}/${action}`, { method: "POST", body });
      toast.success(done);
      setOpen(null);
      load();
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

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

  const activate = () => void run("activate", `${name} is active again`);
  const makeIndependent = () =>
    void run("independent", `${name} is now an Independent Volunteer`);

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <Breadcrumb
        parent="Independent Volunteers"
        href={INDEPENDENT_LIST}
        current={name}
      />

      <header className="flex flex-wrap items-center gap-4">
        <VolunteerAvatar
          name={v.name}
          photoUrl={v.photoUrl}
          verified={v.verified}
          size={72}
        />
        <div className="space-y-2">
          <h1 className="text-display-md text-contrast">{name}</h1>
          <div className="flex flex-wrap items-center gap-3">
            {v.status ? <VolunteerStatusBadge status={v.status} /> : null}
            <VerifiedBadge verified={v.verified} />
            <Badge data-tone="outlined">{groupLabel(v)}</Badge>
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
            Blacklisted. They can&apos;t sign in to the app, join a club or
            RSVP.
            {v.blacklistReason ? ` Reason: ${sentence(v.blacklistReason)}` : ""}
          </p>
        </div>
      ) : v.status === "SUSPENDED" ? (
        <div
          className="flex flex-wrap items-center gap-4 rounded-md bg-warning-light p-4 text-warning"
          role="status"
        >
          <CirclePauseIcon className="size-5 shrink-0" />
          <p className="flex-1 text-body-md">
            Suspended since {formatDate(v.suspendedAt)}.
            {v.reason ? ` Reason: ${sentence(v.reason)}` : ""} There&apos;s no
            end date, so activate them when they can take part again.
          </p>
          <Button onClick={activate} disabled={busy}>
            Activate
          </Button>
        </div>
      ) : !v.status ? (
        <div
          className="flex flex-wrap items-center gap-4 rounded-md bg-info-light p-4 text-info"
          role="status"
        >
          <InfoIcon className="size-5 shrink-0" />
          <p className="flex-1 text-body-md">{notTakingPart(v)}</p>
          <Button onClick={makeIndependent} disabled={busy}>
            Make independent
          </Button>
        </div>
      ) : null}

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
          <div className="mt-6">
            {tab === "gems" ? (
              <VolunteerGems clubId={null} path={path} />
            ) : tab === "old-app" ? (
              <VolunteerOldAppTab userId={userId} name={name} onChange={load} />
            ) : tab === "points" ? (
              pointsFailed ? (
                <p className="text-body-md">
                  Points couldn&apos;t load. Refresh the page to try again.
                </p>
              ) : (
                <PointsHistory
                  points={points}
                  onDelete={user.isSuperAdmin ? setDeleting : undefined}
                />
              )
            ) : (
              <>
                <h2 className="text-heading-sm text-contrast">Profile</h2>
                <dl className="mt-4 grid grid-cols-[170px_1fr] gap-x-4 gap-y-3 text-body-md">
                  <Row label="Email">{v.email ?? "—"}</Row>
                  <Row label="Phone">{v.phone ?? "—"}</Row>
                  <Row label="Volunteer type">
                    {v.volunteerType
                      ? `${VOLUNTEER_TYPE_LABEL[v.volunteerType]}${v.companyName ? ` · ${v.companyName}` : ""}`
                      : "Not given"}
                  </Row>
                  <Row label="Club">
                    {v.schoolName
                      ? `None yet. Waiting for ${v.schoolName}`
                      : v.noClub === "INDEPENDENT"
                        ? "None, independent"
                        : "None"}
                  </Row>
                  <Row label="Looked after by">Head office</Row>
                  {v.lastClub ? (
                    <Row label="Previous club">
                      {v.lastClub.name}
                      {v.lastClub.endedAt
                        ? ` (until ${formatDate(v.lastClub.endedAt)})`
                        : ""}
                    </Row>
                  ) : null}
                  {v.interestUniversity ? (
                    <Row label="Interest university">
                      {v.interestUniversity}
                    </Row>
                  ) : null}
                  <Row label="Signed up in this app">{formatDate(v.registeredAt)}</Row>
                  {points?.volunteerNumber ? (
                    <Row label="Volunteer number">
                      {points.volunteerNumber}
                    </Row>
                  ) : null}
                  {points?.volunteerSince ? (
                    <Row label="Volunteer since">
                      {formatDate(points.volunteerSince)}
                      {points.oldApp?.linked ? " (from the old app)" : ""}
                    </Row>
                  ) : null}
                  <Row label="Verified Volunteer">
                    {verificationText(v.verification)}
                  </Row>
                </dl>
                {v.positions.current.length || v.positions.history.length ? (
                  <>
                    <h2 className="mt-8 text-heading-sm text-contrast">
                      Positions
                    </h2>
                    <Positions
                      current={v.positions.current}
                      history={v.positions.history}
                    />
                  </>
                ) : null}
                <h2 className="mt-8 text-heading-sm text-contrast">
                  Project roles
                </h2>
                <ProjectRoles roles={v.positions.projects} />
              </>
            )}
          </div>
        </section>

        <div className="space-y-4">
          {pointsFailed ? (
            <p className="rounded-md border bg-card p-4 text-body-sm">
              Points couldn&apos;t load. Refresh the page to try again.
            </p>
          ) : (
            <PointsSide
              points={points}
              certificatePath={`${path}/certificate`}
            />
          )}
          <aside className="h-fit space-y-2 rounded-md border bg-card p-4">
            <h2 className="px-2 pb-2 text-label-section text-contrast">
              Actions
            </h2>
            {v.blacklisted ? (
              <ActionButton
                icon={CircleCheckIcon}
                disabled={busy}
                onClick={() =>
                  void run("unblacklist", `${name} can sign in again`)
                }
              >
                Lift blacklist
              </ActionButton>
            ) : (
              <>
                {v.status === "ACTIVE" ? (
                  <ActionButton
                    icon={PlusCircleIcon}
                    onClick={() => setOpen("points")}
                  >
                    Give points
                  </ActionButton>
                ) : null}
                {!v.status ? (
                  <ActionButton
                    icon={UserRoundCheckIcon}
                    disabled={busy}
                    onClick={makeIndependent}
                  >
                    Make independent
                  </ActionButton>
                ) : null}
                <VerifyByHand
                  userId={userId}
                  name={name}
                  verification={v.verification}
                  onDone={load}
                />
                <ActionButton icon={UsersIcon} onClick={() => setOpen("place")}>
                  Place in a club
                </ActionButton>
                {v.status === "ACTIVE" ? (
                  <ActionButton
                    icon={CirclePauseIcon}
                    onClick={() => setOpen("suspend")}
                  >
                    Suspend
                  </ActionButton>
                ) : v.status === "SUSPENDED" ? (
                  <ActionButton
                    icon={CircleCheckIcon}
                    disabled={busy}
                    onClick={activate}
                  >
                    Activate
                  </ActionButton>
                ) : null}
                <ActionButton
                  icon={BanIcon}
                  destructive
                  onClick={() => setOpen("blacklist")}
                >
                  Blacklist
                </ActionButton>
              </>
            )}
          </aside>
          <JoinAccounts userId={userId} name={name} onChange={load} />
          <FeedCard
            path={path}
            name={name}
            feed={v.feed}
            canChange
            onChange={(feed) => setV({ ...v, feed })}
          />
        </div>
      </div>

      <GivePointsDialog
        open={open === "points"}
        clubId={null}
        userId={userId}
        name={name}
        districtLevel
        onOpenChange={(o) => !o && setOpen(null)}
        onDone={() => {
          setOpen(null);
          load();
        }}
      />
      {open === "place" ? (
        <PlaceDialog
          userId={userId}
          name={name}
          onClose={() => setOpen(null)}
        />
      ) : null}
      <ReasonDialog
        open={open === "suspend"}
        title={`Suspend ${name}?`}
        text="They can look around in the app, but can't join projects, claim gems or join a club until you activate them again. They get an alert with your reason."
        button="Suspend"
        onOpenChange={(o) => !o && setOpen(null)}
        onConfirm={(reason) =>
          run("suspend", `${name} is suspended`, { reason })
        }
      />
      <ReasonDialog
        open={open === "blacklist"}
        title={`Blacklist ${name}?`}
        text="Their upcoming RSVPs are cancelled, and they can't sign in to the app until the head office lifts it."
        button="Blacklist"
        onOpenChange={(o) => !o && setOpen(null)}
        onConfirm={(reason) =>
          run("blacklist", `${name} is blacklisted`, { reason })
        }
      />
      {deleting ? (
        <ReasonDialog
          open
          title={`Delete ${deleting.points} extra points?`}
          text={`${deleting.title ?? "Extra points"} (${deleting.reason}). The points leave ${name}'s total and level, and the certificate is withdrawn if the total drops under 500. ${name} gets an alert with your reason. This can't be undone.`}
          button="Delete points"
          onOpenChange={(o) => !o && setDeleting(null)}
          onConfirm={deletePoints}
        />
      ) : null}
    </div>
  );
}

function groupLabel(v: IndependentVolunteer): string {
  if (v.noClub === "INDEPENDENT") return "Independent Volunteer";
  if (v.noClub === "SCHOOL_REQUESTED") return "Waiting for school club";
  return "No club yet";
}

/** Why someone can't take part yet, and what the head office can do. */
function notTakingPart(v: IndependentVolunteer): string {
  const next =
    "They can't join projects until you make them independent or place them in a club.";
  if (v.joinRequestWaiting) return `Waiting for a club to answer. ${next}`;
  if (v.lastClub && v.lastClub.status !== "LEFT") {
    const did =
      v.lastClub.status === "REMOVED"
        ? `${v.lastClub.name} removed them.`
        : `${v.lastClub.name} rejected their request.`;
    return `${did}${v.lastClub.reason ? ` Reason: ${sentence(v.lastClub.reason)}` : ""} ${next}`;
  }
  return "Still choosing a club. One day after signing up they become independent by themselves, and can join projects.";
}
