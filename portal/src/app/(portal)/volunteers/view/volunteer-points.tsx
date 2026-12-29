"use client";

import { useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import { AwardIcon, DownloadIcon, LockIcon, Trash2Icon } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { downloadFile, errorMessage } from "@/lib/api";
import type { PointsHistoryItem, PointsOverview } from "@/lib/types";

// Volunteer profile: stat cards, level progress and certificate (right side), and the
// points history tab (design: chapter leader journey 7, volunteer journey 6).

function fmt(n: number) {
  return n.toLocaleString(undefined, { maximumFractionDigits: 2 });
}

function hoursLabel(minutes: number) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}

export function PointsSide({
  points,
  certificatePath,
}: {
  points: PointsOverview | null;
  certificatePath: string;
}) {
  const [downloading, setDownloading] = useState(false);

  if (!points) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-40 w-full" />
      </div>
    );
  }

  async function download() {
    setDownloading(true);
    try {
      await downloadFile(certificatePath, "certificate.pdf");
    } catch (err) {
      toast.error(errorMessage(err));
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-3 gap-3">
        <Stat label="Points" value={fmt(points.points)} />
        <Stat label="Hours" value={fmt(points.hours)} />
        <Stat label="Projects" value={fmt(points.projects)} />
      </div>
      {points.breakdown ? (
        <dl className="space-y-1.5 rounded-md border bg-card p-4 text-body-sm">
          {(
            [
              ["Participation marks", points.breakdown.participation, true],
              ["Contribution marks", points.breakdown.contribution, true],
              ["Extra points", points.breakdown.extra, false],
              ["Earlier points", points.breakdown.earlierThisApp, false],
              ["Old app", points.breakdown.oldApp, false],
            ] as const
          )
            .filter(([, n, always]) => always || n)
            .map(([label, n]) => (
              <div key={label} className="flex justify-between gap-3">
                <dt>{label}</dt>
                <dd className="text-contrast">{fmt(n)}</dd>
              </div>
            ))}
        </dl>
      ) : null}
      {points.oldApp?.projects ? (
        <p className="text-body-sm">
          Includes {fmt(points.oldApp.points)} points from{" "}
          {fmt(points.oldApp.projects)}{" "}
          {points.oldApp.projects === 1 ? "project" : "projects"} in the old
          app.
        </p>
      ) : null}
      {points.pendingPoints > 0 ? (
        <p className="text-body-sm">
          {fmt(points.pendingPoints)} more points pending until their project
          reports are approved.
        </p>
      ) : null}
      {points.suspendedPoints ? (
        <p className="text-body-sm text-error">
          {fmt(points.suspendedPoints)} points were taken back because a
          project was suspended.
        </p>
      ) : null}

      <section className="space-y-3 rounded-md border bg-card p-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-label-section text-contrast">Level</h2>
          <Badge data-tone="brand">{points.level.name}</Badge>
        </div>
        <div
          className="h-2 overflow-hidden rounded-full bg-muted"
          role="progressbar"
          aria-valuenow={points.progressPercent}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-label="Progress to next level"
        >
          <div
            className="h-full rounded-full bg-primary"
            style={{ width: `${points.progressPercent}%` }}
          />
        </div>
        <p className="text-body-sm">
          {points.nextLevel
            ? `${fmt(points.nextLevel.pointsToGo)} points to ${points.nextLevel.name}`
            : "Top level reached"}
        </p>
        <ol className="space-y-1.5 border-t pt-3">
          {points.levels.map((l) => (
            <li
              key={l.key}
              className={`flex justify-between text-body-sm ${
                l.reached ? "text-contrast" : "text-muted-foreground"
              }`}
            >
              <span>
                {l.name}
                {l.key === "CERTIFIED" ? " (certificate)" : ""}
              </span>
              <span>{l.min === 0 ? "Start" : `${fmt(l.min)}+`}</span>
            </li>
          ))}
        </ol>
      </section>

      <section className="space-y-3 rounded-md border bg-card p-4">
        <div className="flex items-center gap-2">
          {points.certificate.unlocked ? (
            <AwardIcon className="size-5 text-icon-brand" />
          ) : (
            <LockIcon className="size-5 text-icon-subtle" />
          )}
          <h2 className="text-label-section text-contrast">Certificate</h2>
        </div>
        {points.certificate.unlocked ? (
          <>
            <p className="text-body-sm">
              {points.certificate.number} · unlocked at{" "}
              {fmt(points.certificate.points)} points
            </p>
            {points.certificate.name ? (
              <p className="text-body-sm">
                Name on certificate:{" "}
                <span className="text-body-sm-strong text-contrast">
                  {points.certificate.name}
                </span>
              </p>
            ) : null}
            <Button
              variant="outline"
              className="w-full"
              onClick={() => void download()}
              disabled={downloading}
            >
              <DownloadIcon />
              {downloading ? "Downloading…" : "Download certificate"}
            </Button>
          </>
        ) : points.certificate.withdrawn ? (
          <p className="text-body-sm text-error">
            Certificate withdrawn: the points dropped under{" "}
            {fmt(points.certificate.points)}. It comes back at{" "}
            {fmt(points.certificate.points)} points (
            {fmt(Math.max(0, points.certificate.points - points.points))} to
            go).
          </p>
        ) : (
          <p className="text-body-sm">
            Unlocks at {fmt(points.certificate.points)} points (
            {fmt(Math.max(0, points.certificate.points - points.points))} to
            go).
          </p>
        )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border bg-card p-3">
      <p className="text-number-md text-contrast">{value}</p>
      <p className="mt-1 text-body-sm">{label}</p>
    </div>
  );
}

function monthLabel(month: string) {
  if (month === "unknown") return "No date";
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function PointsHistory({
  points,
  onDelete,
}: {
  points: PointsOverview | null;
  /** Super admin only: delete extra points that were added by mistake. */
  onDelete?: (item: PointsHistoryItem) => void;
}) {
  if (!points) return <Skeleton className="h-48 w-full" />;
  if (points.history.length === 0) {
    return (
      <div className="py-10 text-center">
        <p className="text-heading-sm text-contrast">
          No points in this app yet
        </p>
        <p className="mt-1 text-body-md text-muted-foreground">
          Points show here after this Volunteer checks in at a project. The
          first goal is the certificate at {fmt(points.certificate.points)}{" "}
          points.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-6">
      {points.history.map((m) => (
        <section key={m.month}>
          <div className="flex items-baseline justify-between border-b pb-2">
            <h3 className="text-body-md-strong text-contrast">
              {monthLabel(m.month)}
            </h3>
            <span className="text-body-sm">{fmt(m.points)} points added</span>
          </div>
          <ul className="divide-y">
            {m.items.map((i) => (
              <li
                key={i.id}
                className="flex items-center justify-between gap-4 py-3"
              >
                <div className="min-w-0">
                  {i.projectId ? (
                    <Link
                      href={`/projects/view/?id=${i.projectId}`}
                      className="block truncate text-body-md text-contrast hover:underline"
                    >
                      {i.title ?? "Untitled project"}
                    </Link>
                  ) : (
                    <p className="truncate text-body-md text-contrast">
                      {i.title ?? "Extra points"}
                    </p>
                  )}
                  <p className="text-body-sm text-muted-foreground">
                    {i.date
                      ? new Date(i.date).toLocaleDateString("en-GB", {
                          day: "numeric",
                          month: "short",
                        })
                      : "—"}{" "}
                    · {i.clubName} ·{" "}
                    {i.kind === "BONUS"
                      ? `${i.reason}${i.addedBy ? ` · Added by ${i.addedBy}` : ""}`
                      : hoursLabel(i.minutes)}
                  </p>
                  {i.participation != null && i.contribution ? (
                    <p className="text-body-sm">
                      {fmt(i.participation)} participation +{" "}
                      {fmt(i.contribution)} contribution
                      {i.committee
                        ? ` (${i.committee.title}, ${i.committee.rating}/5)`
                        : ""}
                    </p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <Badge
                    data-tone={
                      i.status === "ADDED"
                        ? "brand"
                        : i.status === "SUSPENDED"
                          ? "danger"
                          : "amber"
                    }
                    title={i.suspendReason ?? undefined}
                  >
                    {i.status === "ADDED"
                      ? "Added"
                      : i.status === "SUSPENDED"
                        ? "Suspended"
                        : i.kind === "BONUS"
                          ? "Waiting for DD"
                          : "Pending"}
                  </Badge>
                  {i.status === "SUSPENDED" ? (
                    <span className="w-16 text-right text-body-md-strong text-error">
                      −{fmt(i.points)}
                    </span>
                  ) : (
                    <span className="w-16 text-right text-body-md-strong text-contrast">
                      +{fmt(i.points)}
                    </span>
                  )}
                  {onDelete && i.kind === "BONUS" ? (
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={`Delete ${fmt(i.points)} extra points`}
                      title="Delete these extra points"
                      onClick={() => onDelete(i)}
                    >
                      <Trash2Icon className="text-error" />
                    </Button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
