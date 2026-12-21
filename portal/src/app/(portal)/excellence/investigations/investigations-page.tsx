"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ShieldCheckIcon } from "lucide-react";
import { Panel } from "@/components/excellence/charts";
import { EmptyState, OptionSelect } from "@/components/excellence/parts";
import { FormError } from "@/components/form-error";
import { PageHeader } from "@/components/page-header";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import { fmtDate } from "@/lib/excellence";

interface Flag {
  id: string;
  projectId: string;
  projectTitle?: string | null;
  club: string;
  categoryLabel: string;
  raisedBy: string | null;
  resolvedBy: string | null;
  category: string;
  description: string;
  serious: boolean;
  status: string;
  raisedAt: string;
  resolution: string | null;
  resolvedAt: string | null;
}

/** National team only: every compliance concern, kept separate from scores. */
export function InvestigationsPage() {
  const [status, setStatus] = useState<string | null>(null);
  const [rows, setRows] = useState<Flag[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<Flag[]>(`/portal/excellence/compliance${status ? `?status=${status}` : ""}`)
      .then(setRows)
      .catch((e) => setError(errorMessage(e)));
  }, [status]);

  return (
    <div className="mx-auto max-w-[1000px] space-y-6">
      <PageHeader title="Compliance and investigations" description="Concerns are handled separately from the score. A serious open concern withholds a project’s result and keeps it out of awards." />
      <div className="w-64">
        <OptionSelect ariaLabel="Status" allLabel="All statuses" value={status} onChange={setStatus} options={[["OPEN", "Open"], ["UNDER_INVESTIGATION", "Under investigation"], ["SUBSTANTIATED", "Substantiated"], ["DISMISSED", "Dismissed"]].map(([value, label]) => ({ value, label }))} />
      </div>
      <FormError message={error} />
      {!rows ? (
        <Skeleton className="h-48 w-full" />
      ) : !rows.length ? (
        <EmptyState icon={<ShieldCheckIcon className="size-8" />} title="No concerns" text="Concerns are raised from a project’s evaluation case, under Compliance." />
      ) : (
        <div className="space-y-3">
          {rows.map((f) => (
            <Panel key={f.id} title={`${f.categoryLabel ?? f.category} · ${f.status.replace(/_/g, " ").toLowerCase()}`}>
              <p className="text-body-sm">
                <Link href={`/excellence/review/?projectId=${f.projectId}`} className="text-link hover:underline">
                  {f.projectTitle ?? "Open project case"}
                </Link>
                · {f.club}
              </p>
              <p className="mt-1 text-body-md">{f.description}</p>
              <p className="mt-1 text-body-xs text-muted-foreground">
                Raised {fmtDate(f.raisedAt)}{f.raisedBy ? ` by ${f.raisedBy}` : ""} · {f.serious ? "serious" : "minor"}
                {f.resolution ? ` · ${fmtDate(f.resolvedAt)}${f.resolvedBy ? ` (${f.resolvedBy})` : ""}: ${f.resolution}` : ""}
              </p>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
