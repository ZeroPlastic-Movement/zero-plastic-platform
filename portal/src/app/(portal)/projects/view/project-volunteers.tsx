"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { MapPinIcon, RefreshCwIcon } from "lucide-react";
import { toast } from "sonner";
import { FormError } from "@/components/form-error";
import { ExternalBadge, VolunteerAvatar } from "@/components/volunteer-badges";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { api, errorMessage } from "@/lib/api";
import { MonitorMap } from "./monitor-map";
import { WhereFrom } from "./where-from";
import type {
  AttendanceStatus,
  ProjectVolunteerRow,
  ProjectVolunteers as Data,
} from "@/lib/types";

const STATUS: Record<AttendanceStatus, { label: string; tone: string }> = {
  GOING: { label: "Going", tone: "outlined" },
  CANT_GO: { label: "Can't go", tone: "muted" },
  CHECKED_IN: { label: "Checked in", tone: "brand" },
  CHECKED_OUT: { label: "Checked out", tone: "navy" },
  ATTENDED: { label: "Attended", tone: "brand" },
  LEFT_EARLY: { label: "Left early", tone: "amber" },
  NO_SHOW: { label: "No-show", tone: "accent" },
  // Trail: never checked out at the finish (fix it in the report).
  NO_CHECK_OUT: { label: "Didn't check out at finish", tone: "amber" },
};

/** Live projects refresh on their own so leaders can watch check-ins come in. */
const LIVE_REFRESH_MS = 30_000;

function time(iso: string | null | undefined): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString("en-GB", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

function hours(minutes: number): string {
  if (!minutes) return "0 h";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function ProjectVolunteers({
  projectId,
  clubId,
  clubName,
  minuteMarks = false,
}: {
  projectId: string;
  clubId: string | null;
  /** The club that published the project. Null for a national project. */
  clubName: string | null;
  /** Projects from 25 Dec 2026: 1 mark a minute. */
  minuteMarks?: boolean;
}) {
  const [show, setShow] = useState<"all" | "own" | "external">("all");
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [marking, setMarking] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<Data>(`/portal/projects/${projectId}/volunteers`));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load();
  }, [load]);

  const live = data?.projectStatus === "LIVE";
  useEffect(() => {
    if (!live) return;
    const t = window.setInterval(() => void load(), LIVE_REFRESH_MS);
    return () => window.clearInterval(t);
  }, [live, load]);

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  async function markHere(v: ProjectVolunteerRow) {
    setMarking(v.userId);
    try {
      setData(
        await api<Data>(
          `/portal/projects/${projectId}/volunteers/${v.userId}/mark-here`,
          { method: "POST" },
        ),
      );
      toast.success(`${v.name} is marked as here`);
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setMarking(null);
    }
  }

  if (error) return <FormError message={error} />;
  if (!data) return <Skeleton className="h-64 w-full" />;

  const { counts } = data;
  const ended = data.projectStatus === "COMPLETED";
  const online = data.format === "ONLINE";
  const metrics: Array<{ label: string; value: string | number }> = ended
    ? [
        { label: "Attended", value: counts.attended },
        { label: "Left early", value: counts.leftEarly },
        { label: "No-show", value: counts.noShow },
        { label: "Volunteer hours", value: counts.volunteerHours },
      ]
    : live
      ? [
          { label: "Going", value: counts.going },
          { label: "Checked in", value: counts.checkedIn },
          { label: "Not here yet", value: counts.going - counts.checkedIn },
          { label: "Early check-outs", value: counts.earlyCheckOuts },
        ]
      : [
          { label: "Going", value: counts.going },
          { label: "Can't go", value: counts.cantGo },
        ];

  const showTimes = live || ended;
  const external = data.volunteers.filter((v) => v.external);
  const own = data.volunteers.filter((v) => !v.external);
  // With nobody external there is nothing to filter, also if the last one drops out while filtered.
  const filters =
    clubName && external.length
      ? ([
          ["all", "Everyone", data.volunteers],
          ["own", clubName, own],
          ["external", "External participants", external],
        ] as const)
      : null;
  const shown = filters?.find(([key]) => key === show)?.[2] ?? data.volunteers;

  return (
    <div className="space-y-6">
      <div
        className={`grid gap-4 ${metrics.length === 4 ? "sm:grid-cols-4" : "sm:grid-cols-2"}`}
      >
        {metrics.map((m) => (
          <div key={m.label} className="rounded-md border bg-card p-4">
            <p className="text-body-sm text-muted-foreground">{m.label}</p>
            <p className="mt-1 text-heading-lg text-contrast">{m.value}</p>
          </div>
        ))}
      </div>

      {live ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-info-light p-4 text-info">
          <p className="text-body-md">
            {online
              ? "Online projects have no check-in. Mark Volunteers as here when they join."
              : "Volunteers check in on the app inside the check-in radius. If someone's GPS is weak, mark them as here."}{" "}
            This list refreshes every 30 seconds.
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void refresh()}
            disabled={refreshing}
          >
            <RefreshCwIcon className="size-4" />
            Refresh
          </Button>
        </div>
      ) : null}
      {(live || ended) && !online ? <MonitorMap data={data} /> : null}
      <WhereFrom
        rows={data.volunteers}
        host={clubName}
        stage={ended ? "ended" : live ? "live" : "upcoming"}
      />
      {ended ? (
        <p className="text-body-sm text-muted-foreground">
          Volunteers who forgot to check out are counted until the end time.{" "}
          {minuteMarks
            ? "Each minute is 1 mark. Marks reach Volunteers once the report is approved."
            : "Hours count in 15-minute steps, and points (10 per hour) reach Volunteers once the report is approved."}
        </p>
      ) : null}

      {filters ? (
        <div className="flex flex-wrap gap-2">
          {filters.map(([key, label, rows]) => (
            <Button
              key={key}
              size="sm"
              variant={show === key ? "default" : "outline"}
              aria-pressed={show === key}
              onClick={() => setShow(key)}
            >
              {label} ({rows.length})
            </Button>
          ))}
        </div>
      ) : null}

      <div className="overflow-hidden rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-6">Volunteer</TableHead>
              <TableHead>Status</TableHead>
              {showTimes ? (
                <>
                  <TableHead>Checked in</TableHead>
                  <TableHead>Checked out</TableHead>
                  <TableHead>Hours</TableHead>
                </>
              ) : (
                <TableHead>RSVP date</TableHead>
              )}
              {data.canMarkHere ? (
                <TableHead className="pr-6 text-right">Action</TableHead>
              ) : null}
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.volunteers.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-14 text-center">
                  <p className="text-heading-sm text-contrast">No RSVPs yet</p>
                  <p className="mt-1 text-body-md text-muted-foreground">
                    Volunteers RSVP in the app. They show here when they do.
                  </p>
                </TableCell>
              </TableRow>
            ) : null}
            {shown.map((v) => {
              const s = v.status ? STATUS[v.status] : null;
              const a = v.attendance;
              return (
                <TableRow key={v.userId}>
                  <TableCell className="py-3 pl-6">
                    <div className="flex items-center gap-3">
                      <VolunteerAvatar
                        name={v.name}
                        photoUrl={v.imageUrl}
                        verified={v.verified}
                        size={36}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          {v.membershipId ? (
                            <Link
                              href={`/volunteers/view/?clubId=${clubId}&id=${v.membershipId}`}
                              className="truncate text-body-md-strong text-contrast hover:underline"
                            >
                              {v.name}
                            </Link>
                          ) : (
                            <span className="truncate text-body-md-strong text-contrast">
                              {v.name}
                            </span>
                          )}
                          {v.external ? <ExternalBadge /> : null}
                        </div>
                        <p className="text-body-sm text-muted-foreground">
                          {v.membershipId && !v.external
                            ? v.email
                            : v.club === undefined
                              ? "From another club"
                              : (v.club?.name ?? "No club")}
                        </p>
                      </div>
                    </div>
                  </TableCell>
                  <TableCell>
                    {s ? <Badge data-tone={s.tone}>{s.label}</Badge> : null}
                    {v.cantGoReason ? (
                      <p className="mt-1 text-body-sm text-muted-foreground">
                        “{v.cantGoReason}”
                      </p>
                    ) : null}
                    {v.answers ? <RsvpAnswers a={v.answers} /> : null}
                  </TableCell>
                  {showTimes ? (
                    <>
                      <TableCell className="text-body-md">
                        {time(a?.checkedInAt)}
                        {a?.markedByLeader ? (
                          <p className="text-body-sm text-muted-foreground">
                            Marked by a leader
                          </p>
                        ) : a?.distanceM != null ? (
                          <p className="flex items-center gap-1 text-body-sm text-muted-foreground">
                            <MapPinIcon className="size-3" />
                            {a.distanceM} m from the pin
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-body-md">
                        {time(a?.checkedOutAt)}
                        {a?.checkOutType === "EARLY" ? (
                          <p className="text-body-sm text-warning">Early</p>
                        ) : a?.checkOutType === "AUTO" ? (
                          <p className="text-body-sm text-muted-foreground">
                            At the end time
                          </p>
                        ) : null}
                      </TableCell>
                      <TableCell className="text-body-md">
                        {a ? hours(a.minutes) : "—"}
                      </TableCell>
                    </>
                  ) : (
                    <TableCell className="text-body-md">
                      {new Date(v.rsvpAt).toLocaleDateString("en-GB", {
                        day: "numeric",
                        month: "short",
                      })}
                    </TableCell>
                  )}
                  {data.canMarkHere ? (
                    <TableCell className="pr-6 text-right">
                      {v.status === "GOING" ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void markHere(v)}
                          disabled={marking === v.userId}
                        >
                          Mark as here
                        </Button>
                      ) : null}
                    </TableCell>
                  ) : null}
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

const TRANSPORT = {
  OWN: "Own transport",
  PUBLIC: "Public transport",
  NEED_RIDE: "Needs a ride",
} as const;

function RsvpAnswers({
  a,
}: {
  a: NonNullable<ProjectVolunteerRow["answers"]>;
}) {
  const parts = [
    a.transport ? TRANSPORT[a.transport] : null,
    a.guests ? `+${a.guests} family` : null,
  ].filter(Boolean);
  return (
    <div className="mt-1 text-body-sm text-muted-foreground">
      {parts.length ? <p>{parts.join(" · ")}</p> : null}
      {a.custom ? <p>“{a.custom}”</p> : null}
    </div>
  );
}
