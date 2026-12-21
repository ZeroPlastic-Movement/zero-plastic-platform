"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { GemIcon, PlusIcon } from "lucide-react";
import { FormError } from "@/components/form-error";
import { ProjectStatusBadge, formatLabel } from "@/components/project-badges";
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
import type { ClubDashboard as Data } from "@/lib/types";
import { ClubPerformanceSection } from "@/components/excellence/project-cards";
import {
  AttentionStrip,
  EngagementCard,
  MetricCard,
  MonthPicker,
  timeAgoShort,
} from "./dashboard-parts";
import { initials } from "@/components/app-sidebar";

function projectDay(iso: string | null) {
  if (!iso) return "No date yet";
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function ClubDashboard({
  clubId,
  month,
  onMonth,
  canCreate,
}: {
  clubId: string;
  month: string;
  onMonth: (m: string) => void;
  canCreate: boolean;
}) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    api<Data>(`/portal/dashboard/clubs/${clubId}?month=${month}`)
      .then((d) => {
        if (stale) return;
        setData(d);
        setError(null);
      })
      .catch((err) => {
        if (!stale) setError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [clubId, month]);

  if (error) return <FormError message={error} />;
  if (!data || data.month !== month)
    return (
      <div className="space-y-4">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  const m = data.metrics;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MonthPicker month={month} onChange={onMonth} />
        {canCreate ? (
          <Button asChild>
            <Link href="/projects/new/">
              <PlusIcon /> Create project
            </Link>
          </Button>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Total volunteers"
          value={m.totalVolunteers}
          hint={m.joinedToday ? `${m.joinedToday} joined today` : "As of today"}
        />
        <MetricCard label="Projects" value={m.projects} hint="This month" />
        <MetricCard
          label="Volunteer hours"
          value={m.volunteerHours}
          prev={m.volunteerHoursPrev}
          month={month}
        />
        <MetricCard
          label="New volunteers"
          value={m.newVolunteers}
          prev={m.newVolunteersPrev}
          month={month}
        />
      </div>

      <AttentionStrip title="Needs attention" items={data.needsAttention} />

      <div className="grid gap-6 lg:grid-cols-3">
        <EngagementCard engagement={data.engagement} />

        <section className="rounded-md border bg-card p-5">
          <div className="flex items-baseline justify-between">
            <h2 className="text-heading-sm text-contrast">
              Volunteer activity
            </h2>
            <Link
              href={`/volunteers/?clubId=${clubId}`}
              className="text-body-sm-strong text-link hover:underline"
            >
              View all
            </Link>
          </div>
          {data.activity.length ? (
            <ul className="mt-4 space-y-4">
              {data.activity.map((a, i) => (
                <li key={i} className="flex items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-accent text-body-sm-strong text-contrast">
                    {a.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={a.photoUrl}
                        alt=""
                        className="size-full object-cover"
                      />
                    ) : (
                      initials(a.name)
                    )}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-body-md-strong text-contrast">
                      {a.name}
                    </span>
                    <span className="block text-body-sm text-muted-foreground">
                      {a.text} · {timeAgoShort(a.at)}
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-6 text-body-md text-muted-foreground">
              No volunteer activity this month yet.
            </p>
          )}
        </section>

        <section className="flex flex-col rounded-md bg-primary p-5 text-primary-foreground">
          <div className="flex items-center gap-2">
            <GemIcon className="size-5" />
            <h2 className="text-heading-sm">Kindness Quest</h2>
          </div>
          <p className="mt-4 text-heading-lg">
            {data.gems.gemsCollected.toLocaleString("en-GB")}
          </p>
          <p className="text-body-sm">Gems collected this month</p>
          <dl className="mt-4 grid grid-cols-2 gap-3">
            <div>
              <dt className="text-body-sm">Claims approved</dt>
              <dd className="text-heading-sm">{data.gems.claimsApproved}</dd>
            </div>
            <div>
              <dt className="text-body-sm">Volunteers collecting</dt>
              <dd className="text-heading-sm">{data.gems.activePercent}%</dd>
            </div>
          </dl>
          <div className="mt-auto flex items-center justify-between gap-3 pt-5">
            <span className="text-body-md-strong">
              {data.gems.claimsWaiting} claim
              {data.gems.claimsWaiting === 1 ? "" : "s"} waiting
            </span>
            <Button asChild variant="secondary" size="sm">
              <Link href="/gems/">
                {data.gems.canReview ? "Review" : "View"}
              </Link>
            </Button>
          </div>
        </section>
      </div>

      <section className="rounded-md border bg-card">
        <div className="flex items-baseline justify-between px-5 py-4">
          <h2 className="text-heading-sm text-contrast">Projects this month</h2>
          <Link
            href="/projects/"
            className="text-body-sm-strong text-link hover:underline"
          >
            View all
          </Link>
        </div>
        {data.projects.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Project / Date</TableHead>
                <TableHead>Format</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>RSVPs</TableHead>
                <TableHead className="pr-5 text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.projects.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="pl-5">
                    <span className="block text-body-md-strong text-contrast">
                      {p.title ?? "Untitled draft"}
                    </span>
                    <span className="text-body-sm text-muted-foreground">
                      {projectDay(p.startAt)}
                    </span>
                  </TableCell>
                  <TableCell>{formatLabel(p.format)}</TableCell>
                  <TableCell>
                    <ProjectStatusBadge status={p.status} />
                  </TableCell>
                  <TableCell>
                    {["APPROVED", "LIVE", "COMPLETED"].includes(p.status)
                      ? `${p.going} going`
                      : "Not open"}
                  </TableCell>
                  <TableCell className="pr-5 text-right">
                    <Button asChild variant="outline" size="sm">
                      <Link
                        href={
                          p.status === "DRAFT"
                            ? `/projects/edit/?id=${p.id}`
                            : `/projects/view/?id=${p.id}`
                        }
                      >
                        {p.status === "DRAFT" ? "Continue" : "View project"}
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="px-5 pb-8 text-body-md text-muted-foreground">
            No projects this month.
          </p>
        )}
      </section>
      <ClubPerformanceSection clubId={clubId} />
    </div>
  );
}
