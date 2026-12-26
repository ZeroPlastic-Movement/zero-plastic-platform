"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PlusIcon } from "lucide-react";
import { FormError } from "@/components/form-error";
import { ProjectStatusBadge } from "@/components/project-badges";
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
import { useClubSide } from "@/lib/club-side";
import type { DistrictDashboard as Data } from "@/lib/types";
import { cn } from "@/lib/utils";
import {
  AttentionStrip,
  EngagementCard,
  MetricCard,
  MonthBars,
  MonthPicker,
} from "./dashboard-parts";

export function DistrictDashboard({
  districtId,
  month,
  onMonth,
  onLoaded,
}: {
  districtId: string | null;
  month: string;
  onMonth: (m: string) => void;
  onLoaded?: (d: Data) => void;
}) {
  const { addTo } = useClubSide();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let stale = false;
    const qs = addTo(new URLSearchParams({ month }));
    if (districtId) qs.set("districtId", districtId);
    api<Data>(`/portal/dashboard/district?${qs}`)
      .then((d) => {
        if (stale) return;
        setData(d);
        setError(null);
        onLoaded?.(d);
      })
      .catch((err) => {
        if (!stale) setError(errorMessage(err));
      });
    return () => {
      stale = true;
    };
  }, [districtId, month, onLoaded, addTo]);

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
        <Button asChild>
          <Link href="/chapters/new/">
            <PlusIcon /> Create chapter
          </Link>
        </Button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          label="Plastic collected"
          value={m.plasticKg}
          unit="kg"
          prev={m.plasticKgPrev}
          month={month}
        />
        <MetricCard
          label="Volunteer hours"
          value={m.volunteerHours}
          prev={m.volunteerHoursPrev}
          month={month}
        />
        <MetricCard
          label="Projects"
          value={m.projects}
          prev={m.projectsPrev}
          month={month}
        />
        <MetricCard
          label="Active volunteers"
          value={m.activeVolunteers}
          prev={m.activeVolunteersPrev}
          month={month}
        />
      </div>
      <p className="-mt-3 text-body-sm text-muted-foreground">
        Plastic counts once a report is approved. Active volunteers checked in
        to at least one project this month.
      </p>

      <AttentionStrip
        title={`${data.waitingTotal} item${data.waitingTotal === 1 ? "" : "s"} waiting for you`}
        items={data.waiting}
      />

      <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
        <section className="rounded-md border bg-card p-5">
          <h2 className="text-heading-sm text-contrast">Impact trend</h2>
          <div className="mt-4 grid gap-8 md:grid-cols-2">
            <MonthBars
              title="Plastic collected (kg)"
              unit="kg"
              data={data.trend.map((t) => ({
                month: t.month,
                value: t.plasticKg,
              }))}
            />
            <MonthBars
              title="Volunteer hours"
              unit="hours"
              data={data.trend.map((t) => ({
                month: t.month,
                value: t.volunteerHours,
              }))}
            />
          </div>
        </section>
        <EngagementCard engagement={data.engagement} />
      </div>

      <section className="rounded-md border bg-card">
        <div className="flex items-baseline justify-between px-5 py-4">
          <h2 className="text-heading-sm text-contrast">
            Upcoming projects · next 14 days
          </h2>
          <Link
            href="/projects/"
            className="text-body-sm-strong text-link hover:underline"
          >
            View all
          </Link>
        </div>
        {data.upcoming.length ? (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="pl-5">Project / Date</TableHead>
                <TableHead>Chapter</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="pr-5 text-right">Action</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.upcoming.map((p) => (
                <TableRow key={p.id}>
                  <TableCell className="pl-5">
                    <span className="block text-body-md-strong text-contrast">
                      {p.title}
                    </span>
                    <span className="text-body-sm text-muted-foreground">
                      {new Date(p.startAt).toLocaleString("en-GB", {
                        weekday: "short",
                        day: "numeric",
                        month: "short",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </TableCell>
                  <TableCell>{p.club.name}</TableCell>
                  <TableCell>
                    <ProjectStatusBadge status={p.status} />
                  </TableCell>
                  <TableCell className="pr-5 text-right">
                    <Button asChild variant="outline" size="sm">
                      <Link href={`/projects/view/?id=${p.id}`}>
                        {p.status === "PENDING_REVIEW"
                          ? "Review project"
                          : "View project"}
                      </Link>
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="px-5 pb-8 text-body-md text-muted-foreground">
            No projects in the next 14 days.
          </p>
        )}
      </section>

      <ChapterActivity data={data.chapterActivity} />
    </div>
  );
}

// Projects per week: an ordered count, so one hue getting darker (sequential), with a legend.
const CELL = [
  "var(--muted)",
  "color-mix(in oklab, var(--primary) 35%, white)",
  "color-mix(in oklab, var(--primary) 70%, white)",
  "var(--primary-pressed)",
];

function ChapterActivity({ data }: { data: Data["chapterActivity"] }) {
  const label = (iso: string) =>
    new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
  return (
    <section className="rounded-md border bg-card p-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-heading-sm text-contrast">Chapter activity</h2>
          <p className="text-body-sm text-muted-foreground">
            Projects per week, last 12 weeks. Darker means more projects. Click
            a row to open the chapter.
          </p>
        </div>
        <Link
          href="/chapters/"
          className="text-body-sm-strong text-link hover:underline"
        >
          View all chapters
        </Link>
      </div>
      {data.rows.length ? (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full border-separate border-spacing-[3px]">
            <thead>
              <tr>
                <th className="w-[260px]" />
                {data.weeks.map((w, i) => (
                  <th
                    key={w}
                    className="text-left text-body-sm font-normal text-muted-foreground"
                  >
                    {i % 3 === 0 ? label(w) : ""}
                  </th>
                ))}
                <th />
              </tr>
            </thead>
            <tbody>
              {data.rows.map((r) => (
                <tr key={r.clubId} className="group">
                  <td className="pr-3">
                    <Link
                      href={`/chapters/view/?id=${r.clubId}`}
                      className="flex items-center gap-2 text-body-md text-contrast group-hover:underline"
                    >
                      <span className="truncate">{r.name}</span>
                      {r.noLeader ? (
                        <Badge data-tone="amber">No leader</Badge>
                      ) : null}
                      {r.deactivated ? (
                        <Badge data-tone="muted">Deactivated</Badge>
                      ) : null}
                    </Link>
                  </td>
                  {r.counts.map((c, i) => (
                    <td
                      key={i}
                      title={`${r.name}, week of ${label(data.weeks[i])}: ${c} project${c === 1 ? "" : "s"}`}
                      className="h-7 min-w-7 rounded-[4px]"
                      style={{ background: CELL[Math.min(c, 3)] }}
                    />
                  ))}
                  <td className="pl-3 text-right text-body-sm whitespace-nowrap text-muted-foreground">
                    {r.total} project{r.total === 1 ? "" : "s"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-3 flex items-center gap-3 text-body-sm text-muted-foreground">
            {["No projects", "1", "2", "3+"].map((t, i) => (
              <span key={t} className="flex items-center gap-1.5">
                <span
                  className={cn("size-3 rounded-sm border")}
                  style={{ background: CELL[i] }}
                />
                {t}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <p className="mt-4 text-body-md text-muted-foreground">
          No chapters yet.
        </p>
      )}
    </section>
  );
}
