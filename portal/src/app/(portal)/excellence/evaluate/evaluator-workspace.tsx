"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ClassificationBadge, PillarBars, ScoreRing } from "@/components/excellence/charts";
import { OptionSelect, useCatalogue } from "@/components/excellence/parts";
import { ReportSummary } from "@/components/excellence/report-summary";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import {
  criteriaOf,
  fmtDate,
  fmtScore,
  type EvaluatorView,
  type Rating,
} from "@/lib/excellence";
import { cn } from "@/lib/utils";

export function EvaluatorWorkspace() {
  const projectId = useSearchParams().get("projectId") ?? "";
  const { catalogue } = useCatalogue();
  const [data, setData] = useState<EvaluatorView | null>(null);
  const [ratings, setRatings] = useState<Record<string, Rating>>({});
  const [notes, setNotes] = useState("");
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [active, setActive] = useState<string>("C01");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const d = await api<EvaluatorView>(`/portal/excellence/projects/${projectId}/workspace`);
      setData(d);
      setRatings(Object.fromEntries((d.assignment?.ratings ?? []).map((r) => [r.criterionKey, r])));
      setNotes(d.assignment?.internalNotes ?? "");
      setDirty(false);
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (projectId) void load();
  }, [projectId, load]);

  const save = useCallback(
    async (quiet = false) => {
      if (!data?.assignment) return false;
      setBusy(true);
      try {
        await api(`/portal/excellence/assignments/${data.assignment.id}/ratings`, {
          method: "PUT",
          body: {
            lockVersion: data.assignment.lockVersion,
            internalNotes: notes || null,
            ratings: Object.values(ratings).map((r) => ({ criterionKey: r.criterionKey, rating: r.pending ? null : r.rating, pending: !!r.pending, comment: r.comment || null, justification: r.justification || null, evidenceRefs: r.evidenceRefs ?? [] })),
          },
        });
        if (!quiet) toast.success("Ratings saved");
        await load();
        return true;
      } catch (e) {
        toast.error(errorMessage(e));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [data, ratings, notes, load],
  );

  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => void save(true), 5000);
    return () => clearTimeout(t);
  }, [dirty, ratings, notes, save]);

  const config = data?.framework.config;
  const criteria = useMemo(() => (config ? criteriaOf(config) : []), [config]);

  if (!projectId) return <FormError message="No project selected." />;
  if (error && !data) return <FormError message={error} />;
  if (!data || !catalogue || !config) return <Skeleton className="h-96 w-full" />;

  const a = data.assignment;
  const editable = !!a && a.current && a.status !== "SUBMITTED" && a.conflict === "NO_CONFLICT" && ["IN_PROGRESS", "EVIDENCE_VERIFICATION", "DISCUSSION_SCHEDULED", "DISCUSSION_COMPLETED", "PENDING_MODERATION", "PENDING_APPROVAL"].includes(data.evaluation.stage);
  const crit = criteria.find((c) => c.key === active) ?? criteria[0];
  const r = ratings[crit.key] ?? { criterionKey: crit.key, rating: null, pending: false, comment: null, justification: null };
  const needsJust = r.rating !== null && (r.rating >= config.justification.high || r.rating <= config.justification.low);

  function setR(patch: Partial<Rating>) {
    setRatings((rs) => ({ ...rs, [crit.key]: { ...r, ...patch } }));
    setDirty(true);
  }

  async function conflict(has: boolean) {
    if (!a) return;
    const note = has ? window.prompt("Describe the conflict of interest") : null;
    if (has && !note) return;
    try {
      await api(`/portal/excellence/assignments/${a.id}/conflict`, { method: "POST", body: { conflict: has, note } });
      toast.success(has ? "Conflict declared. The national team will reassign the project." : "No conflict declared. You can start rating.");
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function submit() {
    if (!a) return;
    if (!(await save(true))) return;
    if (!window.confirm("Submit your evaluation? You can’t change it afterwards unless the national team reopens it.")) return;
    try {
      await api(`/portal/excellence/assignments/${a.id}/submit`, { method: "POST" });
      toast.success("Evaluation submitted");
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function verify(subject: string, label: string, status: string) {
    try {
      await api(`/portal/excellence/projects/${projectId}/verifications`, { method: "POST", body: { subject, label, status } });
      toast.success("Verification recorded");
      await load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  // Live preview from the unsaved ratings (display only; the server recalculates on save).
  const live = (() => {
    let total = 0;
    let rated = 0;
    for (const c of criteria) {
      const x = ratings[c.key];
      if (x && !x.pending && x.rating) {
        total += (x.rating / 10) * c.maxMarks;
        rated++;
      }
    }
    return { total: Math.round(total * 100) / 100, rated };
  })();
  const liveClass = live.rated === criteria.length ? [...config.classifications].sort((x, y) => y.min - x.min).find((b) => live.total >= b.min)?.key ?? null : null;

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      <PageHeader
        title={`Evaluate: ${data.report.project.title}`}
        description={`Framework v${data.framework.version} · round ${data.evaluation.round} · due ${fmtDate(a?.dueAt ?? data.evaluation.dueAt)}`}
        actions={
          <Button asChild variant="outline">
            <Link href="/excellence/">Back</Link>
          </Button>
        }
      />
      {data.evaluation.materialChangeAt && !data.evaluation.materialChangeAck ? (
        <Alert variant="destructive">
          <AlertTitle>The club changed the report after evaluation started</AlertTitle>
          <AlertDescription>Check the changed sections before you rate. The national team has been told.</AlertDescription>
        </Alert>
      ) : null}
      {a && a.conflict === "NONE_DECLARED" ? (
        <Alert>
          <AlertTitle>Conflict of interest</AlertTitle>
          <AlertDescription>
            Before you see or rate this project, confirm you have no conflict of interest (for example, you are a Volunteer of this club, a partner, or related to the organisers).
            <span className="mt-3 flex gap-2">
              <Button size="sm" onClick={() => void conflict(false)}>I have no conflict</Button>
              <Button size="sm" variant="outline" onClick={() => void conflict(true)}>I have a conflict</Button>
            </span>
          </AlertDescription>
        </Alert>
      ) : null}
      {a?.conflict === "CONFLICT" ? (
        <Alert variant="destructive">
          <AlertTitle>You declared a conflict of interest</AlertTitle>
          <AlertDescription>{a.conflictNote}. You can’t rate this project.</AlertDescription>
        </Alert>
      ) : null}
      {a?.status === "SUBMITTED" ? (
        <Alert>
          <AlertTitle>Submitted {fmtDate(a.submittedAt)}</AlertTitle>
          <AlertDescription>Your ratings are final for this round. Other evaluators’ ratings are shown beside yours.</AlertDescription>
        </Alert>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="max-h-[calc(100vh-180px)] overflow-y-auto pr-1">
          {a?.conflict === "NONE_DECLARED" ? (
            <p className="rounded-md border bg-card p-6 text-body-md text-muted-foreground">The report opens after you declare whether you have a conflict of interest.</p>
          ) : (
            <ReportSummary view={data.report} catalogue={catalogue} highlight={crit.sections} />
          )}
          {a && a.conflict === "NO_CONFLICT" && data.report.impacts.length ? (
            <div className="mt-3 rounded-md border bg-card p-4">
              <p className="text-body-sm-strong text-contrast">Verify impact claims</p>
              <ul className="mt-2 space-y-1.5 text-body-sm">
                {data.report.impacts.map((i) => (
                  <li key={i.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {i.name}: {i.actual ?? i.qualitativeResult ?? "–"} {i.unit ?? ""} · {(i.verification ?? "PENDING").replace(/_/g, " ").toLowerCase()}
                    </span>
                    <OptionSelect
                      ariaLabel="Verification"
                      allLabel="Set verification…"
                      className="w-48"
                      value={null}
                      onChange={(v) => v && void verify(`impact:${i.id}`, i.name, v)}
                      options={[["VERIFIED", "Verified"], ["PARTIALLY_VERIFIED", "Partially verified"], ["NOT_VERIFIED", "Not verified"], ["PENDING", "Pending"]].map(([value, label]) => ({ value, label }))}
                    />
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="space-y-4">
          <div className="sticky top-16 z-10 flex flex-wrap items-center gap-4 rounded-md border bg-card p-3">
            <ScoreRing score={live.rated ? live.total : null} classification={liveClass} size={84} label="preview" />
            <div className="flex-1 text-body-sm">
              <p className="text-body-md-strong text-contrast">
                {live.rated}/{criteria.length} criteria rated · preview {fmtScore(live.total)}
              </p>
              <p className="text-muted-foreground">Preview only. The official score is calculated by the system after every evaluator submits and moderation is complete.</p>
              {liveClass ? <ClassificationBadge classification={liveClass} className="mt-1" /> : null}
            </div>
            {editable ? (
              <div className="flex gap-2">
                <Button variant="outline" disabled={busy || !dirty} onClick={() => void save()}>
                  {busy ? "Saving…" : dirty ? "Save" : "Saved"}
                </Button>
                <Button disabled={busy} onClick={() => void submit()}>
                  Submit evaluation
                </Button>
              </div>
            ) : null}
          </div>

          {a?.problems.length && editable ? (
            <p className="text-body-sm text-muted-foreground">To submit: {a.problems.slice(0, 6).join(" · ")}</p>
          ) : null}

          <div className="flex flex-wrap gap-1">
            {criteria.map((c) => {
              const x = ratings[c.key];
              return (
                <button
                  key={c.key}
                  type="button"
                  onClick={() => setActive(c.key)}
                  className={cn("rounded border px-2 py-1 text-body-sm", c.key === crit.key ? "border-primary bg-primary/10 text-body-sm-strong" : "hover:bg-muted", x?.pending && "border-warning")}
                  title={c.name}
                >
                  {c.key} {x?.pending ? "?" : x?.rating ?? "·"}
                </button>
              );
            })}
          </div>

          <div className="rounded-md border bg-card p-5">
            <p className="text-body-sm text-muted-foreground">
              Pillar {crit.pillarKey}: {crit.pillarName}
            </p>
            <h2 className="text-heading-sm text-contrast">
              {crit.key}. {crit.name} <span className="text-body-md font-normal text-muted-foreground">(max {crit.maxMarks} marks)</span>
            </h2>
            <p className="mt-1 text-body-md text-muted-foreground">{crit.description}</p>
            {crit.evaluate.length ? (
              <ul className="mt-2 list-disc pl-5 text-body-sm">
                {crit.evaluate.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            ) : null}
            <div className="mt-4 grid gap-1.5" role="radiogroup" aria-label={`Rating for ${crit.name}`}>
              {Array.from({ length: 10 }, (_, i) => 10 - i).map((n) => {
                const guide = crit.rubric[String(n)] ?? (n === 2 ? crit.rubric["1"] : n === 4 ? crit.rubric["3"] : n === 6 ? crit.rubric["5"] : n === 8 ? crit.rubric["7"] : undefined);
                const selected = !r.pending && r.rating === n;
                return (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    disabled={!editable}
                    onClick={() => setR({ rating: n, pending: false })}
                    className={cn("flex items-start gap-3 rounded border px-3 py-1.5 text-left text-body-sm disabled:cursor-default", selected ? "border-primary bg-primary/10" : "hover:bg-muted")}
                  >
                    <span className="w-6 text-body-md-strong text-contrast">{n}</span>
                    <span className={cn("flex-1", crit.rubric[String(n)] ? "text-contrast" : "text-muted-foreground")}>{guide ?? ""}</span>
                    <span className="text-body-xs text-muted-foreground tabular-nums">{fmtScore((n / 10) * crit.maxMarks)}</span>
                  </button>
                );
              })}
            </div>
            <label className="mt-3 flex items-center gap-2 text-body-sm">
              <Checkbox disabled={!editable} checked={!!r.pending} onCheckedChange={(c) => setR({ pending: !!c, rating: c ? null : r.rating })} />
              Pending verification (no rating yet; must be resolved before you submit)
            </label>
            <div className="mt-3 space-y-1">
              <Label htmlFor="comment">Comment</Label>
              <Textarea id="comment" rows={3} disabled={!editable} value={r.comment ?? ""} onChange={(e) => setR({ comment: e.target.value })} />
            </div>
            <div className="mt-3 space-y-1">
              <Label htmlFor="just">
                Justification {needsJust ? <span className="text-destructive">* required for {config.justification.high}–10 and 1–{config.justification.low}</span> : null}
              </Label>
              <Textarea id="just" rows={2} disabled={!editable} value={r.justification ?? ""} onChange={(e) => setR({ justification: e.target.value })} />
            </div>
            {data.others?.length ? (
              <div className="mt-4 rounded-md bg-muted/40 p-3 text-body-sm">
                <p className="text-body-sm-strong text-contrast">Other evaluators</p>
                {data.others.map((o) => (
                  <p key={o.name}>
                    {o.name}: {o.ratings[crit.key] ?? "–"}
                  </p>
                ))}
              </div>
            ) : null}
          </div>

          <div className="rounded-md border bg-card p-5">
            <Label htmlFor="notes">Private notes (only you and the national team see these)</Label>
            <Textarea id="notes" className="mt-1" rows={3} disabled={!editable} value={notes} onChange={(e) => { setNotes(e.target.value); setDirty(true); }} />
          </div>

          {a ? (
            <div className="rounded-md border bg-card p-5">
              <h3 className="mb-3 text-heading-sm text-contrast">Your saved scores by pillar</h3>
              <PillarBars pillars={a.preview.pillars} />
            </div>
          ) : null}

          {data.meetings.length ? (
            <div className="rounded-md border bg-card p-5 text-body-sm">
              <h3 className="mb-2 text-heading-sm text-contrast">Discussion meetings</h3>
              {data.meetings.map((m) => (
                <div key={m.id} className="border-t py-2 first:border-0">
                  <p className="text-body-md-strong text-contrast">
                    {fmtDate(m.scheduledAt)} · {m.format.replace("_", " ").toLowerCase()} · {m.status.toLowerCase()}
                  </p>
                  {(m.answers ?? []).filter((x) => x.answer).map((x) => (
                    <p key={x.question}>
                      <span className="text-muted-foreground">{x.question}</span> {x.answer}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
