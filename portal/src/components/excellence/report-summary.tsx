"use client";

import { useState } from "react";
import { DownloadIcon, FileIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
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
  type Row,
} from "@/lib/excellence";
import { cn } from "@/lib/utils";

async function openEvidence(path: string) {
  try {
    const r = await api<{ url: string }>(path);
    window.open(r.url, "_blank", "noopener");
  } catch (e) {
    toast.error(errorMessage(e));
  }
}

function RowList({ title, rows, cols }: { title: string; rows: Row[] | undefined; cols: [string, string][] }) {
  if (!rows?.length) return null;
  return (
    <div className="mt-3">
      <p className="text-body-sm-strong text-contrast">{title}</p>
      <div className="mt-1 overflow-x-auto">
        <table className="w-full text-body-sm">
          <thead>
            <tr className="text-left text-muted-foreground">
              {cols.map(([, l]) => (
                <th key={l} className="pr-3 font-normal">
                  {l}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={(r.id as string) ?? i} className="border-t">
                {cols.map(([k]) => (
                  <td key={k} className="py-1 pr-3 align-top">
                    {r[k] === null || r[k] === undefined || r[k] === "" ? "–" : typeof r[k] === "number" ? fmtNumber(r[k] as number) : String(r[k]).slice(0, 200)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Read-only digest of the excellence report, by section, for evaluators and the national team. */
export function ReportSummary({
  view,
  catalogue,
  highlight,
}: {
  view: ExcellenceView;
  catalogue: Catalogue;
  /** Section keys to open first (e.g. the sections of the criterion being rated). */
  highlight?: string[];
}) {
  const [open, setOpen] = useState<string | null>(null);
  const v = view;
  const stats = { ...v.prefill, ...Object.fromEntries(Object.entries(v.stats).filter(([, x]) => x !== null)) };
  const cats = catalogue.framework.config.categories;
  return (
    <div className="space-y-3">
      <div className="rounded-md border bg-card p-4 text-body-sm">
        <p className="text-heading-sm text-contrast">{v.project.title}</p>
        <p className="text-muted-foreground">
          {hostName(v.project)} · {v.project.district?.name ?? "–"} · {fmtDate(v.project.startAt)} ·{" "}
          {cats.find((c) => c.key === v.project.category)?.name ?? "No category"} · {REACH_LABELS[v.project.reachLevel ?? ""] ?? "No scope"}
        </p>
        {v.report ? (
          <p className="mt-1 text-muted-foreground">
            Report round {v.report.round} · submitted {fmtDate(v.report.submittedAt)}
            {v.report.declaredRole ? ` by the ${v.report.declaredRole}` : ""}
          </p>
        ) : null}
      </div>
      {catalogue.sections.map((s) => {
        const isOpen = open === s.key || (open === null && (highlight ?? []).includes(s.key));
        const comp = v.completion.sections.find((x) => x.key === s.key);
        return (
          <div key={s.key} className={cn("rounded-md border bg-card", (highlight ?? []).includes(s.key) && "border-primary/60")}>
            <button type="button" className="flex w-full items-center justify-between px-4 py-2.5 text-left" onClick={() => setOpen(isOpen ? "__none__" : s.key)} aria-expanded={isOpen}>
              <span className="text-body-md-strong text-contrast">
                {s.key}. {s.title}
              </span>
              <span className="text-body-xs text-muted-foreground">{comp?.skipped ? `Not applicable: ${v.notApplicable[s.key]}` : `${comp?.percent ?? 0}%`}</span>
            </button>
            {isOpen ? (
              <div className="space-y-2 border-t px-4 py-3 text-body-sm">
                {s.questions
                  .filter((q) => isShown(q, v.answers))
                  .map((q) => (
                    <div key={q.key}>
                      <p className="text-muted-foreground">{q.label}</p>
                      <p className="whitespace-pre-wrap text-contrast">{v.answers[q.key] || (v.notApplicable[q.key] ? `Not applicable: ${v.notApplicable[q.key]}` : "–")}</p>
                    </div>
                  ))}
                {s.key === "B"
                  ? v.objectives.map((o) => (
                      <p key={o.id}>
                        <strong>{o.objective}</strong> · target {o.target ?? "–"} {o.unit ?? ""}
                        {o.originalValues && JSON.stringify(o.originalValues.target) !== JSON.stringify(o.target) ? ` (originally ${String(o.originalValues.target)})` : ""}
                        {o.removed ? " · removed" : ""}
                      </p>
                    ))
                  : null}
                {s.key === "E" || s.key === "G"
                  ? Object.entries(catalogue.numberFields)
                      .filter(([, f]) => f.section === s.key)
                      .map(([k, f]) => (
                        <p key={k}>
                          {f.label}: <strong>{stats[k] ?? "–"}</strong>
                        </p>
                      ))
                  : null}
                {s.key === "E"
                  ? Object.entries(v.metrics.volunteers).map(([k, m]) => (
                      <p key={k} className="text-muted-foreground" title={m.formula ?? ""}>
                        {k.replace(/([A-Z])/g, " $1").toLowerCase()}: <strong className="text-contrast">{m.value === null ? "n/a" : fmtScore(m.value)}</strong>
                      </p>
                    ))
                  : null}
                {s.key === "F" ? (
                  <table className="w-full text-body-sm">
                    <thead>
                      <tr className="text-left text-muted-foreground">
                        <th className="font-normal">Indicator</th>
                        <th className="font-normal">Target</th>
                        <th className="font-normal">Actual</th>
                        <th className="font-normal">Type</th>
                        <th className="font-normal">Achieved</th>
                        <th className="font-normal">Verified</th>
                      </tr>
                    </thead>
                    <tbody>
                      {v.impacts.map((i) => (
                        <tr key={i.id} className="border-t">
                          <td className="py-1">{i.name}</td>
                          <td>{i.target ?? "–"} {i.unit ?? ""}</td>
                          <td>{i.direction === "QUALITATIVE" ? i.qualitativeResult : `${i.actual ?? "–"} ${i.unit ?? ""}`}</td>
                          <td>{i.dataType.toLowerCase().replace("_", "-")}</td>
                          <td>{i.targetAchievement?.value != null ? `${fmtScore(i.targetAchievement.value)}%` : "–"}</td>
                          <td>{(i.verification ?? "PENDING").replace(/_/g, " ").toLowerCase()}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : null}
                {s.key === "D" ? <RowList title="Team" rows={v.groups.team} cols={[["name", "Name"], ["position", "Position"], ["contribution", "Contribution"], ["hours", "Hours"]]} /> : null}
                {s.key === "H"
                  ? v.followUps.map((f) => (
                      <p key={f.id}>
                        {f.activity} · due {fmtDate(f.dueDate)} · {f.status.toLowerCase()}
                      </p>
                    ))
                  : null}
                {s.key === "I" ? (
                  v.metrics.finance ? (
                    <>
                      <p>
                        {v.finance.zeroBudget ? "Zero-budget project. " : ""}Income LKR {fmtNumber(v.metrics.finance.totalIncome as number)} · Expenditure LKR {fmtNumber(v.metrics.finance.totalExpenditure as number)} · In-kind LKR{" "}
                        {fmtNumber(v.metrics.finance.inKindTotal as number)}
                      </p>
                      <RowList title="Expenditure" rows={v.groups.expenses} cols={[["category", "Category"], ["description", "Item"], ["total", "Total"], ["supplier", "Supplier"]]} />
                    </>
                  ) : (
                    <p className="text-muted-foreground">Financial details are restricted.</p>
                  )
                ) : null}
                {s.key === "J" ? <RowList title="Partners" rows={v.groups.stakeholders} cols={[["name", "Organisation"], ["category", "Category"], ["involvement", "Involvement"], ["financial", "LKR"]]} /> : null}
                {s.key === "L" ? <RowList title="Media coverage" rows={v.groups.media} cols={[["organization", "Outlet"], ["type", "Type"], ["title", "Title"], ["url", "Link"], ["reach", "Reach"]]} /> : null}
                {s.key === "M" ? <RowList title="Posts" rows={v.groups.social} cols={[["platform", "Platform"], ["url", "Link"], ["reach", "Reach"], ["reactions", "Reactions"], ["source", "Figures from"]]} /> : null}
                {s.key === "O" ? (
                  <ul className="divide-y rounded-md border">
                    {v.evidence.map((e) => (
                      <li key={e.id} className="flex items-center gap-2 px-2 py-1.5">
                        <FileIcon className="size-4 text-icon-subtle" />
                        <span className="flex-1">
                          {e.url ? (
                            <a className="text-link hover:underline" href={e.url} target="_blank" rel="noreferrer">
                              {e.name}
                            </a>
                          ) : (
                            e.name
                          )}{" "}
                          <span className="text-muted-foreground">· {e.categoryName}{e.restricted ? " · restricted" : ""}</span>
                        </span>
                        {e.downloadPath ? (
                          <Button size="sm" variant="ghost" aria-label="Open file" onClick={() => void openEvidence(e.downloadPath!)}>
                            <DownloadIcon />
                          </Button>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
