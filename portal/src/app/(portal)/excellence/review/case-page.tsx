"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { DownloadIcon } from "lucide-react";
import { toast } from "sonner";
import { ClassificationBadge, Panel, PillarBars, ScoreRing } from "@/components/excellence/charts";
import { OptionSelect, useCatalogue } from "@/components/excellence/parts";
import { ReportSummary } from "@/components/excellence/report-summary";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { ReasonDialog } from "@/components/reason-dialog";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { hostName } from "@/lib/access";
import { api, downloadFile, errorMessage } from "@/lib/api";
import {
  criteriaOf,
  fmtDate,
  fmtDateTime,
  fmtScore,
  type CaseView,
  type Catalogue,
  type Meeting,
} from "@/lib/excellence";

type Act = (path: string, body?: unknown, msg?: string, method?: string) => Promise<boolean>;

export function CasePage() {
  const projectId = useSearchParams().get("projectId") ?? "";
  const { catalogue } = useCatalogue();
  const [data, setData] = useState<CaseView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reasonFor, setReasonFor] = useState<null | "reopen" | "archive">(null);

  const load = useCallback(async () => {
    try {
      setData(await api<CaseView>(`/portal/excellence/projects/${projectId}/case`));
      setError(null);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (projectId) void load();
  }, [projectId, load]);

  const act: Act = useCallback(
    async (path, body, msg, method = "POST") => {
      try {
        await api(`/portal/excellence${path}`, { method, body });
        if (msg) toast.success(msg);
        await load();
        return true;
      } catch (e) {
        toast.error(errorMessage(e));
        return false;
      }
    },
    [load],
  );

  if (!projectId) return <FormError message="No project selected." />;
  if (error && !data) return <FormError message={error} />;
  if (!data || !catalogue) return <Skeleton className="h-96 w-full" />;

  const p = `/projects/${projectId}`;
  const e = data.evaluation;
  const rpt = data.report.report;
  const admin = data.roles.admin;

  return (
    <div className="mx-auto max-w-[1280px] space-y-5">
      <PageHeader
        title={data.report.project.title}
        description={
          <>
            {hostName(data.report.project)} · {data.report.project.district?.name ?? "–"} · {fmtDate(data.report.project.startAt)} ·{" "}
            <Link className="text-link hover:underline" href={`/excellence/report/?projectId=${projectId}`}>
              Report form
            </Link>
          </>
        }
        actions={
          <>
            {e?.results.some((r) => !r.supersededAt) ? (
              <Button variant="outline" onClick={() => void downloadFile(`/portal/excellence${p}/result/pdf`, "evaluation.pdf").catch((x) => toast.error(errorMessage(x)))}>
                <DownloadIcon /> PDF
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link href="/excellence/">Back</Link>
            </Button>
          </>
        }
      />

      <div className="flex flex-wrap items-center gap-2 text-body-sm">
        <Badge variant="secondary">Report: {rpt ? rpt.status.replace(/_/g, " ").toLowerCase() : "not started"}</Badge>
        {e ? <Badge variant="secondary">Evaluation: {e.stageLabel} · round {e.round}</Badge> : null}
        {data.withheld ? <Badge variant="outline" className="border-destructive text-destructive">Result withheld: investigation open</Badge> : null}
        {e?.dueAt ? <span className="text-muted-foreground">Due {fmtDate(e.dueAt)}</span> : null}
      </div>

      {e?.materialChangeAt && !e.materialChangeAck ? (
        <Alert variant="destructive">
          <AlertTitle>Material change after evaluation started ({fmtDate(e.materialChangeAt)})</AlertTitle>
          <AlertDescription>
            The club changed key figures or evidence. Evaluators have been told.
            {admin ? (
              <Button size="sm" className="mt-2 block" onClick={() => void act(`${p}/material-change/ack`, undefined, "Change acknowledged")}>
                Acknowledge
              </Button>
            ) : null}
          </AlertDescription>
        </Alert>
      ) : null}

      <Tabs defaultValue="overview">
        <TabsList className="flex-wrap">
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="report">Report</TabsTrigger>
          <TabsTrigger value="evaluators">Evaluators</TabsTrigger>
          <TabsTrigger value="discussion">Discussion</TabsTrigger>
          <TabsTrigger value="verification">Verification</TabsTrigger>
          <TabsTrigger value="moderation">Moderation{e?.moderation.some((m) => m.resolvedRating === null) ? " •" : ""}</TabsTrigger>
          <TabsTrigger value="approval">Approval</TabsTrigger>
          {admin ? <TabsTrigger value="compliance">Compliance</TabsTrigger> : null}
          <TabsTrigger value="followups">Follow-ups</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4 pt-4">
          {admin ? <ReportActions data={data} act={act} p={p} onArchive={() => setReasonFor("archive")} /> : null}
          <Panel title="Timeline">
            {data.timeline.length ? (
              <ol className="space-y-1.5 text-body-sm">
                {data.timeline.map((t) => (
                  <li key={t.id} className="flex gap-3">
                    <span className="w-40 shrink-0 text-muted-foreground">{fmtDateTime(t.at)}</span>
                    <span>
                      <strong className="text-contrast">{t.type.replace(/_/g, " ").toLowerCase()}</strong>
                      {t.by ? ` · ${t.by}` : ""}
                      {t.data && (t.data as { reason?: string }).reason ? ` · “${(t.data as { reason?: string }).reason}”` : ""}
                    </span>
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-body-sm text-muted-foreground">Nothing has happened yet.</p>
            )}
          </Panel>
        </TabsContent>

        <TabsContent value="report" className="pt-4">
          <ReportSummary view={data.report} catalogue={catalogue} />
        </TabsContent>

        <TabsContent value="evaluators" className="space-y-4 pt-4">
          {e ? <Evaluators data={data} act={act} p={p} catalogue={catalogue} /> : <NotStarted />}
        </TabsContent>

        <TabsContent value="discussion" className="space-y-4 pt-4">
          {e ? <Discussion data={data} act={act} p={p} catalogue={catalogue} /> : <NotStarted />}
        </TabsContent>

        <TabsContent value="verification" className="space-y-4 pt-4">
          {e ? <VerificationTab data={data} act={act} p={p} /> : <NotStarted />}
        </TabsContent>

        <TabsContent value="moderation" className="space-y-4 pt-4">
          {e ? <Moderation data={data} act={act} catalogue={catalogue} /> : <NotStarted />}
        </TabsContent>

        <TabsContent value="approval" className="space-y-4 pt-4">
          {e ? <Approval data={data} act={act} p={p} onReopen={() => setReasonFor("reopen")} /> : <NotStarted />}
        </TabsContent>

        {admin ? (
          <TabsContent value="compliance" className="space-y-4 pt-4">
            <Compliance data={data} act={act} p={p} catalogue={catalogue} />
          </TabsContent>
        ) : null}

        <TabsContent value="followups" className="space-y-4 pt-4">
          <Panel title="Follow-up commitments">
            {data.report.followUps.length ? (
              <ul className="space-y-2 text-body-sm">
                {data.report.followUps.map((f) => (
                  <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                    <span>
                      <strong className="text-contrast">{f.activity}</strong> · due {fmtDate(f.dueDate)} · club says {f.status.replace(/_/g, " ").toLowerCase()}
                      {f.clubUpdate ? ` · “${f.clubUpdate}”` : ""} · {f.verification.replace(/_/g, " ").toLowerCase()}
                      {f.overdue ? " · overdue" : ""}
                    </span>
                    {admin ? (
                      <OptionSelect
                        ariaLabel="Verify follow-up"
                        allLabel="Verify…"
                        className="w-48"
                        value={null}
                        onChange={(v) => {
                          if (!v) return;
                          const note = window.prompt("Verification note (optional)") ?? "";
                          void act(`/follow-ups/${f.id}/verify`, { verification: v, note }, "Follow-up verified");
                        }}
                        options={[["VERIFIED", "Verified"], ["PARTIALLY_VERIFIED", "Partially verified"], ["NOT_VERIFIED", "Not verified"]].map(([value, label]) => ({ value, label }))}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-body-sm text-muted-foreground">No follow-up commitments.</p>
            )}
          </Panel>
        </TabsContent>
      </Tabs>

      <ReasonDialog
        open={reasonFor !== null}
        title={reasonFor === "reopen" ? "Reopen evaluation" : "Archive evaluation"}
        text={reasonFor === "reopen" ? "The current result is kept but marked superseded, and a new round starts with the same evaluators. Say why." : "Archived evaluations leave the active lists. Say why."}
        button={reasonFor === "reopen" ? "Reopen" : "Archive"}
        onOpenChange={(o) => !o && setReasonFor(null)}
        onConfirm={async (reason) => {
          const ok = reasonFor === "reopen" ? await act(`${p}/reopen`, { reason }, "Evaluation reopened") : await act(`${p}/stage`, { stage: "ARCHIVED", reason }, "Evaluation archived");
          if (ok) setReasonFor(null);
        }}
      />
    </div>
  );
}

function NotStarted() {
  return <p className="rounded-md border bg-card p-6 text-body-md text-muted-foreground">The evaluation starts once the national team accepts the report.</p>;
}

function ReportActions({ data, act, p, onArchive }: { data: CaseView; act: Act; p: string; onArchive: () => void }) {
  const [clar, setClar] = useState({ message: "", fields: "", evidence: false, due: "" });
  const rpt = data.report.report;
  const status = rpt?.status;
  const open = data.report.clarifications.filter((c) => c.status === "OPEN");
  return (
    <Panel title="Report review">
      {!rpt || status === "DRAFT" ? (
        <p className="text-body-md text-muted-foreground">The club hasn’t submitted the report yet ({data.report.completion.percent}% complete).</p>
      ) : (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-2">
            {status === "SUBMITTED" || status === "RESUBMITTED" ? (
              <Button variant="outline" onClick={() => void act(`${p}/review/start`, undefined, "Review started")}>
                Start review
              </Button>
            ) : null}
            {status !== "ACCEPTED" ? (
              <Button onClick={() => void act(`${p}/review/accept`, undefined, "Accepted. Evaluation opened with the current framework.")}>Accept for evaluation</Button>
            ) : null}
            {data.evaluation && data.evaluation.stage !== "ARCHIVED" ? (
              <>
                {data.evaluation.stage !== "EVIDENCE_VERIFICATION" && !["APPROVED", "PUBLISHED"].includes(data.evaluation.stage) ? (
                  <Button variant="outline" onClick={() => void act(`${p}/stage`, { stage: "EVIDENCE_VERIFICATION" }, "Moved back to evidence verification")}>
                    Back to evidence verification
                  </Button>
                ) : null}
                <Button variant="ghost" onClick={onArchive}>
                  Archive
                </Button>
              </>
            ) : null}
          </div>
          {open.map((c) => (
            <div key={c.id} className="rounded-md border border-warning/50 p-3 text-body-sm">
              <p>
                <strong>Open clarification:</strong> {c.message} {c.dueAt ? `· due ${fmtDate(c.dueAt)}` : ""}
              </p>
              <Button size="sm" variant="ghost" onClick={() => void act(`/clarifications/${c.id}/close`, undefined, "Clarification closed")}>
                Close request
              </Button>
            </div>
          ))}
          {status !== "ACCEPTED" ? (
            <div className="space-y-2 rounded-md border p-3">
              <p className="text-body-sm-strong text-contrast">Request clarification or more evidence</p>
              <Textarea rows={2} placeholder="What the club needs to fix or explain" value={clar.message} onChange={(x) => setClar({ ...clar, message: x.target.value })} />
              <div className="grid gap-2 sm:grid-cols-3">
                <Input placeholder="Sections, e.g. F, I" value={clar.fields} onChange={(x) => setClar({ ...clar, fields: x.target.value })} />
                <Input type="date" aria-label="Reply by" value={clar.due} onChange={(x) => setClar({ ...clar, due: x.target.value })} />
                <label className="flex items-center gap-2 text-body-sm">
                  <Checkbox checked={clar.evidence} onCheckedChange={(c) => setClar({ ...clar, evidence: !!c })} /> Additional evidence needed
                </label>
              </div>
              <Button
                size="sm"
                disabled={clar.message.trim().length < 5}
                onClick={async () => {
                  const ok = await act(`${p}/clarifications`, { message: clar.message, fields: clar.fields.split(/[,\s]+/).filter(Boolean), evidenceRequested: clar.evidence, dueAt: clar.due || null }, "Clarification requested. The report is unlocked for the club.");
                  if (ok) setClar({ message: "", fields: "", evidence: false, due: "" });
                }}
              >
                Send request
              </Button>
            </div>
          ) : null}
        </div>
      )}
    </Panel>
  );
}

function Evaluators({ data, act, p, catalogue }: { data: CaseView; act: Act; p: string; catalogue: Catalogue }) {
  const e = data.evaluation!;
  const [pick, setPick] = useState<string | null>(null);
  const [replaces, setReplaces] = useState<string | null>(null);
  const config = data.framework?.config ?? catalogue.framework.config;
  const criteria = criteriaOf(config);
  const current = e.assignments.filter((a) => a.round === e.round && a.status !== "REMOVED");
  const agg = new Map(e.aggregates.map((x) => [x.key, x]));
  return (
    <>
      <Panel title={`Evaluators (round ${e.round}) · minimum ${config.minEvaluators}`}>
        <ul className="space-y-2 text-body-sm">
          {e.assignments
            .filter((a) => a.round === e.round)
            .map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-md border p-3">
                <span>
                  <strong className="text-contrast">{a.name}</strong> · {a.status.replace(/_/g, " ").toLowerCase()} · conflict: {a.conflict.replace(/_/g, " ").toLowerCase()}
                  {a.conflictNote ? ` (“${a.conflictNote}”)` : ""} · due {fmtDate(a.dueAt)}
                  {a.overdue ? <span className="text-destructive"> · overdue</span> : null}
                  {a.preview !== null ? ` · their score ${fmtScore(a.preview)}` : ""}
                  {a.removedReason ? ` · removed: ${a.removedReason}` : ""}
                </span>
                {data.roles.admin && a.status !== "REMOVED" && a.status !== "SUBMITTED" ? (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      const reason = window.prompt("Why remove this evaluator?");
                      if (reason) void act(`/assignments/${a.id}/remove`, { reason }, "Evaluator removed");
                    }}
                  >
                    Remove
                  </Button>
                ) : null}
              </li>
            ))}
        </ul>
        {data.roles.admin ? (
          <div className="mt-4 flex flex-wrap items-end gap-2">
            <div className="w-64">
              <OptionSelect ariaLabel="Evaluator" allLabel="Choose an evaluator…" value={pick} onChange={setPick} options={data.panel.filter((m) => m.isEvaluator && m.active && !current.some((a) => a.portalUserId === m.portalUserId)).map((m) => ({ value: m.portalUserId, label: `${m.name} (${m.openAssignments} open)` }))} />
            </div>
            <div className="w-64">
              <OptionSelect ariaLabel="Replaces" allLabel="Additional evaluator" value={replaces} onChange={setReplaces} options={current.filter((a) => a.status !== "SUBMITTED").map((a) => ({ value: a.id, label: `Replaces ${a.name}` }))} />
            </div>
            <Button
              disabled={!pick}
              onClick={async () => {
                const reason = replaces ? window.prompt("Why replace the evaluator?") : null;
                if (replaces && !reason) return;
                if (await act(`${p}/assignments`, { portalUserId: pick, replacesAssignmentId: replaces, reason }, "Evaluator assigned and notified")) {
                  setPick(null);
                  setReplaces(null);
                }
              }}
            >
              Assign
            </Button>
            {!data.panel.some((m) => m.isEvaluator) ? <p className="text-body-sm text-muted-foreground">No evaluators on the panel yet. The super admin adds them in Settings.</p> : null}
          </div>
        ) : null}
      </Panel>
      <Panel title="Ratings (visible to the national team and moderators only)">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-body-sm">
            <thead>
              <tr className="text-left text-muted-foreground">
                <th className="font-normal">Criterion</th>
                {current.map((a) => (
                  <th key={a.id} className="font-normal">
                    {a.name}
                  </th>
                ))}
                <th className="font-normal">Average</th>
                <th className="font-normal">Spread</th>
                <th className="font-normal">Final</th>
              </tr>
            </thead>
            <tbody>
              {criteria.map((c) => {
                const g = agg.get(c.key);
                return (
                  <tr key={c.key} className="border-t">
                    <td className="py-1.5" title={c.name}>
                      {c.key} {c.name}
                    </td>
                    {current.map((a) => {
                      const r = a.ratings.find((x) => x.criterionKey === c.key);
                      return (
                        <td key={a.id} title={[r?.comment, r?.justification].filter(Boolean).join(" · ")}>
                          {r?.pending ? "pending" : (r?.rating ?? "–")}
                        </td>
                      );
                    })}
                    <td>{g?.average ? fmtScore(Number(g.average)) : "–"}</td>
                    <td className={g?.flagged ? "text-destructive" : ""}>{g ? g.spread : "–"}</td>
                    <td>{g?.finalRating ? fmtScore(Number(g.finalRating)) : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}

function Discussion({ data, act, p, catalogue }: { data: CaseView; act: Act; p: string; catalogue: Catalogue }) {
  const e = data.evaluation!;
  const [form, setForm] = useState({ when: "", format: "ONLINE", place: "", reps: "", chair: "" });
  const questions = (data.framework?.config ?? catalogue.framework.config).discussionQuestions;
  return (
    <>
      {e.meetings.map((m) => (
        <MeetingCard key={m.id} m={m} act={act} admin={data.roles.admin} />
      ))}
      {data.roles.admin ? (
        <Panel title="Schedule a discussion meeting">
          <p className="mb-3 text-body-sm text-muted-foreground">The club is notified. The {questions.length} standard questions are added to the meeting record.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <Input type="datetime-local" aria-label="Date and time" value={form.when} onChange={(x) => setForm({ ...form, when: x.target.value })} />
            <OptionSelect ariaLabel="Format" allowEmpty={false} value={form.format} onChange={(v) => setForm({ ...form, format: v ?? "ONLINE" })} options={[["ONLINE", "Online"], ["IN_PERSON", "In person"], ["PHONE", "Phone"]].map(([value, label]) => ({ value, label }))} />
            <Input placeholder="Place or meeting link" value={form.place} onChange={(x) => setForm({ ...form, place: x.target.value })} />
            <Input placeholder="Club representatives (comma separated)" className="sm:col-span-2" value={form.reps} onChange={(x) => setForm({ ...form, reps: x.target.value })} />
            <Input placeholder="Chairperson" value={form.chair} onChange={(x) => setForm({ ...form, chair: x.target.value })} />
          </div>
          <Button
            className="mt-3"
            disabled={!form.when}
            onClick={async () => {
              const ok = await act(
                `${p}/meetings`,
                {
                  scheduledAt: new Date(form.when).toISOString(),
                  format: form.format,
                  place: form.place || null,
                  evaluatorIds: e.assignments.filter((a) => a.round === e.round && a.status !== "REMOVED").map((a) => a.portalUserId),
                  clubRepresentatives: form.reps.split(",").map((n) => n.trim()).filter(Boolean).map((name) => ({ name })),
                  chairperson: form.chair || null,
                },
                "Meeting scheduled",
              );
              if (ok) setForm({ when: "", format: "ONLINE", place: "", reps: "", chair: "" });
            }}
          >
            Schedule
          </Button>
        </Panel>
      ) : null}
    </>
  );
}

function MeetingCard({ m, act, admin }: { m: Meeting; act: Act; admin: boolean }) {
  const [answers, setAnswers] = useState(m.answers ?? []);
  const [notes, setNotes] = useState({ internalNotes: m.internalNotes ?? "", clubFeedback: m.clubFeedback ?? "", followUpRequirements: m.followUpRequirements ?? "", clarifications: m.clarifications ?? "" });
  return (
    <Panel title={`${fmtDateTime(m.scheduledAt)} · ${m.format.replace("_", " ").toLowerCase()} · ${m.status.toLowerCase()}`}>
      <p className="mb-3 text-body-sm text-muted-foreground">
        {m.place ?? ""} {m.clubRepresentatives.length ? `· Club: ${m.clubRepresentatives.map((r) => r.name).join(", ")}` : ""} {m.chairperson ? `· Chair: ${m.chairperson}` : ""}
      </p>
      <div className="space-y-3">
        {answers.map((a, i) => (
          <div key={i} className="space-y-1">
            <Label>{a.question}</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              <Textarea rows={2} placeholder="Club’s answer" value={a.answer ?? ""} onChange={(x) => setAnswers(answers.map((y, j) => (j === i ? { ...y, answer: x.target.value } : y)))} />
              <Textarea rows={2} placeholder="Evaluator observation" value={a.observation ?? ""} onChange={(x) => setAnswers(answers.map((y, j) => (j === i ? { ...y, observation: x.target.value } : y)))} />
            </div>
          </div>
        ))}
        <div className="grid gap-2 sm:grid-cols-2">
          <div className="space-y-1">
            <Label>Feedback shared with the club</Label>
            <Textarea rows={2} value={notes.clubFeedback} onChange={(x) => setNotes({ ...notes, clubFeedback: x.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Follow-up requirements</Label>
            <Textarea rows={2} value={notes.followUpRequirements} onChange={(x) => setNotes({ ...notes, followUpRequirements: x.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Clarifications received</Label>
            <Textarea rows={2} value={notes.clarifications} onChange={(x) => setNotes({ ...notes, clarifications: x.target.value })} />
          </div>
          <div className="space-y-1">
            <Label>Internal notes (never shown to the club)</Label>
            <Textarea rows={2} value={notes.internalNotes} onChange={(x) => setNotes({ ...notes, internalNotes: x.target.value })} />
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => void act(`/meetings/${m.id}`, { answers, ...notes }, "Meeting record saved", "PATCH")}>
            Save record
          </Button>
          {admin && m.status === "SCHEDULED" ? (
            <>
              <Button onClick={() => void act(`/meetings/${m.id}`, { answers, ...notes, status: "COMPLETED" }, "Meeting marked completed", "PATCH")}>Mark completed</Button>
              <Button variant="ghost" onClick={() => void act(`/meetings/${m.id}`, { status: "CANCELLED" }, "Meeting cancelled", "PATCH")}>
                Cancel meeting
              </Button>
            </>
          ) : null}
        </div>
      </div>
    </Panel>
  );
}

function VerificationTab({ data, act, p }: { data: CaseView; act: Act; p: string }) {
  const e = data.evaluation!;
  const [subject, setSubject] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>("VERIFIED");
  const [note, setNote] = useState("");
  const subjects = useMemo(
    () => [
      ...data.report.impacts.map((i) => ({ value: `impact:${i.id}`, label: `Impact: ${i.name}` })),
      { value: "attendance:records", label: "Attendance records" },
      { value: "volunteers:hours", label: "Volunteer hours" },
      { value: "finance:records", label: "Financial records" },
      ...data.report.evidence.map((x) => ({ value: `evidence:${x.id}`, label: `File: ${x.name}` })),
      ...(data.report.groups.media ?? []).map((m) => ({ value: `media:${m.id}`, label: `Media: ${String(m.organization)}` })),
      ...(data.report.groups.social ?? []).map((m) => ({ value: `social:${m.id}`, label: `Post: ${String(m.platform)} ${String(m.url ?? "")}` })),
    ],
    [data],
  );
  return (
    <>
      <Panel title="Record a verification">
        <div className="grid gap-2 sm:grid-cols-4">
          <div className="sm:col-span-2">
            <OptionSelect ariaLabel="What was checked" allLabel="What was checked…" value={subject} onChange={setSubject} options={subjects} />
          </div>
          <OptionSelect ariaLabel="Result" allowEmpty={false} value={status} onChange={setStatus} options={[["VERIFIED", "Verified"], ["PARTIALLY_VERIFIED", "Partially verified"], ["NOT_VERIFIED", "Not verified"], ["PENDING", "Pending"]].map(([value, label]) => ({ value, label }))} />
          <Input placeholder="Note" value={note} onChange={(x) => setNote(x.target.value)} />
        </div>
        <Button
          className="mt-3"
          disabled={!subject}
          onClick={async () => {
            if (await act(`${p}/verifications`, { subject, label: subjects.find((s) => s.value === subject)?.label ?? null, status, note: note || null }, "Verification recorded")) {
              setSubject(null);
              setNote("");
            }
          }}
        >
          Record
        </Button>
      </Panel>
      <Panel title="Verification history">
        {e.verifications.length ? (
          <ul className="space-y-1 text-body-sm">
            {e.verifications.map((v) => (
              <li key={v.id}>
                {fmtDate(v.createdAt)} · <strong>{v.label ?? v.subject}</strong> · {v.status.replace(/_/g, " ").toLowerCase()}
                {v.note ? ` · ${v.note}` : ""}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-body-sm text-muted-foreground">Nothing verified yet.</p>
        )}
      </Panel>
    </>
  );
}

function Moderation({ data, act, catalogue }: { data: CaseView; act: Act; catalogue: Catalogue }) {
  const e = data.evaluation!;
  const config = data.framework?.config ?? catalogue.framework.config;
  const names = new Map(criteriaOf(config).map((c) => [c.key, c.name]));
  const [form, setForm] = useState<Record<string, { rating: string; resolution: string }>>({});
  if (!e.moderation.length)
    return <p className="rounded-md border bg-card p-6 text-body-md text-muted-foreground">No criterion needs moderation. Moderation is triggered when evaluators’ ratings differ by {config.moderationThreshold} or more.</p>;
  return (
    <>
      {e.moderation.map((m) => (
        <Panel key={m.id} title={`${m.criterionKey} ${names.get(m.criterionKey) ?? ""} · round ${m.round}`}>
          <p className="text-body-sm">
            Ratings: {m.ratings.join(", ")} · spread {m.spread}
          </p>
          {m.resolvedRating !== null ? (
            <p className="mt-2 text-body-sm">
              Resolved to <strong>{m.resolvedRating}</strong> by {m.resolvedBy ?? "a moderator"} on {fmtDate(m.resolvedAt)}: {m.resolution}
            </p>
          ) : data.roles.moderator ? (
            <div className="mt-3 grid gap-2 sm:grid-cols-[120px_1fr_auto]">
              <Input type="number" min={1} max={10} placeholder="Rating" value={form[m.id]?.rating ?? ""} onChange={(x) => setForm({ ...form, [m.id]: { ...(form[m.id] ?? { resolution: "" }), rating: x.target.value } })} />
              <Input placeholder="Reason for the moderated rating" value={form[m.id]?.resolution ?? ""} onChange={(x) => setForm({ ...form, [m.id]: { ...(form[m.id] ?? { rating: "" }), resolution: x.target.value } })} />
              <Button disabled={!form[m.id]?.rating || (form[m.id]?.resolution ?? "").trim().length < 5} onClick={() => void act(`/moderation/${m.id}/resolve`, { rating: Number(form[m.id].rating), resolution: form[m.id].resolution }, "Moderation recorded. Original ratings are kept.")}>
                Resolve
              </Button>
            </div>
          ) : (
            <p className="mt-2 text-body-sm text-muted-foreground">Waiting for a moderator.</p>
          )}
        </Panel>
      ))}
    </>
  );
}

function Approval({ data, act, p, onReopen }: { data: CaseView; act: Act; p: string; onReopen: () => void }) {
  const e = data.evaluation!;
  const prov = e.provisional;
  const [form, setForm] = useState({ strengths: ["", "", ""], improvements: ["", "", ""], overallComments: "", recommendations: "" });
  const current = e.results.find((r) => !r.supersededAt);
  return (
    <>
      <Panel title={current ? "Official result" : "Provisional score (not official)"}>
        <div className="flex flex-wrap items-center gap-6">
          <ScoreRing score={current ? current.finalScore : prov.complete ? prov.finalScore : null} classification={current ? current.classification : (prov.classification?.key ?? null)} />
          <div className="min-w-64 flex-1">
            <PillarBars pillars={current ? current.pillarResults : prov.pillars} />
          </div>
        </div>
        {!current ? (
          <p className="mt-3 text-body-sm text-muted-foreground">
            From {prov.submitted} submitted evaluation(s), {prov.rated}/{prov.total} criteria rated. Exact total {prov.exactScore}{prov.shortNoticeMarks ? `, minus ${prov.shortNoticeMarks} because the project was sent less than 7 days before the event` : ""}; the official score is rounded once to two decimals.
          </p>
        ) : (
          <p className="mt-3 text-body-sm text-muted-foreground">
            {current.referenceNo} · approved {fmtDate(current.approvedAt)} by {current.approvedBy ?? "–"} · {current.evaluatorCount} evaluators{current.shortNoticeMarks ? ` · ${current.shortNoticeMarks} marks off for short notice` : ""} · {e.publishedAt ? `published ${fmtDate(e.publishedAt)}` : "not published"}
          </p>
        )}
      </Panel>

      {data.roles.admin && e.stage === "PENDING_APPROVAL" ? (
        <Panel title="Final approval">
          <div className="grid gap-4 sm:grid-cols-2">
            {(["strengths", "improvements"] as const).map((k) => (
              <div key={k} className="space-y-2">
                <Label>{k === "strengths" ? "Three key strengths" : "Three improvement areas"}</Label>
                {form[k].map((v, i) => (
                  <Input key={i} value={v} placeholder={`${i + 1}.`} onChange={(x) => setForm({ ...form, [k]: form[k].map((y, j) => (j === i ? x.target.value : y)) })} />
                ))}
              </div>
            ))}
          </div>
          <div className="mt-3 space-y-1">
            <Label>Overall comments</Label>
            <Textarea rows={3} value={form.overallComments} onChange={(x) => setForm({ ...form, overallComments: x.target.value })} />
          </div>
          <div className="mt-3 space-y-1">
            <Label>Recommendations</Label>
            <Textarea rows={3} value={form.recommendations} onChange={(x) => setForm({ ...form, recommendations: x.target.value })} />
          </div>
          <Button
            className="mt-3"
            disabled={form.strengths.some((s) => s.trim().length < 3) || form.improvements.some((s) => s.trim().length < 3) || form.overallComments.trim().length < 10 || form.recommendations.trim().length < 10}
            onClick={() => void act(`${p}/approve`, { ...form, lockVersion: e.lockVersion }, "Approved. The score is now official and can’t be edited.")}
          >
            Approve final score
          </Button>
        </Panel>
      ) : null}

      {data.roles.admin ? (
        <div className="flex flex-wrap gap-2">
          {e.stage === "APPROVED" ? (
            <Button disabled={data.withheld} onClick={() => void act(`${p}/publish`, undefined, "Published. The club has been notified.")}>
              Publish result to the club
            </Button>
          ) : null}
          {["APPROVED", "PUBLISHED", "ARCHIVED", "PENDING_APPROVAL"].includes(e.stage) ? (
            <Button variant="outline" onClick={onReopen}>
              Reopen evaluation
            </Button>
          ) : null}
          {data.withheld ? <p className="text-body-sm text-destructive">Publication is withheld while a serious investigation is open.</p> : null}
        </div>
      ) : null}

      {e.results.length ? (
        <Panel title="Result history">
          <ul className="space-y-2 text-body-sm">
            {e.results.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2">
                <ClassificationBadge classification={r.classification} />
                <strong>{fmtScore(r.finalScore)}</strong> · round {r.round} · {r.referenceNo} · {fmtDate(r.approvedAt)}
                {r.supersededAt ? <span className="text-muted-foreground">· superseded {fmtDate(r.supersededAt)}: {r.supersededReason}</span> : <Badge variant="secondary">Current</Badge>}
              </li>
            ))}
          </ul>
        </Panel>
      ) : null}
    </>
  );
}

function Compliance({ data, act, p, catalogue }: { data: CaseView; act: Act; p: string; catalogue: Catalogue }) {
  const [form, setForm] = useState({ category: null as string | null, description: "", serious: true });
  return (
    <>
      {data.compliance.map((f) => (
        <Panel key={f.id} title={`${catalogue.complianceCategories[f.category] ?? f.category} · ${f.status.replace(/_/g, " ").toLowerCase()}`}>
          <p className="text-body-sm">{f.description}</p>
          <p className="mt-1 text-body-xs text-muted-foreground">
            Raised {fmtDate(f.createdAt)} · {f.serious ? "serious (result withheld while open)" : "minor"}
            {f.resolution ? ` · Resolution: ${f.resolution}` : ""}
          </p>
          {["OPEN", "UNDER_INVESTIGATION"].includes(f.status) ? (
            <div className="mt-2 flex flex-wrap gap-2">
              {f.status === "OPEN" ? (
                <Button size="sm" variant="outline" onClick={() => void act(`/compliance/${f.id}`, { status: "UNDER_INVESTIGATION" }, "Investigation started", "PATCH")}>
                  Start investigation
                </Button>
              ) : null}
              {(["SUBSTANTIATED", "DISMISSED"] as const).map((s) => (
                <Button
                  key={s}
                  size="sm"
                  variant={s === "DISMISSED" ? "outline" : "destructive"}
                  onClick={() => {
                    const resolution = window.prompt(s === "DISMISSED" ? "Why is it dismissed?" : "What was found?");
                    if (resolution) void act(`/compliance/${f.id}`, { status: s, resolution }, "Investigation closed", "PATCH");
                  }}
                >
                  {s === "DISMISSED" ? "Dismiss" : "Substantiated"}
                </Button>
              ))}
            </div>
          ) : null}
        </Panel>
      ))}
      <Panel title="Raise a compliance concern">
        <p className="mb-3 text-body-sm text-muted-foreground">Kept separate from the score. Only the national team sees it. A serious concern withholds publication until closed.</p>
        <div className="grid gap-2 sm:grid-cols-3">
          <OptionSelect ariaLabel="Category" allLabel="Category…" value={form.category} onChange={(v) => setForm({ ...form, category: v })} options={Object.entries(catalogue.complianceCategories).map(([value, label]) => ({ value, label }))} />
          <label className="flex items-center gap-2 text-body-sm">
            <Checkbox checked={form.serious} onCheckedChange={(c) => setForm({ ...form, serious: !!c })} /> Serious
          </label>
        </div>
        <Textarea className="mt-2" rows={3} placeholder="What was found" value={form.description} onChange={(x) => setForm({ ...form, description: x.target.value })} />
        <Button
          className="mt-3"
          variant="destructive"
          disabled={!form.category || form.description.trim().length < 10}
          onClick={async () => {
            if (await act(`${p}/compliance`, form, "Concern recorded")) setForm({ category: null, description: "", serious: true });
          }}
        >
          Raise concern
        </Button>
      </Panel>
    </>
  );
}
