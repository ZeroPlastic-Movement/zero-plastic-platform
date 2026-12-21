"use client";

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { Panel } from "@/components/excellence/charts";
import { OptionSelect, resetCatalogue, useCatalogue } from "@/components/excellence/parts";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { api, errorMessage } from "@/lib/api";
import { fmtDate, type FrameworkConfig, type PanelMember } from "@/lib/excellence";
import type { PortalUser } from "@/lib/types";

interface FrameworkVersion {
  id: string;
  version: number;
  name: string;
  status: "DRAFT" | "ACTIVE" | "RETIRED";
  effectiveFrom: string | null;
  activatedAt: string | null;
  notes: string | null;
  current: boolean;
  config: FrameworkConfig;
  problems: string[];
  evaluations: number;
}

export function SettingsPage() {
  const { catalogue } = useCatalogue();
  const superAdmin = !!catalogue?.roles.superAdmin;
  const [versions, setVersions] = useState<FrameworkVersion[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<FrameworkVersion | null>(null);

  const load = useCallback(() => {
    api<FrameworkVersion[]>("/portal/excellence/frameworks")
      .then((v) => {
        setVersions(v);
        setEditing((cur) => (cur ? (v.find((x) => x.id === cur.id) ?? null) : null));
      })
      .catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  async function call(path: string, body?: unknown, msg?: string, method = "POST") {
    try {
      const r = await api<{ id?: string }>(`/portal/excellence${path}`, { method, body });
      if (msg) toast.success(msg);
      resetCatalogue();
      load();
      return r;
    } catch (e) {
      toast.error(errorMessage(e));
      return null;
    }
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader title="Evaluation settings" description="Framework versions, weights, classifications, rubrics and the evaluation panel. Each evaluation keeps the version it started with, so past results are never recalculated." />
      <FormError message={error} />
      {!superAdmin && catalogue ? (
        <Alert>
          <AlertTitle>Read only</AlertTitle>
          <AlertDescription>Only the super admin can change the framework or the panel.</AlertDescription>
        </Alert>
      ) : null}
      {!versions ? (
        <Skeleton className="h-48 w-full" />
      ) : (
        <Panel
          title="Framework versions"
          actions={
            superAdmin ? (
              <Button size="sm" onClick={async () => { const r = await call("/frameworks", { notes: null }, "Draft created from the current version"); if (r?.id) setTimeout(() => setEditing(versions.find((v) => v.id === r.id) ?? null), 400); }}>
                New draft version
              </Button>
            ) : null
          }
        >
          <ul className="divide-y">
            {versions.map((v) => (
              <li key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-body-sm">
                <span>
                  <strong className="text-contrast">
                    v{v.version} · {v.name}
                  </strong>{" "}
                  <Badge variant={v.status === "ACTIVE" ? "default" : "outline"}>{v.status.toLowerCase()}</Badge> {v.current ? <Badge variant="secondary">In use for new evaluations</Badge> : null}
                  <span className="block text-muted-foreground">
                    Effective {fmtDate(v.effectiveFrom)} · {v.evaluations} evaluations{v.notes ? ` · ${v.notes}` : ""}
                  </span>
                  {v.status === "DRAFT" && v.problems.length ? <span className="block text-destructive">{v.problems.join("; ")}</span> : null}
                </span>
                <span className="flex gap-1">
                  <Button size="sm" variant="outline" onClick={() => setEditing(v)}>
                    {v.status === "DRAFT" && superAdmin ? "Edit" : "View"}
                  </Button>
                  {superAdmin && v.status === "DRAFT" ? (
                    <>
                      <Button
                        size="sm"
                        onClick={() => {
                          const d = window.prompt("Effective from (YYYY-MM-DD). Evaluations opened from this date use the new version.", new Date().toISOString().slice(0, 10));
                          if (d) void call(`/frameworks/${v.id}/activate`, { effectiveFrom: new Date(d).toISOString() }, `Version ${v.version} activated`);
                        }}
                      >
                        Activate
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void call(`/frameworks/${v.id}`, undefined, "Draft deleted", "DELETE")}>
                        Delete
                      </Button>
                    </>
                  ) : null}
                  {superAdmin && v.status === "ACTIVE" && !v.current ? (
                    <Button size="sm" variant="ghost" onClick={() => void call(`/frameworks/${v.id}/retire`, undefined, "Version retired")}>
                      Retire
                    </Button>
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}

      {editing ? <FrameworkEditor key={editing.id} version={editing} canEdit={superAdmin && editing.status === "DRAFT"} onSave={(config, name, notes) => call(`/frameworks/${editing.id}`, { config, name, notes }, "Draft saved", "PATCH")} onClose={() => setEditing(null)} /> : null}

      {catalogue?.roles.admin ? <PanelEditor superAdmin={superAdmin} /> : null}
    </div>
  );
}

function FrameworkEditor({ version, canEdit, onSave, onClose }: { version: FrameworkVersion; canEdit: boolean; onSave: (c: FrameworkConfig, name: string, notes: string | null) => Promise<unknown>; onClose: () => void }) {
  const [c, setC] = useState<FrameworkConfig>(() => JSON.parse(JSON.stringify(version.config)));
  const [name, setName] = useState(version.name);
  const [notes, setNotes] = useState(version.notes ?? "");
  const [open, setOpen] = useState<string | null>(null);
  const total = c.pillars.reduce((s, p) => s + p.criteria.reduce((t, x) => t + Number(x.maxMarks || 0), 0), 0);
  const upd = (fn: (x: FrameworkConfig) => void) =>
    setC((cur) => {
      const next = JSON.parse(JSON.stringify(cur)) as FrameworkConfig;
      fn(next);
      return next;
    });
  const num = (v: string) => (v === "" ? 0 : Number(v));

  return (
    <Panel
      title={`Version ${version.version}${canEdit ? " (draft)" : ""}`}
      actions={
        <div className="flex gap-2">
          {canEdit ? <Button size="sm" onClick={() => void onSave(c, name, notes || null)}>Save draft</Button> : null}
          <Button size="sm" variant="ghost" onClick={onClose}>
            Close
          </Button>
        </div>
      }
    >
      <fieldset disabled={!canEdit} className="space-y-5">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="fname">Name</Label>
            <Input id="fname" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="fnotes">What changed</Label>
            <Input id="fnotes" value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        <p className={total === 100 ? "text-body-sm text-success" : "text-body-sm text-destructive"}>Weights total {total} (must be exactly 100).</p>
        {c.pillars.map((p, pi) => (
          <div key={p.key} className="rounded-md border">
            <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2">
              <span className="text-body-md-strong">{p.key}.</span>
              <Input className="h-8" aria-label="Pillar name" value={p.name} onChange={(e) => upd((x) => void (x.pillars[pi].name = e.target.value))} />
              <span className="whitespace-nowrap text-body-sm text-muted-foreground">{p.criteria.reduce((t, x) => t + Number(x.maxMarks || 0), 0)} marks</span>
            </div>
            {p.criteria.map((cr, ci) => (
              <div key={cr.key} className="border-b px-3 py-2 last:border-0">
                <div className="grid items-center gap-2 sm:grid-cols-[60px_1fr_110px_auto]">
                  <span className="text-body-sm-strong">{cr.key}</span>
                  <Input className="h-8" aria-label="Criterion name" value={cr.name} onChange={(e) => upd((x) => void (x.pillars[pi].criteria[ci].name = e.target.value))} />
                  <Input className="h-8" aria-label="Maximum marks" type="number" min={0.5} step={0.5} value={cr.maxMarks} onChange={(e) => upd((x) => void (x.pillars[pi].criteria[ci].maxMarks = num(e.target.value)))} />
                  <Button type="button" size="sm" variant="ghost" onClick={() => setOpen(open === cr.key ? null : cr.key)}>
                    {open === cr.key ? "Hide rubric" : "Rubric"}
                  </Button>
                </div>
                {open === cr.key ? (
                  <div className="mt-2 space-y-2">
                    <Textarea rows={2} aria-label="Description" value={cr.description} onChange={(e) => upd((x) => void (x.pillars[pi].criteria[ci].description = e.target.value))} />
                    {Object.keys(cr.rubric)
                      .sort((a, b) => Number(b) - Number(a))
                      .map((k) => (
                        <div key={k} className="grid grid-cols-[40px_1fr] items-start gap-2">
                          <span className="pt-2 text-body-sm-strong">{k}</span>
                          <Textarea rows={2} aria-label={`Rubric level ${k}`} value={cr.rubric[k]} onChange={(e) => upd((x) => void (x.pillars[pi].criteria[ci].rubric[k] = e.target.value))} />
                        </div>
                      ))}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ))}

        <div>
          <h3 className="mb-2 text-heading-sm text-contrast">Classifications (lowest score for each)</h3>
          <div className="grid gap-2 sm:grid-cols-4">
            {c.classifications.map((b, i) => (
              <div key={b.key} className="space-y-1">
                <Label>{b.name}</Label>
                <Input type="number" min={0} max={100} step={0.01} value={b.min} onChange={(e) => upd((x) => void (x.classifications[i].min = num(e.target.value)))} />
              </div>
            ))}
          </div>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {[
            ["Minimum evaluators", c.minEvaluators, (x: FrameworkConfig, v: number) => (x.minEvaluators = v)],
            ["Moderation when ratings differ by", c.moderationThreshold, (x: FrameworkConfig, v: number) => (x.moderationThreshold = v)],
            ["Justify ratings from", c.justification.high, (x: FrameworkConfig, v: number) => (x.justification.high = v)],
            ["Justify ratings up to", c.justification.low, (x: FrameworkConfig, v: number) => (x.justification.low = v)],
            ["Days to evaluate", c.deadlines.evaluationDays, (x: FrameworkConfig, v: number) => (x.deadlines.evaluationDays = v)],
            ["Days to answer a clarification", c.deadlines.clarificationDays, (x: FrameworkConfig, v: number) => (x.deadlines.clarificationDays = v)],
            ["Reminder days before a deadline", c.deadlines.reminderDaysBefore, (x: FrameworkConfig, v: number) => (x.deadlines.reminderDaysBefore = v)],
            ["Minimum projects for club rankings", c.visibility.minProjectsForRanking, (x: FrameworkConfig, v: number) => (x.visibility.minProjectsForRanking = v)],
          ].map(([label, value, set]) => (
            <div key={label as string} className="space-y-1">
              <Label>{label as string}</Label>
              <Input type="number" min={0} value={value as number} onChange={(e) => upd((x) => (set as (x: FrameworkConfig, v: number) => void)(x, num(e.target.value)))} />
            </div>
          ))}
          <label className="flex items-center gap-2 text-body-sm">
            <Switch checked={c.visibility.clubSeesNationalAverage} onCheckedChange={(v) => upd((x) => void (x.visibility.clubSeesNationalAverage = v))} />
            Clubs see the anonymised national average
          </label>
        </div>

        <div>
          <h3 className="mb-2 text-heading-sm text-contrast">Discussion meeting questions</h3>
          <Textarea rows={7} value={c.discussionQuestions.join("\n")} onChange={(e) => upd((x) => void (x.discussionQuestions = e.target.value.split("\n").filter((l) => l.trim())))} />
        </div>
      </fieldset>
    </Panel>
  );
}

function PanelEditor({ superAdmin }: { superAdmin: boolean }) {
  const [members, setMembers] = useState<PanelMember[] | null>(null);
  const [users, setUsers] = useState<PortalUser[]>([]);
  const [pick, setPick] = useState<string | null>(null);

  const load = useCallback(() => {
    api<PanelMember[]>("/portal/excellence/panel")
      .then(setMembers)
      .catch(() => setMembers([]));
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    if (superAdmin)
      api<PortalUser[]>("/portal/admin/users")
        .then(setUsers)
        .catch(() => setUsers([]));
  }, [superAdmin]);

  async function set(portalUserId: string, isEvaluator: boolean, isModerator: boolean) {
    try {
      await api(`/portal/excellence/panel/${portalUserId}`, { method: "PUT", body: { isEvaluator, isModerator } });
      toast.success("Panel updated");
      load();
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  return (
    <Panel title="Evaluation panel">
      <p className="mb-3 text-body-sm text-muted-foreground">Evaluators rate projects they are assigned. Moderators resolve large differences between evaluators. Portal accounts are created on Portal users first.</p>
      {!members ? (
        <Skeleton className="h-24 w-full" />
      ) : (
        <ul className="divide-y">
          {members.map((m) => (
            <li key={m.portalUserId} className="flex flex-wrap items-center justify-between gap-3 py-2 text-body-sm">
              <span>
                <strong className="text-contrast">{m.name}</strong> {m.email ? <span className="text-muted-foreground">· {m.email}</span> : null} {!m.active ? <Badge variant="outline">Disabled</Badge> : null}
                <span className="block text-muted-foreground">{m.openAssignments} open assignments</span>
              </span>
              <span className="flex items-center gap-4">
                <label className="flex items-center gap-2">
                  <Switch disabled={!superAdmin} checked={m.isEvaluator} onCheckedChange={(v) => void set(m.portalUserId, v, m.isModerator)} /> Evaluator
                </label>
                <label className="flex items-center gap-2">
                  <Switch disabled={!superAdmin} checked={m.isModerator} onCheckedChange={(v) => void set(m.portalUserId, m.isEvaluator, v)} /> Moderator
                </label>
              </span>
            </li>
          ))}
          {!members.length ? <li className="py-3 text-body-sm text-muted-foreground">No one on the panel yet.</li> : null}
        </ul>
      )}
      {superAdmin ? (
        <div className="mt-3 flex flex-wrap gap-2">
          <div className="w-80">
            <OptionSelect ariaLabel="Portal account" allLabel="Add a portal account…" value={pick} onChange={setPick} options={users.filter((u) => u.status === "ACTIVE" && !members?.some((m) => m.portalUserId === u.id)).map((u) => ({ value: u.id, label: `${u.name} (${u.email})` }))} />
          </div>
          <Button disabled={!pick} onClick={() => { if (pick) void set(pick, true, false).then(() => setPick(null)); }}>
            Add as evaluator
          </Button>
        </div>
      ) : null}
    </Panel>
  );
}
