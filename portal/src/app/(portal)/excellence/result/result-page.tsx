"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CopyIcon, DownloadIcon, HourglassIcon } from "lucide-react";
import { toast } from "sonner";
import {
  ClassificationBadge,
  Panel,
  PillarBars,
  RadarChart,
  ScoreRing,
} from "@/components/excellence/charts";
import { EmptyState } from "@/components/excellence/parts";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { NATIONAL_ORGANISER } from "@/lib/access";
import { api, downloadFile, errorMessage } from "@/lib/api";
import {
  CLASSIFICATION_NAMES,
  fmtDate,
  fmtNumber,
  fmtScore,
  type ClubPerformance,
  type ClubResult,
} from "@/lib/excellence";

export function ResultPage() {
  const projectId = useSearchParams().get("projectId") ?? "";
  const [data, setData] = useState<ClubResult | null>(null);
  const [national, setNational] = useState<ClubPerformance["national"]>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!projectId) return;
    api<ClubResult>(`/portal/excellence/projects/${projectId}/result`)
      .then((d) => {
        setData(d);
        const clubId = d.project?.club?.id;
        if (clubId && d.published)
          api<ClubPerformance>(`/portal/excellence/clubs/${clubId}/performance`)
            .then((x) => setNational(x.national))
            .catch(() => undefined);
      })
      .catch((e) => setError(errorMessage(e)));
  }, [projectId]);

  if (!projectId) return <FormError message="No project selected." />;
  if (error) return <FormError message={error} />;
  if (!data) return <Skeleton className="h-96 w-full" />;

  if (!data.result || !data.framework || !data.project) {
    return (
      <div className="mx-auto max-w-[900px] space-y-6">
        <PageHeader title="Evaluation result" />
        <EmptyState icon={<HourglassIcon className="size-8" />} title={data.status.label} text="The result appears here once the national team approves and publishes it. Projects that were never evaluated show “Not evaluated”, never a zero.">
          <Button asChild variant="outline">
            <Link href={`/excellence/report/?projectId=${projectId}`}>Open the report</Link>
          </Button>
        </EmptyState>
      </div>
    );
  }

  const r = data.result;
  const pillars = r.pillarResults;
  const nationalPillars = national?.pillars ? pillars.map((p) => national.pillars.find((n) => n.key === p.key)?.averagePercent ?? null) : undefined;

  function summary() {
    const text = `${data!.project!.title} (${data!.clubName ?? NATIONAL_ORGANISER}) earned ${fmtScore(r.finalScore)}/100, ${CLASSIFICATION_NAMES[r.classification] ?? r.classification}, in the ZeroPlastic Project Excellence Rating. Strengths: ${r.strengths.join("; ")}.`;
    void navigator.clipboard.writeText(text).then(() => toast.success("Summary copied"));
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-5">
      <PageHeader
        title={data.project.title}
        description={`${data.clubName ?? NATIONAL_ORGANISER} · ${fmtDate(data.project.startAt)} · ${r.referenceNo}`}
        actions={
          <>
            <Button variant="outline" onClick={summary}>
              <CopyIcon /> Copy summary
            </Button>
            <Button onClick={() => void downloadFile(`/portal/excellence/projects/${projectId}/result/pdf`, `${r.referenceNo}.pdf`).catch((x) => toast.error(errorMessage(x)))}>
              <DownloadIcon /> Download PDF
            </Button>
          </>
        }
      />
      {!data.published ? (
        <Alert>
          <AlertTitle>Not published yet</AlertTitle>
          <AlertDescription>You see this because you are on the national team. The club can’t see it until it is published.</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
        <Panel className="flex flex-col items-center text-center">
          <ScoreRing score={r.finalScore} classification={r.classification} size={190} />
          <ClassificationBadge classification={r.classification} className="mt-3 px-4 py-1 text-body-md-strong" />
          <p className="mt-3 text-body-sm text-muted-foreground">
            Rated by {r.evaluatorCount} independent evaluators · approved {fmtDate(r.approvedAt)}
            {r.publishedAt ? ` · published ${fmtDate(r.publishedAt)}` : ""} · framework v{data.framework.version}
          </p>
        </Panel>
        <Panel title="Pillar performance">
          <div className="grid items-center gap-4 md:grid-cols-2">
            <RadarChart axes={pillars.map((p) => p.name)} values={pillars.map((p) => p.percent)} compare={nationalPillars} />
            <PillarBars pillars={pillars} />
          </div>
        </Panel>
      </div>

      <Panel title="Criterion scores">
        <div className="overflow-x-auto">
          <table className="w-full text-body-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="py-1 font-normal">Criterion</th>
                <th className="font-normal">Rating /10</th>
                <th className="font-normal">Marks</th>
                <th className="font-normal">Max</th>
              </tr>
            </thead>
            <tbody>
              {data.framework.pillars.map((p) => (
                <PillarRows key={p.key} pillar={p} criteria={r.criterionResults} />
              ))}
              {r.shortNoticeMarks ? (
                <tr className="border-t">
                  <td className="py-1.5">Sent less than 7 days before the event</td>
                  <td />
                  <td>−{r.shortNoticeMarks}</td>
                  <td />
                </tr>
              ) : null}
              <tr className="border-t-2">
                <td className="py-1.5 text-body-md-strong">Final score</td>
                <td />
                <td className="text-body-md-strong">{fmtScore(r.finalScore)}</td>
                <td>100</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Panel>

      <div className="grid gap-4 md:grid-cols-2">
        <Panel title="Key strengths">
          <ol className="list-decimal space-y-1 pl-5 text-body-md">
            {r.strengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </Panel>
        <Panel title="Areas for improvement">
          <ol className="list-decimal space-y-1 pl-5 text-body-md">
            {r.improvements.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
        </Panel>
      </div>
      <Panel title="Evaluator comments">
        <p className="whitespace-pre-wrap text-body-md">{r.overallComments}</p>
        <h3 className="mt-4 text-body-md-strong text-contrast">Recommendations</h3>
        <p className="whitespace-pre-wrap text-body-md">{r.recommendations}</p>
      </Panel>

      {data.impacts?.length ? (
        <Panel title="Impact">
          <table className="w-full text-body-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="font-normal">Indicator</th>
                <th className="font-normal">Target</th>
                <th className="font-normal">Result</th>
                <th className="font-normal">Achieved</th>
                <th className="font-normal">Verification</th>
              </tr>
            </thead>
            <tbody>
              {data.impacts.map((i) => (
                <tr key={i.name} className="border-t">
                  <td className="py-1">{i.name}</td>
                  <td>{i.target === null ? "–" : `${fmtNumber(i.target)} ${i.unit ?? ""}`}</td>
                  <td>{i.qualitativeResult ?? (i.actual === null ? "–" : `${fmtNumber(i.actual)} ${i.unit ?? ""}`)} <span className="text-muted-foreground">({i.dataType.toLowerCase().replace("_", "-")})</span></td>
                  <td>{i.targetAchievement?.value != null ? `${fmtScore(i.targetAchievement.value)}%` : "–"}</td>
                  <td>{i.verification.replace(/_/g, " ").toLowerCase()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Panel>
      ) : null}

      {data.volunteers ? (
        <Panel title="Volunteers">
          <div className="grid gap-3 text-body-sm sm:grid-cols-4">
            {[
              ["Registered", data.volunteers.stats.registeredVolunteers],
              ["Attended", data.volunteers.stats.attendedVolunteers],
              ["Volunteer hours", data.volunteers.stats.volunteerHours],
              ["Attendance rate", data.volunteers.metrics.attendanceRate?.value, "%"],
            ].map(([label, v, unit]) => (
              <div key={label as string} className="rounded-md border p-3">
                <p className="text-muted-foreground">{label as string}</p>
                <p className="text-heading-sm text-contrast">{v === null || v === undefined ? "–" : `${fmtScore(v as number)}${(unit as string) ?? ""}`}</p>
              </div>
            ))}
          </div>
        </Panel>
      ) : null}

      {data.followUps?.length ? (
        <Panel title="Follow-up commitments">
          <ul className="space-y-1 text-body-sm">
            {data.followUps.map((f) => (
              <li key={f.id}>
                {f.activity} · due {fmtDate(f.dueDate)} · {f.status.replace(/_/g, " ").toLowerCase()}
                {f.overdue ? " · overdue" : ""}
              </li>
            ))}
          </ul>
          <Link href={`/excellence/report/?projectId=${projectId}`} className="mt-2 inline-block text-body-sm text-link hover:underline">
            Post follow-up updates
          </Link>
        </Panel>
      ) : null}

      {data.discussionFeedback?.length ? (
        <Panel title="Feedback from the discussion">
          {data.discussionFeedback.map((d) => (
            <div key={d.date} className="text-body-md">
              <p className="text-body-sm text-muted-foreground">{fmtDate(d.date)}</p>
              <p className="whitespace-pre-wrap">{d.feedback}</p>
              {d.followUpRequirements ? <p className="mt-1">Follow-up: {d.followUpRequirements}</p> : null}
            </div>
          ))}
        </Panel>
      ) : null}
    </div>
  );
}

function PillarRows({
  pillar,
  criteria,
}: {
  pillar: { key: string; name: string; criteria: { key: string; name: string; maxMarks: number }[] };
  criteria: { key: string; rating: number | null; weighted: string | null }[];
}) {
  return (
    <>
      <tr className="border-t bg-muted/40">
        <td colSpan={4} className="py-1 text-body-sm-strong text-contrast">
          {pillar.key}. {pillar.name}
        </td>
      </tr>
      {pillar.criteria.map((c) => {
        const x = criteria.find((y) => y.key === c.key);
        return (
          <tr key={c.key} className="border-t">
            <td className="py-1">
              {c.key} {c.name}
            </td>
            <td>{x?.rating == null ? "–" : fmtScore(x.rating)}</td>
            <td>{x?.weighted == null ? "–" : fmtScore(Number(x.weighted))}</td>
            <td>{c.maxMarks}</td>
          </tr>
        );
      })}
    </>
  );
}
