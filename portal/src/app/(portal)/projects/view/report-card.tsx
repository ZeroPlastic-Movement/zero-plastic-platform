"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ClipboardCheckIcon } from "lucide-react";
import { FormError } from "@/components/form-error";
import { ReportStatusBadge } from "@/components/report-badges";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, errorMessage } from "@/lib/api";
import type { ReportPage } from "@/lib/types";

/** Report tab on a completed project (chapter leader journey 4, screens 6 and 9). */
export function ReportCard({
  projectId,
  leader,
}: {
  projectId: string;
  leader: boolean;
}) {
  const [page, setPage] = useState<ReportPage | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<ReportPage>(`/portal/projects/${projectId}/report`)
      .then(setPage)
      .catch((e) => setError(errorMessage(e)));
  }, [projectId]);

  if (error) return <FormError message={error} />;
  if (!page) return <Skeleton className="h-40 w-full" />;

  const r = page.report;
  const sent = r && r.status !== "DRAFT";
  const due = page.dueAt
    ? new Date(page.dueAt).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "short",
      })
    : "";

  if (!sent) {
    return (
      <div className="rounded-md border bg-card py-12 text-center">
        <ClipboardCheckIcon className="mx-auto size-10 text-icon-subtle" />
        <p className="mt-3 text-heading-sm text-contrast">
          {r ? "Report draft saved" : "No report yet"}
        </p>
        <p className="mt-1 text-body-md text-muted-foreground">
          {page.overdue ? `It was due on ${due}.` : `Due by ${due}.`} Points
          reach Volunteers once the report is approved.
        </p>
        {leader && page.canEdit ? (
          <Button asChild className="mt-4">
            <Link href={`/reports/edit/?projectId=${projectId}`}>
              {r ? "Continue report" : "Add report"}
            </Link>
          </Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4 rounded-md border bg-card p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <ReportStatusBadge status={page.status} />
        <Button asChild variant="outline">
          <Link href={`/reports/view/?projectId=${projectId}`}>
            View report
          </Link>
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          ["Plastic collected", `${r.plasticKg ?? 0} kg`],
          [
            "Attended",
            page.attendance.counts.attended + page.attendance.counts.leftEarly,
          ],
          ["Volunteer hours", page.attendance.counts.volunteerHours],
          ["People reached", r.peopleReached ?? 0],
        ].map(([label, value]) => (
          <div key={label} className="rounded-md border p-4">
            <p className="text-body-sm text-muted-foreground">{label}</p>
            <p className="mt-1 text-heading-md text-contrast">{value}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
