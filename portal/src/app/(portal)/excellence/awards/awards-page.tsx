"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { TrophyIcon } from "lucide-react";
import { toast } from "sonner";
import { ClassificationBadge, Panel } from "@/components/excellence/charts";
import { EmptyState, OptionSelect, useCatalogue } from "@/components/excellence/parts";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import { fmtDate, fmtScore } from "@/lib/excellence";

interface Award {
  id: string;
  name: string;
  description: string | null;
  level: "PROJECT" | "CLUB";
  method: string;
  periodStart: string;
  periodEnd: string;
  minScore: number | null;
  minProjectCount: number;
  leaderboardVisible: boolean;
  archivedAt: string | null;
  shortlisted?: number;
  winners?: number;
  eligibilityNotes: string | null;
}
interface Candidate {
  id: string;
  subjectId: string;
  rank: number;
  selectionScore: number;
  officialScore: number | null;
  sampleSize: number;
  smallSample: boolean;
  details: { title?: string; club?: string | null; classification?: string | null; previousAverage?: number; currentAverage?: number };
  status: string;
  note: string | null;
}

const METHODS: Record<string, string> = {
  WEIGHTED: "Project score (optionally weighted criteria)",
  CLUB_AVERAGE: "Club average score",
  CLUB_IMPROVEMENT: "Club improvement on last year",
};

export function AwardsPage() {
  const { catalogue } = useCatalogue();
  const admin = !!catalogue?.roles.admin;
  const [awards, setAwards] = useState<Award[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<(Award & { candidates: Candidate[] }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", level: "PROJECT", method: "WEIGHTED", from: "", to: "", minScore: "" });

  const load = useCallback(() => {
    api<Award[]>("/portal/excellence/awards")
      .then(setAwards)
      .catch((e) => setError(errorMessage(e)));
  }, []);
  useEffect(load, [load]);

  const loadDetail = useCallback((id: string) => {
    api<Award & { candidates: Candidate[] }>(`/portal/excellence/awards/${id}`)
      .then(setDetail)
      .catch((e) => toast.error(errorMessage(e)));
  }, []);
  useEffect(() => {
    if (open) loadDetail(open);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    else setDetail(null);
  }, [open, loadDetail]);

  async function call(path: string, body?: unknown, msg?: string, method = "POST") {
    try {
      await api(`/portal/excellence${path}`, { method, body });
      if (msg) toast.success(msg);
      load();
      if (open) loadDetail(open);
      return true;
    } catch (e) {
      toast.error(errorMessage(e));
      return false;
    }
  }

  return (
    <div className="mx-auto max-w-[1100px] space-y-6">
      <PageHeader
        title="Awards and leaderboards"
        description="Shortlists are generated from official, published results. Winners are always chosen by the national team, never automatically."
        actions={
          admin ? (
            <Button variant="outline" onClick={() => void call("/awards/standard", { year: new Date().getFullYear() }, "Standard awards added for this year")}>
              Add this year’s standard awards
            </Button>
          ) : null
        }
      />
      <FormError message={error} />
      {!awards ? (
        <Skeleton className="h-64 w-full" />
      ) : !awards.length ? (
        <EmptyState icon={<TrophyIcon className="size-8" />} title="No awards yet" text={admin ? "Add the standard awards, or create one below." : "No leaderboards are shared yet."} />
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {awards.map((a) => (
            <button key={a.id} type="button" onClick={() => setOpen(open === a.id ? null : a.id)} className={`rounded-md border bg-card p-4 text-left hover:border-primary ${open === a.id ? "border-primary" : ""}`}>
              <p className="text-body-md-strong text-contrast">
                {a.name} {a.archivedAt ? <Badge variant="outline">Archived</Badge> : null} {a.leaderboardVisible ? <Badge variant="secondary">Shared</Badge> : null}
              </p>
              <p className="text-body-sm text-muted-foreground">
                {METHODS[a.method] ?? a.method} · {fmtDate(a.periodStart)} – {fmtDate(a.periodEnd)}
                {a.shortlisted !== undefined ? ` · ${a.shortlisted} shortlisted · ${a.winners} winners` : ""}
              </p>
            </button>
          ))}
        </div>
      )}

      {detail ? (
        <Panel
          title={detail.name}
          actions={
            admin ? (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" onClick={() => void call(`/awards/${detail.id}/shortlist`, undefined, "Shortlist generated")}>
                  Generate shortlist
                </Button>
                <Button size="sm" variant="outline" onClick={() => void call(`/awards/${detail.id}`, { leaderboardVisible: !detail.leaderboardVisible }, detail.leaderboardVisible ? "Hidden from clubs" : "Shared with club leaders", "PATCH")}>
                  {detail.leaderboardVisible ? "Hide from clubs" : "Share with club leaders"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void call(`/awards/${detail.id}`, { archived: !detail.archivedAt }, "Saved", "PATCH")}>
                  {detail.archivedAt ? "Restore" : "Archive"}
                </Button>
              </div>
            ) : null
          }
        >
          {detail.description ? <p className="mb-3 text-body-sm text-muted-foreground">{detail.description}</p> : null}
          {detail.candidates.length ? (
            <table className="w-full text-body-sm">
              <thead>
                <tr className="text-left text-muted-foreground">
                  <th className="font-normal">Rank</th>
                  <th className="font-normal">{detail.level === "CLUB" ? "Club" : "Project"}</th>
                  <th className="font-normal">Selection score</th>
                  <th className="font-normal">Official</th>
                  <th className="font-normal">Status</th>
                  {admin ? <th /> : null}
                </tr>
              </thead>
              <tbody>
                {detail.candidates.map((c) => (
                  <tr key={c.id} className="border-t">
                    <td className="py-1.5">{c.rank}</td>
                    <td>
                      {detail.level === "PROJECT" ? (
                        <Link className="text-link hover:underline" href={`/excellence/result/?projectId=${c.subjectId}`}>
                          {c.details.title}
                        </Link>
                      ) : (
                        c.details.club
                      )}
                      {detail.level === "PROJECT" && c.details.club ? <span className="block text-body-xs text-muted-foreground">{c.details.club}</span> : null}
                      {c.smallSample ? <span className="block text-body-xs text-muted-foreground">Small sample ({c.sampleSize} projects)</span> : null}
                    </td>
                    <td>{fmtScore(c.selectionScore, 3)}</td>
                    <td>
                      {fmtScore(c.officialScore)} {c.details.classification ? <ClassificationBadge classification={c.details.classification} /> : null}
                    </td>
                    <td>{c.status.replace(/_/g, " ").toLowerCase()}</td>
                    {admin ? (
                      <td className="text-right">
                        <OptionSelect ariaLabel="Decision" allLabel="Decide…" className="w-40" value={null} onChange={(v) => v && void call(`/candidates/${c.id}/decide`, { status: v }, "Decision recorded")} options={[["WINNER", "Winner"], ["SHORTLISTED", "Shortlisted"], ["NOT_SELECTED", "Not selected"]].map(([value, label]) => ({ value, label }))} />
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="text-body-sm text-muted-foreground">No shortlist yet.</p>
          )}
        </Panel>
      ) : null}

      {admin ? (
        <Panel title="Create an award">
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1 sm:col-span-3">
              <Label htmlFor="aname">Name</Label>
              <Input id="aname" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </div>
            <OptionSelect ariaLabel="Level" allowEmpty={false} value={form.level} onChange={(v) => setForm({ ...form, level: v ?? "PROJECT", method: v === "CLUB" ? "CLUB_AVERAGE" : "WEIGHTED" })} options={[{ value: "PROJECT", label: "Project award" }, { value: "CLUB", label: "Club award" }]} />
            <OptionSelect ariaLabel="Method" allowEmpty={false} value={form.method} onChange={(v) => setForm({ ...form, method: v ?? "WEIGHTED" })} options={Object.entries(METHODS).filter(([k]) => (form.level === "PROJECT" ? k === "WEIGHTED" : k !== "WEIGHTED")).map(([value, label]) => ({ value, label }))} />
            <Input aria-label="Minimum score" type="number" placeholder="Minimum score (optional)" value={form.minScore} onChange={(e) => setForm({ ...form, minScore: e.target.value })} />
            <Input aria-label="From" type="date" value={form.from} onChange={(e) => setForm({ ...form, from: e.target.value })} />
            <Input aria-label="To" type="date" value={form.to} onChange={(e) => setForm({ ...form, to: e.target.value })} />
            <Button
              disabled={form.name.trim().length < 3 || !form.from || !form.to}
              onClick={async () => {
                const ok = await call("/awards", { name: form.name, level: form.level, method: form.method, periodStart: new Date(form.from).toISOString(), periodEnd: new Date(`${form.to}T23:59:59Z`).toISOString(), minScore: form.minScore ? Number(form.minScore) : null }, "Award created");
                if (ok) setForm({ name: "", level: "PROJECT", method: "WEIGHTED", from: "", to: "", minScore: "" });
              }}
            >
              Create
            </Button>
          </div>
          <p className="mt-2 flex items-center gap-2 text-body-xs text-muted-foreground">
            <Checkbox checked disabled /> Only published, approved results count. Projects under investigation are left out.
          </p>
        </Panel>
      ) : null}
    </div>
  );
}
