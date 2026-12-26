"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  CheckCircle2Icon,
  CircleIcon,
  DownloadIcon,
  FileIcon,
  LockIcon,
  PlusIcon,
  SaveIcon,
  Trash2Icon,
  UploadIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Panel } from "@/components/excellence/charts";
import { OptionSelect, useCatalogue } from "@/components/excellence/parts";
import { RowTable, cleanRows, type Column } from "@/components/excellence/row-table";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { hostName } from "@/lib/access";
import { api, errorMessage } from "@/lib/api";
import {
  REACH_LABELS,
  fmtDate,
  fmtNumber,
  fmtScore,
  isShown,
  type Catalogue,
  type ExcellenceView,
  type Groups,
  type ImpactRow,
  type Objective,
} from "@/lib/excellence";
import { uploadFile } from "@/lib/upload";
import { cn } from "@/lib/utils";

const COLUMNS: Record<string, Column[]> = {
  team: [
    { key: "name", label: "Name", required: true },
    { key: "position", label: "Position" },
    { key: "responsibility", label: "Responsibility" },
    { key: "contribution", label: "Main contribution" },
    { key: "hours", label: "Hours", type: "number", width: "90px" },
  ],
  stakeholders: [
    { key: "name", label: "Organisation", required: true },
    { key: "category", label: "Category", type: "select", required: true },
    { key: "involvement", label: "Nature of involvement" },
    { key: "financial", label: "Money (LKR)", type: "number", width: "120px" },
    { key: "nonFinancial", label: "Other support" },
    { key: "outcomes", label: "Outcomes" },
    { key: "continued", label: "Continuing?", type: "select", options: ["Yes", "No", "Maybe"], width: "120px" },
  ],
  media: [
    { key: "organization", label: "Media organisation", required: true },
    { key: "type", label: "Type", type: "select", required: true },
    { key: "date", label: "Date", type: "date", width: "150px" },
    { key: "title", label: "Title" },
    { key: "url", label: "Link", type: "url" },
    { key: "reach", label: "Reach", type: "number", width: "100px" },
  ],
  social: [
    { key: "platform", label: "Platform", type: "select", required: true },
    { key: "stage", label: "When", type: "select", options: [{ value: "PRE", label: "Before" }, { value: "DURING", label: "During" }, { value: "POST", label: "After" }], width: "110px" },
    { key: "url", label: "Post link", type: "url" },
    { key: "reach", label: "Reach", type: "number", width: "90px" },
    { key: "impressions", label: "Impressions", type: "number", width: "100px" },
    { key: "reactions", label: "Reactions", type: "number", width: "90px" },
    { key: "comments", label: "Comments", type: "number", width: "90px" },
    { key: "shares", label: "Shares", type: "number", width: "80px" },
    { key: "source", label: "Figures from", type: "select", options: [{ value: "ANALYTICS", label: "Platform analytics" }, { value: "ESTIMATE", label: "Estimate" }], width: "140px" },
  ],
  income: [
    { key: "source", label: "Source", required: true },
    { key: "category", label: "Category", type: "select", required: true },
    { key: "amount", label: "Amount (LKR)", type: "number", required: true, width: "130px" },
    { key: "date", label: "Date", type: "date", width: "150px" },
    { key: "remarks", label: "Remarks" },
  ],
  expenses: [
    { key: "category", label: "Category", type: "select", required: true },
    { key: "description", label: "Item" },
    { key: "quantity", label: "Qty", type: "number", width: "80px" },
    { key: "unitCost", label: "Unit cost", type: "number", width: "110px" },
    { key: "total", label: "Total (LKR)", type: "number", width: "120px" },
    { key: "supplier", label: "Supplier" },
    { key: "date", label: "Date", type: "date", width: "150px" },
  ],
  inKind: [
    { key: "source", label: "From", required: true },
    { key: "description", label: "What" },
    { key: "estimatedValue", label: "Estimated value (LKR)", type: "number", width: "160px" },
  ],
};

const GROUP_SECTIONS: Record<string, { key: keyof Groups; title: string; add: string }[]> = {
  D: [{ key: "team", title: "Team contribution", add: "Add person" }],
  I: [
    { key: "income", title: "Income", add: "Add income" },
    { key: "expenses", title: "Expenditure", add: "Add expense" },
    { key: "inKind", title: "In-kind support (not counted as cash)", add: "Add in-kind support" },
  ],
  J: [{ key: "stakeholders", title: "Partners and stakeholders", add: "Add partner" }],
  L: [{ key: "media", title: "Media coverage", add: "Add coverage" }],
  M: [{ key: "social", title: "Social media posts", add: "Add post" }],
};

const DIRECTIONS = [
  { value: "INCREASE", label: "Higher is better" },
  { value: "DECREASE", label: "Lower is better" },
  { value: "QUALITATIVE", label: "Qualitative" },
];
const DATA_TYPES = [
  { value: "MEASURED", label: "Measured" },
  { value: "ESTIMATED", label: "Estimated" },
  { value: "PROJECTED", label: "Projected" },
  { value: "SELF_REPORTED", label: "Self-reported" },
];
const IMPACT_CATEGORIES = ["ENVIRONMENTAL", "SOCIAL", "BEHAVIOURAL", "EDUCATIONAL", "INSTITUTIONAL", "ECONOMIC", "OTHER"].map((v) => ({ value: v, label: v[0] + v.slice(1).toLowerCase() }));
const LEVELS = ["ACTIVITY", "OUTPUT", "OUTCOME", "IMPACT"].map((v) => ({ value: v, label: v[0] + v.slice(1).toLowerCase() }));

interface Draft {
  answers: Record<string, string>;
  stats: Record<string, number | null>;
  finance: ExcellenceView["finance"];
  groups: Groups;
  notApplicable: Record<string, string>;
  project: { category: string | null; subcategory: string | null; reachLevel: string | null };
}

function draftOf(v: ExcellenceView): Draft {
  return {
    answers: { ...v.answers },
    stats: { ...v.stats },
    finance: { ...v.finance },
    groups: JSON.parse(JSON.stringify(v.groups ?? {})),
    notApplicable: { ...v.notApplicable },
    project: { category: v.project.category, subcategory: v.project.subcategory, reachLevel: v.project.reachLevel },
  };
}

export function ReportForm() {
  const projectId = useSearchParams().get("projectId") ?? "";
  const { catalogue, error: catError } = useCatalogue();
  const [view, setView] = useState<ExcellenceView | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [step, setStep] = useState("A");
  const lockRef = useRef<number | undefined>(undefined);

  const load = useCallback(async () => {
    try {
      const v = await api<ExcellenceView>(`/portal/excellence/projects/${projectId}/report`);
      setView(v);
      setDraft(draftOf(v));
      lockRef.current = v.report?.lockVersion;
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
      if (!draft || !view?.permissions.canEdit) return true;
      setSaving(true);
      try {
        const body = {
          lockVersion: lockRef.current,
          answers: draft.answers,
          stats: draft.stats,
          finance: view.viewLevel === "DISTRICT" ? undefined : { zeroBudget: !!draft.finance.zeroBudget, proposedBudget: draft.finance.proposedBudget ?? null, approvedBudget: draft.finance.approvedBudget ?? null, outstanding: draft.finance.outstanding ?? null },
          groups: Object.fromEntries(Object.entries(COLUMNS).map(([k, cols]) => [k, cleanRows(draft.groups[k as keyof Groups], cols)])),
          notApplicable: draft.notApplicable,
          project: draft.project,
        };
        const v = await api<ExcellenceView>(`/portal/excellence/projects/${projectId}/report`, { method: "PUT", body });
        setView(v);
        lockRef.current = v.report?.lockVersion;
        setDraft((d) => (d ? { ...d, groups: JSON.parse(JSON.stringify(v.groups ?? {})) } : d));
        setDirty(false);
        setSavedAt(new Date());
        if (!quiet) toast.success("Draft saved");
        return true;
      } catch (e) {
        toast.error(errorMessage(e));
        return false;
      } finally {
        setSaving(false);
      }
    },
    [draft, view, projectId],
  );

  // Autosave a few seconds after the last change.
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => void save(true), 4000);
    return () => clearTimeout(t);
  }, [dirty, draft, save]);

  // Warn before leaving with unsaved changes.
  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => {
      if (dirty) e.preventDefault();
    };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  function edit(fn: (d: Draft) => Draft) {
    setDraft((d) => (d ? fn(d) : d));
    setDirty(true);
  }

  if (!projectId) return <FormError message="No project selected." />;
  if (error && !view) return <FormError message={error} />;
  if (!view || !draft || !catalogue) return <Skeleton className="h-96 w-full" />;
  if (catError) return <FormError message={catError} />;

  const sections = catalogue.sections;
  const current = sections.find((s) => s.key === step) ?? sections[0];
  const comp = view.completion.sections.find((s) => s.key === current.key);
  const readOnly = !view.permissions.canEdit;
  const idx = sections.findIndex((s) => s.key === current.key);

  return (
    <div className="mx-auto max-w-[1280px] space-y-5">
      <PageHeader
        title={`Excellence report: ${view.project.title}`}
        description={
          <>
            {hostName(view.project)} · {fmtDate(view.project.startAt)} ·{" "}
            <Link className="text-link hover:underline" href={`/projects/view/?id=${view.project.id}`}>
              Project page
            </Link>
          </>
        }
        actions={
          <>
            {view.evaluation?.published ? (
              <Button asChild variant="outline">
                <Link href={`/excellence/result/?projectId=${projectId}`}>See result</Link>
              </Button>
            ) : null}
            {view.permissions.canManage ? (
              <Button asChild variant="outline">
                <Link href={`/excellence/review/?projectId=${projectId}`}>Open case</Link>
              </Button>
            ) : null}
            {!readOnly ? (
              <Button onClick={() => void save()} disabled={saving || !dirty}>
                <SaveIcon /> {saving ? "Saving…" : dirty ? "Save draft" : "Saved"}
              </Button>
            ) : null}
          </>
        }
      />

      <StatusBanner view={view} />

      <div className="rounded-md border bg-card p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 text-body-sm">
          <span className="text-body-md-strong text-contrast">{view.completion.percent}% complete</span>
          <span className="text-muted-foreground">
            {readOnly ? "Read only" : savedAt ? `Saved automatically at ${savedAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}` : "Changes save automatically"}
          </span>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={view.completion.percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-full bg-primary" style={{ width: `${view.completion.percent}%` }} />
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
        <nav aria-label="Report sections" className="h-fit rounded-md border bg-card p-2 lg:sticky lg:top-20">
          <ol className="space-y-0.5">
            {sections.map((s) => {
              const c = view.completion.sections.find((x) => x.key === s.key);
              const done = c && c.missing.length === 0 && c.percent === 100;
              return (
                <li key={s.key}>
                  <button
                    type="button"
                    onClick={() => setStep(s.key)}
                    className={cn("flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-body-sm hover:bg-muted", s.key === current.key && "bg-muted text-body-sm-strong")}
                  >
                    {done ? <CheckCircle2Icon className="size-4 shrink-0 text-success" /> : <CircleIcon className="size-4 shrink-0 text-icon-subtle" />}
                    <span className="flex-1 truncate">
                      {s.key}. {s.title}
                    </span>
                    <span className="text-body-xs text-muted-foreground">{c?.skipped ? "N/A" : `${c?.percent ?? 0}%`}</span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        <div className="space-y-5">
          <Panel title={`${current.key}. ${current.title}`}>
            <p className="mb-4 text-body-md text-muted-foreground">{current.intro}</p>
            {comp && comp.missing.length && !readOnly ? (
              <Alert className="mb-4">
                <AlertTitle>Still needed in this section</AlertTitle>
                <AlertDescription>{comp.missing.join(" · ")}</AlertDescription>
              </Alert>
            ) : null}

            {current.canSkip ? (
              <SkipToggle readOnly={readOnly} value={draft.notApplicable[current.key] ?? ""} onChange={(v) => edit((d) => ({ ...d, notApplicable: { ...d.notApplicable, [current.key]: v } }))} />
            ) : null}

            {current.key === "A" ? <ProjectFields catalogue={catalogue} draft={draft} readOnly={readOnly} edit={edit} /> : null}

            <div className="space-y-4">
              {current.questions
                .filter((q) => isShown(q, draft.answers))
                .map((q) => {
                  const locked = q.stage === "proposal" && !view.permissions.canEditProposal;
                  const value = draft.answers[q.key] ?? "";
                  const set = (v: string) => edit((d) => ({ ...d, answers: { ...d.answers, [q.key]: v } }));
                  return (
                    <div key={q.key} className="space-y-1.5">
                      <Label htmlFor={`q-${q.key}`} className="flex items-center gap-2">
                        {q.label}
                        {q.required ? <span className="text-destructive">*</span> : null}
                        {q.stage === "proposal" ? (
                          <Badge variant="outline" className="font-normal">
                            {view.proposal.locked ? <LockIcon className="size-3" /> : null} Proposal
                          </Badge>
                        ) : null}
                      </Label>
                      {q.hint ? <p className="text-body-sm text-muted-foreground">{q.hint}</p> : null}
                      {readOnly || locked ? (
                        <p className="whitespace-pre-wrap rounded-md bg-muted/40 px-3 py-2 text-body-md text-contrast">{value || "–"}</p>
                      ) : q.type === "choice" || q.type === "yesno" ? (
                        <OptionSelect ariaLabel={q.label} allLabel="Choose…" value={value || null} onChange={(v) => set(v ?? "")} options={(q.type === "yesno" ? ["Yes", "No"] : (q.options ?? [])).map((o) => ({ value: o, label: o }))} className="w-full sm:w-80" />
                      ) : q.type === "short" ? (
                        <Input id={`q-${q.key}`} value={value} maxLength={5000} onChange={(e) => set(e.target.value)} />
                      ) : (
                        <Textarea id={`q-${q.key}`} value={value} maxLength={5000} rows={4} onChange={(e) => set(e.target.value)} />
                      )}
                    </div>
                  );
                })}
            </div>

            {current.key === "B" ? <Objectives view={view} reload={load} /> : null}
            {current.key === "E" || current.key === "G" ? <Numbers catalogue={catalogue} section={current.key} view={view} draft={draft} readOnly={readOnly} edit={edit} /> : null}
            {current.key === "F" ? <Impacts view={view} reload={load} catalogue={catalogue} category={draft.project.category} /> : null}
            {current.key === "H" ? <FollowUps view={view} reload={load} /> : null}
            {current.key === "I" ? <Finance view={view} draft={draft} readOnly={readOnly} edit={edit} /> : null}

            {(GROUP_SECTIONS[current.key] ?? []).map((g) => {
              if (current.key === "I" && view.viewLevel === "DISTRICT") return null;
              const cols = COLUMNS[g.key].map((c) =>
                c.type === "select" && !c.options
                  ? {
                      ...c,
                      options:
                        g.key === "stakeholders" ? catalogue.stakeholderCategories : g.key === "media" ? catalogue.mediaTypes : g.key === "social" ? catalogue.socialPlatforms : g.key === "income" ? catalogue.incomeCategories : catalogue.expenseCategories,
                    }
                  : c,
              );
              return (
                <div key={g.key} className="mt-6 space-y-2">
                  <h3 className="text-heading-sm text-contrast">{g.title}</h3>
                  <RowTable
                    columns={cols}
                    rows={draft.groups[g.key] ?? []}
                    readOnly={readOnly}
                    addLabel={g.add}
                    onChange={(rows) => edit((d) => ({ ...d, groups: { ...d.groups, [g.key]: rows } }))}
                  />
                </div>
              );
            })}
            {current.key === "L" || current.key === "M" ? <ChannelMetrics view={view} which={current.key === "L" ? "media" : "social"} /> : null}

            {current.key === "O" ? <EvidenceAndSubmit view={view} catalogue={catalogue} draft={draft} edit={edit} readOnly={readOnly} reload={load} saveFirst={() => save(true)} /> : null}
          </Panel>

          <div className="flex justify-between">
            <Button variant="outline" disabled={idx <= 0} onClick={() => setStep(sections[idx - 1].key)}>
              Previous
            </Button>
            <Button variant="outline" disabled={idx >= sections.length - 1} onClick={() => setStep(sections[idx + 1].key)}>
              Next
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusBanner({ view }: { view: ExcellenceView }) {
  const open = view.clarifications.filter((c) => c.status === "OPEN");
  if (!view.projectEnded && !view.report)
    return (
      <Alert>
        <AlertTitle>The project hasn’t finished yet</AlertTitle>
        <AlertDescription>You can fill in the proposal parts (sections B and C) now. The rest of the report opens after the project ends.</AlertDescription>
      </Alert>
    );
  if (open.length)
    return (
      <Alert variant="destructive">
        <AlertTitle>Clarification requested</AlertTitle>
        <AlertDescription>
          {open.map((c) => (
            <span key={c.id} className="block">
              {c.message}
              {c.fields.length ? ` (sections: ${c.fields.join(", ")})` : ""}
              {c.dueAt ? ` · Reply by ${fmtDate(c.dueAt)}` : ""}
              {c.evidenceRequested ? " · Additional evidence requested" : ""}
            </span>
          ))}
          Update the report, then resubmit it from section O with a short explanation.
        </AlertDescription>
      </Alert>
    );
  if (view.report && view.report.status !== "DRAFT")
    return (
      <Alert>
        <AlertTitle>
          {view.report.status === "ACCEPTED" ? "Accepted for evaluation" : view.report.status === "UNDER_REVIEW" ? "Under review" : "Submitted"}
        </AlertTitle>
        <AlertDescription>
          Submitted {fmtDate(view.report.submittedAt)}
          {view.report.declaredRole ? ` by the ${view.report.declaredRole}` : ""}. The report is locked while it is reviewed.
          {view.evaluation?.published ? " The result has been published." : ""}
        </AlertDescription>
      </Alert>
    );
  return null;
}

function SkipToggle({ value, onChange, readOnly }: { value: string; onChange: (v: string) => void; readOnly: boolean }) {
  const on = value !== "";
  return (
    <div className="mb-4 rounded-md border border-dashed p-3">
      <label className="flex items-center gap-2 text-body-md">
        <Checkbox disabled={readOnly} checked={on} onCheckedChange={(c) => onChange(c ? " " : "")} />
        This section does not apply to this project
      </label>
      {on ? (
        <Input className="mt-2" disabled={readOnly} placeholder="Why it doesn’t apply (required)" value={value.trim()} onChange={(e) => onChange(e.target.value || " ")} />
      ) : null}
    </div>
  );
}

function ProjectFields({ catalogue, draft, readOnly, edit }: { catalogue: Catalogue; draft: Draft; readOnly: boolean; edit: (fn: (d: Draft) => Draft) => void }) {
  const set = (k: keyof Draft["project"], v: string | null) => edit((d) => ({ ...d, project: { ...d.project, [k]: v } }));
  return (
    <div className="mb-5 grid gap-3 sm:grid-cols-3">
      <div className="space-y-1.5">
        <Label>Project category *</Label>
        {readOnly ? (
          <p>{catalogue.framework.config.categories.find((c) => c.key === draft.project.category)?.name ?? "–"}</p>
        ) : (
          <OptionSelect ariaLabel="Project category" allLabel="Choose…" value={draft.project.category} onChange={(v) => set("category", v)} options={catalogue.framework.config.categories.map((c) => ({ value: c.key, label: c.name }))} />
        )}
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="subcategory">Subcategory</Label>
        <Input id="subcategory" disabled={readOnly} value={draft.project.subcategory ?? ""} onChange={(e) => set("subcategory", e.target.value || null)} />
      </div>
      <div className="space-y-1.5">
        <Label>Project scope *</Label>
        {readOnly ? (
          <p>{REACH_LABELS[draft.project.reachLevel ?? ""] ?? "–"}</p>
        ) : (
          <OptionSelect ariaLabel="Project scope" allLabel="Choose…" value={draft.project.reachLevel} onChange={(v) => set("reachLevel", v)} options={catalogue.reachLevels.map((r) => ({ value: r, label: REACH_LABELS[r] ?? r }))} />
        )}
      </div>
    </div>
  );
}

function Numbers({ catalogue, section, view, draft, readOnly, edit }: { catalogue: Catalogue; section: "E" | "G"; view: ExcellenceView; draft: Draft; readOnly: boolean; edit: (fn: (d: Draft) => Draft) => void }) {
  const fields = Object.entries(catalogue.numberFields).filter(([, f]) => f.section === section);
  const metrics = section === "E" ? view.metrics.volunteers : view.metrics.reach;
  return (
    <div className="mt-6 space-y-5">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {fields.map(([k, f]) => (
          <div key={k} className="space-y-1">
            <Label htmlFor={`n-${k}`}>
              {f.label}
              {f.required ? <span className="text-destructive"> *</span> : null}
            </Label>
            <Input
              id={`n-${k}`}
              type="number"
              min={0}
              step={f.decimal ? "0.25" : "1"}
              disabled={readOnly}
              placeholder={view.prefill[k] !== undefined && view.prefill[k] !== null ? `${view.prefill[k]} (from the portal)` : ""}
              value={draft.stats[k] ?? ""}
              onChange={(e) => edit((d) => ({ ...d, stats: { ...d.stats, [k]: e.target.value === "" ? null : Number(e.target.value) } }))}
            />
            {f.hint ? <p className="text-body-xs text-muted-foreground">{f.hint}</p> : null}
          </div>
        ))}
      </div>
      <MetricList metrics={metrics} />
    </div>
  );
}

const METRIC_LABELS: Record<string, string> = {
  attendanceRate: "Attendance rate",
  activeContributionRate: "Active contribution rate",
  internalParticipationRate: "Internal participation rate",
  averageHours: "Average hours per Volunteer",
  targetAchievement: "Volunteer target achievement",
  totalReach: "Total reach",
  audienceReached: "Audience reached (% of intended)",
};

function MetricList({ metrics }: { metrics: Record<string, { value: number | null; formula?: string | null; note?: string | null }> }) {
  const entries = Object.entries(metrics ?? {}).filter(([, m]) => m && typeof m === "object" && "value" in m);
  if (!entries.length) return null;
  return (
    <div className="rounded-md bg-muted/40 p-4">
      <p className="mb-2 text-body-sm-strong text-contrast">Calculated by the system</p>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {entries.map(([k, m]) => (
          <div key={k}>
            <dt className="text-body-sm text-muted-foreground">{METRIC_LABELS[k] ?? k}</dt>
            <dd className="text-body-md-strong text-contrast">{m.value === null ? "Not available" : fmtScore(m.value)}{k.endsWith("Rate") || k.endsWith("Achievement") || k === "audienceReached" ? (m.value === null ? "" : "%") : ""}</dd>
            {m.formula ? <dd className="text-body-xs text-muted-foreground">{m.formula}</dd> : null}
            {m.note ? <dd className="text-body-xs text-muted-foreground">{m.note}</dd> : null}
          </div>
        ))}
      </dl>
    </div>
  );
}

function ChannelMetrics({ view, which }: { view: ExcellenceView; which: "media" | "social" }) {
  const m = view.metrics[which] as Record<string, unknown>;
  const simple = Object.entries(m ?? {}).filter(([, v]) => typeof v === "number" || v === null);
  if (!simple.length) return null;
  return (
    <div className="mt-4 rounded-md bg-muted/40 p-4 text-body-sm">
      <p className="mb-2 text-body-sm-strong text-contrast">Totals (calculated)</p>
      <div className="flex flex-wrap gap-x-6 gap-y-1">
        {simple.map(([k, v]) => (
          <span key={k}>
            {k.replace(/([A-Z])/g, " $1").toLowerCase()}: <strong>{v === null ? "–" : fmtNumber(v as number)}</strong>
          </span>
        ))}
      </div>
      {which === "social" ? <p className="mt-2 text-body-xs text-muted-foreground">Engagement rate = (reactions + comments + shares + saves) ÷ reach × 100. Estimates are shown separately from platform analytics.</p> : null}
    </div>
  );
}

function Finance({ view, draft, readOnly, edit }: { view: ExcellenceView; draft: Draft; readOnly: boolean; edit: (fn: (d: Draft) => Draft) => void }) {
  if (view.viewLevel === "DISTRICT") return <p className="text-body-md text-muted-foreground">Financial details are only shown to the club and the national team.</p>;
  const f = draft.finance;
  const set = (k: string, v: unknown) => edit((d) => ({ ...d, finance: { ...d.finance, [k]: v } }));
  const m = view.metrics.finance as Record<string, unknown> | null;
  return (
    <div className="space-y-4">
      <label className="flex items-center gap-2 text-body-md">
        <Checkbox disabled={readOnly} checked={!!f.zeroBudget} onCheckedChange={(c) => set("zeroBudget", !!c)} />
        This was a zero-budget project (no money was raised or spent)
      </label>
      <div className="grid gap-3 sm:grid-cols-3">
        {[
          ["proposedBudget", "Proposed budget (LKR)"],
          ["approvedBudget", "Approved budget (LKR)"],
          ["outstanding", "Outstanding payments (LKR)"],
        ].map(([k, label]) => (
          <div key={k} className="space-y-1">
            <Label htmlFor={`f-${k}`}>{label}</Label>
            <Input id={`f-${k}`} type="number" min={0} disabled={readOnly} value={(f as Record<string, number | null | undefined>)[k] ?? ""} onChange={(e) => set(k, e.target.value === "" ? null : Number(e.target.value))} />
          </div>
        ))}
      </div>
      {m ? (
        <div className="rounded-md bg-muted/40 p-4 text-body-sm">
          <p className="mb-2 text-body-sm-strong text-contrast">Calculated by the system</p>
          <div className="grid gap-2 sm:grid-cols-3">
            {[
              ["totalIncome", "Total income"],
              ["totalExpenditure", "Total expenditure"],
              ["remainingBalance", "Balance"],
              ["inKindTotal", "In-kind (separate)"],
            ].map(([k, label]) => (
              <span key={k}>
                {label}: <strong>{m[k] === null || m[k] === undefined ? "–" : `LKR ${fmtNumber(m[k] as number)}`}</strong>
              </span>
            ))}
            {[
              ["budgetUtilization", "Budget utilisation (%)"],
              ["costPerDirectBeneficiary", "Cost per direct beneficiary"],
            ].map(([k, label]) => {
              const x = m[k] as { value: number | null; formula?: string } | undefined;
              return x ? (
                <span key={k} title={x.formula ?? ""}>
                  {label}: <strong>{x.value === null ? "Not applicable" : fmtNumber(x.value)}</strong>
                </span>
              ) : null;
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Objectives({ view, reload }: { view: ExcellenceView; reload: () => Promise<void> }) {
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState<Record<string, string>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const can = view.permissions.canEditObjectives;
  const locked = view.proposal.locked;

  async function submit() {
    const body: Record<string, unknown> = {
      objective: form.objective,
      indicator: form.indicator || null,
      baseline: form.baseline ? Number(form.baseline) : null,
      target: form.target ? Number(form.target) : null,
      unit: form.unit || null,
      method: form.method || null,
      targetDate: form.targetDate || null,
      expectedOutcome: form.expectedOutcome || null,
    };
    if (locked) body.reason = form.reason;
    try {
      if (editing) await api(`/portal/excellence/objectives/${editing}`, { method: "PATCH", body });
      else await api(`/portal/excellence/projects/${view.project.id}/objectives`, { method: "POST", body });
      toast.success(locked ? "Change sent for approval. The original target stays on record." : "Objective saved");
      setAdding(false);
      setEditing(null);
      setForm({});
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function remove(o: Objective) {
    const reason = locked ? window.prompt("Why remove this objective? (needed after approval)") : "";
    if (locked && !reason) return;
    try {
      await api(`/portal/excellence/objectives/${o.id}`, { method: "DELETE", body: { reason } });
      toast.success(locked ? "Removal sent for approval" : "Objective removed");
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function decide(revisionId: string, approve: boolean) {
    try {
      await api(`/portal/excellence/revisions/${revisionId}/decide`, { method: "POST", body: { approve } });
      toast.success(approve ? "Change approved" : "Change rejected");
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <div className="mt-6 space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-heading-sm text-contrast">Objectives and targets</h3>
        {locked ? (
          <Badge variant="outline">
            <LockIcon className="size-3" /> Locked when the project was approved ({fmtDate(view.proposal.lockedAt)})
          </Badge>
        ) : null}
      </div>
      {locked ? <p className="text-body-sm text-muted-foreground">Changes now need a reason and approval. Original targets are always kept and compared.</p> : null}
      <ul className="space-y-2">
        {view.objectives
          .filter((o) => !o.removed || o.revisions.length)
          .map((o) => (
            <li key={o.id} className={cn("rounded-md border p-3", o.removed && "opacity-60")}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-body-md-strong text-contrast">
                    {o.objective} {o.removed ? <Badge variant="outline">Removed</Badge> : null} {o.addedAfterApproval ? <Badge variant="outline">Added after approval</Badge> : null}
                  </p>
                  <p className="text-body-sm text-muted-foreground">
                    {o.indicator ? `${o.indicator} · ` : ""}Baseline {o.baseline ?? "–"} → target {o.target ?? "–"} {o.unit ?? ""}
                    {o.targetDate ? ` by ${fmtDate(o.targetDate)}` : ""}
                  </p>
                  {o.originalValues && JSON.stringify(o.originalValues.target) !== JSON.stringify(o.target) ? (
                    <p className="text-body-xs text-muted-foreground">Original target: {String(o.originalValues.target ?? "–")} {String(o.originalValues.unit ?? "")}</p>
                  ) : null}
                </div>
                {can && !o.removed ? (
                  <div className="flex gap-1">
                    <Button size="sm" variant="ghost" onClick={() => { setEditing(o.id); setAdding(true); setForm({ objective: o.objective, indicator: o.indicator ?? "", baseline: o.baseline?.toString() ?? "", target: o.target?.toString() ?? "", unit: o.unit ?? "", method: o.method ?? "", targetDate: o.targetDate?.slice(0, 10) ?? "", expectedOutcome: o.expectedOutcome ?? "" }); }}>
                      Edit
                    </Button>
                    <Button size="sm" variant="ghost" aria-label="Remove objective" onClick={() => void remove(o)}>
                      <Trash2Icon />
                    </Button>
                  </div>
                ) : null}
              </div>
              {o.revisions.length ? (
                <ul className="mt-2 space-y-1 border-t pt-2 text-body-sm">
                  {o.revisions.map((r) => (
                    <li key={r.id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        {r.kind === "ADD" ? "Added" : r.kind === "REMOVE" ? "Removal" : "Change"} · {r.status.toLowerCase()} · “{r.reason}” · {fmtDate(r.createdAt)}
                        {r.proposed && r.kind === "UPDATE" ? ` · proposed target ${String(r.proposed.target ?? "–")}` : ""}
                      </span>
                      {r.status === "PENDING" && view.permissions.canReviewObjectives ? (
                        <span className="flex gap-1">
                          <Button size="sm" variant="outline" onClick={() => void decide(r.id, false)}>Reject</Button>
                          <Button size="sm" onClick={() => void decide(r.id, true)}>Approve</Button>
                        </span>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
      </ul>
      {can && !adding ? (
        <Button variant="outline" size="sm" onClick={() => { setAdding(true); setEditing(null); setForm({}); }}>
          <PlusIcon /> Add objective
        </Button>
      ) : null}
      {adding ? (
        <div className="space-y-3 rounded-md border bg-muted/30 p-4">
          <div className="space-y-1">
            <Label htmlFor="obj">Objective *</Label>
            <Input id="obj" value={form.objective ?? ""} onChange={(e) => setForm({ ...form, objective: e.target.value })} />
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              ["indicator", "Indicator"],
              ["baseline", "Baseline"],
              ["target", "Target"],
              ["unit", "Unit (e.g. kg, people)"],
              ["targetDate", "Target date"],
              ["method", "Measurement method"],
            ].map(([k, label]) => (
              <div key={k} className="space-y-1">
                <Label htmlFor={`o-${k}`}>{label}</Label>
                <Input id={`o-${k}`} type={k === "baseline" || k === "target" ? "number" : k === "targetDate" ? "date" : "text"} value={form[k] ?? ""} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
              </div>
            ))}
          </div>
          <div className="space-y-1">
            <Label htmlFor="o-outcome">Expected outcome</Label>
            <Textarea id="o-outcome" rows={2} value={form.expectedOutcome ?? ""} onChange={(e) => setForm({ ...form, expectedOutcome: e.target.value })} />
          </div>
          {locked ? (
            <div className="space-y-1">
              <Label htmlFor="o-reason">Reason for the change *</Label>
              <Textarea id="o-reason" rows={2} value={form.reason ?? ""} onChange={(e) => setForm({ ...form, reason: e.target.value })} />
            </div>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => { setAdding(false); setEditing(null); }}>Cancel</Button>
            <Button disabled={!form.objective?.trim() || (locked && !form.reason?.trim())} onClick={() => void submit()}>
              {locked ? "Send for approval" : "Save objective"}
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function Impacts({ view, reload, catalogue, category }: { view: ExcellenceView; reload: () => Promise<void>; catalogue: Catalogue; category: string | null }) {
  const [rows, setRows] = useState<ImpactRow[]>(view.impacts);
  const [dirty, setDirty] = useState(false);
  const readOnly = !view.permissions.canEdit;
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setRows(view.impacts), [view.impacts]);
  const suggested = useMemo(() => {
    const keys = catalogue.framework.config.categories.find((c) => c.key === category)?.indicators ?? [];
    return catalogue.framework.config.indicators.filter((i) => keys.includes(i.key) && !rows.some((r) => r.presetKey === i.key));
  }, [catalogue, category, rows]);

  function set(i: number, patch: Partial<ImpactRow>) {
    setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));
    setDirty(true);
  }
  function add(preset?: (typeof suggested)[number]) {
    setRows((rs) => [
      ...rs,
      { objectiveId: null, presetKey: preset?.key ?? null, name: preset?.name ?? "", category: preset?.category ?? "ENVIRONMENTAL", level: preset?.level ?? "OUTPUT", baseline: null, target: null, actual: null, qualitativeResult: null, unit: preset?.unit ?? null, direction: preset?.direction ?? "INCREASE", dataType: "MEASURED", method: null, evidenceIds: [], remarks: null },
    ]);
    setDirty(true);
  }
  async function save() {
    try {
      await api(`/portal/excellence/projects/${view.project.id}/impacts`, {
        method: "PUT",
        body: {
          rows: rows.map((r) => ({ id: r.id, objectiveId: r.objectiveId, presetKey: r.presetKey, name: r.name, category: r.category, level: r.level, baseline: r.baseline, target: r.target, actual: r.actual, qualitativeResult: r.qualitativeResult || null, unit: r.unit || null, direction: r.direction, dataType: r.dataType, method: r.method || null, evidenceIds: r.evidenceIds ?? [], remarks: r.remarks || null })),
        },
      });
      toast.success("Impact table saved");
      setDirty(false);
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }
  const num = (v: string) => (v === "" ? null : Number(v));
  return (
    <div className="mt-6 space-y-3">
      <h3 className="text-heading-sm text-contrast">Impact measurement</h3>
      <p className="text-body-sm text-muted-foreground">
        Say whether each figure was measured, estimated, projected or self-reported. A number needs a unit. Achievement is calculated for you; evaluators verify figures against the evidence.
      </p>
      <div className="space-y-3">
        {rows.map((r, i) => (
          <div key={r.id ?? `new-${i}`} className="rounded-md border p-3">
            <div className="grid gap-2 sm:grid-cols-4">
              <Input aria-label="Indicator name" placeholder="Indicator" disabled={readOnly} value={r.name} onChange={(e) => set(i, { name: e.target.value })} className="sm:col-span-2" />
              <OptionSelect ariaLabel="Impact category" allowEmpty={false} value={r.category} onChange={(v) => set(i, { category: v ?? "OTHER" })} options={IMPACT_CATEGORIES} />
              <OptionSelect ariaLabel="Level" allowEmpty={false} value={r.level} onChange={(v) => set(i, { level: v ?? "OUTPUT" })} options={LEVELS} />
              <OptionSelect ariaLabel="Linked objective" allLabel="No linked objective" value={r.objectiveId} onChange={(v) => set(i, { objectiveId: v })} options={view.objectives.filter((o) => !o.removed).map((o) => ({ value: o.id, label: o.objective }))} />
              <OptionSelect ariaLabel="Direction" allowEmpty={false} value={r.direction} onChange={(v) => set(i, { direction: v ?? "INCREASE" })} options={DIRECTIONS} />
              <OptionSelect ariaLabel="Data type" allowEmpty={false} value={r.dataType} onChange={(v) => set(i, { dataType: v ?? "MEASURED" })} options={DATA_TYPES} />
              <Input aria-label="Unit" placeholder="Unit" disabled={readOnly} value={r.unit ?? ""} onChange={(e) => set(i, { unit: e.target.value })} />
              {r.direction === "QUALITATIVE" ? (
                <Textarea aria-label="Result" placeholder="What changed" disabled={readOnly} className="sm:col-span-4" rows={2} value={r.qualitativeResult ?? ""} onChange={(e) => set(i, { qualitativeResult: e.target.value })} />
              ) : (
                <>
                  <Input aria-label="Baseline" type="number" placeholder="Baseline" disabled={readOnly} value={r.baseline ?? ""} onChange={(e) => set(i, { baseline: num(e.target.value) })} />
                  <Input aria-label="Target" type="number" placeholder="Target" disabled={readOnly} value={r.target ?? ""} onChange={(e) => set(i, { target: num(e.target.value) })} />
                  <Input aria-label="Actual" type="number" placeholder="Actual" disabled={readOnly} value={r.actual ?? ""} onChange={(e) => set(i, { actual: num(e.target.value) })} />
                  <Input aria-label="Measurement method" placeholder="How it was measured" disabled={readOnly} value={r.method ?? ""} onChange={(e) => set(i, { method: e.target.value })} />
                </>
              )}
            </div>
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-body-sm text-muted-foreground">
              <span>
                {r.targetAchievement?.value !== undefined && r.targetAchievement?.value !== null ? `Achievement ${fmtScore(r.targetAchievement.value)}%` : "Achievement: not available"}
                {r.verification ? ` · Verification: ${r.verification.replace(/_/g, " ").toLowerCase()}` : ""}
              </span>
              {readOnly ? null : (
                <Button size="sm" variant="ghost" onClick={() => { setRows((rs) => rs.filter((_, j) => j !== i)); setDirty(true); }}>
                  <Trash2Icon /> Remove
                </Button>
              )}
            </div>
          </div>
        ))}
      </div>
      {readOnly ? null : (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" onClick={() => add()}>
            <PlusIcon /> Add indicator
          </Button>
          {suggested.slice(0, 6).map((s) => (
            <Button key={s.key} variant="ghost" size="sm" onClick={() => add(s)}>
              + {s.name} ({s.unit})
            </Button>
          ))}
          <Button size="sm" className="ml-auto" disabled={!dirty} onClick={() => void save()}>
            Save impact table
          </Button>
        </div>
      )}
    </div>
  );
}

function FollowUps({ view, reload }: { view: ExcellenceView; reload: () => Promise<void> }) {
  const [form, setForm] = useState<Record<string, string>>({});
  const can = view.permissions.canUpdateFollowUps;
  async function add() {
    try {
      await api(`/portal/excellence/projects/${view.project.id}/follow-ups`, {
        method: "POST",
        body: { activity: form.activity, responsible: form.responsible || null, reviewDay: form.reviewDay ? Number(form.reviewDay) : null, expectedResult: form.expectedResult || null, indicator: form.indicator || null },
      });
      setForm({});
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }
  async function patch(id: string, body: Record<string, unknown>) {
    try {
      await api(`/portal/excellence/follow-ups/${id}`, { method: "PATCH", body });
      toast.success("Follow-up updated");
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }
  async function remove(id: string) {
    try {
      await api(`/portal/excellence/follow-ups/${id}`, { method: "DELETE" });
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }
  return (
    <div className="mt-6 space-y-3">
      <h3 className="text-heading-sm text-contrast">Follow-up commitments</h3>
      <p className="text-body-sm text-muted-foreground">Plan check-ins at 30, 90, 180 or 365 days. The national team verifies them later; the plan can’t be changed after submission, but you can post updates.</p>
      <ul className="space-y-2">
        {view.followUps.map((f) => (
          <li key={f.id} className="rounded-md border p-3 text-body-sm">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <p className="text-body-md-strong text-contrast">{f.activity}</p>
                <p className="text-muted-foreground">
                  {f.reviewDay ? `Day ${f.reviewDay} · ` : ""}Due {fmtDate(f.dueDate)} · {f.responsible ?? "No one named"} · {f.status.replace(/_/g, " ").toLowerCase()}
                  {f.overdue ? " · overdue" : ""} · verification {f.verification.replace(/_/g, " ").toLowerCase()}
                </p>
                {f.clubUpdate ? <p className="mt-1">Update: {f.clubUpdate}</p> : null}
              </div>
              {can ? (
                <div className="flex flex-wrap gap-1">
                  <OptionSelect ariaLabel="Status" allowEmpty={false} className="w-40" value={f.status} onChange={(v) => v && void patch(f.id, { status: v })} options={[["PLANNED", "Planned"], ["IN_PROGRESS", "In progress"], ["COMPLETED", "Completed"], ["NOT_COMPLETED", "Not completed"]].map(([value, label]) => ({ value, label }))} />
                  <Button size="sm" variant="ghost" onClick={() => { const u = window.prompt("Progress update", f.clubUpdate ?? ""); if (u !== null) void patch(f.id, { clubUpdate: u }); }}>
                    Update
                  </Button>
                  {view.report?.status === "DRAFT" || !view.report ? (
                    <Button size="sm" variant="ghost" aria-label="Remove follow-up" onClick={() => void remove(f.id)}>
                      <Trash2Icon />
                    </Button>
                  ) : null}
                </div>
              ) : null}
            </div>
          </li>
        ))}
      </ul>
      {can ? (
        <div className="grid gap-2 rounded-md border bg-muted/30 p-3 sm:grid-cols-5">
          <Input aria-label="Activity" placeholder="Follow-up activity" className="sm:col-span-2" value={form.activity ?? ""} onChange={(e) => setForm({ ...form, activity: e.target.value })} />
          <Input aria-label="Responsible" placeholder="Responsible person" value={form.responsible ?? ""} onChange={(e) => setForm({ ...form, responsible: e.target.value })} />
          <OptionSelect ariaLabel="Review day" allLabel="Review day" value={form.reviewDay ?? null} onChange={(v) => setForm({ ...form, reviewDay: v ?? "" })} options={view.framework.followUpDays.map((d) => ({ value: String(d), label: `Day ${d}` }))} />
          <Button disabled={(form.activity ?? "").trim().length < 3} onClick={() => void add()}>
            <PlusIcon /> Add
          </Button>
          <Input aria-label="Expected result" placeholder="Expected result" className="sm:col-span-3" value={form.expectedResult ?? ""} onChange={(e) => setForm({ ...form, expectedResult: e.target.value })} />
          <Input aria-label="Indicator" placeholder="Indicator" className="sm:col-span-2" value={form.indicator ?? ""} onChange={(e) => setForm({ ...form, indicator: e.target.value })} />
        </div>
      ) : null}
    </div>
  );
}

function EvidenceAndSubmit({ view, catalogue, draft, edit, readOnly, reload, saveFirst }: { view: ExcellenceView; catalogue: Catalogue; draft: Draft; edit: (fn: (d: Draft) => Draft) => void; readOnly: boolean; reload: () => Promise<void>; saveFirst: () => Promise<boolean> }) {
  const [category, setCategory] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [declaration, setDeclaration] = useState<Record<string, boolean>>({});
  const [response, setResponse] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const cats = catalogue.evidenceCategories;
  const required = [...new Set([...(view.framework.evidenceRequirements["*"] ?? []), ...(draft.project.category ? (view.framework.evidenceRequirements[draft.project.category] ?? []) : [])])];
  const openClarification = view.clarifications.some((c) => c.status === "OPEN");

  async function upload(files: FileList | null) {
    if (!files?.length || !category) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const restricted = !!cats[category]?.restricted;
        const url = await uploadFile(restricted ? "excellence-private" : "excellence-evidence", file);
        await api(`/portal/excellence/projects/${view.project.id}/evidence`, { method: "POST", body: { category, name: file.name, url, mimeType: file.type || null, sizeBytes: file.size } });
      }
      toast.success("Evidence added");
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function remove(id: string) {
    try {
      await api(`/portal/excellence/evidence/${id}`, { method: "DELETE" });
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  async function submit() {
    setSubmitting(true);
    try {
      if (!(await saveFirst())) return;
      await api(`/portal/excellence/projects/${view.project.id}/report/submit`, { method: "POST", body: { declaration, clarificationResponse: response || null } });
      toast.success(openClarification ? "Report resubmitted" : "Report submitted to the national team");
      await reload();
    } catch (e) {
      toast.error(errorMessage(e));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h3 className="text-heading-sm text-contrast">Required evidence</h3>
        <ul className="space-y-1 text-body-sm">
          {required.map((c) => {
            const has = view.evidence.some((e) => e.category === c);
            const waiver = draft.notApplicable[`EVIDENCE_${c}`] ?? "";
            return (
              <li key={c} className="flex flex-wrap items-center gap-2">
                {has ? <CheckCircle2Icon className="size-4 text-success" /> : <CircleIcon className="size-4 text-icon-subtle" />}
                <span className="min-w-48">{cats[c]?.name ?? c}</span>
                {!has && !readOnly ? (
                  <Input className="h-8 max-w-md" placeholder="Or explain why it isn’t available" value={waiver} onChange={(e) => edit((d) => ({ ...d, notApplicable: { ...d.notApplicable, [`EVIDENCE_${c}`]: e.target.value } }))} />
                ) : null}
              </li>
            );
          })}
        </ul>
      </div>

      <div className="space-y-2">
        <h3 className="text-heading-sm text-contrast">Evidence files</h3>
        {readOnly ? null : (
          <div className="flex flex-wrap items-center gap-2">
            <OptionSelect ariaLabel="Evidence type" allLabel="Evidence type…" className="w-72" value={category} onChange={setCategory} options={Object.entries(cats).map(([k, v]) => ({ value: k, label: `${v.name}${v.restricted ? " (restricted)" : ""}` }))} />
            <input ref={fileRef} type="file" multiple className="hidden" accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx,.pptx,.csv,video/mp4" onChange={(e) => void upload(e.target.files)} />
            <Button variant="outline" disabled={!category || uploading} onClick={() => fileRef.current?.click()}>
              <UploadIcon /> {uploading ? "Uploading…" : "Upload files"}
            </Button>
            <span className="text-body-xs text-muted-foreground">Up to 5 MB each. Restricted files (finance, IDs, signed sheets) are kept private.</span>
          </div>
        )}
        <ul className="divide-y rounded-md border">
          {view.evidence.length ? (
            view.evidence.map((e) => (
              <li key={e.id} className="flex items-center gap-3 px-3 py-2 text-body-sm">
                <FileIcon className="size-4 text-icon-subtle" />
                <span className="flex-1">
                  {e.url ? (
                    <a className="text-link hover:underline" href={e.url} target="_blank" rel="noreferrer">
                      {e.name}
                    </a>
                  ) : (
                    e.name
                  )}
                  <span className="block text-body-xs text-muted-foreground">
                    {e.categoryName} {e.restricted ? "· restricted" : ""} · {fmtDate(e.createdAt)}
                  </span>
                </span>
                {e.downloadPath ? (
                  <Button size="sm" variant="ghost" aria-label="Download" onClick={() => void downloadSigned(e.downloadPath!)}>
                    <DownloadIcon />
                  </Button>
                ) : null}
                {!readOnly ? (
                  <Button size="sm" variant="ghost" aria-label="Remove file" onClick={() => void remove(e.id)}>
                    <Trash2Icon />
                  </Button>
                ) : null}
              </li>
            ))
          ) : (
            <li className="px-3 py-4 text-body-sm text-muted-foreground">No evidence uploaded yet.</li>
          )}
        </ul>
      </div>

      {readOnly ? null : (
        <div className="space-y-3 rounded-md border bg-muted/30 p-4">
          <h3 className="text-heading-sm text-contrast">Declaration</h3>
          {Object.entries(catalogue.declaration).map(([k, text]) => (
            <label key={k} className="flex items-start gap-2 text-body-md">
              <Checkbox checked={!!declaration[k]} onCheckedChange={(c) => setDeclaration({ ...declaration, [k]: !!c })} className="mt-0.5" />
              {text}
            </label>
          ))}
          {openClarification ? (
            <div className="space-y-1">
              <Label htmlFor="clar">What you changed in answer to the clarification request *</Label>
              <Textarea id="clar" rows={3} value={response} onChange={(e) => setResponse(e.target.value)} />
            </div>
          ) : null}
          {view.completion.missing.filter((m) => m !== "O. The declaration").length ? (
            <p className="text-body-sm text-destructive">Before you submit: {view.completion.missing.filter((m) => m !== "O. The declaration").slice(0, 10).join("; ")}</p>
          ) : null}
          <div className="flex justify-end">
            <Button disabled={submitting || !view.permissions.canSubmit || Object.keys(catalogue.declaration).some((k) => !declaration[k]) || (openClarification && !response.trim())} onClick={() => void submit()}>
              {submitting ? "Submitting…" : openClarification ? "Resubmit report" : "Submit final report"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

async function downloadSigned(path: string) {
  try {
    const r = await api<{ url: string }>(path);
    window.open(r.url, "_blank", "noopener");
  } catch (e) {
    toast.error(errorMessage(e));
  }
}

