import { Badge } from "@/components/ui/badge";
import type { ReportListStatus, ReportSection } from "@/lib/types";

// Report status tags (chapter leader journeys, status tags).
const STATUS: Record<ReportListStatus, { label: string; tone: string }> = {
  DUE: { label: "Report due", tone: "dotted" },
  OVERDUE: { label: "Overdue", tone: "amber" },
  WAITING_FOR_REVIEW: { label: "Waiting for review", tone: "outlined" },
  NEEDS_CHANGES: { label: "Needs changes", tone: "accent" },
  APPROVED: { label: "Report approved", tone: "brand" },
};

export function reportStatusLabel(s: ReportListStatus): string {
  return STATUS[s].label;
}

export function ReportStatusBadge({ status }: { status: ReportListStatus }) {
  const s = STATUS[status];
  return <Badge data-tone={s.tone}>{s.label}</Badge>;
}

export const SECTION_TITLES: Record<ReportSection, string> = {
  ATTENDANCE: "1. Attendance",
  WASTE: "2. Waste collected",
  SPENDING: "3. Spending",
  AWARENESS: "4. Awareness",
  LINKS: "5. Links",
  PHOTOS: "6. Photos",
  SUMMARY: "7. Summary",
  FEEDBACK: "8. Volunteer feedback",
};

/** Row action for a report, by who is looking (chapter leader journey 5, DD journey 3). */
export function reportAction(
  status: ReportListStatus,
  opts: { leader: boolean; reviewer: boolean; hasDraft: boolean },
): { label: string; edit: boolean } {
  if (opts.leader && (status === "DUE" || status === "OVERDUE"))
    return {
      label: opts.hasDraft ? "Continue report" : "Add report",
      edit: true,
    };
  if (opts.leader && status === "NEEDS_CHANGES")
    return { label: "Fix report", edit: false };
  if (opts.reviewer && status === "WAITING_FOR_REVIEW")
    return { label: "Review", edit: false };
  return { label: "View report", edit: false };
}

export function formatLkr(n: number): string {
  return `LKR ${n.toLocaleString("en-GB")}`;
}
