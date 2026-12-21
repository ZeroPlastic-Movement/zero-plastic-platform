"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { GaugeIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api } from "@/lib/api";
import {
  BADGE_COLOURS,
  fmtScore,
  type ClubPerformance,
  type ClubResult,
  type ExcellenceView,
} from "@/lib/excellence";
import { BarList, ClassificationBadge, Panel, StatCard, TrendLine } from "./charts";

/** On a completed project's Report tab: the excellence report status and links. */
export function ProjectExcellenceCard({ projectId }: { projectId: string }) {
  const [view, setView] = useState<ExcellenceView | null>(null);
  const [result, setResult] = useState<ClubResult | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api<ExcellenceView>(`/portal/excellence/projects/${projectId}/report`)
      .then((v) => {
        setView(v);
        if (v.evaluation?.published) api<ClubResult>(`/portal/excellence/projects/${projectId}/result`).then(setResult).catch(() => undefined);
      })
      .catch(() => setFailed(true));
  }, [projectId]);
  if (failed) return null;
  if (!view) return <Skeleton className="h-24 w-full" />;
  const status = view.report?.status ?? null;
  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-4 rounded-md border bg-card p-5">
      <div className="flex items-center gap-3">
        <GaugeIcon className="size-8 text-icon-subtle" />
        <div>
          <p className="text-heading-sm text-contrast">Project excellence rating</p>
          <p className="text-body-sm text-muted-foreground">
            {result?.result
              ? `Official score ${fmtScore(result.result.finalScore)} / 100`
              : !status
                ? "Not evaluated yet. Add the excellence report so the project can be rated."
                : status === "DRAFT"
                  ? `Report draft ${view.completion.percent}% complete`
                  : status === "CLARIFICATION_REQUESTED"
                    ? "The national team asked for a clarification"
                    : "Submitted for evaluation"}
          </p>
        </div>
        {result?.result ? <ClassificationBadge classification={result.result.classification} /> : null}
      </div>
      <div className="flex gap-2">
        {result?.result ? (
          <Button asChild variant="outline">
            <Link href={`/excellence/result/?projectId=${projectId}`}>See result</Link>
          </Button>
        ) : null}
        <Button asChild variant={result?.result ? "ghost" : "default"}>
          <Link href={`/excellence/report/?projectId=${projectId}`}>{view.permissions.canEdit ? (status ? "Continue excellence report" : "Start excellence report") : "Open excellence report"}</Link>
        </Button>
      </div>
    </div>
  );
}

/** Club dashboard section: published results only. */
export function ClubPerformanceSection({ clubId }: { clubId: string }) {
  const [data, setData] = useState<ClubPerformance | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api<ClubPerformance>(`/portal/excellence/clubs/${clubId}/performance`)
      .then(setData)
      .catch(() => setFailed(true));
  }, [clubId]);
  if (failed) return null;
  if (!data) return <Skeleton className="h-40 w-full" />;
  return (
    <Panel
      title="Project performance"
      actions={
        <Link href="/excellence/" className="text-body-sm-strong text-link hover:underline">
          View all
        </Link>
      }
    >
      {!data.evaluatedProjects ? (
        <p className="text-body-md text-muted-foreground">
          No published evaluations yet. {data.completedProjects} completed projects are waiting for their excellence report or result.
        </p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard label="Evaluated projects" value={`${data.evaluatedProjects} / ${data.completedProjects}`} />
            <StatCard label="Average score" value={fmtScore(data.averageScore)} hint={data.national ? `National ${fmtScore(data.national.averageScore)}` : undefined} />
            <StatCard label="Median score" value={fmtScore(data.medianScore)} />
            <StatCard label="Highest score" value={fmtScore(data.highestScore)} />
            <StatCard label="Verified Volunteer hours" value={fmtScore(data.verifiedVolunteerHours)} />
            <StatCard label="Follow-ups completed" value={data.followUpCompletion.percent === null ? "–" : `${data.followUpCompletion.percent}%`} hint={`${data.followUpCompletion.completed} of ${data.followUpCompletion.total}`} />
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <div>
              <p className="mb-2 text-body-sm-strong text-contrast">Score trend</p>
              <TrendLine points={data.trend.map((t) => ({ label: t.title, value: t.score }))} height={130} />
              {data.latest ? (
                <p className="mt-2 text-body-sm">
                  Latest: {data.latest.title} · {fmtScore(data.latest.score)} <ClassificationBadge classification={data.latest.classification} />
                </p>
              ) : null}
            </div>
            <div>
              <p className="mb-2 text-body-sm-strong text-contrast">Pillars (average %)</p>
              <BarList max={100} unit="%" rows={data.pillars.map((p) => ({ label: p.name, value: p.averagePercent }))} />
            </div>
            <div>
              <p className="mb-2 text-body-sm-strong text-contrast">Classifications</p>
              <BarList rows={data.classifications.filter((c) => c.count).map((c) => ({ label: c.name, value: c.count, colour: BADGE_COLOURS[c.key] }))} />
              <p className="mt-3 text-body-sm">
                <span className="text-muted-foreground">Strongest:</span> {data.strongest.map((s) => s.name).join(", ") || "–"}
              </p>
              <p className="text-body-sm">
                <span className="text-muted-foreground">To improve:</span> {data.weakest.map((s) => s.name).join(", ") || "–"}
              </p>
            </div>
          </div>
        </div>
      )}
    </Panel>
  );
}
