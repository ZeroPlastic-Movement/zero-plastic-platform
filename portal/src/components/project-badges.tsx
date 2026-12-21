import { Badge } from "@/components/ui/badge";
import type {
  ProjectCancelReason,
  ProjectFormat,
  ProjectRejectReason,
  ProjectStatus,
} from "@/lib/types";

// Design status tags: Draft (Dotted), Pending review (Amber), Approved (Navy), Rejected (Accent),
// Live (Brand), Completed (Outlined), Cancelled (Muted), Withdrawn (Muted), Suspended (Red).
const STATUS: Record<ProjectStatus, { label: string; tone: string }> = {
  DRAFT: { label: "Draft", tone: "dotted" },
  PENDING_REVIEW: { label: "Pending review", tone: "amber" },
  APPROVED: { label: "Approved", tone: "navy" },
  REJECTED: { label: "Rejected", tone: "accent" },
  LIVE: { label: "Live", tone: "brand" },
  COMPLETED: { label: "Completed", tone: "outlined" },
  CANCELLED: { label: "Cancelled", tone: "muted" },
  WITHDRAWN: { label: "Withdrawn", tone: "muted" },
  // Fake or unethical, found by the District Director: always red.
  SUSPENDED: { label: "Suspended", tone: "danger" },
};

export function ProjectStatusBadge({ status }: { status: ProjectStatus }) {
  const s = STATUS[status];
  return <Badge data-tone={s.tone}>{s.label}</Badge>;
}

export function projectStatusLabel(status: ProjectStatus): string {
  return STATUS[status].label;
}

export function formatLabel(format: ProjectFormat | null): string {
  return format === "ONLINE"
    ? "Online"
    : format === "IN_PERSON"
      ? "In person"
      : "—";
}

export const REJECT_REASONS: Record<ProjectRejectReason, string> = {
  BRAND_NOT_ALLOWED: "Brand or partner not allowed",
  MISSING_DETAILS: "Missing details",
  DATE_OR_LOCATION: "Date or location issue",
  OTHER: "Other",
};

export const CANCEL_REASONS: Record<ProjectCancelReason, string> = {
  WEATHER: "Weather",
  LOCATION_NOT_AVAILABLE: "Location not available",
  NOT_ENOUGH_VOLUNTEERS: "Not enough volunteers",
  OTHER: "Other",
};

export const SDG_GOALS: Record<number, string> = {
  1: "No poverty",
  2: "Zero hunger",
  3: "Good health and well-being",
  4: "Quality education",
  5: "Gender equality",
  6: "Clean water and sanitation",
  7: "Affordable and clean energy",
  8: "Decent work and economic growth",
  9: "Industry, innovation and infrastructure",
  10: "Reduced inequalities",
  11: "Sustainable cities and communities",
  12: "Responsible consumption and production",
  13: "Climate action",
  14: "Life below water",
  15: "Life on land",
  16: "Peace, justice and strong institutions",
  17: "Partnerships for the goals",
};

/** "Sat, 9 Jan 2027 · 9:00 AM" in the viewer's own time zone. */
export function formatDateTime(iso: string | null): string {
  if (!iso) return "No date yet";
  const d = new Date(iso);
  return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" })} · ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}

export function formatDuration(minutes: number | null): string {
  if (!minutes) return "—";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h ? `${h} h` : null, m ? `${m} min` : null].filter(Boolean).join(" ");
}
