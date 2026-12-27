"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  AwardIcon,
  DownloadIcon,
  GaugeIcon,
  SettingsIcon,
  ShieldAlertIcon,
} from "lucide-react";
import { toast } from "sonner";
import {
  BarList,
  ClassificationBadge,
  Columns,
  Panel,
  StatCard,
  TrendLine,
} from "@/components/excellence/charts";
import {
  EmptyState,
  OptionSelect,
  StageBadge,
  useCatalogue,
} from "@/components/excellence/parts";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { hostName } from "@/lib/access";
import { api, downloadFile, errorMessage } from "@/lib/api";
import { useClubSide } from "@/lib/club-side";
import {
  BADGE_COLOURS,
  REACH_LABELS,
  fmtDate,
  fmtNumber,
  fmtScore,
  type Catalogue,
  type Dashboard,
  type ListRow,
  type MyAssignment,
} from "@/lib/excellence";

const EXPORTS: [string, string][] = [
  ["evaluations", "All project evaluations"],
  ["universities", "University and club rankings"],
  ["criteria", "Criterion averages"],
  ["classifications", "Classification summary"],
  ["volunteers", "Volunteer participation"],
  ["impacts", "Impact data"],
  ["status", "Evaluation status"],
  ["followups", "Follow-up status"],
  ["awards", "Award shortlists"],
];

type Filters = Record<string, string | null>;

function query(f: Filters, extra: Record<string, string | number> = {}, q = new URLSearchParams()) {
  for (const [k, v] of Object.entries(f)) if (v) q.set(k, v);
  for (const [k, v] of Object.entries(extra)) q.set(k, String(v));
  const s = q.toString();
  return s ? `?${s}` : "";
}

export function ExcellenceHub() {
  const { catalogue, error } = useCatalogue();
  const roles = catalogue?.roles;

  return (
    <div className="mx-auto max-w-[1280px] space-y-6">
      <PageHeader
        title="Project excellence"
        description="Every completed project is rated on 15 criteria in 5 pillars, out of 100, by independent evaluators."
        actions={
          roles?.admin ? (
            <>
              <Button asChild variant="outline">
                <Link href="/excellence/investigations/">
                  <ShieldAlertIcon /> Investigations
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/excellence/awards/">
                  <AwardIcon /> Awards
                </Link>
              </Button>
              <Button asChild variant="outline">
                <Link href="/excellence/settings/">
                  <SettingsIcon /> Settings
                </Link>
              </Button>
            </>
          ) : null
        }
      />
      <FormError message={error} />
      {!catalogue ? (
        <Skeleton className="h-64 w-full" />
      ) : (
        <>
          {roles?.evaluator || roles?.moderator ? <MyEvaluations /> : null}
          {roles?.admin ? <NationalDashboard catalogue={catalogue} /> : <ClubProjects catalogue={catalogue} />}
        </>
      )}
    </div>
  );
}

function MyEvaluations() {
  const [rows, setRows] = useState<MyAssignment[] | null>(null);
  useEffect(() => {
    api<MyAssignment[]>("/portal/excellence/my-assignments")
      .then(setRows)
      .catch(() => setRows([]));
  }, []);
  if (!rows) return <Skeleton className="h-24 w-full" />;
  return (
    <Panel title="My evaluations">
      {rows.length ? (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Project</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Due</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((a) => (
              <TableRow key={a.id}>
                <TableCell>
                  <span className="block text-body-md-strong text-contrast">{a.title}</span>
                  <span className="text-body-sm text-muted-foreground">{a.club}</span>
                </TableCell>
                <TableCell>
                  {a.status === "SUBMITTED" ? "Submitted" : a.status === "IN_PROGRESS" ? "In progress" : "Not started"}
                  {a.conflict === "CONFLICT" ? " · conflict declared" : ""}
                </TableCell>
                <TableCell className={a.overdue ? "text-destructive" : ""}>
                  {fmtDate(a.dueAt)}
                  {a.overdue ? " (overdue)" : ""}
                </TableCell>
                <TableCell className="text-right">
                  <Button asChild size="sm" variant={a.status === "SUBMITTED" ? "outline" : "default"}>
                    <Link href={`/excellence/evaluate/?projectId=${a.projectId}`}>
                      {a.status === "SUBMITTED" ? "Open" : "Evaluate"}
                    </Link>
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="text-body-md text-muted-foreground">No projects are assigned to you right now.</p>
      )}
    </Panel>
  );
}

function NationalDashboard({ catalogue }: { catalogue: Catalogue }) {
  const { addTo } = useClubSide();
  const [filters, setFilters] = useState<Filters>({});
  const [sort, setSort] = useState<{ sort: string; dir: "asc" | "desc" }>({ sort: "startAt", dir: "desc" });
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Dashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const config = catalogue.framework.config;

  useEffect(() => {
    let stale = false;
    api<Dashboard>(`/portal/excellence/dashboard${query(filters, { ...sort, page, pageSize: 20 }, addTo(new URLSearchParams()))}`)
      .then((d) => {
        if (!stale) {
          setData(d);
          setError(null);
        }
      })
      .catch((e) => !stale && setError(errorMessage(e)));
    return () => {
      stale = true;
    };
  }, [filters, sort, page, addTo]);

  function set(k: string, v: string | null) {
    setPage(1);
    setFilters((f) => ({ ...f, [k]: v }));
  }

  async function exportCsv(kind: string) {
    try {
      await downloadFile(`/portal/excellence/export/${kind}${query(filters, {}, addTo(new URLSearchParams()))}`, `excellence-${kind}.csv`);
    } catch (e) {
      toast.error(errorMessage(e));
    }
  }

  const c = data?.cards ?? {};
  const o = data?.options;
  const stageOptions = useMemo(
    () =>
      [
        ["NOT_STARTED", "Not evaluated"],
        ["DRAFT", "Report draft"],
        ["SUBMITTED", "Report submitted"],
        ["CLARIFICATION_REQUESTED", "Clarification requested"],
        ["EVIDENCE_VERIFICATION", "Evidence verification"],
        ["DISCUSSION_SCHEDULED", "Discussion scheduled"],
        ["IN_PROGRESS", "Evaluation in progress"],
        ["PENDING_MODERATION", "Pending moderation"],
        ["PENDING_APPROVAL", "Pending final approval"],
        ["APPROVED", "Approved"],
        ["PUBLISHED", "Published"],
      ].map(([value, label]) => ({ value, label })),
    [],
  );

  return (
    <div className="space-y-6">
      <Panel
        title="Filters"
        actions={
          <div className="flex gap-2">
            {Object.values(filters).some(Boolean) ? (
              <Button variant="ghost" size="sm" onClick={() => { setFilters({}); setPage(1); }}>
                Clear filters
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline">
                  <DownloadIcon /> Export CSV
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {EXPORTS.map(([k, label]) => (
                  <DropdownMenuItem key={k} onSelect={() => void exportCsv(k)}>
                    {label}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <OptionSelect ariaLabel="University" allLabel="All universities" value={filters.universities} onChange={(v) => set("universities", v)} options={(o?.universities ?? []).map((u) => ({ value: u, label: u }))} />
          <OptionSelect ariaLabel="Club" allLabel="All clubs" value={filters.clubId} onChange={(v) => set("clubId", v)} options={(o?.clubs ?? []).map((x) => ({ value: x.id, label: x.name }))} />
          <OptionSelect ariaLabel="District" allLabel="All districts" value={filters.districtId} onChange={(v) => set("districtId", v)} options={(o?.districts ?? []).map((x) => ({ value: x.id, label: x.name }))} />
          <OptionSelect ariaLabel="Province" allLabel="All provinces" value={filters.province} onChange={(v) => set("province", v)} options={["Western", "Central", "Southern", "Northern", "Eastern", "North Western", "North Central", "Uva", "Sabaragamuwa"].map((p) => ({ value: p, label: p }))} />
          <OptionSelect ariaLabel="Category" allLabel="All categories" value={filters.category} onChange={(v) => set("category", v)} options={config.categories.map((x) => ({ value: x.key, label: x.name }))} />
          <OptionSelect ariaLabel="Project scope" allLabel="Any scope" value={filters.reachLevel} onChange={(v) => set("reachLevel", v)} options={catalogue.reachLevels.map((x) => ({ value: x, label: REACH_LABELS[x] ?? x }))} />
          <OptionSelect ariaLabel="Year" allLabel="All years" value={filters.year} onChange={(v) => set("year", v)} options={(o?.years ?? []).map((y) => ({ value: String(y), label: String(y) }))} />
          <OptionSelect ariaLabel="Status" allLabel="Any status" value={filters.stage} onChange={(v) => set("stage", v)} options={stageOptions} />
          <OptionSelect ariaLabel="Classification" allLabel="Any classification" value={filters.classification} onChange={(v) => set("classification", v)} options={config.classifications.map((x) => ({ value: x.key, label: x.name }))} />
          <OptionSelect ariaLabel="Evaluator" allLabel="Any evaluator" value={filters.evaluatorId} onChange={(v) => set("evaluatorId", v)} options={(o?.evaluators ?? []).map((x) => ({ value: x.id, label: x.name }))} />
          <OptionSelect ariaLabel="Follow-up" allLabel="Any follow-up status" value={filters.followUp} onChange={(v) => set("followUp", v)} options={[["NONE", "No follow-up"], ["OPEN", "Open"], ["OVERDUE", "Overdue"], ["COMPLETED", "Completed"]].map(([value, label]) => ({ value, label }))} />
          <div className="flex gap-2">
            <Input aria-label="Minimum score" type="number" min={0} max={100} placeholder="Min score" value={filters.minScore ?? ""} onChange={(e) => set("minScore", e.target.value || null)} />
            <Input aria-label="Maximum score" type="number" min={0} max={100} placeholder="Max score" value={filters.maxScore ?? ""} onChange={(e) => set("maxScore", e.target.value || null)} />
          </div>
          <Input aria-label="From date" type="date" value={filters.from ?? ""} onChange={(e) => set("from", e.target.value || null)} />
          <Input aria-label="To date" type="date" value={filters.to ?? ""} onChange={(e) => set("to", e.target.value || null)} />
        </div>
      </Panel>
      <FormError message={error} />
      {!data ? (
        <Skeleton className="h-96 w-full" />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <StatCard label="Completed projects" value={c.completedProjects ?? 0} />
            <StatCard label="Awaiting review" value={c.awaitingReview ?? 0} />
            <StatCard label="Awaiting clarification" value={c.awaitingClarification ?? 0} />
            <StatCard label="Awaiting discussion" value={c.awaitingDiscussion ?? 0} />
            <StatCard label="Evaluation in progress" value={c.inProgress ?? 0} />
            <StatCard label="Pending moderation" value={c.pendingModeration ?? 0} tone={c.pendingModeration ? "warning" : undefined} />
            <StatCard label="Awaiting approval" value={c.awaitingApproval ?? 0} />
            <StatCard label="Evaluated" value={c.evaluated ?? 0} hint={`${c.published ?? 0} published`} />
            <StatCard label="Average score" value={fmtScore(c.averageScore ?? null)} />
            <StatCard label="Highest score" value={fmtScore(c.highestScore ?? null)} />
            <StatCard label="Below 50" value={c.requiringImprovement ?? 0} tone={c.requiringImprovement ? "warning" : undefined} />
            <StatCard label="Follow-ups due / overdue" value={`${c.followUpsDue ?? 0} / ${c.followUpsOverdue ?? 0}`} tone={c.followUpsOverdue ? "danger" : undefined} />
          </div>
          <p className="text-body-sm text-muted-foreground">
            {c.notEvaluated ?? 0} completed projects are not evaluated yet (shown as “Not evaluated”, never as zero).
            {c.underInvestigation ? ` ${c.underInvestigation} under investigation.` : ""} Averages use official, approved results only (sample: {c.evaluated ?? 0}).
          </p>

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title="Classification distribution">
              <Columns rows={data.charts.scoreDistribution.map((d) => ({ label: d.name, value: d.count, colour: BADGE_COLOURS[d.key] }))} />
            </Panel>
            <Panel title="Score histogram">
              <Columns rows={data.charts.histogram.map((h) => ({ label: `${h.from}s`, value: h.count }))} />
            </Panel>
            <Panel title="Average score by university or club">
              <BarList max={100} rows={data.charts.byUniversity.slice(0, 12).map((u) => ({ label: u.key, value: u.average, hint: `(${u.count})` }))} />
            </Panel>
            <Panel title="Average score by category">
              <BarList max={100} rows={data.charts.byCategory.map((u) => ({ label: u.name ?? u.key, value: u.average, hint: `(${u.count})` }))} />
            </Panel>
            <Panel title="Average score by district">
              <BarList max={100} rows={data.charts.byDistrict.map((u) => ({ label: u.key, value: u.average, hint: `(${u.count})` }))} />
            </Panel>
            <Panel title="Pillar performance (average %)">
              <BarList max={100} unit="%" rows={data.charts.pillars.map((p) => ({ label: `${p.key}. ${p.name}`, value: p.averagePercent }))} />
            </Panel>
            <Panel title="Criterion averages (rating out of 10)">
              <BarList max={10} rows={data.charts.criteria.map((p) => ({ label: `${p.key} ${p.name}`, value: p.averageRating }))} />
            </Panel>
            <Panel title="Most common improvement areas">
              <BarList rows={data.charts.improvementAreas.slice(0, 8).map((p) => ({ label: `${p.key} ${p.name}`, value: p.count }))} empty="No published results yet" />
            </Panel>
            <Panel title="Monthly average score">
              <TrendLine points={data.charts.monthlyTrend.map((m) => ({ label: m.month, value: m.average }))} />
            </Panel>
            <Panel title="Annual average score">
              <TrendLine points={data.charts.annualTrend.map((m) => ({ label: m.key, value: m.average }))} />
            </Panel>
            <Panel title="Volunteers attending per month">
              <TrendLine min={0} max={Math.max(10, ...data.charts.volunteerTrend.map((v) => v.total ?? 0))} points={data.charts.volunteerTrend.map((m) => ({ label: m.month, value: m.total }))} />
            </Panel>
            <Panel title="Projects pending by stage">
              <BarList rows={data.charts.pendingByStage.map((p) => ({ label: p.label, value: p.count }))} empty="Nothing pending" />
            </Panel>
            <Panel title="Impact totals">
              {data.charts.impact.length ? (
                <ul className="space-y-1.5 text-body-sm">
                  {data.charts.impact.slice(0, 10).map((i) => (
                    <li key={`${i.name}-${i.unit}`} className="flex justify-between gap-3">
                      <span className="text-contrast">{i.name}</span>
                      <span className="tabular-nums text-muted-foreground">
                        {fmtNumber(i.measured)} {i.unit ?? ""} measured
                        {i.estimatedOrReported ? ` · ${fmtNumber(i.estimatedOrReported)} estimated` : ""} · {i.projects} projects
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-body-sm text-muted-foreground">No impact data yet</p>
              )}
            </Panel>
            <Panel title="Finance and turnaround">
              <dl className="grid grid-cols-2 gap-3 text-body-sm">
                <div><dt className="text-muted-foreground">Projects with a budget</dt><dd className="text-body-md-strong text-contrast">{data.charts.finance.projectsWithBudget}</dd></div>
                <div><dt className="text-muted-foreground">Average budget use</dt><dd className="text-body-md-strong text-contrast">{data.charts.finance.averageUtilization === null ? "–" : `${fmtScore(data.charts.finance.averageUtilization)}%`}</dd></div>
                <div><dt className="text-muted-foreground">Total spent (LKR)</dt><dd className="text-body-md-strong text-contrast">{fmtNumber(data.charts.finance.totalExpenditure)}</dd></div>
                <div><dt className="text-muted-foreground">Zero-budget projects</dt><dd className="text-body-md-strong text-contrast">{data.charts.finance.zeroBudgetProjects}</dd></div>
                <div><dt className="text-muted-foreground">Average days to approval</dt><dd className="text-body-md-strong text-contrast">{fmtScore(data.charts.turnaround.averageDays)}</dd></div>
              </dl>
            </Panel>
            <Panel title="Evaluator consistency">
              {data.charts.evaluatorConsistency.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Evaluator</TableHead>
                      <TableHead>Projects</TableHead>
                      <TableHead>Avg rating</TableHead>
                      <TableHead>Avg distance from final</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {data.charts.evaluatorConsistency.map((e) => (
                      <TableRow key={e.id}>
                        <TableCell>{e.name}</TableCell>
                        <TableCell>{e.projects}</TableCell>
                        <TableCell>{fmtScore(e.averageRating)}</TableCell>
                        <TableCell>{fmtScore(e.averageDeviation)}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <p className="text-body-sm text-muted-foreground">No submitted evaluations yet</p>
              )}
            </Panel>
          </div>

          <ProjectTable
            rows={data.rows}
            total={data.total}
            page={data.page}
            pageSize={data.pageSize}
            onPage={setPage}
            sort={sort}
            onSort={(s) => setSort((cur) => ({ sort: s, dir: cur.sort === s && cur.dir === "desc" ? "asc" : "desc" }))}
            hrefFor={(r) => `/excellence/review/?projectId=${r.id}`}
            catalogue={catalogue}
          />
        </>
      )}
    </div>
  );
}

function ClubProjects({ catalogue }: { catalogue: Catalogue }) {
  const { addTo } = useClubSide();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ rows: ListRow[]; total: number; page: number; pageSize: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ rows: ListRow[]; total: number; page: number; pageSize: number }>(`/portal/excellence/projects${query({}, { page, pageSize: 20 }, addTo(new URLSearchParams()))}`)
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  }, [page, addTo]);
  if (error) return <FormError message={error} />;
  if (!data) return <Skeleton className="h-64 w-full" />;
  if (!data.total)
    return (
      <EmptyState
        icon={<GaugeIcon className="size-8" />}
        title="No projects yet"
        text="Once a project is completed, add its excellence report here. Results are shown after the national team approves and publishes them."
      />
    );
  return (
    <ProjectTable
      rows={data.rows}
      total={data.total}
      page={data.page}
      pageSize={data.pageSize}
      onPage={setPage}
      hrefFor={(r) => (r.published ? `/excellence/result/?projectId=${r.id}` : `/excellence/report/?projectId=${r.id}`)}
      catalogue={catalogue}
    />
  );
}

function ProjectTable({
  rows,
  total,
  page,
  pageSize,
  onPage,
  sort,
  onSort,
  hrefFor,
  catalogue,
}: {
  rows: ListRow[];
  total: number;
  page: number;
  pageSize: number;
  onPage: (p: number) => void;
  sort?: { sort: string; dir: string };
  onSort?: (s: string) => void;
  hrefFor: (r: ListRow) => string;
  catalogue: Catalogue;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const head = (key: string, label: string) =>
    onSort ? (
      <button type="button" className="inline-flex items-center gap-1 hover:underline" onClick={() => onSort(key)}>
        {label}
        {sort?.sort === key ? (sort.dir === "desc" ? " ↓" : " ↑") : ""}
      </button>
    ) : (
      label
    );
  const categoryName = (k: string | null) => catalogue.framework.config.categories.find((c) => c.key === k)?.name ?? "–";
  return (
    <Panel title={`Projects (${total})`}>
      <div className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{head("title", "Project")}</TableHead>
              <TableHead>{head("club", "Club")}</TableHead>
              <TableHead>Category</TableHead>
              <TableHead>{head("startAt", "Date")}</TableHead>
              <TableHead>{head("stage", "Status")}</TableHead>
              <TableHead className="text-right">{head("score", "Score")}</TableHead>
              <TableHead>Classification</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="min-w-52 whitespace-normal">
                  <Link href={hrefFor(r)} className="text-body-md-strong text-link hover:underline">
                    {r.title}
                  </Link>
                  {r.referenceNo ? <span className="block text-body-xs text-muted-foreground">{r.referenceNo}</span> : null}
                </TableCell>
                <TableCell className="whitespace-normal">
                  {hostName(r)}
                  {r.district ? <span className="block text-body-xs text-muted-foreground">{r.district.name}</span> : null}
                </TableCell>
                <TableCell className="max-w-40 whitespace-normal">{categoryName(r.category)}</TableCell>
                <TableCell>{fmtDate(r.startAt)}</TableCell>
                <TableCell className="whitespace-normal">
                  <StageBadge stage={r.stage} />
                </TableCell>
                <TableCell className="text-right text-body-md-strong tabular-nums">
                  {r.finalScore === null ? <span className="font-normal text-muted-foreground">Not evaluated</span> : fmtScore(r.finalScore)}
                </TableCell>
                <TableCell>
                  {r.classification ? <ClassificationBadge classification={r.classification} /> : <span className="text-muted-foreground">–</span>}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {pages > 1 ? (
        <div className="mt-4 flex items-center justify-end gap-2 text-body-sm">
          <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => onPage(page - 1)}>
            Previous
          </Button>
          <span>
            Page {page} of {pages}
          </span>
          <Button size="sm" variant="outline" disabled={page >= pages} onClick={() => onPage(page + 1)}>
            Next
          </Button>
        </div>
      ) : null}
      <p className="mt-3 text-body-xs text-muted-foreground">
        Classes: {catalogue.framework.bands.map((b) => `${b.name} ${b.min}–${b.max}`).join(" · ")}
      </p>
    </Panel>
  );
}
